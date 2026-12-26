import * as THREE from 'three';
import { sampleTrailCrossSection, type TrailSpline } from './TrailSpline';

export type RideType = 'none' | 'rocket_sled' | 'reindeer_mount' | 'glider_cloak';

export interface RidePickup {
  type: Exclude<RideType, 'none'>;
  name: string;
  tagline: string;
  colorHex: string;
  duration: number;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  collected: boolean;
}

/**
 * Risk-Reward Terrain-Integrated Nordic Rides (16-18s transformative power-ups):
 * - Iron Rocket Sled (High Risk / Huge Reward): 155 km/h plunge monster, smashes crates/logs, wider turn radius!
 * - Arctic Reindeer Mount (Power & Climbing): Ignores steep uphill drag, +35% jump height, tramples logs!
 * - Nordic Para-Cloak Glider (Vertical Shortcut): Low-gravity glide off crests & kickers over chasms & hazards!
 */
export class RidePickups {
  public readonly pickups: RidePickup[] = [];

  constructor(scene: THREE.Scene, spline: TrailSpline) {
    const specs: {
      s: number;
      lat: number;
      type: Exclude<RideType, 'none'>;
      name: string;
      tagline: string;
      color: number;
      colorHex: string;
      duration: number;
    }[] = [
      {
        s: 215,
        lat: 2.9,
        type: 'reindeer_mount',
        name: 'ARCTIC REINDEER',
        tagline: 'CLIMBS UPHILL & TRAMPLES LOGS!',
        color: 0xffc857,
        colorHex: '#ffc857',
        duration: 18
      },
      {
        s: 620,
        lat: -2.4,
        type: 'glider_cloak',
        name: 'PARA-CLOAK GLIDER',
        tagline: 'SOAR OFF CRESTS & VIADUCTS!',
        color: 0x38e8ff,
        colorHex: '#38e8ff',
        duration: 16
      },
      {
        s: 1180,
        lat: 3.1,
        type: 'rocket_sled',
        name: 'IRON ROCKET SLED',
        tagline: 'BLISTERING SPEED — HEAVY STEER!',
        color: 0xff5a3c,
        colorHex: '#ff5a3c',
        duration: 16
      },
      {
        s: 1680,
        lat: -2.5,
        type: 'reindeer_mount',
        name: 'ARCTIC REINDEER',
        tagline: 'CONQUER THE SUMMIT CLIMB!',
        color: 0xffc857,
        colorHex: '#ffc857',
        duration: 18
      },
      {
        s: 2040,
        lat: 2.8,
        type: 'glider_cloak',
        name: 'PARA-CLOAK GLIDER',
        tagline: 'GLIDE THE BLIZZARD HAIRPINS!',
        color: 0x38e8ff,
        colorHex: '#38e8ff',
        duration: 16
      }
    ];

    for (const sp of specs) {
      if (sp.s > spline.totalLength - 80) continue;
      const f = spline.sampleAtArcLength(sp.s);
      if (f.isViaduct) continue;

      const gy = f.pos.y + (sp.lat / f.halfWidth) * f.bank * 1.4 + sampleTrailCrossSection(sp.lat, f.halfWidth);
      const pos = new THREE.Vector3(f.pos.x + f.right.x * sp.lat, gy + 1.45, f.pos.z + f.right.z * sp.lat);

      const grp = new THREE.Group();
      grp.position.copy(pos);

      // Glowing vertical Nordic rune beacon pillar so pickups stand out cleanly from afar
      const beamMat = new THREE.MeshBasicMaterial({
        color: sp.color,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 7.5, 10, 1, true), beamMat);
      beam.position.y = 2.4;
      grp.add(beam);

      // Spinning outer halo ring
      const ringMat = new THREE.MeshStandardMaterial({
        color: sp.color,
        emissive: sp.color,
        emissiveIntensity: 1.8,
        roughness: 0.25,
        metalness: 0.6
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 10, 24), ringMat);
      grp.add(ring);

      // Distinct floating 3D emblem inside the ring
      if (sp.type === 'rocket_sled') {
        const sled = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 1.2), ringMat);
        grp.add(sled);
      } else if (sp.type === 'reindeer_mount') {
        const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), ringMat);
        grp.add(crest);
      } else {
        const wingL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.55), ringMat);
        wingL.rotation.z = 0.22;
        grp.add(wingL);
      }

      scene.add(grp);
      this.pickups.push({
        type: sp.type,
        name: sp.name,
        tagline: sp.tagline,
        colorHex: sp.colorHex,
        duration: sp.duration,
        mesh: grp,
        pos,
        collected: false
      });
    }
  }

  reset(): void {
    for (const p of this.pickups) {
      p.collected = false;
      p.mesh.visible = true;
    }
  }

  update(elapsed: number, playerPos: THREE.Vector3): RidePickup | null {
    let picked: RidePickup | null = null;
    for (const p of this.pickups) {
      if (p.collected) continue;
      p.mesh.rotation.y = elapsed * 2.2;
      p.mesh.position.y = p.pos.y + Math.sin(elapsed * 3.5 + p.pos.x) * 0.24;

      if (playerPos.distanceToSquared(p.pos) < 11.5) {
        p.collected = true;
        p.mesh.visible = false;
        picked = p;
      }
    }
    return picked;
  }
}

