// The ten demo pieces as procedural models (centimetres, resting on the floor y = 0), each with
// its karat and stones from scripts/demo-shop.mjs, a main camera view, close-ups and spin view.
import * as THREE from "three";
import { V, gridSurface, superEllipse, sweepLoop, tube, merge, placed, lathe, brilliant, ovalBrilliant, cabochon, roundedRectShape, roundedRectPath, extrude, rng } from "./geom.js";

const PI = Math.PI, TAU = Math.PI * 2;
const deg = (d) => (d * PI) / 180;

let _cuts = null;
const cuts = () =>
  (_cuts ??= {
    round: brilliant(),
    oval: ovalBrilliant(1.32, { table: 0.58 }),
    cab: cabochon({ rings: 4, around: 18, height: 0.5 }),
  });

/** Instanced stones: list of { p, s, r (euler) or q }. */
function stones(S, cut, kind, list, karat) {
  const mat = S.gem(cut, kind, karat);
  const mesh = new THREE.InstancedMesh(cut.geometry, mat, list.length);
  const m = new THREE.Matrix4();
  list.forEach((st, i) => {
    const q = st.q ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(...(st.r ?? [0, 0, 0])));
    m.compose(V(...st.p), q, V(st.s, st.s, st.s));
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Instanced copies of a geometry with a material. */
function instanced(geo, mat, mats) {
  const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
const M = (p, q = new THREE.Quaternion(), s = 1) => new THREE.Matrix4().compose(p, q, typeof s === "number" ? V(s, s, s) : s);

/** Puts a group on the floor (lowest point at y = 0), centred on x/z = 0. */
function onFloor(g) {
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g, true);
  g.position.x -= (b.min.x + b.max.x) / 2;
  g.position.z -= (b.min.z + b.max.z) / 2;
  g.position.y -= b.min.y;
  const outer = new THREE.Group();
  outer.add(g);
  outer.updateMatrixWorld(true);
  return outer;
}

/** Height map (canvas) as a bump texture placed on a UV window. */
function bumpWindow(draw, w, h, u0, v0, du, dv) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.repeat.set(1 / du, 1 / dv);
  t.offset.set(-u0 / du, -v0 / dv);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ------------------------------------------------------------------ 1. twisted rope kada (22K)

function buildKada(S) {
  const karat = 22;
  const g = new THREE.Group();
  const Ri = 3.0, tb = 0.18, W = 1.32;
  // Hallmark on the inside, at the bottom: recessed "916" and "22K", matte inside the punch.
  const u0 = 0.75 - 0.034, du = 0.068, v0 = 0.5 - 0.06, dv = 0.12;
  const stamp = (rough) => (ctx, w, h) => {
    ctx.fillStyle = rough ? "rgb(70,70,70)" : "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, -1); // UV v runs the other way round the band
    // A punched cartouche with the fineness, then the karat.
    const ink = rough ? "rgb(210,210,210)" : "#000";
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    const bw = w * 0.36, bh = h * 0.56;
    const x = -w * 0.34;
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, -bh / 2, bw, bh, h * 0.08);
    ctx.fill();
    ctx.fillStyle = rough ? "rgb(110,110,110)" : "#bbb";
    ctx.font = `700 ${Math.round(h * 0.44)}px "DejaVu Sans", Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("916", x, h * 0.02);
    ctx.fillStyle = ink;
    ctx.font = `700 ${Math.round(h * 0.3)}px "DejaVu Sans", Arial, sans-serif`;
    ctx.fillText("22K", w * 0.04, h * 0.01);
    ctx.font = `600 ${Math.round(h * 0.22)}px "DejaVu Serif", Georgia, serif`;
    ctx.fillText("ANJ", w * 0.3, h * 0.01);
    ctx.restore();
    ctx.filter = "blur(1.2px)";
    ctx.drawImage(ctx.canvas, 0, 0);
  };
  const bump = bumpWindow(stamp(false), 2048, 384, u0, v0, du, dv);
  const rough = bumpWindow(stamp(true), 2048, 384, u0, v0, du, dv);
  const bandMat = S.gold(karat, { roughness: 0.5, bumpMap: bump, bumpScale: 0.6, roughnessMap: rough });
  const sec = superEllipse(tb / 2, W / 2, 3.2, 48).map(([x, y]) => [x + tb / 2, y]);
  const band = sweepLoop(Ri, 720, () => sec);
  g.add(new THREE.Mesh(band, bandMat));

  const gold = S.gold(karat, { roughness: 0.085 });
  // The rope: four strands twisted round each other, laid on the outside of the band.
  const rho = 0.4, rs = 0.19, a = rho - rs, turns = 14;
  const Rr = Ri + tb + rho - 0.05;
  const segs = turns * 56;
  const strands = [];
  for (let k = 0; k < 4; k++) {
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const th = (i / segs) * TAU;
      const ph = turns * th + (k / 4) * TAU;
      const r = Rr + a * Math.cos(ph);
      pts.push(V(r * Math.cos(th), a * Math.sin(ph), r * Math.sin(th)));
    }
    // Each strand is itself three fine wires: a shallow ripple running round it.
    strands.push(tube(pts, (t, phi) => rs * (1 + 0.022 * Math.cos(3 * phi + t * TAU * turns * 9)), { closed: true, radial: 30 }));
  }
  g.add(new THREE.Mesh(merge(strands), gold));
  // Twisted two-ply wires along both edges.
  const wires = [];
  for (const side of [-1, 1]) {
    const rw = 0.06, aw = 0.055, tw = 110;
    const Rw = Ri + tb + 0.03;
    for (let k = 0; k < 2; k++) {
      const pts = [];
      const n = tw * 18;
      for (let i = 0; i < n; i++) {
        const th = (i / n) * TAU;
        const ph = tw * th + k * PI;
        const r = Rw + aw * Math.cos(ph);
        pts.push(V(r * Math.cos(th), side * (W / 2 - 0.08) + aw * Math.sin(ph), r * Math.sin(th)));
      }
      wires.push(tube(pts, rw, { closed: true, radial: 12 }));
    }
  }
  g.add(new THREE.Mesh(merge(wires), gold));
  mark(g, "hallmark", V(0, 0, -(Ri + 0.002)));
  // Stand it up: the band's axis horizontal (along z).
  g.rotation.x = -PI / 2;
  return onFloor(g);
}

// ------------------------------------------------------------------ 2. solitaire cocktail ring (21K, 2 ct)

function buildRing(S) {
  const karat = 21;
  const g = new THREE.Group();
  const gold = S.gold(karat, { roughness: 0.08 });
  const R = 0.865;
  // Band: slim comfort-fit, thickening into the shoulders under the head.
  const band = sweepLoop(R, 360, (th) => {
    const top = Math.max(0, Math.cos(th - PI / 2)); // 1 at the top of the ring
    const k = top ** 6;
    const t = 0.15 + 0.07 * k, w = 0.19 + 0.06 * k;
    return superEllipse(t / 2, w / 2, 2.4, 40).map(([x, y]) => [x + t / 2, y]);
  });
  band.rotateX(-PI / 2);
  g.add(new THREE.Mesh(band, gold));
  // The stone: 2 ct round brilliant (8.1 mm), table up.
  const cut = cuts().round;
  const gr = 0.405;
  const bandTop = R + 0.22;
  const Yg = bandTop + -cut.bottom * gr + 0.06;
  g.add(stones(S, cut, "diamond", [{ p: [0, Yg, 0], s: gr, r: [0, deg(22.5 / 2), 0] }], karat));
  // Four claws on the diagonals, rising from a basket and folding over the crown.
  const claws = [];
  for (let k = 0; k < 4; k++) {
    const ps = deg(45 + k * 90);
    const c = Math.cos(ps), s = Math.sin(ps);
    const prof = [
      [0.09, bandTop - 0.12],
      [0.14, bandTop + 0.0],
      [0.25, bandTop + 0.15],
      [0.36, Yg - 0.18],
      [gr + 0.03, Yg - 0.04],
      [gr + 0.035, Yg + 0.01],
      [gr - 0.025, Yg + 0.052],
    ];
    const curve = new THREE.CatmullRomCurve3(prof.map(([r, y]) => V(r * c, y, r * s)));
    const pts = curve.getSpacedPoints(64);
    claws.push(tube(pts, (t) => 0.052 - 0.016 * t, { radial: 20 }));
  }
  // Gallery rails joining the claws.
  const rail = (r, y, tr) => {
    const t = new THREE.TorusGeometry(r, tr, 14, 96);
    t.rotateX(PI / 2);
    t.translate(0, y, 0);
    return t;
  };
  claws.push(rail(0.3, Yg - 0.215, 0.026), rail(0.19, bandTop + 0.06, 0.03));
  g.add(new THREE.Mesh(merge(claws), gold));
  return onFloor(g);
}

// ------------------------------------------------------------------ 3. box link chain (22K) with a lobster clasp

function chainPath() {
  // A loose horseshoe on the table, ends meeting at the front; slightly irregular.
  const ctl = [
    [-1.5, 4.25], [-2.9, 4.4], [-4.6, 3.2], [-5.5, 1.0], [-5.3, -1.8], [-3.9, -4.1], [-1.5, -5.2], [1.3, -5.1],
    [3.8, -4.0], [5.3, -1.6], [5.4, 1.1], [4.4, 3.3], [2.9, 4.45], [1.3, 4.6],
  ];
  return new THREE.CatmullRomCurve3(ctl.map(([x, z]) => V(x, 0, z)), false, "centripetal");
}

function lobster() {
  // A lobster claw: a rounded loop, thick along the spring side, slimmer along the gate, with
  // a trigger tab and an attachment ring at the narrow end. Lies flat, pointing +x.
  const ctl = [[0.1, 0], [0.3, 0.15], [0.62, 0.25], [0.92, 0.21], [1.09, 0.07], [1.09, -0.07], [0.93, -0.19], [0.64, -0.21], [0.32, -0.13]];
  const curve = new THREE.CatmullRomCurve3(ctl.map(([x, y]) => V(x, 0, -y)), true, "centripetal");
  const pts = curve.getSpacedPoints(160).slice(0, 160);
  const body = tube(
    pts,
    (t) => {
      const a = t * TAU; // 0 at the narrow end, then along the spine (+y side)
      const spine = Math.max(0, Math.sin(a));
      const gate = Math.max(0, -Math.sin(a));
      return 0.1 + 0.035 * spine - 0.03 * gate;
    },
    { closed: true, radial: 24 },
  );
  body.scale(1, 0.85, 1);
  const tab = new THREE.SphereGeometry(0.06, 16, 10);
  tab.scale(1.6, 0.9, 1);
  tab.translate(0.5, 0.02, 0.27);
  const ring = new THREE.TorusGeometry(0.1, 0.032, 12, 40);
  ring.translate(-0.07, 0, 0);
  const g = merge([body, tab, ring]);
  g.translate(0, 0.12, 0);
  return g;
}

/** An invisible marker for close-up cameras. */
function mark(group, name, p) {
  const o = new THREE.Object3D();
  o.name = "poi:" + name;
  o.position.copy(p);
  group.add(o);
}

function buildChain(S) {
  const karat = 22;
  const g = new THREE.Group();
  const gold = S.gold(karat, { roughness: 0.085 });
  const s = 0.27, t = 0.036, w = s - 2 * t - 0.012, pitch = 0.158;
  const loop = roundedRectShape(s, s, 0.055, roundedRectPath(s - 2 * t, s - 2 * t, 0.025));
  const link = extrude(loop, w, 0.014, { curveSegments: 10, bevelSegments: 3 });
  const curve = chainPath();
  const len = curve.getLength();
  const n = Math.floor(len / pitch);
  const R = rng(7);
  const mats = [];
  const up = V(0, 1, 0);
  for (let k = 0; k <= n; k++) {
    const u = (k * pitch) / len;
    const p = curve.getPointAt(Math.min(1, u));
    const T = curve.getTangentAt(Math.min(1, u)).setY(0).normalize();
    const N = V().crossVectors(up, T).normalize();
    let basis;
    if (k % 2 === 0) basis = new THREE.Matrix4().makeBasis(T, N, up);
    else basis = new THREE.Matrix4().makeBasis(T, up, N.clone().negate());
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(T, (R() - 0.5) * deg(8)));
    mats.push(M(p.clone().add(V(0, s / 2, 0)), q));
  }
  g.add(instanced(link, gold, mats));
  // End caps with loops; a jump ring and the lobster clasp on one end, a ring and tag on the other.
  const up2 = V(0, 1, 0);
  const flat = (T) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(T, V().crossVectors(up2, T).normalize(), up2));
  const upright = (T) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(T, up2, V().crossVectors(up2, T).normalize().negate()));
  const parts = [];
  const cap = extrude(roundedRectShape(0.42, s + 0.05, 0.08), s + 0.05, 0.03);
  const ends = [];
  for (const u of [0, 1]) {
    const p = curve.getPointAt(u);
    // T points out of the chain, into the gap between its ends.
    const T = curve.getTangentAt(u).setY(0).normalize().multiplyScalar(u === 0 ? -1 : 1);
    const c = p.clone().addScaledVector(T, 0.22).setY(s / 2 + 0.01);
    parts.push(placed(cap, { p: c.toArray(), q: flat(T) }));
    // Loop on the cap, standing up.
    parts.push(placed(new THREE.TorusGeometry(0.075, 0.026, 10, 28), { p: p.clone().addScaledVector(T, 0.5).setY(s / 2).toArray(), q: upright(T) }));
    ends.push({ p, T });
  }
  {
    // Clasp end: jump ring lying flat through the cap loop, the lobster beyond it, angled to the front.
    const { p, T } = ends[1];
    const jr = p.clone().addScaledVector(T, 0.64).setY(0.035);
    parts.push(placed(new THREE.TorusGeometry(0.13, 0.03, 12, 36), { p: jr.toArray(), r: [PI / 2, 0, 0] }));
    const T2 = T.clone().applyAxisAngle(up2, Math.sign(T.x || 1) * deg(-38)).normalize();
    const o = jr.clone().addScaledVector(T2, 0.2).setY(0);
    g.add(new THREE.Mesh(placed(lobster(), { p: o.toArray(), q: flat(T2) }), gold));
    mark(g, "clasp", o.clone().addScaledVector(T2, 0.25).add(V(0, 0.1, 0)));
  }
  {
    // Other end: a bigger ring lying flat and a small tag hanging from it.
    const { p, T } = ends[0];
    const rc = p.clone().addScaledVector(T, 0.5 + 0.22).setY(0.036);
    parts.push(placed(new THREE.TorusGeometry(0.24, 0.036, 12, 48), { p: rc.toArray(), r: [PI / 2, 0, 0] }));
    const T3 = T.clone().applyAxisAngle(up2, deg(25));
    const tag = extrude(roundedRectShape(0.46, 0.22, 0.07), 0.05, 0.016);
    parts.push(placed(tag, { p: rc.clone().addScaledVector(T3, 0.24 + 0.27).setY(0.026).toArray(), q: flat(T3) }));
    parts.push(placed(new THREE.TorusGeometry(0.06, 0.02, 8, 20), { p: rc.clone().addScaledVector(T3, 0.24).setY(0.03).toArray(), q: upright(T3) }));
  }
  g.add(new THREE.Mesh(merge(parts), gold));
  return onFloor(g);
}

// ------------------------------------------------------------------ 8. bridal necklace set (22K, rubies + diamonds)

function domeDisc(r, h, back = 0.05) {
  // Domed plate with a flat back.
  const prof = [];
  prof.push([0.0001, 0]);
  prof.push([r * 0.98, 0]);
  prof.push([r, back * 0.5]);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    prof.push([r * (1 - t) + 0.0001, back + h * Math.sin((t * PI) / 2)]);
  }
  return lathe(prof, 64);
}

/** A floral medallion lying flat: domed plate, beaded rim, a collet-set centre stone and a halo. */
function medallion(r, { centre = "ruby", halo = 8, petals = 8 } = {}) {
  const gold = [], rubies = [], diamonds = [], beads = [];
  gold.push(domeDisc(r, r * 0.16));
  // Petals: small domes around the centre.
  for (let k = 0; k < petals; k++) {
    const a = (k / petals) * TAU + PI / petals;
    const pet = new THREE.SphereGeometry(r * 0.2, 20, 12);
    pet.scale(1.5, 0.5, 1);
    pet.rotateY(-a);
    pet.translate(Math.cos(a) * r * 0.62, r * 0.13, Math.sin(a) * r * 0.62);
    gold.push(pet);
  }
  // Beaded rim.
  const nb = Math.max(14, Math.round((TAU * r) / (r * 0.16)));
  for (let k = 0; k < nb; k++) {
    const a = (k / nb) * TAU;
    beads.push({ p: V(Math.cos(a) * r * 0.97, 0.04, Math.sin(a) * r * 0.97), s: r * 0.075 });
  }
  // Centre stone in a collet.
  const cs = r * 0.36;
  const yc = r * 0.2;
  const cutR = cuts().round;
  (centre === "ruby" ? rubies : diamonds).push({ p: [0, yc + -cutR.bottom * cs * 0.55, 0], s: cs, r: [0, 0.2, 0] });
  const col = new THREE.TorusGeometry(cs * 1.02, r * 0.045, 10, 48);
  col.rotateX(PI / 2);
  col.translate(0, yc + -cutR.bottom * cs * 0.55, 0);
  gold.push(col);
  const cup = lathe([[cs * 1.06, yc + -cutR.bottom * cs * 0.55 - 0.004], [cs * 1.04, r * 0.1], [0.0001, r * 0.1]], 40);
  gold.push(cup);
  // Halo of small diamonds between the petals.
  for (let k = 0; k < halo; k++) {
    const a = (k / halo) * TAU;
    const ds = r * 0.12;
    const p = [Math.cos(a) * r * 0.64, r * 0.16 + -cutR.bottom * ds * 0.6, Math.sin(a) * r * 0.64];
    diamonds.push({ p, s: ds, r: [0, a, 0] });
    const c2 = new THREE.TorusGeometry(ds * 1.05, r * 0.025, 8, 24);
    c2.rotateX(PI / 2);
    c2.translate(p[0], p[1], p[2]);
    gold.push(c2);
  }
  return { gold, rubies, diamonds, beads };
}

/** Collects parts of several medallions/pieces placed by matrices. */
class Parts {
  constructor() {
    this.gold = [];
    this.rubies = [];
    this.diamonds = [];
    this.beads = [];
    this.ovals = [];
  }
  add(part, m) {
    const q = new THREE.Quaternion(), p = V(), s = V();
    m.decompose(p, q, s);
    for (const geo of part.gold ?? []) this.gold.push(geo.clone().applyMatrix4(m));
    const tr = (st) => {
      const pp = V(...(Array.isArray(st.p) ? st.p : st.p.toArray())).applyMatrix4(m);
      const qq = q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(st.r ?? [0, 0, 0]))));
      return { p: pp.toArray(), s: st.s * s.x, q: qq };
    };
    for (const st of part.rubies ?? []) this.rubies.push(tr(st));
    for (const st of part.diamonds ?? []) this.diamonds.push(tr(st));
    for (const st of part.ovals ?? []) this.ovals.push(tr(st));
    for (const b of part.beads ?? []) this.beads.push({ p: b.p.clone().applyMatrix4(m), s: b.s * s.x });
  }
  build(S, karat, g) {
    const gold = S.gold(karat, { roughness: 0.1 });
    if (this.gold.length) g.add(new THREE.Mesh(merge(this.gold), gold));
    if (this.beads.length) {
      const sph = new THREE.SphereGeometry(1, 20, 14);
      g.add(instanced(sph, gold, this.beads.map((b) => M(b.p, new THREE.Quaternion(), b.s))));
    }
    if (this.rubies.length) g.add(stones(S, cuts().round, "ruby", this.rubies, karat));
    if (this.ovals.length) g.add(stones(S, cuts().oval, "ruby", this.ovals, karat));
    if (this.diamonds.length) g.add(stones(S, cuts().round, "diamond", this.diamonds, karat));
  }
}

function teardrop(len, wid, h) {
  // A domed teardrop plate (pointing +x).
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.bezierCurveTo(len * 0.25, wid * 0.5, len * 0.95, wid * 0.6, len, 0);
  sh.bezierCurveTo(len * 0.95, -wid * 0.6, len * 0.25, -wid * 0.5, 0, 0);
  const e = extrude(sh, h, h * 0.45, { curveSegments: 40, bevelSegments: 6 });
  e.rotateX(-PI / 2);
  e.translate(0, h / 2, 0);
  return e;
}

/** Walks a curve P(t) from t0 in direction sgn, placing discs of the given radii so they touch. */
function walk(P, t0, r0, radii, gap, sgn = 1) {
  const out = [];
  let t = t0, rPrev = r0;
  const p0 = () => P(t);
  for (const r of radii) {
    const want = rPrev + r + gap;
    const from = p0();
    let lo = t, hi = t + sgn * 2.0;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (P(mid).distanceTo(from) < want) lo = mid;
      else hi = mid;
    }
    t = (lo + hi) / 2;
    out.push({ t, r });
    rPrev = r;
  }
  return out;
}

const yawTo = (dir) => new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(-dir.z, dir.x));

/** A small teardrop drop with a ruby and a bead at the tip (pointing +x). */
function dropPart(len, ruby = true) {
  const part = { gold: [teardrop(len, len * 0.72, len * 0.09)], rubies: [], beads: [] };
  const rs = len * 0.2, y = len * 0.09 + -cuts().round.bottom * rs * 0.5;
  if (ruby) {
    part.rubies.push({ p: [len * 0.58, y, 0], s: rs });
    const c = new THREE.TorusGeometry(rs * 1.04, len * 0.028, 10, 32);
    c.rotateX(PI / 2);
    c.translate(len * 0.58, y, 0);
    part.gold.push(c);
  }
  part.beads.push({ p: V(len * 1.07, len * 0.05, 0), s: len * 0.07 });
  part.beads.push({ p: V(-len * 0.04, len * 0.07, 0), s: len * 0.09 }); // bail
  return part;
}

function buildSet(S) {
  const karat = 22;
  const g = new THREE.Group();
  const P = new Parts();
  const A = 5.0, B = 5.3;
  const at = (t, inset = 0) => V((A - inset) * Math.sin(t), 0, (B - inset) * Math.cos(t));
  const outward = (t) => V(B * Math.sin(t), 0, A * Math.cos(t)).normalize();
  const tangent = (t) => V(A * Math.cos(t), 0, -B * Math.sin(t)).normalize();
  // Centrepiece at the front: a large oval ruby in a halo of diamonds, beaded frame, a drop.
  const cR = 1.1;
  {
    const part = { gold: [], rubies: [], diamonds: [], beads: [], ovals: [] };
    const base = domeDisc(1.0, 0.18);
    base.scale(1.12, 1, 0.98);
    part.gold.push(base);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU + PI / 10;
      const pet = new THREE.SphereGeometry(0.2, 20, 12);
      pet.scale(1.7, 0.45, 1);
      pet.rotateY(-a);
      pet.translate(Math.cos(a) * 0.86, 0.12, Math.sin(a) * 0.74);
      part.gold.push(pet);
    }
    const ov = cuts().oval;
    const os = 0.46, oy = 0.2 + -ov.bottom * os * 0.5;
    part.ovals.push({ p: [0, oy, 0], s: os, r: [0, 0, 0] });
    const ring = new THREE.TorusGeometry(1, 0.045, 10, 64);
    ring.rotateX(PI / 2);
    ring.scale(os * 1.34, 1, os * 1.03);
    ring.translate(0, oy, 0);
    part.gold.push(ring);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU;
      const ds = 0.085;
      const p = [Math.cos(a) * 0.86, 0.2, Math.sin(a) * 0.68];
      part.diamonds.push({ p, s: ds, r: [0, a, 0] });
      const c2 = new THREE.TorusGeometry(ds * 1.05, 0.02, 8, 24);
      c2.rotateX(PI / 2);
      c2.translate(p[0], p[1], p[2]);
      part.gold.push(c2);
    }
    for (let k = 0; k < 44; k++) {
      const a = (k / 44) * TAU;
      part.beads.push({ p: V(Math.cos(a) * 1.13, 0.05, Math.sin(a) * 0.99), s: 0.062 });
    }
    P.add(part, M(at(0), yawTo(V(0, 0, 1)).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), PI / 2))));
    mark(g, "stones", at(0).add(V(0, 0.2, 0.45)));
    // Main drop under the centrepiece, with its own small drops.
    const d = { gold: [teardrop(1.35, 1.0, 0.11)], rubies: [], diamonds: [], beads: [] };
    const ry = 0.11 + -cuts().round.bottom * 0.24 * 0.5;
    d.rubies.push({ p: [0.78, ry, 0], s: 0.24 });
    const dc = new THREE.TorusGeometry(0.25, 0.03, 10, 36);
    dc.rotateX(PI / 2);
    dc.translate(0.78, ry, 0);
    d.gold.push(dc);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      const p = [0.78 + Math.cos(a) * 0.38, 0.11, Math.sin(a) * 0.38];
      d.diamonds.push({ p, s: 0.06, r: [0, a, 0] });
    }
    for (let k = 0; k < 22; k++) {
      const u = k / 21;
      const a = -PI * 0.85 + u * PI * 1.7;
      d.beads.push({ p: V(0.7 + Math.cos(a) * 0.62, 0.04, Math.sin(a) * 0.5), s: 0.045 });
    }
    P.add(d, M(at(0).add(V(0, 0, 0.92)), yawTo(V(0, 0, 1))));
    for (const side of [-1, 1]) P.add(dropPart(0.62), M(at(0).add(V(side * 0.8, 0, 0.98)), yawTo(V(side * 0.45, 0, 1).normalize())));
  }
  // Outer row: graduated medallions touching, each with a small drop; inner row: smaller ones.
  const nOut = 11;
  const radii = Array.from({ length: nOut }, (_, i) => 0.6 - 0.27 * (i / (nOut - 1)) ** 1.2);
  for (const sg of [-1, 1]) {
    const pos = walk((t) => at(t), 0, cR, radii, 0.03, sg);
    for (const [i, { t, r }] of pos.entries()) {
      P.add(medallion(r, { centre: "ruby", halo: 8 }), M(at(t), yawTo(tangent(t))));
      if (i < nOut - 2) P.add(dropPart(r * 1.15), M(at(t).addScaledVector(outward(t), r * 0.8), yawTo(outward(t))));
    }
    // Inner row of small medallions, alternately ruby and diamond.
    const rIn = Array.from({ length: 13 }, (_, i) => 0.3 - 0.1 * (i / 12));
    const inPos = walk((t) => at(t, 0.98), sg * 0.13, 0.2, rIn, 0.02, sg);
    for (const [i, { t, r }] of inPos.entries()) P.add(medallion(r, { centre: i % 2 ? "diamond" : "ruby", halo: 6, petals: 6 }), M(at(t, 0.98 - 0.0)));
    // Bead strands carrying on towards the back.
    const last = pos[pos.length - 1];
    const beads = walk((t) => at(t, 0.35), last.t, last.r * 0.8, Array.from({ length: 16 }, (_, i) => 0.11 - 0.045 * (i / 15)), 0.01, sg);
    for (const { t, r } of beads) P.beads.push({ p: at(t, 0.35).setY(r), s: r });
  }
  // The matching earrings, inside the U: stud, then a drop with a fringe of beads.
  for (const side of [-1, 1]) {
    const base = V(side * 1.35, 0, -0.9);
    const dir = V(side * 0.12, 0, 1).normalize();
    P.add(medallion(0.52, { centre: "ruby", halo: 8 }), M(base, yawTo(dir)));
    const d = { gold: [teardrop(1.2, 0.9, 0.1)], rubies: [], beads: [] };
    const ry = 0.1 + -cuts().round.bottom * 0.2 * 0.5;
    d.rubies.push({ p: [0.66, ry, 0], s: 0.2 });
    const dc = new THREE.TorusGeometry(0.21, 0.028, 10, 36);
    dc.rotateX(PI / 2);
    dc.translate(0.66, ry, 0);
    d.gold.push(dc);
    for (let k = 0; k < 15; k++) {
      const a = -PI * 0.8 + (k / 14) * PI * 1.6;
      d.beads.push({ p: V(0.62 + Math.cos(a) * 0.62, 0.04, Math.sin(a) * 0.5), s: 0.042 });
    }
    P.add(d, M(base.clone().addScaledVector(dir, 0.5), yawTo(dir)));
  }
  P.build(S, karat, g);
  return onFloor(g);
}

// ------------------------------------------------------------------ shared: height fields

/** Draws on a black canvas (white = raised) and returns a bilinear sampler h(u, v) in 0..1. */
function heightField(w, h, draw, blur = 0) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, w, h);
  draw(g, w, h);
  let src = c;
  if (blur) {
    const c2 = document.createElement("canvas");
    c2.width = w;
    c2.height = h;
    const g2 = c2.getContext("2d");
    g2.filter = `blur(${blur}px)`;
    g2.drawImage(c, 0, 0);
    src = c2;
  }
  const d = src.getContext("2d").getImageData(0, 0, w, h).data;
  const at = (x, y) => d[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4] / 255;
  const f = (u, v) => {
    const x = u * (w - 1), y = v * (h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
  f.canvas = src;
  return f;
}

/** Symmetric arabesque scrolls (vines, spirals, leaves) for relief work; no lettering. */
function drawArabesque(g, w, h) {
  g.save();
  g.translate(w / 2, h / 2);
  g.strokeStyle = "#fff";
  g.fillStyle = "#fff";
  g.lineCap = "round";
  g.lineJoin = "round";
  const S = Math.min(w, h);
  const spiral = (x, y, r0, turns, dir, lw) => {
    g.lineWidth = lw;
    g.beginPath();
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const a = dir * t * turns * TAU;
      const r = r0 * (1 - 0.85 * t);
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.stroke();
  };
  const leaf = (x, y, len, ang) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.5, -len * 0.32, len, 0);
    g.quadraticCurveTo(len * 0.5, len * 0.32, 0, 0);
    g.fill();
    g.restore();
  };
  for (const m of [1, -1]) {
    g.save();
    g.scale(m, 1);
    // Main stem from the bottom centre sweeping up and out into scrolls.
    g.lineWidth = S * 0.028;
    g.beginPath();
    g.moveTo(0, S * 0.36);
    g.bezierCurveTo(S * 0.05, S * 0.12, S * 0.3, S * 0.22, S * 0.3, -S * 0.02);
    g.bezierCurveTo(S * 0.3, -S * 0.22, S * 0.08, -S * 0.3, S * 0.02, -S * 0.12);
    g.stroke();
    spiral(S * 0.155, -S * 0.11, S * 0.09, 1.25, -1, S * 0.022);
    spiral(S * 0.25, S * 0.2, S * 0.07, 1.1, 1, S * 0.018);
    g.lineWidth = S * 0.016;
    g.beginPath();
    g.moveTo(S * 0.06, S * 0.2);
    g.bezierCurveTo(S * 0.12, S * 0.04, S * 0.03, -S * 0.02, S * 0.09, -S * 0.04);
    g.stroke();
    leaf(S * 0.3, -S * 0.02, S * 0.12, -2.2);
    leaf(S * 0.12, S * 0.28, S * 0.11, -0.4);
    leaf(S * 0.04, -S * 0.32, S * 0.1, -1.2);
    leaf(S * 0.33, S * 0.08, S * 0.08, 0.5);
    for (const [x, y, r] of [[0.21, -0.27, 0.018], [0.36, 0.2, 0.016], [0.18, 0.06, 0.014], [0.09, 0.36, 0.014]]) {
      g.beginPath();
      g.arc(x * S, y * S, r * S, 0, TAU);
      g.fill();
    }
    g.restore();
  }
  // Centre rosette.
  g.beginPath();
  g.arc(0, S * 0.02, S * 0.05, 0, TAU);
  g.fill();
  for (let k = 0; k < 8; k++) leaf(0, S * 0.02, S * 0.1, (k / 8) * TAU);
  g.restore();
}

// ------------------------------------------------------------------ 4. temple bead necklace (22K, antique finish)

/** Unit melon bead with granulation, poles along x. */
function templeBead(withGranules = true) {
  const parts = [];
  const nu = 72, nv = 30;
  const body = gridSurface(
    nu,
    nv,
    (i, j) => {
      const ph = (i / nu) * TAU;
      const th = 0.32 + (j / (nv - 1)) * (PI - 0.64);
      const rib = 1 - 0.06 * Math.abs(Math.cos(6 * ph)) ** 0.6 * Math.sin(th);
      return V(Math.cos(th) * 0.92, Math.sin(th) * Math.cos(ph) * rib, Math.sin(th) * Math.sin(ph) * rib);
    },
    { wrapU: true, flip: true },
  );
  parts.push(body);
  for (const sd of [-1, 1]) {
    // Collar at each hole.
    const col = new THREE.TorusGeometry(0.3, 0.075, 12, 40);
    col.rotateY(PI / 2);
    col.translate(sd * 0.86, 0, 0);
    parts.push(col);
    if (withGranules)
      for (const [th, n, r] of [[0.52, 16, 0.06], [0.8, 22, 0.055]]) {
        for (let k = 0; k < n; k++) {
          const ph = ((k + (th > 0.6 ? 0.5 : 0)) / n) * TAU;
          const gr = new THREE.SphereGeometry(r, 10, 7);
          const x = Math.cos(th) * 0.92 * sd, rr = Math.sin(th) * 1.0;
          gr.translate(x, rr * Math.cos(ph), rr * Math.sin(ph));
          parts.push(gr);
        }
      }
  }
  if (withGranules)
    // Granule triangles round the equator.
    for (let k = 0; k < 12; k++) {
      const ph = (k / 12) * TAU;
      for (const [dx, dp] of [[0, 0], [0.11, 0.06], [0.11, -0.06], [-0.11, 0.06], [-0.11, -0.06]]) {
        const gr = new THREE.SphereGeometry(0.05, 10, 7);
        const p2 = ph + dp + PI / 12;
        gr.translate(dx, 1.0 * Math.cos(p2), 1.0 * Math.sin(p2));
        parts.push(gr);
      }
    }
  return merge(parts);
}

function buildTemple(S) {
  const karat = 22;
  const g = new THREE.Group();
  const gold = S.gold(karat, { roughness: 0.2, tint: [0.96, 0.9, 0.82] });
  const A = 4.5, B = 5.0;
  const at = (t) => V(A * Math.sin(t), 0, B * Math.cos(t));
  const tangent = (t) => V(A * Math.cos(t), 0, -B * Math.sin(t)).normalize();
  const bead = templeBead(true);
  const plain = templeBead(false);
  const mats = [], small = [];
  const cR = 1.0;
  for (const sg of [-1, 1]) {
    const radii = Array.from({ length: 20 }, (_, i) => 0.4 - 0.24 * (i / 19) ** 0.9);
    for (const [i, { t, r }] of walk(at, 0, cR, radii, 0.0, sg).entries()) {
      const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), tangent(t));
      (i < 14 ? mats : small).push(M(at(t).setY(r), q, r));
    }
  }
  g.add(instanced(bead, gold, mats));
  g.add(instanced(plain, gold, small));
  // Domed centrepiece: a granulated dome on a lotus of petals, with a fringe of drops.
  const parts = [];
  const dome = lathe(Array.from({ length: 24 }, (_, i) => {
    const t = i / 23;
    return [Math.max(0.0005, 0.78 * Math.cos((t * PI) / 2)), 0.12 + 0.5 * Math.sin((t * PI) / 2)];
  }), 72);
  parts.push(dome);
  parts.push(lathe([[0.0005, 0], [0.92, 0], [0.98, 0.05], [0.94, 0.14], [0.0005, 0.14]], 72));
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * TAU;
    const pet = new THREE.SphereGeometry(0.2, 18, 10);
    pet.scale(1.6, 0.6, 0.9);
    pet.rotateY(-a);
    pet.translate(Math.cos(a) * 0.9, 0.12, Math.sin(a) * 0.9);
    parts.push(pet);
  }
  const gran = [];
  for (const [phi, n] of [[0.25, 30], [0.55, 26], [0.85, 18], [1.15, 12]]) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + phi;
      const rr = 0.78 * Math.cos(phi), y = 0.12 + 0.5 * Math.sin(phi);
      gran.push(M(V(Math.cos(a) * rr, y, Math.sin(a) * rr), new THREE.Quaternion(), 0.055));
    }
  }
  const top = new THREE.SphereGeometry(0.14, 20, 14);
  top.translate(0, 0.66, 0);
  parts.push(top);
  // Fringe of drops towards the front.
  for (let k = 0; k < 9; k++) {
    const a = -PI * 0.42 + (k / 8) * PI * 0.84;
    const d = V(Math.sin(a), 0, Math.cos(a));
    for (const [dist, r] of [[1.12, 0.07], [1.3, 0.09], [1.52, 0.12]]) {
      const sp = new THREE.SphereGeometry(r, 16, 10);
      sp.translate(d.x * dist, r, d.z * dist);
      parts.push(sp);
    }
  }
  const cp = new THREE.Group();
  cp.add(new THREE.Mesh(merge(parts), gold));
  cp.add(instanced(new THREE.SphereGeometry(1, 12, 8), gold, gran));
  cp.position.copy(at(0)).add(V(0, 0, 0.2));
  g.add(cp);
  return onFloor(g);
}

// ------------------------------------------------------------------ 5. floral jhumka earrings (18K, red stones)

function jhumka(S, karat) {
  const P = new Parts();
  // Stud: six petals round a ruby in a collet.
  const stud = { gold: [], rubies: [], beads: [] };
  stud.gold.push(lathe([[0.0005, 0], [0.22, 0], [0.24, 0.05], [0.0005, 0.08]], 40));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    const pet = new THREE.SphereGeometry(0.17, 20, 12);
    pet.scale(1.4, 0.45, 1);
    pet.rotateY(-a);
    pet.translate(Math.cos(a) * 0.28, 0.06, Math.sin(a) * 0.28);
    stud.gold.push(pet);
    stud.beads.push({ p: V(Math.cos(a + PI / 6) * 0.36, 0.05, Math.sin(a + PI / 6) * 0.36), s: 0.04 });
  }
  const rs = 0.2, ry = 0.07 + -cuts().round.bottom * rs * 0.55;
  stud.rubies.push({ p: [0, ry, 0], s: rs });
  const col = new THREE.TorusGeometry(rs * 1.04, 0.03, 10, 36);
  col.rotateX(PI / 2);
  col.translate(0, ry, 0);
  stud.gold.push(col);
  P.add(stud, M(V(0, 0, 0)));
  // Link rings.
  P.gold.push(placed(new THREE.TorusGeometry(0.07, 0.022, 8, 24), { p: [0, 0.06, 0.5], r: [0, PI / 2, 0] }));
  // Bell (axis along +z, lying on its side), hollow, with granule rings and a beaded rim.
  const L = 1.05;
  const prof = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    prof.push([0.08 + 0.55 * t ** 0.75 + 0.05 * t ** 6, t * L]);
  }
  prof.push([0.66, L + 0.02]);
  for (let i = 20; i >= 2; i--) {
    const t = i / 20;
    prof.push([0.04 + 0.55 * t ** 0.75 - 0.03, t * L - 0.01]);
  }
  const bell = lathe(prof, 72);
  const bellParts = [bell];
  const beads = [];
  for (const [t, n, r] of [[0.35, 18, 0.03], [0.6, 24, 0.032], [0.85, 30, 0.034]]) {
    const rr = 0.08 + 0.55 * t ** 0.75 + 0.02;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU;
      beads.push({ p: V(Math.cos(a) * rr, t * L, Math.sin(a) * rr), s: r });
    }
  }
  // Fringe: short strands of beads hanging from the rim.
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * TAU;
    beads.push({ p: V(Math.cos(a) * 0.66, L + 0.07, Math.sin(a) * 0.66), s: 0.045 });
    beads.push({ p: V(Math.cos(a) * 0.68, L + 0.18, Math.sin(a) * 0.68), s: 0.06 });
  }
  const bellPart = { gold: bellParts, beads };
  // Bell axis: from y up (lathe) to +z, starting just past the link.
  const qb = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(0, 0, 1));
  P.add(bellPart, M(V(0, 0.06, 0.55), qb));
  const g = new THREE.Group();
  P.build(S, karat, g);
  return g;
}

function buildEarrings(S) {
  const karat = 18;
  const g = new THREE.Group();
  for (const side of [-1, 1]) {
    const e = jhumka(S, karat);
    // Lying on the table on its side, studs towards each other, so the camera sees the bell's
    // profile and a little of its mouth (not straight into it).
    const tilt = new THREE.Group();
    tilt.add(e);
    tilt.rotation.order = "ZXY";
    tilt.rotation.z = side * deg(78);
    tilt.rotation.x = deg(14);
    tilt.position.set(side * 0.8, 0, side * 0.12);
    g.add(tilt);
  }
  return onFloor(g);
}

// ------------------------------------------------------------------ 6. oval pendant with arabesque relief (21K)

function buildPendant(S) {
  const karat = 21;
  const g = new THREE.Group();
  const gold = S.gold(karat, { roughness: 0.08 });
  const a = 1.0, b = 0.74;
  const H = heightField(1024, 760, drawArabesque, 3);
  // Relief plate: polar grid over the inner oval, displaced by the pattern.
  const nu = 220, nv = 120;
  const plate = gridSurface(
    nu,
    nv,
    (i, j) => {
      const th = (i / nu) * TAU;
      const r = 0.002 + (j / (nv - 1)) * 0.998;
      const x = a * r * Math.cos(th), z = b * r * Math.sin(th);
      const u = x / (2 * a * 1.02) + 0.5, v = z / (2 * b * 1.02) + 0.5;
      const y = 0.09 + 0.05 * (1 - r * r) + 0.055 * H(u, v);
      return V(x, y, z);
    },
    { wrapU: true },
  );
  g.add(new THREE.Mesh(plate, gold));
  g.add(new THREE.Mesh(lathe([[0.0005, 0], [1, 0], [1, 0.1], [0.0005, 0.1]], 96).scale(a, 1, b), gold));
  // Polished frame round the oval and a fine twisted inner ring.
  const ring = (ra, rb, y, n = 360) => Array.from({ length: n }, (_, i) => V(ra * Math.cos((i / n) * TAU), y, rb * Math.sin((i / n) * TAU)));
  const frame = tube(ring(a + 0.1, b + 0.1, 0.11), 0.13, { closed: true, radial: 28 });
  frame.scale(1, 0.85, 1);
  g.add(new THREE.Mesh(frame, gold));
  const tw = [];
  for (const k of [0, 1]) {
    const n = 900;
    tw.push(
      tube(
        Array.from({ length: n }, (_, i) => {
          const th = (i / n) * TAU, ph = th * 70 + k * PI;
          const r = 1 + (0.022 * Math.cos(ph)) / a;
          return V(a * 0.985 * r * Math.cos(th), 0.15 + 0.022 * Math.sin(ph), b * 0.985 * r * Math.sin(th));
        }),
        0.022,
        { closed: true, radial: 10 },
      ),
    );
  }
  g.add(new THREE.Mesh(merge(tw), gold));
  // Bail at the top (−z), lying flat.
  const bail = new THREE.TorusGeometry(0.26, 0.075, 18, 48);
  bail.scale(1, 1.3, 1);
  bail.rotateX(PI / 2);
  bail.translate(0, 0.1, -(b + 0.48));
  const link = new THREE.TorusGeometry(0.12, 0.05, 14, 32);
  link.rotateY(PI / 2);
  link.translate(0, 0.12, -(b + 0.2));
  g.add(new THREE.Mesh(merge([bail, link]), gold));
  return onFloor(g);
}

// ------------------------------------------------------------------ 7. Italian link bracelet (18K) with a box clasp

function buildBracelet(S) {
  const karat = 18;
  const g = new THREE.Group();
  const gold = S.gold(karat, { roughness: 0.075 });
  const outer = new THREE.Shape().absellipse(0, 0, 0.44, 0.27, 0, TAU, false);
  outer.holes.push(new THREE.Path().absellipse(0, 0, 0.27, 0.12, 0, TAU, true));
  const link = extrude(outer, 0.1, 0.04, { curveSegments: 48, bevelSegments: 5 });
  const n = 36, R = 3.05;
  const path = (t) => V(R * 1.04 * Math.cos(t), 0, R * 0.96 * Math.sin(t));
  const mats = [];
  const up = V(0, 1, 0);
  const gapA = PI / 2; // the clasp sits at the front (+z)
  const span = TAU - 0.62;
  for (let k = 0; k < n; k++) {
    const t = gapA + 0.31 + (k / (n - 1)) * span;
    const p = path(t);
    const T = V().subVectors(path(t + 0.01), path(t - 0.01)).normalize();
    const N = V().crossVectors(up, T).normalize();
    const base = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(T, N, up));
    // Neighbouring links tilt opposite ways round the chain's line so they hook through each other.
    base.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), (k % 2 ? 1 : -1) * deg(30)));
    mats.push(M(p.setY(0.16), base));
  }
  g.add(instanced(link, gold, mats));
  // Box clasp: a polished box with an engraved line and a thumb tab, joined by end links.
  const parts = [];
  const box = extrude(roundedRectShape(1.0, 0.46, 0.12), 0.3, 0.06, { curveSegments: 16 });
  box.rotateX(-PI / 2);
  box.translate(0, 0.15, 0);
  parts.push(box);
  const line = extrude(roundedRectShape(0.03, 0.4, 0.01), 0.04, 0.008);
  line.rotateX(-PI / 2);
  line.translate(0.18, 0.305, 0);
  parts.push(line);
  const tab = new THREE.SphereGeometry(0.09, 16, 10);
  tab.scale(1, 0.7, 1.4);
  tab.translate(-0.12, 0.2, 0.25);
  parts.push(tab);
  for (const sd of [-1, 1]) {
    const lr = new THREE.TorusGeometry(0.13, 0.04, 10, 28);
    lr.translate(sd * 0.6, 0.15, 0);
    parts.push(lr);
  }
  const c = path(gapA);
  const clasp = merge(parts);
  clasp.rotateY(0);
  g.add(new THREE.Mesh(placed(clasp, { p: [c.x, 0, c.z] }), gold));
  mark(g, "clasp", V(c.x, 0.2, c.z));
  return onFloor(g);
}

// ------------------------------------------------------------------ 9. pure gold baby bangle (24K), engraved

function buildBaby(S) {
  const karat = 24;
  const g = new THREE.Group();
  const R = 2.0, t = 0.32, w = 0.44;
  // A repeating vine engraved round the outside (the outer face is v = 0.5 of the section).
  const motif = (ctx, W, Hh) => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, Hh);
    ctx.strokeStyle = "#000";
    ctx.fillStyle = "#000";
    ctx.lineCap = "round";
    ctx.lineWidth = Hh * 0.035;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const y = Hh / 2 + Math.sin((x / W) * TAU) * Hh * 0.17;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (const [x0, sg] of [[0.25, -1], [0.75, 1]]) {
      const x = x0 * W, y = Hh / 2 + Math.sin(x0 * TAU) * Hh * 0.17;
      ctx.save();
      ctx.translate(x, y);
      for (let k = 0; k < 5; k++) {
        ctx.save();
        ctx.rotate((k / 5) * TAU);
        ctx.beginPath();
        ctx.ellipse(0, -Hh * 0.075, Hh * 0.035, Hh * 0.07, 0, 0, TAU);
        ctx.lineWidth = Hh * 0.022;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      for (const dx of [-0.1, 0.1]) {
        ctx.save();
        ctx.translate(x + dx * W, Hh / 2 + Math.sin((x0 + dx) * TAU) * Hh * 0.17);
        ctx.rotate(sg * (dx > 0 ? 0.7 : -0.7) + (sg > 0 ? PI : 0));
        ctx.beginPath();
        ctx.ellipse(0, -Hh * 0.09, Hh * 0.03, Hh * 0.08, 0, 0, TAU);
        ctx.lineWidth = Hh * 0.02;
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.lineWidth = Hh * 0.02;
    for (const y of [0.1, 0.9]) {
      ctx.beginPath();
      ctx.moveTo(0, y * Hh);
      ctx.lineTo(W, y * Hh);
      ctx.stroke();
    }
    ctx.filter = "blur(1px)";
    ctx.drawImage(ctx.canvas, 0, 0);
  };
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  motif(c.getContext("2d"), 1024, 512);
  const bump = new THREE.CanvasTexture(c);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  const dv = 0.2;
  bump.repeat.set(14, 1 / (2 * dv));
  bump.offset.set(0, -(0.5 - dv) / (2 * dv));
  bump.anisotropy = 8;
  const gold = S.gold(karat, { roughness: 0.1, bumpMap: bump, bumpScale: 1.6 });
  const sec = superEllipse(t / 2, w / 2, 2.25, 56, PI).map(([x, y]) => [x + t / 2, y]);
  g.add(new THREE.Mesh(sweepLoop(R, 480, () => sec), gold));
  return onFloor(g);
}

// ------------------------------------------------------------------ 10. men's signet ring (22K), engraved initial

function buildSignet(S) {
  const karat = 22;
  const g = new THREE.Group();
  const R = 0.98;
  const satin = S.gold(karat, { roughness: 0.24 });
  const band = sweepLoop(R, 360, (th) => {
    const top = Math.max(0, Math.cos(th - PI / 2));
    const k = top ** 3;
    const t = 0.2 + 0.26 * k, w = 0.46 + 0.62 * k ** 1.5;
    return superEllipse(t / 2, w / 2, 2.6, 48).map(([x, y]) => [x + t / 2, y]);
  });
  band.rotateX(-PI / 2);
  g.add(new THREE.Mesh(band, satin));
  // The face: an oval cushion with a serif initial engraved into it.
  const fa = 0.6, fb = 0.72; // half sizes across (x) and along the finger (z)
  const H = heightField(800, 960, (ctx, W, Hh) => {
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${Math.round(Hh * 0.62)}px "DejaVu Serif", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", W / 2, Hh * 0.53);
    ctx.lineWidth = W * 0.012;
    ctx.strokeStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(W / 2, Hh / 2, W * 0.43, Hh * 0.43, 0, 0, TAU);
    ctx.stroke();
  }, 2);
  const topY = R + 0.46;
  const nu = 200, nv = 90;
  const face = gridSurface(
    nu,
    nv,
    (i, j) => {
      const th = (i / nu) * TAU;
      const s = j / (nv - 1);
      // r runs over the top, then rolls over the edge and down the side.
      const r = Math.min(1, 0.002 + s * 1.15);
      const edge = Math.max(0, s * 1.15 - 1) / 0.15; // 0..1 down the side
      const x = fa * r * Math.cos(th) * (1 + 0.04 * Math.sin(edge * PI * 0.5)), z = fb * r * Math.sin(th) * (1 + 0.04 * Math.sin(edge * PI * 0.5));
      const u = x / (2 * fa) + 0.5, v = 1 - (z / (2 * fb) + 0.5);
      let y = topY + 0.03 * (1 - r * r) - (r > 0.9 ? ((r - 0.9) / 0.1) ** 2 * 0.04 : 0);
      if (edge > 0) y = topY - 0.04 - edge * 0.32;
      else y -= 0.035 * H(u, v);
      return V(x, y, z);
    },
    { wrapU: true },
  );
  g.add(new THREE.Mesh(face, S.gold(karat, { roughness: 0.06 })));
  return onFloor(g);
}

// ------------------------------------------------------------------ catalogue

export const PIECES = {
  bangle: {
    karat: 22,
    build: buildKada,
    view: { az: 56, el: 15, fov: 18, fill: 0.72, lift: 0.0 },
    spinView: { az: 0, el: 14, fov: 18, fill: 0.74 },
    closeups: { hallmark: { target: "hallmark", az: 0, el: 62, span: 1.7, fov: 18 } },
  },
  ring: {
    karat: 21,
    build: buildRing,
    view: { az: 34, el: 18, fov: 18, fill: 0.7 },
    spinView: { az: 0, el: 16, fov: 18, fill: 0.72 },
  },
  chain: {
    karat: 22,
    build: buildChain,
    view: { az: 12, el: 56, fov: 20, fill: 0.74 },
    closeups: { clasp: { target: "clasp", az: 10, el: 42, span: 2.6, fov: 18 } },
  },
  necklace: {
    karat: 22,
    build: buildTemple,
    view: { az: 0, el: 56, fov: 20, fill: 0.76 },
  },
  earrings: {
    karat: 18,
    build: buildEarrings,
    view: { az: 18, el: 48, fov: 18, fill: 0.72 },
  },
  pendant: {
    karat: 21,
    build: buildPendant,
    view: { az: 14, el: 50, fov: 18, fill: 0.7 },
  },
  bracelet: {
    karat: 18,
    build: buildBracelet,
    view: { az: 8, el: 50, fov: 18, fill: 0.74 },
    closeups: { clasp: { target: "clasp", az: 12, el: 38, span: 2.6, fov: 18 } },
  },
  "baby-bangle": {
    karat: 24,
    build: buildBaby,
    view: { az: 10, el: 36, fov: 18, fill: 0.7 },
  },
  signet: {
    karat: 22,
    build: buildSignet,
    view: { az: 30, el: 30, fov: 18, fill: 0.68 },
  },
  set: {
    karat: 22,
    build: buildSet,
    view: { az: 0, el: 58, fov: 20, fill: 0.78 },
    closeups: { stones: { target: "stones", az: 4, el: 46, span: 3.4, fov: 18 } },
  },
};
