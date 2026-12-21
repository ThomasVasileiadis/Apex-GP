import * as THREE from 'three';
import { LIVERIES, type LiveryDef } from '../types';
import type { ProceduralTextures } from './textures';

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[]; // [FL, FR, RL, RR] spin meshes
  frontPivots: THREE.Group[]; // [FL, FR] steer pivots
  brakeLights: THREE.MeshStandardMaterial;
  rainLight: THREE.MeshStandardMaterial;
  brakeDiscMats: THREE.MeshStandardMaterial[];
  flameL: THREE.Mesh;
  flameR: THREE.Mesh;
  liveryId: string;
  dispose: () => void;
}

function makeLabelSprite(text: string, colorHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  ctx.fillStyle = 'rgba(10, 14, 24, 0.8)';
  ctx.beginPath();
  ctx.roundRect(16, 12, 224, 40, 8);
  ctx.fill();

  ctx.fillStyle = colorHex;
  ctx.fillRect(24, 20, 6, 24);

  ctx.font = '700 24px "DM Sans", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 136, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.4, 0.6, 1);
  sprite.position.set(0, 2.08, 0);
  sprite.renderOrder = 10;
  return sprite;
}

function makeNumberPlateTexture(number: string, secondaryHex: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 192, 128);

  // Clean motorsport number panel
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.roundRect(8, 8, 176, 112, 12);
  ctx.fill();

  ctx.fillStyle = secondaryHex;
  ctx.fillRect(8, 8, 176, 22);
  ctx.fillStyle = accentHex;
  ctx.fillRect(8, 30, 176, 5);

  ctx.font = '800 13px "Oxanium", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GT3 PRO', 96, 19);

  ctx.font = '800 68px "Oxanium", sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(number, 96, 79);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunstripTexture(primaryHex: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 38, 256, 6);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 44, 256, 4);
  ctx.font = '800 24px "Oxanium", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX GT3', 128, 21);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Curved sculpted GT3 main hull silhouette (in Z-forward, Y-up plane, extruded across X).
 */
function createSculptedBodyShape(): THREE.Shape {
  const s = new THREE.Shape();
  // Start lower rear bumper
  s.moveTo(-2.14, 0.28);
  // Swept-up rear diffuser edge to fascia
  s.lineTo(-2.22, 0.34);
  s.quadraticCurveTo(-2.28, 0.56, -2.21, 0.78);
  // Rear deck lip (tucking smoothly under swan-neck wing)
  s.quadraticCurveTo(-2.06, 0.90, -1.72, 0.94);
  // Muscular rear haunch curve tapering forward to shoulder line
  s.bezierCurveTo(-1.35, 0.98, -0.95, 0.96, -0.45, 0.91);
  // Sleek low door beltline sweeping forward to front fender peak
  s.lineTo(0.85, 0.87);
  s.quadraticCurveTo(1.32, 0.84, 1.66, 0.72);
  // Aggressive sloping supercar nose cone
  s.bezierCurveTo(1.94, 0.62, 2.18, 0.48, 2.27, 0.34);
  s.lineTo(2.28, 0.20);
  // Flat aerodynamic undertray bottom
  s.lineTo(-2.08, 0.19);
  s.closePath();
  return s;
}

/**
 * Sleek teardrop fastback greenhouse profile (windshield -> curved roof -> rear louver deck).
 */
function createCanopyShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-1.42, 0.89);
  // Fastback sloping rear glass deck
  s.bezierCurveTo(-1.05, 1.12, -0.68, 1.24, -0.25, 1.26);
  // Smooth arched roof line
  s.quadraticCurveTo(0.12, 1.26, 0.42, 1.18);
  // Steeply raked curved front windshield
  s.bezierCurveTo(0.72, 1.06, 0.94, 0.93, 1.12, 0.82);
  s.lineTo(-1.42, 0.84);
  s.closePath();
  return s;
}

/**
 * Sculpted GT3 airfoil wing cross-section (cambered downforce blade).
 */
function createWingAirfoilShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.22, 0.02);
  s.quadraticCurveTo(0.02, -0.025, -0.22, 0.075);
  s.lineTo(-0.22, 0.095);
  s.quadraticCurveTo(0.02, 0.028, 0.22, 0.048);
  s.closePath();
  return s;
}

