// Geometry helpers for the demo jewellery: parametric grids with smooth wrapped normals, swept
// loops (bangles, ring bands), tapered tubes (wires, prongs, rope strands) and faceted gem cuts.
// Units are centimetres; y is up and the floor is y = 0.
import * as THREE from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export { V };

/**
 * A (nu × nv) grid of points P(i, j) as a mesh. Normals come from central differences on the
 * grid (wrapping where the surface is closed), so seams stay smooth; seam vertices are
 * duplicated so UVs run 0..1. `flip` reverses the facing.
 */
export function gridSurface(nu, nv, P, { wrapU = false, wrapV = false, flip = false } = {}) {
  const pts = new Array(nu * nv);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) pts[i * nv + j] = P(i, j);
  const at = (i, j) => {
    if (wrapU) i = ((i % nu) + nu) % nu; else i = Math.max(0, Math.min(nu - 1, i));
    if (wrapV) j = ((j % nv) + nv) % nv; else j = Math.max(0, Math.min(nv - 1, j));
    return pts[i * nv + j];
  };
  const nrm = new Array(nu * nv);
  const du = V(), dv = V();
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      du.subVectors(at(i + 1, j), at(i - 1, j));
      dv.subVectors(at(i, j + 1), at(i, j - 1));
      const n = V().crossVectors(du, dv);
      if (n.lengthSq() < 1e-20) {
        // Degenerate (a pole): borrow the neighbour's direction.
        du.subVectors(at(i + 1, j), at(i, j));
        dv.subVectors(at(i, j + 1), at(i, j));
        n.crossVectors(du, dv);
      }
      n.normalize();
      if (flip) n.negate();
      nrm[i * nv + j] = n;
    }
  const cu = wrapU ? nu + 1 : nu, cv = wrapV ? nv + 1 : nv;
  const pos = new Float32Array(cu * cv * 3), nor = new Float32Array(cu * cv * 3), uv = new Float32Array(cu * cv * 2);
  for (let i = 0; i < cu; i++)
    for (let j = 0; j < cv; j++) {
      const k = i * cv + j, s = (i % nu) * nv + (j % nv);
      pos.set([pts[s].x, pts[s].y, pts[s].z], k * 3);
      nor.set([nrm[s].x, nrm[s].y, nrm[s].z], k * 3);
      uv.set([i / (cu - 1), j / (cv - 1)], k * 2);
    }
  const idx = [];
  for (let i = 0; i < cu - 1; i++)
    for (let j = 0; j < cv - 1; j++) {
      const a = i * cv + j, b = (i + 1) * cv + j, c = (i + 1) * cv + j + 1, d = i * cv + j + 1;
      if (flip) idx.push(a, d, b, b, d, c);
      else idx.push(a, b, d, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Superellipse outline (half-sizes a across, b up), counter-clockwise, m points. */
export function superEllipse(a, b, n = 2.6, m = 40, rot = 0) {
  const out = [];
  for (let k = 0; k < m; k++) {
    const t = (k / m) * Math.PI * 2 + rot;
    const c = Math.cos(t), s = Math.sin(t);
    out.push([a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  return out;
}

/**
 * A closed band around the y axis (in the xz plane). section(θ) returns the cross-section as
 * [radial offset from R, height] points, counter-clockwise seen with radial to the right.
 */
export function sweepLoop(R, segs, section, { m = null } = {}) {
  const sec0 = section(0);
  const nv = m ?? sec0.length;
  const secs = [];
  for (let i = 0; i < segs; i++) secs.push(section((i / segs) * Math.PI * 2));
  return gridSurface(
    segs,
    nv,
    (i, j) => {
      const th = (i / segs) * Math.PI * 2;
      const [x, y] = secs[i][j];
      return V((R + x) * Math.cos(th), y, (R + x) * Math.sin(th));
    },
    { wrapU: true, wrapV: true, flip: true },
  );
}

/** Rotation-minimising frames along a polyline; for closed curves the leftover twist is spread out. */
export function frames(points, closed) {
  const n = points.length;
  const T = points.map((p, i) => {
    const a = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    return V().subVectors(b, a).normalize();
  });
  const N = [], B = [];
  let ref = Math.abs(T[0].y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
  N[0] = V().crossVectors(ref, T[0]).cross(T[0]).negate().normalize();
  for (let i = 1; i < n; i++) {
    const axis = V().crossVectors(T[i - 1], T[i]);
    const s = axis.length();
    N[i] = N[i - 1].clone();
    if (s > 1e-9) N[i].applyAxisAngle(axis.normalize(), Math.atan2(s, T[i - 1].dot(T[i])));
    N[i].sub(T[i].clone().multiplyScalar(N[i].dot(T[i]))).normalize();
  }
  if (closed) {
    // Twist between the last frame carried round and the first one.
    const carried = N[n - 1].clone();
    const axis = V().crossVectors(T[n - 1], T[0]);
    if (axis.length() > 1e-9) carried.applyAxisAngle(axis.clone().normalize(), Math.atan2(axis.length(), T[n - 1].dot(T[0])));
    const b0 = V().crossVectors(T[0], N[0]);
    const ang = Math.atan2(carried.dot(b0), carried.dot(N[0]));
    for (let i = 0; i < n; i++) N[i].applyAxisAngle(T[i], (-ang * i) / n);
  }
  for (let i = 0; i < n; i++) B[i] = V().crossVectors(T[i], N[i]).normalize();
  return { T, N, B };
}

/**
 * Tube along points; radius(t, φ) may vary along (t 0..1) and around (φ). Open tubes get
 * rounded end caps.
 */
export function tube(points, radius, { closed = false, radial = 16, caps = true } = {}) {
  const n = points.length;
  const { N, B } = frames(points, closed);
  const rf = typeof radius === "function" ? radius : () => radius;
  const g = gridSurface(
    n,
    radial,
    (i, j) => {
      const t = closed ? i / n : i / (n - 1);
      const ph = (j / radial) * Math.PI * 2;
      const r = rf(t, ph);
      return points[i].clone().addScaledVector(N[i], Math.cos(ph) * r).addScaledVector(B[i], Math.sin(ph) * r);
    },
    { wrapU: closed, wrapV: true, flip: true },
  );
  if (closed || !caps) return g;
  const parts = [g];
  for (const end of [0, n - 1]) {
    const r = rf(end === 0 ? 0 : 1, 0);
    const s = new THREE.SphereGeometry(r, radial, Math.max(6, radial / 2));
    s.translate(points[end].x, points[end].y, points[end].z);
    parts.push(s);
  }
  return merge(parts);
}

/** Merge geometries that may differ in attributes (keeps position/normal/uv). */
export function merge(list) {
  const clean = list.map((g) => {
    let h = g.index ? g : g;
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", h.getAttribute("position"));
    out.setAttribute("normal", h.getAttribute("normal") ?? (h.computeVertexNormals(), h.getAttribute("normal")));
    if (h.getAttribute("uv")) out.setAttribute("uv", h.getAttribute("uv"));
    else out.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(h.getAttribute("position").count * 2), 2));
    if (h.index) out.setIndex(h.index);
    return out;
  });
  const anyIndexed = clean.some((g) => g.index);
  const fixed = anyIndexed ? clean.map((g) => (g.index ? g : withIndex(g))) : clean;
  return mergeGeometries(fixed, false);
}
function withIndex(g) {
  const n = g.getAttribute("position").count;
  g.setIndex(Array.from({ length: n }, (_, i) => i));
  return g;
}

/** Applies a Matrix4 built from position, quaternion/euler and scale to a cloned geometry. */
export function placed(geo, { p = [0, 0, 0], r = [0, 0, 0], s = 1, q = null } = {}) {
  const m = new THREE.Matrix4().compose(
    V(...p),
    q ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)),
    typeof s === "number" ? V(s, s, s) : V(...s),
  );
  return geo.clone().applyMatrix4(m);
}

/**
 * Lathe with smooth normals from a profile of [r, y] points. The outside is to the right of
 * the direction of travel (r to the right, y up): go out along the bottom, up, and back in on top.
 */
export function lathe(profile, segs = 64) {
  return gridSurface(
    segs,
    profile.length,
    (i, j) => {
      const th = (i / segs) * Math.PI * 2;
      const [r, y] = profile[j];
      return V(r * Math.cos(th), y, r * Math.sin(th));
    },
    { wrapU: true, flip: true },
  );
}

// ------------------------------------------------------------------ gems

/**
 * Round brilliant cut, girdle radius 1, table up, girdle centred at y = 0. Returns
 * { geometry (flat), planes: [nx, ny, nz, d][] } where dot(n, p) <= d inside.
 */
export function brilliant({ table = 0.56, crown = 34.5, pavilion = 40.8, girdle = 0.035, star = 0.5, lower = 0.78, girdleN = 16, culet = 0.0 } = {}) {
  const pts = [];
  const rad = (d) => (d * Math.PI) / 180;
  const g = girdle / 2;
  const hc = g + (1 - table) * Math.tan(rad(crown));
  const hp = -g - Math.tan(rad(pavilion));
  // Table.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    pts.push(V(table * Math.cos(a), hc, table * Math.sin(a)));
  }
  // Star points between table corners, on the bezel planes.
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const r = table * Math.cos(Math.PI / 8) + (1 - table) * star * 0.95;
    // Height on the bezel plane of the neighbouring kite (bezel kite at angle k/8).
    const ak = (k / 8) * Math.PI * 2;
    const radialAlong = r * Math.cos(a - ak);
    const y = hc - ((radialAlong - table) / (1 - table)) * (hc - g);
    pts.push(V(r * Math.cos(a), Math.min(hc, y), r * Math.sin(a)));
  }
  // Girdle top and bottom.
  for (let k = 0; k < girdleN; k++) {
    const a = (k / girdleN) * Math.PI * 2;
    pts.push(V(Math.cos(a), g, Math.sin(a)));
    pts.push(V(Math.cos(a), -g, Math.sin(a)));
  }
  // Lower girdle points between pavilion mains, on the mains' planes.
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const r = 1 - lower;
    const ak = (k / 8) * Math.PI * 2;
    const along = r * Math.cos(a - ak);
    const y = -g + (1 - along) * (hp + g) * 1.0;
    pts.push(V(r * Math.cos(a), y * 1.0 + (-g - y) * 0, r * Math.sin(a)));
  }
  // Culet.
  if (culet > 0) for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    pts.push(V(culet * Math.cos(a), hp + 0.002, culet * Math.sin(a)));
  }
  else pts.push(V(0, hp, 0));
  const geo = new ConvexGeometry(pts);
  return { geometry: geo, planes: planesOf(geo), top: hc, bottom: hp };
}

