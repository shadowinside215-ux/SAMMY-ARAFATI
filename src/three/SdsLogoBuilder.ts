import * as THREE from 'three';

export interface SdsPieceHandle {
  group: THREE.Group;
  targetPos: THREE.Vector3;
  startPos: THREE.Vector3;
  startRot: THREE.Euler;
  delay: number;
  duration: number;
}

export interface SdsLogo3DHandles {
  group: THREE.Group;
  pieces: SdsPieceHandle[];
  bodyMaterial: THREE.MeshPhysicalMaterial;
  wireMaterial: THREE.LineBasicMaterial;
  circuitMaterial: THREE.MeshStandardMaterial;
  dashMaterials: THREE.MeshStandardMaterial[];
  shockwaveRingA: THREE.Mesh;
  shockwaveMatA: THREE.MeshBasicMaterial;
  shockwaveRingB: THREE.Mesh;
  shockwaveMatB: THREE.MeshBasicMaterial;
  forgeSparks: THREE.Points;
  forgeSparkMat: THREE.PointsMaterial;
  sparkDirs: Float32Array;
  sparkBaseRadius: Float32Array;
  coreHalo: THREE.Sprite;
  coreLight: THREE.PointLight;
  accentLightLeft: THREE.PointLight;
  accentLightRight: THREE.PointLight;
}

const SLANT = 0.24;

function createSlantedShape(points: [number, number][]): THREE.Shape {
  const shape = new THREE.Shape();
  points.forEach(([x, y], idx) => {
    const sx = x + y * SLANT;
    if (idx === 0) shape.moveTo(sx, y);
    else shape.lineTo(sx, y);
  });
  shape.closePath();
  return shape;
}

function createLetterSGeometry(extendedTail: boolean): THREE.ExtrudeGeometry {
  const tailX = extendedTail ? -1.14 : -0.98;
  const pts: [number, number][] = [
    [0.94, 0.94],
    [-0.5, 0.94],
    [-0.94, 0.48],
    [-0.94, 0.16],
    [-0.52, -0.2],
    [0.42, -0.2],
    [0.42, -0.54],
    [-0.72, -0.54],
    [tailX, -0.94],
    [0.5, -0.94],
    [0.94, -0.48],
    [0.94, -0.16],
    [0.52, 0.2],
    [-0.42, 0.2],
    [-0.42, 0.54],
    [0.72, 0.54],
  ];
  const shape = createSlantedShape(pts);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.045,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.translate(0, 0, -0.21);
  geo.computeVertexNormals();
  return geo;
}

function createLetterDPillarGeometry(): THREE.ExtrudeGeometry {
  const pts: [number, number][] = [
    [-0.86, 0.36],
    [-0.4, 0.36],
    [-0.4, -0.58],
    [-0.86, -0.94],
  ];
  const shape = createSlantedShape(pts);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.045,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.21);
  geo.computeVertexNormals();
  return geo;
}

function createLetterDShellGeometry(): THREE.ExtrudeGeometry {
  const pts: [number, number][] = [
    [-0.86, 0.54],
    [-0.58, 0.94],
    [0.48, 0.94],
    [0.94, 0.48],
    [0.94, -0.48],
    [0.48, -0.94],
    [-0.62, -0.94],
    [-0.22, -0.54],
    [0.28, -0.54],
    [0.48, -0.32],
    [0.48, 0.32],
    [0.28, 0.54],
  ];
  const shape = createSlantedShape(pts);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.045,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.21);
  geo.computeVertexNormals();
  return geo;
}

function buildPolylineTraceMesh(
  points: [number, number, number][],
  radius: number,
  material: THREE.Material
): THREE.Group {
  const traceGroup = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < points.length - 1; i++) {
    const a = new THREE.Vector3(...points[i]);
    const b = new THREE.Vector3(...points[i + 1]);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.001) continue;

    const segGeo = new THREE.CylinderGeometry(radius, radius, len, 8);
    const segMesh = new THREE.Mesh(segGeo, material);
    segMesh.position.copy(a).add(b).multiplyScalar(0.5);
    segMesh.quaternion.setFromUnitVectors(up, dir.normalize());
    traceGroup.add(segMesh);

    // Smooth joint sphere at bends so corners look like precision PCB traces
    if (i > 0) {
      const joint = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.15, 8, 8), material);
      joint.position.copy(a);
      traceGroup.add(joint);
    }
  }
  return traceGroup;
}

