import * as THREE from 'three';
import { AssetManager, type PBRSet } from '../engine/AssetManager';
import type { TrailSpline } from './TrailSpline';

export interface ViaductData {
  beaconLight: THREE.PointLight;
  beaconBeam: THREE.Mesh;
  beaconFire: THREE.Mesh;
  beaconPos: THREE.Vector3;
  flags: THREE.Mesh[];
  brazierFlames: THREE.Mesh[];
}

/**
 * Builds:
 * 1. The 3 drivable Dwarven Sky-Viaducts along the spline's open-chasm crossings
 * 2. 2 colossal background Vista Sky-Viaducts spanning the Geirangerfjord abyss
 * 3. The monumental Great Yule Beacon Tower at the end of the descent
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
    color: 0xc2cbd4
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: stone.map,
    normalMap: stone.normalMap,
    roughnessMap: stone.roughnessMap,
    roughness: 0.92,
    color: 0x6b7785
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: wood.map,
    normalMap: wood.normalMap,
    roughnessMap: wood.roughnessMap,
    roughness: 0.86,
    color: 0x8f6b50
  });

  const ironMat = new THREE.MeshStandardMaterial({ color: 0x262d36, metalness: 0.82, roughness: 0.42 });
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0xff7b1f,
    emissiveIntensity: 3.4,
    roughness: 0.2
  });
  const runeMat = new THREE.MeshStandardMaterial({
    color: 0x7de2ff,
    emissive: 0x2ad8ff,
    emissiveIntensity: 2.0,
    roughness: 0.2
  });

  const flagTex = AssetManager.makeCanvasTex(128, 64, (ctx, w, h) => {
    ctx.fillStyle = '#b92632';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f5ead6';
    ctx.fillRect(0, h * 0.39, w, h * 0.22);
    ctx.fillRect(w * 0.26, 0, w * 0.12, h);
    ctx.fillStyle = '#f0be4a';
    ctx.fillRect(0, h * 0.45, w, h * 0.1);
    ctx.fillRect(w * 0.29, 0, w * 0.06, h);
  });
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.72 });

  const flags: THREE.Mesh[] = [];
  const brazierFlames: THREE.Mesh[] = [];
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();

  // Build each drivable viaduct span
  for (const span of spline.viaducts) {
    const spanGroup = new THREE.Group();

    // Segment-by-segment deck slabs following the exact curve
    for (let i = span.startIdx; i <= span.endIdx; i++) {
      const f = spline.frames[i];
      const nextF = spline.frames[Math.min(span.endIdx, i + 1)];
      const segLen = Math.max(2.2, f.pos.distanceTo(nextF.pos) * 1.18);
      const deckW = f.halfWidth * 2 + 1.4;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 2.2, segLen), stoneMat);
      deck.position.copy(f.pos).addScaledVector(new THREE.Vector3(0, 1, 0), -1.12);
      dummy.position.copy(deck.position);
      dummy.lookAt(deck.position.clone().add(f.tangent));
      deck.rotation.copy(dummy.rotation);
      deck.receiveShadow = true;
      deck.castShadow = true;
      spanGroup.add(deck);

      // Lower carved cornice beam
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(deckW + 0.9, 0.75, segLen * 1.02), darkStoneMat);
      cornice.position.copy(f.pos).addScaledVector(new THREE.Vector3(0, 1, 0), -2.4);
      cornice.rotation.copy(dummy.rotation);
      spanGroup.add(cornice);

      // Intermittent crenellated stone parapets (leaving open cliff-skim gaps!)
      const localIdx = i - span.startIdx;
      const keepLeft = localIdx % 5 !== 2 && localIdx % 5 !== 3;
      const keepRight = localIdx % 6 !== 2 && localIdx % 6 !== 3;
      for (const side of [-1, 1]) {
        const keep = side < 0 ? keepLeft : keepRight;
        if (!keep) continue;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.35, segLen * 0.95), darkStoneMat);
        wall.position
          .copy(f.pos)
          .addScaledVector(f.right, side * (f.halfWidth + 0.42))
          .add(new THREE.Vector3(0, 0.55, 0));
        wall.rotation.copy(dummy.rotation);
        wall.castShadow = true;
        wall.receiveShadow = true;
        spanGroup.add(wall);
      }

      // Massive stone piers plunging down into the chasm every 11 frames
      if (localIdx === 2 || localIdx === span.endIdx - span.startIdx - 2 || localIdx % 11 === 0) {
        const pierH = Math.max(40, f.pos.y + 18);
        const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.88, pierH, 5.4), darkStoneMat);
        pier.position.set(f.pos.x, f.pos.y - 2.2 - pierH / 2, f.pos.z);
        pier.rotation.y = dummy.rotation.y;
        pier.castShadow = true;
        pier.receiveShadow = true;
        spanGroup.add(pier);

        // Buttress arch collar near top of pier
        const collar = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2.4, 3.2, 6.8), stoneMat);
        collar.position.set(f.pos.x, f.pos.y - 6.5, f.pos.z);
        collar.rotation.y = dummy.rotation.y;
        spanGroup.add(collar);
      }

      // Towering overhead Rune-Carved Stone Portal + Swinging Blazing Braziers at entry, middle & exit
      if (localIdx === 1 || localIdx === Math.floor((span.endIdx - span.startIdx) / 2) || localIdx === span.endIdx - span.startIdx - 1) {
        const portal = new THREE.Group();
        portal.position.copy(f.pos);
        portal.lookAt(f.pos.clone().add(f.tangent));

        const pW = f.halfWidth + 1.05;
        for (const side of [-1, 1]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(1.7, 11.8, 2.2), darkStoneMat);
          col.position.set(side * pW, 5.6, 0);
          col.castShadow = true;
          portal.add(col);

          const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.2, 2.34), runeMat);
          runeStrip.position.set(side * pW, 5.6, 0);
          portal.add(runeStrip);

          // Hanging iron brazier with blazing ember flame
          const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.34, 0.65, 8), ironMat);
          basket.position.set(side * (pW - 1.3), 7.6, 0);
          const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 5), ironMat);
          chain.position.set(side * (pW - 1.3), 8.9, 0);
          const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 1), flameMat);
          flame.position.set(side * (pW - 1.3), 8.15, 0);
          brazierFlames.push(flame);
          portal.add(basket, chain, flame);

          // Fluttering Nordic Banner
          const fGeo = new THREE.PlaneGeometry(1.5, 4.2, 2, 5);
          fGeo.translate(0, -2.1, 0);
          const fMesh = new THREE.Mesh(fGeo, flagMat);
          fMesh.position.set(side * (pW + 0.2), 10.6, 1.25);
          flags.push(fMesh);
          portal.add(fMesh);
        }

        const lintel = new THREE.Mesh(new THREE.BoxGeometry(pW * 2 + 2.8, 2.3, 2.8), stoneMat);
        lintel.position.set(0, 11.4, 0);
        lintel.castShadow = true;
        const timber = new THREE.Mesh(new THREE.BoxGeometry(pW * 2 + 3.4, 0.65, 3.2), woodMat);
        timber.position.set(0, 12.7, 0);
        portal.add(lintel, timber);

        // Soft warm point light on portal entry
        const pLight = new THREE.PointLight(0xffa445, 8.5, 32, 1.6);
        pLight.position.set(0, 7.6, 0);
        portal.add(pLight);

        spanGroup.add(portal);
      }
    }

    group.add(spanGroup);
  }

  // 2 Colossal Background Vista Sky-Viaducts spanning the Geirangerfjord abyss!
  const buildVistaViaduct = (start: THREE.Vector3, end: THREE.Vector3, archCount: number, deckHeight: number) => {
    const vGroup = new THREE.Group();
    const spanVec = end.clone().sub(start);
    const totalLen = spanVec.length();
    const mid = start.clone().add(end).multiplyScalar(0.5);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 12, totalLen), darkStoneMat);
    deck.position.set(mid.x, deckHeight, mid.z);
    deck.lookAt(end.x, deckHeight, end.z);
    vGroup.add(deck);

    // Upper castle crenellation / viaduct tier
    const upper = new THREE.Mesh(new THREE.BoxGeometry(10, 18, totalLen * 0.96), stoneMat);
    upper.position.set(mid.x, deckHeight + 14, mid.z);
    upper.rotation.copy(deck.rotation);
    vGroup.add(upper);

    // Giant monumental piers plunging 220m into the misty fjord
    for (let i = 0; i <= archCount; i++) {
      const t = i / archCount;
      const p = start.clone().lerp(end, t);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(22, deckHeight + 40, 22), darkStoneMat);
      pier.position.set(p.x, (deckHeight - 40) * 0.5, p.z);
      pier.rotation.y = deck.rotation.y;
      vGroup.add(pier);

      // Warm distant watchtower beacon glows
      if (i > 0 && i < archCount && i % 2 === 1) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(8, 12, 48, 8), darkStoneMat);
        tower.position.set(p.x, deckHeight + 36, p.z);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(5.2, 10, 10), flameMat);
        beacon.position.set(p.x, deckHeight + 62, p.z);
        brazierFlames.push(beacon);
        vGroup.add(tower, beacon);
      }
    }
    scene.add(vGroup);
  };

  // Dramatic fjord megastructures visible right ahead across the abyss from the start!
  buildVistaViaduct(new THREE.Vector3(-40, 0, 560), new THREE.Vector3(340, 0, 120), 6, 212);
  buildVistaViaduct(new THREE.Vector3(120, 0, -40), new THREE.Vector3(540, 0, -640), 6, 168);
  buildVistaViaduct(new THREE.Vector3(-460, 0, -520), new THREE.Vector3(440, 0, -960), 7, 198);

  // Monumental Great Yule Beacon Tower at the end of the trail!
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
      color: 0x3ef2b2,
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
