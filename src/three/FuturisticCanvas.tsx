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
import { buildSdsLogo3D } from './SdsLogoBuilder';
import {
  buildCircuitEnvironment,
  InteractiveTabHandle,
  INTERACTIVE_TAB_WIDTH,
  INTERACTIVE_TAB_HEIGHT,
} from './CircuitEnvironment';

// Module-scoped reusable math helpers to guarantee zero GC in the animation loop
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 0.15, 0);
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
const _forgedColor = new THREE.Color(0x160404);
const _ignitedColor = new THREE.Color(0xdc0606);

export type IntroStage = 'forging' | 'boom' | 'revealed';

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
  onIntroStageChange?: (stage: IntroStage) => void;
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

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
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

const INTRO_BOOM_TIME = 1.25;
const INTRO_REVEAL_TIME = 1.72;
const INTRO_INTERACT_TIME = 2.08;

export const FuturisticCanvas: React.FC<FuturisticCanvasProps> = ({
  scrollProgressRef,
  tabSpecs,
  onPortalJump,
  onWarpStateChange,
  onIntroStageChange,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);

  // Store live callbacks & tab specs in refs so language changes never rebuild the WebGLRenderer
  const tabSpecsRef = useRef<PortalTabVisualSpec[]>(tabSpecs);
  const onPortalJumpRef = useRef(onPortalJump);
  const onWarpStateChangeRef = useRef(onWarpStateChange);
  const onIntroStageChangeRef = useRef(onIntroStageChange);
  const interactiveTabsRef = useRef<InteractiveTabHandle[]>([]);

  useEffect(() => {
    onPortalJumpRef.current = onPortalJump;
  }, [onPortalJump]);

  useEffect(() => {
    onWarpStateChangeRef.current = onWarpStateChange;
  }, [onWarpStateChange]);

  useEffect(() => {
    onIntroStageChangeRef.current = onIntroStageChange;
  }, [onIntroStageChange]);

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
      onIntroStageChangeRef.current?.('revealed');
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
    scene.fog = new THREE.FogExp2(0x000000, 0.032);

    const BASE_FOV = 48;
    const camera = new THREE.PerspectiveCamera(BASE_FOV, width / height, 0.1, 130);

    // Skip intro animation automatically if reduced motion is enabled or page loaded scrolled down
    const skipIntroInitially = reducedMotion || window.scrollY > 40;
    let introStage: IntroStage = skipIntroInitially ? 'revealed' : 'forging';
    let introElapsed = skipIntroInitially ? 10 : 0;

    if (skipIntroInitially) {
      camera.position.set(0, 2.0, 9.2);
      _currentLookAt.set(0, 0, 0);
      onIntroStageChangeRef.current?.('revealed');
    } else {
      camera.position.set(0, 0.25, 8.4);
      _currentLookAt.set(0, 0.15, 0);
      onIntroStageChangeRef.current?.('forging');
    }

    // Studio environment reflections for metallic carbon-steel + glowing crimson bevels
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Lighting rig: strictly monochrome dark + crimson/red key & rim lights
    const hemiLight = new THREE.HemisphereLight(0x3a0606, 0x050505, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(5, 8, 9);
    scene.add(keyLight);

    const rimLightLeft = new THREE.DirectionalLight(0xff0000, 2.8);
    rimLightLeft.position.set(-8, 4, -4);
    scene.add(rimLightLeft);

    const rimLightRight = new THREE.DirectionalLight(0xff2020, 2.4);
    rimLightRight.position.set(8, -2, -5);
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

    // Build 3D Sculpted SDS Logo Emblem + Circuit Environment
    const sds = buildSdsLogo3D(glowTex, roughnessTex);
    scene.add(sds.group);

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

    let isPortraitViewport = width / Math.max(1, height) < 1.05;
    let sdsIntroScale = 1.0;
    let sdsHeroScale = 1.0;

    /**
     * Exact perspective-frustum organizer for both the 3D SDS emblem and the 3 interactive 3D tabs:
     * - Guarantees the 3D SDS emblem fits cleanly on narrow mobile phones without cropping.
     * - Places the 3 interactive 3D tabs cleanly in front of the 3D SDS emblem with zero overlap.
     */
    const updateResponsiveLayout = (immediate = false) => {
      const aspect = width / Math.max(1, height);
      isPortraitViewport = aspect < 1.05;
      const fovRad = THREE.MathUtils.degToRad(BASE_FOV);

      // Fit the 6.8-unit wide 3D SDS emblem comfortably inside the intro frustum on both phone and desktop
      const introHalfH = 7.8 * Math.tan(fovRad * 0.5);
      const introHalfW = introHalfH * aspect;
      sdsIntroScale = THREE.MathUtils.clamp((introHalfW * 1.72) / 6.8, 0.44, 1.12);

      const heroBackHalfH = (9.2 + 2.65) * Math.tan(fovRad * 0.5);
      const heroBackHalfW = heroBackHalfH * aspect;
      sdsHeroScale = isPortraitViewport
        ? THREE.MathUtils.clamp((heroBackHalfW * 1.72) / 6.8, 0.54, 0.92)
        : THREE.MathUtils.clamp((heroBackHalfW * 1.12) / 6.8, 0.85, 1.24);

      const camZ0 = 9.2;
      const camY0 = 2.0;
      const sightLen = Math.hypot(camY0, camZ0);

      if (isPortraitViewport) {
        const zBase = 3.25;
        const distAlongRay = ((camZ0 - zBase) / camZ0) * sightLen;
        const yAxis = camY0 * (zBase / camZ0);
        const halfH = distAlongRay * Math.tan(fovRad * 0.5);
        const halfW = halfH * aspect;

        const maxScaleW = (halfW * 1.78) / INTERACTIVE_TAB_WIDTH;
        const availableH = halfH * 0.98;
        const maxScaleH = availableH / (INTERACTIVE_TAB_HEIGHT * 3.28);
        const tabScale = THREE.MathUtils.clamp(Math.min(maxScaleW, maxScaleH), 0.34, 0.76);

        const tabH = INTERACTIVE_TAB_HEIGHT * tabScale;
        const gap = Math.max(0.11, tabH * 0.14);
        const stepY = tabH + gap;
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
    updateResponsiveLayout(true);

    // Initialize SDS logo state immediately for frame 0
    if (skipIntroInitially) {
      sds.pieces.forEach((p) => {
        p.group.position.copy(p.targetPos);
        p.group.rotation.set(0, 0, 0);
      });
      sds.bodyMaterial.color.copy(_ignitedColor);
      sds.bodyMaterial.emissiveIntensity = 1.35;
      sds.circuitMaterial.emissiveIntensity = 1.35;
      sds.forgeSparks.visible = false;
      sds.coreHalo.material.opacity = 0.26;
      sds.coreLight.intensity = 16;
      sds.group.position.set(
        0,
        isPortraitViewport ? 1.45 : 0.72,
        isPortraitViewport ? -2.9 : -2.65
      );
      sds.group.scale.setScalar(sdsHeroScale);
    } else {
      sds.group.position.set(0, 0.15, 0);
      sds.group.scale.setScalar(sdsIntroScale);
      for (const tab of env.interactiveTabs) {
        tab.group.visible = false;
        tab.rearMaterial.depthWrite = false;
      }
    }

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
    const BASE_BLOOM = 0.38;
    if (!isSoftwareGl && !isMobile) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        BASE_BLOOM,
        0.44,
        0.7
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    // Pre-warm shaders
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer tracking, scroll-safe raycasting, & 3D portal fly-through warp state
    const mouseTarget = { x: 0, y: 0 };
    const mouseSmoothed = { x: 0, y: 0 };
    let hoveredTab: InteractiveTabHandle | null = null;
    let lastRaycastMs = 0;
    let activeWarp: ActiveWarpSequence | null = null;
    let currentRoll = 0;

    // Track pointer down coordinates & scrollY so dragging/scrolling NEVER triggers an accidental tab click
    let pointerDownX = 0;
    let pointerDownY = 0;
    let pointerDownScrollY = 0;

    const getHeroScrollRatio = (): number => {
      return window.scrollY / Math.max(1, window.innerHeight);
    };

    const areTabsInteractiveNow = (): boolean => {
      if (activeWarp) return false;
      if (introStage !== 'revealed' || introElapsed < INTRO_INTERACT_TIME) return false;
      // Lock out clicks as soon as the user scrolls past the Hero tabs
      if (getHeroScrollRatio() > 0.28) return false;
      return true;
    };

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

      _warpStartPos.copy(camera.position);
      _warpStartLook.copy(_currentLookAt);
      tab.group.getWorldPosition(_tabWorldPos);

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
      if (!areTabsInteractiveNow()) return null;
      _pointerNdc.set((clientX / width) * 2 - 1, -(clientY / height) * 2 + 1);
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(hitMeshes, false);
      if (hits.length === 0) return null;
      const tabId = hits[0].object.userData.tabId as PortalTabId | undefined;
      if (!tabId) return null;
      const found = env.interactiveTabs.find((t) => t.id === tabId) || null;
      return found && found.group.visible ? found : null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      mouseTarget.x = (e.clientX / width) * 2 - 1;
      mouseTarget.y = -(e.clientY / height) * 2 + 1;

      const now = performance.now();
      if (now - lastRaycastMs < 24) return;
      lastRaycastMs = now;

      if (!areTabsInteractiveNow() || isInteractiveDomElement(e.target)) {
        clearHoverCursor();
        return;
      }

      const hitTab = raycastTabsAtClientPoint(e.clientX, e.clientY);
      hoveredTab = hitTab;
      document.body.style.cursor = hitTab ? 'pointer' : '';
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      pointerDownScrollY = window.scrollY;

      if (e.pointerType === 'mouse') return;
      if (!areTabsInteractiveNow() || isInteractiveDomElement(e.target)) return;
      const hitTab = raycastTabsAtClientPoint(e.clientX, e.clientY);
      if (hitTab) {
        hoveredTab = hitTab;
      }
    };

    const handlePointerClick = (e: MouseEvent) => {
      if (!areTabsInteractiveNow()) return;
      if (isInteractiveDomElement(e.target)) return;

      // Reject clicks if user dragged or scrolled between pointerdown and click
      const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      const scrollDelta = Math.abs(window.scrollY - pointerDownScrollY);
      if (dragDist > 10 || scrollDelta > 6) return;

      const hitTab = raycastTabsAtClientPoint(e.clientX, e.clientY);
      if (hitTab) {
        e.preventDefault();
        startPortalWarp(hitTab);
      }
    };

    // If user starts scrolling during the opening intro, gracefully complete the intro so scrolling is never blocked
    const handleScrollDuringIntro = () => {
      if (introStage !== 'revealed' && window.scrollY > 36) {
        introElapsed = Math.max(introElapsed, INTRO_INTERACT_TIME + 0.5);
        introStage = 'revealed';
        onIntroStageChangeRef.current?.('revealed');
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('click', handlePointerClick);
    window.addEventListener('scroll', handleScrollDuringIntro, { passive: true });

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
      updateResponsiveLayout();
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

      if (!reducedMotion) {
        introElapsed += delta;
      }

      // Advance opening intro stage cleanly: forging -> boom -> revealed
      if (introStage === 'forging' && introElapsed >= INTRO_BOOM_TIME) {
        introStage = 'boom';
        onIntroStageChangeRef.current?.('boom');
      }
      if (introStage === 'boom' && introElapsed >= INTRO_REVEAL_TIME) {
        introStage = 'revealed';
        onIntroStageChangeRef.current?.('revealed');
      }

      const scroll = Math.max(0, Math.min(1, scrollProgressRef.current));
      const heroScrollRatio = getHeroScrollRatio();

      // Clear hover state immediately if scrolled past the tabs
      if (!areTabsInteractiveNow() && hoveredTab) {
        clearHoverCursor();
      }

      // Smooth pointer parallax
      const motionMult = reducedMotion ? 0 : 1;
      mouseSmoothed.x = THREE.MathUtils.damp(mouseSmoothed.x, mouseTarget.x * motionMult, 4.5, delta);
      mouseSmoothed.y = THREE.MathUtils.damp(mouseSmoothed.y, mouseTarget.y * motionMult, 4.5, delta);

      // Scroll-based camera pose once revealed
      const scrollCamZ = Math.max(5.8, 9.2 - Math.sin(scroll * Math.PI * 0.85) * 2.4 - scroll * 0.9);
      const scrollCamX = Math.sin(scroll * Math.PI * 1.8) * 2.1 + mouseSmoothed.x * 0.75;
      const scrollCamY = 0.75 + Math.cos(scroll * Math.PI * 1.6) * 1.25 + mouseSmoothed.y * 0.42;

      let warpIntensity = 0;
      let boomBloomBoost = 0;

      // --- 1. 3D SDS EMBLEM FORGING, BOOM IGNITION & LIVING SCULPTURAL ANIMATION ---
      if (introElapsed < INTRO_BOOM_TIME) {
        // PHASE 1: FORGING — 3D SDS letters & circuit traces fly in and lock together like molten cyber steel
        const forgeOverall = introElapsed / INTRO_BOOM_TIME;
        for (const piece of sds.pieces) {
          const localP = easeOutCubic((introElapsed - piece.delay) / piece.duration);
          piece.group.position.lerpVectors(piece.startPos, piece.targetPos, localP);
          piece.group.rotation.set(
            piece.startRot.x * (1 - localP),
            piece.startRot.y * (1 - localP),
            piece.startRot.z * (1 - localP)
          );
        }

        sds.bodyMaterial.color.copy(_forgedColor);
        sds.bodyMaterial.emissiveIntensity = 0.16 + forgeOverall * 0.42;
        sds.wireMaterial.opacity = 0.85 + Math.sin(elapsed * 24) * 0.15;
        sds.circuitMaterial.emissiveIntensity = 0.35 + forgeOverall * 0.85;
        sds.coreHalo.material.opacity = 0.08 + forgeOverall * 0.14;
        sds.coreLight.intensity = 4 + forgeOverall * 10;

        // Converging forging energy sparks spiraling inward into the assembling SDS core
        sds.forgeSparks.visible = true;
        const posAttr = sds.forgeSparks.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const count = sds.sparkBaseRadius.length;
        const inwardScale = Math.max(0.08, 1 - easeInOutCubic(forgeOverall));
        const swirlAngle = forgeOverall * 2.4;
        const cosA = Math.cos(swirlAngle);
        const sinA = Math.sin(swirlAngle);

        for (let i = 0; i < count; i++) {
          const r = sds.sparkBaseRadius[i] * inwardScale;
          const dx = sds.sparkDirs[i * 3];
          const dy = sds.sparkDirs[i * 3 + 1];
          const dz = sds.sparkDirs[i * 3 + 2];
          arr[i * 3] = (dx * cosA - dz * sinA) * r;
          arr[i * 3 + 1] = dy * r;
          arr[i * 3 + 2] = (dx * sinA + dz * cosA) * r;
        }
        posAttr.needsUpdate = true;
        sds.forgeSparkMat.opacity = 0.55 + forgeOverall * 0.45;
        sds.forgeSparkMat.size = 0.22 + forgeOverall * 0.12;

        // Subtle dramatic build rotation while forging
        sds.group.position.set(0, 0.15, 0);
        sds.group.scale.setScalar(sdsIntroScale);
        sds.group.rotation.set(
          0.08 * (1 - forgeOverall),
          -0.28 * (1 - forgeOverall),
          0
        );
      } else {
        // Ensure all SDS pieces are 100% locked into assembled position
        for (const piece of sds.pieces) {
          piece.group.position.copy(piece.targetPos);
          piece.group.rotation.set(0, 0, 0);
        }

        const timeSinceBoom = introElapsed - INTRO_BOOM_TIME;
        const boomPeak = Math.exp(-timeSinceBoom * 4.4);
        const boomFlash = Math.exp(-timeSinceBoom * 7.5);
        boomBloomBoost = boomPeak * 1.05;

        // PHASE 2 BOOM -> LIVING GLOWING RED SDS MATERIAL
        sds.bodyMaterial.color.copy(_ignitedColor);
        const livingPulse = Math.sin(elapsed * 2.4) * 0.16;
        sds.bodyMaterial.emissiveIntensity = 1.25 + livingPulse + boomPeak * 2.35 + warpIntensity * 1.2;
        sds.wireMaterial.opacity = 0.72 + boomPeak * 0.28;
        sds.circuitMaterial.emissiveIntensity = 1.3 + Math.sin(elapsed * 3.1) * 0.22 + boomPeak * 1.9;

        // Sequential glowing energy wave across the 5 top-right & 5 bottom-left SDS dash bars
        sds.dashMaterials.forEach((mat, idx) => {
          const wave = Math.sin(elapsed * 4.6 - idx * 0.75) * 0.5 + 0.5;
          mat.emissiveIntensity = 0.85 + wave * 1.15 + boomPeak * 2.2;
        });

        // Expanding 3D BOOM Shockwave Rings (0.0s -> 0.85s after BOOM)
        if (timeSinceBoom < 0.9) {
          const ringP = easeOutExpo(timeSinceBoom / 0.85);
          sds.shockwaveRingA.visible = true;
          sds.shockwaveRingA.scale.setScalar(0.35 + ringP * 11.2);
          sds.shockwaveMatA.opacity = Math.max(0, (1 - ringP) * 0.95);

          sds.shockwaveRingB.visible = true;
          sds.shockwaveRingB.scale.setScalar(0.25 + ringP * 8.4);
          sds.shockwaveRingB.rotation.z = ringP * 1.3;
          sds.shockwaveMatB.opacity = Math.max(0, (1 - ringP) * 0.78);
        } else {
          sds.shockwaveRingA.visible = false;
          sds.shockwaveRingB.visible = false;
        }

        // Radial Boom Spark Burst exploding outward from SDS (0.0s -> 1.1s after BOOM)
        if (timeSinceBoom < 1.15 && !skipIntroInitially) {
          sds.forgeSparks.visible = true;
          const burstP = easeOutExpo(timeSinceBoom / 1.1);
          const posAttr = sds.forgeSparks.geometry.getAttribute('position') as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const count = sds.sparkBaseRadius.length;
          for (let i = 0; i < count; i++) {
            const r = 0.25 + sds.sparkBaseRadius[i] * burstP * 2.85;
            arr[i * 3] = sds.sparkDirs[i * 3] * r;
            arr[i * 3 + 1] = sds.sparkDirs[i * 3 + 1] * r;
            arr[i * 3 + 2] = sds.sparkDirs[i * 3 + 2] * r;
          }
          posAttr.needsUpdate = true;
          sds.forgeSparkMat.opacity = Math.max(0, (1 - burstP) * 0.95);
          sds.forgeSparkMat.size = 0.34 * (1 - burstP * 0.5);
        } else {
          sds.forgeSparks.visible = false;
        }

        // Volumetric red backlight halo & sculptural lights
        const haloPulse = 1 + Math.sin(elapsed * 2.2) * 0.06 + boomFlash * 0.45;
        sds.coreHalo.scale.set(9.4 * haloPulse, 4.8 * haloPulse, 1);
        sds.coreHalo.material.opacity = 0.24 + boomPeak * 0.36;
        sds.coreLight.intensity = 15 + Math.sin(elapsed * 2.4) * 3 + boomPeak * 34;
        sds.accentLightLeft.intensity = 4.5 + boomPeak * 12;
        sds.accentLightRight.intensity = 4.5 + boomPeak * 12;

        // Smooth SDS spatial staging: Center hero stage during BOOM -> glides behind Hero tabs -> persistent 3D backdrop on scroll
        if (introElapsed < INTRO_REVEAL_TIME) {
          const recoilPop = 1 + boomFlash * 0.09;
          sds.group.position.set(0, 0.15, boomFlash * 0.35);
          sds.group.scale.setScalar(sdsIntroScale * recoilPop);
          sds.group.rotation.set(0, Math.sin(timeSinceBoom * 3.5) * 0.04, 0);
        } else {
          const heroBlend = 1 - THREE.MathUtils.smoothstep(heroScrollRatio, 0.08, 0.85);
          const targetSdsY =
            (isPortraitViewport ? 1.45 : 0.72) * heroBlend +
            0.12 * (1 - heroBlend) +
            Math.sin(elapsed * 1.05) * 0.08;
          const targetSdsZ = (isPortraitViewport ? -2.9 : -2.65) * heroBlend + -1.85 * (1 - heroBlend);
          const targetSdsScale = sdsHeroScale * (0.94 + 0.06 * (1 - heroBlend));

          sds.group.position.y = THREE.MathUtils.damp(sds.group.position.y, targetSdsY, 3.8, delta);
          sds.group.position.z = THREE.MathUtils.damp(sds.group.position.z, targetSdsZ, 3.8, delta);
          const nextScale = THREE.MathUtils.damp(sds.group.scale.x, targetSdsScale, 3.8, delta);
          sds.group.scale.setScalar(nextScale);

          // Graceful sculptural 3D sway so "SDS" always reads clearly while feeling unmistakably 3D
          const targetRotY =
            Math.sin(elapsed * 0.48) * 0.22 +
            Math.sin(scroll * Math.PI * 1.8) * 0.32 +
            mouseSmoothed.x * 0.16;
          const targetRotX =
            Math.cos(elapsed * 0.38) * 0.07 - mouseSmoothed.y * 0.08;

          sds.group.rotation.y = THREE.MathUtils.damp(sds.group.rotation.y, targetRotY, 4.2, delta);
          sds.group.rotation.x = THREE.MathUtils.damp(sds.group.rotation.x, targetRotX, 4.2, delta);
        }
      }

      // --- 2. CAMERA CHOREOGRAPHY (INTRO -> WARP PORTAL -> NORMAL SCROLL) ---
      if (activeWarp) {
        const progress = Math.min(1, (nowMs - activeWarp.startTimeMs) / activeWarp.durationMs);

        if (progress < 0.28) {
          const p1 = easeInOutCubic(progress / 0.28);
          camera.position.lerpVectors(_warpStartPos, _warpMidPos, p1 * 0.78);
          _currentLookAt.lerpVectors(_warpStartLook, _tabWorldPos, p1);
          camera.lookAt(_currentLookAt);

          currentRoll = activeWarp.bankSign * 0.14 * p1;
          camera.rotation.z += currentRoll;

          camera.fov = BASE_FOV + p1 * 8;
          camera.updateProjectionMatrix();

          warpIntensity = p1 * 0.36;
        } else if (progress < 0.66) {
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

          if (!activeWarp.hasJumped && progress >= 0.56) {
            activeWarp.hasJumped = true;
            onPortalJumpRef.current(activeWarp.tab.targetSelector);
          }
        } else {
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
      } else if (introElapsed < INTRO_REVEAL_TIME) {
        // Intro Camera: Smooth push-in during SDS forging + crisp recoil punch on BOOM!
        const forgeP = Math.min(1, introElapsed / INTRO_BOOM_TIME);
        const boomElapsed = Math.max(0, introElapsed - INTRO_BOOM_TIME);
        const boomPunch = introElapsed >= INTRO_BOOM_TIME ? Math.exp(-boomElapsed * 7.5) : 0;
        const microShakeX =
          introElapsed >= INTRO_BOOM_TIME ? Math.sin(boomElapsed * 64) * 0.07 * boomPunch : 0;
        const microShakeY =
          introElapsed >= INTRO_BOOM_TIME ? Math.cos(boomElapsed * 52) * 0.05 * boomPunch : 0;

        const targetZ = 8.4 - easeOutCubic(forgeP) * 0.95 + boomPunch * 0.55;
        camera.position.set(microShakeX, 0.25 + microShakeY, targetZ);
        _currentLookAt.set(0, 0.15, 0);
        camera.lookAt(_currentLookAt);

        camera.fov = BASE_FOV + boomPunch * 5.5;
        camera.updateProjectionMatrix();

        if (bloomPass) {
          bloomPass.strength = BASE_BLOOM + boomBloomBoost;
        }
      } else {
        // Normal smooth Hero & Scroll camera choreography
        _camTargetPos.set(scrollCamX, scrollCamY, scrollCamZ);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 3.6, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 3.6, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 3.6, delta);

        _camLookTarget.set(mouseSmoothed.x * 0.35, -scroll * 0.35 + mouseSmoothed.y * 0.2, 0);
        _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _camLookTarget.x, 4.2, delta);
        _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _camLookTarget.y, 4.2, delta);
        _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _camLookTarget.z, 4.2, delta);
        camera.lookAt(_currentLookAt);

        if (Math.abs(camera.fov - BASE_FOV) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, BASE_FOV, 8, delta);
          camera.updateProjectionMatrix();
        }
        if (bloomPass) {
          const targetBloom = BASE_BLOOM + boomBloomBoost;
          bloomPass.strength = THREE.MathUtils.damp(bloomPass.strength, targetBloom, 6, delta);
        }
        if (env.warpTunnel.group.visible) {
          env.warpTunnel.group.visible = false;
        }
      }

      // --- 3. CIRCUIT ENVIRONMENT & SCROLL-GATED 3D NAVIGATION TABS ---
      if (!reducedMotion) {
        for (const mat of env.pulseMaterials) {
          mat.uniforms.uTime.value = elapsed * (1 + warpIntensity * 0.8);
        }

        // Scroll-away disappearance & staggered technological 3D pop-in when scrolling back up:
        // Each 3D tab staggers slightly (01 -> 02 -> 03) with crisp 3D depth unfold and glowing edge flare.
        env.interactiveTabs.forEach((tab, idx) => {
          const isHovered = hoveredTab === tab;
          const isActivated = activeWarp?.tab === tab;

          tab.hoverAmount = THREE.MathUtils.damp(tab.hoverAmount, isHovered ? 1 : 0, 8.5, delta);
          tab.activateAmount = THREE.MathUtils.damp(
            tab.activateAmount,
            isActivated ? 1 : 0,
            7.5,
            delta
          );

          // Per-tab staggered scroll window so tabs retract smoothly on scroll down & cascade back up technologically
          const staggerOffset = idx * 0.045;
          const scrollTabVisibility =
            1 - THREE.MathUtils.smoothstep(heroScrollRatio, 0.08 + staggerOffset, 0.34 + staggerOffset);

          // Staggered post-boom reveal (01 -> 02 -> 03) right after the SDS boom ignition
          const tabIntroDelay = INTRO_REVEAL_TIME + 0.08 + idx * 0.12;
          const introReveal = skipIntroInitially
            ? 1
            : easeOutCubic((introElapsed - tabIntroDelay) / 0.56);

          // Smooth damped presence so scroll pop-in/out feels fluid and cinematic like a holographic console
          const rawPresence = Math.max(scrollTabVisibility * introReveal, tab.activateAmount);
          const prevPresence = (tab.group.userData.smoothPresence as number | undefined) ?? 0;
          const smoothPresence = THREE.MathUtils.damp(
            prevPresence,
            rawPresence,
            rawPresence > prevPresence ? 7.5 : 10.5,
            delta
          );
          tab.group.userData.smoothPresence = smoothPresence;

          const effectiveOpacity = Math.max(smoothPresence, tab.activateAmount);
          const isVisible = effectiveOpacity > 0.025;
          tab.group.visible = isVisible;

          if (!isVisible) {
            tab.rearMaterial.depthWrite = false;
            return;
          }

          const respX = (tab.group.userData.responsiveX as number | undefined) ?? tab.basePos.x;
          const respY = (tab.group.userData.responsiveY as number | undefined) ?? tab.basePos.y;
          const respZ = (tab.group.userData.responsiveZ as number | undefined) ?? tab.basePos.z;
          const respRotY = (tab.group.userData.responsiveRotY as number | undefined) ?? tab.baseRotY;
          const respRotX = (tab.group.userData.responsiveRotX as number | undefined) ?? tab.baseRotX;
          const respScale = (tab.group.userData.responsiveScale as number | undefined) ?? 1;

          // Subtle glowing rim pulse while actively materializing in 3D space
          const popFlare = Math.sin(Math.min(1, smoothPresence) * Math.PI) * 0.45;

          const retractOffsetY = (1 - smoothPresence) * -0.78;
          const retractOffsetZ = (1 - smoothPresence) * -1.75;
          const hoverLiftZ = tab.hoverAmount * 0.46 + tab.activateAmount * 0.78;
          const floatY = Math.sin(elapsed * 1.15 + tab.phase) * 0.045;

          tab.group.position.x = THREE.MathUtils.damp(tab.group.position.x, respX, 8, delta);
          tab.group.position.y = THREE.MathUtils.damp(
            tab.group.position.y,
            respY + floatY + tab.hoverAmount * 0.05 + retractOffsetY,
            8.5,
            delta
          );
          tab.group.position.z = THREE.MathUtils.damp(
            tab.group.position.z,
            respZ + hoverLiftZ + retractOffsetZ,
            8.5,
            delta
          );

          const scalePresence = 0.72 + 0.28 * smoothPresence;
          const targetScale =
            respScale * scalePresence * (1 + tab.hoverAmount * 0.075 + tab.activateAmount * 0.15);
          tab.group.scale.setScalar(
            THREE.MathUtils.damp(tab.group.scale.x, targetScale, 8.5, delta)
          );

          const targetRotY = respRotY * (1 - tab.hoverAmount * 0.4) + mouseSmoothed.x * 0.045;
          const targetRotX = respRotX + mouseSmoothed.y * 0.035 + (1 - smoothPresence) * 0.36;
          tab.group.rotation.y = THREE.MathUtils.damp(tab.group.rotation.y, targetRotY, 7.5, delta);
          tab.group.rotation.x = THREE.MathUtils.damp(tab.group.rotation.x, targetRotX, 7.5, delta);

          // Solid dark obsidian backing stays opaque when visible, cleanly drops depthWrite while fading
          tab.rearMaterial.opacity = 0.96 * effectiveOpacity;
          tab.rearMaterial.depthWrite = effectiveOpacity > 0.65;

          const bracketScale = 1 + tab.hoverAmount * 0.06 + tab.activateAmount * 0.24 + popFlare * 0.08;
          tab.bracketGroup.scale.set(bracketScale, bracketScale, 1);
          tab.bracketMaterial.opacity = Math.min(1, (0.85 + tab.hoverAmount * 0.15 + popFlare) * effectiveOpacity);
          tab.frameMaterial.opacity = Math.min(1, (0.74 + tab.hoverAmount * 0.26 + popFlare) * effectiveOpacity);

          tab.screenMaterial.uniforms.uTime.value = elapsed;
          tab.screenMaterial.uniforms.uHover.value = Math.min(1, tab.hoverAmount + popFlare * 0.65);
          tab.screenMaterial.uniforms.uActivate.value = tab.activateAmount;
          tab.screenMaterial.uniforms.uOpacity.value = 1.0 * effectiveOpacity;
        });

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
      } else {
        // Reduced-motion mode still hides the 3D tabs cleanly when scrolling past Hero
        const scrollTabVisibility = heroScrollRatio <= 0.32 ? 1 : 0;
        for (const tab of env.interactiveTabs) {
          tab.group.visible = scrollTabVisibility > 0;
          tab.rearMaterial.depthWrite = scrollTabVisibility > 0;
        }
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
      onIntroStageChangeRef.current?.('revealed');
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
      window.removeEventListener('scroll', handleScrollDuringIntro);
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
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0.04) 0%, rgba(0,0,0,0.16) 72%, rgba(0,0,0,0.42) 100%)',
        }}
      />
    </div>
  );
};