export function buildSdsLogo3D(
  glowTexture: THREE.Texture,
  roughnessMap: THREE.Texture
): SdsLogo3DHandles {
  const group = new THREE.Group();
  const pieces: SdsPieceHandle[] = [];

  // Primary sculpted 3D SDS metallic-emissive body material (transitions from forged obsidian to glowing red on BOOM)
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x180404),
    emissive: new THREE.Color(0xff0808),
    emissiveIntensity: 0.22,
    metalness: 0.82,
    roughness: 0.24,
    roughnessMap,
    clearcoat: 0.85,
    clearcoatRoughness: 0.18,
  });

  // Razor-sharp glowing neon red wireframe rails hugging the beveled SDS edges
  const wireMaterial = new THREE.LineBasicMaterial({
    color: 0xff2828,
    transparent: true,
    opacity: 0.95,
  });

  // Glowing 3D circuit trace & terminal ring material
  const circuitMaterial = new THREE.MeshStandardMaterial({
    color: 0xcc0000,
    emissive: 0xff1616,
    emissiveIntensity: 0.65,
    metalness: 0.4,
    roughness: 0.28,
  });

  const makeLetterPiece = (
    geo: THREE.ExtrudeGeometry,
    targetPos: THREE.Vector3,
    startPos: THREE.Vector3,
    startRot: THREE.Euler,
    delay: number,
    duration: number
  ) => {
    const pieceGroup = new THREE.Group();
    const mesh = new THREE.Mesh(geo, bodyMaterial);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), wireMaterial);
    edges.scale.setScalar(1.006);
    pieceGroup.add(mesh, edges);
    pieceGroup.position.copy(startPos);
    pieceGroup.rotation.copy(startRot);
    group.add(pieceGroup);

    pieces.push({
      group: pieceGroup,
      targetPos,
      startPos,
      startRot,
      delay,
      duration,
    });
  };

  // 1. Left "S" (with signature sharp extended bottom-left tail)
  const leftSGeo = createLetterSGeometry(true);
  makeLetterPiece(
    leftSGeo,
    new THREE.Vector3(-2.12, 0, 0),
    new THREE.Vector3(-6.2, 2.6, -4.5),
    new THREE.Euler(0.45, -1.1, 0.38),
    0.0,
    0.62
  );

  // 2A. Center "D" Split Left Vertical Pillar
  const dPillarGeo = createLetterDPillarGeometry();
  makeLetterPiece(
    dPillarGeo,
    new THREE.Vector3(0.0, 0, 0),
    new THREE.Vector3(-0.35, -4.6, 2.8),
    new THREE.Euler(-0.7, 0.45, -0.3),
    0.22,
    0.58
  );

  // 2B. Center "D" Outer Angular Faceted Shell
  const dShellGeo = createLetterDShellGeometry();
  makeLetterPiece(
    dShellGeo,
    new THREE.Vector3(0.0, 0, 0),
    new THREE.Vector3(0.5, 4.8, -3.6),
    new THREE.Euler(0.62, 0.9, -0.25),
    0.3,
    0.6
  );

  // 3. Right "S"
  const rightSGeo = createLetterSGeometry(false);
  makeLetterPiece(
    rightSGeo,
    new THREE.Vector3(2.14, 0, 0),
    new THREE.Vector3(6.4, -2.4, -4.2),
    new THREE.Euler(-0.4, 1.15, -0.35),
    0.46,
    0.62
  );

  // 4. Top-Left 3D Stepped PCB Circuit Traces + Glowing Terminal Node (matching logo.png)
  const topTracesGroup = new THREE.Group();
  const zTrace = -0.14;
  topTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [-2.38, 1.46, zTrace],
        [-1.36, 1.46, zTrace],
        [-1.08, 1.74, zTrace],
        [-0.36, 1.74, zTrace],
      ],
      0.022,
      circuitMaterial
    )
  );
  topTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [-1.98, 1.28, zTrace + 0.04],
        [-1.22, 1.28, zTrace + 0.04],
        [-0.96, 1.56, zTrace + 0.04],
        [0.12, 1.56, zTrace + 0.04],
      ],
      0.019,
      circuitMaterial
    )
  );
  topTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [-1.62, 1.14, zTrace + 0.08],
        [-1.08, 1.14, zTrace + 0.08],
        [-0.86, 1.38, zTrace + 0.08],
        [0.52, 1.38, zTrace + 0.08],
      ],
      0.016,
      circuitMaterial
    )
  );
  // Circular PCB terminal node at far left of top trace
  const topNode = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.02, 10, 24), circuitMaterial);
  topNode.position.set(-2.45, 1.46, zTrace);
  topTracesGroup.add(topNode);

  // Side accent blade hugging left edge of first S
  topTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [-3.22, 0.44, 0.06],
        [-2.94, 0.16, 0.06],
        [-3.18, -0.06, 0.06],
      ],
      0.016,
      circuitMaterial
    )
  );

  const topTraceStart = new THREE.Vector3(-2.6, 3.6, -2.5);
  topTracesGroup.position.copy(topTraceStart);
  group.add(topTracesGroup);
  pieces.push({
    group: topTracesGroup,
    targetPos: new THREE.Vector3(0, 0, 0),
    startPos: topTraceStart,
    startRot: new THREE.Euler(0.35, -0.45, 0.15),
    delay: 0.68,
    duration: 0.5,
  });

  // 5. Bottom-Right 3D Stepped PCB Circuit Traces + Glowing Terminal Node (matching logo.png)
  const bottomTracesGroup = new THREE.Group();
  bottomTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [2.38, -1.46, zTrace],
        [1.36, -1.46, zTrace],
        [1.08, -1.74, zTrace],
        [0.36, -1.74, zTrace],
      ],
      0.022,
      circuitMaterial
    )
  );
  bottomTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [1.98, -1.28, zTrace + 0.04],
        [1.22, -1.28, zTrace + 0.04],
        [0.96, -1.56, zTrace + 0.04],
        [-0.12, -1.56, zTrace + 0.04],
      ],
      0.019,
      circuitMaterial
    )
  );
  bottomTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [1.62, -1.14, zTrace + 0.08],
        [1.08, -1.14, zTrace + 0.08],
        [0.86, -1.38, zTrace + 0.08],
        [-0.52, -1.38, zTrace + 0.08],
      ],
      0.016,
      circuitMaterial
    )
  );
  const bottomNode = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.02, 10, 24), circuitMaterial);
  bottomNode.position.set(2.45, -1.46, zTrace);
  bottomTracesGroup.add(bottomNode);

  // Side accent blade hugging right edge of second S
  bottomTracesGroup.add(
    buildPolylineTraceMesh(
      [
        [3.16, 0.06, 0.06],
        [3.42, -0.22, 0.06],
        [3.04, -0.58, 0.06],
      ],
      0.016,
      circuitMaterial
    )
  );

  const bottomTraceStart = new THREE.Vector3(2.6, -3.6, -2.5);
  bottomTracesGroup.position.copy(bottomTraceStart);
  group.add(bottomTracesGroup);
  pieces.push({
    group: bottomTracesGroup,
    targetPos: new THREE.Vector3(0, 0, 0),
    startPos: bottomTraceStart,
    startRot: new THREE.Euler(-0.35, 0.45, -0.15),
    delay: 0.72,
    duration: 0.5,
  });

  // 6. Top-Right & Bottom-Left 5-Block Glowing Red Micro-Dash Bars (exact match to logo.png)
  const dashMaterials: THREE.MeshStandardMaterial[] = [];
  const dashGeo = new THREE.BoxGeometry(0.145, 0.085, 0.12);

  const topDashGroup = new THREE.Group();
  const bottomDashGroup = new THREE.Group();

  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xff0000,
      emissive: 0xff2020,
      emissiveIntensity: 0.9,
      metalness: 0.3,
      roughness: 0.25,
    });
    dashMaterials.push(mat);

    const topBlock = new THREE.Mesh(dashGeo, mat);
    topBlock.position.set(1.42 + i * 0.22, 1.24, 0.06);
    topBlock.rotation.z = -0.12;
    topDashGroup.add(topBlock);

    const botBlock = new THREE.Mesh(dashGeo, mat);
    botBlock.position.set(-2.34 + i * 0.22, -1.24, 0.06);
    botBlock.rotation.z = -0.12;
    bottomDashGroup.add(botBlock);
  }

  const topDashStart = new THREE.Vector3(2.8, 2.8, 1.8);
  topDashGroup.position.copy(topDashStart);
  group.add(topDashGroup);
  pieces.push({
    group: topDashGroup,
    targetPos: new THREE.Vector3(0, 0, 0),
    startPos: topDashStart,
    startRot: new THREE.Euler(0, 0.6, 0.2),
    delay: 0.82,
    duration: 0.42,
  });

  const botDashStart = new THREE.Vector3(-2.8, -2.8, 1.8);
  bottomDashGroup.position.copy(botDashStart);
  group.add(bottomDashGroup);
  pieces.push({
    group: bottomDashGroup,
    targetPos: new THREE.Vector3(0, 0, 0),
    startPos: botDashStart,
    startRot: new THREE.Euler(0, -0.6, -0.2),
    delay: 0.84,
    duration: 0.42,
  });

  // 7. 3D Boom Shockwave Rings (ignite & expand outward when SDS locks in!)
  const shockwaveMatA = new THREE.MeshBasicMaterial({
    color: 0xff2020,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockwaveRingA = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 64), shockwaveMatA);
  shockwaveRingA.position.z = 0.25;
  shockwaveRingA.visible = false;
  group.add(shockwaveRingA);

  const shockwaveMatB = new THREE.MeshBasicMaterial({
    color: 0xff0000,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockwaveRingB = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.03, 6), shockwaveMatB);
  shockwaveRingB.position.z = 0.3;
  shockwaveRingB.visible = false;
  group.add(shockwaveRingB);

  // 8. Forging / Ignition Energy Spark Swarm (converges during assembly -> explodes outward on BOOM!)
  const sparkCount = 140;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkDirs = new Float32Array(sparkCount * 3);
  const sparkBaseRadius = new Float32Array(sparkCount);

  for (let i = 0; i < sparkCount; i++) {
    const theta = (i / sparkCount) * Math.PI * 2 + ((i * 17) % 13) * 0.11;
    const phi = (((i * 29) % 100) / 100 - 0.5) * Math.PI * 0.85;
    const dx = Math.cos(theta) * Math.cos(phi) * 1.45;
    const dy = Math.sin(phi) * 0.95;
    const dz = Math.sin(theta) * Math.cos(phi) * 0.85;

    sparkDirs[i * 3] = dx;
    sparkDirs[i * 3 + 1] = dy;
    sparkDirs[i * 3 + 2] = dz;
    sparkBaseRadius[i] = 2.6 + ((i * 43) % 100) / 26;

    sparkPositions[i * 3] = dx * sparkBaseRadius[i];
    sparkPositions[i * 3 + 1] = dy * sparkBaseRadius[i];
    sparkPositions[i * 3 + 2] = dz * sparkBaseRadius[i];
  }

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const forgeSparkMat = new THREE.PointsMaterial({
    size: 0.24,
    map: glowTexture,
    color: 0xff2828,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const forgeSparks = new THREE.Points(sparkGeo, forgeSparkMat);
  group.add(forgeSparks);

  // 9. Volumetric Crimson Backdrop Halo + Sculptural Rim Lights
  const spriteMat = new THREE.SpriteMaterial({
    map: glowTexture,
    color: 0xd80000,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreHalo = new THREE.Sprite(spriteMat);
  coreHalo.position.set(0, 0, -0.75);
  coreHalo.scale.set(9.5, 4.8, 1);
  group.add(coreHalo);

  const coreLight = new THREE.PointLight(0xff1010, 6, 26, 1.5);
  coreLight.position.set(0, 0.2, 2.2);
  group.add(coreLight);

  const accentLightLeft = new THREE.PointLight(0xff0000, 4, 14, 1.6);
  accentLightLeft.position.set(-3.4, 0.8, 1.4);
  group.add(accentLightLeft);

  const accentLightRight = new THREE.PointLight(0xff2020, 4, 14, 1.6);
  accentLightRight.position.set(3.4, -0.6, 1.4);
  group.add(accentLightRight);

  return {
    group,
    pieces,
    bodyMaterial,
    wireMaterial,
    circuitMaterial,
    dashMaterials,
    shockwaveRingA,
    shockwaveMatA,
    shockwaveRingB,
    shockwaveMatB,
    forgeSparks,
    forgeSparkMat,
    sparkDirs,
    sparkBaseRadius,
    coreHalo,
    coreLight,
    accentLightLeft,
    accentLightRight,
  };
}
