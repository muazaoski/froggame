// Traffic outside the city grid: the E99 expressway (fast, two lanes each
// way, slowing through the toll plaza) and the kampung roads (kapchai, the
// odd car or lorry, unhurried). Vehicles follow fixed routes (polylines,
// keeping to their side of the road), keep their distance from whoever's
// ahead, brake and honk for a frog in the way, and knock you flying if
// they don't. They're spawned out of your sight and recycled at the end of
// their route. Same vehicle models as the city (TrafficSystem TYPES), drawn
// with two instanced meshes.
import * as THREE from 'three/webgpu';
import { toonMaterial, PALETTE as P } from './ToonStyle.js';
import { TYPES, MAX_PARTS, DEFAULT_WHEEL } from './TrafficSystem.js';
import { RiderInstances, RIDER_COLORS, randomHelmet, SUPERMAN } from './RiderModel.js';
import { HIGHWAY, ROADS } from './Countryside.js';
import { FLYOVER, offsetLine } from './Elevated.js';

const MAX = 36, WHEELS = 6, CAP = 22, RUSH_CAP = 34; // slots; cars on the road normally / in the rush
const REMPIT_COLORS = [0x9bff3a, 0xff3ad1, 0x2ef2ff, 0x1b1b1f, 0xffffff, 0xff7a1a, 0xffe14d];
const COLORS = [P.tomato, P.sky, P.teal, P.white, P.grape, P.mint, P.cobalt, 0x9ad7ff, 0xc0c4cc, 0x2a2a30];
const rnd = (a, b) => a + Math.random() * (b - a);

// A route: points (already offset to the driving side), a speed and the mix of vehicles.
function sideOffset(pts, off) {
    return pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
        // right-hand side of the direction of travel (as in the city)
        return [p[0] - dz / d * off, p[1] + dx / d * off, p[2] || 0];
    });
}
function makeRoute(pts, speed, types, weight) {
    const segs = []; let len = 0;
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push({ a: pts[i - 1], b: pts[i], s0: len, l }); len += l; }
    return { pts, segs, len, speed, types, weight };
}

