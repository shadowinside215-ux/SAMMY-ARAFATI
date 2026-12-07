import * as THREE from 'three';
import { PortalTabId } from './proceduralTextures';

export const INTERACTIVE_TAB_WIDTH = 3.2;
export const INTERACTIVE_TAB_HEIGHT = 1.6;

export interface InteractiveTabHandle {
  id: PortalTabId;
  targetSelector: string;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  rearMaterial: THREE.MeshBasicMaterial;
  screenMaterial: THREE.ShaderMaterial;
  frameMaterial: THREE.LineBasicMaterial;
  bracketGroup: THREE.Group;
  bracketMaterial: THREE.MeshBasicMaterial;
  texture: THREE.CanvasTexture;
  basePos: THREE.Vector3;
  baseRotY: number;
  baseRotX: number;
  phase: number;
  hoverAmount: number;
  activateAmount: number;
}

export interface WarpTunnelHandles {
  group: THREE.Group;
  rings: THREE.Mesh[];
  ringMaterial: THREE.MeshBasicMaterial;
  streaks: THREE.LineSegments;
  streakMaterial: THREE.LineBasicMaterial;
}

export interface CircuitEnvironmentHandles {
  group: THREE.Group;
  pulseMaterials: THREE.ShaderMaterial[];
  hologramPanels: THREE.Mesh[];
  interactiveTabs: InteractiveTabHandle[];
  warpTunnel: WarpTunnelHandles;
  particles: THREE.Points;
  floorMesh: THREE.Mesh;
  pulseWaveMesh: THREE.Mesh;
}

const PULSE_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PULSE_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uOffset;
  uniform vec3 uBaseColor;
  uniform vec3 uPulseColor;
  varying vec2 vUv;

  void main() {
    float flow = fract(vUv.x * 2.0 - uTime * uSpeed + uOffset);
    float pulse = smoothstep(0.0, 0.14, flow) * (1.0 - smoothstep(0.14, 0.38, flow));
    vec3 col = mix(uBaseColor, uPulseColor, pulse * 1.4);
    float alpha = 0.25 + pulse * 0.75;
    gl_FragColor = vec4(col, alpha);
  }
`;

const HOLO_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HOLO_FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    float scanline = 0.88 + 0.12 * sin(vUv.y * 140.0 - uTime * 4.0);
    float edgeX = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
    float edgeY = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
    float borderGlow = (1.0 - edgeX * edgeY) * 0.35;
    vec3 color = tex.rgb * scanline + vec3(1.0, 0.08, 0.08) * borderGlow;
    gl_FragColor = vec4(color, tex.a * uOpacity);
  }
`;

const INTERACTIVE_TAB_FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uHover;
  uniform float uActivate;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);

    // Fine subtle holographic scanlines that never blur typography
    float scanline = 0.96 + 0.04 * sin(vUv.y * 160.0 - uTime * (4.0 + uHover * 5.0));

    // Animated red sweep beam traveling down the 3D tab
    float sweepPos = fract(uTime * (0.26 + uHover * 0.34));
    float sweepBand = exp(-pow((vUv.y - (1.0 - sweepPos)) * 20.0, 2.0)) * (0.10 + uHover * 0.24);

    // Glowing perimeter highlight that intensifies on hover & portal click
    float edgeX = smoothstep(0.0, 0.035, vUv.x) * smoothstep(1.0, 0.965, vUv.x);
    float edgeY = smoothstep(0.0, 0.055, vUv.y) * smoothstep(1.0, 0.945, vUv.y);
    float borderMask = 1.0 - edgeX * edgeY;
    float borderGlow = borderMask * (0.28 + uHover * 0.72 + uActivate * 1.4);

    // Radial portal ignition flare when clicked
    float distCenter = length((vUv - vec2(0.5)) * vec2(1.4, 1.0));
    float portalFlash = smoothstep(0.95, 0.0, distCenter) * uActivate * 1.1;

    vec3 baseCol = tex.rgb * scanline * (1.06 + uHover * 0.28 + uActivate * 0.45);
    vec3 neonRed = vec3(1.0, 0.125, 0.125);
    vec3 hotCore = vec3(1.0, 0.45, 0.45);

    vec3 finalCol = baseCol + neonRed * (borderGlow + sweepBand) + hotCore * portalFlash;
    float finalAlpha = clamp(tex.a * uOpacity + uHover * 0.04 + uActivate * 0.12, 0.0, 1.0);

    gl_FragColor = vec4(finalCol, finalAlpha);
  }
