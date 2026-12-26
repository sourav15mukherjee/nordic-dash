import * as THREE from 'three';
import { AssetManager } from '../engine/AssetManager';
import { buildBramRideAttachments, type RideType } from '../world/RidePickups';

/**
 * High-craft sculpted Bram the Yule Dwarf:
 * - 3rd-person hero rig with Nordic Trail-Skis, 7-segment flowing Fair Isle scarf,
 *   leather backpack & bedroll, physical fur trim, and swinging blazing belt lantern.
 * - 1st-person GoPro Tomte viewmodel (wool sleeves, red mittens, ski-pole bar & held lantern!)
 */
export class BramRig {
  public readonly root = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();
  public readonly fpRig = new THREE.Group();

  private scarfSegments: THREE.Group[] = [];
  private hatTipPivot = new THREE.Group();
  private leftArm = new THREE.Group();
  private rightArm = new THREE.Group();
  private lanternPivot = new THREE.Group();
  private lanternLight: THREE.PointLight;
  private lanternHalo: THREE.Sprite;
  private fpLanternPivot = new THREE.Group();
  private fpLanternLight: THREE.PointLight;
  private fpLanternCoreMat: THREE.MeshStandardMaterial;
  private shieldMesh: THREE.Mesh;
  private rideMeshes: Record<Exclude<RideType, 'none'>, THREE.Group>;

  constructor() {
    // Procedural Nordic knit Fair Isle & teal embroidered tunic textures
    const fairIsleTex = AssetManager.makeCanvasTex(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#bd2a2e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      for (let y = 0; y < h; y += 5) ctx.fillRect(0, y, w, 1.5);
      ctx.fillStyle = '#f6eedc';
      ctx.fillRect(0, 20, w, 6);
      ctx.fillRect(0, 96, w, 6);
      for (let x = 16; x < w; x += 32) {
        ctx.fillStyle = '#f6eedc';
        ctx.beginPath();
        ctx.moveTo(x, 36); ctx.lineTo(x + 12, 60); ctx.lineTo(x, 84); ctx.lineTo(x - 12, 60);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#bd2a2e';
        ctx.beginPath();
        ctx.moveTo(x, 47); ctx.lineTo(x + 5, 60); ctx.lineTo(x, 73); ctx.lineTo(x - 5, 60);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffd978';
        ctx.fillRect(x - 2, 58, 4, 4);
      }
    }, 2, 1);

