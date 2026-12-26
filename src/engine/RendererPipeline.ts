import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  KernelSize,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

/**
 * High-end Three.js rendering pipeline:
 * - Dynamic player-following 2048x2048 PCFSoft shadow frustum across 3km+ terrain
 * - N8AOPostPass real-time contact ambient occlusion
 * - True occluded Screen-Space GodRaysEffect (trees & viaducts slice sunbeams!)
 * - Mipmap Bloom + Vignette + ACES Filmic ToneMapping
 */
export class RendererPipeline {
  public renderer: THREE.WebGLRenderer;
  public composer: EffectComposer;
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;
  public fillLight: THREE.DirectionalLight;
  public sunMesh: THREE.Mesh;
  public godRays: GodRaysEffect;
  public n8ao: N8AOPostPass;
  public sunDir: THREE.Vector3;

  private sunShadowOffset: THREE.Vector3;

  constructor(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // Low dramatic polar sun angle cutting across the fjord & sky-viaducts
    this.sunDir = new THREE.Vector3(0.46, 0.27, -0.85).normalize();
    this.sunShadowOffset = this.sunDir.clone().multiplyScalar(85);

    this.hemiLight = new THREE.HemisphereLight(0xaad4ff, 0x3b4d63, 0.92);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe0b2, 2.55);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 220;
    const d = 56;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.04;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool sky bounce fill for cliff shadows
    this.fillLight = new THREE.DirectionalLight(0x7fb8eb, 0.55);
    this.fillLight.position.set(-40, 26, 30);
    scene.add(this.fillLight);

    // Anchored solar disc for occluded GodRaysEffect (un-tonemapped warm glow!)
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(28, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0xfff0cc, fog: false, toneMapped: false })
    );
    scene.add(this.sunMesh);

    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
    this.composer.addPass(new RenderPass(scene, camera));

    this.n8ao = new N8AOPostPass(scene, camera, window.innerWidth, window.innerHeight);
    this.n8ao.configuration.aoRadius = 1.85;
    this.n8ao.configuration.intensity = 1.95;
    this.n8ao.configuration.distanceFalloff = 1.25;
    this.n8ao.configuration.halfRes = true;
    this.composer.addPass(this.n8ao);

    this.godRays = new GodRaysEffect(camera, this.sunMesh, {
      density: 0.95,
      decay: 0.93,
      weight: 0.34,
      exposure: 0.44,
      samples: 45,
      clampMax: 0.90,
      kernelSize: KernelSize.SMALL,
      resolutionScale: 0.5
    });

    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.88,
      intensity: 0.44,
      radius: 0.62
    });

    const vignette = new VignetteEffect({ offset: 0.28, darkness: 0.42 });
    const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.composer.addPass(new EffectPass(camera, this.godRays, bloom, vignette, toneMapping));
  }

  updateAnchors(playerPos: THREE.Vector3, cameraPos: THREE.Vector3): void {
    // Keep shadow frustum crisp around Bram across the entire 2.8km descent
    this.sunLight.target.position.copy(playerPos);
    this.sunLight.position.copy(playerPos).add(this.sunShadowOffset);
    // Keep sun disc at infinite distance relative to camera
    this.sunMesh.position.copy(cameraPos).addScaledVector(this.sunDir, 900);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }

  render(): void {
    this.composer.render();
  }
}
