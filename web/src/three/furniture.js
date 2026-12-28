// Procedural furniture library. Every builder returns a Group standing on y = 0,
// centred on its footprint and facing +z; the plan's "rot" turns it from there.
import * as THREE from 'three';
import { box, cyl, mat, at, rng } from './kit.js';
import { L } from '../i18n.js';

const WOOD = '#a98459';
const DARK_WOOD = '#5a4334';
const WHITE = '#eceae5';
const BLACK = '#1b1c21';
const METAL = '#9a9fa8';

const group = (...children) => {
  const g = new THREE.Group();
  g.add(...children.flat().filter(Boolean));
  return g;
};

function darker(hex, k = 0.75) {
  return `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
}

function legs(w, d, h, material, inset = 0.06, r = 0.022) {
  const out = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    out.push(at(cyl(r, r * 0.8, h, material, 10), sx * (w / 2 - inset), 0, sz * (d / 2 - inset)));
  }
  return out;
}

function seating(width, depth, color, cushions) {
  const fabric = mat(color, { rough: 1 });
  const dark = mat(darker(color, 0.82), { rough: 1 });
  const arm = 0.2;
  const inner = width - arm * 2;
  const parts = [
    ...legs(width, depth, 0.1, mat(BLACK, { rough: 0.5 }), 0.08),
    at(box(width, 0.2, depth, dark, { r: 0.05 }), 0, 0.1, 0),
    at(box(inner, 0.52, 0.24, dark, { r: 0.09 }), 0, 0.3, -depth / 2 + 0.12),
  ];
  for (const sx of [-1, 1]) parts.push(at(box(arm, 0.36, depth, dark, { r: 0.08 }), sx * (width / 2 - arm / 2), 0.3, 0));
  const cw = inner / cushions;
  for (let i = 0; i < cushions; i++) {
    const x = -inner / 2 + cw * (i + 0.5);
    parts.push(at(box(cw - 0.02, 0.17, depth - 0.3, fabric, { r: 0.06 }), x, 0.3, 0.1));
    const back = at(box(cw - 0.04, 0.36, 0.16, fabric, { r: 0.07 }), x, 0.46, -depth / 2 + 0.3);
    back.rotation.x = -0.14;
    parts.push(back);
  }
  return group(parts);
}

function chair(color = BLACK) {
  const m = mat(color, { rough: 0.7 });
  const back = at(box(0.42, 0.4, 0.04, m, { r: 0.02 }), 0, 0.47, -0.2);
  back.rotation.x = -0.1;
  return group(...legs(0.42, 0.42, 0.44, m, 0.04, 0.015), at(box(0.44, 0.05, 0.44, m, { r: 0.02 }), 0, 0.42, 0), back);
}

function doorLines(width, height, y, z, count, material) {
  const out = [];
  for (let i = 1; i < count; i++) out.push(at(box(0.008, height, 0.006, material, { r: 0 }), -width / 2 + (width / count) * i, y, z));
  return out;
}

function pictureTexture(imageSrc, onUpdate) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d', { willReadFrequently: true });

  // Stylish default minimalist sunset/geometric art when no custom image is set.
  const drawFallback = () => {
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#1d2d4e');
    grad.addColorStop(0.55, '#435b8a');
    grad.addColorStop(1, '#d98f64');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#f5d2a4';
    g.beginPath();
    g.arc(330, 185, 68, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1d273b';
    g.beginPath();
    g.moveTo(0, 512);
    g.lineTo(0, 355);
    g.lineTo(155, 255);
    g.lineTo(310, 375);
    g.lineTo(430, 290);
    g.lineTo(512, 345);
    g.lineTo(512, 512);
    g.closePath();
    g.fill();
  };
  drawFallback();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  if (imageSrc && typeof imageSrc === 'string') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      if (iw > 0 && ih > 0) {
        g.clearRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        tex.needsUpdate = true;
        onUpdate?.();
      }
    };
    img.src = imageSrc;
  }

  return tex;
}

const woodDoorMaterials = new Map();

function woodGrainMaterial(baseHex = '#806a54') {
  if (woodDoorMaterials.has(baseHex)) return woodDoorMaterials.get(baseHex);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d', { willReadFrequently: true });
  const base = new THREE.Color(baseHex);
  const rand = rng(baseHex.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 17));
  const hsl = {};
  base.getHSL(hsl);
  const tone = (dl) => {
    const t = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.95), Math.min(0.95, Math.max(0.08, hsl.l + dl)));
    return `#${t.getHexString()}`;
  };
  g.fillStyle = tone(0);
  g.fillRect(0, 0, 256, 512);
  // Vertical MDF wood grain streaks + subtle cathedral grain lines
  for (let x = 0; x < 256; x += 2) {
    const wave = Math.sin(x * 0.08) * 0.025 + (rand() - 0.5) * 0.055;
    g.fillStyle = tone(wave);
    g.fillRect(x, 0, 2, 512);
  }
  g.lineWidth = 1.2;
  for (let i = 0; i < 48; i++) {
    const x0 = rand() * 256;
    g.strokeStyle = i % 2 === 0 ? tone(-0.07) : tone(0.045);
    g.globalAlpha = 0.28 + rand() * 0.22;
    g.beginPath();
    g.moveTo(x0, 0);
    for (let y = 32; y <= 512; y += 32) {
      g.lineTo(x0 + Math.sin(y * 0.015 + i) * 3.5, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.04 });
  woodDoorMaterials.set(baseHex, m);
  return m;
}

const pegboardMaterials = new Map();

function pegboardMaterial(baseHex = '#1a1c22') {
  if (pegboardMaterials.has(baseHex)) return pegboardMaterials.get(baseHex);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = baseHex;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(0,0,0,0.65)';
  for (let y = 12; y < 256; y += 16) {
    for (let x = 12; x < 256; x += 16) {
      g.beginPath();
      g.arc(x, y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.25 });
  pegboardMaterials.set(baseHex, m);
  return m;
}

const curtainMaterials = new Map();

function curtainFabricMaterial(baseHex = '#4e423a') {
  if (curtainMaterials.has(baseHex)) return curtainMaterials.get(baseHex);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true });
  const base = new THREE.Color(baseHex);
  const rand = rng(baseHex.split('').reduce((a, ch) => a * 29 + ch.charCodeAt(0), 11));
  const hsl = {};
  base.getHSL(hsl);
  const tone = (dl) => {
    const t = new THREE.Color().setHSL(hsl.h, hsl.s, Math.min(0.95, Math.max(0.06, hsl.l + dl)));
    return `#${t.getHexString()}`;
  };
  g.fillStyle = tone(0);
  g.fillRect(0, 0, 256, 256);
  // Subtle vertical & horizontal linen weave like a blackout roller blind
  for (let x = 0; x < 256; x += 2) {
    g.fillStyle = tone((rand() - 0.5) * 0.045);
    g.fillRect(x, 0, 2, 256);
  }
  g.globalAlpha = 0.22;
  for (let y = 0; y < 256; y += 3) {
    g.fillStyle = tone((rand() - 0.5) * 0.05);
    g.fillRect(0, y, 256, 1.5);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.02 });
  curtainMaterials.set(baseHex, m);
  return m;
}

