// Phone Holder + GPS (garage upgrade). While you ride with a job (or a map
// waypoint), the shortest way along the city streets is worked out on the
// road grid (Dijkstra over ~130 crossings, a fraction of a millisecond,
// redone twice a second) and drawn as arrows gliding along the road. A phone
// clipped to the handlebar shows the next turn and how far it is.
// Targets out in the kampung: the route leaves the city by the nearest
// crossing, then the arrows head straight for the spot.
import * as THREE from 'three/webgpu';
import { roadY, groundY } from './CityTerrain.js';
import { heightAt, LAND } from './Countryside.js';

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const MAX_ARROWS = 64, SPACING = 3.2, SHOW_AHEAD = MAX_ARROWS * SPACING;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);

const surfaceY = (x, z) => x < LAND.x1 ? heightAt(x, z) : Math.max(roadY(x, z), groundY(x, z));

export class Gps {
    constructor(world) {
        this.world = world;
        this.route = null; this.recalcIn = 0; this.t = 0; this.screenIn = 0;
        // arrows: flat chevrons
        const s = new THREE.Shape();
        s.moveTo(0, .55); s.lineTo(.62, -.1); s.lineTo(.4, -.3); s.lineTo(0, .12); s.lineTo(-.4, -.3); s.lineTo(-.62, -.1); s.closePath();
        const geo = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); // points along -z after this; we aim it with lookAt-style quats
        geo.rotateY(Math.PI); // tip toward +z
        const mat = new THREE.MeshBasicNodeMaterial({ color: 0x3aa8ff, transparent: true, opacity: .85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
        this.arrows = new THREE.InstancedMesh(geo, mat, MAX_ARROWS);
        this.arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.arrows.frustumCulled = false; this.arrows.raycast = () => {}; this.arrows.renderOrder = 3;
        this.arrows.count = 0; this.arrows.name = 'GPS arrows';
        world.scene.add(this.arrows);
    }

    get active() {
        const w = this.world, f = w.localFrog;
        return !!(w.deliveries?.effects?.gps && f?.isRidingScooter && !w.inGarage && !f.isDead && this.target());
    }
    target() {
        const w = this.world, t = w.deliveries?.target || w.waypoint;
        return t ? { x: t.x, z: t.z } : null;
    }

    // Where a point joins the street grid: the two crossings at the ends of
    // the street it's on (or beside), with the cost of getting to each and
    // the foot point on that street. Off the grid: every crossing, as the crow flies.
    attach(pt, xs, zs) {
        const tr = this.world.traffic, NZ = zs.length;
        const ix = this.nearestIdx(xs, pt.x), iz = this.nearestIdx(zs, pt.z);
        const out = new Map();
        const inGrid = pt.x > xs[0] - 20 && pt.x < xs[xs.length - 1] + 20 && pt.z > zs[0] - 20 && pt.z < zs[zs.length - 1] + 20;
        if (!inGrid) {
            for (let i = 0; i < xs.length; i++) for (let j = 0; j < zs.length; j++) out.set(i * NZ + j, { cost: Math.hypot(xs[i] - pt.x, zs[j] - pt.z) * 1.2, foot: null });
            return out;
        }
        const add = (i, j, foot) => {
            if (!tr.validNode(i, j)) return;
            const c = Math.hypot(xs[i] - foot.x, zs[j] - foot.z) + Math.hypot(foot.x - pt.x, foot.z - pt.z);
            const k = i * NZ + j, o = out.get(k);
            if (!o || c < o.cost) out.set(k, { cost: c, foot });
        };
        const ax = Math.abs(pt.x - xs[ix]), az = Math.abs(pt.z - zs[iz]);
        if (ax <= az || ax < 9) { // beside a north-south street
            const j0 = Math.max(0, Math.min(zs.length - 2, Math.floor((pt.z - zs[0]) / (zs[1] - zs[0]))));
            const foot = { x: xs[ix], z: pt.z };
            add(ix, j0, foot); add(ix, j0 + 1, foot);
        }
        if (az < ax || az < 9) { // beside an east-west street
            const i0 = Math.max(0, Math.min(xs.length - 2, Math.floor((pt.x - xs[0]) / (xs[1] - xs[0]))));
            const foot = { x: pt.x, z: zs[iz] };
            add(i0, iz, foot); add(i0 + 1, iz, foot);
        }
        return out;
    }

    // Shortest path over the street grid from where you are to the target.
    plan(from, to) {
        const tr = this.world.traffic;
        if (!tr?.xs) return null;
        const xs = tr.xs, zs = tr.zs, NZ = zs.length, N = xs.length * NZ;
        const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
        const starts = this.attach(from, xs, zs), ends = this.attach(to, xs, zs);
        for (const [k, s] of starts) dist[k] = s.cost;
        for (;;) { // plain Dijkstra: N is ~130
            let u = -1, best = Infinity;
            for (let i = 0; i < N; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
            if (u < 0) break;
            done[u] = 1;
            const ix = Math.floor(u / NZ), iz = u % NZ;
            for (let d = 0; d < 4; d++) {
                const jx = ix + DIRS[d][0], jz = iz + DIRS[d][1];
                if (!tr.validNode(jx, jz) || tr.closed(ix, iz, d)) continue;
                const v = jx * NZ + jz, nd = best + Math.hypot(xs[jx] - xs[ix], zs[jz] - zs[iz]);
                if (nd < dist[v]) { dist[v] = nd; prev[v] = u; }
            }
        }
        let end = -1, endCost = Infinity;
        for (const [k, e] of ends) if (dist[k] + e.cost < endCost) { endCost = dist[k] + e.cost; end = k; }
        if (end < 0) return null;
        const chain = [];
        for (let i = end; i >= 0; i = prev[i]) chain.push(i);
        chain.reverse();
        const node = (i) => ({ x: xs[Math.floor(i / NZ)], z: zs[i % NZ] });
        const sFoot = starts.get(chain[0])?.foot, eFoot = ends.get(end)?.foot;
        // Don't run to a crossing and come back: if the first two crossings are
        // both ends of your street, start from the second; same at the far end.
        if (chain.length > 1 && sFoot && starts.has(chain[1]) && starts.get(chain[1]).foot === sFoot) chain.shift();
        if (chain.length > 1 && eFoot && ends.has(chain[chain.length - 2]) && ends.get(chain[chain.length - 2]).foot === eFoot) chain.pop();
        const pts = [{ x: from.x, z: from.z }];
        if (sFoot && Math.hypot(sFoot.x - from.x, sFoot.z - from.z) > 1.5) pts.push(sFoot);
        for (const i of chain) pts.push(node(i));
        const fin = ends.get(chain[chain.length - 1])?.foot || eFoot;
        if (fin) pts.push(fin);
        pts.push({ x: to.x, z: to.z });
        return pts;
    }
    nearestIdx(arr, v) { let bi = 0; for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i] - v) < Math.abs(arr[bi] - v)) bi = i; return bi; }

    update(dt) {
        this.t += dt;
        const on = this.active;
        if (!on) { if (this.arrows.count) this.arrows.count = 0; this.route = null; this.setPhone(false); return; }
        const p = this.world.localFrog.body.position, tg = this.target();
        this.recalcIn -= dt;
        if (this.recalcIn <= 0 || !this.route || this.route.tx !== tg.x || this.route.tz !== tg.z) {
            this.recalcIn = .5;
            const pts = this.plan(p, tg);
            this.route = pts && { pts, tx: tg.x, tz: tg.z };
        }
        if (!this.route) { this.arrows.count = 0; return; }
        const pts = this.route.pts;
        pts[0] = { x: p.x, z: p.z };
        // arrows glide along the path
        let n = 0, travelled = 0;
        const shift = (this.t * 6) % SPACING;
        let next = shift;
        for (let i = 0; i < pts.length - 1 && n < MAX_ARROWS; i++) {
            const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z);
            if (len < .01) continue;
            const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
            _q.setFromAxisAngle(_up, Math.atan2(dx, dz));
            while (next <= travelled + len && n < MAX_ARROWS && next < SHOW_AHEAD) {
                const k = next - travelled, x = a.x + dx * k, z = a.z + dz * k;
                if (next > 2.5) { // not right under your wheels
                    const fade = Math.min(1, (SHOW_AHEAD - next) / 20);
                    _s.setScalar(.9 * fade);
                    _p.set(x, surfaceY(x, z) + .07, z);
                    this.arrows.setMatrixAt(n++, _m.compose(_p, _q, _s));
                }
                next += SPACING;
            }
            travelled += len;
        }
        this.arrows.count = n;
        this.arrows.instanceMatrix.needsUpdate = true;
        // the phone: next turn and distance, five times a second
        this.screenIn -= dt;
        if (this.screenIn <= 0) { this.screenIn = .2; this.drawScreen(pts); }
        this.setPhone(true);
    }

    // Next turn along the route: left / right / straight and metres to it.
    nextTurn(pts) {
        let d = 0;
        for (let i = 0; i < pts.length - 2; i++) {
            const a = pts[i], b = pts[i + 1], c = pts[i + 2];
            d += Math.hypot(b.x - a.x, b.z - a.z);
            const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
            let turn = h2 - h1; while (turn > Math.PI) turn -= Math.PI * 2; while (turn < -Math.PI) turn += Math.PI * 2;
            if (Math.abs(turn) > .5 && d > 1.5) return { dir: turn > 0 ? 'left' : 'right', m: d };
        }
        const last = pts[pts.length - 1], prev = pts[pts.length - 2];
        return { dir: 'arrive', m: d + Math.hypot(last.x - prev.x, last.z - prev.z) };
    }

    // ---- the phone on the handlebar ----------------------------------------
    ensurePhone() {
        const sc = this.world.localFrog?.currentScooter;
        if (!sc?.handle) return null;
        if (this.phone && this.phone.userData.on === sc) return this.phone;
        if (this.phone) this.phone.removeFromParent();
        if (!this.canvas) {
            this.canvas = document.createElement('canvas'); this.canvas.width = 128; this.canvas.height = 208;
            const g0 = this.canvas.getContext('2d'); g0.fillStyle = '#10243a'; g0.fillRect(0, 0, 128, 208); // WebGPU can't upload a canvas with no context
            this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
        }
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(.2, .33, .025), new THREE.MeshBasicNodeMaterial({ color: 0x15131c }));
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(.175, .29), new THREE.MeshBasicNodeMaterial({ map: this.tex }));
        screen.position.z = .014;
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(.06, .06, .12), new THREE.MeshBasicNodeMaterial({ color: 0x3a3d44 }));
        clamp.position.set(0, -.16, -.05);
        for (const m of [body, screen, clamp]) { m.raycast = () => {}; g.add(m); }
        // just behind the bar, tilted up toward the rider
        g.position.set(0, .86, .74);
        g.rotation.set(-.85, Math.PI, 0, 'YXZ');
        sc.mesh.add(g);
        sc.mesh.updateMatrixWorld(true);
        sc.handle.attach(g); // turns with the bars
        g.userData.on = sc;
        this.phone = g;
        return g;
    }
    setPhone(show) {
        if (show) { const ph = this.ensurePhone(); if (ph) ph.visible = true; }
        else if (this.phone) this.phone.visible = false;
    }
    drawScreen(pts) {
        if (!this.canvas) return;
        const g = this.canvas.getContext('2d'), W = 128, H = 208, turn = this.nextTurn(pts);
        g.fillStyle = '#10243a'; g.fillRect(0, 0, W, H);
        g.fillStyle = '#1f9e5b'; g.fillRect(0, 0, W, 30);
        g.fillStyle = '#fff'; g.font = '800 15px Outfit, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('HopNav', W / 2, 16);
        // the arrow
        g.save(); g.translate(W / 2, 98);
        g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 12; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath();
        if (turn.dir === 'arrive') { g.arc(0, 0, 22, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.fill(); }
        else {
            const s = turn.dir === 'left' ? -1 : 1;
            g.moveTo(0, 42); g.lineTo(0, 0); g.quadraticCurveTo(0, -18, s * 18, -18); g.lineTo(s * 26, -18); g.stroke();
            g.beginPath(); g.moveTo(s * 40, -18); g.lineTo(s * 22, -36); g.lineTo(s * 22, 0); g.closePath(); g.fill();
        }
        g.restore();
        const m = Math.max(0, Math.round(turn.m / 5) * 5);
        g.font = '800 30px Outfit, Arial'; g.fillText(m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m', W / 2, 168);
        g.font = '700 13px Outfit, Arial'; g.fillStyle = '#9fd0ff';
        g.fillText(turn.dir === 'arrive' ? 'to the spot' : turn.dir === 'left' ? 'then turn left' : 'then turn right', W / 2, 192);
        this.tex.needsUpdate = true;
    }
}