/**
 * Realistic curved-shoulder racing slick tire built with LatheGeometry around X-axis.
 */
function createSlickTireGeometry(outerR: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shoulderR = outerR - 0.032;
  const innerR = outerR - 0.125;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -hw + 0.015),
    new THREE.Vector2(shoulderR, -hw),
    new THREE.Vector2(outerR, -hw + 0.026),
    new THREE.Vector2(outerR + 0.004, 0),
    new THREE.Vector2(outerR, hw - 0.026),
    new THREE.Vector2(shoulderR, hw),
    new THREE.Vector2(innerR, hw - 0.015),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Widebody fender flare arch shell wrapping smoothly over a wheel well.
 */
function createFenderArchShape(radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const outerR = radius + 0.11;
  s.absarc(0, 0, outerR, -0.08, Math.PI + 0.08, false);
  s.absarc(0, 0, radius - 0.01, Math.PI + 0.08, -0.08, true);
  s.closePath();
  return s;
}

export function createCarRig(
  liveryId: string,
  textures: ProceduralTextures,
  isSoftwareGl: boolean,
  driverLabel?: string
): CarRig {
  const livery: LiveryDef = LIVERIES.find((l) => l.id === liveryId) ?? LIVERIES[0];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Showroom PBR Materials ---
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.primary),
      metalness: 0.56,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 1.0,
    })
  );
  const secondaryMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.secondary),
      metalness: 0.35,
      roughness: 0.32,
      clearcoat: 0.7,
      clearcoatRoughness: 0.12,
    })
  );
  const accentMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.accent),
      metalness: 0.28,
      roughness: 0.24,
      clearcoat: 0.85,
    })
  );
  const carbonMat = track(
    new THREE.MeshPhysicalMaterial({
      map: textures.carbonMap,
      bumpMap: textures.carbonBump,
      bumpScale: 0.008,
      color: 0xffffff,
      metalness: 0.42,
      roughness: 0.34,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    })
  );
  const grilleMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.rearGrilleMap,
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.65,
    })
  );
  const wellMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x090b0f,
      metalness: 0.1,
      roughness: 0.92,
    })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x09111e,
      metalness: 0.2,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      transparent: true,
      opacity: isSoftwareGl ? 0.76 : 0.72,
    })
  );
  const interiorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161a22,
      metalness: 0.1,
      roughness: 0.88,
    })
  );
  const cageMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.75,
      roughness: 0.32,
    })
  );
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x14171c,
      metalness: 0.05,
      roughness: 0.86,
    })
  );
  const tireSidewallMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.tireSidewallMap,
      metalness: 0.06,
      roughness: 0.82,
    })
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd8dee6,
      metalness: 0.94,
      roughness: 0.18,
    })
  );
  const rimDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262c36,
      metalness: 0.88,
      roughness: 0.24,
    })
  );
  const titaniumMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9aa9be,
      metalness: 0.96,
      roughness: 0.16,
    })
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(livery.accent === '#f8fafc' ? '#dc2626' : livery.accent),
      metalness: 0.45,
      roughness: 0.3,
    })
  );
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff6dc,
      emissiveIntensity: 2.8,
      roughness: 0.1,
    })
  );
  const brakeLights = track(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff1e1e,
      emissiveIntensity: 0.85,
      roughness: 0.15,
    })
  );
  const rainLight = track(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xff2200,
      emissiveIntensity: 0.55,
      roughness: 0.2,
    })
  );

  // Per-livery number & windshield banner textures
  const numberTex = track(makeNumberPlateTexture(livery.number, livery.secondary, livery.accent));
  const numberMat = track(
    new THREE.MeshStandardMaterial({
      map: numberTex,
      roughness: 0.25,
      metalness: 0.1,
    })
  );
  const sunstripTex = track(makeSunstripTexture(livery.primary, livery.accent));
  const sunstripMat = track(
    new THREE.MeshStandardMaterial({
      map: sunstripTex,
      roughness: 0.22,
      metalness: 0.15,
    })
  );

  // 1. Sculpted GT3 central hull (smooth curves + multi-segment bevels)
  const hullGeo = track(
    new THREE.ExtrudeGeometry(createSculptedBodyShape(), {
      depth: 1.56,
      curveSegments: 12,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.055,
      bevelSegments: 4,
    })
  );
  hullGeo.translate(0, 0, -0.78);
  hullGeo.rotateY(-Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.castShadow = !isSoftwareGl;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // 2. Sculpted widebody front & rear haunches (gives authentic hourglass GT3 width!)
  const archGeoF = track(
    new THREE.ExtrudeGeometry(createFenderArchShape(0.39), {
      depth: 0.18,
      curveSegments: 16,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 2,
    })
  );
  archGeoF.translate(0, 0, -0.09);
  archGeoF.rotateY(-Math.PI / 2);

  const archGeoR = track(
    new THREE.ExtrudeGeometry(createFenderArchShape(0.41), {
      depth: 0.24,
      curveSegments: 16,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 2,
    })
  );
  archGeoR.translate(0, 0, -0.12);
  archGeoR.rotateY(-Math.PI / 2);

  const archPlacements: [number, number, number, THREE.BufferGeometry][] = [
    [-0.86, 0.34, 1.34, archGeoF],
    [0.86, 0.34, 1.34, archGeoF],
    [-0.89, 0.34, -1.34, archGeoR],
    [0.89, 0.34, -1.34, archGeoR],
  ];
  for (const [ax, ay, az, geo] of archPlacements) {
    const flare = new THREE.Mesh(geo, paintMat);
    flare.position.set(ax, ay, az);
    flare.castShadow = !isSoftwareGl;
    bodyGroup.add(flare);
  }

  // Dark recessed inner wheel-well liners
  const wellGeo = track(new THREE.CylinderGeometry(0.39, 0.39, 0.38, 16, 1, false, 0, Math.PI));
  wellGeo.rotateZ(Math.PI / 2);
  const wellCoords: [number, number, number][] = [
    [-0.82, 0.34, 1.34],
    [0.82, 0.34, 1.34],
    [-0.84, 0.34, -1.34],
    [0.84, 0.34, -1.34],
  ];
  for (const [wx, wy, wz] of wellCoords) {
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(wx, wy, wz);
    bodyGroup.add(well);
  }

  // Sculpted shoulder blisters over front & rear fenders
  const shoulderGeo = track(new THREE.SphereGeometry(0.44, 18, 12));
  shoulderGeo.scale(0.44, 0.32, 1.52);
  const shCoords: [number, number, number][] = [
    [-0.75, 0.72, 1.24],
    [0.75, 0.72, 1.24],
    [-0.77, 0.79, -1.24],
    [0.77, 0.79, -1.24],
  ];
  for (const [sx, sy, sz] of shCoords) {
    const sh = new THREE.Mesh(shoulderGeo, paintMat);
    sh.position.set(sx, sy, sz);
    bodyGroup.add(sh);
  }

  // 3. Sculpted racing center livery stripes & hood radiator extractors
  const hoodCenterStripe = track(new THREE.BoxGeometry(0.42, 0.025, 1.48));
  const hcs = new THREE.Mesh(hoodCenterStripe, secondaryMat);
  hcs.position.set(0, 0.76, 1.42);
  hcs.rotation.x = 0.28;
  bodyGroup.add(hcs);

  const hoodPinGeo = track(new THREE.BoxGeometry(0.055, 0.028, 1.54));
  const hpl = new THREE.Mesh(hoodPinGeo, accentMat);
  hpl.position.set(-0.24, 0.755, 1.42);
  hpl.rotation.x = 0.28;
  const hpr = new THREE.Mesh(hoodPinGeo, accentMat);
  hpr.position.set(0.24, 0.755, 1.42);
  hpr.rotation.x = 0.28;
  bodyGroup.add(hpl, hpr);

  // Recessed hood cooling vent + louver slats
  const hoodVentGeo = track(new THREE.BoxGeometry(0.64, 0.04, 0.56));
  const hoodVent = new THREE.Mesh(hoodVentGeo, grilleMat);
  hoodVent.position.set(0, 0.71, 1.56);
  hoodVent.rotation.x = 0.29;
  bodyGroup.add(hoodVent);

  // Hood racing number panel
  const hoodNumGeo = track(new THREE.PlaneGeometry(0.56, 0.38));
  hoodNumGeo.rotateX(-Math.PI / 2 + 0.27);
  const hoodNum = new THREE.Mesh(hoodNumGeo, numberMat);
  hoodNum.position.set(0, 0.80, 1.18);
  bodyGroup.add(hoodNum);

  // 4. Deep side-pod cooling scoops & sculpted carbon side skirts
  const intakeGeo = track(new THREE.BoxGeometry(0.18, 0.34, 0.82));
  const intakeL = new THREE.Mesh(intakeGeo, grilleMat);
  intakeL.position.set(-0.88, 0.53, -0.45);
  const intakeR = new THREE.Mesh(intakeGeo, grilleMat);
  intakeR.position.set(0.88, 0.53, -0.45);
  bodyGroup.add(intakeL, intakeR);

  const bladeGeo = track(new THREE.BoxGeometry(0.22, 0.035, 0.65));
  const bladeL = new THREE.Mesh(bladeGeo, carbonMat);
  bladeL.position.set(-0.91, 0.52, -0.35);
  bladeL.rotation.x = 0.14;
  const bladeR = new THREE.Mesh(bladeGeo, carbonMat);
  bladeR.position.set(0.91, 0.52, -0.35);
  bladeR.rotation.x = 0.14;
  bodyGroup.add(bladeL, bladeR);

  // Crisp side door number roundels
  const doorNumGeo = track(new THREE.PlaneGeometry(0.66, 0.42));
  const doorNumL = new THREE.Mesh(doorNumGeo, numberMat);
  doorNumL.position.set(-0.946, 0.59, 0.24);
  doorNumL.rotation.y = -Math.PI / 2;
  const doorNumR = new THREE.Mesh(doorNumGeo, numberMat);
  doorNumR.position.set(0.946, 0.59, 0.24);
  doorNumR.rotation.y = Math.PI / 2;
  bodyGroup.add(doorNumL, doorNumR);

  // Full-length carbon side skirts + rear bargeboard fins
  const skirtGeo = track(new THREE.BoxGeometry(0.18, 0.075, 2.04));
  const skirtL = new THREE.Mesh(skirtGeo, carbonMat);
  skirtL.position.set(-0.95, 0.17, 0);
  const skirtR = new THREE.Mesh(skirtGeo, carbonMat);
  skirtR.position.set(0.95, 0.17, 0);
  bodyGroup.add(skirtL, skirtR);

  const bargeGeo = track(new THREE.BoxGeometry(0.03, 0.24, 0.34));
  const bargeL = new THREE.Mesh(bargeGeo, carbonMat);
  bargeL.position.set(-1.02, 0.27, -0.82);
  const bargeR = new THREE.Mesh(bargeGeo, carbonMat);
  bargeR.position.set(1.02, 0.27, -0.82);
  bodyGroup.add(bargeL, bargeR);

  // 5. Sleek teardrop fastback greenhouse & VISIBLE cockpit interior
  const canopyGeo = track(
    new THREE.ExtrudeGeometry(createCanopyShape(), {
      depth: 1.24,
      curveSegments: 14,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.04,
      bevelSegments: 3,
    })
  );
  canopyGeo.translate(0, 0, -0.62);
  canopyGeo.rotateY(-Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  bodyGroup.add(canopy);

  // Cockpit interior silhouette visible through tinted glass (dashboard, bucket seat, driver helmet, roll cage)
  const dashGeo = track(new THREE.BoxGeometry(1.12, 0.22, 0.42));
  const dash = new THREE.Mesh(dashGeo, interiorMat);
  dash.position.set(0, 0.87, 0.56);
  bodyGroup.add(dash);

  const seatGeo = track(new THREE.BoxGeometry(0.42, 0.42, 0.18));
  const seat = new THREE.Mesh(seatGeo, interiorMat);
  seat.position.set(0.24, 0.94, -0.18);
  seat.rotation.x = -0.18;
  bodyGroup.add(seat);

  const helmetGeo = track(new THREE.SphereGeometry(0.115, 12, 10));
  const helmetMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.22,
      metalness: 0.35,
    })
  );
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0.24, 1.07, -0.05);
  bodyGroup.add(helmet);

  // Roll-cage diagonal steel bars
  const cageBarGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.95, 8));
  const cageL = new THREE.Mesh(cageBarGeo, cageMat);
  cageL.position.set(-0.46, 1.02, -0.52);
  cageL.rotation.x = 0.65;
  const cageR = new THREE.Mesh(cageBarGeo, cageMat);
  cageR.position.set(0.46, 1.02, -0.52);
  cageR.rotation.x = 0.65;
  bodyGroup.add(cageL, cageR);

  // Painted roof cap + central carbon roof intake scoop
  const roofCapGeo = track(new THREE.BoxGeometry(1.14, 0.055, 0.98));
  const roofCap = new THREE.Mesh(roofCapGeo, secondaryMat);
  roofCap.position.set(0, 1.285, -0.12);
  bodyGroup.add(roofCap);

  const roofScoopGeo = track(new THREE.BoxGeometry(0.26, 0.10, 0.62));
  const roofScoop = new THREE.Mesh(roofScoopGeo, carbonMat);
  roofScoop.position.set(0, 1.335, -0.08);
  bodyGroup.add(roofScoop);

  // Windshield team sun-strip decal
  const stripGeo = track(new THREE.PlaneGeometry(1.12, 0.18));
  stripGeo.rotateX(-0.98);
  const sunStrip = new THREE.Mesh(stripGeo, sunstripMat);
  sunStrip.position.set(0, 1.18, 0.50);
  bodyGroup.add(sunStrip);

  // Rear center engine-bay shark fin spine
  const finGeo = track(new THREE.BoxGeometry(0.04, 0.24, 0.92));
  const sharkFin = new THREE.Mesh(finGeo, accentMat);
  sharkFin.position.set(0, 1.08, -1.24);
  sharkFin.rotation.x = 0.18;
  bodyGroup.add(sharkFin);

  // 6. Aggressive GT3 front aero package (carbon splitter, radiator grille, dive-plane canards, LED DRL pods)
  const splitterGeo = track(new THREE.BoxGeometry(2.04, 0.05, 0.62));
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.145, 2.09);
  bodyGroup.add(splitter);

  const splitterLipGeo = track(new THREE.BoxGeometry(0.04, 0.13, 0.42));
  const spLipL = new THREE.Mesh(splitterLipGeo, carbonMat);
  spLipL.position.set(-1.01, 0.19, 2.16);
  const spLipR = new THREE.Mesh(splitterLipGeo, carbonMat);
  spLipR.position.set(1.01, 0.19, 2.16);
  bodyGroup.add(spLipL, spLipR);

  // Front radiator hex mesh intake
  const frontGrilleGeo = track(new THREE.BoxGeometry(1.42, 0.22, 0.10));
  const frontGrille = new THREE.Mesh(frontGrilleGeo, grilleMat);
  frontGrille.position.set(0, 0.29, 2.27);
  bodyGroup.add(frontGrille);

  // Twin front corner carbon canards (dive planes)
  const canardGeo = track(new THREE.BoxGeometry(0.24, 0.025, 0.34));
  const canardL = new THREE.Mesh(canardGeo, carbonMat);
  canardL.position.set(-0.96, 0.36, 2.04);
  canardL.rotation.set(0.18, 0.22, 0.22);
  const canardR = new THREE.Mesh(canardGeo, carbonMat);
  canardR.position.set(0.96, 0.36, 2.04);
  canardR.rotation.set(0.18, -0.22, -0.22);
  bodyGroup.add(canardL, canardR);

  // Sculpted projector headlight housings + sharp DRL eyebrow blades
  const hlPodGeo = track(new THREE.BoxGeometry(0.42, 0.12, 0.24));
  const hlPodL = new THREE.Mesh(hlPodGeo, wellMat);
  hlPodL.position.set(-0.66, 0.56, 2.13);
  hlPodL.rotation.y = 0.24;
  const hlPodR = new THREE.Mesh(hlPodGeo, wellMat);
  hlPodR.position.set(0.66, 0.56, 2.13);
  hlPodR.rotation.y = -0.24;
  bodyGroup.add(hlPodL, hlPodR);

  const drlGeo = track(new THREE.BoxGeometry(0.38, 0.036, 0.08));
  const drlL = new THREE.Mesh(drlGeo, headlightMat);
  drlL.position.set(-0.66, 0.57, 2.24);
  drlL.rotation.y = 0.24;
  const drlR = new THREE.Mesh(drlGeo, headlightMat);
  drlR.position.set(0.66, 0.57, 2.24);
  drlR.rotation.y = -0.24;
  bodyGroup.add(drlL, drlR);

  // 7. Ultra-detailed GT3 Rear End (hex mesh engine grille, LED halo rings + bar, FIA rain light, 6-strake carbon diffuser, titanium quad exhaust)
  const rearFasciaGeo = track(new THREE.BoxGeometry(1.78, 0.38, 0.10));
  const rearFascia = new THREE.Mesh(rearFasciaGeo, grilleMat);
  rearFascia.position.set(0, 0.56, -2.26);
  bodyGroup.add(rearFascia);

  // Full-width sculpted crimson LED brake light bar (set proud of fascia so always razor-sharp!)
  const tlBarGeo = track(new THREE.BoxGeometry(1.66, 0.055, 0.08));
  const tlBar = new THREE.Mesh(tlBarGeo, brakeLights);
  tlBar.position.set(0, 0.75, -2.32);
  bodyGroup.add(tlBar);

  // Twin signature outer LED tail blades/pods
  const tlPodGeo = track(new THREE.TorusGeometry(0.085, 0.022, 8, 18));
  const tlPodL1 = new THREE.Mesh(tlPodGeo, brakeLights);
  tlPodL1.position.set(-0.68, 0.66, -2.33);
  const tlPodL2 = new THREE.Mesh(tlPodGeo, brakeLights);
  tlPodL2.position.set(-0.46, 0.66, -2.33);
  const tlPodR1 = new THREE.Mesh(tlPodGeo, brakeLights);
  tlPodR1.position.set(0.68, 0.66, -2.33);
  const tlPodR2 = new THREE.Mesh(tlPodGeo, brakeLights);
  tlPodR2.position.set(0.46, 0.66, -2.33);
  bodyGroup.add(tlPodL1, tlPodL2, tlPodR1, tlPodR2);

  // Deep rear carbon diffuser tunnel + 6 aggressive vertical strakes
  const diffGeo = track(new THREE.BoxGeometry(1.90, 0.24, 0.42));
  const diff = new THREE.Mesh(diffGeo, carbonMat);
  diff.position.set(0, 0.24, -2.18);
  bodyGroup.add(diff);

  const strakeGeo = track(new THREE.BoxGeometry(0.032, 0.22, 0.44));
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue; // center reserved for FIA rain light
    const s = new THREE.Mesh(strakeGeo, carbonMat);
    s.position.set(i * 0.24, 0.22, -2.23);
    bodyGroup.add(s);
  }

  // Central FIA vertical LED rain light
  const rainGeo = track(new THREE.BoxGeometry(0.075, 0.14, 0.06));
  const rainMesh = new THREE.Mesh(rainGeo, rainLight);
  rainMesh.position.set(0, 0.27, -2.39);
  bodyGroup.add(rainMesh);

  // Titanium quad exhaust tips + upshift/drift-exit flame cones
  const exhGeo = track(new THREE.CylinderGeometry(0.048, 0.055, 0.20, 14));
  exhGeo.rotateX(Math.PI / 2);
  const exhPositions = [-0.39, -0.26, 0.26, 0.39];
  for (const ex of exhPositions) {
    const tip = new THREE.Mesh(exhGeo, titaniumMat);
    tip.position.set(ex, 0.32, -2.32);
    bodyGroup.add(tip);
  }

  const flameMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff8a1e,
      transparent: true,
      opacity: 0.9,
    })
  );
  const flameGeo = track(new THREE.ConeGeometry(0.052, 0.36, 10));
  flameGeo.rotateX(-Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.32, 0.32, -2.54);
  flameL.visible = false;
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.32, 0.32, -2.54);
  flameR.visible = false;
  bodyGroup.add(flameL, flameR);

  // 8. Contoured Swan-Neck Airfoil GT3 Rear Wing
  const wingGeo = track(
    new THREE.ExtrudeGeometry(createWingAirfoilShape(), {
      depth: 2.02,
      curveSegments: 8,
      bevelEnabled: false,
    })
  );
  wingGeo.translate(0, 0, -1.01);
  wingGeo.rotateY(-Math.PI / 2);
  const wingBlade = new THREE.Mesh(wingGeo, carbonMat);
  wingBlade.position.set(0, 1.24, -2.02);
  wingBlade.castShadow = !isSoftwareGl;
  bodyGroup.add(wingBlade);

  // Swan-neck top-mounted forged carbon pylons
  const pylonGeo = track(new THREE.BoxGeometry(0.048, 0.46, 0.22));
  const pylonL = new THREE.Mesh(pylonGeo, carbonMat);
  pylonL.position.set(-0.44, 1.07, -1.96);
  pylonL.rotation.x = 0.22;
  const pylonR = new THREE.Mesh(pylonGeo, carbonMat);
  pylonR.position.set(0.44, 1.07, -1.96);
  pylonR.rotation.x = 0.22;
  bodyGroup.add(pylonL, pylonR);

  // Sculpted wing endplates with accent trim
  const epGeo = track(new THREE.BoxGeometry(0.036, 0.36, 0.54));
  const epL = new THREE.Mesh(epGeo, secondaryMat);
  epL.position.set(-1.01, 1.22, -2.04);
  const epR = new THREE.Mesh(epGeo, secondaryMat);
  epR.position.set(1.01, 1.22, -2.04);
  bodyGroup.add(epL, epR);

  const epStripGeo = track(new THREE.BoxGeometry(0.042, 0.055, 0.54));
  const epSL = new THREE.Mesh(epStripGeo, accentMat);
  epSL.position.set(-1.01, 1.35, -2.04);
  const epSR = new THREE.Mesh(epStripGeo, accentMat);
  epSR.position.set(1.01, 1.35, -2.04);
  bodyGroup.add(epSL, epSR);

  // 9. Aerodynamic wing mirrors on slim angled stalks
  const stalkGeo = track(new THREE.BoxGeometry(0.18, 0.032, 0.06));
  const stalkL = new THREE.Mesh(stalkGeo, carbonMat);
  stalkL.position.set(-0.84, 0.91, 0.52);
  stalkL.rotation.z = 0.28;
  const stalkR = new THREE.Mesh(stalkGeo, carbonMat);
  stalkR.position.set(0.84, 0.91, 0.52);
  stalkR.rotation.z = -0.28;
  const mirrorCapGeo = track(new THREE.SphereGeometry(0.085, 10, 8));
  mirrorCapGeo.scale(1.15, 0.65, 1.45);
  const mirrorL = new THREE.Mesh(mirrorCapGeo, paintMat);
  mirrorL.position.set(-0.95, 0.95, 0.52);
  const mirrorR = new THREE.Mesh(mirrorCapGeo, paintMat);
  mirrorR.position.set(0.95, 0.95, 0.52);
  bodyGroup.add(stalkL, stalkR, mirrorL, mirrorR);

  // 10. Showroom Center-Lock Staggered GT3 Wheels (rounded slicks + 10-spoke Y-split forged rims + drilled rotors + Brembo calipers)
  const wheelCoords: [number, number, number, boolean, number][] = [
    [-0.92, 0.34, 1.34, true, 0.30], // FL
    [0.92, 0.34, 1.34, true, 0.30],  // FR
    [-0.96, 0.34, -1.34, false, 0.36], // RL (staggered wider rear!)
    [0.96, 0.34, -1.34, false, 0.36],  // RR
  ];

  const frontTireGeo = track(createSlickTireGeometry(0.34, 0.30));
  const rearTireGeo = track(createSlickTireGeometry(0.34, 0.36));
  // Hollow sidewall ring so the 10-spoke forged alloy rims, lug nuts, rotors & calipers are fully visible!
  const sidewallGeo = track(new THREE.RingGeometry(0.228, 0.325, 28));
  const barrelFGeo = track(new THREE.CylinderGeometry(0.228, 0.228, 0.29, 20, 1, true));
  barrelFGeo.rotateZ(Math.PI / 2);
  const barrelRGeo = track(new THREE.CylinderGeometry(0.228, 0.228, 0.35, 20, 1, true));
  barrelRGeo.rotateZ(Math.PI / 2);
  const lipGeo = track(new THREE.TorusGeometry(0.226, 0.014, 8, 24));
  lipGeo.rotateY(Math.PI / 2);
  const spokeGeo = track(new THREE.BoxGeometry(0.022, 0.20, 0.024));
  const nutGeo = track(new THREE.CylinderGeometry(0.048, 0.056, 0.05, 8));
  nutGeo.rotateZ(Math.PI / 2);
  const discGeo = track(new THREE.CylinderGeometry(0.185, 0.185, 0.045, 20));
  discGeo.rotateZ(Math.PI / 2);
  const calGeo = track(new THREE.BoxGeometry(0.095, 0.18, 0.11));

  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Group[] = [];
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [];

  for (let i = 0; i < wheelCoords.length; i++) {
    const [wx, wy, wz, isFront, width] = wheelCoords[i];
    const isRight = wx > 0;
    const outerSign = isRight ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);
    root.add(pivot);
    if (isFront) frontPivots.push(pivot);

    // Cross-drilled brake rotor & 6-piston caliper (stay non-rotating inside steer pivot!)
    const discMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.brakeRotorMap,
        color: 0xffffff,
        emissive: 0xff5a00,
        emissiveIntensity: 0,
        metalness: 0.9,
        roughness: 0.28,
      })
    );
    brakeDiscMats.push(discMat);
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = outerSign * (width * 0.14);
    pivot.add(disc);

    const cal = new THREE.Mesh(calGeo, caliperMat);
    cal.position.set(outerSign * (width * 0.2), 0.07, -0.14);
    pivot.add(cal);

    // Rotating wheel assembly
    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(isFront ? frontTireGeo : rearTireGeo, tireMat);
    tire.castShadow = !isSoftwareGl;
    spinGroup.add(tire);

    // Sidewall graphic disc on outer face
    const sw = new THREE.Mesh(sidewallGeo, tireSidewallMat);
    sw.position.x = outerSign * (width * 0.5 - 0.008);
    sw.rotation.y = isRight ? Math.PI / 2 : -Math.PI / 2;
    spinGroup.add(sw);

    // Deep-dish inner rim barrel + polished lip ring
    const barrel = new THREE.Mesh(isFront ? barrelFGeo : barrelRGeo, rimDarkMat);
    spinGroup.add(barrel);

    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = outerSign * (width * 0.5 - 0.025);
    spinGroup.add(lip);

    // 10 forged Y-split racing spokes
    const spokeX = outerSign * (width * 0.5 - 0.055);
    for (let p = 0; p < 5; p++) {
      const baseAngle = (p / 5) * Math.PI * 2;
      for (const delta of [-0.19, 0.19]) {
        const sp = new THREE.Mesh(spokeGeo, rimMat);
        const a = baseAngle + delta;
        sp.position.set(spokeX, Math.cos(a) * 0.11, Math.sin(a) * 0.11);
        sp.rotation.x = -a;
        spinGroup.add(sp);
      }
    }

    // Anodized center-lock lug nut
    const nut = new THREE.Mesh(nutGeo, caliperMat);
    nut.position.x = outerSign * (width * 0.5 - 0.042);
    spinGroup.add(nut);

    pivot.add(spinGroup);
    wheels.push(spinGroup);
  }

  // 11. Soft radial contact shadow plane directly beneath car
  const shadowGeo = track(new THREE.PlaneGeometry(2.85, 5.5));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.76,
    })
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.024;
  root.add(shadowMesh);

  // Optional overhead nameplate for remote multiplayer drivers
  if (driverLabel) {
    const sprite = makeLabelSprite(driverLabel, livery.primary);
    disposables.push(sprite.material.map!, sprite.material);
    root.add(sprite);
  }

  return {
    root,
    bodyGroup,
    wheels,
    frontPivots,
    brakeLights,
    rainLight,
    brakeDiscMats,
    flameL,
    flameR,
    liveryId: livery.id,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
