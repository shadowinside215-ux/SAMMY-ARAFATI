import * as THREE from 'three';

export type PortalTabId = 'projects' | 'services' | 'contact';

export interface PortalTabVisualSpec {
  id: PortalTabId;
  indexLabel: string;
  title: string;
  subtitle: string;
  actionCue: string;
  isRtl?: boolean;
}

export function createRadialGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 45, 45, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(139, 0, 0, 0.25)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createCircuitGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  // Subtle dark crimson sub-grid
  ctx.strokeStyle = 'rgba(139, 0, 0, 0.28)';
  ctx.lineWidth = 1;
  const subStep = size / 8;
  for (let i = 0; i <= 8; i++) {
    const p = i * subStep;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Primary circuit lines
  ctx.strokeStyle = 'rgba(255, 0, 0, 0.62)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  // Crosshair nodes at intersections
  ctx.fillStyle = '#FF2020';
  for (let x = 0; x <= 8; x += 4) {
    for (let y = 0; y <= 8; y += 4) {
      const cx = x * subStep;
      const cy = y * subStep;
      ctx.fillRect(cx - 2, cy - 2, 4, 4);
    }
  }

  // PCB diagonal trace accent inside tile
  ctx.strokeStyle = 'rgba(255, 32, 32, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(subStep, subStep * 2);
  ctx.lineTo(subStep * 3, subStep * 2);
  ctx.lineTo(subStep * 4, subStep * 3);
  ctx.lineTo(subStep * 6, subStep * 3);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createBrushedMetalRoughnessMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#383838';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const shade = 44 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, size, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawTabEmblem(
  ctx: CanvasRenderingContext2D,
  id: PortalTabId,
  cx: number,
  cy: number
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 32, 32, 0.34)';
  ctx.fillStyle = 'rgba(255, 0, 0, 0.38)';
  ctx.lineWidth = 2.5;

  if (id === 'projects') {
    // Precision target reticle & holographic layer frames
    [48, 84, 118].forEach((r, idx) => {
      ctx.beginPath();
      if (idx === 1) ctx.setLineDash([16, 10]);
      else ctx.setLineDash([]);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(cx - 135, cy);
    ctx.lineTo(cx + 135, cy);
    ctx.moveTo(cx, cy - 135);
    ctx.lineTo(cx, cy + 135);
    ctx.stroke();
    ctx.fillRect(cx - 7, cy - 7, 14, 14);
  } else if (id === 'services') {
    // Isometric wireframe cube / architectural build module
    const s = 74;
    const h = 42;
    const pts = {
      top: [cx, cy - s - 16],
      left: [cx - s, cy - h],
      right: [cx + s, cy - h],
      mid: [cx, cy + 8],
      bLeft: [cx - s, cy + h + 16],
      bRight: [cx + s, cy + h + 16],
      bottom: [cx, cy + s + 30],
    };
    ctx.beginPath();
    ctx.moveTo(pts.top[0], pts.top[1]);
    ctx.lineTo(pts.right[0], pts.right[1]);
    ctx.lineTo(pts.bRight[0], pts.bRight[1]);
    ctx.lineTo(pts.bottom[0], pts.bottom[1]);
    ctx.lineTo(pts.bLeft[0], pts.bLeft[1]);
    ctx.lineTo(pts.left[0], pts.left[1]);
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pts.left[0], pts.left[1]);
    ctx.lineTo(pts.mid[0], pts.mid[1]);
    ctx.lineTo(pts.right[0], pts.right[1]);
    ctx.moveTo(pts.mid[0], pts.mid[1]);
    ctx.lineTo(pts.bottom[0], pts.bottom[1]);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 32, 32, 0.55)';
    ctx.strokeRect(cx - 24, cy - 24, 48, 48);
  } else {
    // Signal transmission waves & diamond communication core
    [42, 76, 110].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI * 0.35, Math.PI * 0.35);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI * 0.65, Math.PI * 1.35);
      ctx.stroke();
    });
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#FF2020';
    ctx.lineWidth = 3;
    ctx.strokeRect(-22, -22, 44, 44);
    ctx.fillStyle = '#FF0000';
    ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
  }
  ctx.restore();
}

function drawWrappedTitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): void {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  const startY = lines.length > 1 ? y - lineHeight * 0.38 : y;
  lines.slice(0, 2).forEach((line, idx) => {
    ctx.fillText(line, x, startY + idx * lineHeight);
  });
}

