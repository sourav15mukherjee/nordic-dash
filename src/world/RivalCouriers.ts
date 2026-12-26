import * as THREE from 'three';
import type { DifficultyMode } from '../game/Progression';
import { sampleTrailCrossSection, type TrailSpline } from './TrailSpline';

export interface RivalCourier {
  id: string;
  name: string;
  title: string;
  colorHex: string;
  cloakColor: number;
  mesh: THREE.Group;
  cape: THREE.Mesh;
  beaconSprite: THREE.Mesh;
  s: number;
  lateral: number;
  targetLateral: number;
  speed: number;
  baseSpeed: number;
  uphillSkill: number;
  plungeSkill: number;
  laneBias: number;
  pos: THREE.Vector3;
  overtakenByPlayer: boolean;
  finished: boolean;
}

export interface RivalUpdateResult {
  rank: number;          // 1..4
  drafting: boolean;     // True when Bram is in a rival's slipstream
  overtakenName: string | null;
  overtakenBanter: string | null;
  rivalProgress: { name: string; colorHex: string; progress: number }[];
}

/**
 * 3 Sculpted AI Rival Couriers racing Bram to light the Great Yule Beacon:
 * - Astrid the Ice-Carver (Cobalt): consistent carver, climbs crests smoothly
 * - Torvald the Iron-Sledder (Crimson): blasts down steep plunges, slower uphill
 * - Freya the Frost Courier (Emerald/Gold): Lead Rival taking risky fjord-edge lines
 */
export class RivalCouriers {
  public readonly rivals: RivalCourier[] = [];
  private readonly spline: TrailSpline;

