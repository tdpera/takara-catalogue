// The virtual photo studio: image-based lighting from a softbox room, polished gold with baked
// directional occlusion (so crevices and the inside of a band don't glow), ray-traced faceted
// stones (internal reflections + dispersion), a soft contact shadow and a camera that frames the
// piece. Everything renders into HDR targets and is composited in one pass over the backdrop
// (studio sweep or pure white) with a neutral tone curve and a faint bloom.
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { fibonacci } from "./geom.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// Gold colours (linear reflectance at normal incidence), by karat.
export const GOLD = {
  24: [1.0, 0.685, 0.25],
  22: [1.0, 0.715, 0.3],
  21: [1.0, 0.73, 0.335],
  18: [0.985, 0.75, 0.4],
};

const AO_N = 64, AO_COLS = 8, AO_TILE = 384;

// ------------------------------------------------------------------ shaders

const AO_PARS = /* glsl */ `
varying vec3 vAoWorld;
uniform sampler2D aoAtlas;
uniform vec3 aoDir[${AO_N}];
uniform vec3 aoRight[${AO_N}];
uniform vec3 aoUp[${AO_N}];
uniform vec3 aoCenter;
uniform float aoRadius, aoBias, aoNormalOffset, aoStrength, aoInter, aoFloorH, aoTexel;
vec2 aoVisibility(vec3 p, vec3 n, vec3 r) {
  vec3 q = p + n * aoNormalOffset - aoCenter;
  float sw = 0.0, sv = 0.0, rw = 0.0, rv = 0.0;
  vec2 o1 = vec2(aoTexel, aoTexel * 0.35) / ${AO_COLS}.0;
  vec2 o2 = vec2(-aoTexel * 0.35, aoTexel) / ${AO_COLS}.0;
  for (int i = 0; i < ${AO_N}; i++) {
    vec3 d = aoDir[i];
    float w = max(dot(n, d), 0.0);
    float c = max(dot(r, d), 0.0);
    float wr = c * c; wr *= wr; wr *= wr;
    if (w + wr <= 0.0005) continue;
    vec2 uv = vec2(dot(q, aoRight[i]), dot(q, aoUp[i])) / (2.0 * aoRadius) + 0.5;
    uv = clamp(uv, vec2(2.0 * aoTexel), vec2(1.0 - 2.0 * aoTexel));
    vec2 cell = vec2(mod(float(i), ${AO_COLS}.0), floor(float(i) / ${AO_COLS}.0));
    vec2 auv = (cell + uv) / ${AO_COLS}.0;
    float h = dot(q, d) + aoRadius;
    float vis = smoothstep(texture2D(aoAtlas, auv + o1).r - aoBias * 2.5, texture2D(aoAtlas, auv + o1).r - aoBias * 0.5, h)
              + smoothstep(texture2D(aoAtlas, auv - o1).r - aoBias * 2.5, texture2D(aoAtlas, auv - o1).r - aoBias * 0.5, h)
              + smoothstep(texture2D(aoAtlas, auv + o2).r - aoBias * 2.5, texture2D(aoAtlas, auv + o2).r - aoBias * 0.5, h)
              + smoothstep(texture2D(aoAtlas, auv - o2).r - aoBias * 2.5, texture2D(aoAtlas, auv - o2).r - aoBias * 0.5, h);
    vis *= 0.25;
    sw += w; sv += w * vis; rw += wr; rv += wr * vis;
  }
  return vec2(sw > 0.0 ? sv / sw : 1.0, rw > 0.0 ? rv / rw : 1.0);
}
`;

const AO_FRAG = /* glsl */ `
{
  vec3 wN = normalize(inverseTransformDirection(normal, viewMatrix));
  vec3 wV = normalize(cameraPosition - vAoWorld);
  vec3 wR = reflect(-wV, wN);
  vec2 vis = aoVisibility(vAoWorld, wN, wR);
  float ao = mix(1.0, vis.x, aoStrength);
  float vr = mix(1.0, vis.y, aoStrength);
  // The floor right under the piece is in its shadow: what looks down at it sees less light.
  float h = max(vAoWorld.y, 0.0);
  ao *= 1.0 - 0.55 * exp(-h / aoFloorH) * max(0.0, -wN.y);
  if (wR.y < 0.0) vr *= 1.0 - 0.65 * exp(-(h / max(-wR.y, 0.05)) / aoFloorH);
  reflectedLight.indirectDiffuse *= ao;
  // Where the reflection meets the piece itself it sees gold lit by gold: deeper and warmer.
  vec3 inter = material.specularColor * material.specularColor * aoInter;
  reflectedLight.indirectSpecular *= mix(inter, vec3(1.0), vr) * mix(1.0, ao, 0.25);
}
`;