/** Oval/pear-free variant: a brilliant stretched along x (oval cut). */
export function ovalBrilliant(stretch = 1.35, opts = {}) {
  const b = brilliant(opts);
  b.geometry.scale(stretch, 1, 1);
  b.geometry.computeBoundingBox();
  return { geometry: b.geometry, planes: planesOf(b.geometry), top: b.top, bottom: b.bottom };
}

/** Faceted cabochon: a dome made of rings of facets (for antique-style settings). */
export function cabochon({ rings = 4, around = 16, height = 0.55 } = {}) {
  const pts = [];
  for (let k = 0; k < around; k++) {
    const a = (k / around) * Math.PI * 2;
    pts.push(V(Math.cos(a), 0, Math.sin(a)));
  }
  for (let r = 1; r <= rings; r++) {
    const t = r / (rings + 1);
    const rr = Math.cos((t * Math.PI) / 2), y = Math.sin((t * Math.PI) / 2) * height;
    for (let k = 0; k < around; k++) {
      const a = ((k + (r % 2) * 0.5) / around) * Math.PI * 2;
      pts.push(V(rr * Math.cos(a), y, rr * Math.sin(a)));
    }
  }
  pts.push(V(0, height, 0));
  const geo = new ConvexGeometry(pts);
  return { geometry: geo, planes: planesOf(geo), top: height, bottom: 0 };
}

