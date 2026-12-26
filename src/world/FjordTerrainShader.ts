import * as THREE from 'three';
import type { PBRSet } from '../engine/AssetManager';

export interface FjordShaderUniforms {
  uTime: { value: number };
  uMistColor: { value: THREE.Color };
  uMistDensity: { value: number };
  uSnowMap: { value: THREE.Texture };
  uSnowRough: { value: THREE.Texture };
  uRockMap: { value: THREE.Texture };
  uRockRough: { value: THREE.Texture };
  uTrailMap: { value: THREE.Texture };
  uTrailRough: { value: THREE.Texture };
}

/**
 * Real PBR Triplanar Terrain Shader for the Geirangerfjord DEM:
 * - Triplanar rock projection on steep vertical cliffs (ZERO UV stretching!)
 * - Trail-mask blending from packed gravel ruts (trail_*) into snow drifts (snow_*)
 * - View-friendly diamond snow micro-sparkles on sunlit snow
 * - Exponential valley height-fog filling the deep fjord abyss with sunlit mist
 */
export function createFjordTerrainMaterial(
  snow: PBRSet,
  rock: PBRSet,
  trail: PBRSet
): { material: THREE.MeshStandardMaterial; uniforms: FjordShaderUniforms } {
  const uniforms: FjordShaderUniforms = {
    uTime: { value: 0 },
    uMistColor: { value: new THREE.Color(0xcde2f2) },
    uMistDensity: { value: 0.015 },
    uSnowMap: { value: snow.map },
    uSnowRough: { value: snow.roughnessMap },
    uRockMap: { value: rock.map },
    uRockRough: { value: rock.roughnessMap },
    uTrailMap: { value: trail.map },
    uTrailRough: { value: trail.roughnessMap }
  };

  // Base normalMap provides crisp micro-relief across snow & trail
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: snow.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.86,
    metalness: 0.03
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader =
      `
      attribute float aTrailMask;
      varying vec3 vFjordWorldPos;
      varying vec3 vFjordWorldNormal;
      varying float vTrailMask;
      ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vFjordWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vFjordWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
      vTrailMask = aTrailMask;
      `
    );

    shader.fragmentShader =
      `
      uniform float uTime;
      uniform vec3 uMistColor;
      uniform float uMistDensity;
      uniform sampler2D uSnowMap;
      uniform sampler2D uSnowRough;
      uniform sampler2D uRockMap;
      uniform sampler2D uRockRough;
      uniform sampler2D uTrailMap;
      uniform sampler2D uTrailRough;
      varying vec3 vFjordWorldPos;
      varying vec3 vFjordWorldNormal;
      varying float vTrailMask;
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      // World-space planar UVs for snow & trail (seamless across 2.6km!)
      vec2 uvSnow  = vFjordWorldPos.xz * 0.075;
      vec2 uvTrail = vFjordWorldPos.xz * 0.14;

      vec3 snowCol  = texture2D(uSnowMap, uvSnow).rgb;
      vec3 trailCol = texture2D(uTrailMap, uvTrail).rgb;

      // Triplanar rock projection on steep cliffs — eliminates UV stretching!
      vec3 triW = abs(normalize(vFjordWorldNormal));
      triW = pow(triW, vec3(4.0));
      triW /= max(0.0001, (triW.x + triW.y + triW.z));
      float rScale = 0.042;
      vec3 rockX = texture2D(uRockMap, vFjordWorldPos.zy * rScale).rgb;
      vec3 rockY = texture2D(uRockMap, vFjordWorldPos.xz * rScale).rgb;
      vec3 rockZ = texture2D(uRockMap, vFjordWorldPos.xy * rScale).rgb;
      vec3 rockCol = rockX * triW.x + rockY * triW.y + rockZ * triW.z;

      // Subtle cool-blue granite tinting so cliffs contrast warmly against golden twilight
      rockCol *= vec3(0.76, 0.80, 0.86);

      // Slight frost-blue valley shadow boost on snow
      snowCol = mix(snowCol * vec3(0.92, 0.96, 1.03), vec3(0.97, 0.99, 1.02), 0.18);

      // Organic edge noise for natural trail-to-snow transition
      float eNoise = sin(vFjordWorldPos.x * 0.55 + vFjordWorldPos.z * 0.42) * 0.12
                   + sin(vFjordWorldPos.x * 1.9 - vFjordWorldPos.z * 1.4) * 0.06;
      float trailBlend = smoothstep(0.18, 0.82, vTrailMask + eNoise);

      // Mix trail into snow, keep trail slightly frosty/bright for clean contrast
      vec3 groundCol = mix(snowCol, mix(trailCol * vec3(0.98, 0.95, 0.93), snowCol, 0.24), trailBlend);

      // Cliff rock kicks in cleanly on steep slopes (normal.y < 0.85)
      float slopeRock = smoothstep(0.86, 0.62, vFjordWorldNormal.y);
      // Mix subtle mossy/tundra tint onto mid slopes for rich natural color depth
      vec3 slopeColor = mix(rockCol * vec3(0.72, 0.78, 0.88), vec3(0.30, 0.36, 0.28), smoothstep(0.55, 0.82, vFjordWorldNormal.y) * 0.32);
      // Lower fjord shoreline gets darker wet rock band near water level (y < 18m)
      float wetBand = 1.0 - smoothstep(2.0, 18.0, vFjordWorldPos.y);
      vec3 finalAlbedo = mix(groundCol, slopeColor, slopeRock);
      finalAlbedo = mix(finalAlbedo, rockCol * 0.44, wetBand * 0.85);

      diffuseColor.rgb *= finalAlbedo;
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      float roughnessFactor = roughness;
      float rSnow  = texture2D(uSnowRough, vFjordWorldPos.xz * 0.075).g;
      float rTrail = texture2D(uTrailRough, vFjordWorldPos.xz * 0.14).g;
      float rRock  = texture2D(uRockRough, vFjordWorldPos.xy * 0.042).g;
      float rSlope = smoothstep(0.80, 0.56, vFjordWorldNormal.y);
      float rGround = mix(rSnow, rTrail, smoothstep(0.2, 0.8, vTrailMask));
      float rWet = 1.0 - smoothstep(1.5, 14.0, vFjordWorldPos.y);
      roughnessFactor = mix(mix(rGround, rRock, rSlope), 0.24, rWet * 0.7);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      // Diamond snow micro-sparkles on sunlit snow
      float spArea = (1.0 - smoothstep(0.75, 0.52, vFjordWorldNormal.y)) * (1.0 - vTrailMask * 0.65);
      vec2 spCell = floor(vFjordWorldPos.xz * 6.5);
      float spHash = fract(sin(dot(spCell, vec2(127.1, 311.7))) * 43758.5453);
      float spTw = pow(max(0.0, sin(uTime * 4.2 + spHash * 48.0)), 18.0);
      gl_FragColor.rgb += vec3(1.0, 0.96, 0.90) * step(0.92, spHash) * spTw * spArea * 0.85;

      // Exponential sunlit valley height-fog in the Geirangerfjord abyss below!
      float distCam = length(vFjordWorldPos - cameraPosition);
      float hFog = exp(-max(0.0, vFjordWorldPos.y - 4.0) * uMistDensity);
      float mistFactor = clamp(hFog * smoothstep(25.0, 260.0, distCam) * 0.88, 0.0, 0.86);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, mistFactor);

      #include <dithering_fragment>
      `
    );
  };

  return { material, uniforms };
}
