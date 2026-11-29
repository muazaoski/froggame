// Street life you see in any Malaysian town: crows pecking on the
// pavement that take off cawing when you get close, stray cats loafing on
// the five-foot way that bolt if you run at them, and now and then a
// biawak (monitor lizard) plodding across the road near the green blocks.
//
// None of them are NPCs: each animal is a few instances in shared
// InstancedMeshes (≈12 draw calls for every animal in town), moved by
// a few lines of code, and recycled around the player as you travel.
import * as THREE from 'three/webgpu';
import { toonMaterial } from './ToonStyle.js';
import { CITY } from './CityGenerator.js';
import { groundY, landmarkAt } from './CityTerrain.js';

const CROWS = 18, CATS = 8, LIZARDS = 2;
const SIDEWALK_Y = .14;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const CAT_COLORS = [0xe8913a, 0xf2efe6, 0x2a2a2e, 0x9a9a9a, 0xd8a36a];

export class Wildlife {
    constructor(world) {
        this.world = world;
        this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion();
        this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.o = new THREE.Vector3();
        this.ready = false;
    }

    // A random spot on a sidewalk ring of a block near (x, z); inner = against the buildings.
    sidewalkSpot(x, z, min, max, inner = false) {
        for (let k = 0; k < 12; k++) {
            const a = Math.random() * Math.PI * 2, d = rnd(min, max);
            const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
            const bi = Math.round(px / CITY.pitch), bj = Math.round(pz / CITY.pitch);
            if (bi < CITY.minI || bi > CITY.maxI || bj < CITY.minJ || bj > CITY.maxJ) continue;
            const kind = this.world.city?.blockKind?.(bi, bj);
            if (kind === 'plaza' || kind === 'skate' || landmarkAt(bi, bj)?.merge) continue;
            const cx = bi * CITY.pitch, cz = bj * CITY.pitch, ring = CITY.block / 2 - (inner ? 2.6 : 1.2);
            const side = Math.floor(Math.random() * 4), u = rnd(-ring + 2, ring - 2);
            const [sx, sz, yaw] = [[u, -ring, 0], [u, ring, Math.PI], [-ring, u, -Math.PI / 2], [ring, u, Math.PI / 2]][side];
            return { x: cx + sx, z: cz + sz, yaw, kind, bi, bj };
        }
        return null;
    }

    build() {
        const scene = this.world.scene;
        const inst = (geo, color, n, cast = true) => { const m = new THREE.InstancedMesh(geo, toonMaterial({ color }), n); m.castShadow = cast; m.frustumCulled = false; m.count = n; scene.add(m); return m; };
        const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
        // Crows: body + head + beak + two wings.
        this.crowMesh = { body: inst(box(.3, .26, .5), 0x1b1b22, CROWS), head: inst(box(.2, .2, .2), 0x1b1b22, CROWS), beak: inst(box(.06, .06, .16), 0x3a3a40, CROWS, false), wing: inst(box(.42, .04, .3), 0x24242c, CROWS * 2, false) };
        // Cats: body, head, two ears, tail (coloured per cat).
        this.catMesh = { body: inst(box(.26, .24, .56), 0xffffff, CATS), head: inst(box(.25, .22, .22), 0xffffff, CATS), ear: inst(new THREE.ConeGeometry(.06, .12, 4), 0xffffff, CATS * 2, false), tail: inst(box(.06, .06, .46), 0xffffff, CATS, false) };
        // Biawak: body, tail, head, four legs, tongue.
        this.lizMesh = { body: inst(box(.36, .2, 1), 0x4a4a32, LIZARDS), tail: inst(box(.14, .1, 1.2), 0x4a4a32, LIZARDS), head: inst(box(.22, .15, .36), 0x55553a, LIZARDS), leg: inst(box(.1, .14, .1), 0x3d3d28, LIZARDS * 4, false), tongue: inst(box(.03, .02, .22), 0xff5a8a, LIZARDS, false) };
        const c = new THREE.Color();
        this.crows = Array.from({ length: CROWS }, (_, k) => ({ k, flock: Math.floor(k / 6), x: 0, y: -99, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, flying: false, t: Math.random() * 5, gone: true }));
        this.cats = Array.from({ length: CATS }, (_, k) => {
            const col = CAT_COLORS[k % CAT_COLORS.length];
            for (const m of [this.catMesh.body, this.catMesh.head, this.catMesh.tail]) m.setColorAt(k, c.setHex(col));
            this.catMesh.ear.setColorAt(k * 2, c.setHex(col)); this.catMesh.ear.setColorAt(k * 2 + 1, c.setHex(col));
            return { k, x: 0, z: 0, yaw: 0, run: 0, sit: Math.random() < .5, t: Math.random() * 9, gone: true, meowAt: 0 };
        });
        for (const m of Object.values(this.catMesh)) if (m.instanceColor) m.instanceColor.needsUpdate = true;
        this.lizards = Array.from({ length: LIZARDS }, (_, k) => ({ k, x: 0, z: 0, yaw: 0, t: Math.random() * 40, gone: true, speed: .8, hissed: 0 }));
        this.ready = true;
    }

