// Road traffic: cars, taxis, vans, buses and food trucks driving in the
// right-hand lane of the street grid, turning at intersections, braking for
// each other and for frogs. Vehicles near the player are simulated; far ones
// are recycled. All vehicles share two instanced meshes (body parts, wheels).
import * as THREE from 'three/webgpu';
import { CITY } from './CityGenerator.js';
import { roadY, slopeAlong, RIVER, mergedAt } from './CityTerrain.js';
import { RiderInstances, RIDER_COLORS, randomHelmet } from './RiderModel.js';
import { PALETTE as P, toonMaterial } from './ToonStyle.js';
import { Config } from './Config.js';
import { HIT_BY_CAR } from './NpcSystem.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { LIGHTS } from './RideLook.js';

// Driver personalities. Calm drivers dawdle and leave space; rushing ones
// speed, tailgate, accelerate hard, gun yellow lights and lean on the horn.
const STYLES = {
    calm:   { mult: [1.0, 1.12], k: 1.1, gap: 3.0, acc: 8,  turn: 8,  patience: 6 },
    normal: { mult: [1.2, 1.38], k: 1.4, gap: 2.6, acc: 11, turn: 9.5, patience: 3 },
    rush:   { mult: [1.45, 1.7], k: 1.75, gap: 2.1, acc: 15, turn: 11, patience: 1.2 },
};
// Perceived brightness of a colour (0..1): a yellow frog stands out at night, a purple one doesn't.
const colorLum = (c) => { const k = new THREE.Color(c ?? 0x4caf50); return .3 * k.r + .59 * k.g + .11 * k.b; };
const _beamColor = new THREE.Color();
const pickOne = list => list[Math.floor(Math.random() * list.length)];
const DRIVER_EXIT = ['HEY! That\'s my car!', 'Oh you did NOT just kick my car!', 'Right. I\'m getting out.', 'You dented it!!', 'That\'s a brand new car!'];
const LATE_SEE = ['WHOA!', 'Where did YOU come from?!', "I can't see a thing!", 'Jeez, a frog!', 'Get some lights, frog!'];
const DIDNT_SEE = ["I DIDN'T SEE YOU!", 'Oh no oh no oh no', "It's so dark!", 'You came out of nowhere!', 'Sorry!! Sorry!!'];
const DRIVER_SCARED = ['AAAH! Psycho frog!', 'Nope nope nope!', 'Not today!', 'Floor it!!'];
const DRIVER_HONK = ['HEY! Watch it!', 'Do you mind?!', 'Kick your own car!', 'Unbelievable!', 'I\'m calling my lawyer!'];
const RIDER_EXIT = ['Woi! Kau tendang motor aku?!', 'Eh eh eh! Siap kau!', 'Turun aku ni!', 'Apa masalah kau, katak?!', 'Kurang asam betul!'];
const COP_CAR = ['That\'s police property!', 'Kicking a cruiser, huh?', 'Big mistake, frog.'];
const MOVE_FROG = ['MOVE IT, FROG!', 'Out of the road!', 'Hop along!', 'Get off the street!'];
const HONK_LINES = ['Come ON!', 'Move it!', 'Any day now!', 'Ugh, traffic...', 'Drive or park!'];

const LANE = 3.8;          // lane centre offset from road centre line
const STOP_BACK = 9;       // lane segment ends this far before the crossing centre
export const MAX_PARTS = 14, MAX_WHEELS = 6;

const GLASS = P.glass, LIGHT = 0xfff3b0, TAIL = 0xff4d4d, INK = P.ink, RIDER = 0x58c25a;
const CAR_COLORS = [P.tomato, P.sky, P.teal, P.pink, P.white, P.grape, P.mint, P.cobalt, P.coral, 0x9ad7ff];

// A kapchai (step-through bike). Its rider is the game's own frog model,
// drawn instanced on top (RiderModel.js).
function kapchaiParts(c) {
    return [
        [0, .42, 0, .3, .12, 1.02, INK], [0, .8, .52, .44, .64, .14, c], [0, .66, .7, .17, .06, .42, c],
        [0, .8, -.42, .42, .36, .72, c], [0, 1.01, -.36, .36, .1, .7, INK], [0, 1.25, .36, .74, .05, .05, INK], [0, 1.0, .44, .06, .5, .06, INK],
        [0, 1.13, .6, .24, .17, .1, c], [0, 1.13, .66, .17, .11, .03, LIGHT], [0, .86, -.79, .2, .08, .04, TAIL],
    ];
}

// Local space: +z forward, y up, origin at road level centre.
export const TYPES = {
    car: {
        w: 2.2, l: 4.4, h: 2.05, cruise: [11, 15], weight: 5,
        parts: c => [[0, .85, 0, 2.2, 1, 4.4, c], [0, 1.65, -.2, 1.9, .8, 2.3, c], [0, 1.65, .97, 1.7, .62, .06, GLASS], [0, 1.65, -1.37, 1.7, .62, .06, GLASS],
            [.96, 1.65, -.2, .06, .6, 2, GLASS], [-.96, 1.65, -.2, .06, .6, 2, GLASS], [.7, .9, 2.21, .4, .25, .06, LIGHT], [-.7, .9, 2.21, .4, .25, .06, LIGHT],
            [.7, .95, -2.21, .4, .2, .06, TAIL], [-.7, .95, -2.21, .4, .2, .06, TAIL], [0, .5, 2.22, 2.24, .22, .1, INK], [0, .5, -2.22, 2.24, .22, .1, INK]],
        wheels: [[1.05, 1.35], [-1.05, 1.35], [1.05, -1.35], [-1.05, -1.35]],
    },
    taxi: {
        w: 2.2, l: 4.4, h: 2.4, cruise: [12, 16], weight: 2, color: P.sun,
        parts: c => [...TYPES.car.parts(c), [0, 2.2, -.2, .9, .32, .45, P.ink]],
        wheels: [[1.05, 1.35], [-1.05, 1.35], [1.05, -1.35], [-1.05, -1.35]],
    },
    van: {
        w: 2.3, l: 4.8, h: 2.7, cruise: [10, 13], weight: 2,
        parts: c => [[0, 1.5, 0, 2.3, 2.4, 4.8, c], [0, 2.1, 2.42, 2, .9, .06, GLASS], [1.16, 2.1, 1.6, .06, .8, 1.1, GLASS], [-1.16, 2.1, 1.6, .06, .8, 1.1, GLASS],
            [1.17, 1.4, -.6, .06, 1.2, 2.6, P.white], [-1.17, 1.4, -.6, .06, 1.2, 2.6, P.white],
            [.75, .9, 2.42, .4, .25, .06, LIGHT], [-.75, .9, 2.42, .4, .25, .06, LIGHT], [.75, 1, -2.42, .35, .25, .06, TAIL], [-.75, 1, -2.42, .35, .25, .06, TAIL]],
        wheels: [[1.1, 1.6], [-1.1, 1.6], [1.1, -1.6], [-1.1, -1.6]],
    },
    foodtruck: {
        w: 2.4, l: 5.6, h: 3.1, cruise: [9, 12], weight: 1, color: P.coral,
        parts: c => [[0, 1.75, -.5, 2.4, 2.9, 4.6, c], [0, 1.25, 2.3, 2.3, 1.9, 1.4, P.white], [0, 1.85, 3.02, 2, .8, .06, GLASS],
            [1.21, 2.1, -.6, .06, 1.1, 2.6, P.ink], [1.6, 2.75, -.6, .9, .1, 2.8, P.sun], [0, 3.35, -.5, 2.2, .35, 3.6, P.sun],
            [.75, .9, 3.02, .35, .22, .06, LIGHT], [-.75, .9, 3.02, .35, .22, .06, LIGHT], [.75, 1, -2.82, .35, .25, .06, TAIL], [-.75, 1, -2.82, .35, .25, .06, TAIL]],
        wheels: [[1.12, 2], [-1.12, 2], [1.12, -1.8], [-1.12, -1.8]],
    },
    bus: {
        w: 2.6, l: 10.5, h: 3.4, cruise: [9, 12], weight: 1, color: P.teal,
        parts: c => [[0, 1.85, 0, 2.6, 3, 10.5, c], [0, 3.42, 0, 2.5, .16, 10.2, P.white], [0, 2.35, 5.26, 2.3, 1.3, .06, GLASS],
            [1.31, 2.4, -.4, .06, 1.05, 8.6, GLASS], [-1.31, 2.4, -.4, .06, 1.05, 8.6, GLASS], [1.32, 1.1, 0, .06, .35, 10.2, P.sun], [-1.32, 1.1, 0, .06, .35, 10.2, P.sun],
            [.85, .95, 5.27, .4, .28, .06, LIGHT], [-.85, .95, 5.27, .4, .28, .06, LIGHT], [.85, 1, -5.27, .4, .28, .06, TAIL], [-.85, 1, -5.27, .4, .28, .06, TAIL],
            [0, 3.05, 5.27, 1.8, .4, .06, INK]],
        wheels: [[1.2, 3.6], [-1.2, 3.6], [1.2, -2.6], [-1.2, -2.6], [1.2, -3.8], [-1.2, -3.8]],
    },
    // Kapchai: the little step-through motorbikes that swarm Malaysian roads.
    kapchai: {
        w: .8, l: 1.9, h: 2.2, cruise: [9, 15], weight: 4, wheel: [.62, .16], rider: true,
        parts: c => kapchaiParts(c),
        wheels: [[0, .66], [0, -.66]],
    },
    // The roti man: a slow kapchai with a big bread box on the back.
    rotiman: {
        w: .95, l: 2.1, h: 2.3, cruise: [5, 7], weight: 1, color: 0x3d9bf5, wheel: [.62, .16], rider: true,
        parts: c => [...TYPES.kapchai.parts(c), [0, 1.28, -1.02, .92, .72, .66, c], [0, 1.3, -1.02, .94, .16, .68, P.sun], [0, 1.72, -1.02, .6, .16, .3, 0xd9a25f]],
        wheels: [[0, .66], [0, -.66]],
    },
    police: {
        w: 2.2, l: 4.6, h: 2.45, cruise: [19, 21], weight: 0, color: P.white,
        // parts 8 and 9 are the light bar (flash red/blue while chasing)
        parts: () => [[0, .85, 0, 2.2, 1, 4.6, P.white], [0, 1.65, -.2, 1.9, .8, 2.3, P.navy], [0, 1.65, .97, 1.7, .62, .06, GLASS], [0, 1.65, -1.37, 1.7, .62, .06, GLASS],
            [.96, 1.65, -.2, .06, .6, 2, GLASS], [-.96, 1.65, -.2, .06, .6, 2, GLASS], [.7, .9, 2.31, .4, .25, .06, LIGHT], [-.7, .9, 2.31, .4, .25, .06, LIGHT],
            [-.45, 2.18, -.2, .8, .24, .45, 0xff3b3b], [.45, 2.18, -.2, .8, .24, .45, 0x3b6bff],
            [1.11, .95, 0, .06, .42, 3.8, P.navy], [-1.11, .95, 0, .06, .42, 3.8, P.navy], [0, .5, 2.32, 2.24, .22, .1, INK], [0, .5, -2.32, 2.24, .22, .1, INK]],
        wheels: [[1.05, 1.4], [-1.05, 1.4], [1.05, -1.4], [-1.05, -1.4]],
    },
};
const TYPE_BAG = Object.entries(TYPES).flatMap(([name, t]) => Array(t.weight).fill(name));
const LIGHT_RED = new THREE.Color(0xff3b3b), LIGHT_BLUE = new THREE.Color(0x3b6bff), LIGHT_OFF = new THREE.Color(0x3a3a48);
const SIGNAL_CYCLE = 20;
const LAMP_RED = new THREE.Color(0xff3030), LAMP_YELLOW = new THREE.Color(0xffc21a), LAMP_GREEN = new THREE.Color(0x2bff6a), LAMP_OFF = new THREE.Color(0x2b2a36);
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N E S W (x, z)

