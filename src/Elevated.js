// Things up in the air, the way KL has them:
//   the E99 city extension: an elevated expressway (like DUKE / AKLEH) that
//   climbs off the E99 right after the toll plaza, runs above the street
//   north of the plaza on piers in the road's centre line, swings north and
//   dives into a tunnel at the north edge (Terowong Bukit). Cars use it
//   (RouteTraffic), and so can you: ride up the ramp.
//   the LRT: a guideway 15 m up along the avenue at x = -90, three stations
//   with lifts down to the street, and a three-car train that runs end to
//   end, stopping at each station. Board it at a station (E) and get off
//   at any other.
//
// Decks, parapets and the guideway are swept along their centre lines (one
// mesh each), piers and lamps go into the city's instanced batches, and the
// colliders are tilted boxes, one per 4 m piece.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { toonMaterial, PALETTE as P } from './ToonStyle.js';
import { HIGHWAY } from './Countryside.js';

export const DECK_Y = 9.5, DECK_HALF = 8, LRT_Y = 15, LRT_X = -90;
export const LRT_STATIONS = [{ name: 'STESEN BUKIT', z: -150 }, { name: 'STESEN PASAR', z: 90 }, { name: 'STESEN PANTAI', z: 210 }];
const LRT_Z0 = -300, LRT_Z1 = 248;
const smooth = (t) => t * t * (3 - 2 * t);

// ---- the expressway's centre line (x, z, y), sampled every ~4 m --------------------
function flyoverLine() {
    const Z = HIGHWAY.z, pts = [];
    const push = (x, z, y) => { const last = pts[pts.length - 1]; if (!last || Math.hypot(x - last[0], z - last[1]) > .5) pts.push([x, z, y]); };
    const RAMP0 = -425, RAMP1 = -342;
    for (let x = RAMP0; x <= RAMP1; x += 4) push(x, Z, DECK_Y * smooth((x - RAMP0) / (RAMP1 - RAMP0)));
    for (let x = RAMP1; x <= 125; x += 4) push(x, Z, DECK_Y);
    const cx = 125, cz = Z - 25, R = 25; // left turn to head north along x = 150
    for (let a = 0; a <= 1.0001; a += 1 / 10) { const t = Math.PI / 2 * a; push(cx + Math.sin(t) * R, cz + Math.cos(t) * R, DECK_Y); }
    for (let z = cz; z >= -336; z -= 4) push(150, z, DECK_Y);
    return pts;
}
export const FLYOVER = flyoverLine();

// Offset a 3D polyline sideways (right-hand side of travel, as in the city).
export function offsetLine(pts, off) {
    return pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
        return [p[0] - dz / d * off, p[1] + dx / d * off, p[2]];
    });
}

// Sweep a closed 2D profile [[u (left+), v (up+)]] along a 3D path -> mesh.
function sweep(path, profile, color, { cap = true } = {}) {
    const pos = [];
    const frames = path.map((p, i) => {
        const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
        return { x: p[0], z: p[1], y: p[2], lx: -dz / d, lz: dx / d };
    });
    const at = (f, [u, v]) => [f.x + f.lx * u, f.y + v, f.z + f.lz * u];
    for (let i = 1; i < frames.length; i++) {
        const A = frames[i - 1], B = frames[i];
        for (let k = 0; k < profile.length; k++) {
            const p0 = profile[k], p1 = profile[(k + 1) % profile.length];
            const a0 = at(A, p0), a1 = at(A, p1), b0 = at(B, p0), b1 = at(B, p1);
            pos.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
        }
    }
    if (cap) for (const f of [frames[0], frames[frames.length - 1]]) { // end caps (fan)
        const c = profile.map(p => at(f, p));
        for (let k = 1; k < c.length - 1; k++) pos.push(...c[0], ...c[k], ...c[k + 1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, toonMaterial({ color, side: THREE.DoubleSide }));
    m.castShadow = true; m.receiveShadow = true;
    return m;
}

// Tilted static boxes following a path (one per piece).
function pathColliders(city, path, halfWidth, thick, lift = 0, uOff = 0) {
    const phys = city.physics;
    for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        const dx = b[0] - a[0], dz = b[1] - a[1], dy = b[2] - a[2], len = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, len);
        const lx = -dz / len, lz = dx / len;
        const body = new CANNON.Body({ mass: 0, material: phys.groundMaterial, collisionFilterGroup: phys.FILTER_TERRAIN });
        body.addShape(new CANNON.Box(new CANNON.Vec3(halfWidth, thick / 2, Math.hypot(len, dy) / 2 + .15)));
        body.position.set((a[0] + b[0]) / 2 + lx * uOff, (a[2] + b[2]) / 2 + lift - thick / 2, (a[1] + b[1]) / 2 + lz * uOff);
        body.quaternion.setFromEuler(pitch, yaw, 0, 'YXZ');
        phys.world.addBody(body); city.alwaysBodies.push(body);
    }
}