  constructor(scene: THREE.Scene, spline: TrailSpline) {
    this.spline = spline;

    const specs = [
      {
        id: 'astrid',
        name: 'Astrid',
        title: 'Ice-Carver',
        colorHex: '#60b6ff',
        cloakColor: 0x2568a8,
        accentColor: 0xd9ecff,
        startS: 48,
        baseSpeed: 26.8,
        uphillSkill: 1.18,
        plungeSkill: 1.0,
        laneBias: -1.6
      },
      {
        id: 'torvald',
        name: 'Torvald',
        title: 'Iron-Sledder',
        colorHex: '#ff7066',
        cloakColor: 0xa62626,
        accentColor: 0xffcf5c,
        startS: 88,
        baseSpeed: 28.4,
        uphillSkill: 0.88,
        plungeSkill: 1.28,
        laneBias: 0.8
      },
      {
        id: 'freya',
        name: 'Freya',
        title: 'Frost Courier',
        colorHex: '#34e89e',
        cloakColor: 0x157a5b,
        accentColor: 0xffe074,
        startS: 132,
        baseSpeed: 30.2,
        uphillSkill: 1.12,
        plungeSkill: 1.18,
        laneBias: 2.3
      }
    ];

    const furMat = new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.92 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffcaa8, roughness: 0.65 });
    const skiMat = new THREE.MeshStandardMaterial({ color: 0x3b2616, roughness: 0.65 });

    for (const sp of specs) {
      const grp = new THREE.Group();
      const cloakMat = new THREE.MeshStandardMaterial({ color: sp.cloakColor, roughness: 0.78 });
      const accentMat = new THREE.MeshStandardMaterial({
        color: sp.accentColor,
        emissive: sp.accentColor,
        emissiveIntensity: 0.55,
        roughness: 0.35
      });

      // Skis
      const skiGeo = new THREE.BoxGeometry(0.16, 0.06, 2.05);
      const sL = new THREE.Mesh(skiGeo, skiMat); sL.position.set(-0.24, 0.04, 0);
      const sR = new THREE.Mesh(skiGeo, skiMat); sR.position.set(0.24, 0.04, 0);

      // Tunic & shoulders
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 1.05, 12), cloakMat);
      torso.position.y = 0.85; torso.castShadow = true;
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 8, 18), furMat);
      trim.rotation.x = Math.PI / 2; trim.position.y = 0.42;

      // Flowing trail cape
      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.95, 0.08), cloakMat);
      cape.position.set(0, 0.88, 0.42);
      cape.rotation.x = 0.25;

      // Head & Nordic hood
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), skinMat);
      head.position.y = 1.62;
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 12), cloakMat);
      hood.position.set(0, 1.92, 0.08);
      hood.rotation.x = 0.35;

      // Glowing Courier Lantern Beacon above head so player spots rivals clearly from afar!
      const beaconSprite = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), accentMat);
      beaconSprite.position.set(0, 2.75, 0);

      grp.add(sL, sR, torso, trim, cape, head, hood, beaconSprite);
      scene.add(grp);

      this.rivals.push({
        id: sp.id,
        name: sp.name,
        title: sp.title,
        colorHex: sp.colorHex,
        cloakColor: sp.cloakColor,
        mesh: grp,
        cape,
        beaconSprite,
        s: sp.startS,
        lateral: sp.laneBias,
        targetLateral: sp.laneBias,
        speed: sp.baseSpeed,
        baseSpeed: sp.baseSpeed,
        uphillSkill: sp.uphillSkill,
        plungeSkill: sp.plungeSkill,
        laneBias: sp.laneBias,
        pos: new THREE.Vector3(),
        overtakenByPlayer: false,
        finished: false
      });
    }

    this.reset();
  }

  reset(): void {
    const startOffsets = [48, 88, 132];
    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      r.s = startOffsets[i];
      r.lateral = r.laneBias;
      r.targetLateral = r.laneBias;
      r.speed = r.baseSpeed;
      r.overtakenByPlayer = false;
      r.finished = false;
      this.placeRivalMesh(r, 0);
    }
  }

  private placeRivalMesh(r: RivalCourier, elapsed: number): void {
    const f = this.spline.sampleAtArcLength(r.s);
    const localY = f.isViaduct
      ? 0.12
      : (r.lateral / f.halfWidth) * f.bank * 1.4 + sampleTrailCrossSection(r.lateral, f.halfWidth);

    r.pos.set(
      f.pos.x + f.right.x * r.lateral,
      f.pos.y + localY,
      f.pos.z + f.right.z * r.lateral
    );
    r.mesh.position.copy(r.pos);

    const yaw = Math.atan2(-f.tangent.x, -f.tangent.z);
    const bankLean = (r.targetLateral - r.lateral) * 0.14;
    r.mesh.rotation.set(f.grade * 0.45, yaw, THREE.MathUtils.clamp(-bankLean, -0.32, 0.32));

    r.cape.rotation.x = 0.28 + Math.sin(elapsed * 9 + r.s * 0.2) * 0.14 + (r.speed / 45) * 0.25;
    r.beaconSprite.rotation.y = elapsed * 2.8;
    r.beaconSprite.position.y = 2.75 + Math.sin(elapsed * 4.5 + r.s * 0.1) * 0.12;
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerS: number,
    active: boolean,
    difficulty: DifficultyMode = 'story'
  ): RivalUpdateResult {
    let rank = 1;
    let drafting = false;
    let overtakenName: string | null = null;
    let overtakenBanter: string | null = null;
    const total = Math.max(1, this.spline.totalLength);
    const diffMult = difficulty === 'hardcore' ? 1.11 : 1.0;

    const banters: Record<string, string> = {
      astrid: 'Astrid: "Nice carve, dwarf — let’s see if you hold that edge on the Viaducts!"',
      torvald: 'Torvald: "Ha! Wait till the Glacier Plunge — my iron runners eat steep ice!"',
      freya: 'Freya: "Impressive, Bram! Race me through the blizzard for the Solstice Crown!"'
    };

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      if (active && !r.finished) {
        const f = this.spline.sampleAtArcLength(r.s);

        // Slope physics + fair rubber-banding so rivals stay competitive without teleporting
        const slopeFactor = f.grade >= 0 ? f.grade * 26 * r.plungeSkill : f.grade * 22 / r.uphillSkill;
        const deltaS = playerS - r.s;
        let rubber = 0;
        if (deltaS > 80) rubber = difficulty === 'hardcore' ? 6.0 : 4.5;
        else if (deltaS < -160) rubber = difficulty === 'hardcore' ? -1.5 : -3.2;

        const targetSpeed = THREE.MathUtils.clamp(r.baseSpeed * diffMult + slopeFactor + rubber, 16, 46);
        r.speed = THREE.MathUtils.lerp(r.speed, targetSpeed, dt * 1.8);
        r.s = Math.min(total - 18, r.s + r.speed * dt);

        if (r.s >= total - 22) r.finished = true;

        // Organic carving weave across the trail (staying safely inside viaducts & shoulders)
        const maxLat = f.isViaduct ? f.halfWidth - 1.5 : f.halfWidth - 1.6;
        r.targetLateral = THREE.MathUtils.clamp(
          r.laneBias + Math.sin(r.s * 0.022 + i * 2.1) * 2.1,
          -maxLat,
          maxLat
        );
        r.lateral = THREE.MathUtils.lerp(r.lateral, r.targetLateral, dt * 1.9);
      }

      this.placeRivalMesh(r, elapsed);

      if (r.s > playerS) {
        rank++;
        // Slipstream / Draft check when Bram is right behind a rival!
        const gapS = r.s - playerS;
        if (gapS > 2.2 && gapS < 18.0 && playerPos.distanceToSquared(r.pos) < 340) {
          const f = this.spline.sampleAtArcLength(playerS);
          const dx = playerPos.x - r.pos.x;
          const dz = playerPos.z - r.pos.z;
          const latDiff = Math.abs(dx * f.right.x + dz * f.right.z);
          if (latDiff < 2.6) drafting = true;
        }
      } else if (!r.overtakenByPlayer && playerS > r.s + 3) {
        r.overtakenByPlayer = true;
        overtakenName = `${r.name} the ${r.title}`;
        overtakenBanter = banters[r.id] ?? null;
      }
    }

    return {
      rank,
      drafting,
      overtakenName,
      overtakenBanter,
      rivalProgress: this.rivals.map((r) => ({
        name: r.name,
        colorHex: r.colorHex,
        progress: Math.min(1, r.s / total)
      }))
    };
  }
}