export function drawInteractiveTabCanvas(
  canvas: HTMLCanvasElement,
  spec: PortalTabVisualSpec
): void {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  // Solid deep obsidian glass backing with subtle crimson corner tint so background 3D motion never washes out text
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, 'rgba(12, 2, 2, 0.99)');
  bgGrad.addColorStop(0.55, 'rgba(5, 1, 1, 0.99)');
  bgGrad.addColorStop(1, 'rgba(24, 2, 2, 0.99)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle crimson blueprint grid
  ctx.strokeStyle = 'rgba(175, 0, 0, 0.24)';
  ctx.lineWidth = 1.2;
  for (let x = 48; x < width - 20; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 18);
    ctx.lineTo(x, height - 18);
    ctx.stroke();
  }
  for (let y = 48; y < height - 20; y += 48) {
    ctx.beginPath();
    ctx.moveTo(18, y);
    ctx.lineTo(width - 18, y);
    ctx.stroke();
  }

  // Chamfered glowing neon red perimeter frame
  const cut = 32;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 32, 32, 0.95)';
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(14 + cut, 14);
  ctx.lineTo(width - 14, 14);
  ctx.lineTo(width - 14, height - 14 - cut);
  ctx.lineTo(width - 14 - cut, height - 14);
  ctx.lineTo(14, height - 14);
  ctx.lineTo(14, 14 + cut);
  ctx.closePath();
  ctx.strokeStyle = '#FF2020';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  // Bright corner glowing accent strokes
  ctx.strokeStyle = '#FF2020';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(width - 84, 14);
  ctx.lineTo(width - 14, 14);
  ctx.lineTo(width - 14, 84);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(14, height - 84);
  ctx.lineTo(14, height - 14);
  ctx.lineTo(84, height - 14);
  ctx.stroke();

  // Top header bar
  ctx.fillStyle = 'rgba(155, 0, 0, 0.58)';
  ctx.fillRect(34, 34, width - 68, 64);
  ctx.strokeStyle = '#FF2020';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(34, 34, width - 68, 64);

  // Geometric red schematic emblem on far side
  const emblemX = spec.isRtl ? 185 : width - 185;
  drawTabEmblem(ctx, spec.id, emblemX, height * 0.56);

  ctx.direction = spec.isRtl ? 'rtl' : 'ltr';
  ctx.textAlign = spec.isRtl ? 'right' : 'left';
  const padX = spec.isRtl ? width - 58 : 58;

  // Header index + subtitle
  ctx.fillStyle = '#FFFFFF';
  ctx.font = spec.isRtl
    ? '700 28px "Plus Jakarta Sans", sans-serif'
    : '700 26px "JetBrains Mono", monospace';
  ctx.fillText(`${spec.indexLabel}  ·  ${spec.subtitle.toUpperCase()}`, padX, 76);

  // Crisp pure-white glowing portal title (soft red rim pass + razor-sharp pure white top pass)
  const titleFont = spec.isRtl
    ? '700 78px "Plus Jakarta Sans", sans-serif'
    : '700 70px "Chakra Petch", "Plus Jakarta Sans", sans-serif';
  ctx.font = titleFont;

  ctx.save();
  ctx.shadowColor = 'rgba(255, 24, 24, 0.85)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#FFFFFF';
  drawWrappedTitle(ctx, spec.title.toUpperCase(), padX, 248, width - 300, 86);
  ctx.restore();

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#FFFFFF';
  drawWrappedTitle(ctx, spec.title.toUpperCase(), padX, 248, width - 300, 86);
  ctx.restore();

  // Subtle glowing red divider line
  const gradLine = ctx.createLinearGradient(34, 0, width - 34, 0);
  gradLine.addColorStop(0, '#FF2020');
  gradLine.addColorStop(0.65, '#FF0000');
  gradLine.addColorStop(1, 'rgba(139, 0, 0, 0.25)');
  ctx.fillStyle = gradLine;
  ctx.fillRect(54, height - 122, width - 108, 3.5);

  // Vibrant glowing red ENTER PORTAL button strip (aligned LTR or RTL cleanly)
  const btnW = 390;
  const btnH = 62;
  const btnX = spec.isRtl ? width - 54 - btnW : 54;
  const btnY = height - 100;

  ctx.save();
  ctx.shadowColor = 'rgba(255, 0, 0, 0.85)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#FF0000';
  ctx.fillRect(btnX, btnY, btnW, btnH);
  ctx.strokeStyle = '#FF2020';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(btnX, btnY, btnW, btnH);
  ctx.restore();

  ctx.direction = spec.isRtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = spec.isRtl
    ? '700 32px "Plus Jakarta Sans", sans-serif'
    : '700 28px "Chakra Petch", "JetBrains Mono", monospace';
  const arrow = spec.isRtl ? '←' : '→';
  ctx.fillText(`${spec.actionCue.toUpperCase()}  ${arrow}`, btnX + btnW / 2, btnY + 41);
}