function gamepadMesh(color = '#1e2129', accent = '#404552') {
  const m = mat(color, { rough: 0.5 });
  const a = mat(accent, { rough: 0.4 });
  const leftGrip = at(box(0.045, 0.095, 0.036, m, { r: 0.016 }), -0.052, -0.02, 0);
  leftGrip.rotation.z = -0.22;
  const rightGrip = at(box(0.045, 0.095, 0.036, m, { r: 0.016 }), 0.052, -0.02, 0);
  rightGrip.rotation.z = 0.22;
  return group(
    at(box(0.135, 0.068, 0.034, m, { r: 0.015 }), 0, 0.01, 0),
    leftGrip,
    rightGrip,
    at(cyl(0.011, 0.011, 0.012, a, 10), -0.032, 0.044, 0.016),
    at(cyl(0.011, 0.011, 0.012, a, 10), 0.028, 0.032, 0.016),
  );
}

const DEFAULT_Y = { picture: 1.35, wallShelf: 1.5, mirror: 0.35, pegboard: 1.15, curtain: 0.95 };

const builders = {
  rug({ size = [2, 1.4], color = '#3b4a66' }) {
    const g = group(
      at(box(size[0], 0.016, size[1], mat(color, { rough: 1 }), { r: 0.006 }), 0, 0, 0),
      at(box(size[0] - 0.24, 0.018, size[1] - 0.24, mat(darker(color, 1.18), { rough: 1 }), { r: 0.006 }), 0, 0, 0),
    );
    g.userData.flat = true;
    return g;
  },

  sofa({ width = 2.2, color = '#8b93a7' }) {
    const g = seating(width, 0.95, color, width > 2 ? 3 : 2);
    // throw pillow
    const pillow = at(box(0.36, 0.36, 0.12, mat('#d9b98a', { rough: 1 }), { r: 0.05 }), -width / 2 + 0.42, 0.46, -0.1);
    pillow.rotation.set(-0.25, 0.3, 0.1);
    g.add(pillow);
    return g;
  },

  armchair({ color = '#c28a5a' }) {
    return seating(0.92, 0.88, color, 1);
  },

  coffeeTable({ width = 1.1 }) {
    const wood = mat(WOOD, { rough: 0.6 });
    return group(
      at(box(width, 0.04, 0.58, wood, { r: 0.015 }), 0, 0.36, 0),
      at(box(width - 0.16, 0.02, 0.44, mat(BLACK, { rough: 0.5 }), { r: 0.008 }), 0, 0.14, 0),
      ...legs(width, 0.58, 0.36, mat(BLACK, { rough: 0.5 }), 0.07, 0.015),
      at(box(0.24, 0.035, 0.17, mat('#c9553f', { rough: 0.9 }), { r: 0.006 }), 0.22, 0.4, 0.05),
      at(cyl(0.05, 0.04, 0.09, mat(WHITE, { rough: 0.4 })), -0.3, 0.4, -0.08),
    );
  },

  tv({ width = 1.7 }) {
    const sw = width * 0.84;
    const sh = sw * 0.5625;
    const screen = new THREE.MeshStandardMaterial({
      color: '#05070c', roughness: 0.25, emissive: '#27407a', emissiveIntensity: 0.35,
    });
    return group(
      at(box(width, 0.36, 0.4, mat(DARK_WOOD, { rough: 0.6 }), { r: 0.015 }), 0, 0.1, 0),
      ...legs(width, 0.4, 0.1, mat(BLACK), 0.08, 0.015),
      ...doorLines(width, 0.3, 0.13, 0.2, 3, mat(BLACK)),
      at(box(sw + 0.03, sh + 0.03, 0.035, mat(BLACK, { rough: 0.4 }), { r: 0.008 }), 0, 0.72, -0.15),
      at(box(sw - 0.02, sh - 0.02, 0.01, screen, { r: 0 }), 0, 0.745, -0.129),
      at(box(0.5, 0.07, 0.09, mat('#2a2c33', { rough: 0.7 }), { r: 0.02 }), 0, 0.46, 0.05),
    );
  },

  sideboard({ width = 1.6 }) {
    return group(
      ...legs(width, 0.42, 0.16, mat(BLACK), 0.07, 0.015),
      at(box(width, 0.6, 0.42, mat(WOOD, { rough: 0.6 }), { r: 0.015 }), 0, 0.16, 0),
      ...doorLines(width, 0.54, 0.19, 0.21, 4, mat(DARK_WOOD)),
      at(cyl(0.07, 0.05, 0.26, mat('#3d6b8c', { rough: 0.35 })), -width / 2 + 0.3, 0.76, 0),
      at(box(0.3, 0.05, 0.2, mat('#d8c9a8', { rough: 0.9 }), { r: 0.006 }), width / 2 - 0.35, 0.76, 0),
    );
  },

  diningSet({ width = 1.8, chairs = 6 }) {
    const depth = 0.95;
    const wood = mat('#b48d63', { rough: 0.55 });
    const g = group(
      at(box(width, 0.05, depth, wood, { r: 0.02 }), 0, 0.71, 0),
      ...legs(width, depth, 0.71, mat(BLACK, { rough: 0.5 }), 0.1, 0.028),
      at(cyl(0.16, 0.1, 0.07, mat(WHITE, { rough: 0.4 })), 0, 0.76, 0),
    );
    const perSide = Math.ceil(chairs / 2);
    for (let i = 0; i < chairs; i++) {
      const side = i < perSide ? 1 : -1;
      const k = i < perSide ? i : i - perSide;
      const n = i < perSide ? perSide : chairs - perSide;
      const c = chair('#2b2e37');
      c.position.set(-width / 2 + (width / n) * (k + 0.5), 0, side * (depth / 2 + 0.12));
      c.rotation.y = side > 0 ? Math.PI : 0;
      g.add(c);
    }
    return g;
  },

  island({ width = 2.0, stools = 3 }) {
    const g = group(
      at(box(width - 0.12, 0.88, 0.62, mat('#39424f', { rough: 0.7 }), { r: 0.015 }), 0, 0, -0.04),
      at(box(width, 0.05, 0.86, mat('#e9e7e2', { rough: 0.3 }), { r: 0.015 }), 0, 0.88, 0),
    );
    for (let i = 0; i < stools; i++) {
      const x = -width / 2 + (width / stools) * (i + 0.5);
      g.add(group(
        at(cyl(0.16, 0.16, 0.012, mat(BLACK, { rough: 0.4 })), x, 0, 0.62),
        at(cyl(0.015, 0.015, 0.64, mat(METAL, { rough: 0.3, metal: 0.8 }), 10), x, 0, 0.62),
        at(cyl(0.17, 0.15, 0.05, mat('#c28a5a', { rough: 0.9 })), x, 0.64, 0.62),
      ));
    }
    return g;
  },

  kitchen({ width = 3, upper = true }) {
    const front = mat('#e4e1da', { rough: 0.6 });
    const seam = mat('#b9b6ae');
    const n = Math.max(2, Math.round(width / 0.6));
    const g = group(
      at(box(width, 0.86, 0.6, front, { r: 0.008 }), 0, 0, 0),
      ...doorLines(width, 0.78, 0.06, 0.3, n, seam),
      at(box(width + 0.02, 0.04, 0.63, mat('#33363d', { rough: 0.35 }), { r: 0.008 }), 0, 0.86, 0.005),
      at(box(0.58, 0.012, 0.5, mat('#0c0d10', { rough: 0.15 }), { r: 0 }), -width / 4, 0.9, 0),
      at(box(0.5, 0.012, 0.38, mat(METAL, { rough: 0.3, metal: 0.9 }), { r: 0 }), width / 4, 0.9, 0.02),
      at(cyl(0.015, 0.015, 0.24, mat(METAL, { rough: 0.25, metal: 0.9 }), 10), width / 4, 0.9, -0.22),
    );
    if (upper) {
      g.add(
        at(box(width, 0.72, 0.35, front, { r: 0.008 }), 0, 1.48, -0.125),
        ...doorLines(width, 0.66, 1.51, 0.05, n, seam),
        at(box(0.7, 0.1, 0.42, mat('#2f3239', { rough: 0.4, metal: 0.4 }), { r: 0.008 }), -width / 4, 1.42, -0.09),
      );
    }
    return g;
  },

  fridge() {
    const body = mat('#c5c9d0', { rough: 0.35, metal: 0.5 });
    return group(
      at(box(0.7, 1.92, 0.68, body, { r: 0.025 }), 0, 0, 0),
      at(box(0.66, 0.008, 0.005, mat('#7c8088'), { r: 0 }), 0, 1.25, 0.34),
      at(box(0.02, 0.5, 0.03, mat('#70747c', { metal: 0.7, rough: 0.3 }), { r: 0.008 }), -0.26, 1.34, 0.35),
      at(box(0.02, 0.4, 0.03, mat('#70747c', { metal: 0.7, rough: 0.3 }), { r: 0.008 }), -0.26, 0.76, 0.35),
    );
  },

  bed({ width = 1.6, color = '#7f8fb5' }) {
    const depth = 2.1;
    const linen = mat('#f1efea', { rough: 1 });
    const g = group(
      at(box(width + 0.1, 0.26, depth + 0.04, mat(DARK_WOOD, { rough: 0.7 }), { r: 0.03 }), 0, 0.04, 0),
      at(box(width + 0.16, 1.02, 0.1, mat(darker(color, 0.6), { rough: 1 }), { r: 0.04 }), 0, 0, -depth / 2),
      at(box(width, 0.2, depth - 0.06, linen, { r: 0.07 }), 0, 0.28, 0.02),
      at(box(width + 0.05, 0.13, depth * 0.63, mat(color, { rough: 1 }), { r: 0.06 }), 0, 0.4, depth * 0.17),
      at(box(width + 0.06, 0.05, 0.3, mat(darker(color, 0.8), { rough: 1 }), { r: 0.02 }), 0, 0.5, depth * 0.36),
    );
    for (const sx of [-1, 1]) {
      const pillow = at(box(width / 2 - 0.14, 0.13, 0.42, linen, { r: 0.06 }), sx * width / 4, 0.46, -depth / 2 + 0.36);
      pillow.rotation.x = -0.18;
      g.add(pillow);
    }
    return g;
  },

  singleBed({ width = 0.95, color = '#7f8fb5' }) {
    const depth = 1.95;
    const linen = mat('#f1efea', { rough: 1 });
    const g = group(
      at(box(width + 0.08, 0.24, depth + 0.04, mat(DARK_WOOD, { rough: 0.7 }), { r: 0.03 }), 0, 0.04, 0),
      at(box(width + 0.12, 0.96, 0.09, mat(darker(color, 0.6), { rough: 1 }), { r: 0.04 }), 0, 0, -depth / 2),
      at(box(width, 0.19, depth - 0.06, linen, { r: 0.07 }), 0, 0.26, 0.02),
      at(box(width + 0.04, 0.12, depth * 0.64, mat(color, { rough: 1 }), { r: 0.06 }), 0, 0.38, depth * 0.16),
      at(box(width + 0.05, 0.045, 0.26, mat(darker(color, 0.8), { rough: 1 }), { r: 0.02 }), 0, 0.47, depth * 0.34),
    );
    const pillow = at(box(width * 0.68, 0.13, 0.38, linen, { r: 0.06 }), 0, 0.44, -depth / 2 + 0.34);
    pillow.rotation.x = -0.18;
    g.add(pillow);
    return g;
  },

  picture({ width = 0.85, height = 0.62, color = '#22252e', image = null }, onUpdate) {
    const frameMat = mat(color, { rough: 0.45, metal: 0.15 });
    const matte = mat('#f4f2ec', { rough: 0.85 });
    const tex = pictureTexture(image, onUpdate);
    const artMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.05 });
    const artW = Math.max(0.15, width - 0.1);
    const artH = Math.max(0.15, height - 0.1);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(artW, artH), artMat);
    art.position.set(0, height / 2, 0.026);
    return group(
      // Outer frame
      at(box(width, height, 0.036, frameMat, { r: 0.008 }), 0, 0, 0),
      // Inner white passe-partout
      at(box(width - 0.055, height - 0.055, 0.014, matte, { r: 0.003 }), 0, 0.0275, 0.015),
      art,
    );
  },

  gamingDesk({ width = 1.5, color = '#5a7dff' }) {
    const c = chair('#242731');
    c.position.z = 0.54;
    c.rotation.y = Math.PI;
    const screen = new THREE.MeshStandardMaterial({
      color: '#070a12', roughness: 0.25, emissive: color, emissiveIntensity: 0.38,
    });
    const rgbStrip = mat(color, { rough: 0.2, emissive: color, emissiveIntensity: 1.8 });
    const deskTop = mat('#222630', { rough: 0.45 });
    const leftMon = group(
      at(box(0.54, 0.32, 0.024, mat(BLACK, { rough: 0.35 }), { r: 0.008 }), 0, 0.88, 0),
      at(box(0.5, 0.28, 0.008, screen, { r: 0 }), 0, 0.9, 0.012),
      at(box(0.06, 0.14, 0.04, mat(BLACK), { r: 0.006 }), 0, 0.76, -0.02),
    );
    leftMon.position.set(-0.29, 0, -0.18);
    leftMon.rotation.y = 0.14;
    const rightMon = group(
      at(box(0.54, 0.32, 0.024, mat(BLACK, { rough: 0.35 }), { r: 0.008 }), 0, 0.88, 0),
      at(box(0.5, 0.28, 0.008, screen, { r: 0 }), 0, 0.9, 0.012),
      at(box(0.06, 0.14, 0.04, mat(BLACK), { r: 0.006 }), 0, 0.76, -0.02),
    );
    rightMon.position.set(0.29, 0, -0.18);
    rightMon.rotation.y = -0.14;
    // PC tower with subtle RGB accent line on the right side
    const pc = group(
      at(box(0.22, 0.44, 0.42, mat('#191c24', { rough: 0.35, metal: 0.3 }), { r: 0.012 }), width / 2 - 0.16, 0.76, -0.06),
      at(box(0.012, 0.36, 0.012, rgbStrip, { r: 0.003 }), width / 2 - 0.27, 0.8, 0.145),
    );
    return group(
      at(box(width, 0.04, 0.7, deskTop, { r: 0.012 }), 0, 0.72, 0),
      at(box(width - 0.04, 0.012, 0.012, rgbStrip, { r: 0.003 }), 0, 0.715, -0.35),
      ...legs(width, 0.7, 0.72, mat(BLACK, { rough: 0.4 }), 0.06, 0.024),
      at(box(0.38, 0.018, 0.13, mat('#2d313d', { rough: 0.5 }), { r: 0.005 }), -0.05, 0.76, 0.12),
      at(box(0.06, 0.022, 0.1, mat('#2d313d', { rough: 0.4 }), { r: 0.01 }), 0.24, 0.76, 0.12),
      leftMon, rightMon, pc, c,
    );
  },

  wallShelf({ width = 1.0, color = WOOD }) {
    const wood = mat(color, { rough: 0.55 });
    return group(
      at(box(width, 0.036, 0.22, wood, { r: 0.008 }), 0, 0, 0),
      at(box(0.04, 0.2, 0.16, mat('#c9553f', { rough: 0.9 }), { r: 0.004 }), -width / 2 + 0.14, 0.036, 0),
      at(box(0.035, 0.17, 0.15, mat('#3d6b8c', { rough: 0.9 }), { r: 0.004 }), -width / 2 + 0.185, 0.036, 0),
      at(box(0.038, 0.22, 0.16, mat('#d8c9a8', { rough: 0.9 }), { r: 0.004 }), -width / 2 + 0.228, 0.036, 0),
      at(cyl(0.055, 0.045, 0.09, mat('#d7d0c4', { rough: 0.7 })), width / 2 - 0.16, 0.036, 0),
      at(new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 1), mat('#4f9462', { rough: 0.9 })), width / 2 - 0.16, 0.16, 0),
    );
  },

  mirror({ width = 0.55, height = 1.45, color = '#2b2f3a' }) {
    const glass = new THREE.MeshStandardMaterial({ color: '#c4d4ea', roughness: 0.08, metalness: 0.92 });
    return group(
      at(box(width, height, 0.035, mat(color, { rough: 0.4, metal: 0.3 }), { r: 0.015 }), 0, 0, 0),
      at(box(width - 0.05, height - 0.05, 0.012, glass, { r: 0.008 }), 0, 0.025, 0.018),
    );
  },

  beanbag({ width = 0.78, color = '#6b7fa8' }) {
    const r = width / 2;
    const base = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat(color, { rough: 1 }));
    base.scale.set(1, 0.62, 1);
    base.position.y = r * 0.56;
    const top = new THREE.Mesh(new THREE.SphereGeometry(r * 0.62, 16, 12), mat(darker(color, 0.92), { rough: 1 }));
    top.scale.set(1, 0.72, 0.85);
    top.position.set(0, r * 0.92, -r * 0.2);
    return group(base, top);
  },

  stackedDesk({ width = 1.4, color = '#2b6eff' }) {
    const depth = 0.66;
    const deskH = 0.74;
    const wood = woodGrainMaterial('#88735d');
    const padMat = mat('#1a1c22', { rough: 0.92 });
    const rgbBlue = mat(color, { rough: 0.2, emissive: color, emissiveIntensity: 2.2 });
    const screenMat = new THREE.MeshStandardMaterial({
      color: '#0a1020', roughness: 0.24, emissive: '#355aa8', emissiveIntensity: 0.45,
    });
    const topScreenMat = new THREE.MeshStandardMaterial({
      color: '#090d18', roughness: 0.24, emissive: '#28457a', emissiveIntensity: 0.38,
    });
    const lightBarGlow = mat('#fff1d6', { rough: 0.2, emissive: '#ffe6bd', emissiveIntensity: 1.9 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#111622', roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.55 });

    // Wooden tabletop + solid slab side legs + back modesty bar
    const frame = [
      at(box(width, 0.036, depth, wood, { r: 0.008 }), 0, deskH - 0.036, 0),
      at(box(0.036, deskH - 0.036, depth - 0.04, wood, { r: 0.006 }), -width / 2 + 0.018, 0, 0),
      at(box(0.036, deskH - 0.036, depth - 0.04, wood, { r: 0.006 }), width / 2 - 0.018, 0, 0),
      at(box(width - 0.07, 0.16, 0.02, wood, { r: 0.004 }), 0, deskH - 0.2, -depth / 2 + 0.04),
      // Full-width matte black deskmat
      at(box(width - 0.14, 0.005, depth - 0.16, padMat, { r: 0.004 }), 0.02, deskH, 0.04),
    ];

    // Rolling wooden PC stand + black tempered-glass PC tower with blue RGB edge on bottom-left
    const pcX = -width / 2 + 0.24;
    const pcStand = group(
      at(box(0.4, 0.025, 0.52, wood, { r: 0.006 }), pcX, 0.045, 0.02),
      ...legs(0.36, 0.48, 0.045, mat(BLACK), 0.04, 0.016).map((l) => { l.position.x += pcX; l.position.z += 0.02; return l; }),
      // PC chassis
      at(box(0.24, 0.45, 0.45, mat('#15171e', { rough: 0.4, metal: 0.2 }), { r: 0.012 }), pcX, 0.07, 0.02),
      // Tempered glass panel facing inward (+x) with glowing white GPU & blue fan ring inside
      at(box(0.01, 0.37, 0.36, glassMat, { r: 0.002 }), pcX + 0.121, 0.11, 0.02),
      at(box(0.05, 0.04, 0.24, mat('#dfe3ec', { rough: 0.4 }), { r: 0.006 }), pcX + 0.07, 0.23, 0.02),
      // Vertical blue RGB accent strip along front-right edge
      at(box(0.014, 0.42, 0.014, rgbBlue, { r: 0.003 }), pcX + 0.118, 0.085, 0.242),
    );

    // Vertically stacked dual monitors (centered slightly right, matching real desk)
    const monX = 0.14;
    const monW = Math.min(0.64, width * 0.48);
    const monH = monW * 0.56;
    const monZ = -depth / 2 + 0.13;
    const botY = deskH + 0.14;
    const topY = botY + monH + 0.018;

    const topMonGroup = group(
      at(box(monW + 0.02, monH + 0.02, 0.022, mat(BLACK, { rough: 0.35 }), { r: 0.006 }), 0, 0, 0),
      at(box(monW - 0.01, monH - 0.01, 0.006, topScreenMat, { r: 0 }), 0, 0.01, 0.011),
      // Monitor lightbar + webcam on top
      at(box(monW * 0.72, 0.022, 0.032, mat('#20232b', { rough: 0.4 }), { r: 0.008 }), 0, monH + 0.022, 0.012),
      at(box(monW * 0.68, 0.008, 0.012, lightBarGlow, { r: 0.003 }), 0, monH + 0.016, 0.02),
      at(box(0.11, 0.035, 0.032, mat('#1c1f26', { rough: 0.35 }), { r: 0.01 }), 0, monH + 0.044, 0.01),
    );
    topMonGroup.position.set(monX, topY, monZ - 0.01);
    topMonGroup.rotation.x = 0.11; // slight ergonomic downward tilt

    const monitors = group(
      // Vertical monitor stand pole
      at(cyl(0.018, 0.018, 0.68, mat('#1e2129', { rough: 0.4, metal: 0.5 }), 12), monX, deskH, monZ - 0.04),
      // Bottom monitor
      at(box(monW + 0.02, monH + 0.02, 0.022, mat(BLACK, { rough: 0.35 }), { r: 0.006 }), monX, botY, monZ),
      at(box(monW - 0.01, monH - 0.01, 0.006, screenMat, { r: 0 }), monX, botY + 0.01, monZ + 0.011),
      topMonGroup,
    );

    // Desk peripherals: keyboard, mouse, red gamepad, handheld console, mug, red/white cube, trash bin
    const redPad = gamepadMesh('#8c2c34', '#2a1a1d');
    redPad.rotation.x = -Math.PI / 2 + 0.18;
    redPad.position.set(monX + 0.25, deskH + 0.025, 0.03);

    const accessories = group(
      // Compact mechanical keyboard with subtle backlight
      at(box(0.36, 0.022, 0.135, mat('#191b22', { rough: 0.45 }), { r: 0.006 }), 0.02, deskH + 0.005, 0.12),
      at(box(0.33, 0.006, 0.105, mat('#2d3a4d', { rough: 0.6, emissive: '#64b5f6', emissiveIntensity: 0.35 }), { r: 0.002 }), 0.02, deskH + 0.026, 0.12),
      // Mouse
      at(box(0.062, 0.03, 0.105, mat('#1d2028', { rough: 0.35 }), { r: 0.015 }), monX + 0.24, deskH + 0.005, 0.15),
      // Handheld console docked left of monitors
      at(box(0.24, 0.1, 0.032, mat('#1b1d24', { rough: 0.4 }), { r: 0.012 }), -0.26, deskH + 0.006, -0.08),
      // White handheld dock behind left
      at(box(0.18, 0.095, 0.025, mat('#eceae5', { rough: 0.5 }), { r: 0.008 }), -0.44, deskH + 0.006, -0.14),
      // Matte black thermal mug on far left
      at(cyl(0.045, 0.042, 0.13, mat('#1a1c22', { rough: 0.4 }), 14), -width / 2 + 0.14, deskH + 0.004, -0.02),
      // Red/white cube speaker/timer near stand
      at(box(0.075, 0.075, 0.075, mat('#e6e3dc', { rough: 0.4 }), { r: 0.01 }), monX - 0.04, deskH + 0.005, 0.0),
      at(cyl(0.026, 0.026, 0.008, mat('#c9322b', { rough: 0.4 }), 14), monX - 0.04, deskH + 0.042, 0.038),
      redPad,
      // Small black trash bin under right side
      at(cyl(0.11, 0.085, 0.26, mat('#1d2026', { rough: 0.6 }), 14), width / 2 - 0.17, 0, -0.06),
    );

    const c = chair('#242731');
    c.position.set(0.05, 0, 0.56);
    c.rotation.y = Math.PI;

    return group(...frame, pcStand, monitors, accessories, c);
  },

  pegboard({ width = 0.58, height = 0.58, color = '#1a1c22' }) {
    const board = at(box(width, height, 0.018, pegboardMaterial(color), { r: 0.008 }), 0, 0, 0);
    // 3 top gamepads (white on left, 2 black to its right) + 1 lower black gamepad
    const padWhite = gamepadMesh('#eceae5', '#2a2d35');
    padWhite.position.set(-width * 0.31, height * 0.82, 0.032);
    const padBlack1 = gamepadMesh('#1e2129', '#3d424f');
    padBlack1.position.set(0, height * 0.82, 0.032);
    const padBlack2 = gamepadMesh('#22262f', '#444a58');
    padBlack2.position.set(width * 0.31, height * 0.82, 0.032);
    const padBlack3 = gamepadMesh('#181a20', '#383d49');
    padBlack3.position.set(width * 0.29, height * 0.56, 0.032);
    // Small black pegboard trays/boxes + white card
    const trays = [
      at(box(width * 0.2, height * 0.15, 0.045, mat('#1f222a', { rough: 0.6 }), { r: 0.006 }), -width * 0.26, height * 0.46, 0.025),
      at(box(width * 0.2, height * 0.15, 0.045, mat('#1f222a', { rough: 0.6 }), { r: 0.006 }), -width * 0.01, height * 0.46, 0.025),
      at(box(width * 0.18, height * 0.11, 0.035, mat('#e6e3dc', { rough: 0.8 }), { r: 0.004 }), -width * 0.28, height * 0.18, 0.022),
      at(box(0.018, height * 0.28, 0.02, mat('#2d313c', { rough: 0.5 }), { r: 0.004 }), width * 0.06, height * 0.16, 0.02),
    ];
    return group(board, padWhite, padBlack1, padBlack2, padBlack3, ...trays);
  },

  curtain({ width = 1.65, height = 1.48, color = '#4e423a' }) {
    const valanceH = 0.12;
    const blindH = Math.max(0.3, height - valanceH);
    const valanceMat = mat(darker(color, 0.72), { rough: 0.65 });
    const fabricMat = curtainFabricMaterial(color);
    const railMat = mat(darker(color, 0.65), { rough: 0.5, metal: 0.2 });
    const chainMat = mat(METAL, { rough: 0.3, metal: 0.8 });
    const gap = 0.012;
    const panelW = (width - gap) / 2;

    return group(
      // Top dark valance / pelmet box
      at(box(width + 0.04, valanceH, 0.085, valanceMat, { r: 0.008 }), 0, blindH, 0.02),
      // Left & right woven roller blind panels with crisp center split
      at(box(panelW, blindH, 0.014, fabricMat, { r: 0.002 }), -(panelW + gap) / 2, 0.025, 0.008),
      at(box(panelW, blindH, 0.014, fabricMat, { r: 0.002 }), (panelW + gap) / 2, 0.025, 0.008),
      // Bottom weighted rails
      at(box(panelW, 0.03, 0.024, railMat, { r: 0.006 }), -(panelW + gap) / 2, 0, 0.009),
      at(box(panelW, 0.03, 0.024, railMat, { r: 0.006 }), (panelW + gap) / 2, 0, 0.009),
      // Side pull chain
      at(cyl(0.004, 0.004, blindH * 0.72, chainMat, 8), -width / 2 + 0.018, blindH * 0.28, 0.022),
    );
  },

  nightstand() {
    return group(
      at(box(0.46, 0.44, 0.4, mat(WOOD, { rough: 0.6 }), { r: 0.015 }), 0, 0.06, 0),
      ...legs(0.46, 0.4, 0.06, mat(BLACK), 0.06, 0.014),
      at(box(0.4, 0.006, 0.005, mat(DARK_WOOD), { r: 0 }), 0, 0.28, 0.2),
    );
  },

  dresser({ width = 1.3 }) {
    const g = group(
      ...legs(width, 0.45, 0.1, mat(BLACK), 0.06, 0.015),
      at(box(width, 0.74, 0.45, mat(WHITE, { rough: 0.6 }), { r: 0.015 }), 0, 0.1, 0),
      at(cyl(0.09, 0.07, 0.18, mat('#c9a15e', { rough: 0.4 })), width / 2 - 0.3, 0.84, 0),
    );
    for (let i = 1; i < 3; i++) g.add(at(box(width - 0.06, 0.006, 0.005, mat('#b9b6ae'), { r: 0 }), 0, 0.1 + 0.247 * i, 0.226));
    return g;
  },

  plant({ height = 1.2 }) {
    const rand = rng(Math.round(height * 1000));
    const leaves = [mat('#3f7d52', { rough: 0.9 }), mat('#4f9462', { rough: 0.9 }), mat('#35694a', { rough: 0.9 })];
    const g = group(
      at(cyl(0.17, 0.12, 0.3, mat('#d7d0c4', { rough: 0.8 })), 0, 0, 0),
      at(cyl(0.15, 0.15, 0.02, mat('#3a2c22', { rough: 1 })), 0, 0.285, 0),
      at(cyl(0.015, 0.02, height * 0.55, mat('#6b4a33', { rough: 1 }), 8), 0, 0.3, 0),
    );
    const count = Math.round(6 + height * 5);
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const y = 0.5 + t * (height - 0.62);
      const spread = 0.28 * Math.sin(Math.PI * (0.25 + t * 0.7));
      const a = rand() * Math.PI * 2;
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13 + rand() * 0.1, 1), leaves[i % 3]);
      blob.position.set(Math.cos(a) * spread * rand(), y, Math.sin(a) * spread * rand());
      blob.scale.y = 0.75 + rand() * 0.3;
      g.add(blob);
    }
    return g;
  },

  vanity({ width = 1.0 }) {
    const mirror = new THREE.MeshStandardMaterial({ color: '#b9c7dc', roughness: 0.12, metalness: 0.9 });
    return group(
      at(box(width, 0.62, 0.48, mat(WOOD, { rough: 0.6 }), { r: 0.012 }), 0, 0.2, 0),
      ...doorLines(width, 0.56, 0.23, 0.24, 2, mat(DARK_WOOD)),
      at(box(width + 0.03, 0.04, 0.5, mat(WHITE, { rough: 0.25 }), { r: 0.012 }), 0, 0.82, 0),
      at(cyl(0.19, 0.15, 0.1, mat(WHITE, { rough: 0.2 })), 0, 0.86, 0.02),
      at(cyl(0.012, 0.012, 0.2, mat(METAL, { rough: 0.2, metal: 0.9 }), 10), 0, 0.86, -0.18),
      at(box(width * 0.82, 0.8, 0.025, mirror, { r: 0.01 }), 0, 1.08, -0.225),
    );
  },

  bathtub() {
    return group(
      at(box(1.7, 0.56, 0.78, mat(WHITE, { rough: 0.25 }), { r: 0.1 }), 0, 0, 0),
      at(box(1.5, 0.02, 0.58, mat('#9fd3ec', { rough: 0.1, emissive: '#1d4f6b', emissiveIntensity: 0.25 }), { r: 0.009 }), 0, 0.545, 0),
      at(cyl(0.014, 0.014, 0.2, mat(METAL, { rough: 0.2, metal: 0.9 }), 10), -0.74, 0.56, 0),
    );
  },

  toilet() {
    const c = mat(WHITE, { rough: 0.25 });
    const bowl = at(cyl(0.19, 0.13, 0.4, c), 0, 0, 0.1);
    bowl.scale.z = 1.25;
    const lid = at(cyl(0.2, 0.2, 0.03, c), 0, 0.4, 0.1);
    lid.scale.z = 1.25;
    return group(at(box(0.38, 0.78, 0.17, c, { r: 0.03 }), 0, 0, -0.24), bowl, lid);
  },

  desk({ width = 1.4 }) {
    const c = chair('#2b2e37');
    c.position.z = 0.5;
    c.rotation.y = Math.PI;
    return group(
      at(box(width, 0.04, 0.65, mat(WOOD, { rough: 0.55 }), { r: 0.012 }), 0, 0.72, 0),
      ...legs(width, 0.65, 0.72, mat(BLACK), 0.06, 0.02),
      at(box(0.56, 0.34, 0.025, mat(BLACK, { rough: 0.3 }), { r: 0.008 }), 0, 0.86, -0.18),
      at(box(0.2, 0.1, 0.12, mat(BLACK), { r: 0.008 }), 0, 0.76, -0.18),
      c,
    );
  },

  wardrobe({ width = 1.6, height = 2.1, color = WHITE }) {
    return group(
      at(box(width, height, 0.6, mat(color, { rough: 0.6 }), { r: 0.015 }), 0, 0, 0),
      ...doorLines(width, height - 0.08, 0.04, 0.3, Math.max(2, Math.round(width / 0.55)), mat(darker(color, 0.78))),
    );
  },

  cornerWardrobe({ width = 1.6, depth = 1.4, height = 2.5, color = '#806a54', flip = false }) {
    const w = Math.max(0.8, width);
    const d = Math.max(0.8, depth);
    const arm = Math.min(0.56, Math.min(w, d) * 0.48);
    const s = flip ? 1 : -1; // -1 = side wing on left (-x), +1 = side wing on right (+x)
    const whiteFrame = mat('#efeee9', { rough: 0.52 });
    const doorWood = woodGrainMaterial(color);
    const seamMat = mat('#231d17', { rough: 0.8 });
    const chrome = mat('#d6dae2', { rough: 0.24, metal: 0.85 });

    const plinthH = 0.055;
    const crownH = 0.14;
    const trimW = 0.032;
    const doorH = Math.max(0.8, height - plinthH - crownH);
    const doorY = plinthH;

    const backZ = -d / 2 + arm / 2;
    const sideLen = Math.max(0.25, d - arm);
    const sideX = s * (w / 2 - arm / 2);
    const sideZ = -d / 2 + arm + sideLen / 2;

    const parts = [
      // White outer surround/carcass for both wings (visible as top fascia, bottom plinth, and crisp edge trims)
      at(box(w, height, arm, whiteFrame, { r: 0.008 }), 0, 0, backZ),
      at(box(arm, height, sideLen, whiteFrame, { r: 0.008 }), sideX, 0, sideZ),
    ];

    // Helper: long paired brushed-aluminum bar handle (with top & bottom standoffs)
    const addHandle = (x, yCenter, z, alongZ, dirSign) => {
      const len = Math.min(0.62, doorH * 0.29);
      const stand = 0.022;
      if (!alongZ) {
        parts.push(
          at(box(0.015, len, 0.014, chrome, { r: 0.003 }), x, yCenter - len / 2, z + stand),
          at(box(0.015, 0.016, stand, chrome, { r: 0.002 }), x, yCenter - len / 2 + 0.012, z + stand / 2),
          at(box(0.015, 0.016, stand, chrome, { r: 0.002 }), x, yCenter + len / 2 - 0.028, z + stand / 2),
        );
      } else {
        parts.push(
          at(box(0.014, len, 0.015, chrome, { r: 0.003 }), x + dirSign * stand, yCenter - len / 2, z),
          at(box(stand, 0.016, 0.015, chrome, { r: 0.002 }), x + dirSign * (stand / 2), yCenter - len / 2 + 0.012, z),
          at(box(stand, 0.016, 0.015, chrome, { r: 0.002 }), x + dirSign * (stand / 2), yCenter + len / 2 - 0.028, z),
        );
      }
    };

    const handleY = doorY + doorH * 0.56;

    // --- Main wing wood doors (exposed front face, inset between white side trims) ---
    const exposedW = Math.max(0.35, w - arm - trimW * 2);
    const exposedCenterX = flip ? (-arm / 2) : (arm / 2);
    const frontZ = backZ + arm / 2 + 0.009;
    parts.push(at(box(exposedW, doorH, 0.018, doorWood, { r: 0.003 }), exposedCenterX, doorY, frontZ));

    const mainPairs = Math.max(1, Math.round(exposedW / 0.92));
    const mainDoors = mainPairs * 2;
    const mainLeft = exposedCenterX - exposedW / 2;
    const mainDoorW = exposedW / mainDoors;
    for (let i = 1; i < mainDoors; i++) {
      const sx = mainLeft + mainDoorW * i;
      parts.push(at(box(0.006, doorH, 0.006, seamMat, { r: 0 }), sx, doorY, frontZ + 0.008));
      // Paired tall handles flank every odd seam (the center of each 2-door bay)
      if (i % 2 === 1) {
        const gap = Math.min(0.055, mainDoorW * 0.22);
        addHandle(sx - gap, handleY, frontZ + 0.009, false, 1);
        addHandle(sx + gap, handleY, frontZ + 0.009, false, 1);
      }
    }

    // --- Side L wing wood doors (inner-facing face, inset between white trims) ---
    const exposedSide = Math.max(0.35, sideLen - trimW * 2);
    const innerDir = -s; // points toward interior of the L
    const innerX = sideX + innerDir * (arm / 2 + 0.009);
    parts.push(at(box(0.018, doorH, exposedSide, doorWood, { r: 0.003 }), innerX, doorY, sideZ));

    const sidePairs = Math.max(1, Math.round(exposedSide / 0.92));
    const sideDoors = sidePairs * 2;
    const sideStart = sideZ - exposedSide / 2;
    const sideDoorW = exposedSide / sideDoors;
    for (let i = 1; i < sideDoors; i++) {
      const sz = sideStart + sideDoorW * i;
      parts.push(at(box(0.006, doorH, 0.006, seamMat, { r: 0 }), innerX + innerDir * 0.008, doorY, sz));
      if (i % 2 === 1) {
        const gap = Math.min(0.055, sideDoorW * 0.22);
        addHandle(innerX + innerDir * 0.009, handleY, sz - gap, true, innerDir);
        addHandle(innerX + innerDir * 0.009, handleY, sz + gap, true, innerDir);
      }
    }

    return group(parts);
  },

  bookshelf({ width = 1.0, height = 1.8 }) {
    const rand = rng(Math.round(width * 100 + height * 7));
    const wood = mat(WOOD, { rough: 0.6 });
    const g = group(at(box(width, height, 0.04, wood, { r: 0 }), 0, 0, -0.14));
    for (const sx of [-1, 1]) g.add(at(box(0.03, height, 0.32, wood, { r: 0 }), sx * (width / 2 - 0.015), 0, 0));
    const shelves = Math.round(height / 0.38);
    const colors = ['#c9553f', '#3d6b8c', '#d8c9a8', '#4f9462', '#8b93a7', '#d9b98a'];
    for (let i = 0; i <= shelves; i++) {
      const y = (height - 0.03) * (i / shelves);
      g.add(at(box(width, 0.03, 0.32, wood, { r: 0 }), 0, y, 0));
      if (i === shelves) break;
      let x = -width / 2 + 0.06;
      while (x < width / 2 - 0.12) {
        const bw = 0.03 + rand() * 0.04;
        const bh = 0.2 + rand() * 0.1;
        g.add(at(box(bw, bh, 0.2, mat(colors[Math.floor(rand() * colors.length)], { rough: 0.9 }), { r: 0 }), x + bw / 2, y + 0.03, 0));
        x += bw + 0.004;
        if (rand() < 0.12) x += 0.12;
      }
    }
    return g;
  },
};

