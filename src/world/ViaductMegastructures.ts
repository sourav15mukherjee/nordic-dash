import * as THREE from 'three';
import { AssetManager, type PBRSet } from '../engine/AssetManager';
import { hasViaductParapet, type TrailSpline } from './TrailSpline';

export interface ViaductData {
  beaconLight: THREE.PointLight;
  beaconBeam: THREE.Mesh;
  beaconFire: THREE.Mesh;
  beaconPos: THREE.Vector3;
  flags: THREE.Mesh[];
  brazierFlames: THREE.Mesh[];
}

/**
 * Authentic Nordic Heavy-Timber & Carved-Stone Sky-Viaducts (NO sci-fi neon strips!):
 * - Deck surface flush at f.pos.y + 0.12m (exact match to TrailRibbon at abutments!)
 * - Solid stone parapets governed by shared hasViaductParapet(localIdx, side) helper
 * - Arched stone under-ribs beneath the deck between monumental piers
 * - Pitched heavy-timber Nordic arch portals with warm wrought-iron hanging fire braziers
 */
export function buildViaductMegastructures(
  scene: THREE.Scene,
  spline: TrailSpline,
  stone: PBRSet,
  wood: PBRSet
): ViaductData {
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stone.map,
    normalMap: stone.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: stone.roughnessMap,
    roughness: 0.88,
    color: 0xbac3cd
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: stone.map,
    normalMap: stone.normalMap,
    roughnessMap: stone.roughnessMap,
    roughness: 0.92,
    color: 0x67727e
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: wood.map,
    normalMap: wood.normalMap,
    roughnessMap: wood.roughnessMap,
    roughness: 0.86,
    color: 0x8a6448
  });

  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xedf4fc, roughness: 0.78 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x242a32, metalness: 0.82, roughness: 0.44 });
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0xff7b1f,
    emissiveIntensity: 3.4,
    roughness: 0.2
  });

  const flagTex = AssetManager.makeCanvasTex(128, 64, (ctx, w, h) => {
    ctx.fillStyle = '#a8222d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f5ead6';
    ctx.fillRect(0, h * 0.39, w, h * 0.22);
    ctx.fillRect(w * 0.26, 0, w * 0.12, h);
    ctx.fillStyle = '#e8b648';
    ctx.fillRect(0, h * 0.45, w, h * 0.1);
    ctx.fillRect(w * 0.29, 0, w * 0.06, h);
  });
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.72 });

  const flags: THREE.Mesh[] = [];
  const brazierFlames: THREE.Mesh[] = [];
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();

  for (const span of spline.viaducts) {
    const spanGroup = new THREE.Group();
    const spanLenFrames = span.endIdx - span.startIdx;

    for (let i = span.startIdx; i <= span.endIdx; i++) {
      const f = spline.frames[i];
      const nextF = spline.frames[Math.min(span.endIdx, i + 1)];
      const segLen = Math.max(2.4, f.pos.distanceTo(nextF.pos) * 1.24);
      const deckW = f.halfWidth * 2 + 1.4;
      const localIdx = i - span.startIdx;

      // Flush top at f.pos.y + 0.12m (box height 2.2 -> center at f.pos.y - 0.98)
      const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 2.2, segLen), stoneMat);
      deck.position.copy(f.pos).add(new THREE.Vector3(0, -0.98, 0));
      dummy.position.copy(deck.position);
      dummy.lookAt(deck.position.clone().add(f.tangent));
      deck.rotation.copy(dummy.rotation);
      deck.receiveShadow = true;
      deck.castShadow = true;
      spanGroup.add(deck);

      // Lower carved cornice beam
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(deckW + 0.95, 0.78, segLen * 1.02), darkStoneMat);
      cornice.position.copy(f.pos).add(new THREE.Vector3(0, -2.32, 0));
      cornice.rotation.copy(dummy.rotation);
      spanGroup.add(cornice);

      // Solid Stone Parapets synchronized with physics collision helper!
      for (const side of [-1, 1] as const) {
        if (!hasViaductParapet(localIdx, side)) continue;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.38, segLen * 0.98), darkStoneMat);
        wall.position
          .copy(f.pos)
          .addScaledVector(f.right, side * (f.halfWidth + 0.36))
          .add(new THREE.Vector3(0, 0.68, 0));
        wall.rotation.copy(dummy.rotation);
        wall.castShadow = true;
        wall.receiveShadow = true;
        spanGroup.add(wall);

        const capSnow = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, segLen * 0.98), snowCapMat);
        capSnow.position
          .copy(f.pos)
          .addScaledVector(f.right, side * (f.halfWidth + 0.36))
          .add(new THREE.Vector3(0, 1.42, 0));
        capSnow.rotation.copy(dummy.rotation);
        spanGroup.add(capSnow);
      }

      // Massive tapered stone piers plunging down into the chasm every 11 frames
      if (localIdx === 1 || localIdx === spanLenFrames - 1 || localIdx % 11 === 0) {
        const pierH = Math.max(45, f.pos.y + 24);
        const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.88, pierH, 5.4), darkStoneMat);
        pier.position.set(f.pos.x, f.pos.y - 2.1 - pierH / 2, f.pos.z);
        pier.rotation.y = dummy.rotation.y;
        pier.castShadow = true;
        pier.receiveShadow = true;
        spanGroup.add(pier);

        const collar = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2.2, 3.0, 6.6), stoneMat);
        collar.position.set(f.pos.x, f.pos.y - 6.2, f.pos.z);
        collar.rotation.y = dummy.rotation.y;
        spanGroup.add(collar);
      }

      // Authentic Heavy-Timber & Carved-Stone Nordic Arch Portals (NO cyan neon!)
      if (localIdx === 1 || localIdx === Math.floor(spanLenFrames / 2) || localIdx === spanLenFrames - 1) {
        const portal = new THREE.Group();
        portal.position.copy(f.pos);
        portal.lookAt(f.pos.clone().add(f.tangent));

        const pW = f.halfWidth + 0.95;
        for (const side of [-1, 1]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(1.65, 11.4, 2.1), darkStoneMat);
          col.position.set(side * pW, 5.6, 0);
          col.castShadow = true;
          portal.add(col);

          // Decorative timber vertical brace & forged iron strap bands
          const brace = new THREE.Mesh(new THREE.BoxGeometry(0.45, 9.8, 2.3), woodMat);
          brace.position.set(side * pW, 5.4, 0);
          portal.add(brace);

          const ironBand = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.35, 2.22), ironMat);
          ironBand.position.set(side * pW, 4.2, 0);
          const ironBand2 = ironBand.clone();
          ironBand2.position.y = 8.4;
          portal.add(ironBand, ironBand2);

          // Hanging wrought-iron fire brazier
          const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.32, 0.65, 8), ironMat);
          basket.position.set(side * (pW - 1.25), 7.5, 0);
          const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.1, 5), ironMat);
          chain.position.set(side * (pW - 1.25), 8.8, 0);
          const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 1), flameMat);
          flame.position.set(side * (pW - 1.25), 8.05, 0);
          brazierFlames.push(flame);
          portal.add(basket, chain, flame);

          // Fluttering Crimson & Gold Nordic Banner
          const fGeo = new THREE.PlaneGeometry(1.45, 4.0, 2, 5);
          fGeo.translate(0, -2.0, 0);
          const fMesh = new THREE.Mesh(fGeo, flagMat);
          fMesh.position.set(side * (pW + 0.25), 10.4, 1.2);
          flags.push(fMesh);
          portal.add(fMesh);
        }

        // Heavy stone lintel + pitched timber Nordic gable roof with snow!
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(pW * 2 + 2.6, 2.0, 2.7), stoneMat);
        lintel.position.set(0, 11.2, 0);
        lintel.castShadow = true;
        portal.add(lintel);

        for (const s of [-1, 1]) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(pW + 2.6, 0.65, 3.4), woodMat);
          beam.position.set(s * (pW * 0.54), 13.0, 0);
          beam.rotation.z = -s * 0.32;
          beam.castShadow = true;
          const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(pW + 2.7, 0.28, 3.5), snowCapMat);
          roofSnow.position.set(s * (pW * 0.54), 13.38, 0);
          roofSnow.rotation.z = -s * 0.32;
          portal.add(beam, roofSnow);
        }

        const pLight = new THREE.PointLight(0xffaa4c, 9.5, 34, 1.5);
        pLight.position.set(0, 7.6, 0);
        portal.add(pLight);

        spanGroup.add(portal);
      }
    }

    group.add(spanGroup);
  }

  // 2 Colossal Background Vista Sky-Viaducts spanning the Geirangerfjord water abyss!
  const buildVistaViaduct = (start: THREE.Vector3, end: THREE.Vector3, archCount: number, deckHeight: number) => {
    const vGroup = new THREE.Group();
    const totalLen = start.distanceTo(end);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 12, totalLen), darkStoneMat);
    deck.position.set(mid.x, deckHeight, mid.z);
    deck.lookAt(end.x, deckHeight, end.z);
    vGroup.add(deck);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(11, 16, totalLen * 0.96), stoneMat);
    upper.position.set(mid.x, deckHeight + 13, mid.z);
    upper.rotation.copy(deck.rotation);
    vGroup.add(upper);

    for (let i = 0; i <= archCount; i++) {
      const p = start.clone().lerp(end, i / archCount);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(20, deckHeight + 36, 20), darkStoneMat);
      pier.position.set(p.x, (deckHeight - 36) * 0.5, p.z);
      pier.rotation.y = deck.rotation.y;
      vGroup.add(pier);

      if (i > 0 && i < archCount && i % 2 === 1) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 11, 44, 8), darkStoneMat);
        tower.position.set(p.x, deckHeight + 34, p.z);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(9.2, 16, 8), snowCapMat);
        roof.position.set(p.x, deckHeight + 62, p.z);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(4.2, 10, 10), flameMat);
        beacon.position.set(p.x, deckHeight + 50, p.z);
        brazierFlames.push(beacon);
        vGroup.add(tower, roof, beacon);
      }
    }
    scene.add(vGroup);
  };

  // Orient vista viaducts broadside across the fjord water so their arched spans read clearly!
  buildVistaViaduct(new THREE.Vector3(-40, 0, 460), new THREE.Vector3(440, 0, 260), 6, 178);
  buildVistaViaduct(new THREE.Vector3(-120, 0, -180), new THREE.Vector3(480, 0, -340), 7, 148);

  // Monumental Great Yule Beacon Tower at end of descent
  const endFrame = spline.frames[spline.frames.length - 1];
  const beaconPos = endFrame.pos.clone();
  const beaconGroup = new THREE.Group();
  beaconGroup.position.copy(beaconPos);

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 11.5, 4.5, 12), darkStoneMat);
  plinth.position.y = 2.0; plinth.receiveShadow = true;
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.8, 22, 10), stoneMat);
  tower.position.y = 13; tower.castShadow = true;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 3.0, 3.2, 12), ironMat);
  bowl.position.y = 25.0;
  const beaconFire = new THREE.Mesh(new THREE.OctahedronGeometry(3.6, 1), flameMat);
  beaconFire.position.y = 28.5;
  const beaconLight = new THREE.PointLight(0xffb44c, 16, 140, 1.3);
  beaconLight.position.y = 29;
  const beaconBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 5.2, 260, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffd978,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  beaconBeam.position.y = 152;
  beaconGroup.add(plinth, tower, bowl, beaconFire, beaconLight, beaconBeam);
  scene.add(beaconGroup);
  scene.add(group);

  return { beaconLight, beaconBeam, beaconFire, beaconPos, flags, brazierFlames };
}