/**
 * Builds the 3 visual ride attachments mounted onto Bram's rig when a ride is active.
 */
export function buildBramRideAttachments(): Record<Exclude<RideType, 'none'>, THREE.Group> {
  // 1. Iron Rocket Sled
  const sled = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x3b444f, metalness: 0.72, roughness: 0.35 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xffc857, metalness: 0.85, roughness: 0.25 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xff8c38, emissive: 0xff5a1c, emissiveIntensity: 3.5 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.32, 2.35), ironMat);
  hull.position.set(0, 0.26, -0.05); hull.castShadow = true;
  const prow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.85, 4), brassMat);
  prow.rotation.x = -Math.PI / 2; prow.rotation.y = Math.PI / 4; prow.position.set(0, 0.30, -1.52);
  const thrL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.65, 10), ironMat);
  thrL.rotation.x = Math.PI / 2; thrL.position.set(-0.34, 0.34, 1.25);
  const thrR = thrL.clone(); thrR.position.x = 0.34;
  const flL = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.68, 8), glowMat);
  flL.rotation.x = Math.PI / 2; flL.position.set(-0.34, 0.34, 1.85);
  const flR = flL.clone(); flR.position.x = 0.34;
  sled.add(hull, prow, thrL, thrR, flL, flR);
  sled.visible = false;

  // 2. Arctic Reindeer Mount
  const mount = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: 0x7a5c47, roughness: 0.86 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xede5d8, roughness: 0.9 });
  const antMat = new THREE.MeshStandardMaterial({ color: 0xd8c7a8, roughness: 0.68 });
  const rBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.15, 8, 14), coatMat);
  rBody.rotation.x = Math.PI / 2; rBody.position.set(0, 0.82, -0.15); rBody.castShadow = true;
  const rNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.8, 10), creamMat);
  rNeck.position.set(0, 1.32, -0.88); rNeck.rotation.x = 0.45;
  const rHead = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.54), coatMat);
  rHead.position.set(0, 1.66, -1.16);
  const aL = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.85, 6), antMat);
  aL.position.set(-0.26, 2.04, -1.08); aL.rotation.set(-0.2, 0, 0.44);
  const aR = aL.clone(); aR.position.x = 0.26; aR.rotation.z = -0.44;
  mount.add(rBody, rNeck, rHead, aL, aR);
  mount.visible = false;

  // 3. Nordic Para-Cloak Glider Wings
  const glider = new THREE.Group();
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xc92a34,
    emissive: 0x551218,
    emissiveIntensity: 0.4,
    roughness: 0.65,
    side: THREE.DoubleSide
  });
  const sparMat = new THREE.MeshStandardMaterial({ color: 0xffd25a, metalness: 0.75, roughness: 0.3 });
  const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 1.15), sailMat);
  wing.position.set(0, 1.95, 0.18);
  wing.rotation.x = 0.12;
  const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.55, 8), sparMat);
  spar.rotation.z = Math.PI / 2; spar.position.set(0, 1.96, -0.35);
  glider.add(wing, spar);
  glider.visible = false;

  return {
    rocket_sled: sled,
    reindeer_mount: mount,
    glider_cloak: glider
  };
}