/** Unique facet planes of a convex triangle soup. */
export function planesOf(geo) {
  const p = geo.getAttribute("position");
  const out = [];
  const a = V(), b = V(), c = V();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const n = V().subVectors(b, a).cross(V().subVectors(c, a));
    if (n.length() < 1e-9) continue;
    n.normalize();
    const d = n.dot(a);
    if (!out.some((q) => q[0] * n.x + q[1] * n.y + q[2] * n.z > 0.99995 && Math.abs(q[3] - d) < 1e-4)) out.push([n.x, n.y, n.z, d]);
  }
  return out;
}

// ------------------------------------------------------------------ small shapes

/** A rounded-rectangle 2D shape. */
export function roundedRectShape(w, h, r, hole = null) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  if (hole) s.holes.push(hole);
  return s;
}
export function roundedRectPath(w, h, r) {
  const s = new THREE.Path();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.quadraticCurveTo(x, y, x, y + r);
  s.lineTo(x, y + h - r);
  s.quadraticCurveTo(x, y + h, x + r, y + h);
  s.lineTo(x + w - r, y + h);
  s.quadraticCurveTo(x + w, y + h, x + w, y + h - r);
  s.lineTo(x + w, y + r);
  s.quadraticCurveTo(x + w, y, x + w - r, y);
  s.lineTo(x + r, y);
  return s;
}

/** Extrude with a soft bevel, centred on z, smooth-ish normals. */
export function extrude(shape, depth, bevel, { curveSegments = 24, bevelSegments = 4 } = {}) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments, curveSegments });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  return g;
}

/** Points on a Fibonacci sphere. */
export function fibonacci(n) {
  const out = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    out.push(V(Math.cos(ga * i) * r, y, Math.sin(ga * i) * r));
  }
  return out;
}

/** Deterministic random numbers. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