export function createInteractiveTabTexture(
  spec: PortalTabVisualSpec,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  drawInteractiveTabCanvas(canvas, spec);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function updateInteractiveTabTexture(
  tex: THREE.CanvasTexture,
  spec: PortalTabVisualSpec
): void {
  const canvas = tex.image as HTMLCanvasElement | undefined;
  if (!canvas || !(canvas instanceof HTMLCanvasElement)) return;
  drawInteractiveTabCanvas(canvas, spec);
  tex.needsUpdate = true;
}

export function createHologramPanelTexture(
  variant: 0 | 1 | 2 | 3,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 512;
  const height = 320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(5, 5, 5, 0.88)';
  ctx.fillRect(0, 0, width, height);

  // Outer perimeter frame
  ctx.strokeStyle = 'rgba(255, 32, 32, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(8, 8, width - 16, height - 16);

  // Inner technical grid
  ctx.strokeStyle = 'rgba(139, 0, 0, 0.22)';
  ctx.lineWidth = 1;
  for (let x = 32; x < width - 16; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x, height - 16);
    ctx.stroke();
  }
  for (let y = 32; y < height - 16; y += 32) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(width - 16, y);
    ctx.stroke();
  }

  // Header bar
  ctx.fillStyle = 'rgba(139, 0, 0, 0.32)';
  ctx.fillRect(16, 16, width - 32, 34);
  ctx.fillStyle = '#FF2020';
  ctx.font = 'bold 14px monospace';

  const titles = [
    'CORE TOPOLOGY · ARCHITECTURE',
    'SIGNAL BUS · ROUTING',
    'SYSTEM MATRIX · FULL STACK',
    'WAVEFORM · EXECUTION',
  ];
  ctx.fillText(titles[variant], 28, 38);

  if (variant === 0) {
    const cx = width / 2;
    const cy = height / 2 + 16;
    ctx.strokeStyle = '#FF0000';
    ctx.lineWidth = 2;
    [36, 68, 100].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.strokeStyle = 'rgba(255, 32, 32, 0.6)';
    ctx.beginPath();
    ctx.moveTo(cx - 120, cy);
    ctx.lineTo(cx + 120, cy);
    ctx.moveTo(cx, cy - 110);
    ctx.lineTo(cx, cy + 110);
    ctx.stroke();
    ctx.fillStyle = '#FF2020';
    ctx.fillRect(cx - 5, cy - 5, 10, 10);
  } else if (variant === 1) {
    ctx.strokeStyle = '#FF2020';
    ctx.lineWidth = 2.5;
    for (let row = 0; row < 4; row++) {
      const y = 85 + row * 50;
      ctx.beginPath();
      ctx.moveTo(36, y);
      ctx.lineTo(140 + row * 25, y);
      ctx.lineTo(180 + row * 25, y + 18);
      ctx.lineTo(width - 42, y + 18);
      ctx.stroke();
      ctx.fillStyle = '#FF0000';
      ctx.fillRect(width - 48, y + 13, 10, 10);
    }
  } else if (variant === 2) {
    ctx.font = '14px monospace';
    const lines = [
      'const core = new DigitalArchitecture({',
      '  engine: "SPATIAL_3D_CORE",',
      '  runtime: "MODULAR_SYSTEMS",',
      '  persistence: "REALTIME_SYNC",',
      '  renderMode: "HIGH_PRECISION",',
      '  spectrum: ["#000000", "#FF0000"]',
      '});',
    ];
    lines.forEach((line, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#FF2020';
      ctx.fillText(line, 30, 88 + idx * 28);
    });
  } else {
    ctx.strokeStyle = '#FF2020';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 32; x < width - 32; x += 6) {
      const t = (x - 32) / 30;
      const y = height / 2 + 16 + Math.sin(t * 1.8) * 48 * Math.cos(t * 0.45);
      if (x === 32) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 0, 0, 0.7)';
    for (let i = 0; i < 16; i++) {
      const h = 18 + ((i * 29) % 64);
      ctx.fillRect(36 + i * 28, height - 30 - h, 14, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
