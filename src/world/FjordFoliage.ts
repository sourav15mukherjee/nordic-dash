import * as THREE from 'three';
import { AssetManager, type PBRSet } from '../engine/AssetManager';
import { sampleTrailCrossSection, type TrailSpline } from './TrailSpline';

export interface CollectibleBell {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  collected: boolean;
}

export interface JumpRamp {
  pos: THREE.Vector3;
  right: THREE.Vector3;
  tangent: THREE.Vector3;
  halfWidth: number;
}

export interface TrailObstacle {
  kind: 'log' | 'boulder' | 'crate';
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  halfWidth: number;
  halfLen: number;
  height: number;
  smashed: boolean;
}

export interface TreeCollider {
  x: number;
  z: number;
  radius: number;
}

export interface BoostGate {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  triggered: boolean;
  label: string;
}

export interface WorldProps {
  bells: CollectibleBell[];
  ramps: JumpRamp[];
  obstacles: TrailObstacle[];
  treeColliders: TreeCollider[];
  boostGates: BoostGate[];
  grassUniforms: { uTime: { value: number }; uPlayerPos: { value: THREE.Vector3 } };
}

/**
 * Slope-Filtered Organic Foliage + Intentional Trail Obstacles:
 * - Alpha-cutout Nordic Spruce trees filtered strictly to terrainNormal.y > 0.72 (ZERO cliffside floating trees!)
 * - Soft crossed alpha-cutout tundra sedge & snow-fern tuft cards (replaces cone spikes!)
 * - Fairly spaced trail obstacles: Fallen Frost-Pine Logs (jumpable!), Granite Boulders, Supply Crates
 * - Curved LatheGeometry Golden Yule Bells & Timber Jump Kickers
 */