export const FURNITURE_TYPES = Object.keys(builders);

const FURNITURE_I18N = {
  rug: ['Rug', 'Tapete'],
  sofa: ['Sofa', 'Sofá'],
  armchair: ['Armchair', 'Poltrona'],
  coffeeTable: ['Coffee table', 'Mesa de centro'],
  tv: ['TV / Stand', 'TV / Rack'],
  sideboard: ['Sideboard', 'Aparador'],
  diningSet: ['Dining set', 'Mesa de jantar'],
  island: ['Kitchen island', 'Ilha'],
  kitchen: ['Kitchen', 'Cozinha'],
  fridge: ['Fridge', 'Geladeira'],
  bed: ['Double bed', 'Cama de casal'],
  singleBed: ['Single bed', 'Cama de solteiro'],
  picture: ['Picture frame', 'Quadro com imagem'],
  pegboard: ['Pegboard', 'Pegboard com controles'],
  curtain: ['Roller blind / Curtain', 'Cortina / Persiana rolô'],
  stackedDesk: ['Stacked Setup Desk', 'Mesa Setup Stacked'],
  gamingDesk: ['Gaming desk', 'Mesa Gamer'],
  wallShelf: ['Wall shelf', 'Prateleira de parede'],
  mirror: ['Mirror', 'Espelho'],
  beanbag: ['Beanbag', 'Puff'],
  nightstand: ['Nightstand', 'Criado-mudo'],
  dresser: ['Dresser', 'Cômoda'],
  plant: ['Plant', 'Planta'],
  vanity: ['Vanity', 'Pia / Banheiro'],
  bathtub: ['Bathtub', 'Banheira'],
  toilet: ['Toilet', 'Vaso sanitário'],
  desk: ['Desk', 'Escrivaninha'],
  wardrobe: ['Wardrobe', 'Guarda-roupa'],
  cornerWardrobe: ['L-Shaped Wardrobe', 'Armário em L'],
  bookshelf: ['Bookshelf', 'Estante'],
};