    const tunicTex = AssetManager.makeCanvasTex(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#1f6c7a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let x = 0; x < w; x += 12) ctx.fillRect(x, 0, 2, h);
      ctx.fillStyle = '#f0c451';
      ctx.fillRect(0, h - 26, w, 4);
      ctx.fillRect(0, h - 8, w, 4);
      ctx.strokeStyle = '#f0c451';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 16) ctx.lineTo(x, (x / 16) % 2 === 0 ? h - 22 : h - 10);
      ctx.stroke();
    });

    const softGlow = AssetManager.makeCanvasTex(64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,220,130,0.95)');
      g.addColorStop(0.5, 'rgba(255,155,55,0.35)');
      g.addColorStop(1, 'rgba(255,120,20,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });

    const tunicMat = new THREE.MeshPhysicalMaterial({ map: tunicTex, roughness: 0.85, sheen: 0.45, sheenColor: new THREE.Color(0x88d4e0) });
    const fairIsleMat = new THREE.MeshPhysicalMaterial({ map: fairIsleTex, roughness: 0.88, sheen: 0.5, sheenColor: new THREE.Color(0xffb5a7) });
    const furMat = new THREE.MeshPhysicalMaterial({ color: 0xf6f1e6, roughness: 0.96, sheen: 0.65, sheenColor: new THREE.Color(0xffffff) });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x57331d, roughness: 0.58, metalness: 0.1 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.78 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xffcf48, metalness: 0.88, roughness: 0.22 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffc6a3, roughness: 0.65 });
    const cheekMat = new THREE.MeshStandardMaterial({ color: 0xf78279, roughness: 0.58 });
    const redMat = new THREE.MeshPhysicalMaterial({ color: 0xc92a34, roughness: 0.78, sheen: 0.45 });
    const lanternCoreMat = new THREE.MeshStandardMaterial({ color: 0xffe49c, emissive: 0xffa833, emissiveIntensity: 3.4 });

    // --- 3RD-PERSON SCULPTED BRAM ---
    this.root.add(this.bodyPivot);

    // Sculpted pear-shaped tunic torso via LatheGeometry (no harsh cylinders!)
    const torsoPts = [
      new THREE.Vector2(0.42, 0.46),
      new THREE.Vector2(0.55, 0.56),
      new THREE.Vector2(0.52, 0.78),
      new THREE.Vector2(0.42, 1.08),
      new THREE.Vector2(0.32, 1.24),
      new THREE.Vector2(0.0, 1.26)
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 24), tunicMat);
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    const furHem = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.095, 12, 26), furMat);
    furHem.rotation.x = Math.PI / 2; furHem.position.y = 0.5;
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.068, 10, 26), leatherMat);
    belt.rotation.x = Math.PI / 2; belt.position.y = 0.74;
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.08), brassMat);
    buckle.position.set(0, 0.74, -0.51);
    this.bodyPivot.add(furHem, belt, buckle);

    // Swinging Brass Belt Lantern
    this.lanternPivot.position.set(0.52, 0.75, -0.02);
    const lTop = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.09, 8), brassMat); lTop.position.y = -0.08;
    const lCore = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.072, 0.18, 8), lanternCoreMat); lCore.position.y = -0.21;
    const lBot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 8), brassMat); lBot.position.y = -0.31;
    this.lanternLight = new THREE.PointLight(0xffb247, 4.2, 22, 1.4); this.lanternLight.position.y = -0.22;
    this.lanternHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: softGlow, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    this.lanternHalo.scale.set(1.05, 1.05, 1); this.lanternHalo.position.y = -0.21;
    this.lanternPivot.add(lTop, lCore, lBot, this.lanternLight, this.lanternHalo);
    this.bodyPivot.add(this.lanternPivot);

    // Fur-trimmed leather backpack + rolled wool blanket
    const pack = new THREE.Group();
    pack.position.set(0, 0.96, 0.45);
    const packBody = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.56, 0.28), leatherMat); packBody.castShadow = true;
    const packFlap = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.16, 0.31), furMat); packFlap.position.y = 0.25;
    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.62, 14), new THREE.MeshStandardMaterial({ color: 0xc9b8a1, roughness: 0.9 }));
    bedroll.rotation.z = Math.PI / 2; bedroll.position.set(0, 0.38, -0.02);
    const sL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.32), darkWoodMat); sL.position.set(-0.17, -0.02, 0.01);
    const sR = sL.clone(); sR.position.x = 0.17;
    const bL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.34), brassMat); bL.position.set(-0.17, -0.05, 0.01);
    const bR = bL.clone(); bR.position.x = 0.17;
    pack.add(packBody, packFlap, bedroll, sL, sR, bL, bR);
    this.bodyPivot.add(pack);

    // Head, beard & Fair Isle cap
    const headG = new THREE.Group();
    headG.position.set(0, 1.54, 0);
    this.bodyPivot.add(headG);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.41, 24, 20), skinMat); head.castShadow = true; headG.add(head);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), cheekMat); nose.scale.set(1.15, 0.88, 1.0); nose.position.set(0, -0.02, -0.41);
    const cL = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 10), cheekMat); cL.position.set(-0.22, -0.06, -0.34);
    const cR = cL.clone(); cR.position.x = 0.22;
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.48, 16), furMat); beard.rotation.x = Math.PI; beard.position.set(0, -0.34, -0.25);
    const b1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 6, 10), furMat); b1.position.set(-0.2, -0.34, -0.24); b1.rotation.z = 0.2;
    const b2 = b1.clone(); b2.position.x = 0.2; b2.rotation.z = -0.2;
    const hatCuff = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.11, 12, 26), redMat); hatCuff.rotation.x = Math.PI / 2 + 0.12; hatCuff.position.set(0, 0.23, 0.02);
    const hatDome = new THREE.Mesh(new THREE.SphereGeometry(0.41, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), fairIsleMat); hatDome.position.set(0, 0.22, 0.02); hatDome.castShadow = true;
    headG.add(nose, cL, cR, beard, b1, b2, hatCuff, hatDome);

    this.hatTipPivot.position.set(0, 0.58, 0.12);
    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 16), fairIsleMat); hatCone.rotation.x = 1.05; hatCone.position.set(0, 0.04, 0.25);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 14), furMat); pom.position.set(0, -0.06, 0.54);
    this.hatTipPivot.add(hatCone, pom); headG.add(this.hatTipPivot);

    // 7-Segment Trailing Fair Isle Scarf
    const scarfNeck = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.095, 10, 22), fairIsleMat);
    scarfNeck.rotation.x = Math.PI / 2; scarfNeck.position.set(0, 1.24, 0);
    this.bodyPivot.add(scarfNeck);
    let prev: THREE.Object3D = this.bodyPivot;
    for (let i = 0; i < 7; i++) {
      const sp = new THREE.Group();
      sp.position.set(i === 0 ? 0.22 : 0, i === 0 ? 1.24 : 0, i === 0 ? 0.28 : 0.21);
      const sm = new THREE.Mesh(new THREE.BoxGeometry(0.18 - i * 0.008, 0.045, 0.23), fairIsleMat);
      sm.position.z = 0.11;
      sp.add(sm);
      prev.add(sp);
      this.scarfSegments.push(sp);
      prev = sp;
    }

    // Articulated arms holding twin wooden Nordic ski poles with leather baskets!
    for (const side of [-1, 1]) {
      const arm = side < 0 ? this.leftArm : this.rightArm;
      arm.position.set(side * 0.46, 1.12, 0);
      arm.rotation.set(0.65, 0, side * 0.22);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.30, 8, 12), tunicMat); sleeve.position.y = -0.18; sleeve.castShadow = true;
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.055, 8, 12), furMat); cuff.rotation.x = Math.PI / 2; cuff.position.y = -0.35;
      const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 12), redMat); mitten.position.y = -0.45;
      // Ski pole extending down-backward from mitten
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 1.55, 6), darkWoodMat);
      pole.position.set(side * 0.02, -0.78, 0.38);
      pole.rotation.x = -0.62;
      const basket = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 10), leatherMat);
      basket.position.set(side * 0.02, -1.32, 0.78);
      basket.rotation.x = Math.PI / 2 - 0.62;
      arm.add(sleeve, cuff, mitten, pole, basket);
      this.bodyPivot.add(arm);
    }

    // Boots + Carved Curving Nordic Trail-Skis!
    const skiCurveGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.05, 1.15),
        new THREE.Vector3(0, 0.04, 0.0),
        new THREE.Vector3(0, 0.06, -1.05),
        new THREE.Vector3(0, 0.34, -1.55)
      ]),
      18, 0.065, 8, false
    );
    for (const side of [-1, 1]) {
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.36), leatherMat);
      boot.position.set(side * 0.24, 0.24, -0.02); boot.castShadow = true;
      const bCuff = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.055, 8, 12), furMat);
      bCuff.rotation.x = Math.PI / 2; bCuff.position.set(side * 0.24, 0.42, -0.02);
      const ski = new THREE.Mesh(skiCurveGeo, darkWoodMat);
      ski.position.x = side * 0.26; ski.scale.set(1.5, 0.45, 1.0); ski.castShadow = true;
      const skiTrim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 2.05), brassMat);
      skiTrim.position.set(side * 0.26, 0.065, -0.05);
      this.bodyPivot.add(boot, bCuff, ski, skiTrim);
    }

    // Rope-Bell Rescue Shield Halo
    this.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd978, transparent: true, opacity: 0.28, wireframe: true })
    );
    this.shieldMesh.position.y = 1.0;
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    // --- 1ST-PERSON GOPRO VIEWMODEL RIG (Attached to camera when toggled!) ---
    this.fpLanternCoreMat = new THREE.MeshStandardMaterial({
      color: 0xffe8ad,
      emissive: 0xffa833,
      emissiveIntensity: 3.6
    });

    // Left forearm + snug fur cuff + red mitten gripping wooden ski bar
    const lArmGroup = new THREE.Group();
    lArmGroup.position.set(-0.36, -0.32, -0.44);
    lArmGroup.rotation.set(1.18, 0.22, -0.14);
    const lSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.34, 8, 14), tunicMat);
    const lCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.098, 0.11, 14), furMat);
    lCuff.position.y = -0.18;
    const lMit = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 12), redMat);
    lMit.scale.set(0.95, 1.15, 0.9);
    lMit.position.y = -0.28;
    lArmGroup.add(lSleeve, lCuff, lMit);

    // Place ski bar directly across the computed red mitten grip positions (y≈-0.43, z≈-0.70)
    const poleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8), darkWoodMat);
    poleBar.rotation.z = Math.PI / 2;
    poleBar.position.set(0.0, -0.42, -0.68);
    this.fpRig.add(lArmGroup, poleBar);

    // Right forearm + snug fur cuff + red mitten holding the blazing Yule Lantern!
    const rArmGroup = new THREE.Group();
    rArmGroup.position.set(0.36, -0.32, -0.44);
    rArmGroup.rotation.set(1.18, -0.22, 0.14);
    const rSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.34, 8, 14), tunicMat);
    const rCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.098, 0.11, 14), furMat);
    rCuff.position.y = -0.18;
    const rMit = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 12), redMat);
    rMit.scale.set(0.95, 1.15, 0.9);
    rMit.position.y = -0.28;
    rArmGroup.add(rSleeve, rCuff, rMit);

    this.fpLanternPivot.position.set(0.28, -0.37, -0.71);
    const flTop = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.055, 8), brassMat); flTop.position.y = -0.09;
    const flCore = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.12, 8), this.fpLanternCoreMat); flCore.position.y = -0.175;
    const flBot = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 8), brassMat); flBot.position.y = -0.25;
    this.fpLanternLight = new THREE.PointLight(0xffb44c, 2.8, 18, 1.5); this.fpLanternLight.position.y = -0.175;
    this.fpLanternPivot.add(flTop, flCore, flBot, this.fpLanternLight);

    this.fpRig.add(rArmGroup, this.fpLanternPivot);
    this.fpRig.visible = false;

    // Attachable 3D Ride Rigs (Iron Rocket Sled, Arctic Reindeer Mount, Para-Cloak Glider)
    this.rideMeshes = buildBramRideAttachments();
    this.bodyPivot.add(this.rideMeshes.rocket_sled, this.rideMeshes.reindeer_mount, this.rideMeshes.glider_cloak);
  }

  update(
    t: number,
    speed: number,
    steerVisual: number,
    drifting: boolean,
    airborne: boolean,
    pitch: number,
    flameNorm: number,
    shieldActive: boolean,
    suspY = 0,
    tucking = false,
    crashProgress = 0,
    activeRide: RideType = 'none'
  ): void {
    this.rideMeshes.rocket_sled.visible = activeRide === 'rocket_sled';
    this.rideMeshes.reindeer_mount.visible = activeRide === 'reindeer_mount';
    this.rideMeshes.glider_cloak.visible = activeRide === 'glider_cloak';
    if (activeRide === 'glider_cloak') {
      this.rideMeshes.glider_cloak.rotation.z = -steerVisual * 0.18;
      this.rideMeshes.glider_cloak.position.y = airborne ? 0.12 : -0.05;
    } else if (activeRide === 'reindeer_mount') {
      this.rideMeshes.reindeer_mount.position.y = Math.sin(t * 14) * 0.08;
    }
    const freq = Math.max(3, speed * 0.44);

    // Secondary cloth/scarf wind motion
    for (let i = 0; i < this.scarfSegments.length; i++) {
      this.scarfSegments[i].rotation.y = Math.sin(t * (freq * 1.4) - i * 0.72) * 0.22 - steerVisual * 0.12;
      this.scarfSegments[i].rotation.x = Math.cos(t * (freq * 1.1) - i * 0.55) * 0.10 + 0.08;
    }
    this.hatTipPivot.rotation.x = Math.sin(t * freq * 1.5) * 0.14;
    this.lanternPivot.rotation.z = Math.sin(t * freq) * 0.22 + steerVisual * 0.35;
    this.lanternPivot.rotation.x = Math.cos(t * freq) * 0.14;

    // Lantern flame brightness reacts directly to Lantern Heat!
    const lPow = 0.5 + flameNorm * 1.3;
    this.lanternLight.intensity = 3.2 * lPow;
    this.lanternHalo.scale.setScalar(0.65 + flameNorm * 0.7);
    this.fpLanternLight.intensity = 2.6 * lPow;
    this.fpLanternCoreMat.emissiveIntensity = 1.6 + flameNorm * 2.8;

    if (crashProgress > 0) {
      // Dramatic forward snow-tumble wipeout roll!
      this.bodyPivot.position.y = Math.sin(crashProgress * Math.PI) * 0.55;
      this.bodyPivot.rotation.x = -crashProgress * Math.PI * 2.5;
      this.bodyPivot.rotation.z = Math.sin(crashProgress * Math.PI * 3) * 0.7;
      this.leftArm.rotation.x = -0.8;
      this.rightArm.rotation.x = -0.8;
    } else {
      // Grounded suspension compression + deep tuck or carving stance
      const targetScaleY = tucking && !airborne ? 0.84 : THREE.MathUtils.clamp(1.0 + suspY * 0.42, 0.8, 1.08);
      this.bodyPivot.scale.y = THREE.MathUtils.lerp(this.bodyPivot.scale.y, targetScaleY, 0.18);
      this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, suspY, 0.24);
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, -steerVisual * 0.36, 0.16);
      this.bodyPivot.rotation.y = THREE.MathUtils.lerp(this.bodyPivot.rotation.y, drifting ? -steerVisual * 0.42 : 0, 0.14);
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, airborne ? pitch : (tucking ? 0.38 : 0.14), 0.16);

      // Rhythmic double-pole ski-push animation when grounded & accelerating!
      const polePush = airborne ? 0.2 : (tucking ? 0.95 : 0.45 + Math.sin(t * 5.2) * 0.28);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, polePush, 0.16);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, polePush, 0.16);
    }

    // 1st-person GoPro lantern sway & handlebar bob
    this.fpLanternPivot.rotation.z = steerVisual * 0.42 + Math.sin(t * freq) * 0.08;
    this.fpLanternPivot.rotation.x = Math.cos(t * freq * 0.9) * 0.06;
    this.fpRig.position.y = Math.sin(t * freq) * (airborne ? 0.008 : 0.018) + suspY * 0.25;
    this.fpRig.rotation.z = -steerVisual * 0.09;

    this.shieldMesh.visible = shieldActive;
    if (shieldActive) this.shieldMesh.rotation.y = t * 2.8;
  }
}