export function buildFjordFoliageAndProps(
  scene: THREE.Scene,
  spline: TrailSpline,
  getTerrainHeight: (x: number, z: number) => number,
  getTerrainNormal: (x: number, z: number) => THREE.Vector3,
  rock: PBRSet,
  wood: PBRSet
): WorldProps {
  // 1. Feathery snow-dusted pine branch alpha-cutout card
  const branchTex = AssetManager.makeCanvasTex(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#3f2a1a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.96);
    ctx.quadraticCurveTo(w * 0.47, h * 0.5, w * 0.5, h * 0.06);
    ctx.stroke();

    for (let i = 0; i < 210; i++) {
      const t = i / 210;
      const y = h * (0.91 - t * 0.84);
      const spread = (1.0 - t * 0.72) * (w * 0.45);
      const side = i % 2 === 0 ? 1 : -1;
      const len = spread * (0.55 + ((i * 37) % 45) / 100);
      const ang = side * (0.42 + (i % 7) * 0.08);
      const g = 90 + ((i * 23) % 62);
      ctx.strokeStyle = `rgb(${Math.floor(g * 0.58)}, ${g}, ${Math.floor(g * 0.72)})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y);
      ctx.quadraticCurveTo(
        w * 0.5 + Math.sin(ang) * len * 0.55,
        y - Math.cos(ang) * len * 0.35,
        w * 0.5 + Math.sin(ang) * len,
        y + 10 - Math.cos(ang) * len * 0.2
      );
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(240, 248, 255, 0.78)';
    for (let i = 0; i < 40; i++) {
      const rx = w * (0.22 + ((i * 53) % 56) / 100);
      const ry = h * (0.1 + ((i * 31) % 62) / 100);
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5 + (i % 5), 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 2. Soft multi-blade alpha-cutout Tundra Sedge & Fern Tuft card (ZERO grey cone spikes!)
  const tuftTex = AssetManager.makeCanvasTex(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 22; i++) {
      const bx = w * (0.24 + (i / 22) * 0.52);
      const lean = (i / 21 - 0.5) * 68;
      const topY = h * (0.16 + ((i * 19) % 34) / 100);
      const grad = ctx.createLinearGradient(bx, h, bx + lean, topY);
      grad.addColorStop(0, '#3a4228');
      grad.addColorStop(0.55, '#646a42');
      grad.addColorStop(0.88, '#a6a47e');
      grad.addColorStop(1, '#ecf3f5');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 4.2 - (i % 3) * 0.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, h);
      ctx.quadraticCurveTo(bx + lean * 0.35, h * 0.55, bx + lean, topY);
      ctx.stroke();
    }
  });

  const trunkMat = new THREE.MeshStandardMaterial({
    map: wood.map,
    normalMap: wood.normalMap,
    roughnessMap: wood.roughnessMap,
    roughness: 0.92,
    color: 0x7d6553
  });
  const leafMat = new THREE.MeshStandardMaterial({
    map: branchTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.85,
    color: 0xc2d9c9
  });
  const leafDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: branchTex,
    alphaTest: 0.42
  });

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.38, 8.2, 7);
  trunkGeo.translate(0, 4.1, 0);

  const cardGeo = (() => {
    const pos: number[] = [];
    const norm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    let vo = 0;
    const add = (yb: number, r: number, h: number, ry: number) => {
      const c = Math.cos(ry);
      const s = Math.sin(ry);
      const pts: [number, number, number, number, number][] = [
        [-r, yb - 0.3, 0, 0, 1],
        [r, yb - 0.3, 0, 1, 1],
        [r * 0.68, yb + h, 0, 1, 0],
        [-r * 0.68, yb + h, 0, 0, 0]
      ];
      for (const [px, py, pz, u, v] of pts) {
        pos.push(px * c - pz * s, py, px * s + pz * c);
        norm.push(0, 0.72, 0.68);
        uvs.push(u, v);
      }
      idx.push(vo, vo + 1, vo + 2, vo, vo + 2, vo + 3);
      vo += 4;
    };
    [
      { y: 1.9, r: 2.6, h: 2.2 },
      { y: 3.3, r: 2.2, h: 2.1 },
      { y: 4.6, r: 1.8, h: 1.9 },
      { y: 5.8, r: 1.35, h: 1.7 },
      { y: 6.9, r: 0.92, h: 1.55 }
    ].forEach((t, ti) => {
      for (let k = 0; k < 3; k++) add(t.y, t.r, t.h, (k * Math.PI) / 3 + ti * 0.42);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  })();

  // Crossed quad tundra tuft geometry
  const tuftGeo = (() => {
    const pos: number[] = [];
    const norm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    let vo = 0;
    for (let k = 0; k < 2; k++) {
      const a = (k * Math.PI) / 2;
      const c = Math.cos(a) * 0.65;
      const s = Math.sin(a) * 0.65;
      pos.push(-c, 0, -s, c, 0, s, c, 0.92, s, -c, 0.92, -s);
      for (let n = 0; n < 4; n++) norm.push(0, 1, 0);
      uvs.push(0, 1, 1, 1, 1, 0, 0, 0);
      idx.push(vo, vo + 1, vo + 2, vo, vo + 2, vo + 3);
      vo += 4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    return g;
  })();

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Slope-Filtered Nordic Spruce Trees (NEVER sprouting sideways out of cliff faces!)
  const treeMatrices: THREE.Matrix4[] = [];
  const treeColliders: TreeCollider[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < spline.frames.length; i++) {
    const f = spline.frames[i];
    if (f.isViaduct) continue;

    // Uphill forest (left side, -right)
    const count = i % 2 === 0 ? 4 : 3;
    for (let k = 0; k < count; k++) {
      const dist = f.halfWidth + 2.8 + rand() * 34;
      const zJit = (rand() - 0.5) * 6;
      const x = f.pos.x - f.right.x * dist + f.tangent.x * zJit;
      const z = f.pos.z - f.right.z * dist + f.tangent.z * zJit;
      const y = getTerrainHeight(x, z);
      const norm = getTerrainNormal(x, z);
      if (y < 14 || y > 325 || norm.y < 0.72) continue;

      const sc = 1.0 + rand() * 1.1;
      dummy.position.set(x, y - 0.45, z);
      dummy.rotation.set((rand() - 0.5) * 0.04, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      treeMatrices.push(dummy.matrix.clone());
      if (dist < f.halfWidth + 6.0) treeColliders.push({ x, z, radius: 0.55 * sc });
    }

    // Sparse sentinel trees on right shoulder (keep fjord water vista open!)
    if (i % 5 === 0 && rand() < 0.6) {
      const dist = f.halfWidth + 2.6 + rand() * 6;
      const x = f.pos.x + f.right.x * dist;
      const z = f.pos.z + f.right.z * dist;
      const y = getTerrainHeight(x, z);
      const norm = getTerrainNormal(x, z);
      if (y > 18 && norm.y >= 0.76 && y >= f.pos.y - 6) {
        const sc = 0.9 + rand() * 0.75;
        dummy.position.set(x, y - 0.45, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        treeMatrices.push(dummy.matrix.clone());
        treeColliders.push({ x, z, radius: 0.55 * sc });
      }
    }
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeMatrices.length);
  const leaves = new THREE.InstancedMesh(cardGeo, leafMat, treeMatrices.length);
  trunks.castShadow = true; trunks.receiveShadow = true;
  leaves.castShadow = true; leaves.receiveShadow = true;
  leaves.customDepthMaterial = leafDepthMat;
  for (let i = 0; i < treeMatrices.length; i++) {
    trunks.setMatrixAt(i, treeMatrices[i]);
    leaves.setMatrixAt(i, treeMatrices[i]);
  }
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  scene.add(trunks, leaves);

  // Soft Alpha-Cutout Tundra Tuft Cards (placed strictly outside roadbed on gentle slopes!)
  const grassUniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3() }
  };
  const tuftMat = new THREE.MeshStandardMaterial({
    map: tuftTex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.9
  });
  tuftMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = grassUniforms.uTime;
    shader.uniforms.uPlayerPos = grassUniforms.uPlayerPos;
    shader.vertexShader = `uniform float uTime;\nuniform vec3 uPlayerPos;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float hTip = clamp(position.y / 0.92, 0.0, 1.0);
      vec4 instW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      transformed.x += sin(uTime * 2.2 + instW.x * 0.32 + instW.z * 0.28) * 0.16 * hTip * hTip;
      vec2 away = instW.xz - uPlayerPos.xz;
      float d = length(away);
      if (d < 2.4 && d > 0.01) {
        vec2 push = normalize(away) * (1.0 - d / 2.4) * 0.65 * hTip;
        transformed.x += push.x; transformed.z += push.y;
      }
      `
    );
  };

  const maxTufts = 5500;
  const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, maxTufts);
  let placed = 0;
  for (let i = 0; i < spline.frames.length && placed < maxTufts; i++) {
    const f = spline.frames[i];
    if (f.isViaduct) continue;
    for (let g = 0; g < 10 && placed < maxTufts; g++) {
      const side = rand() < 0.65 ? -1 : 1;
      const dist = f.halfWidth + 1.8 + rand() * 14;
      const zJit = (rand() - 0.5) * 4.5;
      const x = f.pos.x + f.right.x * side * dist + f.tangent.x * zJit;
      const z = f.pos.z + f.right.z * side * dist + f.tangent.z * zJit;
      const y = getTerrainHeight(x, z);
      const norm = getTerrainNormal(x, z);
      if (norm.y < 0.74 || Math.abs(y - f.pos.y) > 10) continue;
      dummy.position.set(x, y - 0.06, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const sc = 0.65 + rand() * 0.75;
      dummy.scale.set(sc, sc * (0.75 + rand() * 0.45), sc);
      dummy.updateMatrix();
      tuftMesh.setMatrixAt(placed++, dummy.matrix);
    }
  }
  tuftMesh.count = placed;
  tuftMesh.instanceMatrix.needsUpdate = true;
  tuftMesh.receiveShadow = true;
  scene.add(tuftMesh);

  // Real PBR Boulders lining slopes
  const boulderMat = new THREE.MeshStandardMaterial({
    map: rock.map,
    normalMap: rock.normalMap,
    roughnessMap: rock.roughnessMap,
    roughness: 0.9,
    color: 0x8f99a3
  });
  const boulderGeo = new THREE.DodecahedronGeometry(1.1, 2);
  const boulderMats: THREE.Matrix4[] = [];
  for (let i = 0; i < spline.frames.length; i += 5) {
    const f = spline.frames[i];
    if (f.isViaduct) continue;
    const dist = f.halfWidth + 2.6 + rand() * 12;
    const x = f.pos.x - f.right.x * dist;
    const z = f.pos.z - f.right.z * dist;
    const y = getTerrainHeight(x, z);
    const norm = getTerrainNormal(x, z);
    if (norm.y < 0.68) continue;
    dummy.position.set(x, y + 0.15, z);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.set(0.8 + rand() * 1.7, 0.55 + rand() * 1.0, 0.8 + rand() * 1.6);
    dummy.updateMatrix();
    boulderMats.push(dummy.matrix.clone());
  }
  const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderMats.length);
  boulders.castShadow = true; boulders.receiveShadow = true;
  boulderMats.forEach((m, i) => boulders.setMatrixAt(i, m));
  boulders.instanceMatrix.needsUpdate = true;
  scene.add(boulders);

  // --- Intentional Readable Trail Obstacles (varying difficulty across Acts 1 -> 2 -> 3!) ---
  const obstacles: TrailObstacle[] = [];
  const logMat = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, roughness: 0.9, color: 0x6f4d34 });
  const crateMat = new THREE.MeshStandardMaterial({ map: wood.map, roughness: 0.78, color: 0xa67442 });
  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xf0f6fc, roughness: 0.78 });

  let obsIdx = 0;
  for (let s = 85; s < spline.totalLength - 85; ) {
    const f = spline.sampleAtArcLength(s);
    const step = f.act === 1 ? 66 : f.act === 2 ? 50 : 39;
    s += step;
    if (f.isViaduct) continue;

    const kindCycle: ('log' | 'boulder' | 'crate')[] = ['log', 'boulder', 'crate'];
    const kind = kindCycle[obsIdx++ % kindCycle.length];
    const sideSlot = ((obsIdx % 3) - 1) * (f.halfWidth * 0.44);
    const groundY = f.pos.y + (sideSlot / f.halfWidth) * f.bank * 1.4 + sampleTrailCrossSection(sideSlot, f.halfWidth);
    const pos = new THREE.Vector3(f.pos.x + f.right.x * sideSlot, groundY, f.pos.z + f.right.z * sideSlot);

    const g = new THREE.Group();
    g.position.copy(pos);
    g.lookAt(pos.clone().add(f.tangent));

    let halfWidth = 1.6;
    let halfLen = 0.65;
    let height = 0.85;

    if (kind === 'log') {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 3.8, 12), logMat);
      log.rotation.z = Math.PI / 2; log.position.y = 0.42; log.castShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.14, 0.52), snowCapMat);
      cap.position.y = 0.82;
      g.add(log, cap);
      halfWidth = 1.9; halfLen = 0.55; height = 0.82;
    } else if (kind === 'boulder') {
      const rockM = new THREE.Mesh(boulderGeo, boulderMat);
      rockM.scale.set(1.25, 1.15, 1.15); rockM.position.y = 0.9; rockM.castShadow = true;
      g.add(rockM);
      halfWidth = 1.25; halfLen = 1.15; height = 2.0;
    } else {
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.05, 1.1), crateMat);
      b1.position.set(-0.6, 0.52, 0); b1.castShadow = true;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.95, 1.05), crateMat);
      b2.position.set(0.6, 0.48, 0.05); b2.castShadow = true;
      g.add(b1, b2);
      halfWidth = 1.2; halfLen = 0.65; height = 1.1;
    }

    scene.add(g);
    obstacles.push({
      kind, mesh: g, pos,
      tangent: f.tangent.clone(), right: f.right.clone(),
      halfWidth, halfLen, height, smashed: false
    });
  }

  // Curved LatheGeometry Golden Yule Bells tracing fun carving lines
  const bellGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.42), new THREE.Vector2(0.14, 0.40),
      new THREE.Vector2(0.24, 0.22), new THREE.Vector2(0.30, 0.0),
      new THREE.Vector2(0.45, -0.22), new THREE.Vector2(0.36, -0.26)
    ],
    18
  );
  const bellMat = new THREE.MeshStandardMaterial({
    color: 0xffd24c, metalness: 0.9, roughness: 0.18, emissive: 0x995800, emissiveIntensity: 0.65
  });
  const bells: CollectibleBell[] = [];
  for (let i = 14; i < spline.frames.length - 18; i += 6) {
    const f = spline.frames[i];
    const lat = Math.sin(i * 0.14) * (f.halfWidth - 1.45);
    const localY = f.isViaduct ? 0.12 : sampleTrailCrossSection(lat, f.halfWidth);
    const p = f.pos.clone().addScaledVector(f.right, lat).add(new THREE.Vector3(0, localY + 1.35, 0));
    const m = new THREE.Mesh(bellGeo, bellMat);
    m.position.copy(p); m.castShadow = true;
    scene.add(m);
    bells.push({ mesh: m, pos: p, collected: false });
  }

  // Carved Timber Jump Kickers
  const ramps: JumpRamp[] = [];
  const rampIndices = [130, 260, 345, 500, 635];
  const rampShape = new THREE.Shape();
  rampShape.moveTo(-2.6, 0); rampShape.lineTo(2.6, 0); rampShape.lineTo(2.6, 1.55); rampShape.quadraticCurveTo(0, 0.52, -2.6, 0);
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, { depth: 4.4, bevelEnabled: false });
  rampGeo.translate(0, 0, -2.2); rampGeo.rotateY(Math.PI / 2);
  const rampMat = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, roughness: 0.85, color: 0x9a7554 });
  for (const rIdx of rampIndices) {
    const f = spline.frames[Math.min(spline.frames.length - 10, rIdx)];
    if (f.isViaduct) continue;
    const mesh = new THREE.Mesh(rampGeo, rampMat);
    mesh.position.copy(f.pos).add(new THREE.Vector3(0, 0.12, 0));
    mesh.lookAt(f.pos.clone().add(f.tangent));
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    ramps.push({ pos: mesh.position.clone(), right: f.right.clone(), tangent: f.tangent.clone(), halfWidth: 2.3 });
  }

  // Tiny warm-glowing distant fjord-shore village clusters down by the water
  const cabinWallMat = new THREE.MeshStandardMaterial({ color: 0x5c2626, roughness: 0.88 });
  const cabinWinMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb340, emissiveIntensity: 3.0 });
  for (let c = 0; c < 3; c++) {
    const baseZ = 400 - c * 460;
    const baseX = c === 0 ? 120 : c === 1 ? 60 : 280;
    for (let h = 0; h < 6; h++) {
      const cx = baseX + (rand() - 0.5) * 140;
      const cz = baseZ + (rand() - 0.5) * 140;
      const cy = getTerrainHeight(cx, cz);
      if (cy < 9 || cy > 45) continue;
      const house = new THREE.Mesh(new THREE.BoxGeometry(7.5, 5.5, 8.5), cabinWallMat);
      house.position.set(cx, cy + 2.5, cz);
      const win = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.2, 3.2), cabinWinMat);
      win.position.set(cx, cy + 2.6, cz);
      scene.add(house, win);
    }
  }

  // Risk-Reward Cliff-Edge Boost Gates (high-risk outer fjord line -> huge speed & flame reward!)
  const boostGates: BoostGate[] = [];
  const gateRingMat = new THREE.MeshStandardMaterial({
    color: 0x4ef5b8,
    emissive: 0x1ee6a0,
    emissiveIntensity: 2.2,
    roughness: 0.3,
    metalness: 0.4
  });
  const gatePostMat = new THREE.MeshStandardMaterial({ map: wood.map, roughness: 0.86, color: 0x5d432e });
  const gateSpecs: { s: number; lat: number; label: string }[] = [
    { s: 255, lat: 4.1, label: '⚡ CLIFF-LINE BOOST! +3 BELLS' },
    { s: 690, lat: 4.0, label: '⚡ CREST RUSH! +3 BELLS' },
    { s: 1090, lat: 4.1, label: '⚡ CANYON EDGE BOOST! +3 BELLS' },
    { s: 1490, lat: 3.9, label: '⚡ GLACIER SURGE! +3 BELLS' },
    { s: 1940, lat: 4.0, label: '⚡ BLIZZARD SHORTCUT! +3 BELLS' },
    { s: 2210, lat: 3.7, label: '⚡ FINAL SPRINT BOOST! +3 BELLS' }
  ];
  for (const gs of gateSpecs) {
    if (gs.s > spline.totalLength - 80) continue;
    const f = spline.sampleAtArcLength(gs.s);
    if (f.isViaduct) continue;
    const gy = f.pos.y + (gs.lat / f.halfWidth) * f.bank * 1.4 + sampleTrailCrossSection(gs.lat, f.halfWidth);
    const pos = new THREE.Vector3(f.pos.x + f.right.x * gs.lat, gy, f.pos.z + f.right.z * gs.lat);
    const grp = new THREE.Group();
    grp.position.copy(pos);
    grp.lookAt(pos.clone().add(f.tangent));

    const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.2, 8), gatePostMat);
    pL.position.set(-1.55, 1.6, 0);
    const pR = pL.clone(); pR.position.x = 1.55;
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.13, 10, 22, Math.PI), gateRingMat);
    arch.position.set(0, 2.2, 0);
    grp.add(pL, pR, arch);
    scene.add(grp);
    boostGates.push({ mesh: grp, pos, tangent: f.tangent.clone(), right: f.right.clone(), triggered: false, label: gs.label });
  }

  return { bells, ramps, obstacles, treeColliders, boostGates, grassUniforms };
}