export function furnitureLabel(type) {
  const pair = FURNITURE_I18N[type];
  return pair ? L(pair[0], pair[1]) : type;
}

export const FURNITURE_LABELS = new Proxy({}, {
  get: (_, prop) => (typeof prop === 'string' ? furnitureLabel(prop) : undefined),
});

const NATIVE_WIDTH = new Set([
  'rug', 'sofa', 'coffeeTable', 'tv', 'sideboard', 'diningSet', 'island', 'kitchen',
  'bed', 'singleBed', 'picture', 'pegboard', 'curtain', 'stackedDesk', 'gamingDesk', 'wallShelf', 'mirror', 'beanbag',
  'dresser', 'vanity', 'desk', 'wardrobe', 'cornerWardrobe', 'bookshelf',
]);
const NATIVE_DEPTH = new Set(['rug', 'cornerWardrobe']);

function defaultSize(type) {
  switch (type) {
    case 'rug': return [2, 1.4];
    case 'sofa': return [2.2, 0.95];
    case 'armchair': return [0.92, 0.88];
    case 'coffeeTable': return [1.1, 0.58];
    case 'tv': return [1.7, 0.4];
    case 'sideboard': return [1.6, 0.42];
    case 'diningSet': return [1.8, 1.9];
    case 'island': return [2, 1.1];
    case 'kitchen': return [3, 0.62];
    case 'fridge': return [0.7, 0.68];
    case 'bed': return [1.7, 2.14];
    case 'singleBed': return [1.03, 1.99];
    case 'picture': return [0.85, 0.12];
    case 'pegboard': return [0.58, 0.1];
    case 'curtain': return [1.65, 0.12];
    case 'stackedDesk': return [1.4, 0.66];
    case 'gamingDesk': return [1.5, 0.7];
    case 'wallShelf': return [1.0, 0.24];
    case 'mirror': return [0.55, 0.12];
    case 'beanbag': return [0.78, 0.78];
    case 'nightstand': return [0.46, 0.4];
    case 'dresser': return [1.3, 0.45];
    case 'plant': return [0.45, 0.45];
    case 'vanity': return [1, 0.5];
    case 'bathtub': return [1.7, 0.78];
    case 'toilet': return [0.4, 0.66];
    case 'desk': return [1.4, 0.65];
    case 'wardrobe': return [1.6, 0.6];
    case 'cornerWardrobe': return [1.6, 1.4];
    case 'bookshelf': return [1, 0.32];
    default: return [0.6, 0.6];
  }
}

