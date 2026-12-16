import * as THREE from 'three';

export interface ProceduralTextures {
  stoneFloor: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  castleWall: THREE.CanvasTexture;
  grassGround: THREE.CanvasTexture;
  asphaltFloor: THREE.CanvasTexture;
  graveyardFloor: THREE.CanvasTexture;
  slumGround: THREE.CanvasTexture;
  corrugatedMetal: THREE.CanvasTexture;
  stuccoWall: THREE.CanvasTexture;
  mysteryQuestion: THREE.CanvasTexture;
  mysterySkull: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  banner: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // 1. Royal Castle Flagstone Courtyard Texture
  const [floorCanvas, fCtx] = makeCanvas(512, 512);
  fCtx.fillStyle = '#6c727c';
  fCtx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 8;
  const tileW = 512 / cols;
  const tileH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * tileW + offset;
      const y = r * tileH;
      const shade = 108 + ((r * 17 + c * 31) % 24) - 12;
      const warm = ((r * 7 + c * 13) % 9) - 4;
      fCtx.fillStyle = `rgb(${shade + warm}, ${shade + 2}, ${shade + 6})`;
      fCtx.fillRect(x + 2, y + 2, tileW - 4, tileH - 4);
      fCtx.strokeStyle = 'rgba(255,255,255,0.12)';
      fCtx.lineWidth = 1.5;
      fCtx.strokeRect(x + 3, y + 3, tileW - 6, tileH - 6);
    }
  }
  for (let i = 0; i < 3500; i++) {
    const sx = (i * 73) % 512;
    const sy = (i * 137) % 512;
    fCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    fCtx.fillRect(sx, sy, 2, 2);
  }
  const stoneFloor = configureColorTexture(floorCanvas, maxAnisotropy, 52, 52);

  // 1b. Linear Stone Bump / Micro-relief Map (NoColorSpace)
  const [bumpCanvas, bmCtx] = makeCanvas(512, 512);
  bmCtx.fillStyle = '#303030';
  bmCtx.fillRect(0, 0, 512, 512);
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * tileW + offset;
      const y = r * tileH;
      const v = 185 + ((r * 13 + c * 29) % 45) - 22;
      bmCtx.fillStyle = `rgb(${v},${v},${v})`;
      bmCtx.fillRect(x + 3, y + 3, tileW - 6, tileH - 6);
    }
  }
  const stoneBump = new THREE.CanvasTexture(bumpCanvas);
  stoneBump.colorSpace = THREE.NoColorSpace;
  stoneBump.wrapS = THREE.RepeatWrapping;
  stoneBump.wrapT = THREE.RepeatWrapping;
  stoneBump.repeat.set(52, 52);
  stoneBump.anisotropy = maxAnisotropy;
  stoneBump.needsUpdate = true;

  // 2. Castle Ashlar Wall / Pillar Stone Texture
  const [wallCanvas, wCtx] = makeCanvas(512, 512);
  wCtx.fillStyle = '#5a5f68';
  wCtx.fillRect(0, 0, 512, 512);
  const bRows = 8;
  const bCols = 4;
  const bw = 512 / bCols;
  const bh = 512 / bRows;
  for (let r = 0; r < bRows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let c = -1; c <= bCols; c++) {
      const x = c * bw + off;
      const y = r * bh;
      const v = 96 + ((r * 23 + c * 19) % 26) - 13;
      wCtx.fillStyle = `rgb(${v + 4}, ${v + 2}, ${v - 2})`;
      wCtx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      wCtx.fillStyle = 'rgba(255,255,255,0.1)';
      wCtx.fillRect(x + 3, y + 3, bw - 6, 3);
      wCtx.fillStyle = 'rgba(0,0,0,0.16)';
      wCtx.fillRect(x + 3, y + bh - 6, bw - 6, 3);
    }
  }
  const castleWall = configureColorTexture(wallCanvas, maxAnisotropy, 3, 2);

  // 3. Outer Royal Grounds Grass Texture
  const [grassCanvas, gCtx] = makeCanvas(256, 256);
  gCtx.fillStyle = '#3b6e3c';
  gCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const gx = (i * 53) % 256;
    const gy = (i * 97) % 256;
    gCtx.fillStyle = i % 3 === 0 ? '#467d44' : i % 3 === 1 ? '#325f34' : '#4e884b';
    gCtx.fillRect(gx, gy, 3, 3);
  }
  const grassGround = configureColorTexture(grassCanvas, maxAnisotropy, 80, 80);

  // 3b. Dark Asphalt / Concrete Tarmac Texture (Port & Airport Runway)
  const [aspCanvas, aCtx] = makeCanvas(256, 256);
  aCtx.fillStyle = '#2d333d';
  aCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const ax = (i * 61) % 256;
    const ay = (i * 109) % 256;
    const shade = 38 + (i % 24);
    aCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
    aCtx.fillRect(ax, ay, 2, 2);
  }
  aCtx.strokeStyle = 'rgba(255,255,255,0.04)';
  aCtx.lineWidth = 2;
  aCtx.strokeRect(1, 1, 254, 254);
  const asphaltFloor = configureColorTexture(aspCanvas, maxAnisotropy, 44, 44);

  // 3c. Haunted Graveyard Mossy Earth Texture
  const [gyCanvas, gyCtx] = makeCanvas(256, 256);
  gyCtx.fillStyle = '#1f2b27';
  gyCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2800; i++) {
    const x = (i * 47) % 256;
    const y = (i * 113) % 256;
    gyCtx.fillStyle =
      i % 4 === 0 ? '#273831' : i % 4 === 1 ? '#18211e' : i % 4 === 2 ? '#2e3a2d' : '#242933';
    gyCtx.fillRect(x, y, 3, 3);
  }
  const graveyardFloor = configureColorTexture(gyCanvas, maxAnisotropy, 56, 56);

  // 3d. Slum (Galli) Dusty Cobble / Brick Street Texture
  const [slCanvas, slCtx] = makeCanvas(256, 256);
  slCtx.fillStyle = '#78614e';
  slCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const ox = (r % 2) * 16;
      const v = 104 + ((r * 19 + c * 29) % 24);
      slCtx.fillStyle = `rgb(${v + 16}, ${v - 2}, ${v - 18})`;
      slCtx.fillRect(((c * 32 + ox) % 256) + 1, r * 32 + 1, 30, 30);
    }
  }
  const slumGround = configureColorTexture(slCanvas, maxAnisotropy, 58, 58);

  // 3e. Corrugated Shipping Container Ribbing Texture
  const [corCanvas, corCtx] = makeCanvas(256, 256);
  corCtx.fillStyle = '#d4d8df';
  corCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    corCtx.fillStyle = 'rgba(255,255,255,0.22)';
    corCtx.fillRect(x, 0, 7, 256);
    corCtx.fillStyle = 'rgba(0,0,0,0.24)';
    corCtx.fillRect(x + 7, 0, 7, 256);
  }
  corCtx.strokeStyle = 'rgba(0,0,0,0.28)';
  corCtx.lineWidth = 8;
  corCtx.strokeRect(4, 4, 248, 248);
  const corrugatedMetal = configureColorTexture(corCanvas, maxAnisotropy, 2, 1);

  // 3f. Painted Brick/Stucco Wall Texture for Slum Houses
  const [stCanvas, stCtx] = makeCanvas(256, 256);
  stCtx.fillStyle = '#e2dcd2';
  stCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = (i * 67) % 256;
    const y = (i * 89) % 256;
    stCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)';
    stCtx.fillRect(x, y, 3, 3);
  }
  stCtx.fillStyle = 'rgba(0,0,0,0.12)';
  stCtx.fillRect(0, 236, 256, 20);
  const stuccoWall = configureColorTexture(stCanvas, maxAnisotropy, 1, 1);

  // 4. Mystery Box (?) Texture - Glowing Cyan Face
  const [qCanvas, qCtx] = makeCanvas(256, 256);
  const drawBoxBase = (ctx: CanvasRenderingContext2D) => {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 165);
    grad.addColorStop(0, '#67f3ff');
    grad.addColorStop(0.55, '#06b6d4');
    grad.addColorStop(1, '#084c61');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 6;
    ctx.strokeRect(26, 26, 204, 204);
  };
  drawBoxBase(qCtx);
  qCtx.font = 'bold 156px "Oxanium", sans-serif';
  qCtx.textAlign = 'center';
  qCtx.textBaseline = 'middle';
  qCtx.lineWidth = 14;
  qCtx.strokeStyle = '#063244';
  qCtx.strokeText('?', 128, 136);
  qCtx.fillStyle = '#ffffff';
  qCtx.fillText('?', 128, 136);
  const mysteryQuestion = configureColorTexture(qCanvas, maxAnisotropy, 1, 1);

  // 5. Skull Trap Box (☠️) Texture - Identical Cyan Glow, Crisp Skull Glyph up close!
  const [sCanvas, sCtx] = makeCanvas(256, 256);
  drawBoxBase(sCtx);
  sCtx.save();
  sCtx.translate(128, 124);
  sCtx.strokeStyle = '#063244';
  sCtx.lineWidth = 24;
  sCtx.lineCap = 'round';
  sCtx.beginPath();
  sCtx.moveTo(-58, 36);
  sCtx.lineTo(58, -32);
  sCtx.moveTo(58, 36);
  sCtx.lineTo(-58, -32);
  sCtx.stroke();

  sCtx.strokeStyle = '#f8fafc';
  sCtx.lineWidth = 14;
  sCtx.beginPath();
  sCtx.moveTo(-58, 36);
  sCtx.lineTo(58, -32);
  sCtx.moveTo(58, 36);
  sCtx.lineTo(-58, -32);
  sCtx.stroke();

  sCtx.fillStyle = '#063244';
  sCtx.beginPath();
  sCtx.arc(0, -10, 48, 0, Math.PI * 2);
  sCtx.fill();
  sCtx.fillRect(-28, 22, 56, 30);

  sCtx.fillStyle = '#ffffff';
  sCtx.beginPath();
  sCtx.arc(0, -10, 41, 0, Math.PI * 2);
  sCtx.fill();
  sCtx.fillRect(-22, 20, 44, 26);

  sCtx.fillStyle = '#063244';
  sCtx.beginPath();
  sCtx.arc(-16, -8, 11, 0, Math.PI * 2);
  sCtx.arc(16, -8, 11, 0, Math.PI * 2);
  sCtx.fill();

  sCtx.beginPath();
  sCtx.moveTo(0, 4);
  sCtx.lineTo(-6, 16);
  sCtx.lineTo(6, 16);
  sCtx.closePath();
  sCtx.fill();

  sCtx.fillRect(-12, 31, 4, 15);
  sCtx.fillRect(-2, 31, 4, 15);
  sCtx.fillRect(8, 31, 4, 15);
  sCtx.restore();
  const mysterySkull = configureColorTexture(sCanvas, maxAnisotropy, 1, 1);

  // 6. Soft Radial Contact Shadow
  const [shCanvas, shCtx] = makeCanvas(128, 128);
  const shGrad = shCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
  shGrad.addColorStop(0, 'rgba(0,0,0,0.62)');
  shGrad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  shGrad.addColorStop(1, 'rgba(0,0,0,0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  // 7. Royal Heraldic Banner
  const [bCanvas, bCtx] = makeCanvas(128, 256);
  bCtx.fillStyle = '#7f1d1d';
  bCtx.fillRect(0, 0, 128, 256);
  bCtx.fillStyle = '#eab308';
  bCtx.fillRect(0, 0, 12, 256);
  bCtx.fillRect(116, 0, 12, 256);
  bCtx.fillStyle = '#facc15';
  bCtx.beginPath();
  bCtx.moveTo(30, 130);
  bCtx.lineTo(36, 84);
  bCtx.lineTo(52, 105);
  bCtx.lineTo(64, 72);
  bCtx.lineTo(76, 105);
  bCtx.lineTo(92, 84);
  bCtx.lineTo(98, 130);
  bCtx.closePath();
  bCtx.fill();
  bCtx.fillRect(30, 135, 68, 12);
  const banner = configureColorTexture(bCanvas, maxAnisotropy, 1, 1);

  return {
    stoneFloor,
    stoneBump,
    castleWall,
    grassGround,
    asphaltFloor,
    graveyardFloor,
    slumGround,
    corrugatedMetal,
    stuccoWall,
    mysteryQuestion,
    mysterySkull,
    contactShadow,
    banner,
    dispose: () => {
      stoneFloor.dispose();
      stoneBump.dispose();
      castleWall.dispose();
      grassGround.dispose();
      asphaltFloor.dispose();
      graveyardFloor.dispose();
      slumGround.dispose();
      corrugatedMetal.dispose();
      stuccoWall.dispose();
      mysteryQuestion.dispose();
      mysterySkull.dispose();
      contactShadow.dispose();
      banner.dispose();
    },
  };
}