export class RouteTraffic {
    constructor(world) {
        this.world = world;
        const Z = HIGHWAY.z, x0 = HIGHWAY.x0 - 4, x1 = HIGHWAY.x1 + 4;
        const main = ROADS[0].pts, north = main.filter(p => p[1] <= -30).reverse(), south = main.filter(p => p[1] >= -30);
        const hwTypes = ['car', 'car', 'car', 'taxi', 'van', 'bus', 'foodtruck', 'kapchai'];
        const kgTypes = ['kapchai', 'kapchai', 'kapchai', 'car', 'van', 'rotiman'];
        this.routes = [];
        // The E99: from the tunnel at the north edge of town, along the flyover,
        // down the ramp past the toll, out to the kampung (and back the other way).
        for (const lane of [2.2, 5.8]) {
            const intoTown = offsetLine(FLYOVER, lane), outOfTown = offsetLine([...FLYOVER].reverse(), lane);
            for (const tail of [north, south]) {
                const out = sideOffset(tail, 1.3).slice(1), back = sideOffset([...tail].reverse(), 1.3).slice(0, -1);
                const speed = lane < 4 ? 26 : 22;
                for (const r of [makeRoute([...outOfTown, [x1 - 2, Z - lane, 0], ...out], speed, hwTypes, 3), makeRoute([...back, [x1 - 2, Z + lane, 0], ...intoTown], speed, hwTypes, 3)]) {
                    r.e99 = true; r.lane = lane; this.routes.push(r);
                }
            }
        }
        // Kampung roads, both directions, keeping to the right.
        for (const road of ROADS.slice(1)) {
            this.routes.push(makeRoute(sideOffset(road.pts, 1.3), 10, kgTypes, 1));
            this.routes.push(makeRoute(sideOffset([...road.pts].reverse(), 1.3), 10, kgTypes, 1));
        }
        this.bag = this.routes.flatMap(r => Array(r.weight).fill(r));
        this.cars = [];
        const mat = toonMaterial();
        this.parts = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX * MAX_PARTS);
        this.wheels = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .5, 1, 10), mat, MAX * WHEELS);
        for (const m of [this.parts, this.wheels]) { m.frustumCulled = false; m.castShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); world.scene.add(m); }
        this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
        for (let i = 0; i < MAX * MAX_PARTS; i++) this.parts.setMatrixAt(i, this.zero);
        for (let i = 0; i < MAX * WHEELS; i++) this.wheels.setMatrixAt(i, this.zero);
        this.m = new THREE.Matrix4(); this.pm = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color();
        this.wheelQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
        this.e = new THREE.Euler(); this.q0 = new THREE.Quaternion();
        this.riders = new RiderInstances(world.scene, MAX); // frogs on the kapchai
        // Colour per instance from the start (white until a car is placed): a
        // mesh first drawn without it gets a shader without it (white cars).
        this.parts.setColorAt(0, this.c.setHex(0xffffff)); this.wheels.setColorAt(0, this.c.setHex(0x22222a));
        this.spawnIn = 0;
    }

    // Position and heading at distance s along a route.
    at(route, s, out) {
        let seg = route.segs[route.segs.length - 1];
        for (const g of route.segs) if (s <= g.s0 + g.l) { seg = g; break; }
        const t = Math.max(0, Math.min(1, (s - seg.s0) / seg.l));
        out.x = seg.a[0] + (seg.b[0] - seg.a[0]) * t; out.z = seg.a[1] + (seg.b[1] - seg.a[1]) * t;
        const ya = seg.a[2] || 0, yb = seg.b[2] || 0;
        out.y = ya + (yb - ya) * t;
        out.yaw = Math.atan2(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
        out.pitch = -Math.atan2(yb - ya, seg.l || 1);
        return out;
    }

    update(dt) {
        const w = this.world, frog = w.localFrog, p = frog?.body?.position;
        // The stadium's ring road (Landmarks.js) is built after us: add it once it exists.
        if (!this.ringAdded && w.city?.stadium?.loop) {
            this.ringAdded = true;
            this.routes.push({ ...makeRoute(w.city.stadium.loop, 9, ['car', 'car', 'taxi', 'kapchai', 'van', 'bus'], 2), loop: true, max: 4, near: true });
            this.bag = this.routes.flatMap(r => Array(r.weight).fill(r));
        }
        const show = !!p && !w.inGarage;
        this.parts.visible = this.wheels.visible = show;
        this.riders.setVisible(show);
        if (!show) { if (this.cars.length) this.clear(); return; }
        // Keep the roads busy around you: spawn out of sight, recycle far away.
        this.spawnIn -= dt;
        const rush = w.nightRoads?.rush;
        if (this.spawnIn <= 0 && this.cars.length < (rush ? RUSH_CAP : CAP)) { this.spawnIn = rush ? .15 : .35; this.spawn(p); }
        for (const car of this.cars) this.drive(car, dt, p, frog);
        this.cars = this.cars.filter(c => !c.done);
        this.draw();
    }

    spawn(p) {
        const route = this.bag[Math.floor(Math.random() * this.bag.length)];
        // a point on the route 70-220 m from you, clear of other cars
        for (let k = 0; k < 8; k++) {
            const s = rnd(0, route.len * .9), pos = this.at(route, s, {});
            const d = Math.hypot(pos.x - p.x, pos.z - p.z);
            if (d < (route.near ? 14 : 70) || d > 220) continue;
            if (route.max && this.cars.filter(c => c.route === route).length >= route.max) return;
            if (this.cars.some(c => c.route === route && Math.abs(c.s - s) < 18)) continue;
            const type = route.types[Math.floor(Math.random() * route.types.length)], spec = TYPES[type];
            const color = spec.color ?? COLORS[Math.floor(Math.random() * COLORS.length)];
            const slot = this.freeSlot();
            if (slot < 0) return;
            this.cars.push({ route, s, speed: route.speed * rnd(.8, 1.05), cruise: route.speed * rnd(.85, 1.1), type, spec, parts: spec.parts(color), color, slot, pos, honkAt: 0, done: false,
                riderColor: RIDER_COLORS[Math.floor(Math.random() * RIDER_COLORS.length)], helmet: randomHelmet() });
            this.paint(this.cars[this.cars.length - 1]);
            return;
        }
    }
    paint(car) {
        car.parts.forEach((part, i) => this.parts.setColorAt(car.slot * MAX_PARTS + i, this.c.setHex(part[6])));
        for (let i = 0; i < WHEELS; i++) this.wheels.setColorAt(car.slot * WHEELS + i, this.c.setHex(0x22222a));
        this.parts.instanceColor.needsUpdate = true; this.wheels.instanceColor.needsUpdate = true;
    }

    // A mat rempit gang (NightRoads.js): kapchai in a pack on the E99's fast
    // lane, 110-200 m from you, all at the gang's speed.
    spawnGang(gang, p) {
        const routes = this.routes.filter(r => r.e99 && r.lane < 4);
        for (let tries = 0; tries < 24; tries++) {
            const route = routes[Math.floor(Math.random() * routes.length)];
            const s0 = rnd(60, route.len * .8), pos = this.at(route, s0, {});
            const d = Math.hypot(pos.x - p.x, pos.z - p.z);
            if (d < 110 || d > 200) continue;
            for (let k = 0; k < gang.size; k++) {
                const slot = this.freeSlot();
                if (slot < 0) break;
                const s = s0 - k * 6.5 - Math.random() * 2, spec = TYPES.kapchai, color = REMPIT_COLORS[Math.floor(Math.random() * REMPIT_COLORS.length)];
                const car = { route, s, speed: gang.speed, cruise: gang.speed, type: 'kapchai', spec, parts: spec.parts(color), color, slot, pos: this.at(route, s, {}), honkAt: 0, done: false, active: true,
                    gang, phase: Math.random() * 6.28, amp: rnd(.8, 2.2), lat: 0, wheelie: 0, stunt: null, stuntIn: rnd(.5, 4), hitCd: 0,
                    riderColor: RIDER_COLORS[Math.floor(Math.random() * RIDER_COLORS.length)], helmet: Math.random() < .45 ? null : randomHelmet() };
                this.cars.push(car); gang.cars.push(car); this.paint(car);
            }
            return gang.cars.length > 0;
        }
        return false;
    }

    // Rempit: no braking for anyone, weaving across the lanes, stunts, and a
    // swerve at a frog in the road. Stopped dead by a police roadblock.
    driveGang(car, dt, p, frog) {
        const route = car.route, nr = this.world.nightRoads, rb = nr?.roadblock;
        let want = car.gang.speed;
        if (rb && Math.abs((car.pos.y || 0) - rb.y) < 3.5 && Math.abs(car.pos.z - rb.z) < rb.half + 2) {
            const d = Math.abs(car.pos.x - rb.x);
            if (d < 70) want = Math.min(want, Math.max(0, (d - 14) * .9));
            if (d < 30) { nr.gangCaught(car); car.caughtStop = true; }
        }
        const rate = want < car.speed ? 18 : 6;
        car.speed += Math.max(-rate * dt, Math.min(rate * dt, want - car.speed));
        if (car.caughtStop && car.speed < .5) { car.caughtT = (car.caughtT || 0) + dt; if (car.caughtT > 9 && Math.hypot(car.pos.x - p.x, car.pos.z - p.z) > 60) { car.done = true; car.active = false; this.hideSlot(car.slot); return; } }
        car.s += car.speed * dt;
        if (car.s >= route.len) { car.done = true; car.active = false; this.hideSlot(car.slot); return; }
        this.at(route, car.s, car.pos);
        const yaw = car.pos.yaw, cy = Math.cos(yaw), sy = Math.sin(yaw);
        // weave, or swerve at the frog
        const fx = p.x - car.pos.x, fz = p.z - car.pos.z, ahead = fx * sy + fz * cy, side = fx * cy - fz * sy;
        let target = Math.sin(nr ? nr.t * 1.4 + car.phase : car.phase) * car.amp;
        if (!frog.isDead && ahead > 2 && ahead < 24 && Math.abs(side) < 5 && Math.abs(p.y - (car.pos.y || 0) - .6) < 2.2) target = Math.max(-3.5, Math.min(3.5, side));
        if (car.caughtStop) target = 0;
        car.lat += (target - car.lat) * Math.min(1, dt * 2.6);
        car.pos.x += cy * car.lat; car.pos.z -= sy * car.lat;
        // wheelies and the Superman
        car.stuntIn -= dt;
        if (!car.stunt && car.stuntIn <= 0 && !car.caughtStop) { car.stunt = Math.random() < .3 ? 'superman' : 'wheelie'; car.stuntT = rnd(1.4, 3); }
        if (car.stunt) { car.stuntT -= dt; if (car.stuntT <= 0 || car.caughtStop) { car.stunt = null; car.stuntIn = rnd(1.5, 6); } }
        car.wheelie += ((car.stunt === 'wheelie' ? 1 : 0) - car.wheelie) * Math.min(1, dt * 5);
        // clip the frog; a shout as they go by
        const d = Math.hypot(p.x - car.pos.x, p.z - car.pos.z);
        car.hitCd -= dt;
        if (!frog.isDead && d < 1.4 && Math.abs(p.y - (car.pos.y || 0) - .6) < 1.7 && car.hitCd <= 0 && car.speed > 4) { car.hitCd = 2; nr?.clip(car, frog); }
        if (!car.gang.shouted && d < 18) { car.gang.shouted = true; nr?.gangShout(car); }
        if (d > 300) { car.done = true; car.active = false; this.hideSlot(car.slot); }
    }
    freeSlot() { for (let i = 0; i < MAX; i++) if (!this.cars.some(c => c.slot === i)) return i; return -1; }

    drive(car, dt, p, frog) {
        if (car.gang) return this.driveGang(car, dt, p, frog);
        const route = car.route, nr = this.world.nightRoads;
        let want = car.cruise;
        // Police roadblock: everyone crawls through the cones.
        const rb = nr?.roadblock;
        if (rb && Math.abs((car.pos.y || 0) - rb.y) < 3.5 && Math.abs(car.pos.z - rb.z) < rb.half + 2) {
            const d = Math.abs(car.pos.x - rb.x);
            if (d < 45) want = Math.min(want, 3.5 + Math.max(0, d - 8) * .35);
        }
        // Rush hour: the E99 goes stop-and-go.
        if (nr?.rush && route.e99) want = Math.min(want, nr.jamSpeed(car));
        // Toll plaza: everyone slows to tap their card.
        if (Math.abs(car.pos.x - HIGHWAY.toll) < 26 && Math.abs(car.pos.z - HIGHWAY.z) < HIGHWAY.half + 1) want = Math.min(want, 5 + Math.abs(car.pos.x - HIGHWAY.toll) * .5);
        // Kampung roads (and off the end of the expressway): take it gently.
        if (route.speed < 15 || car.pos.x < HIGHWAY.x1 + 2) want = Math.min(want, route.speed < 15 ? 9 : 11);
        // Keep a gap behind whoever is ahead on the same route.
        for (const o of this.cars) {
            if (o === car || o.route !== route) continue;
            let gap = o.s - car.s;
            if (route.loop && gap < 0) gap += route.len;
            if (gap > 0 && gap < 10 + car.speed * .9) want = Math.min(want, Math.max(0, o.speed - 1));
        }
        // A frog in the road ahead: brake, and lean on the horn.
        const fx = p.x - car.pos.x, fz = p.z - car.pos.z, ahead = fx * Math.sin(car.pos.yaw) + fz * Math.cos(car.pos.yaw), side = Math.abs(fx * Math.cos(car.pos.yaw) - fz * Math.sin(car.pos.yaw));
        if (!frog.isDead && ahead > 0 && ahead < 8 + car.speed * 1.1 && side < car.spec.w / 2 + 1 && Math.abs(p.y - (car.pos.y || 0) - .6) < 2.4) {
            want = 0;
            if (performance.now() > car.honkAt) { car.honkAt = performance.now() + 2500; this.world.audio?.playSpatial?.('far_honk', new THREE.Vector3(car.pos.x, (car.pos.y || 0) + 1, car.pos.z), { volume: 1, refDistance: 12 }); }
        }
        const rate = want < car.speed ? 14 : 4;
        car.speed += Math.max(-rate * dt, Math.min(rate * dt, want - car.speed));
        car.s += car.speed * dt;
        if (car.s >= route.len) { if (route.loop) car.s -= route.len; else { car.done = true; this.hideSlot(car.slot); return; } }
        this.at(route, car.s, car.pos);
        // Recycle cars that have wandered far from you.
        if (Math.hypot(car.pos.x - p.x, car.pos.z - p.z) > 260) { car.done = true; this.hideSlot(car.slot); return; }
        // Hit the frog.
        if (!frog.isDead && car.speed > 3.5 && Math.abs(ahead) < car.spec.l / 2 + .4 && side < car.spec.w / 2 + .4 && p.y - (car.pos.y || 0) < car.spec.h + .5 && p.y - (car.pos.y || 0) > -.6) {
            const dir = new THREE.Vector3(Math.sin(car.pos.yaw), 0, Math.cos(car.pos.yaw));
            const n = new THREE.Vector3(fx, 0, fz).normalize();
            if (frog.hitByVehicle?.(dir.clone().multiplyScalar(car.speed), n, car.speed)) {
                this.world.audio?.playSpatial?.('car_hit', p, { volume: Math.min(1.4, .6 + car.speed / 20), refDistance: 8 });
                car.speed *= .3;
            }
        }
    }

    draw() {
        const { parts, wheels, m, pm, q, v, s } = this;
        for (const car of this.cars) {
            const wh = car.wheelie ? car.wheelie * .45 : 0; // front wheel up, pivoting on the back one
            q.setFromEuler(this.e.set((car.pos.pitch || 0) - wh, car.pos.yaw, 0, 'YXZ'));
            m.compose(v.set(car.pos.x, (car.pos.y || 0) + Math.sin(wh) * .66, car.pos.z), q, s.set(1, 1, 1));
            if (car.spec.rider) this.riders.set(car.slot, m, car.riderColor, car.helmet, car.stunt === 'superman' ? SUPERMAN : undefined); else this.riders.hide(car.slot);
            for (let k = 0; k < MAX_PARTS; k++) {
                const part = car.parts[k];
                if (!part) { parts.setMatrixAt(car.slot * MAX_PARTS + k, this.zero); continue; }
                pm.compose(v.set(part[0], part[1], part[2]), this.q0, s.set(part[3], part[4], part[5]));
                parts.setMatrixAt(car.slot * MAX_PARTS + k, pm.premultiply(m));
            }
            for (let k = 0; k < WHEELS; k++) {
                const wh = car.spec.wheels[k];
                if (!wh) { wheels.setMatrixAt(car.slot * WHEELS + k, this.zero); continue; }
                const ws = car.spec.wheel || DEFAULT_WHEEL;
                pm.compose(v.set(wh[0], ws[0] / 2, wh[1]), this.wheelQ, s.set(ws[0], ws[1], ws[0]));
                wheels.setMatrixAt(car.slot * WHEELS + k, pm.premultiply(m));
            }
        }
        parts.instanceMatrix.needsUpdate = true; wheels.instanceMatrix.needsUpdate = true;
        this.riders.flush();
    }

    hideSlot(slot) {
        this.riders.hide(slot);
        for (let k = 0; k < MAX_PARTS; k++) this.parts.setMatrixAt(slot * MAX_PARTS + k, this.zero);
        for (let k = 0; k < WHEELS; k++) this.wheels.setMatrixAt(slot * WHEELS + k, this.zero);
    }
    clear() { for (const c of this.cars) this.hideSlot(c.slot); this.cars = []; this.parts.instanceMatrix.needsUpdate = true; this.wheels.instanceMatrix.needsUpdate = true; }
}