// Approximate [width, depth] of each piece, for the 2D plan editor.
export function footprint(item) {
  if (item.type === 'rug') return item.size || [2, 1.4];
  const [dw, dd] = defaultSize(item.type);
  const w = item.width ? (item.type === 'bed' ? item.width + 0.1 : item.type === 'singleBed' ? item.width + 0.08 : item.width) : dw;
  const d = item.depth || (item.type === 'beanbag' && item.width ? item.width : dd);
  return [w, d];
}

export function buildFurniture(items, onUpdate = null) {
  const root = new THREE.Group();
  for (const item of items) {
    const make = builders[item.type];
    if (!make || !Array.isArray(item.pos)) {
      console.warn(`[plan] skipping furniture of unknown type "${item.type}"`);
      continue;
    }
    const g = make(item, onUpdate);
    const [dw, dd] = defaultSize(item.type);
    if (item.width && !NATIVE_WIDTH.has(item.type) && dw > 0) g.scale.x = item.width / dw;
    if (item.depth && !NATIVE_DEPTH.has(item.type) && dd > 0) g.scale.z = item.depth / dd;
    const y = item.y ?? DEFAULT_Y[item.type] ?? 0;
    g.position.set(item.pos[0], y, item.pos[1]);
    g.rotation.y = THREE.MathUtils.degToRad(item.rot || 0);
    const flat = g.userData.flat;
    g.traverse((o) => {
      if (o.isMesh) { o.castShadow = !flat; o.receiveShadow = true; }
    });
    root.add(g);
  }
  return root;
}