export function buildElevated(city) {
    const B = city.batches, group = new THREE.Group(); group.name = 'Elevated';
    const CONCRETE = 0xcfcac0, ASPHALT = 0x3b3d46, STEEL = 0x9aa1a9;
    // ---- expressway ------------------------------------------------------------------
    const F = FLYOVER;
    group.add(sweep(F, [[-DECK_HALF, -1.3], [DECK_HALF, -1.3], [DECK_HALF, 0], [-DECK_HALF, 0]], CONCRETE));
    group.add(sweep(F, [[-7.6, 0], [7.6, 0], [7.6, .04], [-7.6, .04]], ASPHALT, { cap: false }));
    for (const s of [-1, 1]) group.add(sweep(F, s < 0 ? [[-8, 0], [-7.6, 0], [-7.6, 1.15], [-8, 1.15]] : [[7.6, 0], [8, 0], [8, 1.15], [7.6, 1.15]], 0xe4e0d6));
    group.add(sweep(F, [[-.3, 0], [.3, 0], [.18, .85], [-.18, .85]], 0xe4e0d6));                 // median barrier
    for (const s of [-1, 1]) group.add(sweep(F, [[s * 1.1 - .08, .041], [s * 1.1 + .08, .041], [s * 1.1 + .08, .05], [s * 1.1 - .08, .05]], 0xffc83a, { cap: false })); // yellow edge lines
    pathColliders(city, F, DECK_HALF, 1.3);
    for (const s of [-1, 1]) pathColliders(city, F, .2, 1.15, 1.15, s * 7.8);
    pathColliders(city, F, .3, .85, .85);
    // lane dashes on the level part
    for (let i = 1; i < F.length; i++) {
        const a = F[i - 1], b = F[i];
        if (a[2] < DECK_Y - .01 || i % 2) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz), lx = -dz / d, lz = dx / d, yaw = Math.atan2(dx, dz);
        for (const u of [-3.8, 3.8]) B.flat.add((a[0] + b[0]) / 2 + lx * u, DECK_Y + .06, (a[1] + b[1]) / 2 + lz * u, .22, .02, 2.6, P.white, yaw);
    }
    // piers: on the road's centre line, clear of crossings (where cars turn)
    let lastPier = -99;
    F.forEach((p, i) => {
        if (p[2] < 3) return;
        const s = i * 4;
        if (s - lastPier < 26) return;
        const inCity = p[0] > -338;
        if (inCity) {
            const onX = Math.abs(((p[0] + 30) % 60 + 60) % 60 - 30), onZ = Math.abs(((p[1] + 30) % 60 + 60) % 60 - 30);
            // distance to the nearest crossing centre (crossings sit at x, z = 30 mod 60)
            const nearCross = Math.hypot(30 - onX, 30 - onZ) < 18 || (onX > 18 && onZ > 18);
            if (nearCross) return;
        }
        lastPier = s;
        const h = p[2] - 1.3;
        B.cyl.add(p[0], h / 2, p[1], 1.6, h, 1.6, CONCRETE);
        const a = F[Math.max(0, i - 1)], b = F[Math.min(F.length - 1, i + 1)], yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
        B.detail.add(p[0], h - .5, p[1], 12, 1, 2.2, CONCRETE, yaw + Math.PI / 2);
        city.boxBody(p[0], h / 2, p[1], 1.6, h, 1.6, 0, true);
    });
    // lamps on the parapets, and a green sign by the tunnel
    F.forEach((p, i) => {
        if (i % 10 || p[2] < 4) return;
        const a = F[Math.max(0, i - 1)], b = F[Math.min(F.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, lx = -(b[1] - a[1]) / d, lz = (b[0] - a[0]) / d;
        const s = (i / 10) % 2 ? 1 : -1, x = p[0] + lx * 7.8 * s, z = p[1] + lz * 7.8 * s;
        B.cyl.add(x, p[2] + 3.6, z, .16, 6, .16, STEEL);
        B.detail.add(x - lx * s * 1.2, p[2] + 6.6, z - lz * s * 1.2, .25, .2, .25, STEEL);
        B.ball.add(x - lx * s * 1.6, p[2] + 6.45, z - lz * s * 1.6, .7, .3, .7, 0xfff3b0);
    });
    {   // Terowong Bukit: the tunnel portal at the north edge, in a hill
        const end = F[F.length - 1];
        B.solid.add(end[0], DECK_Y + 4, end[1] - 2, 22, 8, 4, 0x8a8f96);
        B.detail.add(end[0], DECK_Y + 2.6, end[1] - .1, 15, 5.2, .3, 0x111216);
        B.farBall.add(end[0], -6, end[1] - 70, 140, 60, 110, 0x6fbf5a);
        const f = city.frame(end[0], end[1] + 30, Math.PI);
        for (const s of [-1, 1]) f.put('cyl', s * 7, DECK_Y + 4, 0, .3, 8, .3, STEEL);
        f.put('detail', 0, DECK_Y + 7.6, 0, 14.4, .4, .4, STEEL);
        f.plane(city.atlas.sign('TEROWONG BUKIT', 0x1e7a3c, P.white, 'E99 · Utara ↑'), 0, DECK_Y + 6.4, -.25, 9, 2.2);
        const f2 = city.frame(-300, HIGHWAY.z, -Math.PI / 2);
        f2.plane(city.atlas.sign('PUSAT BANDAR', 0x1e7a3c, P.white, 'Lebuhraya Bertingkat E99'), 0, DECK_Y + 5.6, 0, 7, 1.8);
        for (const s of [-1, 1]) f2.put('cyl', s * 7, DECK_Y + 3, -.4, .3, 6, .3, STEEL);
        f2.put('detail', 0, DECK_Y + 6.8, -.4, 14.4, .4, .4, STEEL);
    }

    // ---- LRT guideway --------------------------------------------------------------------
    const L = [];
    for (let z = LRT_Z0; z <= LRT_Z1; z += 4) L.push([LRT_X, z, LRT_Y]);
    group.add(sweep(L, [[-2.6, -1.8], [2.6, -1.8], [2.6, .5], [2.3, .5], [2.3, 0], [-2.3, 0], [-2.3, .5], [-2.6, .5]], 0xe9e6de)); // U-girder
    for (const u of [-.75, .75]) group.add(sweep(L, [[u - .08, 0], [u + .08, 0], [u + .08, .16], [u - .08, .16]], 0x6b7078, { cap: false })); // rails
    pathColliders(city, L, 2.6, 1.8);
    for (let z = LRT_Z0 + 8; z < LRT_Z1; z += 30) {
        const m = ((z + 30) % 60 + 60) % 60;
        if (Math.abs(m - 30) > 19) continue;            // not in a crossing
        B.cyl.add(LRT_X, (LRT_Y - 1.8) / 2, z, 1.3, LRT_Y - 1.8, 1.3, 0xe9e6de);
        B.detail.add(LRT_X, LRT_Y - 2.3, z, 5.6, 1, 1.6, 0xe9e6de);
        city.boxBody(LRT_X, (LRT_Y - 1.8) / 2, z, 1.3, LRT_Y - 1.8, 1.3, 0, true);
    }
    // stations: a platform each side, a canopy, signs, and a lift tower on the sidewalk
    const stations = [];
    for (const st of LRT_STATIONS) {
        for (const s of [-1, 1]) {
            const px = LRT_X + s * 4.6;
            B.solid.add(px, LRT_Y - .5, st.z, 4, 1, 36, 0xd8d3c8);
            city.boxBody(px, LRT_Y - .5, st.z, 4, 1, 36, 0, true);
            B.detail.add(px + s * 1.9, LRT_Y + .6, st.z, .1, 1.2, 36, P.glass);
            city.boxBody(px + s * 1.95, LRT_Y + .6, st.z, .2, 1.2, 36, 0, true);
            for (const dz of [-15, 0, 15]) B.cyl.add(px + s * 1.6, LRT_Y + 2, st.z + dz, .15, 4, .15, STEEL);
            const f = city.frame(px + s * 1.4, st.z, s > 0 ? -Math.PI / 2 : Math.PI / 2);
            f.plane(city.atlas.sign(st.name, 0x2c4fa3, P.white, 'LRT · Laluan Katak'), 0, LRT_Y + 3, -.1, 5, 1.25);
        }
        B.solid.add(LRT_X, LRT_Y + 4.2, st.z, 14, .4, 38, 0x2c4fa3);  // canopy
        // lift tower on the east sidewalk, with a bridge to the platform
        const tx = LRT_X + 9.5; // on the sidewalk strip at the block edge
        B.solid.add(tx, (LRT_Y + 2) / 2, st.z + 14, 3, LRT_Y + 2, 3, 0x2c4fa3);
        B.detail.add(tx - 1.52, 1.4, st.z + 14, .05, 2.4, 1.6, P.glass);
        B.solid.add((tx + LRT_X + 6.6) / 2 - .5, LRT_Y - .5, st.z + 14, tx - LRT_X - 8, 1, 2.6, 0xd8d3c8);
        city.boxBody((tx + LRT_X + 6.6) / 2 - .5, LRT_Y - .5, st.z + 14, tx - LRT_X - 8, 1, 2.6, 0, true);
        const f = city.frame(tx - 1.55, st.z + 14, -Math.PI / 2);
        f.plane(city.atlas.sign('LIF', 0x2c4fa3, P.white, 'ke platform'), 0, 3.2, 0, 1.6, .5);
        stations.push({ ...st, lift: { x: tx - 2, z: st.z + 14 }, top: { x: LRT_X + 4.6, z: st.z + 14 } });
    }
    city.lrt = { stations, x: LRT_X, z0: LRT_Z0, z1: LRT_Z1, y: LRT_Y };
    city.flyover = F;
    city.group.add(group);
    return group;
}

// ---- the train -------------------------------------------------------------------------
export class LrtTrain {
    constructor(world) {
        this.world = world;
        this.z = LRT_STATIONS[0].z; this.v = 0; this.dir = 1; this.wait = 5; this.stopIdx = 0;
        this.riding = false; this.prompt = null;
        world.interactables ||= [];
        world.interactables.push({ test: (p) => this.offer(p), act: () => this.act() });
    }

    build() {
        const g = this.mesh = new THREE.Group(), cars = 3, len = 11.5, gap = .6;
        const body = toonMaterial({ color: 0xf4f6f8 }), blue = toonMaterial({ color: 0x2c4fa3 }), red = toonMaterial({ color: 0xe8202a });
        const glass = new THREE.MeshBasicNodeMaterial({ color: 0x1c2a3a }), lamp = new THREE.MeshBasicNodeMaterial({ color: 0xfff3b0 });
        for (let c = 0; c < cars; c++) {
            const z = (c - 1) * (len + gap), car = new THREE.Group(); car.position.z = z;
            const box = (w, h, d, m, x, y, zz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, zz); o.castShadow = true; car.add(o); return o; };
            box(2.9, 3, len, body, 0, 1.9, 0);
            box(2.94, .9, len - .4, glass, 0, 2.5, 0);
            box(2.96, .3, len, blue, 0, 1.35, 0); box(2.96, .14, len, red, 0, 1.05, 0);
            for (const s of [-1, 1]) for (const dz of [-3, 3]) box(.05, 2.2, 1.4, glass, s * 1.48, 1.9, dz);
            box(2.6, .3, len - 1, blue, 0, 3.5, 0);
            if (c !== 1) { const end = c === 0 ? -1 : 1; box(2.7, 1.2, .3, glass, 0, 2.5, end * (len / 2 + .1)); for (const s of [-1, 1]) box(.4, .25, .1, lamp, s * .9, 1.2, end * (len / 2 + .15)); }
            g.add(car);
        }
        g.traverse(o => { o.raycast = () => {}; });
        this.world.scene.add(g);
    }

    update(dt) {
        if (!this.mesh) this.build();
        const st = LRT_STATIONS, target = st[this.stopIdx].z;
        if (this.wait > 0) {
            this.wait -= dt;
            if (this.wait <= 0) { // next stop; turn back at the ends
                if (this.stopIdx + this.dir < 0 || this.stopIdx + this.dir >= st.length) this.dir *= -1;
                this.stopIdx += this.dir; this.chime(true);
            }
        } else {
            const d = target - this.z, dist = Math.abs(d);
            const want = Math.min(14, Math.sqrt(2 * 1.2 * dist));          // brake to stop on the mark
            this.v += Math.max(-2.5 * dt, Math.min(1.4 * dt, want - this.v));
            this.z += Math.sign(d) * Math.min(dist, this.v * dt);
            if (dist < .05) { this.z = target; this.v = 0; this.wait = 7; this.chime(false); if (this.riding) this.world.showToast?.(`🚆 ${st[this.stopIdx].name} · E to get off`); }
        }
        this.mesh.position.set(LRT_X, LRT_Y, this.z);
        this.hum(dt);
        if (this.riding) {
            const f = this.world.localFrog;
            if (f?.body) { f.body.position.set(LRT_X, LRT_Y + 1.2, this.z); f.body.velocity.set(0, 0, 0); }
        }
    }

    // E: board at a station platform when the train's in, or get off at a stop.
    offer(p) {
        if (this.riding) return this.wait > 0 ? `Turun di ${LRT_STATIONS[this.stopIdx].name} · E` : null;
        const lrt = this.world.city?.lrt;
        if (!lrt || !p) return null;
        for (const s of lrt.stations) {
            if (Math.hypot(p.x - s.lift.x, p.z - s.lift.z) < 2.2 && p.y < 4) return 'Naik lif ke platform · E';
            if (Math.hypot(p.x - s.top.x, p.z - s.top.z) < 2.2 && p.y > LRT_Y - 2) return 'Turun lif · E';
        }
        if (this.wait > 0 && p.y > LRT_Y - 2 && Math.abs(p.x - LRT_X) < 7 && Math.abs(p.z - this.z) < 18) return 'Naik LRT · E';
        return null;
    }
    act() {
        const lrt = this.world.city.lrt, f = this.world.localFrog, p = f?.body?.position;
        if (!p) return;
        if (this.riding) { // off onto the platform
            this.riding = false;
            f.mesh.visible = true;
            p.set(LRT_X + 4.6, LRT_Y + 1, this.z); f.body.velocity.set(0, 0, 0);
            this.world.showToast?.(`🚆 ${LRT_STATIONS[this.stopIdx].name}`);
            return;
        }
        for (const s of lrt.stations) {
            if (Math.hypot(p.x - s.lift.x, p.z - s.lift.z) < 2.2 && p.y < 4) { p.set(s.top.x, LRT_Y + 1, s.top.z); f.body.velocity.set(0, 0, 0); this.ding(); return; }
            if (Math.hypot(p.x - s.top.x, p.z - s.top.z) < 2.2 && p.y > LRT_Y - 2) { p.set(s.lift.x + 1.5, 1.2, s.lift.z); f.body.velocity.set(0, 0, 0); this.ding(); return; }
        }
        if (this.wait > 0) {
            if (f.isRidingScooter) f.currentScooter?.dismount();
            this.riding = true; f.mesh.visible = false;
            this.world.showToast?.('🚆 All aboard! E at the next station to get off.');
        }
    }

    // ---- sounds -----------------------------------------------------------------------------
    ctx() { const a = this.world.audio, c = a?.listener?.context; return c && c.state === 'running' && !a.isMuted ? c : null; }
    hum(dt) {
        const ctx = this.ctx();
        if (!ctx) return;
        if (!this.humNode) {
            const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createPanner();
            o.type = 'sawtooth'; o.frequency.value = 60; f.type = 'lowpass'; f.frequency.value = 400; g.gain.value = 0;
            p.panningModel = 'equalpower'; p.refDistance = 14; p.rolloffFactor = 1.3;
            o.connect(f).connect(g).connect(p).connect(this.world.audio.listener.getInput()); o.start();
            this.humNode = { o, f, g, p };
        }
        const n = this.humNode, t = ctx.currentTime;
        n.p.positionX.value = LRT_X; n.p.positionY.value = LRT_Y; n.p.positionZ.value = this.z;
        n.o.frequency.setTargetAtTime(50 + this.v * 9, t, .2);
        n.f.frequency.setTargetAtTime(300 + this.v * 60, t, .2);
        n.g.gain.setTargetAtTime(this.v > .3 ? .05 + this.v * .006 : .015, t, .3);
    }
    tone(notes) {
        const ctx = this.ctx();
        if (!ctx) return;
        const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 16; p.positionX.value = LRT_X; p.positionY.value = LRT_Y; p.positionZ.value = this.z;
        p.connect(this.world.audio.listener.getInput());
        notes.forEach(([hz, at, len]) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at; o.type = 'sine'; o.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.08, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(p); o.start(t); o.stop(t + len + .05); });
    }
    chime(leaving) { this.tone(leaving ? [[784, 0, .4], [659, .3, .5]] : [[659, 0, .4], [784, .3, .4], [988, .6, .6]]); }
    ding() { this.world.audio?.play?.('tap', { volume: .6 }); }
}
