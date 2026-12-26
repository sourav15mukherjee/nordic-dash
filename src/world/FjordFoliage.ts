import * as THREE from 'three';
import { AssetManager, type PBRSet } from '../engine/AssetManager';
import type { TrailSpline } from './TrailSpline';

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

export interface WorldProps {
  bells: CollectibleBell[];
  ramps: JumpRamp[];
  grassUniforms: { uTime: { value: number }; uPlayerPos: { value: THREE.Vector3 } };
}

/**
 * Populates the Geirangerfjord corridor with:
 * - 1,400+ Instanced alpha-cutout Nordic Spruce trees (real bark PBR + dappled shadows!)
 * - 22,000+ GPU-Instanced wind-rippling 3D frosted tundra grass blades (parting around Bram!)
 * - Real PBR boulders, carved jump kickers, curved LatheGeometry Yule Bells
 * - Tiny warm-glowing distant fjord-shore cabin clusters far below in the valley!
 */
export function buildFjordFoliageAndProps(
  scene: THREE.Scene,
  spline: TrailSpline,
  getTerrainHeight: (x: number, z: number) => number,
  rock: PBRSet,
  wood: PBRSet
): WorldProps {
  // High-res feathery snow-dusted spruce branch alpha card texture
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

    // Crisp sunlit frost & snow dusting along upper boughs
    ctx.fillStyle = 'rgba(240, 248, 255, 0.78)';
    for (let i = 0; i < 42; i++) {
      const rx = w * (0.22 + ((i * 53) % 56) / 100);
      const ry = h * (0.1 + ((i * 31) % 62) / 100);
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5 + (i % 6), 0, Math.PI * 2);
      ctx.fill();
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

  // Merged 5-tier crossed branch cards for feathery 3D volume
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

  // Seeded RNG for deterministic scenic placement
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Place 1,450+ Instanced Nordic Spruce Trees flanking the mountain trail & slopes
  const treeMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spline.frames.length; i++) {
    const f = spline.frames[i];
    if (f.isViaduct) continue;

    // Heavy uphill forest framing + selective fjord-side sentinel trees so cliff vistas stay wide open!
    const uphillSide = -f.cliffSide;
    const uphillCount = i % 2 === 0 ? 4 : 3;
    for (let k = 0; k < uphillCount; k++) {
      const dist = f.halfWidth + 2.4 + rand() * 34;
      const zJit = (rand() - 0.5) * 6;
      const x = f.pos.x + f.right.x * uphillSide * dist + f.tangent.x * zJit;
      const z = f.pos.z + f.right.z * uphillSide * dist + f.tangent.z * zJit;
      const y = getTerrainHeight(x, z);
      if (y < 14 || y > 335) continue;
      dummy.position.set(x, y - 0.35, z);
      dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
      dummy.scale.setScalar(1.0 + rand() * 1.15);
      dummy.updateMatrix();
      treeMatrices.push(dummy.matrix.clone());
    }

    // Sparse fjord-side framing trees so sun slices through while keeping vertigo open
    if (i % 4 === 0 && rand() < 0.72) {
      const dist = f.halfWidth + 2.2 + rand() * 10;
      const x = f.pos.x + f.right.x * f.cliffSide * dist;
      const z = f.pos.z + f.right.z * f.cliffSide * dist;
      const y = getTerrainHeight(x, z);
      if (y > 16 && y >= f.pos.y - 12) {
        dummy.position.set(x, y - 0.4, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.95 + rand() * 0.9);
        dummy.updateMatrix();
        treeMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeMatrices.length);
  const leaves = new THREE.InstancedMesh(cardGeo, leafMat, treeMatrices.length);
  trunks.castShadow = true;
  trunks.receiveShadow = true;
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  leaves.customDepthMaterial = leafDepthMat;
  for (let i = 0; i < treeMatrices.length; i++) {
    trunks.setMatrixAt(i, treeMatrices[i]);
    leaves.setMatrixAt(i, treeMatrices[i]);
  }
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  scene.add(trunks, leaves);

  // 22,000+ GPU-Instanced Wind-Rippling Frosted Tundra Grass & Sedge Blades!
  const grassUniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3() }
  };
  const bladeGeo = new THREE.ConeGeometry(0.055, 0.68, 3, 2);
  bladeGeo.translate(0, 0.34, 0);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    side: THREE.DoubleSide
  });
  bladeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = grassUniforms.uTime;
    shader.uniforms.uPlayerPos = grassUniforms.uPlayerPos;
    shader.vertexShader =
      `uniform float uTime;\nuniform vec3 uPlayerPos;\nvarying float vBladeH;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vBladeH = clamp(position.y / 0.92, 0.0, 1.0);
      vec4 instW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(uTime * 2.4 + instW.x * 0.35 + instW.z * 0.28) * 0.22 * vBladeH * vBladeH;
      transformed.x += sway;
      // Part blades dynamically around Bram's boots!
      vec2 away = instW.xz - uPlayerPos.xz;
      float d = length(away);
      if (d < 2.2 && d > 0.01) {
        vec2 push = normalize(away) * (1.0 - d / 2.2) * 0.85 * vBladeH;
        transformed.x += push.x;
        transformed.z += push.y;
      }
      `
    );
    shader.fragmentShader = `varying float vBladeH;\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      // Warm amber-olive tundra base blending into frosted tips
      vec3 gBase = vec3(0.32, 0.36, 0.24);
      vec3 gTip  = vec3(0.86, 0.90, 0.88);
      diffuseColor.rgb *= mix(gBase, gTip, pow(vBladeH, 1.4));
      `
    );
  };

  const grassCount = 22000;
  const grassMesh = new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount);
  let placed = 0;
  for (let i = 0; i < spline.frames.length && placed < grassCount; i++) {
    const f = spline.frames[i];
    if (f.isViaduct) continue;
    const perFrame = 36;
    for (let g = 0; g < perFrame && placed < grassCount; g++) {
      const side = rand() < 0.5 ? -1 : 1;
      const dist = f.halfWidth + 0.35 + rand() * 14.5;
      const zJit = (rand() - 0.5) * 4.5;
      const x = f.pos.x + f.right.x * side * dist + f.tangent.x * zJit;
      const z = f.pos.z + f.right.z * side * dist + f.tangent.z * zJit;
      const y = getTerrainHeight(x, z);
      if (Math.abs(y - f.pos.y) > 9.0) continue;
      dummy.position.set(x, y - 0.08, z);
      dummy.rotation.set((rand() - 0.5) * 0.28, rand() * Math.PI * 2, (rand() - 0.5) * 0.28);
      const sc = 0.55 + rand() * 0.95;
      dummy.scale.set(sc, sc * (0.75 + rand() * 0.6), sc);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(placed++, dummy.matrix);
    }
  }
  grassMesh.count = placed;
  grassMesh.instanceMatrix.needsUpdate = true;
  grassMesh.receiveShadow = true;
  scene.add(grassMesh);

  // Real PBR Boulders lining shoulders & meadows
  const boulderMat = new THREE.MeshStandardMaterial({
    map: rock.map,
    normalMap: rock.normalMap,
    roughnessMap: rock.roughnessMap,
    roughness: 0.9,
    color: 0x8f99a3
  });
  const boulderGeo = new THREE.DodecahedronGeometry(1.1, 2);
  const boulderMats: THREE.Matrix4[] = [];
  for (let i = 0; i < spline.frames.length; i += 4) {
    const f = spline.frames[i];
    if (f.isViaduct) continue;
    const side = i % 8 === 0 ? -f.cliffSide : f.cliffSide;
    const dist = f.halfWidth + 1.2 + rand() * 14;
    const x = f.pos.x + f.right.x * side * dist;
    const z = f.pos.z + f.right.z * side * dist;
    const y = getTerrainHeight(x, z);
    if (Math.abs(y - f.pos.y) > 10) continue;
    dummy.position.set(x, y + 0.2, z);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.set(0.8 + rand() * 1.9, 0.55 + rand() * 1.1, 0.8 + rand() * 1.8);
    dummy.updateMatrix();
    boulderMats.push(dummy.matrix.clone());
  }
  const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderMats.length);
  boulders.castShadow = true;
  boulders.receiveShadow = true;
  for (let i = 0; i < boulderMats.length; i++) boulders.setMatrixAt(i, boulderMats[i]);
  boulders.instanceMatrix.needsUpdate = true;
  scene.add(boulders);

  // Curved LatheGeometry Golden Yule Bells tracing carving & cliff-skim lines!
  const bellGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.42),
      new THREE.Vector2(0.14, 0.40),
      new THREE.Vector2(0.24, 0.22),
      new THREE.Vector2(0.30, 0.0),
      new THREE.Vector2(0.45, -0.22),
      new THREE.Vector2(0.36, -0.26)
    ],
    18
  );
  const bellMat = new THREE.MeshStandardMaterial({
    color: 0xffd24c,
    metalness: 0.9,
    roughness: 0.18,
    emissive: 0x995800,
    emissiveIntensity: 0.65
  });
  const bells: CollectibleBell[] = [];
  for (let i = 14; i < spline.frames.length - 18; i += 6) {
    const f = spline.frames[i];
    // Alternate between center racing line & daring cliff-skim arcs!
    const arcWave = Math.sin(i * 0.14);
    const lat = arcWave * (f.halfWidth - 1.25);
    const p = f.pos.clone().addScaledVector(f.right, lat).add(new THREE.Vector3(0, 1.45, 0));
    const m = new THREE.Mesh(bellGeo, bellMat);
    m.position.copy(p);
    m.castShadow = true;
    scene.add(m);
    bells.push({ mesh: m, pos: p, collected: false });
  }

  // Carved Timber Jump Kickers along strategic crests
  const ramps: JumpRamp[] = [];
  const rampIndices = [130, 240, 330, 480, 620];
  const rampShape = new THREE.Shape();
  rampShape.moveTo(-2.6, 0);
  rampShape.lineTo(2.6, 0);
  rampShape.lineTo(2.6, 1.7);
  rampShape.quadraticCurveTo(0, 0.55, -2.6, 0);
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, { depth: 4.4, bevelEnabled: false });
  rampGeo.translate(0, 0, -2.2);
  rampGeo.rotateY(Math.PI / 2);
  const rampMat = new THREE.MeshStandardMaterial({
    map: wood.map,
    normalMap: wood.normalMap,
    roughness: 0.85,
    color: 0x9a7554
  });
  for (const rIdx of rampIndices) {
    const f = spline.frames[Math.min(spline.frames.length - 10, rIdx)];
    if (f.isViaduct) continue;
    const mesh = new THREE.Mesh(rampGeo, rampMat);
    mesh.position.copy(f.pos);
    mesh.lookAt(f.pos.clone().add(f.tangent));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    ramps.push({ pos: f.pos.clone(), right: f.right.clone(), tangent: f.tangent.clone(), halfWidth: 2.3 });
  }

  // Tiny warm-glowing distant fjord-shore village clusters far below in the valley!
  const cabinWallMat = new THREE.MeshStandardMaterial({ color: 0x5c2626, roughness: 0.88 });
  const cabinWinMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb340, emissiveIntensity: 3.2 });
  for (let c = 0; c < 3; c++) {
    const baseZ = 380 - c * 460;
    const baseX = c === 0 ? 220 : c === 1 ? -40 : -260;
    for (let h = 0; h < 7; h++) {
      const cx = baseX + (rand() - 0.5) * 160;
      const cz = baseZ + (rand() - 0.5) * 160;
      const cy = getTerrainHeight(cx, cz);
      if (cy < 2 || cy > 40) continue;
      const house = new THREE.Mesh(new THREE.BoxGeometry(7.5, 5.5, 8.5), cabinWallMat);
      house.position.set(cx, cy + 2.5, cz);
      const win = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.2, 3.2), cabinWinMat);
      win.position.set(cx, cy + 2.6, cz);
      scene.add(house, win);
    }
  }

  return { bells, ramps, grassUniforms };
}
