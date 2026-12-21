import * as THREE from 'three';
import { sampleTrackAtS, wrapS, type TrackData } from '../track';
import type { ProceduralTextures } from './textures';

export interface BuiltTrackScene {
  group: THREE.Group;
  startLights: THREE.MeshStandardMaterial[]; // 5 red F1-style start gantry lights
  dispose: () => void;
}

function buildRibbonGeometry(
  track: TrackData,
  offsetLeft: number,
  offsetRight: number,
  yOffset: number,
  uvRepeatLen: number,
  segments = 320,
  filterFn?: (i: number) => boolean
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    const sample = sampleTrackAtS(track, s);
    const vCoord = (s * track.totalLength) / uvRepeatLen;

    const lx = sample.pos.x + sample.right.x * offsetLeft;
    const ly = sample.pos.y + Math.sin(sample.bank) * offsetLeft + yOffset;
    const lz = sample.pos.z + sample.right.z * offsetLeft;

    const rx = sample.pos.x + sample.right.x * offsetRight;
    const ry = sample.pos.y + Math.sin(sample.bank) * offsetRight + yOffset;
    const rz = sample.pos.z + sample.right.z * offsetRight;

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < segments; i++) {
    if (filterFn && !filterFn(i)) continue;
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // Right-handed upward (+Y) normal: (b - a) = right, (c - a) = forward => right x forward = +Y
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallGeometry(
  track: TrackData,
  lateralOffset: number,
  height: number,
  baseYOffset = -0.35,
  segments = 300
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    const sample = sampleTrackAtS(track, s);
    const uCoord = (s * track.totalLength) / 10;
    const bx = sample.pos.x + sample.right.x * lateralOffset;
    const by = sample.pos.y + Math.sin(sample.bank) * Math.sign(lateralOffset) * sample.halfWidth + baseYOffset;
    const bz = sample.pos.z + sample.right.z * lateralOffset;

    positions.push(bx, by, bz, bx, by + height, bz);
    uvs.push(uCoord, 0, uCoord, 1);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSkyDome(isRiviera: boolean): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (isRiviera) {
    grad.addColorStop(0.0, '#1e5b9c');
    grad.addColorStop(0.32, '#4f92d4');
    grad.addColorStop(0.52, '#b6d8f2');
    grad.addColorStop(0.58, '#f4e3c9');
    grad.addColorStop(1.0, '#8fb8d6');
  } else {
    grad.addColorStop(0.0, '#204a7d');
    grad.addColorStop(0.35, '#598ec2');
    grad.addColorStop(0.54, '#c7dced');
    grad.addColorStop(0.6, '#ece5d8');
    grad.addColorStop(1.0, '#9fb6c9');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.SphereGeometry(1150, 24, 16);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false });
  return new THREE.Mesh(geo, mat);
}

