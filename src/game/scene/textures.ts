import * as THREE from 'three';

export interface ProceduralTextures {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  checkeredMap: THREE.CanvasTexture;
  railMap: THREE.CanvasTexture;
  garageMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  brakeRotorMap: THREE.CanvasTexture;
  rearGrilleMap: THREE.CanvasTexture;
  tireSidewallMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextures {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // 1. Asphalt diffuse map with aggregate grain, subtle darker racing line & crisp edge lines
  const [ac, actx] = makeCanvas(512, 512);
  actx.fillStyle = '#2d333c';
  actx.fillRect(0, 0, 512, 512);

  // Subtle rubber groove along center
  const groove = actx.createLinearGradient(0, 0, 512, 0);
  groove.addColorStop(0.0, 'rgba(30, 35, 42, 0.35)');
  groove.addColorStop(0.2, 'rgba(18, 22, 28, 0.1)');
  groove.addColorStop(0.5, 'rgba(14, 17, 22, 0.28)');
  groove.addColorStop(0.8, 'rgba(18, 22, 28, 0.1)');
  groove.addColorStop(1.0, 'rgba(30, 35, 42, 0.35)');
  actx.fillStyle = groove;
  actx.fillRect(0, 0, 512, 512);

  // Aggregate noise speckles
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 34 + Math.floor(Math.random() * 34);
    actx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.36)`;
    actx.fillRect(x, y, 2, 2);
  }

  // Subtle tire scrub marks
  actx.strokeStyle = 'rgba(12, 14, 18, 0.16)';
  actx.lineWidth = 10;
  actx.beginPath();
  actx.moveTo(188, 0);
  actx.lineTo(188, 512);
  actx.moveTo(324, 0);
  actx.lineTo(324, 512);
  actx.stroke();

  // Crisp white track limit lines along edges
  actx.fillStyle = '#e5e7eb';
  actx.fillRect(14, 0, 12, 512);
  actx.fillRect(486, 0, 12, 512);

  // Subtle center dashes
  actx.fillStyle = 'rgba(229, 231, 235, 0.42)';
  for (let y = 0; y < 512; y += 128) {
    actx.fillRect(253, y + 18, 6, 56);
  }

  const asphaltMap = new THREE.CanvasTexture(ac);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = maxAniso;

  // 2. Asphalt grayscale bump map
  const [bc, bctx] = makeCanvas(256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 90 + Math.floor(Math.random() * 80);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(x, y, 2, 2);
  }
  const asphaltBump = new THREE.CanvasTexture(bc);
  asphaltBump.wrapS = THREE.RepeatWrapping;
  asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = maxAniso;

  // 3. Red / white painted motorsport curb map
  const [cc, cctx] = makeCanvas(256, 256);
  for (let y = 0; y < 256; y += 64) {
    cctx.fillStyle = (y / 64) % 2 === 0 ? '#dc2626' : '#f1f5f9';
    cctx.fillRect(0, y, 256, 64);
    cctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    cctx.fillRect(0, y, 256, 4);
  }
  // Slight weathering
  for (let i = 0; i < 1600; i++) {
    cctx.fillStyle = 'rgba(30, 30, 30, 0.08)';
    cctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 2);
  }
  const curbMap = new THREE.CanvasTexture(cc);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = THREE.RepeatWrapping;
  curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = maxAniso;

  // 4. Warm gravel runoff trap map
  const [gc, gctx] = makeCanvas(256, 256);
  gctx.fillStyle = '#c9bba0';
  gctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const shade = 155 + Math.floor(Math.random() * 65);
    gctx.fillStyle = `rgb(${shade},${shade - 12},${shade - 32})`;
    gctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  // Groomed rake lines
  gctx.strokeStyle = 'rgba(110, 96, 74, 0.14)';
  gctx.lineWidth = 4;
  for (let x = 8; x < 256; x += 24) {
    gctx.beginPath();
    gctx.moveTo(x, 0);
    gctx.lineTo(x, 256);
    gctx.stroke();
  }
  const gravelMap = new THREE.CanvasTexture(gc);
  gravelMap.colorSpace = THREE.SRGBColorSpace;
  gravelMap.wrapS = THREE.RepeatWrapping;
  gravelMap.wrapT = THREE.RepeatWrapping;
  gravelMap.anisotropy = maxAniso;

  // 5. Mediterranean / Alpine turf terrain texture
  const [tc, tctx] = makeCanvas(512, 512);
  tctx.fillStyle = '#536d3e';
  tctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12000; i++) {
    const g = 88 + Math.floor(Math.random() * 44);
    const r = Math.floor(g * 0.72 + Math.random() * 14);
    const b = Math.floor(g * 0.54 + Math.random() * 8);
    tctx.fillStyle = `rgba(${r},${g},${b},0.38)`;
    tctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
  }
  const terrainMap = new THREE.CanvasTexture(tc);
  terrainMap.colorSpace = THREE.SRGBColorSpace;
  terrainMap.wrapS = THREE.RepeatWrapping;
  terrainMap.wrapT = THREE.RepeatWrapping;
  terrainMap.repeat.set(36, 36);
  terrainMap.anisotropy = maxAniso;

  // 6. Soft radial contact shadow disc for vehicles
  const [sc, sctx] = makeCanvas(128, 128);
  const grad = sctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(2, 6, 23, 0.72)');
  grad.addColorStop(0.62, 'rgba(2, 6, 23, 0.42)');
  grad.addColorStop(1.0, 'rgba(2, 6, 23, 0.0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(sc);

  // 7. Checkered start/finish line texture
  const [kc, kctx] = makeCanvas(256, 64);
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      kctx.fillStyle = ((x / sq) + (y / sq)) % 2 === 0 ? '#f8fafc' : '#0f172a';
      kctx.fillRect(x, y, sq, sq);
    }
  }
  const checkeredMap = new THREE.CanvasTexture(kc);
  checkeredMap.colorSpace = THREE.SRGBColorSpace;
  checkeredMap.anisotropy = maxAniso;

  // 8. Corrugated Armco steel guardrail texture
  const [rc, rctx] = makeCanvas(256, 128);
  const rg = rctx.createLinearGradient(0, 0, 0, 128);
  rg.addColorStop(0.0, '#cbd5e1');
  rg.addColorStop(0.18, '#f1f5f9');
  rg.addColorStop(0.32, '#64748b');
  rg.addColorStop(0.5, '#cbd5e1');
  rg.addColorStop(0.68, '#f1f5f9');
  rg.addColorStop(0.82, '#64748b');
  rg.addColorStop(1.0, '#94a3b8');
  rctx.fillStyle = rg;
  rctx.fillRect(0, 0, 256, 128);
  rctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  rctx.fillRect(0, 56, 256, 14);
  for (let x = 0; x < 256; x += 64) {
    rctx.fillStyle = 'rgba(30, 41, 59, 0.25)';
    rctx.fillRect(x, 0, 4, 128);
  }
  const railMap = new THREE.CanvasTexture(rc);
  railMap.colorSpace = THREE.SRGBColorSpace;
  railMap.wrapS = THREE.RepeatWrapping;
  railMap.wrapT = THREE.ClampToEdgeWrapping;
  railMap.anisotropy = maxAniso;

  // 9. Pit garage bay door facade texture
  const [pc, pctx] = makeCanvas(512, 128);
  pctx.fillStyle = '#e2e8f0';
  pctx.fillRect(0, 0, 512, 128);
  for (let x = 16; x < 512; x += 124) {
    // Dark recessed garage bay opening
    pctx.fillStyle = '#1e293b';
    pctx.fillRect(x, 34, 96, 94);
    // Overhead shutter slats
    pctx.fillStyle = '#334155';
    pctx.fillRect(x, 34, 96, 24);
    pctx.fillStyle = 'rgba(148,163,184,0.28)';
    pctx.fillRect(x, 42, 96, 3);
    pctx.fillRect(x, 50, 96, 3);
    // Team header stripe above bay
    pctx.fillStyle = x % 248 === 16 ? '#dc2626' : '#0f172a';
    pctx.fillRect(x, 12, 96, 16);
  }
  const garageMap = new THREE.CanvasTexture(pc);
  garageMap.colorSpace = THREE.SRGBColorSpace;
  garageMap.wrapS = THREE.RepeatWrapping;
  garageMap.wrapT = THREE.ClampToEdgeWrapping;
  garageMap.anisotropy = maxAniso;

  // 10. 2x2 diagonal twill carbon-fiber weave diffuse & bump maps
  const [cfc, cfctx] = makeCanvas(128, 128);
  cfctx.fillStyle = '#111419';
  cfctx.fillRect(0, 0, 128, 128);
  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      const bright = phase < 2;
      const g = bright ? cfctx.createLinearGradient(x, y, x + cell, y + cell) : cfctx.createLinearGradient(x + cell, y, x, y + cell);
      g.addColorStop(0, bright ? '#1a2029' : '#0b0e12');
      g.addColorStop(0.5, bright ? '#363f4d' : '#1b212a');
      g.addColorStop(1, bright ? '#141920' : '#090b0f');
      cfctx.fillStyle = g;
      cfctx.fillRect(x, y, cell, cell);
    }
  }
  const carbonMap = new THREE.CanvasTexture(cfc);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = THREE.RepeatWrapping;
  carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(4, 4);
  carbonMap.anisotropy = maxAniso;

  const [cfbc, cfbctx] = makeCanvas(128, 128);
  cfbctx.fillStyle = '#808080';
  cfbctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      cfbctx.fillStyle = phase < 2 ? '#b8b8b8' : '#585858';
      cfbctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  const carbonBump = new THREE.CanvasTexture(cfbc);
  carbonBump.wrapS = THREE.RepeatWrapping;
  carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(4, 4);

  // 11. Cross-drilled carbon-ceramic brake rotor face texture
  const [brc, brctx] = makeCanvas(256, 256);
  brctx.fillStyle = '#1e293b';
  brctx.fillRect(0, 0, 256, 256);
  const discGrad = brctx.createRadialGradient(128, 128, 42, 128, 128, 124);
  discGrad.addColorStop(0.0, '#1f2937');
  discGrad.addColorStop(0.45, '#334155');
  discGrad.addColorStop(0.48, '#64748b');
  discGrad.addColorStop(0.75, '#94a3b8');
  discGrad.addColorStop(0.95, '#64748b');
  discGrad.addColorStop(1.0, '#334155');
  brctx.fillStyle = discGrad;
  brctx.beginPath();
  brctx.arc(128, 128, 124, 0, Math.PI * 2);
  brctx.fill();
  // Cross-drilled cooling holes + machined slots
  brctx.fillStyle = '#0f172a';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    for (let rIdx = 0; rIdx < 3; rIdx++) {
      const r = 72 + rIdx * 18;
      const aa = a + rIdx * 0.08;
      brctx.beginPath();
      brctx.arc(128 + Math.cos(aa) * r, 128 + Math.sin(aa) * r, 3.2, 0, Math.PI * 2);
      brctx.fill();
    }
  }
  const brakeRotorMap = new THREE.CanvasTexture(brc);
  brakeRotorMap.colorSpace = THREE.SRGBColorSpace;
  brakeRotorMap.anisotropy = maxAniso;

  // 12. Fine motorsport hex mesh grille texture
  const [rgc, rgctx] = makeCanvas(128, 128);
  rgctx.fillStyle = '#05070a';
  rgctx.fillRect(0, 0, 128, 128);
  rgctx.strokeStyle = '#334155';
  rgctx.lineWidth = 2;
  const hs = 12;
  for (let row = 0; row < 14; row++) {
    for (let col = 0; col < 14; col++) {
      const cx = col * hs * 1.15 + (row % 2 === 0 ? 0 : hs * 0.57);
      const cy = row * hs * 0.9;
      rgctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k + Math.PI / 6;
        const px = cx + Math.cos(ang) * (hs * 0.5);
        const py = cy + Math.sin(ang) * (hs * 0.5);
        if (k === 0) rgctx.moveTo(px, py);
        else rgctx.lineTo(px, py);
      }
      rgctx.closePath();
      rgctx.stroke();
    }
  }
  const rearGrilleMap = new THREE.CanvasTexture(rgc);
  rearGrilleMap.colorSpace = THREE.SRGBColorSpace;
  rearGrilleMap.wrapS = THREE.RepeatWrapping;
  rearGrilleMap.wrapT = THREE.RepeatWrapping;
  rearGrilleMap.repeat.set(3, 1);

  // 13. Racing slick tire sidewall texture with crisp brand ring & pressure markings
  const [twc, twctx] = makeCanvas(256, 256);
  twctx.fillStyle = '#15181e';
  twctx.fillRect(0, 0, 256, 256);
  twctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
  twctx.lineWidth = 5;
  twctx.setLineDash([38, 22]);
  twctx.beginPath();
  twctx.arc(128, 128, 102, 0, Math.PI * 2);
  twctx.stroke();
  twctx.setLineDash([]);
  twctx.strokeStyle = '#dc2626';
  twctx.lineWidth = 3;
  twctx.beginPath();
  twctx.arc(128, 128, 92, 0.25, 1.35);
  twctx.stroke();
  twctx.beginPath();
  twctx.arc(128, 128, 92, Math.PI + 0.25, Math.PI + 1.35);
  twctx.stroke();
  twctx.fillStyle = '#0c0e12';
  twctx.beginPath();
  twctx.arc(128, 128, 82, 0, Math.PI * 2);
  twctx.fill();
  const tireSidewallMap = new THREE.CanvasTexture(twc);
  tireSidewallMap.colorSpace = THREE.SRGBColorSpace;
  tireSidewallMap.anisotropy = maxAniso;

  return {
    asphaltMap,
    asphaltBump,
    curbMap,
    gravelMap,
    terrainMap,
    contactShadow,
    checkeredMap,
    railMap,
    garageMap,
    carbonMap,
    carbonBump,
    brakeRotorMap,
    rearGrilleMap,
    tireSidewallMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      curbMap.dispose();
      gravelMap.dispose();
      terrainMap.dispose();
      contactShadow.dispose();
      checkeredMap.dispose();
      railMap.dispose();
      garageMap.dispose();
      carbonMap.dispose();
      carbonBump.dispose();
      brakeRotorMap.dispose();
      rearGrilleMap.dispose();
      tireSidewallMap.dispose();
    },
  };
}
