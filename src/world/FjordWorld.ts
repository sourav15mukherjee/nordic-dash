import * as THREE from 'three';
import { AssetManager, type DEMData, type LoadedAssets } from '../engine/AssetManager';
import { createFjordTerrainMaterial, type FjordShaderUniforms } from './FjordTerrainShader';
import { buildFjordFoliageAndProps, type WorldProps } from './FjordFoliage';
import { TrailSpline, WORLD_HALF, WORLD_SIZE } from './TrailSpline';
import { buildViaductMegastructures, type ViaductData } from './ViaductMegastructures';

export interface SurfaceSample {
  height: number;
  normal: THREE.Vector3;
  isViaduct: boolean;
  onTrail: boolean;
  cliffDist: number; // distance from drop-off edge (smaller = closer to sheer chasm!)
  nearestFrameIndex: number;
  lateral: number;
}

/**
 * Orchestrates the entire real-world Geirangerfjord DEM terrain:
 * - Sculpted 360x360 DEM mesh with drivable cliffside singletrack + sheer fjord drop-off
 * - Open-chasm valley depressions beneath all 3 Dwarven Sky-Viaduct spans
 * - Reflective fjord water with drifting ice floes
 * - HDRI polar sky + shimmering Aurora Borealis overhead
 */
export class FjordWorld {
  public readonly spline = new TrailSpline();
  public readonly terrainUniforms: FjordShaderUniforms;
  public readonly viaducts: ViaductData;
  public readonly props: WorldProps;
  public readonly skyUniforms = {
    uTime: { value: 0 },
    uAuroraBoost: { value: 1.0 }
  };

  private readonly gridRes = 320;
  private readonly heightGrid: Float32Array;
  private waterMesh: THREE.Mesh;
  private skyMesh: THREE.Mesh;