    update(dt) {
        const w = this.world, p = w.localFrog?.body?.position;
        if (!p || !w.city) return;
        if (!this.ready) this.build();
        const inside = w.inGarage;
        for (const m of [...Object.values(this.crowMesh), ...Object.values(this.catMesh), ...Object.values(this.lizMesh)]) m.visible = !inside;
        if (inside) return;
        const night = 1 - (w.environment?.state?.daylight ?? 1);
        this.updateCrows(dt, p, night);
        this.updateCats(dt, p);
        this.updateLizards(dt, p, night);
    }

    // ---- crows ------------------------------------------------------------------
    updateCrows(dt, p, night) {
        const M = this.crowMesh, frog = this.world.localFrog;
        const fast = Math.hypot(frog.body.velocity.x, frog.body.velocity.z);
        for (let f = 0; f < 3; f++) {
            const flock = this.crows.filter(c => c.flock === f);
            // Respawn a flock that's gone or far away (crows roost at night: fewer about).
            if (flock.every(c => c.gone) || flock.some(c => !c.flying && Math.hypot(c.x - p.x, c.z - p.z) > 85)) {
                if ((night > .6 && f > 0) || Math.random() > dt * 2) { for (const c of flock) if (!c.flying) c.gone = true; continue; }
                const spot = this.sidewalkSpot(p.x, p.z, 25, 60);
                if (spot) for (const c of flock) Object.assign(c, { x: spot.x + rnd(-2.5, 2.5), z: spot.z + rnd(-2.5, 2.5), y: SIDEWALK_Y + groundY(spot.x, spot.z), yaw: rnd(0, 6.28), flying: false, gone: false, t: rnd(0, 3) });
            }
        }
        for (const c of this.crows) {
            if (c.gone) { this.hide(M.body, c.k); this.hide(M.head, c.k); this.hide(M.beak, c.k); this.hide(M.wing, c.k * 2); this.hide(M.wing, c.k * 2 + 1); continue; }
            c.t += dt;
            const d = Math.hypot(c.x - p.x, c.z - p.z);
            // Too close (or a car coming): the whole flock takes off.
            if (!c.flying && (d < 4.5 || (d < 7 && fast > 6) || this.carNear(c.x, c.z, 5))) this.takeOff(c.flock, p);
            if (c.flying) {
                c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.vy += dt * .6;
                if (c.y > 22 || c.t > 6) c.gone = true;
            } else if (Math.random() < dt * .7) { c.x += rnd(-.25, .25); c.z += rnd(-.25, .25); c.yaw += rnd(-1, 1); } // hop about
            const peck = !c.flying && Math.sin(c.t * 3 + c.k) > .7 ? .5 : 0;
            const hop = c.flying ? 0 : Math.max(0, Math.sin(c.t * 9 + c.k * 2)) * (Math.sin(c.t * .7 + c.k) > .6 ? .06 : 0);
            this.q.setFromEuler(new THREE.Euler(peck, c.yaw, 0, 'YXZ'));
            this.put(M.body, c.k, c.x, c.y + .2 + hop, c.z, this.q);
            this.put(M.head, c.k, c.x, c.y + .34 + hop, c.z, this.q, 0, 0, .28);
            this.put(M.beak, c.k, c.x, c.y + .32 + hop, c.z, this.q, 0, 0, .44);
            const flap = c.flying ? Math.sin(c.t * 22) * .9 : 0;
            for (const s of [-1, 1]) {
                const wq = this.q2.copy(this.q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, s * flap)));
                if (c.flying) this.put(M.wing, c.k * 2 + (s > 0 ? 1 : 0), c.x, c.y + .26, c.z, wq, s * .3, 0, 0); else this.hide(M.wing, c.k * 2 + (s > 0 ? 1 : 0));
            }
        }
        for (const m of Object.values(M)) m.instanceMatrix.needsUpdate = true;
    }

    takeOff(flock, p) {
        let first = true;
        for (const c of this.crows) {
            if (c.flock !== flock || c.flying || c.gone) continue;
            const ax = c.x - p.x, az = c.z - p.z, d = Math.hypot(ax, az) || 1;
            c.flying = true; c.t = rnd(0, .3);
            c.vx = ax / d * rnd(3, 5) + rnd(-1, 1); c.vz = az / d * rnd(3, 5) + rnd(-1, 1); c.vy = rnd(2.5, 4);
            c.yaw = Math.atan2(c.vx, c.vz);
            if (first) { first = false; this.caw(c); }
        }
    }

    carNear(x, z, r) {
        for (const v of this.world.traffic?.vehicles || []) if (v.active && v.speed > 2 && Math.abs(v.pos.x - x) < r && Math.abs(v.pos.z - z) < r) return true;
        return false;
    }

    // ---- cats -------------------------------------------------------------------
    updateCats(dt, p) {
        const M = this.catMesh;
        for (const c of this.cats) {
            if (c.gone || Math.hypot(c.x - p.x, c.z - p.z) > 80) {
                if (Math.random() < dt * 1.5) {
                    const spot = this.sidewalkSpot(p.x, p.z, 20, 55, true);
                    if (spot && spot.kind !== 'cemetery') Object.assign(c, { x: spot.x, z: spot.z, yaw: spot.yaw + rnd(-.6, .6), gone: false, run: 0, sit: Math.random() < .5 });
                }
                if (c.gone) { for (const m of [M.body, M.head, M.tail]) this.hide(m, c.k); this.hide(M.ear, c.k * 2); this.hide(M.ear, c.k * 2 + 1); continue; }
            }
            c.t += dt;
            const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1;
            if (c.run <= 0 && d < 3.2) {
                c.run = rnd(1.4, 2.2); c.yaw = Math.atan2(dx, dz) + rnd(-.5, .5);
                if (performance.now() > c.meowAt) { c.meowAt = performance.now() + 8000; this.meow(c); }
            }
            if (c.run > 0) { c.run -= dt; c.x += Math.sin(c.yaw) * 6 * dt; c.z += Math.cos(c.yaw) * 6 * dt; if (c.run <= 0) c.sit = true; }
            const running = c.run > 0, bob = running ? Math.abs(Math.sin(c.t * 16)) * .08 : 0;
            const sitTilt = !running && c.sit ? -.55 : 0;
            this.q.setFromEuler(new THREE.Euler(sitTilt, c.yaw, 0, 'YXZ'));
            const y = groundY(c.x, c.z) + SIDEWALK_Y + (c.sit && !running ? .2 : .18) + bob;
            this.put(M.body, c.k, c.x, y, c.z, this.q);
            const hq = this.q2.setFromEuler(new THREE.Euler(0, c.yaw + (running ? 0 : Math.sin(c.t * .5 + c.k) * .5), 0, 'YXZ'));
            this.put(M.head, c.k, c.x, y + (c.sit && !running ? .3 : .14), c.z, hq, 0, 0, c.sit && !running ? .12 : .32);
            for (const s of [-1, 1]) this.put(M.ear, c.k * 2 + (s > 0 ? 1 : 0), c.x, y + (c.sit && !running ? .46 : .3), c.z, hq, s * .08, 0, c.sit && !running ? .12 : .32);
            const swish = Math.sin(c.t * (running ? 10 : 2.2) + c.k) * .5;
            const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(running ? .2 : -.9, c.yaw + swish, 0, 'YXZ'));
            this.put(M.tail, c.k, c.x, y + .08, c.z, tq, 0, .05, -.42);
        }
        for (const m of Object.values(M)) m.instanceMatrix.needsUpdate = true;
    }

    // ---- biawak ------------------------------------------------------------------
    updateLizards(dt, p, night) {
        const M = this.lizMesh;
        for (const l of this.lizards) {
            if (l.gone) {
                l.t -= dt;
                if (l.t <= 0 && night < .7) {
                    // They like the green edges: parks, the cemetery, the seafront, gardens.
                    const spot = this.sidewalkSpot(p.x, p.z, 18, 45);
                    if (spot && ['park', 'cemetery', 'seaside', 'houses'].includes(spot.kind)) Object.assign(l, { x: spot.x, z: spot.z, yaw: spot.yaw + Math.PI + rnd(-.3, .3), gone: false, t: 0, speed: .7 });
                    else l.t = 5;
                }
                if (l.gone) { for (const m of [M.body, M.tail, M.head, M.tongue]) this.hide(m, l.k); for (let n = 0; n < 4; n++) this.hide(M.leg, l.k * 4 + n); continue; }
            }
            l.t += dt;
            const d = Math.hypot(l.x - p.x, l.z - p.z);
            if (d < 3 && performance.now() > l.hissed) { l.hissed = performance.now() + 4000; l.speed = 2.2; this.hiss(l); }
            const sway = Math.sin(l.t * 5) * .25;
            l.x += Math.sin(l.yaw) * l.speed * dt; l.z += Math.cos(l.yaw) * l.speed * dt;
            if (l.t > 70 || d > 90) { l.gone = true; l.t = rnd(60, 140); continue; }
            const y = .1 + groundY(l.x, l.z) + (this.onSidewalk(l.x, l.z) ? SIDEWALK_Y : 0);
            this.q.setFromEuler(new THREE.Euler(0, l.yaw + sway * .3, 0, 'YXZ'));
            this.put(M.body, l.k, l.x, y + .08, l.z, this.q);
            this.put(M.head, l.k, l.x, y + .1, l.z, this.q, 0, 0, .66);
            const tq = this.q2.setFromEuler(new THREE.Euler(0, l.yaw - sway, 0, 'YXZ'));
            this.put(M.tail, l.k, l.x, y + .05, l.z, tq, 0, 0, -1.05);
            const flick = Math.sin(l.t * 7) > .6;
            if (flick) this.put(M.tongue, l.k, l.x, y + .08, l.z, this.q, 0, 0, .92); else this.hide(M.tongue, l.k);
            let n = 0;
            for (const fz of [.32, -.32]) for (const s of [-1, 1]) {
                const step = Math.sin(l.t * 6 + n * 1.6) * .08;
                this.put(M.leg, l.k * 4 + n++, l.x, y, l.z, this.q, s * .24, -.02, fz + step);
            }
        }
        for (const m of Object.values(M)) m.instanceMatrix.needsUpdate = true;
    }

    onSidewalk(x, z) {
        const bi = Math.round(x / CITY.pitch), bj = Math.round(z / CITY.pitch);
        return Math.abs(x - bi * CITY.pitch) < CITY.block / 2 && Math.abs(z - bj * CITY.pitch) < CITY.block / 2;
    }

    // ---- helpers ------------------------------------------------------------------
    put(mesh, i, x, y, z, q, ox = 0, oy = 0, oz = 0) {
        this.o.set(ox, oy, oz).applyQuaternion(q);
        this.m4.compose(this.v.set(x + this.o.x, y + this.o.y, z + this.o.z), q, this.s.set(1, 1, 1));
        mesh.setMatrixAt(i, this.m4);
    }
    hide(mesh, i) { this.m4.makeScale(0, 0, 0); mesh.setMatrixAt(i, this.m4); }

    // Little synthesised voices (no samples needed).
    voice(build) {
        const a = this.world.audio, ctx = a?.listener?.context;
        if (!ctx || ctx.state !== 'running' || a.isMuted) return;
        build(ctx, a.listener.getInput(), ctx.currentTime);
    }
    pan(ctx, out, x, z) {
        const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 6; p.rolloffFactor = 1.4;
        p.positionX.value = x; p.positionY.value = 1; p.positionZ.value = z; p.connect(out); return p;
    }
    caw(c) { // a harsh "kaa-kaa"
        this.voice((ctx, out, t) => {
            const dest = this.pan(ctx, out, c.x, c.z);
            for (let n = 0; n < 2; n++) {
                const t0 = t + n * .28, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
                o.type = 'sawtooth'; o.frequency.setValueAtTime(720, t0); o.frequency.exponentialRampToValueAtTime(430, t0 + .2);
                f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 2.5;
                g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.12, t0 + .02); g.gain.exponentialRampToValueAtTime(.001, t0 + .22);
                o.connect(f).connect(g).connect(dest); o.start(t0); o.stop(t0 + .25);
            }
        });
    }
    meow(c) {
        this.voice((ctx, out, t) => {
            const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
            o.type = 'triangle'; o.frequency.setValueAtTime(520, t); o.frequency.linearRampToValueAtTime(880, t + .14); o.frequency.linearRampToValueAtTime(480, t + .42);
            f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.2;
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.08, t + .05); g.gain.linearRampToValueAtTime(0, t + .44);
            o.connect(f).connect(g).connect(this.pan(ctx, out, c.x, c.z)); o.start(t); o.stop(t + .46);
        });
    }
    hiss(l) {
        this.voice((ctx, out, t) => {
            const len = Math.floor(ctx.sampleRate * .5), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
            const s = ctx.createBufferSource(); s.buffer = b;
            const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
            const g = ctx.createGain(); g.gain.value = .12;
            s.connect(f).connect(g).connect(this.pan(ctx, out, l.x, l.z)); s.start(t);
        });
    }
}