`;

function createCornerBrackets(
  panelW: number,
  panelH: number,
  material: THREE.MeshBasicMaterial
): THREE.Group {
  const bracketGroup = new THREE.Group();
  const armLen = 0.3;
  const thickness = 0.036;
  const depth = 0.035;

  const hBarGeo = new THREE.BoxGeometry(armLen, thickness, depth);
  const vBarGeo = new THREE.BoxGeometry(thickness, armLen, depth);

  const halfW = panelW / 2 + 0.075;
  const halfH = panelH / 2 + 0.075;

  const corners: [number, number][] = [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ];

  for (const [sx, sy] of corners) {
    const corner = new THREE.Group();
    const hMesh = new THREE.Mesh(hBarGeo, material);
    hMesh.position.set(sx * (halfW - armLen / 2), sy * halfH, 0.09);
    hMesh.renderOrder = 13;
    const vMesh = new THREE.Mesh(vBarGeo, material);
    vMesh.position.set(sx * halfW, sy * (halfH - armLen / 2), 0.09);
    vMesh.renderOrder = 13;
    corner.add(hMesh, vMesh);
    bracketGroup.add(corner);
  }

  return bracketGroup;
}

function buildWarpTunnel(): WarpTunnelHandles {
  const group = new THREE.Group();
  group.visible = false;

  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xff2020,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // 12 octagonal glowing red hyper-portal rings aligned along -Z
  const rings: THREE.Mesh[] = [];
  const ringGeo = new THREE.RingGeometry(1.55, 1.68, 8);
  for (let i = 0; i < 12; i++) {
    const ring = new THREE.Mesh(ringGeo, ringMaterial);
    ring.position.z = -i * 2.2 - 1.5;
    ring.rotation.z = (i % 2) * (Math.PI / 8);
    ring.userData.baseZ = ring.position.z;
    rings.push(ring);
    group.add(ring);
  }

  // 96 radial 3D velocity streaks in pure red
  const streakCount = 96;
  const streakPositions = new Float32Array(streakCount * 2 * 3);
  for (let i = 0; i < streakCount; i++) {
    const angle = (i / streakCount) * Math.PI * 2 + (i % 5) * 0.17;
    const radius = 1.45 + ((i * 37) % 100) / 36;
    const zStart = -((i * 19) % 24) - 1.2;
    const length = 1.6 + (i % 4) * 0.75;

    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;

    const baseIdx = i * 6;
    streakPositions[baseIdx] = x;
    streakPositions[baseIdx + 1] = y;
    streakPositions[baseIdx + 2] = zStart;

    streakPositions[baseIdx + 3] = x;
    streakPositions[baseIdx + 4] = y;
    streakPositions[baseIdx + 5] = zStart - length;
  }

  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));

  const streakMaterial = new THREE.LineBasicMaterial({
    color: 0xff2020,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const streaks = new THREE.LineSegments(streakGeo, streakMaterial);
  group.add(streaks);

  return {
    group,
    rings,
    ringMaterial,
    streaks,
    streakMaterial,
  };
}

export function buildCircuitEnvironment(
  gridTexture: THREE.Texture,
  ambientPanelTextures: THREE.Texture[],
  interactiveTabTextures: Record<PortalTabId, THREE.CanvasTexture>,
  glowTexture: THREE.Texture,
  isMobile: boolean
): CircuitEnvironmentHandles {
  const group = new THREE.Group();
  const pulseMaterials: THREE.ShaderMaterial[] = [];
  const hologramPanels: THREE.Mesh[] = [];
  const interactiveTabs: InteractiveTabHandle[] = [];

  // 1. Infinite-horizon digital grid floor
  const floorGeo = new THREE.PlaneGeometry(110, 110);
  const floorMat = new THREE.MeshBasicMaterial({
    map: gridTexture,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = -3.65;
  group.add(floorMesh);

  // Subtle inverted ceiling architectural grid
  const ceilingMesh = new THREE.Mesh(floorGeo, floorMat);
  ceilingMesh.rotation.x = Math.PI / 2;
  ceilingMesh.position.y = 11.5;
  group.add(ceilingMesh);

  // 2. Animated 3D circuit traces with traveling red energy pulses
  const traceCount = isMobile ? 10 : 20;
  for (let i = 0; i < traceCount; i++) {
    const angle = (i / traceCount) * Math.PI * 2;
    const radiusStart = 3.2;
    const radiusMid = 8 + (i % 3) * 2.5;
    const radiusEnd = 22 + (i % 4) * 3;
    const yLevel = -3.55 + (i % 3) * 0.04;

    const p1 = new THREE.Vector3(Math.cos(angle) * radiusStart, yLevel, Math.sin(angle) * radiusStart);
    const p2 = new THREE.Vector3(Math.cos(angle) * radiusMid, yLevel, Math.sin(angle) * radiusMid);
    const bendAngle = angle + (i % 2 === 0 ? 0.24 : -0.24);
    const p3 = new THREE.Vector3(Math.cos(bendAngle) * radiusEnd, yLevel, Math.sin(bendAngle) * radiusEnd);
    const p4 = new THREE.Vector3(
      Math.cos(bendAngle) * (radiusEnd + 6),
      yLevel + 2.8,
      Math.sin(bendAngle) * (radiusEnd + 6)
    );

    const curve = new THREE.CatmullRomCurve3([p1, p2, p3, p4], false, 'catmullrom', 0.15);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.028, 6, false);

    const pulseMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 0.38 + (i % 5) * 0.11 },
        uOffset: { value: i * 0.37 },
        uBaseColor: { value: new THREE.Color(0x450000) },
        uPulseColor: { value: new THREE.Color(0xff2020) },
      },
      vertexShader: PULSE_VERTEX_SHADER,
      fragmentShader: PULSE_FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    pulseMaterials.push(pulseMat);
    const tubeMesh = new THREE.Mesh(tubeGeo, pulseMat);
    group.add(tubeMesh);
  }

  // 3. The 3 MAIN Interactive Three.js 3D Holographic Navigation Tabs (organized below the hero title)
  const tabConfigs: {
    id: PortalTabId;
    targetSelector: string;
    pos: [number, number, number];
    rotY: number;
    rotX: number;
  }[] = [
    {
      id: 'projects',
      targetSelector: '#projects',
      pos: [-3.4, -1.52, 0.65],
      rotY: 0.22,
      rotX: -0.07,
    },
    {
      id: 'services',
      targetSelector: '#services',
      pos: [0, -1.62, 1.05],
      rotY: 0,
      rotX: -0.06,
    },
    {
      id: 'contact',
      targetSelector: '#contact',
      pos: [3.4, -1.52, 0.65],
      rotY: -0.22,
      rotX: -0.07,
    },
  ];

  const tabPlaneGeo = new THREE.PlaneGeometry(INTERACTIVE_TAB_WIDTH, INTERACTIVE_TAB_HEIGHT);
  const tabEdgeGeo = new THREE.EdgesGeometry(
    new THREE.BoxGeometry(INTERACTIVE_TAB_WIDTH + 0.08, INTERACTIVE_TAB_HEIGHT + 0.08, 0.08)
  );
  const rearDepthGeo = new THREE.PlaneGeometry(
    INTERACTIVE_TAB_WIDTH * 0.99,
    INTERACTIVE_TAB_HEIGHT * 0.99
  );

  tabConfigs.forEach((cfg, idx) => {
    const tex = interactiveTabTextures[cfg.id];
    const tabGroup = new THREE.Group();
    tabGroup.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    tabGroup.rotation.set(cfg.rotX, cfg.rotY, 0);

    // Part 1: Solid dark obsidian shield behind the holographic screen (prevents core glare bleed-through)
    const rearMaterial = new THREE.MeshBasicMaterial({
      color: 0x040101,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: true,
    });
    const rearMesh = new THREE.Mesh(rearDepthGeo, rearMaterial);
    rearMesh.position.z = -0.04;
    rearMesh.renderOrder = 10;
    tabGroup.add(rearMesh);

    // Part 2: Primary interactive holographic screen with custom shader
    const screenMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: tex },
        uTime: { value: 0 },
        uHover: { value: 0 },
        uActivate: { value: 0 },
        uOpacity: { value: 1.0 },
      },
      vertexShader: HOLO_VERTEX_SHADER,
      fragmentShader: INTERACTIVE_TAB_FRAGMENT_SHADER,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const hitMesh = new THREE.Mesh(tabPlaneGeo, screenMaterial);
    hitMesh.userData.tabId = cfg.id;
    hitMesh.userData.targetSelector = cfg.targetSelector;
    hitMesh.renderOrder = 11;
    tabGroup.add(hitMesh);

    // Part 3: 3D wireframe depth bezel floating forward
    const frameMaterial = new THREE.LineBasicMaterial({
      color: 0xff2020,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const frameLines = new THREE.LineSegments(tabEdgeGeo, frameMaterial);
    frameLines.position.z = 0.05;
    frameLines.renderOrder = 12;
    tabGroup.add(frameLines);

    // Part 4: Extruded 3D corner anchor brackets
    const bracketMaterial = new THREE.MeshBasicMaterial({
      color: 0xff2020,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bracketGroup = createCornerBrackets(
      INTERACTIVE_TAB_WIDTH,
      INTERACTIVE_TAB_HEIGHT,
      bracketMaterial
    );
    tabGroup.add(bracketGroup);

    group.add(tabGroup);

    interactiveTabs.push({
      id: cfg.id,
      targetSelector: cfg.targetSelector,
      group: tabGroup,
      hitMesh,
      rearMaterial,
      screenMaterial,
      frameMaterial,
      bracketGroup,
      bracketMaterial,
      texture: tex,
      basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      baseRotY: cfg.rotY,
      baseRotX: cfg.rotX,
      phase: idx * 1.45,
      hoverAmount: 0,
      activateAmount: 0,
    });
  });

  // 4. Subtle deep-space background hologram panels far behind the core
  const ambientConfigs = [
    { pos: [-7.4, 2.8, -12.5], rotY: 0.28 },
    { pos: [7.6, -1.2, -13.5], rotY: -0.3 },
  ];

  const ambientGeo = new THREE.PlaneGeometry(3.2, 2.0);
  ambientConfigs.forEach((cfg, idx) => {
    const tex = ambientPanelTextures[idx % ambientPanelTextures.length];
    const panelMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: tex },
        uTime: { value: 0 },
        uOpacity: { value: 0.24 },
      },
      vertexShader: HOLO_VERTEX_SHADER,
      fragmentShader: HOLO_FRAGMENT_SHADER,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const panel = new THREE.Mesh(ambientGeo, panelMat);
    panel.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    panel.rotation.y = cfg.rotY;
    panel.userData.baseY = cfg.pos[1];
    panel.userData.phase = idx * 1.25 + 0.6;
    hologramPanels.push(panel);
    group.add(panel);
  });

  // 5. 3D Hyper-Warp Portal Tunnel (ignites when clicking any of the 3D tabs)
  const warpTunnel = buildWarpTunnel();
  group.add(warpTunnel.group);

  // 6. Layered 3D Red Particle Field
  const particleCount = isMobile ? 200 : 480;
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 34;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 18;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 36 - 4;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const particleMat = new THREE.PointsMaterial({
    size: 0.2,
    map: glowTexture,
    color: 0xff2020,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  group.add(particles);

  // 7. Contact terminal radial pulse wave ring
  const waveGeo = new THREE.RingGeometry(1.1, 1.24, 64);
  const waveMat = new THREE.MeshBasicMaterial({
    color: 0xff2020,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pulseWaveMesh = new THREE.Mesh(waveGeo, waveMat);
  pulseWaveMesh.rotation.x = -Math.PI / 2;
  pulseWaveMesh.position.y = -3.56;
  group.add(pulseWaveMesh);

  return {
    group,
    pulseMaterials,
    hologramPanels,
    interactiveTabs,
    warpTunnel,
    particles,
    floorMesh,
    pulseWaveMesh,
  };
}