  constructor(scene: THREE.Scene, assets: LoadedAssets) {
    // 1. Atmospheric Polar Twilight + Aurora Borealis Sky Dome
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `varying vec3 vPos; void main() { vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime;
        uniform float uAuroraBoost;
        varying vec3 vPos;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          float h = clamp(vPos.y, 0.0, 1.0);
          vec3 colHorizon = vec3(0.84, 0.67, 0.56);
          vec3 colMid     = vec3(0.24, 0.36, 0.52);
          vec3 colTop     = vec3(0.05, 0.11, 0.24);
          vec3 col = mix(colHorizon, colMid, smoothstep(0.0, 0.26, h));
          col = mix(col, colTop, smoothstep(0.22, 0.80, h));

          // Low golden polar sun scattering glow
          vec3 sunDir = normalize(vec3(0.46, 0.27, -0.85));
          float sd = max(0.0, dot(vPos, sunDir));
          col += vec3(1.0, 0.80, 0.54) * pow(sd, 10.0) * 0.72;
          col += vec3(1.0, 0.96, 0.88) * pow(sd, 140.0) * 1.4;

          // Twinkling arctic stars
          vec2 starUV = floor(vPos.xz / (vPos.y + 0.18) * 95.0);
          float st = step(0.995, hash(starUV));
          col += vec3(0.92, 0.96, 1.0) * st * (0.55 + 0.45 * sin(uTime * 2.5 + hash(starUV) * 40.0)) * smoothstep(0.2, 0.55, h);

          // Shimmering Emerald-Cyan-Violet Aurora Borealis curtains!
          float mask = smoothstep(-0.05, -0.78, vPos.z) * smoothstep(0.14, 0.34, h) * smoothstep(0.9, 0.4, h);
          float w1 = sin(vPos.x * 4.5 + uTime * 0.32 + sin(vPos.x * 2.0 - uTime * 0.2) * 1.3);
          float r1 = exp(-pow((h - 0.42 - w1 * 0.08) * 10.5, 2.0));
          float w2 = cos(vPos.x * 3.4 - uTime * 0.26 + sin(vPos.z * 2.8 + uTime * 0.18));
          float r2 = exp(-pow((h - 0.54 - w2 * 0.07) * 12.0, 2.0));
          vec3 a1 = mix(vec3(0.14, 0.98, 0.65), vec3(0.22, 0.85, 1.0), clamp(h * 1.5, 0.0, 1.0));
          vec3 a2 = mix(vec3(0.26, 0.82, 1.0), vec3(0.72, 0.36, 1.0), clamp((h - 0.28) * 2.0, 0.0, 1.0));
          col += a1 * r1 * mask * 0.78 * uAuroraBoost;
          col += a2 * r2 * mask * 0.48 * uAuroraBoost;

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(2200, 36, 20), skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // 2. Sculpt Real Geirangerfjord DEM Height Grid + Corridor Grading
    const res = this.gridRes;
    this.heightGrid = new Float32Array(res * res);
    const trailMask = new Float32Array(res * res);
    const dem: DEMData = assets.dem;
    const demSpan = Math.max(100, dem.maxH - dem.minH);

    // Pre-build coarse grid lookup for fast corridor carving
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, res - 1, res - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      const u = (wx + WORLD_HALF) / WORLD_SIZE;
      const v = (wz + WORLD_HALF) / WORLD_SIZE;

      // Normalized real Geirangerfjord elevation mapped to dramatic 0..380m scale
      const raw = AssetManager.sampleDEMBilinear(dem, u, v);
      const norm = Math.max(0, (raw - dem.minH) / demSpan);
      let h = Math.pow(norm, 1.15) * 340 - 18;

      // Nearest trail spline frame for seamless corridor grading
      const near = this.spline.findNearest(wx, wz);
      const f = near.frame;
      const absLat = Math.abs(near.lateral);
      const sideSign = near.lateral >= 0 ? 1 : -1;
      const isCliffSide = sideSign === f.cliffSide;

      // Organic multi-octave noise so shoulders & cliffs never form flat ramps or sawtooth edges
      const crag = Math.sin(wx * 0.045 + wz * 0.038) * 14.0
                 + Math.sin(wx * 0.12 - wz * 0.095) * 6.5
                 + Math.cos(wx * 0.28 + wz * 0.24) * 2.8;

      if (f.isViaduct) {
        // Carve dramatic deep fjord gorge beneath every Sky-Viaduct!
        const gorgeDepth = Math.min(h, f.pos.y - 125) + crag * 0.65;
        const gorgeBlend = 1 - THREE.MathUtils.smoothstep(absLat, 18, 145);
        h = THREE.MathUtils.lerp(h, Math.max(-8, gorgeDepth), gorgeBlend);
        trailMask[i] = 0;
      } else {
        // Within drivable singletrack -> exact smooth spline height
        const roadBlend = 1 - THREE.MathUtils.smoothstep(absLat, f.halfWidth + 0.5, f.halfWidth + 4.5);
        let desiredY = f.pos.y;
        if (absLat <= f.halfWidth) {
          const bankLift = (near.lateral / f.halfWidth) * f.bank * 1.4;
          desiredY += bankLift;
          trailMask[i] = 1 - THREE.MathUtils.smoothstep(absLat, f.halfWidth * 0.52, f.halfWidth + 0.5);
        } else {
          trailMask[i] = 0;
        }

        if (absLat <= f.halfWidth + 3.0) {
          h = THREE.MathUtils.lerp(h, desiredY, roadBlend);
        } else if (isCliffSide) {
          // Organic rocky Geirangerfjord chasm drop-off (wider transition = zero sawtooth wall!)
          const jitterLat = Math.max(0, absLat + crag * 0.22);
          const dropT = THREE.MathUtils.smoothstep(jitterLat, f.halfWidth + 4.5, f.halfWidth + 95);
          const chasmFloor = Math.max(-10, f.pos.y - 175) + crag * 0.85;
          h = THREE.MathUtils.lerp(desiredY - 1.0, Math.min(h * 0.45, chasmFloor), dropT);
        } else {
          // Blend organically into the real Geirangerfjord DEM mountain peaks (no flat ramp wall!)
          const riseT = THREE.MathUtils.smoothstep(absLat, f.halfWidth + 4.0, f.halfWidth + 68);
          const naturalMountain = Math.max(f.pos.y + 8 + crag * 1.1, h + 18 + crag * 0.9);
          h = THREE.MathUtils.lerp(desiredY, naturalMountain, riseT);
        }
      }

      pos.setY(i, h);
      this.heightGrid[i] = h;
    }

    geo.setAttribute('aTrailMask', new THREE.BufferAttribute(trailMask, 1));
    geo.computeVertexNormals();

    const { material: terrainMat, uniforms: terrainUniforms } = createFjordTerrainMaterial(
      assets.pbr.snow,
      assets.pbr.rock,
      assets.pbr.trail
    );
    this.terrainUniforms = terrainUniforms;

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = true;
    scene.add(terrainMesh);

    // 3. Reflective Geirangerfjord Water Plane + Drifting Ice Floes
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0b3954,
      normalMap: assets.pbr.snow.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.14,
      metalness: 0.65
    });
    this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE * 1.4, WORLD_SIZE * 1.4), waterMat);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.y = 4.0;
    this.waterMesh.receiveShadow = true;
    scene.add(this.waterMesh);

    // 4. Build Dwarven Sky-Viaducts, Vista Megastructures & Great Yule Beacon
    this.viaducts = buildViaductMegastructures(scene, this.spline, assets.pbr.stone, assets.pbr.wood);

    // 5. Build 22,000+ GPU Grass Blades, 1,400+ Alpha-Cutout Pine Trees, Boulders, Ramps & Bells
    this.props = buildFjordFoliageAndProps(
      scene,
      this.spline,
      (x, z) => this.sampleTerrainHeight(x, z),
      assets.pbr.rock,
      assets.pbr.wood
    );
  }

  /** Bilinear height query on the sculpted DEM height grid */
  sampleTerrainHeight(wx: number, wz: number): number {
    const res = this.gridRes;
    const u = Math.max(0, Math.min(1, (wx + WORLD_HALF) / WORLD_SIZE)) * (res - 1);
    const v = Math.max(0, Math.min(1, (wz + WORLD_HALF) / WORLD_SIZE)) * (res - 1);
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const x1 = Math.min(res - 1, x0 + 1);
    const y1 = Math.min(res - 1, y0 + 1);
    const fx = u - x0;
    const fy = v - y0;

    const h00 = this.heightGrid[y0 * res + x0];
    const h10 = this.heightGrid[y0 * res + x1];
    const h01 = this.heightGrid[y1 * res + x0];
    const h11 = this.heightGrid[y1 * res + x1];
    return (h00 + (h10 - h00) * fx) * (1 - fy) + (h01 + (h11 - h01) * fx) * fy;
  }

  /** Unified physics surface query (combines DEM terrain + Sky-Viaduct decks!) */
  sampleSurface(wx: number, wz: number, hintIdx = -1): SurfaceSample {
    const near = this.spline.findNearest(wx, wz, hintIdx);
    const f = near.frame;
    const absLat = Math.abs(near.lateral);

    if (f.isViaduct && absLat <= f.halfWidth + 0.72) {
      return {
        height: f.pos.y,
        normal: f.normal.clone(),
        isViaduct: true,
        onTrail: true,
        cliffDist: f.halfWidth + 0.72 - absLat,
        nearestFrameIndex: f.index,
        lateral: near.lateral
      };
    }

    // Finite-difference DEM normal
    const eps = 1.2;
    const hL = this.sampleTerrainHeight(wx - eps, wz);
    const hR = this.sampleTerrainHeight(wx + eps, wz);
    const hD = this.sampleTerrainHeight(wx, wz - eps);
    const hU = this.sampleTerrainHeight(wx, wz + eps);
    const normal = new THREE.Vector3(hL - hR, eps * 2, hD - hU).normalize();
    const h = this.sampleTerrainHeight(wx, wz);

    // Distance to sheer cliff edge on the drop-off side
    const onCliffSide = (near.lateral >= 0 ? 1 : -1) === f.cliffSide;
    const cliffDist = onCliffSide ? Math.max(0, f.halfWidth + 0.85 - absLat) : 99;

    return {
      height: h,
      normal,
      isViaduct: false,
      onTrail: absLat <= f.halfWidth + 0.85,
      cliffDist,
      nearestFrameIndex: f.index,
      lateral: near.lateral
    };
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3, auroraBoost = 1.0): void {
    this.skyMesh.position.copy(playerPos); // Never clip sky dome at any distance!
    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uAuroraBoost.value = auroraBoost;
    this.terrainUniforms.uTime.value = elapsed;
    this.props.grassUniforms.uTime.value = elapsed;
    this.props.grassUniforms.uPlayerPos.value.copy(playerPos);

    // Subtle fjord water shimmer
    const wm = this.waterMesh.material as THREE.MeshStandardMaterial;
    if (wm.normalMap) {
      wm.normalMap.offset.x += dt * 0.015;
      wm.normalMap.offset.y += dt * 0.01;
    }

    // Flutter viaduct banners & flicker braziers
    for (let i = 0; i < this.viaducts.flags.length; i++) {
      this.viaducts.flags[i].rotation.x = Math.sin(elapsed * 4.5 + i * 1.1) * 0.16;
    }
    for (let i = 0; i < this.viaducts.brazierFlames.length; i++) {
      const fl = this.viaducts.brazierFlames[i];
      const sc = 0.88 + Math.sin(elapsed * 12 + i * 2.1) * 0.16;
      fl.scale.set(sc, sc * 1.18, sc);
    }

    // Spin beacon fire
    this.viaducts.beaconFire.rotation.y += dt * 1.6;
  }
}