export function buildTrackScene(
  track: TrackData,
  textures: ProceduralTextures,
  isSoftwareGl: boolean
): BuiltTrackScene {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const reg = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // 0. Gradient sky dome for warm Mediterranean / Alpine atmosphere
  const skyDome = createSkyDome(track.id === 'riviera');
  reg(skyDome.geometry);
  reg((skyDome.material as THREE.MeshBasicMaterial).map!);
  reg(skyDome.material as THREE.Material);
  group.add(skyDome);

  // 1. Main asphalt track surface (sits cleanly at y + 0.04)
  const roadGeo = reg(
    buildRibbonGeometry(track, -track.halfWidth, track.halfWidth, 0.04, 14, 360)
  );
  const roadMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.045,
      roughness: 0.78,
      metalness: 0.06,
      side: THREE.DoubleSide,
    })
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 2. Gravel runoff aprons on both sides
  const runoffMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.gravelMap,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  const outerOffset = track.halfWidth + track.runoffWidth;
  const runoffLGeo = reg(
    buildRibbonGeometry(track, -outerOffset, -track.halfWidth + 0.1, 0.0, 12, 300)
  );
  const runoffRGeo = reg(
    buildRibbonGeometry(track, track.halfWidth - 0.1, outerOffset, 0.0, 12, 300)
  );
  const runoffL = new THREE.Mesh(runoffLGeo, runoffMat);
  const runoffR = new THREE.Mesh(runoffRGeo, runoffMat);
  runoffL.receiveShadow = true;
  runoffR.receiveShadow = true;
  group.add(runoffL, runoffR);

  // 3. Red/white painted apex rumble curbs
  const curbMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      roughness: 0.62,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
  );
  const curbSegs = 320;
  const curbLGeo = reg(
    buildRibbonGeometry(
      track,
      -track.halfWidth - 1.3,
      -track.halfWidth + 0.35,
      0.085,
      6.0,
      curbSegs,
      (i) => sampleTrackAtS(track, i / curbSegs).curbLeft
    )
  );
  const curbRGeo = reg(
    buildRibbonGeometry(
      track,
      track.halfWidth - 0.35,
      track.halfWidth + 1.3,
      0.085,
      6.0,
      curbSegs,
      (i) => sampleTrackAtS(track, i / curbSegs).curbRight
    )
  );
  group.add(new THREE.Mesh(curbLGeo, curbMat), new THREE.Mesh(curbRGeo, curbMat));

  // 4. Elevated roadbed embankment skirts so track looks solid over hills
  const bankMat = reg(
    new THREE.MeshStandardMaterial({
      color: track.id === 'riviera' ? 0x8d826e : 0x5c646b,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );
  const skirtLGeo = reg(buildWallGeometry(track, -outerOffset - 0.15, 3.8, -3.8, 220));
  const skirtRGeo = reg(buildWallGeometry(track, outerOffset + 0.15, 3.8, -3.8, 220));
  group.add(new THREE.Mesh(skirtLGeo, bankMat), new THREE.Mesh(skirtRGeo, bankMat));

  // 5. Continuous Armco steel guardrails with corrugated ribbing texture
  const railMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.railMap,
      metalness: 0.62,
      roughness: 0.38,
      side: THREE.DoubleSide,
    })
  );
  const railLGeo = reg(buildWallGeometry(track, -outerOffset, 1.08, 0.02, 280));
  const railRGeo = reg(buildWallGeometry(track, outerOffset, 1.08, 0.02, 280));
  const railL = new THREE.Mesh(railLGeo, railMat);
  const railR = new THREE.Mesh(railRGeo, railMat);
  railL.castShadow = !isSoftwareGl;
  railR.castShadow = !isSoftwareGl;
  group.add(railL, railR);

  // Guardrail support posts
  const postGeo = reg(new THREE.BoxGeometry(0.18, 1.32, 0.18));
  const postMat = reg(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.45 }));
  const postCount = 240;
  const postsMesh = new THREE.InstancedMesh(postGeo, postMat, postCount * 2);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < postCount; i++) {
    const sample = sampleTrackAtS(track, i / postCount);
    const by = sample.pos.y + Math.sin(sample.bank) * sample.halfWidth;
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const side = sideIdx === 0 ? -1 : 1;
      dummy.position.set(
        sample.pos.x + sample.right.x * side * (outerOffset + 0.18),
        by + 0.62,
        sample.pos.z + sample.right.z * side * (outerOffset + 0.18)
      );
      dummy.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postsMesh.setMatrixAt(i * 2 + sideIdx, dummy.matrix);
    }
  }
  postsMesh.instanceMatrix.needsUpdate = true;
  postsMesh.computeBoundingSphere();
  group.add(postsMesh);

  // 6. Checkered start/finish line + starting grid boxes + steel gantry arch + 5 live F1 starting lights
  const s0 = sampleTrackAtS(track, 0);
  const yaw0 = Math.atan2(s0.tangent.x, s0.tangent.z);

  const checkerGeo = reg(new THREE.PlaneGeometry(track.halfWidth * 1.92, 3.0));
  checkerGeo.rotateX(-Math.PI / 2);
  const checkerMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.checkeredMap,
      roughness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const checkerMesh = new THREE.Mesh(checkerGeo, checkerMat);
  checkerMesh.position.set(s0.pos.x, s0.pos.y + 0.08, s0.pos.z);
  checkerMesh.rotation.y = yaw0;
  group.add(checkerMesh);

  // Painted white starting grid boxes behind start line
  const gridLineMat = reg(new THREE.MeshBasicMaterial({ color: 0xe2e8f0, polygonOffset: true, polygonOffsetFactor: -2 }));
  const barFrontGeo = reg(new THREE.PlaneGeometry(2.6, 0.24));
  barFrontGeo.rotateX(-Math.PI / 2);
  const barSideGeo = reg(new THREE.PlaneGeometry(0.22, 1.4));
  barSideGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const row = Math.floor(i / 2);
    const col = i % 2;
    const distBehind = 6.2 + row * 9.5;
    const gs = wrapS(1 - distBehind / track.totalLength);
    const gSample = sampleTrackAtS(track, gs);
    const lat = (col === 0 ? -1 : 1) * 3.1;
    const gx = gSample.pos.x + gSample.right.x * lat;
    const gz = gSample.pos.z + gSample.right.z * lat;
    const gy = gSample.pos.y + Math.sin(gSample.bank) * lat + 0.075;
    const box = new THREE.Group();
    box.position.set(gx, gy, gz);
    box.rotation.y = Math.atan2(gSample.tangent.x, gSample.tangent.z);
    const bf = new THREE.Mesh(barFrontGeo, gridLineMat);
    const bsl = new THREE.Mesh(barSideGeo, gridLineMat);
    bsl.position.set(-1.19, 0, -0.7);
    const bsr = new THREE.Mesh(barSideGeo, gridLineMat);
    bsr.position.set(1.19, 0, -0.7);
    box.add(bf, bsl, bsr);
    group.add(box);
  }

  // Start gantry steel structure
  const gantry = new THREE.Group();
  gantry.position.set(s0.pos.x, s0.pos.y, s0.pos.z);
  gantry.rotation.y = yaw0;

  const steelMat = reg(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.68, roughness: 0.34 }));
  const bannerMat = reg(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.14 }));
  const pillarGeo = reg(new THREE.BoxGeometry(0.95, 8.6, 0.95));
  const span = track.halfWidth + 2.4;
  const pL = new THREE.Mesh(pillarGeo, steelMat);
  pL.position.set(-span, 4.3, 0);
  const pR = new THREE.Mesh(pillarGeo, steelMat);
  pR.position.set(span, 4.3, 0);
  const beam = new THREE.Mesh(reg(new THREE.BoxGeometry(span * 2 + 1.4, 1.35, 1.15)), steelMat);
  beam.position.set(0, 8.2, 0);
  const trim = new THREE.Mesh(reg(new THREE.BoxGeometry(span * 2 + 1.5, 0.36, 1.25)), bannerMat);
  trim.position.set(0, 8.95, 0);
  pL.castShadow = !isSoftwareGl;
  pR.castShadow = !isSoftwareGl;
  beam.castShadow = !isSoftwareGl;
  gantry.add(pL, pR, beam, trim);

  // 5 live starting lights facing approaching cars (-Z side of gantry)
  const startLights: THREE.MeshStandardMaterial[] = [];
  const housingGeo = reg(new THREE.BoxGeometry(0.78, 1.55, 0.42));
  const bulbGeo = reg(new THREE.SphereGeometry(0.24, 12, 10));
  for (let i = 0; i < 5; i++) {
    const xPos = (i - 2) * 1.45;
    const h = new THREE.Mesh(housingGeo, steelMat);
    h.position.set(xPos, 7.1, -0.52);
    gantry.add(h);

    const lightMat = reg(
      new THREE.MeshStandardMaterial({
        color: 0x3b0d0d,
        emissive: 0xef4444,
        emissiveIntensity: 0.08,
        roughness: 0.15,
      })
    );
    startLights.push(lightMat);
    const bulb = new THREE.Mesh(bulbGeo, lightMat);
    bulb.position.set(xPos, 6.85, -0.72);
    gantry.add(bulb);
  }
  group.add(gantry);

  // 7. Grandstand & pit lane buildings framing start/finish straight
  const standMat = reg(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72, metalness: 0.05 }));
  const roofMat = reg(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.38, metalness: 0.48 }));
  const seatMat = reg(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.85 }));

  const stand = new THREE.Group();
  stand.position.set(s0.pos.x + s0.right.x * (outerOffset + 10.5), s0.pos.y, s0.pos.z + s0.right.z * (outerOffset + 10.5));
  stand.rotation.y = yaw0;
  for (let row = 0; row < 5; row++) {
    const step = new THREE.Mesh(reg(new THREE.BoxGeometry(8, 1.05, 64)), row % 2 === 0 ? seatMat : standMat);
    step.position.set(row * 1.8 - 1.5, row * 1.05 + 0.52, 16);
    step.receiveShadow = true;
    stand.add(step);
  }
  // Roof canopy + support columns
  const standRoof = new THREE.Mesh(reg(new THREE.BoxGeometry(11.5, 0.42, 68)), roofMat);
  standRoof.position.set(2.5, 9.2, 16);
  standRoof.castShadow = !isSoftwareGl;
  stand.add(standRoof);
  const standColGeo = reg(new THREE.BoxGeometry(0.45, 9.0, 0.45));
  for (let z = -12; z <= 44; z += 14) {
    const col = new THREE.Mesh(standColGeo, steelMat);
    col.position.set(6.5, 4.5, z);
    stand.add(col);
  }
  group.add(stand);

  // Pit garage opposite side with bay door facade texture
  const garage = new THREE.Group();
  garage.position.set(s0.pos.x - s0.right.x * (outerOffset + 9.5), s0.pos.y, s0.pos.z - s0.right.z * (outerOffset + 9.5));
  garage.rotation.y = yaw0;
  const garageFacadeMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.garageMap,
      roughness: 0.65,
      metalness: 0.12,
    })
  );
  const gBase = new THREE.Mesh(reg(new THREE.BoxGeometry(9.5, 5.4, 58)), garageFacadeMat);
  gBase.position.set(0, 2.7, 12);
  gBase.receiveShadow = true;
  const gAwning = new THREE.Mesh(reg(new THREE.BoxGeometry(11.6, 0.52, 60)), bannerMat);
  gAwning.position.set(-0.6, 5.5, 12);
  const gUpper = new THREE.Mesh(reg(new THREE.BoxGeometry(8.2, 2.8, 56)), standMat);
  gUpper.position.set(0.5, 7.1, 12);
  const gRoof = new THREE.Mesh(reg(new THREE.BoxGeometry(9.4, 0.38, 58)), roofMat);
  gRoof.position.set(0.4, 8.65, 12);
  garage.add(gBase, gAwning, gUpper, gRoof);
  group.add(garage);

  // 8. Corner distance marker boards (100m cues) before sharp corners
  const boardMat = reg(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 }));
  const boardAccent = reg(new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.5 }));
  const boardGeo = reg(new THREE.BoxGeometry(1.4, 0.85, 0.14));
  for (let i = 0; i < track.sampleCount; i += 24) {
    const smp = track.samples[i];
    if (Math.abs(smp.curvature) > 0.013) {
      const side = smp.curvature > 0 ? -1 : 1; // outer barrier
      const bGroup = new THREE.Group();
      bGroup.position.set(
        smp.pos.x + smp.right.x * side * (outerOffset + 0.9),
        smp.pos.y + 1.9,
        smp.pos.z + smp.right.z * side * (outerOffset + 0.9)
      );
      bGroup.rotation.y = Math.atan2(smp.tangent.x, smp.tangent.z);
      bGroup.add(new THREE.Mesh(boardGeo, i % 48 === 0 ? boardMat : boardAccent));
      group.add(bGroup);
    }
  }

  // 9. Broad surrounding terrain + coastal sea or alpine valley floor
  const cx = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const cz = (track.bounds.minZ + track.bounds.maxZ) * 0.5;
  const terrainGeo = reg(new THREE.PlaneGeometry(1800, 1800, 1, 1));
  terrainGeo.rotateX(-Math.PI / 2);
  const terrainMat = reg(
    new THREE.MeshStandardMaterial({
      color: track.id === 'riviera' ? 0xd9e0c6 : 0xcbd5c0,
      map: textures.terrainMap,
      roughness: 0.95,
      metalness: 0.0,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.position.set(cx, track.id === 'riviera' ? -1.8 : 6.2, cz);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  if (track.waterLevel !== null) {
    const waterGeo = reg(new THREE.PlaneGeometry(2400, 2400));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = reg(
      new THREE.MeshStandardMaterial({
        color: 0x0b6fa4,
        metalness: 0.35,
        roughness: 0.16,
      })
    );
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(cx + 260, track.waterLevel, cz + 260);
    group.add(water);
  }

  // 10. Instanced trees (Mediterranean cypress or alpine pine) around circuit perimeter
  const treeCount = 190;
  const trunkGeo = reg(new THREE.CylinderGeometry(0.28, 0.42, 2.2, 6));
  const trunkMat = reg(new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.92 }));
  const foliageGeo = reg(
    track.id === 'riviera'
      ? new THREE.ConeGeometry(1.75, 8.2, 7)
      : new THREE.ConeGeometry(2.8, 9.5, 7)
  );
  const foliageMat = reg(
    new THREE.MeshStandardMaterial({
      color: track.id === 'riviera' ? 0x3b6036 : 0x2a4b3d,
      roughness: 0.88,
      metalness: 0.0,
    })
  );

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
  const colorVar = new THREE.Color();

  // Deterministic pseudo-random helper so track always looks composed
  let seed = track.id === 'riviera' ? 42 : 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  let placed = 0;
  for (let i = 0; i < treeCount * 2 && placed < treeCount; i++) {
    const s = wrapS(rand());
    const smp = sampleTrackAtS(track, s);
    const side = rand() > 0.5 ? 1 : -1;
    const distOut = outerOffset + 8 + rand() * 58;
    const tx = smp.pos.x + smp.right.x * side * distOut;
    const tz = smp.pos.z + smp.right.z * side * distOut;

    // Avoid blocking start/finish grandstand footprint
    if (s < 0.05 || s > 0.95) {
      if (distOut < outerOffset + 26) continue;
    }

    const scale = 0.85 + rand() * 0.45;
    const groundY = track.id === 'riviera' ? Math.max(-1.6, smp.pos.y - 3.2) : Math.max(6.2, smp.pos.y - 2.6);

    dummy.position.set(tx, groundY + 1.1 * scale, tz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(tx, groundY + 5.6 * scale, tz);
    dummy.scale.set(scale * (0.9 + rand() * 0.25), scale, scale * (0.9 + rand() * 0.25));
    dummy.updateMatrix();
    foliage.setMatrixAt(placed, dummy.matrix);

    colorVar.setHSL(0.28 + rand() * 0.05, 0.34 + rand() * 0.14, 0.22 + rand() * 0.1);
    foliage.setColorAt(placed, colorVar);
    placed++;
  }
  trunks.count = placed;
  foliage.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  foliage.instanceMatrix.needsUpdate = true;
  if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  foliage.computeBoundingSphere();
  group.add(trunks, foliage);

  // 11. Distant hills / mountain silhouettes for horizon framing
  const hillCount = 20;
  const hillGeo = reg(new THREE.ConeGeometry(1, 1, 7));
  const hillMat = reg(
    new THREE.MeshStandardMaterial({
      color: track.id === 'riviera' ? 0x6b7c65 : 0x5d6c7a,
      roughness: 0.96,
      flatShading: true,
    })
  );
  const hills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
  for (let i = 0; i < hillCount; i++) {
    const angle = (i / hillCount) * Math.PI * 2;
    const radius = 480 + rand() * 190;
    const hx = cx + Math.cos(angle) * radius;
    const hz = cz + Math.sin(angle) * radius;
    const hw = 95 + rand() * 120;
    const hh = (track.id === 'alpine' ? 115 : 65) + rand() * 85;
    dummy.position.set(hx, hh * 0.42 - 8, hz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(hw, hh, hw * (0.75 + rand() * 0.4));
    dummy.updateMatrix();
    hills.setMatrixAt(i, dummy.matrix);
  }
  hills.instanceMatrix.needsUpdate = true;
  hills.computeBoundingSphere();
  group.add(hills);

  return {
    group,
    startLights,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
