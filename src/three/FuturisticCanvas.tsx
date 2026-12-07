import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  detectSoftwareWebGL,
  prefersReducedMotion,
  isMobileViewport,
  afterDraw,
  disposeObject3D,
} from './webglUtils';
import {
  createRadialGlowTexture,
  createCircuitGridTexture,
  createBrushedMetalRoughnessMap,
  createHologramPanelTexture,
  createInteractiveTabTexture,
  updateInteractiveTabTexture,
  PortalTabId,
  PortalTabVisualSpec,
} from './proceduralTextures';
import { buildMachineCore } from './MachineCoreBuilder';
import {
  buildCircuitEnvironment,
  InteractiveTabHandle,
  INTERACTIVE_TAB_WIDTH,
  INTERACTIVE_TAB_HEIGHT,
} from './CircuitEnvironment';

// Module-scoped reusable math helpers to guarantee zero GC in the animation loop
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 0, 0);
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _tabWorldPos = new THREE.Vector3();
const _tabForward = new THREE.Vector3();
const _warpStartPos = new THREE.Vector3();
const _warpStartLook = new THREE.Vector3();
const _warpMidPos = new THREE.Vector3();
const _warpEndPos = new THREE.Vector3();
const _warpDir = new THREE.Vector3();
const _forwardZ = new THREE.Vector3(0, 0, -1);
const _warpQuat = new THREE.Quaternion();

export interface WarpVisualState {
  active: boolean;
  label: string;
  phase: 'idle' | 'charging' | 'warping' | 'arriving';
}

interface FuturisticCanvasProps {
  scrollProgressRef: React.MutableRefObject<number>;
  tabSpecs: PortalTabVisualSpec[];
  onPortalJump: (targetSelector: string) => void;
  onWarpStateChange?: (state: WarpVisualState) => void;
}

interface ActiveWarpSequence {
  tab: InteractiveTabHandle;
  label: string;
  startTimeMs: number;
  durationMs: number;
  hasJumped: boolean;
  bankSign: number;
  lastReportedPhase: WarpVisualState['phase'];
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function isInteractiveDomElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'header, footer, a, button, input, textarea, select, label, [role="button"], [data-no-3d-click]'
    )
  );
}

