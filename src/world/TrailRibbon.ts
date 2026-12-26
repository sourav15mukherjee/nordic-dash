import * as THREE from 'three';
import { AssetManager, type PBRSet } from '../engine/AssetManager';
import { sampleTrailCrossSection, type TrailSpline } from './TrailSpline';

/**
 * Dedicated High-Resolution Continuous 3D Trail & Snow-Berm Ribbon:
 * - Renders an unmistakable compacted alpine trail with twin sleigh/ski runner ruts,
 *   a raised +0.95m curved uphill snow-berm on the left, a crisp fjord-side shoulder
 *   lip on the right, and outer skirts tucked safely into the DEM terrain (zero seams!).
 * - Automatically hands off flush to the stone Dwarven Sky-Viaduct decks at every bridge!
 * - Places Nordic guide poles, warm glowing trail lanterns & chevron turn signs along edges.
 */
export function buildTrailRibbon(
  scene: THREE.Scene,
  spline: TrailSpline,
  trailPBR: PBRSet,
  woodPBR: PBRSet
): void {
  // High-resolution longitudinal x lateral profile grid
  const longSteps = 960;
  const latSamples = [
    -1.65, -1.35, -1.12, -0.96, -0.82, -0.62, -0.32, 0.0, 0.32, 0.62, 0.82, 0.96, 1.08, 1.25, 1.62
  ];
  const cols = latSamples.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cTrack = new THREE.Color(0x9a8878);   // Warm compacted gravel-frost center
  const cRut = new THREE.Color(0x6c5e54);     // Darker carved ski/runner ruts
  const cSnow = new THREE.Color(0xf4f8fd);    // Crisp bright outer snow-berms
  const cSkirt = new THREE.Color(0xdbe8f5);   // Seamless snow skirt blending into DEM
  const tmpCol = new THREE.Color();

  for (let i = 0; i <= longSteps; i++) {
    const s = (i / longSteps) * spline.totalLength;
    const f = spline.sampleAtArcLength(s);
    const vCoord = s * 0.14;

    for (let j = 0; j < cols; j++) {
      const latNorm = latSamples[j];
      const latDist = latNorm * f.halfWidth;
      const absNorm = Math.abs(latNorm);

      // Compute smooth cross-section height
      let localY = sampleTrailCrossSection(latDist, f.halfWidth);

      // Outer skirt plunges cleanly down into DEM so zero gap ever appears from any angle
      if (j === 0) localY = -3.8;
      else if (j === cols - 1) localY = -4.6;
      else if (j === cols - 2) localY = -1.6;

      // Tuck ribbon slightly below stone deck during viaduct spans for zero z-fighting
      if (f.isViaduct) {
        localY -= 1.35;
      }

      const bankLift = (latDist / f.halfWidth) * f.bank * 1.4;
      const wx = f.pos.x + f.right.x * latDist;
      const wz = f.pos.z + f.right.z * latDist;
      const wy = f.pos.y + bankLift + localY;

      positions.push(wx, wy, wz);
      uvs.push(latNorm * 1.6 + 0.5, vCoord);

      // Vertex colors sculpt unmistakable racing line & twin ski ruts!
      if (absNorm <= 0.72) {
        const rutStrength =
          Math.exp(-Math.pow((latDist + 0.52) / 0.34, 2)) +
          Math.exp(-Math.pow((latDist - 0.52) / 0.34, 2));
        tmpCol.copy(cTrack).lerp(cRut, Math.min(1, rutStrength * 0.85));
        // Subtle light frost dusting near edges of trail
        const edgeFrost = THREE.MathUtils.smoothstep(absNorm, 0.42, 0.72);
        tmpCol.lerp(cSnow, edgeFrost * 0.35);
      } else if (absNorm <= 1.25) {
        tmpCol.copy(cSnow);
      } else {
        tmpCol.copy(cSkirt);
      }
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
  }

  for (let i = 0; i < longSteps; i++) {
    const fMid = spline.sampleAtArcLength(((i + 0.5) / longSteps) * spline.totalLength);
    // Skip triangles inside viaduct spans (stone deck replaces them flush!)
    if (fMid.isViaduct) continue;

    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const ribbonMat = new THREE.MeshStandardMaterial({
    map: trailPBR.map,
    normalMap: trailPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: trailPBR.roughnessMap,
    roughness: 0.82,
    vertexColors: true
  });

  const ribbonMesh = new THREE.Mesh(geo, ribbonMat);
  ribbonMesh.receiveShadow = true;
  scene.add(ribbonMesh);

  // --- Nordic Trailside Guide Poles, Glowing Amber Lanterns & Chevron Turn Signs ---
  const poleMat = new THREE.MeshStandardMaterial({
    map: woodPBR.map,
    normalMap: woodPBR.normalMap,
    roughness: 0.88,
    color: 0x6b4c35
  });
  const reflectMat = new THREE.MeshStandardMaterial({
    color: 0xe63946,
    emissive: 0xb81d2c,
    emissiveIntensity: 0.9,
    roughness: 0.4
  });
  const lanternBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe49c,
    emissive: 0xffa833,
    emissiveIntensity: 3.2
  });

  const chevronTex = AssetManager.makeCanvasTex(128, 96, (ctx, w, h) => {
    ctx.fillStyle = '#3b2416';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffd15c';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.25, h * 0.16);
    ctx.lineTo(w * 0.72, h * 0.5);
    ctx.lineTo(w * 0.25, h * 0.84);
    ctx.stroke();
  });
  const chevronMat = new THREE.MeshStandardMaterial({ map: chevronTex, roughness: 0.65 });

  const poleMatrices: THREE.Matrix4[] = [];
  const capMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];
  const signMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (let s = 18; s < spline.totalLength - 35; s += 26) {
    const f = spline.sampleAtArcLength(s);
    if (f.isViaduct) continue;

    const isLantern = Math.round(s / 26) % 2 === 0;
    for (const side of [-1, 1]) {
      const lat = side * (f.halfWidth + 0.35);
      const localY = sampleTrailCrossSection(lat, f.halfWidth);
      const wx = f.pos.x + f.right.x * lat;
      const wz = f.pos.z + f.right.z * lat;
      const wy = f.pos.y + localY - 0.12;

      dummy.position.set(wx, wy + (isLantern ? 1.55 : 0.95), wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, isLantern ? 1.55 : 0.95, 1);
      dummy.updateMatrix();
      poleMatrices.push(dummy.matrix.clone());

      if (isLantern) {
        dummy.position.set(wx, wy + 3.05, wz);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      } else {
        dummy.position.set(wx, wy + 1.8, wz);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        capMatrices.push(dummy.matrix.clone());
      }
    }

    // Chevron Turn Sign on outer edge of sharp curves!
    if (Math.abs(f.bank) > 0.032) {
      const outerSide = f.bank > 0 ? 1 : -1;
      const lat = outerSide * (f.halfWidth + 0.85);
      const localY = sampleTrailCrossSection(lat, f.halfWidth);
      dummy.position.set(f.pos.x + f.right.x * lat, f.pos.y + localY + 1.65, f.pos.z + f.right.z * lat);
      dummy.lookAt(dummy.position.clone().sub(f.tangent));
      if (outerSide < 0) dummy.rotateY(Math.PI);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      signMatrices.push(dummy.matrix.clone());
    }
  }

  const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.10, 2.0, 6), poleMat, poleMatrices.length);
  poleMatrices.forEach((m, i) => poleMesh.setMatrixAt(i, m));
  poleMesh.castShadow = true;
  scene.add(poleMesh);

  if (capMatrices.length > 0) {
    const capMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 8), reflectMat, capMatrices.length);
    capMatrices.forEach((m, i) => capMesh.setMatrixAt(i, m));
    scene.add(capMesh);
  }

  if (bulbMatrices.length > 0) {
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 10), lanternBulbMat, bulbMatrices.length);
    bulbMatrices.forEach((m, i) => bulbMesh.setMatrixAt(i, m));
    scene.add(bulbMesh);
  }

  if (signMatrices.length > 0) {
    const signMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 0.85, 0.12), chevronMat, signMatrices.length);
    signMatrices.forEach((m, i) => signMesh.setMatrixAt(i, m));
    signMesh.castShadow = true;
    scene.add(signMesh);
  }
}