const _m = new THREE.Matrix4(), _part = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _t = new THREE.Vector3();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _pitchE = new THREE.Euler();
export const DEFAULT_WHEEL = [.84, .36]; // diameter, width
const _wheelRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _yAxis = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1), _rockQ = new THREE.Quaternion();

class Vehicle {
    constructor(slot) {
        this.slot = slot;
        this.active = false;
        this.pos = new THREE.Vector3();
        this.fwd = new THREE.Vector3(0, 0, 1);
        this.vel = new THREE.Vector3();
    }
}

export class TrafficSystem {
    constructor(world) {
        this.world = world;
        const xs = [], zs = [];
        for (let i = CITY.minI; i <= CITY.maxI + 1; i++) xs.push((i - .5) * CITY.pitch);
        for (let j = CITY.minJ; j <= CITY.maxJ + 1; j++) zs.push((j - .5) * CITY.pitch);
        this.xs = xs; this.zs = zs;
        const n = Config.trafficCount + Config.policeMaxCars;
        this.vehicles = Array.from({ length: n }, (_, k) => new Vehicle(k));
        // The last slots are reserved for police cruisers (dispatched by PoliceSystem).
        for (let k = Config.trafficCount; k < n; k++) this.vehicles[k].policeSlot = true;

        const material = toonMaterial();
        this.parts = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, n * MAX_PARTS);
        this.wheels = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .5, 1, 10), material, n * MAX_WHEELS);
        this.riders = new RiderInstances(world.scene, n); // frogs on the bikes
        for (const mesh of [this.parts, this.wheels]) {
            mesh.name = 'Traffic';
            mesh.frustumCulled = false;
            mesh.castShadow = true; mesh.receiveShadow = true;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            for (let i = 0; i < mesh.count; i++) { mesh.setMatrixAt(i, _zero); mesh.setColorAt(i, new THREE.Color(INK)); }
            mesh.instanceColor.needsUpdate = true;
            world.scene.add(mesh);
        }
        this.recycleTimer = 0;
        this.crossings = new Map(); // node key -> Set of vehicles in it
        this.buildSignals();
        this.buildHeadlights(n);
    }

    // Headlight beams: a soft additive cone on the road in front of each car,
    // shown at night and in fog (EnvironmentCycle calls setHeadlights).
    buildHeadlights(n) {
        this.headlightLevel = 0;
        let map = null;
        if (typeof document !== 'undefined') {
            const c = document.createElement('canvas'); c.width = 64; c.height = 128;
            const g = c.getContext('2d');
            const grad = g.createLinearGradient(0, 128, 0, 0);
            grad.addColorStop(0, 'rgba(255,255,255,.95)'); grad.addColorStop(.6, 'rgba(255,255,255,.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.beginPath(); g.moveTo(22, 128); g.lineTo(42, 128); g.lineTo(64, 0); g.lineTo(0, 0); g.closePath(); g.fill();
            map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
            // No flip: the canvas bottom (narrow, bright) must land at the lamp end of
            // the plane (local -z after rotateX), the faded wide end out in front.
            map.flipY = false;
        }
        this.beamMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xfff1c4, map, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
        this.beamMaterial.visible = false;
        // (one extra slot at the end: the player's scooter headlight)
        this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.beamMaterial, n + 1);
        this.scooterBeamSlot = n;
        this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.beams.frustumCulled = false; this.beams.renderOrder = 2; this.beams.raycast = () => {};
        this.beams.name = 'Headlights';
        for (let i = 0; i <= n; i++) { this.beams.setMatrixAt(i, _zero); this.beams.setColorAt(i, _beamColor.set(0xffffff)); }
        this.world.scene.add(this.beams);
    }

    setHeadlights(level) {
        this.headlightLevel = level;
        if (!this.beamMaterial) return;
        this.beamMaterial.opacity = level * .55;
        this.beamMaterial.visible = level > .03;
    }

    // ---- traffic lights ------------------------------------------------------
    // Downtown crossings get a signal head on each approach. North-south and
    // east-west alternate: 7 s green, 2 s yellow, 1 s all-red.
    buildSignals() {
        this.signals = new Map();
        const heads = [];
        for (let ix = 0; ix < this.xs.length; ix++) for (let iz = 0; iz < this.zs.length; iz++) {
            const n = this.node(ix, iz);
            if (Math.abs(n.x) > 2 * CITY.pitch || Math.abs(n.z) > 2 * CITY.pitch) continue;
            if (Math.abs(n.x - RIVER.x) < 1) continue; // a bridge, not a junction
            const signal = { key: ix + ',' + iz, offset: Math.random() * SIGNAL_CYCLE, state: null, heads: [] };
            for (let d = 0; d < 4; d++) {
                const [dx, dz] = DIRS[d];
                if (!this.validNode(ix - dx, iz - dz)) continue; // no road arriving from that side
                const rx = -dz, rz = dx, edge = (CITY.pitch - CITY.block) / 2 + 1.2;
                const head = { d, x: n.x - dx * edge + rx * edge, z: n.z - dz * edge + rz * edge, fx: -dx, fz: -dz, lamp: heads.length * 3 };
                signal.heads.push(head);
                heads.push(head);
            }
            this.signals.set(signal.key, signal);
        }
        const mat = toonMaterial();
        const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .5, 1, 8), mat, heads.length);
        const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, heads.length * 2);
        this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(.5, 10, 8), toonMaterial(), heads.length * 3);
        const c = new THREE.Color(INK);
        heads.forEach((h, i) => {
            const yaw = Math.atan2(h.fx, h.fz);
            _q.setFromAxisAngle(_yAxis, yaw);
            poles.setMatrixAt(i, _m.compose(_t.set(h.x, 2.6, h.z), _q, _s.set(.26, 5.2, .26)));
            poles.setColorAt(i, c);
            boxes.setMatrixAt(i * 2, _m.compose(_t.set(h.x, 4.4, h.z), _q, _s.set(.75, 2.1, .55)));
            boxes.setMatrixAt(i * 2 + 1, _m.compose(_t.set(h.x + h.fx * .3, 5.55, h.z + h.fz * .3), _q, _s.set(.85, .1, .6))); // visor
            boxes.setColorAt(i * 2, c); boxes.setColorAt(i * 2 + 1, c);
            for (let k = 0; k < 3; k++) {
                this.lamps.setMatrixAt(h.lamp + k, _m.compose(_t.set(h.x + h.fx * .3, 5 - k * .6, h.z + h.fz * .3), _q, _s.set(.42, .42, .22)));
                this.lamps.setColorAt(h.lamp + k, LAMP_OFF);
            }
        });
        for (const mesh of [poles, boxes, this.lamps]) {
            mesh.name = 'Traffic lights'; mesh.castShadow = true; mesh.receiveShadow = true;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            mesh.computeBoundingSphere();
            this.world.scene.add(mesh);
        }
    }

    // 'G' | 'Y' | 'R' for traffic heading in direction d at this crossing.
    signalFor(key, d) {
        const signal = this.signals.get(key);
        if (!signal) return null;
        return (d % 2 === 0 ? signal.state?.ns : signal.state?.ew) || 'R';
    }

    updateSignals() {
        const now = performance.now() / 1000;
        let changed = false;
        for (const signal of this.signals.values()) {
            const t = (now + signal.offset) % SIGNAL_CYCLE;
            const ns = t < 7 ? 'G' : t < 9 ? 'Y' : 'R';
            const ew = t >= 10 && t < 17 ? 'G' : t >= 17 && t < 19 ? 'Y' : 'R';
            const key = ns + ew;
            if (signal.state?.key === key) continue;
            signal.state = { ns, ew, key };
            changed = true;
            for (const h of signal.heads) {
                const light = h.d % 2 === 0 ? ns : ew;
                this.lamps.setColorAt(h.lamp, light === 'R' ? LAMP_RED : LAMP_OFF);
                this.lamps.setColorAt(h.lamp + 1, light === 'Y' ? LAMP_YELLOW : LAMP_OFF);
                this.lamps.setColorAt(h.lamp + 2, light === 'G' ? LAMP_GREEN : LAMP_OFF);
            }
        }
        if (changed) this.lamps.instanceColor.needsUpdate = true;
    }

    // Road nodes are crossings (ix, iz) indices into xs / zs.
    node(ix, iz) { return { x: this.xs[ix], z: this.zs[iz] }; }
    validNode(ix, iz) { return ix >= 0 && ix < this.xs.length && iz >= 0 && iz < this.zs.length; }
    // A street closed for the night (the pasar malam): no turning into it, no spawning on it.
    closed(ix, iz, d) {
        const [dx, dz] = DIRS[d];
        return this.alongRiver(ix, dx) || !!mergedAt(this.xs[ix] + dx * CITY.pitch / 2, this.zs[iz] + dz * CITY.pitch / 2) || !!this.world.market?.closes(ix, iz, ix + dx, iz + dz);
    }
    // The north-south line at x = 90 is Sungai Katak now: only bridges cross it.
    alongRiver(ix, dx) { return dx === 0 && Math.abs(this.xs[ix] - RIVER.x) < 1; }
    // Clear every car off a closed street (called when the market opens).
    clearArea(x0, x1, z0, z1) {
        for (const v of this.vehicles) {
            if (!v.active || v.police || v.pos.x < x0 || v.pos.x > x1 || v.pos.z < z0 || v.pos.z > z1) continue;
            this.leaveCrossing(v); v.active = false; this.hide(v);
        }
    }

    laneLine(ix, iz, d) {
        // Straight lane piece from crossing (ix,iz) heading d to the next crossing.
        const [dx, dz] = DIRS[d], rx = -dz, rz = dx;
        const a = this.node(ix, iz), b = this.node(ix + dx, iz + dz);
        const p0 = new THREE.Vector3(a.x + dx * STOP_BACK + rx * LANE, 0, a.z + dz * STOP_BACK + rz * LANE);
        const p1 = new THREE.Vector3(b.x - dx * STOP_BACK + rx * LANE, 0, b.z - dz * STOP_BACK + rz * LANE);
        return { kind: 'line', p0, p1, length: p0.distanceTo(p1), to: [ix + dx, iz + dz], d };
    }

    turnCurve(from, d, d2, ix, iz) {
        const next = this.laneLine(ix, iz, d2);
        const p0 = from.p1.clone(), p2 = next.p0.clone();
        let c;
        if (d === d2) c = p0.clone().add(p2).multiplyScalar(.5);
        else if (DIRS[d][0] === 0) c = new THREE.Vector3(p0.x, 0, p2.z); // was moving along z
        else c = new THREE.Vector3(p2.x, 0, p0.z);
        // Arc length by sampling.
        let length = 0, prev = p0.clone();
        for (let k = 1; k <= 8; k++) { const q = this.bezier(p0, c, p2, k / 8, new THREE.Vector3()); length += q.distanceTo(prev); prev = q; }
        return { kind: 'curve', p0, c, p2, length, next, turning: d !== d2, node: ix + ',' + iz, d, d2 };
    }

    bezier(p0, c, p2, t, out) {
        const u = 1 - t;
        return out.set(u * u * p0.x + 2 * u * t * c.x + t * t * p2.x, 0, u * u * p0.z + 2 * u * t * c.z + t * t * p2.z);
    }

    chooseTurn(ix, iz, d, target = null) {
        if (target) {
            // Pursuit: take the exit that brings us closest to the target.
            let best = null, bestDist = Infinity;
            for (const turn of [0, 1, 3, 2]) {
                const d2 = (d + turn) % 4, [dx, dz] = DIRS[d2];
                if (!this.validNode(ix + dx, iz + dz) || this.closed(ix, iz, d2)) continue;
                const n = this.node(ix + dx, iz + dz);
                const dist = Math.hypot(n.x - target.x, n.z - target.z) + (turn === 2 ? 25 : 0);
                if (dist < bestDist) { bestDist = dist; best = d2; }
            }
            if (best !== null && Math.random() < .85) return best;
        }
        const options = [];
        for (const [turn, weight] of [[0, 5], [1, 2], [3, 2]]) { // straight, right, left
            const d2 = (d + turn) % 4, [dx, dz] = DIRS[d2];
            if (this.validNode(ix + dx, iz + dz) && !this.closed(ix, iz, d2)) for (let k = 0; k < weight; k++) options.push(d2);
        }
        if (!options.length) return (d + 2) % 4; // dead end: U-turn
        return options[Math.floor(Math.random() * options.length)];
    }

    // Send a police cruiser toward `target` from a road 60-110 units away.
    dispatchPolice(target) {
        const v = this.vehicles.find(o => o.policeSlot && !o.active);
        if (!v) return null;
        if (!this.spawn(v, target, { type: 'police', min: 60, max: 115 })) return null;
        v.police = { chasing: true, deployed: false, target: new THREE.Vector3(target.x, 0, target.z), cops: [] };
        v.cruise = 21 + Math.random() * 3;
        v.style = 'rush'; v.temper = 'hothead';
        v.speed = v.cruise * .7;
        return v;
    }

    releasePolice(v) {
        this.leaveCrossing(v);
        v.active = false; v.police = null;
        this.hide(v);
    }

    spawn(v, center, opts = null) {
        if (v.policeSlot && !opts) return false;
        // Random lane segment whose middle is a comfortable distance away.
        for (let tries = 0; tries < (opts ? 120 : 40); tries++) {
            const ix = Math.floor(Math.random() * this.xs.length), iz = Math.floor(Math.random() * this.zs.length);
            const d = Math.floor(Math.random() * 4), [dx, dz] = DIRS[d];
            if (!this.validNode(ix + dx, iz + dz) || this.closed(ix, iz, d)) continue;
            const seg = this.laneLine(ix, iz, d);
            const mid = seg.p0.clone().lerp(seg.p1, .5);
            const dist = Math.hypot(mid.x - center.x, mid.z - center.z);
            // Police spawn on a lane already heading toward the target.
            if (opts?.type === 'police' && (seg.p1.x - seg.p0.x) * (center.x - mid.x) + (seg.p1.z - seg.p0.z) * (center.z - mid.z) <= 0) continue;
            const minDist = opts?.min ?? (this.started ? 70 : 25);
            if (dist < minDist || dist > (opts?.max ?? Config.trafficRadius * .9)) continue;
            const s = Math.random() * seg.length;
            const pos = seg.p0.clone().lerp(seg.p1, s / seg.length);
            if (this.vehicles.some(o => o.active && o !== v && o.pos.distanceTo(pos) < 14)) continue;
            v.type = opts?.type ?? TYPE_BAG[Math.floor(Math.random() * TYPE_BAG.length)];
            v.police = null;
            const spec = TYPES[v.type];
            v.spec = spec;
            v.seg = seg; v.s = s;
            const r = Math.random();
            v.style = r < .28 ? 'calm' : r < .72 ? 'normal' : 'rush';
            const t = Math.random();
            v.temper = v.style === 'rush' ? (t < .6 ? 'hothead' : t < .8 ? 'honker' : 'coward') : (t < .4 ? 'hothead' : t < .7 ? 'honker' : 'coward');
            const [m0, m1] = STYLES[v.style].mult;
            v.cruise = Math.min(24, (spec.cruise[0] + Math.random() * (spec.cruise[1] - spec.cruise[0])) * (m0 + Math.random() * (m1 - m0)));
            v.speed = v.cruise * .8;
            v.stunned = 0;
            v.kicks = 0; v.driverOut = null; v.exitIn = 0; v.panicUntil = 0; v.angryUntil = 0;
            v.honkAt = 0; v.blockedFor = 0; v.frogAhead = false; v.abandoned = false;
            // How quick this driver is to notice things: rushers and the odd
            // phone-checker are slow, calm drivers are sharp.
            v.alert = (v.style === 'rush' ? 1.3 : v.style === 'calm' ? .85 : 1) * (Math.random() < .1 ? 2 : 1);
            v.spot = 0; v.sawFrog = false;
            v.hornPitch = (spec.l > 5 ? 300 : 410) * (.9 + Math.random() * .25);
            v.rock = null;
            this.leaveCrossing(v);
            v.nextTurn = null; v.stuckFor = 0; v.stuckTotal = 0; v.triedReroute = false; v.atRed = false; v.parkOffset = 0;
            v.color = spec.color ?? CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
            v.riderColor = RIDER_COLORS[Math.floor(Math.random() * RIDER_COLORS.length)];
            v.helmetSpec = randomHelmet(); v.helmet = true;
            v.active = true;
            this.place(v);
            this.paint(v);
            return true;
        }
        v.active = false;
        this.hide(v);
        return false;
    }

    paint(v) {
        const parts = v.parts = v.spec.parts(v.color);
        const color = new THREE.Color();
        for (let k = 0; k < MAX_PARTS; k++) this.parts.setColorAt(v.slot * MAX_PARTS + k, color.setHex(parts[k]?.[6] ?? INK));
        this.parts.instanceColor.needsUpdate = true;
    }

    hide(v) {
        this.riders.hide(v.slot);
        for (let k = 0; k < MAX_PARTS; k++) this.parts.setMatrixAt(v.slot * MAX_PARTS + k, _zero);
        for (let k = 0; k < MAX_WHEELS; k++) this.wheels.setMatrixAt(v.slot * MAX_WHEELS + k, _zero);
        this.beams?.setMatrixAt(v.slot, _zero);
    }

    // Position + heading from the current segment and distance s.
    place(v) {
        const seg = v.seg, t = THREE.MathUtils.clamp(v.s / seg.length, 0, 1);
        if (seg.kind === 'line') {
            v.pos.copy(seg.p0).lerp(seg.p1, t);
            v.fwd.subVectors(seg.p1, seg.p0).normalize();
            if (v.parkOffset) v.pos.addScaledVector(_t.set(-v.fwd.z, 0, v.fwd.x), v.parkOffset); // pulled over
        } else {
            this.bezier(seg.p0, seg.c, seg.p2, t, v.pos);
            const u = 1 - t;
            v.fwd.set(2 * u * (seg.c.x - seg.p0.x) + 2 * t * (seg.p2.x - seg.c.x), 0, 2 * u * (seg.c.z - seg.p0.z) + 2 * t * (seg.p2.z - seg.c.z));
            if (v.fwd.lengthSq() < 1e-6) v.fwd.set(0, 0, 1); else v.fwd.normalize();
        }
        // Up and down the hill roads (CityTerrain.js).
        v.pos.y = roadY(v.pos.x, v.pos.z);
        v.pitch = v.pos.y || roadY(v.pos.x + v.fwd.x * 4, v.pos.z + v.fwd.z * 4) ? Math.atan(slopeAlong(v.pos.x, v.pos.z, v.fwd.x, v.fwd.z)) : 0;
    }

    advance(v, distance) {
        v.s += distance;
        while (v.s >= v.seg.length) {
            v.s -= v.seg.length;
            if (v.seg.kind === 'line') {
                const [ix, iz] = v.seg.to;
                const d2 = v.nextTurn ?? this.chooseTurn(ix, iz, v.seg.d, v.police?.chasing ? v.police.target : null);
                v.nextTurn = null;
                v.seg = this.turnCurve(v.seg, v.seg.d, d2, ix, iz);
                this.reserve(v, v.seg); // normally already held; make sure
            } else {
                this.leaveCrossing(v);
                v.seg = v.seg.next;
            }
        }
        this.place(v);
    }

    // ---- crossings: right of way ------------------------------------------
    // One flow at a time through each crossing. Cars may share it only when
    // their paths can't touch: both going straight along the same axis
    // (opposite lanes), or right turns from opposite directions.
    compatible(a, b) {
        const aStraight = a.d === a.d2, bStraight = b.d === b.d2;
        if (aStraight && bStraight) return a.d % 2 === b.d % 2;
        const aRight = (a.d + 1) % 4 === a.d2, bRight = (b.d + 1) % 4 === b.d2;
        if (aRight && bRight) return a.d === (b.d + 2) % 4;
        return a.d === b.d && a.d2 === b.d2; // same movement: follow in line
    }

    canReserve(v, move) {
        const node = this.crossings.get(move.node);
        if (!node || !node.size) return true;
        for (const other of node) {
            if (other === v) continue;
            if (!other.active || !other.crossing || other.crossing.node !== move.node) { node.delete(other); continue; }
            if (!this.compatible(move, other.crossing)) return false;
        }
        return true;
    }

    reserve(v, move) {
        if (v.crossing?.node === move.node) return;
        this.leaveCrossing(v);
        let node = this.crossings.get(move.node);
        if (!node) this.crossings.set(move.node, node = new Set());
        node.add(v);
        v.crossing = { node: move.node, d: move.d, d2: move.d2 };
    }

    leaveCrossing(v) {
        if (!v.crossing) return;
        this.crossings.get(v.crossing.node)?.delete(v);
        v.crossing = null;
    }

    // Approaching the end of a lane: decide the turn, then either reserve
    // the crossing or plan to stop at the stop line. Returns the distance
    // we may still drive (Infinity when the way is clear).
    approachCrossing(v) {
        if (v.seg.kind !== 'line') return Infinity;
        // Measured from the FRONT bumper, so long vehicles (buses) stop
        // behind the line instead of poking into the crossing.
        const remaining = v.seg.length - v.s - v.spec.l / 2 + 1.2;
        const brake = v.speed * v.speed / (2 * 14) + 4;
        if (remaining > Math.max(brake, 6)) return Infinity;
        const [ix, iz] = v.seg.to;
        if (v.nextTurn == null) v.nextTurn = this.chooseTurn(ix, iz, v.seg.d, v.police?.chasing ? v.police.target : null);
        const move = { node: ix + ',' + iz, d: v.seg.d, d2: v.nextTurn };
        if (v.crossing?.node === move.node) return Infinity;
        // Traffic light: stop on red, and on yellow if we can stop in time.
        // (Chasing police run the lights, GTA-style.)
        const light = v.police?.chasing ? null : this.signalFor(move.node, move.d);
        v.atRed = false;
        const stopsOnYellow = v.style === 'rush' || performance.now() < (v.panicUntil || 0)
            ? remaining > v.speed * 1.6                      // floor it unless it's well ahead
            : remaining > v.speed * v.speed / (2 * 14) + 1.5;
        if (light === 'R' || (light === 'Y' && stopsOnYellow)) { v.atRed = true; return Math.max(0, remaining - 0.5); }
        // Chasing cruisers have right of way but still won't plough through.
        // Don't block the box: only enter if our exit lane has room.
        const exit = this.laneLine(ix, iz, move.d2);
        const exitFull = this.vehicles.some(o => o.active && o !== v && o.speed < 2 && o.pos.distanceTo(exit.p0) < 9);
        if (!exitFull && this.canReserve(v, move)) { this.reserve(v, move); return Infinity; }
        return Math.max(0, remaining - 0.5);
    }

    // Oriented-box overlap (2D, separating axes), boxes inflated by `pad`.
    boxesOverlap(ax, az, afx, afz, aw, al, b, pad = 0) {
        const dx = b.pos.x - ax, dz = b.pos.z - az;
        if (Math.abs(dx) > 14 || Math.abs(dz) > 14) return false;
        const axes = [[afx, afz], [-afz, afx], [b.fwd.x, b.fwd.z], [-b.fwd.z, b.fwd.x]];
        const ahw = aw / 2 + pad, ahl = al / 2 + pad, bhw = b.spec.w / 2 + pad, bhl = b.spec.l / 2 + pad;
        for (const [x, z] of axes) {
            const ra = Math.abs(afx * x + afz * z) * ahl + Math.abs(-afz * x + afx * z) * ahw;
            const rb = Math.abs(b.fwd.x * x + b.fwd.z * z) * bhl + Math.abs(-b.fwd.z * x + b.fwd.x * z) * bhw;
            if (Math.abs(dx * x + dz * z) > ra + rb) return false;
        }
        return true;
    }

    // Vehicles are solid: before moving, would we end up inside another
    // vehicle that is in front of us? Then we don't move (it has the road).
    blockedByVehicle(v, step) {
        const px = v.pos.x + v.fwd.x * step, pz = v.pos.z + v.fwd.z * step;
        for (const o of this.vehicles) {
            if (!o.active || o === v) continue;
            if (!this.boxesOverlap(px, pz, v.fwd.x, v.fwd.z, v.spec.w, v.spec.l, o, .15)) continue;
            // Never move INTO another vehicle. If we already touch one (e.g.
            // it pulled in beside us), we may only move apart from it.
            const touching = this.boxesOverlap(v.pos.x, v.pos.z, v.fwd.x, v.fwd.z, v.spec.w, v.spec.l, o, .15);
            if (!touching) return o;
            const dNow = Math.hypot(o.pos.x - v.pos.x, o.pos.z - v.pos.z), dNext = Math.hypot(o.pos.x - px, o.pos.z - pz);
            if (dNext <= dNow) return o;
        }
        return null;
    }

    // Is the curb beside this vehicle free of parked cars (to pull over)?
    curbFree(v) {
        const x = v.pos.x - v.fwd.z * 2.6, z = v.pos.z + v.fwd.x * 2.6;
        return !(this.world.city?.parkedCars || []).some(p => Math.abs(p.x - x) < 5.5 && Math.abs(p.z - z) < 5.5);
    }

    // ---- re-routing ------------------------------------------------------------
    // Pick a different exit at the coming crossing (one we may enter now).
    rerouteAtCrossing(v) {
        if (v.seg.kind !== 'line') return false;
        const [ix, iz] = v.seg.to, d = v.seg.d;
        const held = v.crossing?.node === ix + ',' + iz ? v.crossing : null;
        if (held) this.leaveCrossing(v); // reconsider our claim on this crossing
        for (const turn of [1, 3, 0].sort(() => Math.random() - .5)) {
            const d2 = (d + turn) % 4, [dx, dz] = DIRS[d2];
            if (d2 === v.nextTurn || !this.validNode(ix + dx, iz + dz) || this.closed(ix, iz, d2)) continue;
            if (!this.canReserve(v, { node: ix + ',' + iz, d, d2 })) continue;
            // Is the exit lane's start clear?
            const exit = this.laneLine(ix, iz, d2);
            if (this.vehicles.some(o => o.active && o !== v && o.pos.distanceTo(exit.p0) < 7)) continue;
            v.nextTurn = d2;
            this.reserve(v, { node: ix + ',' + iz, d, d2 });
            return true;
        }
        if (held && this.canReserve(v, held)) this.reserve(v, held); // keep the old plan
        return false;
    }

    // Turn around into the opposite lane (blocked road ahead).
    uTurn(v) {
        if (v.seg.kind !== 'line' || v.seg.length - v.s < 6) return false;
        const d = v.seg.d, back = (d + 2) % 4, [tx, tz] = v.seg.to;
        const [dx, dz] = DIRS[d];
        const fromIx = tx - dx, fromIz = tz - dz;
        if (!this.validNode(fromIx, fromIz)) return false;
        const left = new THREE.Vector3(v.fwd.z, 0, -v.fwd.x);
        const p0 = v.pos.clone(), p2 = p0.clone().addScaledVector(left, LANE * 2).addScaledVector(v.fwd, -1.5);
        const c = p0.clone().addScaledVector(v.fwd, 6).addScaledVector(left, LANE);
        // Opposite lane must be clear around the turn.
        if (this.vehicles.some(o => o.active && o !== v && (o.pos.distanceTo(p2) < 12 || o.pos.distanceTo(c) < 5))) return false;
        const opp = this.laneLine(tx, tz, back); // runs from the crossing ahead back toward where we came from
        const line = { kind: 'line', p0: p2.clone(), p1: opp.p1.clone(), length: p2.distanceTo(opp.p1), to: opp.to, d: back };
        let length = 0, prev = p0.clone();
        for (let k = 1; k <= 8; k++) { const q = this.bezier(p0, c, p2, k / 8, new THREE.Vector3()); length += q.distanceTo(prev); prev = q; }
        this.leaveCrossing(v);
        v.nextTurn = null;
        v.seg = { kind: 'curve', p0, c, p2, length, next: line, turning: true };
        v.s = 0;
        return true;
    }

    // Distance to the nearest thing ahead in our lane (other vehicles, frogs).
    gapAhead(v) {
        let gap = Infinity;
        v.leader = null;
        const fx = v.fwd.x, fz = v.fwd.z, front = v.spec.l / 2;
        const check = (x, z, halfLen, width) => {
            const rx = x - v.pos.x, rz = z - v.pos.z;
            const along = rx * fx + rz * fz, lateral = Math.abs(rx * fz - rz * fx);
            if (along > 0 && along < 32 && lateral < width) gap = Math.min(gap, along - front - halfLen);
        };
        for (const o of this.vehicles) {
            if (!o.active || o === v) continue;
            if (o.fwd.x * fx + o.fwd.z * fz < 0.25) continue; // crossing / oncoming
            if (o.police?.deployed && o.parkOffset > 1.5) continue; // parked at the curb
            const before = gap;
            check(o.pos.x, o.pos.z, o.spec.l / 2, 2.6);
            if (gap < before) v.leader = o;
        }
        const frog = this.world.localFrog;
        const beforeFrog = gap;
        if (!v.police?.chasing && frog?.body && !frog.isDead && frog.body.position.y - v.pos.y < 4) {
            // Drivers only brake for a frog they've actually noticed: within
            // what they can see right now, for at least their reaction time.
            const fp = frog.body.position, rx = fp.x - v.pos.x, rz = fp.z - v.pos.z;
            const along = rx * fx + rz * fz, lateral = Math.abs(rx * fz - rz * fx);
            const sight = this.sight, dt = this.lastDt || 1 / 60;
            const inLane = along > 0 && along < 32 && lateral < 2.4;
            if (inLane && along - front < sight.range) v.spot += dt;
            else v.spot = Math.max(0, v.spot - dt * 2);
            const react = sight.react * (v.alert || 1);
            if (v.spot >= react) {
                check(fp.x, fp.z, .5, 2.4);
                if (!v.sawFrog && inLane) {
                    v.sawFrog = true;
                    // Noticed too late to stop comfortably: slam on, screech, yell.
                    const stopDist = v.speed * v.speed / (2 * sight.brake);
                    if (v.speed > 6 && along - front < stopDist + 3) {
                        v.lateBrake = 1.2;
                        this.screech(v);
                        this.shout(v, pickOne(LATE_SEE));
                    }
                }
            }
            if (!inLane) v.sawFrog = false;
        }
        v.frogAhead = gap < beforeFrog && gap < 12;
        for (const npc of this.world.npcs?.all || []) if (npc.active) check(npc.mesh.position.x, npc.mesh.position.z, .5, 2.2);
        return gap;
    }

    update(dt) {
        if (!dt) return;
        this.lastDt = dt;
        const center = this.world.localFrog?.mesh?.position || this.world.camera.position;
        this.sight = this.frogVisibility();
        // First time it gets properly dark or stormy near traffic: tell the player once.
        if (!this.sightTipShown && this.sight.range < 15 && this.vehicles.some(v => v.active && Math.hypot(v.pos.x - center.x, v.pos.z - center.z) < 30)) {
            this.sightTipShown = true;
            this.world.showToast?.(this.sight.dark > .5 ? '🌙 Drivers can barely see you in the dark. Stay under streetlights, or ride with your headlight.' : '🌧️ Bad weather: drivers see you late and skid. Careful on the road!');
        }
        this.recycleTimer -= dt;
        const recycle = this.recycleTimer <= 0;
        if (recycle) this.recycleTimer = 0.5;
        for (const v of this.vehicles) {
            if (!v.active) { if (recycle && !v.policeSlot) this.spawn(v, center); continue; }
            if (recycle && !v.police && Math.hypot(v.pos.x - center.x, v.pos.z - center.z) > Config.trafficRadius) { this.spawn(v, center); continue; }
            if (recycle && v.police && !v.police.chasing && Math.hypot(v.pos.x - center.x, v.pos.z - center.z) > Config.trafficRadius) { this.releasePolice(v); continue; }
            // Speed control: cruise, slow for turns, brake for anything ahead.
            const gap = this.gapAhead(v);
            const now = performance.now();
            const panic = now < (v.panicUntil || 0);
            const S = STYLES[panic ? 'rush' : v.style] || STYLES.normal;
            const env = this.world.environment?.state;
            const weatherSlow = env ? 1 - .15 * env.rain - .3 * env.fog : 1; // careful in rain and fog
            const cruise = (panic ? Math.min(26, v.cruise * 1.6) : now < (v.angryUntil || 0) ? Math.min(24, v.cruise * 1.35) : v.cruise) * (v.police?.chasing ? 1 : weatherSlow * (this.world.nightRoads?.cityJam ?? 1));
            let target = v.seg.kind === 'curve' && v.seg.turning ? Math.min(cruise, v.police?.chasing ? 12 : S.turn) : cruise;
            if (gap < 28) target = Math.min(target, Math.max(0, (gap - S.gap) * S.k));
            const stopLine = this.approachCrossing(v);
            if (stopLine < 30) target = Math.min(target, Math.max(0, stopLine * 1.2));
            // A claim on a crossing we're not moving into is released after a
            // moment so it can't lock everyone else out (re-claimed later).
            if (v.crossing && v.seg.kind === 'line' && v.speed < .3) {
                v.holdFor = (v.holdFor || 0) + dt;
                if (v.holdFor > 2.5) { this.leaveCrossing(v); v.holdFor = 0; }
            } else v.holdFor = 0;
            // Solid vehicles: never drive into the one in front.
            const blocker = target > 0 ? this.blockedByVehicle(v, Math.max(v.speed, 1) * dt + .05) : null;
            if (blocker) { target = 0; v.speed = 0; v.leader ||= blocker; }
            // Blocked (not by a red light): find another way. Queuing behind
            // cars that are themselves just waiting (red light, normal queue)
            // is not "blocked"; a dead stop ahead is (stuck car, parked police,
            // a stunned/kicked car, a knocked-out frog).
            v.inRedQueue = v.atRed || (!!v.leader && gap < 12 && !!v.leader.inRedQueue);
            const L = v.leader;
            const leaderStuck = !L || (!L.inRedQueue && ((L.stuckTotal || 0) > 4 || !!L.police?.deployed || L.stunned > 2));
            const waiting = v.speed < .5 && !v.police?.deployed && v.stunned <= 0 && !v.inRedQueue && leaderStuck;
            v.stuckFor = waiting ? (v.stuckFor || 0) + dt : 0;
            if (v.stuckFor > 2.5 && !v.triedReroute) {
                v.triedReroute = true;
                const nearCrossing = v.seg.kind === 'line' && v.seg.length - v.s < 14;
                if (!(nearCrossing && this.rerouteAtCrossing(v))) this.uTurn(v);
            }
            if (v.stuckFor > 6) { v.triedReroute = false; v.stuckFor = 2.4; } // try again soon
            if (!waiting) v.triedReroute = false;
            // Long-stuck and out of sight: quietly replace it.
            v.stuckTotal = waiting ? (v.stuckTotal || 0) + dt : 0;
            if (v.stuckTotal > 15 && !v.police && Math.hypot(v.pos.x - center.x, v.pos.z - center.z) > 70) { this.spawn(v, center); continue; }
            if (v.stunned > 0) { v.stunned -= dt; target = 0; }
            // A kicked hothead climbs out after a beat to have words.
            if (v.exitIn > 0) { v.exitIn -= dt; if (v.exitIn <= 0) this.driverGetsOut(v); }
            // The roti man squeezes his rubber-bulb horn as he rides round: pom-pom!
            if (v.type === 'rotiman') {
                v.rotiIn = (v.rotiIn ?? 2) - dt;
                if (v.rotiIn <= 0) {
                    v.rotiIn = 7 + Math.random() * 4;
                    const a = this.world.audio;
                    a?.playSpatial?.('horn_squeak', v.pos, { volume: .9, refDistance: 10, randomizePitch: false, maxVoices: 6 });
                    a?.playSpatial?.('horn_squeak', v.pos, { volume: .9, refDistance: 10, randomizePitch: false, delay: .32, maxVoices: 6 });
                    const fp = this.world.localFrog?.body?.position;
                    if (fp && Math.hypot(fp.x - v.pos.x, fp.z - v.pos.z) < 35) this.shout(v, pickOne(['Roti! Roti!', 'Roti, kaya, kuih!', 'Bread, bread!', 'Roti fresh!']));
                }
            }
            // Impatience: stuck behind someone (not a red light), or a frog in the road.
            const impatient = v.stunned <= 0 && !v.police && ((v.speed < 1.5 && gap < 9 && !v.atRed && !v.inRedQueue) || (v.frogAhead && v.speed < 7));
            v.blockedFor = impatient ? (v.blockedFor || 0) + dt : 0;
            if (v.blockedFor > (v.frogAhead ? .5 : S.patience) && now > (v.honkAt || 0)) {
                v.honkAt = now + 3500 + Math.random() * 3500;
                this.honk(v, v.style === 'rush' ? .7 : .3, v.style === 'calm' ? 1 : 2);
                if (v.frogAhead || Math.random() < .4) this.shout(v, pickOne(v.frogAhead ? MOVE_FROG : HONK_LINES));
            }
            // Brakes harder than it accelerates; wet roads give less grip.
            if (v.lateBrake > 0) v.lateBrake -= dt;
            const rate = target < v.speed ? (v.lateBrake > 0 ? this.sight.brake * 1.15 : this.sight.brake) : S.acc;
            // Flooded road: the car stalls in the water.
            const tgt = (this.world.flood?.depthAt(v.pos.x, v.pos.z) || 0) > .35 ? Math.min(target, .4) : target;
            v.speed += THREE.MathUtils.clamp(tgt - v.speed, -rate * dt, rate * dt);
            if (v.police?.deployed && v.parkTarget === undefined) v.parkTarget = this.curbFree(v) ? 2.6 : 0;
            if (!v.police?.deployed) v.parkTarget = undefined;
            const park = v.parkTarget || 0;
            v.parkOffset = THREE.MathUtils.lerp(v.parkOffset || 0, park, Math.min(1, dt * 2));
            // Solid vehicles: never drive into the one in front.
            if (v.speed > 0 && this.blockedByVehicle(v, v.speed * dt + .05)) v.speed = 0;
            this.advance(v, v.speed * dt);
            v.vel.copy(v.fwd).multiplyScalar(v.speed);
        }
        this.started = true;
        this.updateShouts();
        this.updateSignals();
        this.collideFrog();
        this.collideBall();
        this.collideNpcs();
        this.writeInstances();
    }

    // Box (vehicle) vs sphere (frog) in the vehicle's local frame.
    contact(v, p, radius) {
        const rx = p.x - v.pos.x, rz = p.z - v.pos.z;
        const fx = v.fwd.x, fz = v.fwd.z;
        const lz = rx * fx + rz * fz, lx = rx * fz - rz * fx; // lx: right is positive
        const ly = p.y - v.pos.y;
        const hw = v.spec.w / 2, hl = v.spec.l / 2, h = v.spec.h;
        const cx = THREE.MathUtils.clamp(lx, -hw, hw), cy = THREE.MathUtils.clamp(ly, 0, h), cz = THREE.MathUtils.clamp(lz, -hl, hl);
        let dx = lx - cx, dy = ly - cy, dz = lz - cz;
        let dist = Math.hypot(dx, dy, dz);
        if (dist >= radius) return null;
        if (dist < 1e-4) { // centre inside the box: push out the nearest face
            const ox = hw - Math.abs(lx), oz = hl - Math.abs(lz), oy = h - ly;
            if (oy < ox && oy < oz) { dx = 0; dy = 1; dz = 0; dist = -oy; }
            else if (ox < oz) { dx = Math.sign(lx) || 1; dy = 0; dz = 0; dist = -ox; }
            else { dx = 0; dy = 0; dz = Math.sign(lz) || 1; dist = -oz; }
        } else { dx /= dist; dy /= dist; dz /= dist; }
        // local -> world normal (local x = right = (fz, -fx), local z = forward)
        const normal = new THREE.Vector3(dx * fz + dz * fx, dy, -dx * fx + dz * fz).normalize();
        return { normal, depth: radius - dist };
    }

    // Swept sphere-vs-box: did the segment a->b enter the vehicle box
    // (inflated by r) this frame? Catches fast frogs (swings, scooters, low
    // FPS) that would otherwise jump past the centre line in one frame and
    // get pushed out of the far side.
    sweep(v, a, b, r) {
        const fx = v.fwd.x, fz = v.fwd.z;
        const local = (q) => {
            const rx = q.x - v.pos.x, rz = q.z - v.pos.z;
            return [rx * fz - rz * fx, q.y, rx * fx + rz * fz];
        };
        const A = local(a), B = local(b);
        const hw = v.spec.w / 2 + r, hl = v.spec.l / 2 + r;
        const min = [-hw, -r, -hl], max = [hw, v.spec.h + r, hl];
        let t0 = 0, t1 = 1, axis = -1, sign = 0;
        for (let k = 0; k < 3; k++) {
            const d = B[k] - A[k];
            if (Math.abs(d) < 1e-8) { if (A[k] < min[k] || A[k] > max[k]) return null; continue; }
            let ta = (min[k] - A[k]) / d, tb = (max[k] - A[k]) / d;
            if (ta > tb) { const t = ta; ta = tb; tb = t; }
            if (ta > t0) { t0 = ta; axis = k; sign = d > 0 ? -1 : 1; }
            t1 = Math.min(t1, tb);
            if (t0 > t1) return null;
        }
        if (axis < 0 || t0 > 1) return null; // started inside, or no entry this frame
        const n = [0, 0, 0]; n[axis] = sign;
        const normal = new THREE.Vector3(n[0] * fz + n[2] * fx, n[1], -n[0] * fx + n[2] * fz);
        const point = new THREE.Vector3(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.z + (b.z - a.z) * t0);
        return { point, normal };
    }

    collideFrog() {
        const frog = this.world.localFrog;
        if (!frog?.body || frog.isDead) return;
        const body = frog.body, p = body.position;
        const prev = this._prevFrog ||= new THREE.Vector3(p.x, p.y, p.z);
        const riding = frog.isRidingScooter && frog.currentScooter?.body;
        for (const v of this.vehicles) {
            if (!v.active) continue;
            if (Math.abs(p.x - v.pos.x) > 14 || Math.abs(p.z - v.pos.z) > 14) continue;
            let n, depth = 0;
            // (Skip the sweep after a teleport/respawn: that jump isn't motion.)
            const swept = prev.distanceToSquared(p) < 36 ? this.sweep(v, prev, p, 0.55) : null;
            if (swept) {
                n = swept.normal;
                p.x = swept.point.x + n.x * .02; p.y = swept.point.y + n.y * .02; p.z = swept.point.z + n.z * .02;
            } else {
                const hit = this.contact(v, p, 0.55);
                if (!hit) continue;
                n = hit.normal; depth = hit.depth;
            }
            // Fast vehicle: launch the frog (and knock it off a scooter).
            const closing = -(body.velocity.x - v.vel.x) * n.x - (body.velocity.z - v.vel.z) * n.z;
            if (v.speed > 3.5 && n.y < 0.7 && frog.hitByVehicle?.(v.vel, n, v.speed + Math.max(0, closing) * .3)) {
                v.stunned = 1.6; v.speed *= 0.35; // driver slams the brakes
                this.world.audio?.playSpatial?.('car_hit', p, { volume: Math.min(1.4, .6 + v.speed / 20), refDistance: 8 });
                if (this.sight.range < 24 || !v.sawFrog) { this.screech(v); this.shout(v, pickOne(DIDNT_SEE)); }
                this.world.blood?.spray(p, v.fwd, 1.5 + v.speed / 8);
                this.world.npcs?.emitEvent({ type: 'carHit', position: p.clone(), victim: 'player', severity: 1 });
                continue;
            }
            // Riding into a slow / parked-in-traffic car: scooter crash.
            if (riding && n.y < 0.7) {
                const sc = frog.currentScooter;
                const into = -(sc.cmd.x * n.x + sc.cmd.z * n.z) + (v.vel.x * n.x + v.vel.z * n.z);
                if (into > 2.5 && sc.impactCooldown <= 0) {
                    const flat = Math.hypot(n.x, n.z) || 1;
                    sc.impact({ x: n.x / flat, z: n.z / flat }, into, 'car');
                    if (v.speed < 1 && into > 6) { v.rock = { t: 0, sign: Math.random() < .5 ? -1 : 1, amount: .12 }; }
                    if (!frog.isRidingScooter) { prev.set(p.x, p.y, p.z); continue; }
                }
            }
            // Slow / stopped: solid. Push out and cancel motion into it.
            p.x += n.x * depth; p.y += n.y * depth; p.z += n.z * depth;
            const into = body.velocity.x * n.x + body.velocity.y * n.y + body.velocity.z * n.z;
            if (into < 0) { body.velocity.x -= n.x * into; body.velocity.y -= n.y * into; body.velocity.z -= n.z * into; }
            if (riding) { const sb = frog.currentScooter.body; sb.position.x += n.x * depth; sb.position.z += n.z * depth; const si = sb.velocity.x * n.x + sb.velocity.z * n.z; if (si < 0) { sb.velocity.x -= n.x * si; sb.velocity.z -= n.z * si; } }
            if (n.y > 0.7) { // riding on the roof
                body.velocity.x += (v.vel.x - body.velocity.x) * 0.2;
                body.velocity.z += (v.vel.z - body.velocity.z) * 0.2;
                frog.onVehicleRoof = performance.now();
            }
        }
        prev.set(p.x, p.y, p.z);
        this.collideScooters();
    }

    // Unridden scooters get shoved by traffic instead of being driven through.
    collideScooters() {
        for (const scooter of this.world.scooters || []) {
            if (scooter.rider || !scooter.body) continue;
            const sp = scooter.body.position;
            for (const v of this.vehicles) {
                if (!v.active || Math.abs(sp.x - v.pos.x) > 8 || Math.abs(sp.z - v.pos.z) > 8) continue;
                const hit = this.contact(v, sp, .7);
                if (!hit) continue;
                sp.x += hit.normal.x * hit.depth; sp.z += hit.normal.z * hit.depth;
                if (v.speed > 5 && !scooter.wreck && scooter.wreckOut) {
                    scooter.wreckOut(new THREE.Vector3(v.vel.x * 1.1 + hit.normal.x * 4, 0, v.vel.z * 1.1 + hit.normal.z * 4), v.speed * .6);
                } else if (v.speed > 2) {
                    scooter.body.velocity.x = v.vel.x * 1.1 + hit.normal.x * 4;
                    scooter.body.velocity.z = v.vel.z * 1.1 + hit.normal.z * 4;
                    scooter.body.velocity.y = Math.max(scooter.body.velocity.y, 3);
                }
            }
        }
    }

    // A frog kick dents the vehicle: it rocks, stops and the driver waits.
    kick(position, direction, radius) {
        let hit = false;
        for (const v of this.vehicles) {
            if (!v.active || Math.abs(position.x - v.pos.x) > 8 || Math.abs(position.z - v.pos.z) > 8) continue;
            if (!this.contact(v, position, radius + .4)) continue;
            v.stunned = Math.max(v.stunned, 1.8);
            v.speed *= 0.2;
            const side = direction.x * v.fwd.z - direction.z * v.fwd.x; // which way it rocks
            v.rock = { t: 0, sign: Math.sign(side) || 1, amount: .22 };
            this.world.particles?.spawnPunchImpact?.(position, direction);
            this.world.triggerScreenShake?.(.15, .15);
            this.onKicked(v);
            hit = true;
        }
        return hit;
    }

    // ---- the driver of a kicked car ---------------------------------------------
    onKicked(v) {
        const now = performance.now();
        v.kicks = (v.kicks || 0) + 1;
        if (v.police) {
            if (!v.police.chasing && !v.police.deployed) this.world.wanted?.report('cruiser-' + now, 1);
            this.shout(v, pickOne(COP_CAR));
            this.honk(v, .25);
            return;
        }
        const out = v.driverOut;
        if (out?.active) { out.driverProvoked?.('car'); return; } // already outside: now it's personal
        if (v.exitIn > 0) return;
        // Kacau a rider and they always get off (and the helmet comes with them).
        if (v.spec.rider) {
            v.stunned = 1e9; v.exitIn = .45;
            this.honk(v, .3);
            this.shout(v, pickOne(RIDER_EXIT));
            return;
        }
        let temper = v.temper;
        if (v.kicks >= 3 || (v.kicks >= 2 && temper === 'honker')) temper = 'hothead';
        if (temper === 'coward') {
            // Panics and floors it.
            v.stunned = .35; v.panicUntil = now + 7000; v.blockedFor = 0;
            this.honk(v, .18, 3);
            this.shout(v, pickOne(DRIVER_SCARED));
        } else if (temper === 'honker') {
            // Sits on the horn and yells out of the window.
            v.stunned = Math.max(v.stunned, 2.6);
            this.honk(v, 1.1);
            this.shout(v, pickOne(DRIVER_HONK));
        } else {
            // Slams on the brakes and gets out to confront you.
            v.stunned = 1e9; v.exitIn = .8;
            this.honk(v, .55);
            this.shout(v, pickOne(DRIVER_EXIT));
        }
    }

    driverGetsOut(v) {
        if (!v.active) return;
        const frog = this.world.localFrog?.body?.position;
        // Climb out on the side facing the frog.
        const sx = -v.fwd.z, sz = v.fwd.x;
        const sign = frog && (frog.x - v.pos.x) * sx + (frog.z - v.pos.z) * sz < 0 ? -1 : 1;
        const off = v.spec.w / 2 + .8;
        const door = new THREE.Vector3(v.pos.x + sx * sign * off + v.fwd.x * .6, v.pos.y, v.pos.z + sz * sign * off + v.fwd.z * .6);
        const driver = this.world.npcs?.spawnDriver?.(door, v);
        if (!driver) { v.stunned = 2.5; this.honk(v, 1); return; } // can't get out: just honks
        v.driverOut = driver;
        if (v.spec.rider) { driver.giveHelmet?.(v.helmet ? v.helmetSpec : null); v.helmet = false; }
        this.leaveCrossing(v);
    }

    // Driver back behind the wheel: off they go, still fuming.
    driverBoarded(v, driver) {
        if (v.driverOut !== driver) return;
        v.driverOut = null;
        if (v.spec.rider && driver.helmetMesh) v.helmet = true; // didn't throw it: back on the head
        if (!v.active) return;
        v.stunned = .4;
        if (driver.health < 50) v.panicUntil = performance.now() + 6000; // roughed up: gets out of here
        else v.angryUntil = performance.now() + 7000;
        this.honk(v, .3, 2);
    }

    // Driver never came back (knocked out, wandered off): the car is left there.
    driverLost(v, driver) {
        if (v.driverOut !== driver) return;
        v.driverOut = null;
        v.abandoned = true;
    }

    // How well drivers can see the player frog right now (shared by all cars).
    // Numbers follow road-safety data scaled to the game: in daylight a frog
    // is seen from the full 32 m look-ahead with a short reaction; at night a
    // dark, unlit frog is only picked out ~11 m ahead and drivers react
    // slower; streetlights, the scooter's headlight and a bright frog colour
    // all help; rain, storm and fog cut both sight and braking grip.
    frogVisibility() {
        const env = this.world.environment?.state;
        const frog = this.world.localFrog;
        if (!env || !frog?.body) return { range: 32, react: .3, brake: 22, dark: 0 };
        const dark = THREE.MathUtils.clamp((1 - env.daylight) * 1.15 + env.storm * .35, 0, 1);
        const p = frog.body.position;
        const lamp = this.world.city?.lightAt?.(p.x, p.z) ?? 0;
        const riding = frog.isRidingScooter && frog.currentScooter && LIGHTS[frog.currentScooter.look?.light]; // only a fitted headlight helps
        if (this._lumFor !== frog.color) { this._lumFor = frog.color; this._frogLum = colorLum(frog.color); }
        const col = this._frogLum;
        // Hi-Vis Vest: retroreflective trim is picked out 2-4x farther at night
        // in road-safety studies; the game doubles the night sight distance.
        const vest = !!this.world.deliveries?.vestOn; // only when you're actually wearing it
        let range = THREE.MathUtils.lerp(32, (13 + 22 * lamp + (riding ? 8 : 0)) * (vest ? 2 : 1), dark);
        range *= vest ? 1.15 : .85 + .3 * col;
        range *= (1 - .3 * env.rain - .15 * env.storm) * (1 - .55 * env.fog);
        range = Math.max(5, Math.min(32, range));
        const react = .3 + .5 * dark + .35 * env.rain + .25 * env.fog;
        const brake = 22 * (1 - .3 * env.rain);
        return { range, react, brake, dark, lamp, vest };
    }

    // Tyre screech: a falling band of noise, quieter with distance.
    screech(v) {
        const ctx = this.world.audio?.listener?.context;
        if (!ctx || ctx.state !== 'running') return;
        const c = this.world.localFrog?.mesh?.position || this.world.camera.position;
        const d = Math.hypot(v.pos.x - c.x, v.pos.z - c.z);
        const vol = .22 * Math.pow(Math.max(0, 1 - d / 80), 1.4);
        if (vol < .004) return;
        const len = .55 + Math.min(.5, v.speed / 30);
        if (!this._noise) {
            const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), ch = b.getChannelData(0);
            for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
            this._noise = b;
        }
        const src = ctx.createBufferSource(); src.buffer = this._noise;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 9;
        const t0 = ctx.currentTime;
        bp.frequency.setValueAtTime(2900, t0); bp.frequency.exponentialRampToValueAtTime(1500, t0 + len);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .03); g.gain.setValueAtTime(vol, t0 + len * .7); g.gain.linearRampToValueAtTime(0, t0 + len);
        src.connect(bp).connect(g).connect(this.world.audio.listener.getInput?.() || ctx.destination);
        src.start(t0); src.stop(t0 + len + .05);
    }

    // Two-tone horn synthesised with WebAudio, quieter with distance.
    honk(v, dur = .35, beeps = 1) {
        const ctx = this.world.audio?.listener?.context;
        if (!ctx || ctx.state !== 'running') return;
        const c = this.world.localFrog?.mesh?.position || this.world.camera.position;
        const d = Math.hypot(v.pos.x - c.x, v.pos.z - c.z);
        const vol = .16 * Math.pow(Math.max(0, 1 - d / 90), 1.5);
        if (vol < .004) return;
        const pitch = v.hornPitch || 400;
        for (let b = 0; b < beeps; b++) {
            const t0 = ctx.currentTime + b * (dur + .1);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, t0);
            g.gain.linearRampToValueAtTime(vol, t0 + .015);
            g.gain.setValueAtTime(vol, t0 + Math.max(.03, dur - .04));
            g.gain.linearRampToValueAtTime(0, t0 + dur);
            const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
            for (const m of [1, 1.26]) {
                const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = pitch * m;
                o.connect(f); o.start(t0); o.stop(t0 + dur + .03);
            }
            f.connect(g).connect(ctx.destination);
        }
    }

    // Speech bubble above a vehicle (driver yelling out of the window).
    shout(v, text) {
        if (typeof document === 'undefined') return;
        this.shoutPool ||= [];
        let s = this.shoutPool.find(x => x.v === v) || this.shoutPool.find(x => !x.v);
        if (!s) {
            if (this.shoutPool.length >= 6) s = this.shoutPool.reduce((a, b) => (a.until < b.until ? a : b));
            else {
                const div = document.createElement('div');
                div.className = 'chat-container npc-chat';
                const obj = new CSS2DObject(div);
                this.world.scene.add(obj);
                s = { div, obj, v: null, until: 0 };
                this.shoutPool.push(s);
            }
        }
        s.v = v; s.until = performance.now() + 3000;
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble';
        bubble.textContent = text;
        s.div.prepend(bubble);
        while (s.div.children.length > 2) s.div.lastElementChild.remove();
        bubble.addEventListener('animationend', () => bubble.remove());
        this.placeShout(s);
    }

    placeShout(s) {
        const v = s.v, c = this.world.localFrog?.mesh?.position || this.world.camera.position;
        s.obj.position.set(v.pos.x, (v.pos.y || 0) + v.spec.h + .5, v.pos.z);
        const d2 = (v.pos.x - c.x) ** 2 + (v.pos.z - c.z) ** 2;
        s.obj.visible = d2 < Config.chatBubbleDistance * Config.chatBubbleDistance;
    }

    updateShouts() {
        if (!this.shoutPool) return;
        const now = performance.now();
        for (const s of this.shoutPool) {
            if (!s.v) continue;
            if (now > s.until || !s.v.active) { s.v = null; s.div.replaceChildren(); s.obj.visible = false; continue; }
            this.placeShout(s);
        }
    }

    collideNpcs() {
        for (const npc of this.world.npcs?.all || []) {
            if (!npc.active) continue;
            const p = npc.body.position;
            if (!Number.isFinite(p.x + p.z)) continue;
            for (const v of this.vehicles) {
                if (!v.active || Math.abs(p.x - v.pos.x) > 8 || Math.abs(p.z - v.pos.z) > 8) continue;
                const hit = this.contact(v, p, .5);
                if (!hit) continue;
                if (v.speed >= 3) {
                    const dir = v.fwd.clone().multiplyScalar(.75).add(hit.normal.clone().setY(0).multiplyScalar(.25));
                    if (npc.knock(dir, .8 + v.speed / 10, HIT_BY_CAR, 25 + v.speed * 4)) {
                        this.world.blood?.spray(p, v.fwd, 1.3 + v.speed / 8);
                        v.stunned = 1.4; v.speed *= .35;
                        this.world.npcs?.emitEvent({ type: 'carHit', position: new THREE.Vector3(p.x, p.y, p.z), victim: npc, severity: 1 });
                        continue;
                    }
                }
                // Slow traffic: NPCs are solid and get nudged aside.
                p.x += hit.normal.x * hit.depth; p.z += hit.normal.z * hit.depth;
                const into = npc.body.velocity.x * hit.normal.x + npc.body.velocity.z * hit.normal.z;
                if (into < 0) { npc.body.velocity.x -= hit.normal.x * into; npc.body.velocity.z -= hit.normal.z * into; }
            }
        }
    }

    collideBall() {
        const ball = this.world.ball;
        if (!ball?.body) return;
        const p = ball.body.position;
        for (const v of this.vehicles) {
            if (!v.active || Math.abs(p.x - v.pos.x) > 8 || Math.abs(p.z - v.pos.z) > 8) continue;
            const hit = this.contact(v, p, ball.radius || .6);
            if (!hit) continue;
            p.x += hit.normal.x * hit.depth; p.z += hit.normal.z * hit.depth;
            ball.body.velocity.x = v.vel.x * 1.3 + hit.normal.x * 6;
            ball.body.velocity.z = v.vel.z * 1.3 + hit.normal.z * 6;
            ball.body.velocity.y = Math.max(ball.body.velocity.y, 4 + v.speed * .25);
        }
    }

    writeInstances() {
        // Police light bars alternate red / blue while chasing.
        const flash = Math.floor(performance.now() / 180) % 2 === 0;
        let flashed = false;
        for (const v of this.vehicles) {
            if (!v.active || v.type !== 'police') continue;
            const on = !!v.police?.chasing || !!v.police?.deployed;
            const base = v.slot * MAX_PARTS;
            this.parts.setColorAt(base + 8, on ? (flash ? LIGHT_RED : LIGHT_OFF) : LIGHT_OFF);
            this.parts.setColorAt(base + 9, on ? (flash ? LIGHT_OFF : LIGHT_BLUE) : LIGHT_OFF);
            flashed = true;
        }
        if (flashed) this.parts.instanceColor.needsUpdate = true;
        for (const v of this.vehicles) {
            if (!v.active) continue;
            const yaw = Math.atan2(v.fwd.x, v.fwd.z);
            _q.setFromEuler(_pitchE.set(-(v.pitch || 0), yaw, 0, 'YXZ'));
            if (v.rock) { // damped side-to-side rock after a kick
                v.rock.t += this.lastDt || 1 / 60;
                const roll = Math.sin(v.rock.t * 18) * Math.exp(-v.rock.t * 4) * v.rock.amount * v.rock.sign;
                _q.multiply(_rockQ.setFromAxisAngle(_zAxis, roll));
                if (v.rock.t > 1.2) v.rock = null;
            }
            _m.compose(v.pos, _q, _s.set(1, 1, 1));
            if (v.spec.rider && !v.driverOut && !v.abandoned) this.riders.set(v.slot, _m, v.riderColor, v.helmet ? v.helmetSpec : null); else this.riders.hide(v.slot);
            if (this.beamMaterial?.visible) {
                // Beam: flat on the road, starting at the front bumper. (Parked
                // / abandoned cars and stopped drivers-out cars keep lights off.)
                const off = v.abandoned || v.driverOut;
                _part.compose(_t.set(0, .07, v.spec.l / 2 + 5.2), _rockQ.identity(), _s.set(off ? 0 : 4.6, 1, off ? 0 : 10));
                this.beams.setMatrixAt(v.slot, _part.premultiply(_m));
            }
            const parts = v.parts;
            for (let k = 0; k < MAX_PARTS; k++) {
                const p = parts[k];
                if (!p) { this.parts.setMatrixAt(v.slot * MAX_PARTS + k, _zero); continue; }
                _part.compose(_t.set(p[0], p[1], p[2]), _q.identity(), _s.set(p[3], p[4], p[5]));
                this.parts.setMatrixAt(v.slot * MAX_PARTS + k, _part.premultiply(_m));
            }
            const wheels = v.spec.wheels;
            for (let k = 0; k < MAX_WHEELS; k++) {
                const w = wheels[k];
                if (!w) { this.wheels.setMatrixAt(v.slot * MAX_WHEELS + k, _zero); continue; }
                const ws = v.spec.wheel || DEFAULT_WHEEL;
                _part.compose(_t.set(w[0], ws[0] / 2, w[1]), _wheelRot, _s.set(ws[0], ws[1], ws[0]));
                this.wheels.setMatrixAt(v.slot * MAX_WHEELS + k, _part.premultiply(_m));
            }
        }
        this.riders.flush();
        this.parts.instanceMatrix.needsUpdate = true;
        this.wheels.instanceMatrix.needsUpdate = true;
        if (this.beams) {
            // Your scooter's headlight (it also helps drivers see you).
            const frog = this.world.localFrog, sc = frog?.isRidingScooter && frog.currentScooter;
            const lampCol = sc && LIGHTS[sc.look?.light];
            if (lampCol && this.beamMaterial.visible) {
                if (this._beamCol !== lampCol) { this._beamCol = lampCol; this.beams.setColorAt(this.scooterBeamSlot, _beamColor.set(lampCol)); this.beams.instanceColor.needsUpdate = true; }
                const a = sc.facingAngle || 0, p = sc.mesh.position;
                _q.setFromAxisAngle(_yAxis, a);
                _t.set(p.x + Math.sin(a) * 3.6, .07, p.z + Math.cos(a) * 3.6);
                this.beams.setMatrixAt(this.scooterBeamSlot, _part.compose(_t, _q, _s.set(2.4, 1, 6)));
            } else this.beams.setMatrixAt(this.scooterBeamSlot, _zero);
            this.beams.instanceMatrix.needsUpdate = true;
        }
    }
}