export const FuturisticCanvas: React.FC<FuturisticCanvasProps> = ({
  scrollProgressRef,
  tabSpecs,
  onPortalJump,
  onWarpStateChange,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);

  // Store live callbacks & tab specs in refs so language changes never rebuild the WebGLRenderer
  const tabSpecsRef = useRef<PortalTabVisualSpec[]>(tabSpecs);
  const onPortalJumpRef = useRef(onPortalJump);
  const onWarpStateChangeRef = useRef(onWarpStateChange);
  const interactiveTabsRef = useRef<InteractiveTabHandle[]>([]);

  useEffect(() => {
    onPortalJumpRef.current = onPortalJump;
  }, [onPortalJump]);

  useEffect(() => {
    onWarpStateChangeRef.current = onWarpStateChange;
  }, [onWarpStateChange]);

  // Redraw the 3D tab textures seamlessly when switching EN / FR / AR
  useEffect(() => {
    tabSpecsRef.current = tabSpecs;
    const tabs = interactiveTabsRef.current;
    if (tabs.length === 0) return;

    for (const spec of tabSpecs) {
      const handle = tabs.find((t) => t.id === spec.id);
      if (handle) {
        updateInteractiveTabTexture(handle.texture, spec);
      }
    }
  }, [tabSpecs]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const reducedMotion = prefersReducedMotion();
    const isMobile = isMobileViewport();

    let width = window.innerWidth;
    let height = window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setContextLost(true);
      return;
    }

    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    renderer.setSize(width, height);
    renderer.setPixelRatio(pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 1);

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.036);

    const BASE_FOV = 48;
    const camera = new THREE.PerspectiveCamera(BASE_FOV, width / height, 0.1, 130);
    camera.position.set(0, 2.0, 9.2);

    // Studio environment reflections for metallic dark carbon-steel components
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Lighting rig: strictly monochrome dark + crimson/red key & rim lights
    const hemiLight = new THREE.HemisphereLight(0x2a0505, 0x050505, 0.8);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(6, 9, 7);
    scene.add(keyLight);

    const rimLightLeft = new THREE.DirectionalLight(0xff0000, 2.5);
    rimLightLeft.position.set(-8, 4, -5);
    scene.add(rimLightLeft);

    const rimLightRight = new THREE.DirectionalLight(0xff2020, 2.0);
    rimLightRight.position.set(8, -2, -6);
    scene.add(rimLightRight);

    // Procedural textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const glowTex = createRadialGlowTexture();
    const gridTex = createCircuitGridTexture(maxAniso);
    const roughnessTex = createBrushedMetalRoughnessMap();
    const ambientHoloTextures = [
      createHologramPanelTexture(0, maxAniso),
      createHologramPanelTexture(1, maxAniso),
    ];

    const getSpec = (id: PortalTabId): PortalTabVisualSpec => {
      const found = tabSpecsRef.current.find((s) => s.id === id);
      if (found) return found;
      return {
        id,
        indexLabel: id === 'projects' ? '01' : id === 'services' ? '02' : '03',
        title:
          id === 'projects'
            ? 'EXPLORE MY WORK'
            : id === 'services'
              ? 'WHAT I BUILD'
              : "LET'S WORK TOGETHER",
        subtitle:
          id === 'projects'
            ? 'PROJECT SHOWCASE'
            : id === 'services'
              ? 'SERVICES & PRICING'
              : 'START A PROJECT',
        actionCue: 'ENTER PORTAL',
      };
    };

    const interactiveTabTextures: Record<PortalTabId, THREE.CanvasTexture> = {
      projects: createInteractiveTabTexture(getSpec('projects'), maxAniso),
      services: createInteractiveTabTexture(getSpec('services'), maxAniso),
      contact: createInteractiveTabTexture(getSpec('contact'), maxAniso),
    };

    // Build Core & Interactive Environment
    const core = buildMachineCore(glowTex, roughnessTex);
    scene.add(core.group);

    const env = buildCircuitEnvironment(
      gridTex,
      ambientHoloTextures,
      interactiveTabTextures,
      glowTex,
      isMobile
    );
    scene.add(env.group);
    interactiveTabsRef.current = env.interactiveTabs;

    const hitMeshes = env.interactiveTabs.map((t) => t.hitMesh);

    // Track portrait/landscape state so the Machine Core sits cleanly behind the Hero tabs with zero clipping
    let isPortraitViewport = width / Math.max(1, height) < 1.05;

    /**
     * Exact perspective-frustum organizer for the 3 main Three.js 3D tabs:
     * - Placed strictly IN FRONT of the entire spinning 3D Machine Core (guaranteed Z-clearance so
     *   no gyro ring, cooling blade, stator shield, or satellite ever clips or covers a tab).
     * - Desktop / Landscape: clean 3-column curved 3D console neatly BELOW the upper hero headline.
     * - Mobile / Portrait: clean 3-row vertical 3D cascade neatly BELOW the upper hero headline,
     *   sized wide & crisp so every word is effortless to read and tap with zero overlap.
     */
    const updateResponsiveTabLayout = (immediate = false) => {
      const aspect = width / Math.max(1, height);
      isPortraitViewport = aspect < 1.05;
      const fovRad = THREE.MathUtils.degToRad(BASE_FOV);

      // Camera at scroll=0 sits at (0, 2.0, 9.2) looking toward (0, 0, 0)
      const camZ0 = 9.2;
      const camY0 = 2.0;
      const sightLen = Math.hypot(camY0, camZ0);

      if (isPortraitViewport) {
        // Place all 3 stacked 3D tabs at z = 3.25 (well in front of the core whose frontmost edge is at z <= +0.55)
        const zBase = 3.25;
        const distAlongRay = ((camZ0 - zBase) / camZ0) * sightLen;
        const yAxis = camY0 * (zBase / camZ0);
        const halfH = distAlongRay * Math.tan(fovRad * 0.5);
        const halfW = halfH * aspect;

        // Generous width (~88% viewport) AND vertical fit cleanly in the lower 50% below the subtitle
        const maxScaleW = (halfW * 1.78) / INTERACTIVE_TAB_WIDTH;
        const availableH = halfH * 0.98;
        const maxScaleH = availableH / (INTERACTIVE_TAB_HEIGHT * 3.28);
        const tabScale = THREE.MathUtils.clamp(Math.min(maxScaleW, maxScaleH), 0.34, 0.76);

        const tabH = INTERACTIVE_TAB_HEIGHT * tabScale;
        const gap = Math.max(0.11, tabH * 0.14);
        const stepY = tabH + gap;
        // Center the 3-row stack cleanly below the hero subtitle with clean bottom margin
        const middleY = yAxis - halfH * 0.44;

        const portraitSlots: Record<
          PortalTabId,
          { x: number; y: number; z: number; rotY: number; rotX: number }
        > = {
          projects: { x: 0, y: middleY + stepY, z: zBase - 0.06, rotY: 0.035, rotX: -0.05 },
          services: { x: 0, y: middleY, z: zBase + 0.05, rotY: -0.025, rotX: -0.04 },
          contact: { x: 0, y: middleY - stepY, z: zBase + 0.14, rotY: 0.025, rotX: -0.03 },
        };

        for (const tab of env.interactiveTabs) {
          const slot = portraitSlots[tab.id];
          tab.group.userData.responsiveX = slot.x;
          tab.group.userData.responsiveY = slot.y;
          tab.group.userData.responsiveZ = slot.z;
          tab.group.userData.responsiveRotY = slot.rotY;
          tab.group.userData.responsiveRotX = slot.rotX;
          tab.group.userData.responsiveScale = tabScale;

          if (immediate || reducedMotion) {
            tab.group.position.set(slot.x, slot.y, slot.z);
            tab.group.rotation.set(slot.rotX, slot.rotY, 0);
            tab.group.scale.setScalar(tabScale);
          }
        }
      } else {
        // Horizontal curved 3D console cleanly in front of the core (frontmost core edge <= +1.4)
        const zSide = 2.45;
        const zCenter = 2.85;
        const distAlongRay = ((camZ0 - zSide) / camZ0) * sightLen;
        const yAxis = camY0 * (zSide / camZ0);
        const halfH = distAlongRay * Math.tan(fovRad * 0.5);
        const halfW = halfH * aspect;

        const maxScaleW = (halfW * 1.82) / (INTERACTIVE_TAB_WIDTH * 3 + 0.68);
        const maxScaleH = (halfH * 0.44) / INTERACTIVE_TAB_HEIGHT;
        const tabScale = THREE.MathUtils.clamp(Math.min(maxScaleW, maxScaleH), 0.48, 0.88);

        const spacingX = (INTERACTIVE_TAB_WIDTH + 0.32) * tabScale;
        const rowY = yAxis - halfH * 0.46;

        const desktopSlots: Record<
          PortalTabId,
          { x: number; y: number; z: number; rotY: number; rotX: number }
        > = {
          projects: { x: -spacingX, y: rowY + 0.06, z: zSide, rotY: 0.21, rotX: -0.08 },
          services: { x: 0, y: rowY - 0.04, z: zCenter, rotY: 0, rotX: -0.07 },
          contact: { x: spacingX, y: rowY + 0.06, z: zSide, rotY: -0.21, rotX: -0.08 },
        };

        for (const tab of env.interactiveTabs) {
          const slot = desktopSlots[tab.id];
          tab.group.userData.responsiveX = slot.x;
          tab.group.userData.responsiveY = slot.y;
          tab.group.userData.responsiveZ = slot.z;
          tab.group.userData.responsiveRotY = slot.rotY;
          tab.group.userData.responsiveRotX = slot.rotX;
          tab.group.userData.responsiveScale = tabScale;

          if (immediate || reducedMotion) {
            tab.group.position.set(slot.x, slot.y, slot.z);
            tab.group.rotation.set(slot.rotX, slot.rotY, 0);
            tab.group.scale.setScalar(tabScale);
          }
        }
      }
    };
    updateResponsiveTabLayout(true);

    // Initialize Machine Core depth immediately so frame 0 has zero clipping behind the 3D tabs
    core.group.position.set(
      0,
      isPortraitViewport ? 0.85 : 0.32,
      isPortraitViewport ? -2.85 : -2.35
    );
    core.group.scale.setScalar(isPortraitViewport ? 0.84 : 0.94);

    // Redraw crisp 3D CanvasTextures once Chakra Petch & JetBrains Mono finish loading
    let disposed = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          if (disposed) return;
          for (const tab of env.interactiveTabs) {
            updateInteractiveTabTexture(tab.texture, getSpec(tab.id));
          }
        })
        .catch(() => {
          // Ignore font readiness errors gracefully
        });
    }

    // Optional GPU Bloom Post-Processing (disabled on software WebGL & small mobile devices)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    const BASE_BLOOM = 0.36;
    if (!isSoftwareGl && !isMobile) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        BASE_BLOOM,
        0.42,
        0.72
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    // Pre-warm shaders
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer tracking, throttled raycasting, & 3D portal fly-through warp state
    const mouseTarget = { x: 0, y: 0 };
    const mouseSmoothed = { x: 0, y: 0 };
    let hoveredTab: InteractiveTabHandle | null = null;
    let lastRaycastMs = 0;
    let activeWarp: ActiveWarpSequence | null = null;
    let currentRoll = 0;

    const clearHoverCursor = () => {
      if (hoveredTab) {
        hoveredTab = null;
      }
      if (document.body.style.cursor === 'pointer') {
        document.body.style.cursor = '';
      }
    };

    const startPortalWarp = (tab: InteractiveTabHandle) => {
      const spec = getSpec(tab.id);
      if (reducedMotion) {
        onPortalJumpRef.current(tab.targetSelector);
        return;
      }
      if (activeWarp) return;

      clearHoverCursor();

      // Snapshot camera origin & clicked 3D portal geometry in world coordinates
      _warpStartPos.copy(camera.position);
      _warpStartLook.copy(_currentLookAt);
      tab.group.getWorldPosition(_tabWorldPos);

      // Compute outward normal of the clicked 3D portal screen
      _tabForward.set(0, 0, 1).applyQuaternion(tab.group.quaternion).normalize();
      _warpMidPos.copy(_tabWorldPos).addScaledVector(_tabForward, 2.25);
      _warpEndPos.copy(_tabWorldPos).addScaledVector(_tabForward, -4.6);

      const bankSign = tab.id === 'projects' ? 1 : tab.id === 'contact' ? -1 : 0.45;

      activeWarp = {
        tab,
        label: spec.title,
        startTimeMs: performance.now(),
        durationMs: 1100,
        hasJumped: false,
        bankSign,
        lastReportedPhase: 'charging',
      };

      onWarpStateChangeRef.current?.({
        active: true,
        label: spec.title,
        phase: 'charging',
      });
    };

    const raycastTabsAtClientPoint = (
      clientX: number,
      clientY: number
    ): InteractiveTabHandle | null => {
      if (activeWarp || scrollProgressRef.current > 0.16) return null;
      _pointerNdc.set((clientX / width) * 2 - 1, -(clientY / height) * 2 + 1);
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(hitMeshes, false);
      if (hits.length === 0) return null;
      const tabId = hits[0].object.userData.tabId as PortalTabId | undefined;
      if (!tabId) return null;
      return env.interactiveTabs.find((t) => t.id === tabId) || null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      mouseTarget.x = (e.clientX / width) * 2 - 1;
      mouseTarget.y = -(e.clientY / height) * 2 + 1;

      const now = performance.now();
      if (now - lastRaycastMs < 24) return;
      lastRaycastMs = now;

      if (activeWarp || scrollProgressRef.current > 0.16 || isInteractiveDomElement(e.target)) {
        clearHoverCursor();
        return;
      }

      const hitTab = raycastTabsAtClientPoint(e.clientX, e.clientY);
      hoveredTab = hitTab;
      document.body.style.cursor = hitTab ? 'pointer' : '';
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      if (activeWarp || scrollProgressRef.current > 0.16 || isInteractiveDomElement(e.target)) return;
      const hitTab = raycastTabsAtClientPoint(e.clientX, e.clientY);
      if (hitTab) {
        hoveredTab = hitTab;
      }
    };

    const handlePointerClick = (e: MouseEvent) => {
      if (activeWarp || scrollProgressRef.current > 0.16) return;
      if (isInteractiveDomElement(e.target)) return;

      const hitTab = raycastTabsAtClientPoint(e.clientX, e.clientY);
      if (hitTab) {
        e.preventDefault();
        startPortalWarp(hitTab);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('click', handlePointerClick);

    const handleResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const nextRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(nextRatio);
      renderer.setSize(width, height);
      if (composer) {
        composer.setPixelRatio(nextRatio);
        composer.setSize(width, height);
      }
      if (bloomPass) {
        bloomPass.resolution.set(width, height);
      }
      updateResponsiveTabLayout();
    };
    window.addEventListener('resize', handleResize);

    let frameId = 0;
    let isContextLost = false;
    let lastTimeMs = performance.now();
    const startTimeMs = lastTimeMs;

    const tick = () => {
      if (disposed || isContextLost) return;

      const nowMs = performance.now();
      const delta = Math.min(Math.max((nowMs - lastTimeMs) / 1000, 0.001), 0.05);
      const elapsed = (nowMs - startTimeMs) / 1000;
      lastTimeMs = nowMs;

      const scroll = Math.max(0, Math.min(1, scrollProgressRef.current));

      if (scroll > 0.16 && hoveredTab) {
        clearHoverCursor();
      }

      // Smooth pointer parallax
      const motionMult = reducedMotion ? 0 : 1;
      mouseSmoothed.x = THREE.MathUtils.damp(mouseSmoothed.x, mouseTarget.x * motionMult, 4.5, delta);
      mouseSmoothed.y = THREE.MathUtils.damp(mouseSmoothed.y, mouseTarget.y * motionMult, 4.5, delta);

      // Natural scroll-based camera pose
      const scrollCamZ = Math.max(5.2, 9.2 - Math.sin(scroll * Math.PI * 0.85) * 3.2 - scroll * 1.1);
      const scrollCamX = Math.sin(scroll * Math.PI * 2.1) * 2.8 + mouseSmoothed.x * 0.85;
      const scrollCamY = 0.75 + Math.cos(scroll * Math.PI * 1.6) * 1.25 + mouseSmoothed.y * 0.45;

      let warpIntensity = 0;
      let coreBoost = 1;

      if (activeWarp) {
        const progress = Math.min(1, (nowMs - activeWarp.startTimeMs) / activeWarp.durationMs);

        if (progress < 0.28) {
          // Phase 1: Target Lock & 3D Portal Ignition
          const p1 = easeInOutCubic(progress / 0.28);
          camera.position.lerpVectors(_warpStartPos, _warpMidPos, p1 * 0.78);
          _currentLookAt.lerpVectors(_warpStartLook, _tabWorldPos, p1);
          camera.lookAt(_currentLookAt);

          currentRoll = activeWarp.bankSign * 0.14 * p1;
          camera.rotation.z += currentRoll;

          camera.fov = BASE_FOV + p1 * 8;
          camera.updateProjectionMatrix();

          warpIntensity = p1 * 0.36;
          coreBoost = 1 + p1 * 2.8;
        } else if (progress < 0.66) {
          // Phase 2: 3D Portal Breach & Hyper-Warp Tunnel Fly-Through
          const p2 = (progress - 0.28) / 0.38;
          const eased = easeInOutCubic(p2);

          if (activeWarp.lastReportedPhase !== 'warping') {
            activeWarp.lastReportedPhase = 'warping';
            onWarpStateChangeRef.current?.({
              active: true,
              label: activeWarp.label,
              phase: 'warping',
            });
          }

          camera.position.lerpVectors(_warpMidPos, _warpEndPos, eased);
          _currentLookAt.copy(_tabWorldPos).addScaledVector(_tabForward, -10);
          camera.lookAt(_currentLookAt);

          currentRoll = activeWarp.bankSign * (0.14 + Math.sin(p2 * Math.PI) * 0.19);
          camera.rotation.z += currentRoll;

          camera.fov = BASE_FOV + 8 + Math.sin(p2 * Math.PI) * 28;
          camera.updateProjectionMatrix();

          warpIntensity = 0.48 + Math.sin(p2 * Math.PI) * 0.52;
          coreBoost = 4.3;

          if (!activeWarp.hasJumped && progress >= 0.56) {
            activeWarp.hasJumped = true;
            onPortalJumpRef.current(activeWarp.tab.targetSelector);
          }
        } else {
          // Phase 3: Spatial Deceleration & Section Arrival
          const p3 = (progress - 0.66) / 0.34;
          const eased = easeOutExpo(p3);

          if (activeWarp.lastReportedPhase !== 'arriving') {
            activeWarp.lastReportedPhase = 'arriving';
            onWarpStateChangeRef.current?.({
              active: true,
              label: activeWarp.label,
              phase: 'arriving',
            });
          }

          _camTargetPos.set(scrollCamX, scrollCamY, scrollCamZ);
          camera.position.lerpVectors(_warpEndPos, _camTargetPos, eased);
          _camLookTarget.set(mouseSmoothed.x * 0.35, -scroll * 0.35 + mouseSmoothed.y * 0.2, 0);
          _currentLookAt.lerp(_camLookTarget, Math.min(1, delta * 9));
          camera.lookAt(_currentLookAt);

          currentRoll = THREE.MathUtils.damp(currentRoll, 0, 10, delta);
          camera.rotation.z += currentRoll;

          camera.fov = THREE.MathUtils.damp(camera.fov, BASE_FOV, 9, delta);
          camera.updateProjectionMatrix();

          warpIntensity = (1 - eased) * 0.55;
          coreBoost = 1 + (1 - eased) * 2.0;
        }

        // Stream 3D octagonal red warp tunnel around camera's forward vector
        env.warpTunnel.group.visible = warpIntensity > 0.02;
        if (env.warpTunnel.group.visible) {
          env.warpTunnel.group.position.copy(camera.position);
          camera.getWorldDirection(_warpDir);
          _warpQuat.setFromUnitVectors(_forwardZ, _warpDir);
          env.warpTunnel.group.quaternion.copy(_warpQuat);

          env.warpTunnel.ringMaterial.opacity = warpIntensity * 0.78;
          env.warpTunnel.streakMaterial.opacity = warpIntensity * 0.9;

          const speedOffset = (elapsed * 28) % 2.2;
          env.warpTunnel.rings.forEach((ring, rIdx) => {
            const baseZ = ring.userData.baseZ as number;
            ring.position.z = baseZ + speedOffset;
            ring.rotation.z += delta * (rIdx % 2 === 0 ? 1.9 : -1.9);
            const ringScale = 0.85 + warpIntensity * 0.45;
            ring.scale.set(ringScale, ringScale, 1);
          });
          env.warpTunnel.streaks.position.z = (elapsed * 36) % 4.0;
        }

        if (bloomPass) {
          bloomPass.strength = BASE_BLOOM + warpIntensity * 1.05;
        }

        if (progress >= 1) {
          activeWarp = null;
          currentRoll = 0;
          camera.fov = BASE_FOV;
          camera.updateProjectionMatrix();
          env.warpTunnel.group.visible = false;
          if (bloomPass) bloomPass.strength = BASE_BLOOM;
          onWarpStateChangeRef.current?.({
            active: false,
            label: '',
            phase: 'idle',
          });
        }
      } else {
        // Normal smooth scroll choreography
        _camTargetPos.set(scrollCamX, scrollCamY, scrollCamZ);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 3.8, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 3.8, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 3.8, delta);

        _camLookTarget.set(mouseSmoothed.x * 0.35, -scroll * 0.35 + mouseSmoothed.y * 0.2, 0);
        _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _camLookTarget.x, 4.2, delta);
        _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _camLookTarget.y, 4.2, delta);
        _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _camLookTarget.z, 4.2, delta);
        camera.lookAt(_currentLookAt);

        if (Math.abs(camera.fov - BASE_FOV) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, BASE_FOV, 8, delta);
          camera.updateProjectionMatrix();
        }
        if (bloomPass && Math.abs(bloomPass.strength - BASE_BLOOM) > 0.01) {
          bloomPass.strength = THREE.MathUtils.damp(bloomPass.strength, BASE_BLOOM, 6, delta);
        }
        if (env.warpTunnel.group.visible) {
          env.warpTunnel.group.visible = false;
        }
      }

      if (!reducedMotion) {
        const hoverBoost = hoveredTab ? 1.45 : 1.0;
        const speedFactor = coreBoost * hoverBoost;

        // Keep the full spinning 3D Machine Core recessed cleanly behind the Hero tabs (zero occlusion),
        // then smoothly bring it forward to center stage as the user scrolls into the rest of the site
        const heroBlend = 1 - THREE.MathUtils.smoothstep(scroll, 0.04, 0.24);
        const targetCoreY = (isPortraitViewport ? 0.85 : 0.32) * heroBlend;
        const targetCoreZ = (isPortraitViewport ? -2.85 : -2.35) * heroBlend;
        const targetCoreScale = 1 - (isPortraitViewport ? 0.16 : 0.06) * heroBlend;

        core.group.position.y = THREE.MathUtils.damp(core.group.position.y, targetCoreY, 5, delta);
        core.group.position.z = THREE.MathUtils.damp(core.group.position.z, targetCoreZ, 5, delta);
        const nextCoreScale = THREE.MathUtils.damp(core.group.scale.x, targetCoreScale, 5, delta);
        core.group.scale.setScalar(nextCoreScale);

        core.innerCrystal.rotation.y += delta * 0.42 * speedFactor;
        core.innerCrystal.rotation.x += delta * 0.25 * speedFactor;
        core.wireCage.rotation.y -= delta * 0.28 * speedFactor;
        core.wireCage.rotation.z += delta * 0.16 * speedFactor;

        core.gyroRingA.rotation.z += delta * 0.55 * speedFactor;
        core.gyroRingA.rotation.y += delta * 0.22 * speedFactor;
        core.gyroRingB.rotation.x -= delta * 0.42 * speedFactor;
        core.gyroRingB.rotation.z += delta * 0.18 * speedFactor;
        core.gyroRingC.rotation.y += delta * 0.35 * speedFactor;
        core.gyroRingC.rotation.x += delta * 0.14 * speedFactor;

        core.statorGroup.rotation.y = -elapsed * 0.12 - scroll * 1.8;
        core.satellitesGroup.rotation.y += delta * 0.38 * speedFactor;
        core.satellitesGroup.rotation.x = Math.sin(elapsed * 0.4) * 0.18;

        // Subtle crimson volumetric pulse (calibrated so hero typography stays razor sharp)
        const pulse = 1 + Math.sin(elapsed * 2.2) * 0.07 + warpIntensity * 0.42;
        core.coreHalo.scale.set(5.2 * pulse, 5.2 * pulse, 1);
        core.coreLight.intensity = 14 + Math.sin(elapsed * 2.4) * 3 + scroll * 6 + warpIntensity * 28;

        for (const mat of env.pulseMaterials) {
          mat.uniforms.uTime.value = elapsed * (1 + warpIntensity * 0.8);
        }

        // The 3 Main Interactive Three.js 3D Navigation Tabs — cleanly in front of the core
        const heroVisibility = 1 - THREE.MathUtils.smoothstep(scroll, 0.04, 0.17);
        for (const tab of env.interactiveTabs) {
          const isHovered = hoveredTab === tab;
          const isActivated = activeWarp?.tab === tab;

          tab.hoverAmount = THREE.MathUtils.damp(tab.hoverAmount, isHovered ? 1 : 0, 8.5, delta);
          tab.activateAmount = THREE.MathUtils.damp(
            tab.activateAmount,
            isActivated ? 1 : 0,
            7.5,
            delta
          );

          const respX = (tab.group.userData.responsiveX as number | undefined) ?? tab.basePos.x;
          const respY = (tab.group.userData.responsiveY as number | undefined) ?? tab.basePos.y;
          const respZ = (tab.group.userData.responsiveZ as number | undefined) ?? tab.basePos.z;
          const respRotY = (tab.group.userData.responsiveRotY as number | undefined) ?? tab.baseRotY;
          const respRotX = (tab.group.userData.responsiveRotX as number | undefined) ?? tab.baseRotX;
          const respScale = (tab.group.userData.responsiveScale as number | undefined) ?? 1;

          const effectiveOpacity = Math.max(heroVisibility, tab.activateAmount);
          tab.group.visible = effectiveOpacity > 0.02;

          const hoverLiftZ = tab.hoverAmount * 0.46 + tab.activateAmount * 0.78;
          const floatY = Math.sin(elapsed * 1.15 + tab.phase) * 0.045;

          tab.group.position.x = THREE.MathUtils.damp(tab.group.position.x, respX, 7, delta);
          tab.group.position.y = THREE.MathUtils.damp(
            tab.group.position.y,
            respY + floatY + tab.hoverAmount * 0.05,
            7,
            delta
          );
          tab.group.position.z = THREE.MathUtils.damp(
            tab.group.position.z,
            respZ + hoverLiftZ,
            8,
            delta
          );

          const targetScale = respScale * (1 + tab.hoverAmount * 0.075 + tab.activateAmount * 0.15);
          tab.group.scale.setScalar(
            THREE.MathUtils.damp(tab.group.scale.x, targetScale, 8, delta)
          );

          const targetRotY = respRotY * (1 - tab.hoverAmount * 0.4) + mouseSmoothed.x * 0.045;
          const targetRotX = respRotX + mouseSmoothed.y * 0.035;
          tab.group.rotation.y = THREE.MathUtils.damp(tab.group.rotation.y, targetRotY, 7, delta);
          tab.group.rotation.x = THREE.MathUtils.damp(tab.group.rotation.x, targetRotX, 7, delta);

          // Solid dark obsidian backing stays opaque in Hero and fades smoothly when scrolling down
          tab.rearMaterial.opacity = 0.96 * effectiveOpacity;
          tab.rearMaterial.depthWrite = effectiveOpacity > 0.55;

          // Expand 3D corner brackets outward when hovered / opening portal
          const bracketScale = 1 + tab.hoverAmount * 0.06 + tab.activateAmount * 0.24;
          tab.bracketGroup.scale.set(bracketScale, bracketScale, 1);
          tab.bracketMaterial.opacity = (0.85 + tab.hoverAmount * 0.15) * effectiveOpacity;
          tab.frameMaterial.opacity = (0.74 + tab.hoverAmount * 0.26) * effectiveOpacity;

          tab.screenMaterial.uniforms.uTime.value = elapsed;
          tab.screenMaterial.uniforms.uHover.value = tab.hoverAmount;
          tab.screenMaterial.uniforms.uActivate.value = tab.activateAmount;
          tab.screenMaterial.uniforms.uOpacity.value = 1.0 * effectiveOpacity;
        }

        for (const panel of env.hologramPanels) {
          const mat = panel.material as THREE.ShaderMaterial;
          mat.uniforms.uTime.value = elapsed;
          panel.position.y =
            (panel.userData.baseY as number) +
            Math.sin(elapsed * 1.0 + (panel.userData.phase as number)) * 0.16;
        }

        env.particles.rotation.y = elapsed * 0.03 + mouseSmoothed.x * 0.06;
        env.particles.rotation.x = mouseSmoothed.y * 0.04;

        const contactBlend = THREE.MathUtils.smoothstep(scroll, 0.72, 0.98);
        const waveCycle = (elapsed * 0.55) % 1;
        const waveScale = 1 + waveCycle * 8.5;
        env.pulseWaveMesh.scale.set(waveScale, waveScale, 1);
        (env.pulseWaveMesh.material as THREE.MeshBasicMaterial).opacity =
          contactBlend * (1 - waveCycle) * 0.65;
      }

      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(renderer, tick, (id) => {
          frameId = id;
        });
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearHoverCursor();
      setContextLost(true);
    };

    const onContextRestored = () => {
      isContextLost = false;
      lastTimeMs = performance.now();
      setContextLost(false);
      tick();
    };

    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearHoverCursor();
      interactiveTabsRef.current = [];
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('click', handlePointerClick);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      disposeObject3D(scene);
      envTarget.dispose();
      composer?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [scrollProgressRef]);

  return (
    <div className="fixed inset-0 z-0 pointer-events-none bg-[#000000]">
      <div ref={mountRef} className={`w-full h-full ${contextLost ? 'opacity-0' : 'opacity-100'}`} />
      {contextLost && (
        <div
          className="absolute inset-0 w-full h-full"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(255,0,0,0.18) 0%, rgba(139,0,0,0.08) 32%, #000000 72%)',
          }}
        />
      )}
      {/* Light subtle edge vignette so all 3 WebGL 3D tabs remain vivid & ultra-legible */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0.05) 0%, rgba(0,0,0,0.18) 72%, rgba(0,0,0,0.42) 100%)',
        }}
      />
    </div>
  );
};