const WORLD_VERT = /* glsl */ `
vec4 wpos() {
  vec4 w = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
  return modelMatrix * w;
}
`;

function gemShader(nPlanes) {
  return {
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      varying vec3 vCamLocal;
      varying vec3 vX; varying vec3 vY; varying vec3 vZ;
      varying float vScale;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vLocal = position;
        vCamLocal = (inverse(m) * vec4(cameraPosition, 1.0)).xyz;
        vScale = length(m[0].xyz);
        vX = m[0].xyz / vScale; vY = m[1].xyz / vScale; vZ = m[2].xyz / vScale;
        gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #define NP ${nPlanes}
      uniform vec4 planes[NP];
      uniform samplerCube envCube;
      uniform mat3 envRot;
      uniform vec3 ior3;
      uniform vec3 absorb;
      uniform float envIntensity;
      uniform vec3 belowTint;
      uniform float facetJitter;
      varying vec3 vLocal;
      varying vec3 vCamLocal;
      varying vec3 vX; varying vec3 vY; varying vec3 vZ;
      varying float vScale;

      vec3 toWorld(vec3 d) { return normalize(d.x * vX + d.y * vY + d.z * vZ); }
      vec3 env(vec3 dLocal) {
        vec3 w = toWorld(dLocal);
        vec3 c = textureCube(envCube, envRot * w).rgb * envIntensity;
        // Below the stone is its gold setting, not the bright floor.
        float b = smoothstep(-0.05, -0.55, w.y);
        return mix(c, c * belowTint, b);
      }
      float fresnel(float cosi, float etai, float etat) {
        float sint = etai / etat * sqrt(max(0.0, 1.0 - cosi * cosi));
        if (sint >= 1.0) return 1.0;
        float cost = sqrt(max(0.0, 1.0 - sint * sint));
        cosi = abs(cosi);
        float rs = (etat * cosi - etai * cost) / (etat * cosi + etai * cost);
        float rp = (etai * cosi - etat * cost) / (etai * cosi + etat * cost);
        return 0.5 * (rs * rs + rp * rp);
      }
      void main() {
        vec3 p = vLocal;
        vec3 d = normalize(p - vCamLocal);
        // The facet this pixel lies on.
        float best = -1e9; vec3 n = vec3(0.0, 1.0, 0.0);
        for (int i = 0; i < NP; i++) {
          float s = dot(p, planes[i].xyz) - planes[i].w;
          if (s > best) { best = s; n = planes[i].xyz; }
        }
        float eta = ior3.g;
        float cosi = -dot(d, n);
        float Fr = fresnel(cosi, 1.0, eta);
        vec3 col = Fr * env(reflect(d, n));
        vec3 dir = refract(d, n, 1.0 / eta);
        vec3 thr = vec3(1.0 - Fr);
        vec3 pos = p;
        for (int b = 0; b < 7; b++) {
          float tmin = 1e9; vec3 nn = vec3(0.0, 1.0, 0.0);
          for (int i = 0; i < NP; i++) {
            float dn = dot(dir, planes[i].xyz);
            if (dn > 1e-5) {
              float t = (planes[i].w - dot(pos, planes[i].xyz)) / dn;
              if (t < tmin) { tmin = t; nn = planes[i].xyz; }
            }
          }
          if (tmin > 1e8) break;
          pos += dir * tmin;
          thr *= exp(-absorb * tmin * vScale);
          float ci = dot(dir, nn);
          float Ft = fresnel(ci, eta, 1.0);
          if (Ft < 1.0) {
            // Leaves the stone: each colour bends by its own index (fire).
            vec3 outR = refract(dir, -nn, ior3.r);
            vec3 outG = refract(dir, -nn, ior3.g);
            vec3 outB = refract(dir, -nn, ior3.b);
            vec3 e = vec3(
              dot(outR, outR) > 0.0 ? env(outR).r : 0.0,
              env(outG).g,
              dot(outB, outB) > 0.0 ? env(outB).b : 0.0);
            col += thr * (1.0 - Ft) * e;
            thr *= Ft;
          }
          dir = reflect(dir, nn);
        }
        col += thr * env(dir) * 0.6;
        gl_FragColor = vec4(col, 1.0);
      }`,
  };
}

const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tex; uniform vec2 step; varying vec2 vUv;
void main() {
  vec4 s = texture2D(tex, vUv) * 0.1964825501511404;
  s += (texture2D(tex, vUv + step * 1.411764705882353) + texture2D(tex, vUv - step * 1.411764705882353)) * 0.2969069646728344;
  s += (texture2D(tex, vUv + step * 3.2941176470588234) + texture2D(tex, vUv - step * 3.2941176470588234)) * 0.09447039785044732;
  s += (texture2D(tex, vUv + step * 5.176470588235294) + texture2D(tex, vUv - step * 5.176470588235294)) * 0.010381362401148057;
  gl_FragColor = s;
}`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tPiece, tShadow, tBloom;
uniform int mode;
uniform float exposure, shadowStrength, bloomStrength, seed;
uniform vec3 bgTop, bgBottom, bgCentre;
uniform vec2 bgPool;
varying vec2 vUv;
vec3 neutral(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSRGB(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
void main() {
  vec4 pc = texture2D(tPiece, vUv);
  float A = clamp(pc.a, 0.0, 1.0);
  vec3 col = A > 0.0001 ? pc.rgb / A : vec3(0.0);
  col = neutral(max(col, 0.0) * exposure);
  vec3 bg;
  if (mode == 1) bg = vec3(1.0);
  else {
    // Seamless sweep: a soft pool of light behind the piece, falling off to warm grey.
    vec3 grad = mix(bgBottom, bgTop, smoothstep(0.0, 1.0, vUv.y));
    float pool = exp(-pow(length((vUv - vec2(0.5, bgPool.x)) * vec2(1.0, 1.25)) / bgPool.y, 2.0));
    bg = toLinear(mix(grad, bgCentre, pool));
  }
  float s = texture2D(tShadow, vUv).r * shadowStrength;
  bg *= 1.0 - s;
  vec3 o = col * A + bg * (1.0 - A);
  o += texture2D(tBloom, vUv).rgb * bloomStrength * exposure;
  o = toSRGB(o);
  o += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(o, 1.0);
}`;

// ------------------------------------------------------------------ the studio

export class Studio {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, alpha: false, powerPreference: "high-performance" }));
    r.setPixelRatio(1);
    r.autoClear = false;
    r.toneMapping = THREE.NoToneMapping;
    this.quad = new FullScreenQuad(null);
    this.buildEnvironment();
    this.aoUniforms = {
      aoAtlas: { value: null },
      aoDir: { value: [] },
      aoRight: { value: [] },
      aoUp: { value: [] },
      aoCenter: { value: V() },
      aoRadius: { value: 1 },
      aoBias: { value: 0.01 },
      aoNormalOffset: { value: 0.01 },
      aoStrength: { value: 1 },
      aoInter: { value: 0.55 },
      aoFloorH: { value: 0.2 },
      aoTexel: { value: 1 / AO_TILE },
    };
    this.envRot = { value: new THREE.Matrix3() };
    this.gemMaterials = [];
    this.golds = {};
  }

  // A dark studio with big softboxes: long bright reflections on the metal, dark gaps between
  // them for contrast, a bright sweep floor below.
  buildEnvironment() {
    const env = new THREE.Scene();
    const room = new THREE.SphereGeometry(100, 128, 64);
    const col = [];
    const p = room.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / 100, y = p.getY(i) / 100, z = p.getZ(i) / 100;
      let c;
      if (y < -0.02) c = 0.62 + 0.1 * Math.min(1, -y * 3); // the sweep under the piece
      else {
        // A light tent: soft grey walls, a big diffusion panel overhead (what flat-lying
        // pieces reflect), black cards for the dark lines that give polished metal its shape.
        const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
        c = 0.13 + 0.14 * Math.max(0, 1 - y * 2.4) + 0.04 * Math.max(0, z) + 1.05 * sm(0.42, 0.9, y);
        const az = Math.atan2(x, z);
        const band = (a0, w) => Math.exp(-((((az - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) ** 2) / (w * w));
        c *= 1 - 0.92 * band(2.4, 0.3) * Math.max(0, 1 - Math.abs(y - 0.22) * 2.2);
        c *= 1 - 0.9 * band(-2.1, 0.28) * Math.max(0, 1 - Math.abs(y - 0.25) * 2.2);
        c *= 1 - 0.85 * band(0.8, 0.16) * Math.max(0, 1 - Math.abs(y - 0.15) * 2.8);
        c *= 1 - 0.8 * band(-0.9, 0.12) * Math.max(0, 1 - Math.abs(y - 0.1) * 2.8);
        c *= 1 - 0.75 * Math.exp(-((y - 0.4) ** 2) / 0.003); // dark seam below the panel
        // Two dark strips across the panel, so tops of flat pieces aren't one flat glare.
        c *= 1 - 0.7 * Math.exp(-((x * 0.9 + z * 0.45 + 0.18) ** 2) / 0.004) * sm(0.45, 0.6, y);
        c *= 1 - 0.6 * Math.exp(-((x * 0.4 - z * 0.9 - 0.3) ** 2) / 0.003) * sm(0.45, 0.6, y);
      }
      const warm = y < 0 ? [1.0, 0.965, 0.92] : [1, 0.985, 0.97];
      col.push(c * warm[0], c * warm[1], c * warm[2]);
    }
    room.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const roomMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
    env.add(new THREE.Mesh(room, roomMat));

    const soft = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d");
      const img = g.createImageData(256, 256);
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) {
          const u = Math.abs(x / 255 - 0.5) * 2, v = Math.abs(y / 255 - 0.5) * 2;
          const e = Math.min(1, (1 - Math.max(u, v)) / 0.1);
          const k = Math.max(0, e) ** 1.3 * (0.82 + 0.18 * (1 - u * u) * (1 - v * v));
          const o = (y * 256 + x) * 4;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(k * 255);
          img.data[o + 3] = 255;
        }
      g.putImageData(img, 0, 0);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.NoColorSpace;
      return t;
    })();
    const box = (w, h, pos, intensity, tint = [1, 1, 1]) => {
      const m = new THREE.MeshBasicMaterial({ map: soft, side: THREE.DoubleSide });
      m.color.setRGB(intensity * tint[0], intensity * tint[1], intensity * tint[2], THREE.LinearSRGBColorSpace);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      mesh.position.set(...pos);
      mesh.lookAt(0, 0, 0);
      env.add(mesh);
      return mesh;
    };
    // Overhead (big, soft), key strip left, fill strip right, two rims behind, a low card in front.
    const overhead = box(56, 40, [0, 60, 8], 1.6);
    box(22, 70, [-50, 20, 26], 6.0, [1, 0.99, 0.97]);
    box(20, 66, [52, 16, 10], 4.0, [0.98, 0.99, 1]);
    const rims = [box(34, 60, [-30, 18, -46], 3.2), box(34, 60, [34, 18, -44], 2.6)];
    box(64, 12, [0, 7, 56], 1.8, [1, 0.98, 0.95]);
    // Small hard lights: the sparkle in stones and the brightest points on the metal.
    const spot = (pos, s, intensity) => {
      const m = new THREE.MeshBasicMaterial();
      m.color.setScalar(intensity);
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(s, 32), m);
      mesh.position.set(...pos);
      mesh.lookAt(0, 0, 0);
      env.add(mesh);
    };
    spot([-22, 48, 30], 3.0, 24);
    spot([30, 40, 24], 2.2, 16);
    spot([6, 30, 52], 1.5, 10);
    spot([-8, 20, -55], 2.0, 12);

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.pmrem = pm.fromScene(env, 0, 0.1, 500, { size: 512 }).texture;
    pm.dispose();
    // Stones see a darker room (as in diamond photography): crisp black and white facets.
    roomMat.color.setScalar(0.22);
    const oc = overhead.material.color.clone();
    overhead.material.color.multiplyScalar(0.4);
    for (const r of rims) r.material.color.multiplyScalar(0.55);
    const cubeRT = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cc = new THREE.CubeCamera(0.1, 500, cubeRT);
    cc.update(this.renderer, env);
    roomMat.color.setScalar(1);
    overhead.material.color.copy(oc);
    for (const r of rims) r.material.color.multiplyScalar(1 / 0.55);
    this.envCube = cubeRT.texture;
    this.envScene = env;
  }

  /** Polished gold of a karat. tint multiplies the colour (e.g. antique finish). Textured ones aren't shared. */
  gold(karat, { roughness = 0.09, tint = [1, 1, 1], ...extra } = {}) {
    const textured = Object.values(extra).some((v) => v && v.isTexture);
    const key = `${karat}:${roughness}:${tint}`;
    if (!textured && this.golds[key]) return this.golds[key];
    const c = GOLD[karat] ?? GOLD[22];
    const m = new THREE.MeshPhysicalMaterial({ metalness: 1, roughness, ...extra });
    m.color.setRGB(c[0] * tint[0], c[1] * tint[1], c[2] * tint[2], THREE.LinearSRGBColorSpace);
    m.envMapIntensity = 1;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.aoUniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vAoWorld;")
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          { vec4 aw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            aw = instanceMatrix * aw;
          #endif
            vAoWorld = (modelMatrix * aw).xyz; }`,
        );
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + AO_PARS).replace("#include <aomap_fragment>", AO_FRAG);
    };
    m.customProgramCacheKey = () => "gold-ao-v1";
    if (!textured) this.golds[key] = m;
    return m;
  }

  /** A faceted stone material for a cut ({ planes }). kind: diamond | ruby | emerald. */
  gem(cut, kind = "diamond", karat = 22) {
    const sh = gemShader(cut.planes.length);
    const gc = GOLD[karat] ?? GOLD[22];
    const spec = {
      diamond: { ior: [2.407, 2.418, 2.437], absorb: [0, 0, 0], intensity: 1.15 },
      ruby: { ior: [1.757, 1.762, 1.770], absorb: [0.35, 7.0, 5.0], intensity: 1.15 },
      emerald: { ior: [1.565, 1.57, 1.578], absorb: [5.0, 0.4, 2.8], intensity: 1.1 },
    }[kind];
    const m = new THREE.ShaderMaterial({
      ...sh,
      uniforms: {
        planes: { value: cut.planes.map((q) => new THREE.Vector4(...q)) },
        envCube: { value: this.envCube },
        envRot: this.envRot,
        ior3: { value: V(...spec.ior) },
        absorb: { value: V(...spec.absorb) },
        envIntensity: { value: spec.intensity },
        belowTint: { value: V(gc[0] * 0.55, gc[1] * 0.5, gc[2] * 0.45) },
        facetJitter: { value: 0 },
      },
    });
    m.userData.gem = true;
    return m;
  }

  // ---------------------------------------------------------------- piece setup

  /** Takes the piece (a Group standing on y = 0), bakes occlusion and prepares the shadow. */
  setPiece(group) {
    if (this.scene) this.disposeScene();
    const scene = (this.scene = new THREE.Scene());
    scene.environment = this.pmrem;
    scene.add(group);
    group.updateMatrixWorld(true);
    this.piece = group;
    const box = new THREE.Box3().setFromObject(group, true);
    this.box = box;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.sphere = sphere;
    this.points = samplePoints(group, 6000);
    this.poi = {};
    group.traverse((o) => {
      if (o.name.startsWith("poi:")) this.poi[o.name.slice(4)] = o.getWorldPosition(V());
    });
    this.bakeOcclusion();
    const size = box.getSize(V());
    this.pieceSize = Math.max(size.x, size.y, size.z);
  }

  disposeScene() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.scene = null;
  }

  bakeOcclusion() {
    const r = this.renderer;
    const { center, radius } = this.sphere;
    const R = radius * 1.02;
    if (!this.aoRT) {
      this.aoRT = new THREE.WebGLRenderTarget(AO_TILE * AO_COLS, AO_TILE * AO_COLS, {
        type: THREE.FloatType,
        format: THREE.RedFormat,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: true,
      });
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { c: { value: center }, d: { value: V() }, R: { value: R } },
      vertexShader: `varying vec3 vW; ${WORLD_VERT} void main(){ vec4 w = wpos(); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 c; uniform vec3 d; uniform float R; varying vec3 vW; void main(){ gl_FragColor = vec4(dot(vW - c, d) + R, 0.0, 0.0, 1.0); }`,
      side: THREE.DoubleSide,
    });
    const dirs = fibonacci(AO_N);
    const rights = [], ups = [];
    const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.0, 4 * R);
    this.scene.overrideMaterial = mat;
    r.setRenderTarget(this.aoRT);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    dirs.forEach((d, i) => {
      cam.position.copy(center).addScaledVector(d, 2 * R);
      cam.up.set(0, 1, 0);
      if (Math.abs(d.y) > 0.99) cam.up.set(0, 0, 1);
      cam.lookAt(center);
      cam.updateMatrixWorld(true);
      const e = cam.matrixWorld.elements;
      rights.push(V(e[0], e[1], e[2]).normalize());
      ups.push(V(e[4], e[5], e[6]).normalize());
      mat.uniforms.d.value = d.clone();
      // (A render target has its own viewport; renderer.setViewport is for the canvas.)
      const x = (i % AO_COLS) * AO_TILE, y = Math.floor(i / AO_COLS) * AO_TILE;
      this.aoRT.viewport.set(x, y, AO_TILE, AO_TILE);
      this.aoRT.scissor.set(x, y, AO_TILE, AO_TILE);
      this.aoRT.scissorTest = true;
      r.setRenderTarget(this.aoRT);
      r.render(this.scene, cam);
    });
    this.aoRT.viewport.set(0, 0, AO_TILE * AO_COLS, AO_TILE * AO_COLS);
    this.aoRT.scissorTest = false;
    this.scene.overrideMaterial = null;
    r.setRenderTarget(null);
    const texel = (2 * R) / AO_TILE;
    Object.assign(this.aoUniforms, {});
    this.aoUniforms.aoAtlas.value = this.aoRT.texture;
    this.aoUniforms.aoDir.value = dirs;
    this.aoUniforms.aoRight.value = rights;
    this.aoUniforms.aoUp.value = ups;
    this.aoUniforms.aoCenter.value = center.clone();
    this.aoUniforms.aoRadius.value = R;
    this.aoUniforms.aoBias.value = texel * 1.5;
    this.aoUniforms.aoNormalOffset.value = texel * 1.2;
    this.aoUniforms.aoTexel.value = 1 / AO_TILE;
    this.aoUniforms.aoFloorH.value = Math.max(0.05, radius * 0.06);
    mat.dispose();
  }

  // ---------------------------------------------------------------- camera

  /**
   * Camera for a view { az, el (degrees), fov, fill, lift } fitted to the piece (or to all
   * turntable angles when `spinAngles` is given), or an explicit close-up { target, az, el, span }.
   */
  frame(view, spinAngles = null) {
    const fov = view.fov ?? 20;
    const az = THREE.MathUtils.degToRad(view.az ?? 30), el = THREE.MathUtils.degToRad(view.el ?? 22);
    const dir = V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const f = dir.clone().negate();
    const right = V().crossVectors(f, V(0, 1, 0)).normalize();
    const up = V().crossVectors(right, f).normalize();
    const pivot = V(this.sphere.center.x, 0, this.sphere.center.z);
    if (view.target) {
      const target = typeof view.target === "string" ? this.poi[view.target].clone() : V(...view.target);
      if (view.offset) target.add(V(...view.offset));
      const D = view.span / 2 / Math.tan(THREE.MathUtils.degToRad(fov / 2));
      return { fov, position: target.clone().addScaledVector(dir, D), target, pivot, near: D * 0.2, far: D * 4 };
    }
    let pts = this.points;
    if (spinAngles) {
      pts = [];
      for (const a of spinAngles) {
        const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -a);
        for (const p of this.points) pts.push(p.clone().sub(pivot).applyQuaternion(q).add(pivot));
      }
    }
    const t = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const fill = view.fill ?? 0.7;
    const lift = view.lift ?? 0; // + moves the piece up in the frame
    const target = this.box.getCenter(V());
    let D = this.sphere.radius / t / fill;
    for (let it = 0; it < 12; it++) {
      const cam = target.clone().addScaledVector(dir, D);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      const v = V();
      for (const p of pts) {
        v.subVectors(p, cam);
        const z = v.dot(f);
        const x = v.dot(right) / z, y = v.dot(up) / z;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      target.addScaledVector(right, cx * D).addScaledVector(up, (cy + lift * t) * D);
      const ext = Math.max(x1 - x0, y1 - y0) / (2 * t);
      D *= ext / fill;
    }
    return { fov, position: target.clone().addScaledVector(dir, D), target, pivot, near: D * 0.3, far: D * 3 };
  }

  // ---------------------------------------------------------------- shadow

  /** Soft shadow on the floor: contact (sharp, dark), ambient (wide) and a cast part away from the key light. */
  buildShadow(castDir) {
    const r = this.renderer;
    const N = 768;
    const box = this.box;
    const size = this.pieceSize;
    const c = box.getCenter(V());
    const ext = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + size * 0.45;
    const L = ext;
    const mk = () => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: true });
    this.shRT = this.shRT ?? [mk(), mk(), mk(), mk()];
    const cam = new THREE.OrthographicCamera(-L, L, L, -L, 0.01, size * 4 + 10);
    cam.position.set(c.x, -1, c.z);
    cam.up.set(0, 0, 1);
    cam.lookAt(c.x, 10, c.z);
    cam.updateMatrixWorld(true);
    const mat = new THREE.ShaderMaterial({
      uniforms: { shear: { value: new THREE.Vector2() }, maxH: { value: 1 }, power: { value: 2 } },
      vertexShader: `uniform vec2 shear; varying float vH; ${WORLD_VERT} void main(){ vec4 w = wpos(); vH = w.y; w.xz -= shear * w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float maxH, power; varying float vH; void main(){ float a = pow(clamp(1.0 - vH / maxH, 0.0, 1.0), power); gl_FragColor = vec4(a, a, a, 1.0); }`,
      side: THREE.DoubleSide,
    });
    const layer = (rt, shear, maxH, power) => {
      mat.uniforms.shear.value.set(shear[0], shear[1]);
      mat.uniforms.maxH.value = maxH;
      mat.uniforms.power.value = power;
      this.scene.overrideMaterial = mat;
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      r.render(this.scene, cam);
      this.scene.overrideMaterial = null;
    };
    const blur = (rt, tmp, radiusCm, passes = 2) => {
      const px = (radiusCm / (2 * L)) * N; // gaussian-ish radius in texels
      for (let i = 0; i < passes; i++) {
        const s = px / passes / 3;
        this.pass(BLUR_FRAG, { tex: rt.texture, step: new THREE.Vector2(s / N, 0) }, tmp);
        this.pass(BLUR_FRAG, { tex: tmp.texture, step: new THREE.Vector2(0, s / N) }, rt);
      }
    };
    const [contact, amb, cast, tmp] = this.shRT;
    layer(contact, [0, 0], size * 0.07, 2.2);
    blur(contact, tmp, size * 0.012, 1);
    layer(amb, [0, 0], size * 0.5, 1.6);
    blur(amb, tmp, size * 0.11, 3);
    layer(cast, [castDir.x * 0.55, castDir.y * 0.55], size * 0.9, 1.2);
    blur(cast, tmp, size * 0.06, 3);
    mat.dispose();
    r.setRenderTarget(null);
    this.shadowInfo = { center: c, L };
  }

  /** Full-screen pass with a fragment shader into a target (null = canvas). */
  pass(frag, uniforms, target, blending = THREE.NoBlending) {
    this._passMats = this._passMats ?? new Map();
    let m = this._passMats.get(frag);
    if (!m) {
      m = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms: {}, depthTest: false, depthWrite: false });
      this._passMats.set(frag, m);
    }
    m.blending = blending;
    // Update values in place: three keeps references to the uniform objects it first saw.
    for (const [k, v] of Object.entries(uniforms)) {
      if (m.uniforms[k]) m.uniforms[k].value = v;
      else m.uniforms[k] = { value: v };
    }
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  // ---------------------------------------------------------------- render

  /**
   * Renders the piece seen from `cam` (from frame()), turned by `angle` (radians, turntable),
   * at S×S pixels. Returns PNG data URLs for the requested backdrops.
   */
  render(cam, S, { angle = 0, backdrops = ["studio", "white"], shadow = { studio: 1, white: 0.22 }, bloom = 0.1, exposure = 1.0, } = {}) {
    const r = this.renderer;
    if (this.canvas.width !== S) r.setSize(S, S, false);
    r.setViewport(0, 0, S, S);
    r.setScissorTest(false);
    // Turntable: rather than turning the piece (and its baked occlusion), orbit the camera and
    // the lights together around the vertical axis through the piece.
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), angle);
    const camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, cam.far);
    camera.position.copy(cam.position).sub(cam.pivot).applyQuaternion(q).add(cam.pivot);
    const target = cam.target.clone().sub(cam.pivot).applyQuaternion(q).add(cam.pivot);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    // The studio's lights are fixed to the camera: rotate the environment with it.
    // (three looks the environment up with the inverse of environmentRotation.)
    this.scene.environmentRotation.set(0, angle, 0);
    this.envRot.value.setFromMatrix4(new THREE.Matrix4().makeRotationY(-angle));
    // Shadow cast away from the key light, which turns with the studio.
    const key = V(-46, 0, 22).normalize().applyAxisAngle(V(0, 1, 0), angle);
    this.buildShadow(new THREE.Vector2(key.x, key.z));

    const mk = (opts = {}) => new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, ...opts });
    if (!this.rt || this.rt.width !== S) {
      this.rt?.dispose();
      this.rtShadow?.dispose();
      this.rtBloom?.forEach((t) => t.dispose());
      this.rt = mk({ samples: 4 });
      this.rtShadow = mk({ samples: 4 });
      const b = Math.max(64, Math.round(S / 4));
      this.rtBloom = [0, 1].map(() => new THREE.WebGLRenderTarget(b, b, { type: THREE.HalfFloatType }));
    }
    // The piece, premultiplied HDR over transparent black.
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(this.scene, camera);
    // The floor shadow as seen by this camera.
    const { center, L } = this.shadowInfo;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * L, 2 * L).rotateX(-Math.PI / 2).translate(center.x, 0, center.z),
      new THREE.ShaderMaterial({
        uniforms: { a: { value: this.shRT[0].texture }, b: { value: this.shRT[1].texture }, c: { value: this.shRT[2].texture }, ctr: { value: new THREE.Vector2(center.x, center.z) }, L: { value: L } },
        vertexShader: `varying vec2 vXZ; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform sampler2D a, b, c; uniform vec2 ctr; uniform float L; varying vec2 vXZ;
          void main(){ vec2 uv = (vXZ - ctr) / (2.0 * L) + 0.5;
            float edge = smoothstep(0.5, 0.42, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
            float s = 1.0 - (1.0 - 0.62 * texture2D(a, uv).r) * (1.0 - 0.30 * texture2D(b, uv).r) * (1.0 - 0.22 * texture2D(c, uv).r);
            gl_FragColor = vec4(vec3(s * edge), 1.0); }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const fs = new THREE.Scene();
    fs.add(floor);
    r.setRenderTarget(this.rtShadow);
    r.clear(true, true, true);
    r.render(fs, camera);
    floor.geometry.dispose();
    floor.material.dispose();
    // Bloom from the brightest highlights only.
    const [b0, b1] = this.rtBloom;
    this.pass(
      `uniform sampler2D tex; uniform vec2 px; varying vec2 vUv;
       void main(){ vec3 s = vec3(0.0);
         for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec4 c = texture2D(tex, vUv + (vec2(x, y) + 0.5) * px); s += max(c.rgb - vec3(2.2) * c.a, 0.0); }
         gl_FragColor = vec4(s / 16.0, 1.0); }`,
      { tex: this.rt.texture, px: new THREE.Vector2(1 / S, 1 / S) },
      b0,
    );
    const bs = b0.width;
    for (const k of [1.2, 2.6, 5]) {
      this.pass(BLUR_FRAG, { tex: b0.texture, step: new THREE.Vector2(k / bs, 0) }, b1);
      this.pass(BLUR_FRAG, { tex: b1.texture, step: new THREE.Vector2(0, k / bs) }, b0);
    }
    const out = {};
    for (const bd of backdrops) {
      this.pass(
        COMPOSITE_FRAG,
        {
          tPiece: this.rt.texture,
          tShadow: this.rtShadow.texture,
          tBloom: b0.texture,
          mode: bd === "white" ? 1 : 0,
          exposure,
          shadowStrength: shadow[bd] ?? 1,
          bloomStrength: bloom,
          seed: Math.random() * 100,
          bgTop: V(0.86, 0.85, 0.835),
          bgBottom: V(0.925, 0.918, 0.905),
          bgCentre: V(0.965, 0.958, 0.945),
          bgPool: new THREE.Vector2(0.46, 0.55),
        },
        null,
      );
      out[bd] = this.canvas.toDataURL("image/png");
    }
    return out;
  }
}

/** Up to n surface points (world space) for framing. */
function samplePoints(group, n) {
  const all = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.getAttribute("position");
    const count = o.isInstancedMesh ? o.count : 1;
    all.push({ o, pos, count, weight: pos.count * count });
  });
  const total = all.reduce((s, a) => s + a.weight, 0);
  const out = [];
  const m = new THREE.Matrix4(), v = V();
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (const a of all) {
    const k = Math.max(8, Math.round((n * a.weight) / total));
    for (let s = 0; s < k; s++) {
      const inst = Math.floor(rand() * a.count);
      const i = Math.floor(rand() * a.pos.count);
      v.fromBufferAttribute(a.pos, i);
      if (a.o.isInstancedMesh) {
        a.o.getMatrixAt(inst, m);
        v.applyMatrix4(m);
      }
      out.push(v.clone().applyMatrix4(a.o.matrixWorld));
    }
  }
  return out;
}
