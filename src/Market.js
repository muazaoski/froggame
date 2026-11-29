// Pasar malam: on most nights (18:30 to midnight) one street next to the
// plaza closes to cars and fills with stalls under striped canopies and
// strings of bulbs. Frogs shop shoulder to shoulder, vendors shout their
// prices, woks sizzle. Food stalls take HopEats orders, so the pickup is
// somewhere in the crowd. No scooters inside: walk, hop or tongue-swing.
//
// Built cheaply, the way crowds and props usually are: every repeated part
// (tables, canopies, poles, food, bulbs, shopper bodies, eyes) is one
// instanced mesh and the stall signs are one merged mesh, so the whole
// market is ~12 draw calls. Shoppers are not NPCs: they're instances moved
// by a few lines of code, with a cheap push-apart against your frog.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { toonMaterial } from './ToonStyle.js';
import { DAY_MS } from './EnvironmentCycle.js';

// The street: x = 30, between the crossings at z = 30 and z = 90 (traffic
// grid nodes ix 6, iz 6..7).
export const MARKET = { x: 30, z0: 37, z1: 83, half: 8, ix: 6, iz0: 6, iz1: 7 };
const PER_SIDE = 9, STEP = 4.6, FIRST_Z = 41, SHOPPERS = 44;
// Stall line-up (west side then east side). Food stalls take orders.
const STALLS = [
    ['APAM BALIK', 1], ['RAMLY BURGER', 1], ['BAJU MURAH', 0], ['AIR TEBU', 1], ['KEROPOK LEKOR', 1], ['PHONE CASE', 0], ['MURTABAK', 1], ['CENDOL', 1], ['MAINAN', 0],
    ['CHAR KUEY TEOW', 1], ['KUIH MUIH', 1], ['TUDUNG', 0], ['AYAM GOLEK', 1], ['JAGUNG MANIS', 1], ['SATAY', 1], ['STOKIN 3 RM10', 0], ['APAM BALIK', 1], ['RAMLY BURGER', 1],
];
const CANOPY = [0xe8202a, 0x23b5a5, 0xffd23f, 0x3d9bf5, 0xff8a3d, 0x7c5cd6, 0x2ecc71, 0xff8fc4];
const SHOUTS = ['Murah, murah!', 'Mari, mari!', 'Panas lagi!', 'Dua, lima ringgit!', 'Try dulu, boss!', 'Last one, cepat!', 'Sedap gila!'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const inStreet = (x, z, pad = 0) => Math.abs(x - MARKET.x) < MARKET.half + pad && z > MARKET.z0 - pad && z < MARKET.z1 + pad;

export class Market {
    constructor(world) {
        this.world = world;
        this.open = false;
        this.checkIn = 0;
        const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('market') : null;
        this.force = q === null ? null : q !== '0'; // ?market=1 to test any time
        this.stalls = STALLS.map(([name, food], k) => {
            const west = k < PER_SIDE, i = k % PER_SIDE, z = FIRST_Z + i * STEP;
            const x = MARKET.x + (west ? -1 : 1) * 6;
            const front = MARKET.x + (west ? -1 : 1) * 4.6; // where you stand to buy
            return { name, food: !!food, west, x, z, front };
        });
    }

    // Traffic asks: is the street between two crossings closed tonight?
    closes(ix, iz, ix2, iz2) {
        if (!this.open || ix !== MARKET.ix || ix2 !== MARKET.ix) return false;
        return Math.min(iz, iz2) === MARKET.iz0 && Math.max(iz, iz2) === MARKET.iz1;
    }

    // Is tonight a market night, and is it market hours?
    shouldOpen() {
        if (this.force !== null) return this.force;
        const s = this.world.environment?.state;
        if (!s) return false;
        const t = s.hour + s.minute / 60;
        if (t < 18.5) return false;
        const day = Math.floor(Date.now() / DAY_MS);
        return day % 3 !== 2; // two nights out of three
    }

    // HopEats: the food stalls, as places that take orders (only while open).
    orderStalls() {
        if (!this.open) return [];
        return this.stallOrders ||= this.stalls.filter(s => s.food).map((s, k) => ({
            id: 9100 + k, name: s.name, market: true, address: `Pasar Malam · stall ${k + 1}`,
            door: { x: s.front, z: s.z }, block: [1, 1],
        }));
    }

    update(dt) {
        this.checkIn -= dt;
        if (this.checkIn <= 0) {
            this.checkIn = 1;
            const want = this.shouldOpen();
            if (want !== this.open) this.setOpen(want);
            else if (this.open) this.world.traffic?.clearArea(MARKET.x - MARKET.half - 2, MARKET.x + MARKET.half + 2, MARKET.z0 - 3, MARKET.z1 + 3);
        }
        if (!this.open) return;
        const frog = this.world.localFrog, p = frog?.body?.position;
        const near = p && Math.hypot(p.x - MARKET.x, p.z - (MARKET.z0 + MARKET.z1) / 2) < 140 && !this.world.inGarage;
        this.group.visible = !this.world.inGarage;
        if (!near) { this.sound(0); return; }
        this.noScooters(frog, p);
        this.moveShoppers(dt, frog, p);
        this.shout(dt, p);
        this.sound(Math.max(0, 1 - Math.hypot(p.x - MARKET.x, Math.max(0, Math.abs(p.z - 60) - 22)) / 60), dt, p);
    }

    setOpen(on) {
        this.open = on;
        if (on) {
            this.build();
            this.group.visible = true;
            for (const b of this.bodies) if (!b.world) this.world.physics.world.addBody(b);
            this.world.traffic?.clearArea(MARKET.x - MARKET.half - 2, MARKET.x + MARKET.half + 2, MARKET.z0 - 3, MARKET.z1 + 3);
        } else if (this.group) {
            this.group.visible = false;
            for (const b of this.bodies) this.world.physics.world.removeBody(b);
            for (const l of this.labels || []) l.obj.visible = false;
            this.sound(0);
        }
    }

    // ---- building ----------------------------------------------------------------
    build() {
        if (this.group) return;
        const g = this.group = new THREE.Group(); g.name = 'PasarMalam';
        this.bodies = [];
        const phys = this.world.physics, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1);
        const at = (x, y, z, sx = 1, sy = 1, sz = 1, yaw = 0) => m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));
        const inst = (geo, mat, n) => { const im = new THREE.InstancedMesh(geo, mat, n); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; g.add(im); return im; };
        const col = new THREE.Color();
        const N = this.stalls.length;
        const tables = inst(new THREE.BoxGeometry(1, 1, 1), toonMaterial({ color: 0xffffff }), N);
        const canopies = inst(new THREE.BoxGeometry(1, 1, 1), toonMaterial({ color: 0xffffff }), N * 2);
        const poles = inst(new THREE.CylinderGeometry(.05, .05, 1, 6), toonMaterial({ color: 0xcfd6dd }), N * 4);
        const food = inst(new THREE.BoxGeometry(1, 1, 1), toonMaterial({ color: 0xffffff }), N * 3);
        this.stalls.forEach((s, k) => {
            const dir = s.west ? 1 : -1; // towards the middle of the street
            tables.setMatrixAt(k, at(s.x + dir * .9, .45, s.z, 1.1, .9, 3.4)); tables.setColorAt(k, col.setHex(0xf6f0e4));
            const c = CANOPY[k % CANOPY.length];
            // Two-tone striped canopy: a coloured sheet and a white one, offset.
            canopies.setMatrixAt(k * 2, at(s.x + dir * .3, 2.55, s.z, 3, .1, 3.9)); canopies.setColorAt(k * 2, col.setHex(c));
            canopies.setMatrixAt(k * 2 + 1, at(s.x + dir * .3, 2.5, s.z, 3.04, .08, 1.3)); canopies.setColorAt(k * 2 + 1, col.setHex(0xffffff));
            let n = 0;
            for (const ox of [-1.2, 1.8]) for (const oz of [-1.85, 1.85]) poles.setMatrixAt(k * 4 + n++, at(s.x + dir * ox, 1.25, s.z + oz, 1, 2.5, 1));
            for (let f = 0; f < 3; f++) {
                food.setMatrixAt(k * 3 + f, at(s.x + dir * .9, .98, s.z - 1.1 + f * 1.1, .7, .16 + (f % 2) * .14, .8));
                food.setColorAt(k * 3 + f, col.setHex(s.food ? [0xf2b441, 0xd9653b, 0xff8fc4, 0x7ad17a, 0xc8742c][(k + f) % 5] : [0x3d9bf5, 0xff8fc4, 0x15131c, 0xffd23f][(k + f) % 4]));
            }
            const b = new CANNON.Body({ mass: 0, material: phys.groundMaterial, shape: new CANNON.Box(new CANNON.Vec3(.55, .45, 1.7)) });
            b.position.set(s.x + dir * .9, .45, s.z); this.bodies.push(b);
        });
        for (const im of [tables, canopies, poles, food]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }

        // Stall signs: one canvas atlas, one merged mesh.
        const cols = 3, rows = Math.ceil(N / cols), cw = 512, chh = 112;
        const atlas = document.createElement('canvas'); atlas.width = cw * cols; atlas.height = chh * rows;
        const a = atlas.getContext('2d');
        const signs = [];
        this.stalls.forEach((s, k) => {
            const cx = (k % cols) * cw, cy = Math.floor(k / cols) * chh;
            a.fillStyle = s.food ? '#fffdf6' : '#15131c'; a.fillRect(cx, cy, cw, chh);
            a.strokeStyle = '#' + CANOPY[k % CANOPY.length].toString(16).padStart(6, '0'); a.lineWidth = 12; a.strokeRect(cx + 6, cy + 6, cw - 12, chh - 12);
            a.fillStyle = s.food ? '#15131c' : '#ffd23f'; a.font = `900 ${s.name.length > 12 ? 42 : 54}px "Arial Black", Outfit, sans-serif`; a.textAlign = 'center'; a.textBaseline = 'middle';
            a.fillText(s.name, cx + cw / 2, cy + chh / 2 + 3);
            const geo = new THREE.PlaneGeometry(2.9, .62);
            const uv = geo.attributes.uv;
            for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i) * cw) / atlas.width, 1 - (cy + (1 - uv.getY(i)) * chh) / atlas.height);
            const dir = s.west ? 1 : -1;
            geo.applyMatrix4(new THREE.Matrix4().makeRotationY(dir * Math.PI / 2));
            geo.translate(s.x + dir * 1.82, 2.22, s.z);
            signs.push(geo);
        });
        const atlasTex = new THREE.CanvasTexture(atlas); atlasTex.colorSpace = THREE.SRGBColorSpace;
        const signMesh = new THREE.Mesh(mergeGeometries(signs), new THREE.MeshBasicNodeMaterial({ map: atlasTex }));
        g.add(signMesh);

        // Strings of bulbs zig-zagging over the street.
        const bulbsPer = 14, strands = PER_SIDE;
        const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.09, 6, 4), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }), bulbsPer * strands);
        bulbs.frustumCulled = false;
        const wire = [];
        const warm = [0xfff1b8, 0xffd23f, 0xff8a3d, 0xff8fc4, 0xa8e6ff];
        for (let k = 0; k < strands; k++) {
            const z0 = FIRST_Z + k * STEP - 1.4, z1 = z0 + 2.8, x0 = MARKET.x - 4.2, x1 = MARKET.x + 4.2;
            for (let i = 0; i < bulbsPer; i++) {
                const t = i / (bulbsPer - 1), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = 3.05 - Math.sin(t * Math.PI) * .55;
                bulbs.setMatrixAt(k * bulbsPer + i, at(x, y, z));
                bulbs.setColorAt(k * bulbsPer + i, col.setHex(warm[(i + k) % warm.length]));
                if (i) { const tp = (i - 1) / (bulbsPer - 1); wire.push(x0 + (x1 - x0) * tp, 3.12 - Math.sin(tp * Math.PI) * .55, z0 + (z1 - z0) * tp, x, y + .07, z); }
            }
        }
        bulbs.instanceMatrix.needsUpdate = true; bulbs.instanceColor.needsUpdate = true;
        g.add(bulbs);
        const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
        g.add(new THREE.LineSegments(wg, new THREE.LineBasicNodeMaterial({ color: 0x15131c })));

        // Entrance arches with a banner, and barriers keeping the cars out.
        const banner = document.createElement('canvas'); banner.width = 1024; banner.height = 160;
        const bg = banner.getContext('2d');
        bg.fillStyle = '#e8202a'; bg.fillRect(0, 0, 1024, 160);
        bg.fillStyle = '#ffd23f'; for (let x = 0; x < 1024; x += 64) { bg.beginPath(); bg.moveTo(x, 0); bg.lineTo(x + 32, 18); bg.lineTo(x + 64, 0); bg.fill(); bg.beginPath(); bg.moveTo(x, 160); bg.lineTo(x + 32, 142); bg.lineTo(x + 64, 160); bg.fill(); }
        bg.fillStyle = '#fff'; bg.font = '900 88px "Arial Black", Outfit, sans-serif'; bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillText('🏮 PASAR MALAM 🏮', 512, 84);
        const bannerTex = new THREE.CanvasTexture(banner); bannerTex.colorSpace = THREE.SRGBColorSpace;
        const bannerMat = new THREE.MeshBasicNodeMaterial({ map: bannerTex }); // front side only: two planes back to back, readable both ways
        const post = toonMaterial({ color: 0x8a5a44 }), stripe = toonMaterial({ color: 0xffffff });
        for (const z of [MARKET.z0, MARKET.z1]) {
            for (const sx of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(.3, 4.4, .3), post); m.position.set(MARKET.x + sx * 7.6, 2.2, z); m.castShadow = true; g.add(m); }
            for (const yaw of [0, Math.PI]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), bannerMat); b.position.set(MARKET.x, 4.1, z + (yaw ? -.02 : .02)); b.rotation.y = yaw; g.add(b); }
            for (const sx of [-4.5, 0, 4.5]) {
                const bar = new THREE.Mesh(new THREE.BoxGeometry(3.2, .5, .25), stripe); bar.position.set(MARKET.x + sx, .75, z + (z < 60 ? -.6 : .6)); g.add(bar);
                const leg = new THREE.Mesh(new THREE.BoxGeometry(.12, .75, .5), post); leg.position.set(MARKET.x + sx, .37, z + (z < 60 ? -.6 : .6)); g.add(leg);
            }
        }

        // The crowd: shoppers as three instanced meshes (bodies, eye whites, pupils).
        const bodyCol = [0x58c25a, 0x7ad17a, 0x3c9a3e, 0x9fd8c4, 0xffb3c7, 0xffd23f, 0x8fd3ff, 0xc8a2ff, 0xff8a3d];
        this.crowd = {
            body: inst(new THREE.BoxGeometry(.8, .62, .72), toonMaterial({ color: 0xffffff }), SHOPPERS),
            eye: inst(new THREE.BoxGeometry(.26, .24, .14), toonMaterial({ color: 0xffffff }), SHOPPERS * 2),
            pupil: inst(new THREE.BoxGeometry(.12, .12, .05), toonMaterial({ color: 0x15131c }), SHOPPERS * 2),
            list: Array.from({ length: SHOPPERS }, (_, k) => ({
                x: MARKET.x + (Math.random() - .5) * 7, z: MARKET.z0 + 3 + Math.random() * (MARKET.z1 - MARKET.z0 - 6),
                tx: 0, tz: 0, speed: .9 + Math.random() * .6, wait: Math.random() * 3, yaw: Math.random() * 6.28, hop: Math.random() * 10, size: .85 + Math.random() * .35,
            })),
        };
        for (let k = 0; k < SHOPPERS; k++) { this.crowd.body.setColorAt(k, col.setHex(bodyCol[k % bodyCol.length])); this.newTarget(this.crowd.list[k]); }
        this.crowd.body.instanceColor.needsUpdate = true;

        // Vendors' shout bubbles (reused labels).
        this.labels = Array.from({ length: 3 }, () => {
            const div = document.createElement('div'); div.className = 'chat-container npc-chat market-shout';
            const obj = new CSS2DObject(div); obj.visible = false; g.add(obj);
            return { div, obj, t: 0 };
        });
        this.shoutIn = 1;
        this.world.scene.add(g);
    }

    // ---- the crowd ------------------------------------------------------------------
    newTarget(s) {
        // Wander to a stall on either side (and browse it), or along the middle.
        const stall = this.stalls[Math.floor(Math.random() * this.stalls.length)];
        const browse = Math.random() < .65;
        s.tx = browse ? stall.front + (stall.west ? .6 : -.6) : MARKET.x + (Math.random() - .5) * 4;
        s.tz = browse ? stall.z + (Math.random() - .5) * 2.4 : MARKET.z0 + 3 + Math.random() * (MARKET.z1 - MARKET.z0 - 6);
        s.face = browse ? (stall.west ? -Math.PI / 2 : Math.PI / 2) : null;
    }

    moveShoppers(dt, frog, p) {
        const c = this.crowd, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        const pos = new THREE.Vector3(), scl = new THREE.Vector3(), off = new THREE.Vector3();
        const stink = this.world.deliveries?.extras?.carryingDurian?.();
        const fx = p.x, fz = p.z, frogIn = inStreet(fx, fz, 1) && !frog.isDead;
        c.list.forEach((s, k) => {
            let moving = false;
            // A durian in the market: everyone backs off, fast.
            let dfx = s.x - fx, dfz = s.z - fz;
            if (Math.abs(dfx) + Math.abs(dfz) < 1e-3) { dfx = Math.random() - .5; dfz = Math.random() - .5; } // exactly on top: pick a side
            const df = Math.hypot(dfx, dfz) || 1;
            if (stink && df < 6) { s.x += dfx / df * 3.2 * dt; s.z += dfz / df * 3.2 * dt; s.wait = .5; moving = true; s.yaw = Math.atan2(dfx, dfz); }
            else if (s.wait > 0) { s.wait -= dt; if (s.face != null) s.yaw += Math.atan2(Math.sin(s.face - s.yaw), Math.cos(s.face - s.yaw)) * Math.min(1, dt * 4); }
            else {
                const dx = s.tx - s.x, dz = s.tz - s.z, d = Math.hypot(dx, dz);
                if (d < .3) { s.wait = s.face != null ? 1.5 + Math.random() * 4 : .3 + Math.random(); this.newTarget(s); }
                else { s.x += dx / d * s.speed * dt; s.z += dz / d * s.speed * dt; moving = true; s.yaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - s.yaw), Math.cos(Math.atan2(dx, dz) - s.yaw)) * Math.min(1, dt * 6); }
            }
            // Shoulder to shoulder with your frog: both get nudged apart.
            if (frogIn && df < .95) {
                const push = (.95 - df);
                s.x += dfx / df * push * .5; s.z += dfz / df * push * .5;
                frog.body.position.x -= dfx / df * push * .5; frog.body.position.z -= dfz / df * push * .5;
            }
            s.x = THREE.MathUtils.clamp(s.x, MARKET.x - 4.2, MARKET.x + 4.2);
            s.z = THREE.MathUtils.clamp(s.z, MARKET.z0 + 1.5, MARKET.z1 - 1.5);
            s.hop += dt * (moving ? 9 : 2);
            const y = .31 * s.size + (moving ? Math.abs(Math.sin(s.hop)) * .14 : Math.sin(s.hop) * .015);
            q.setFromAxisAngle(up, s.yaw);
            m4.compose(pos.set(s.x, y, s.z), q, scl.setScalar(s.size)); c.body.setMatrixAt(k, m4);
            for (const side of [-1, 1]) {
                off.set(side * .2 * s.size, .38 * s.size, .2 * s.size).applyQuaternion(q);
                m4.compose(pos.set(s.x + off.x, y + off.y, s.z + off.z), q, scl.setScalar(s.size)); c.eye.setMatrixAt(k * 2 + (side > 0 ? 1 : 0), m4);
                off.set(side * .2 * s.size, .38 * s.size, .28 * s.size).applyQuaternion(q);
                m4.compose(pos.set(s.x + off.x, y + off.y, s.z + off.z), q, scl.setScalar(s.size)); c.pupil.setMatrixAt(k * 2 + (side > 0 ? 1 : 0), m4);
            }
        });
        c.body.instanceMatrix.needsUpdate = true; c.eye.instanceMatrix.needsUpdate = true; c.pupil.instanceMatrix.needsUpdate = true;
    }

    // No scooters past the barriers: you get off and it stays at the entrance.
    noScooters(frog, p) {
        if (!frog.isRidingScooter || !inStreet(p.x, p.z, -.5)) return;
        const sc = frog.currentScooter;
        sc?.dismount();
        const endZ = Math.abs(p.z - MARKET.z0) < Math.abs(p.z - MARKET.z1) ? MARKET.z0 - 3 : MARKET.z1 + 3;
        if (sc?.body) { sc.body.position.set(MARKET.x + 5, 1.2, endZ); sc.body.velocity.set(0, 0, 0); }
        this.world.showToast?.('🏮 No scooters in the pasar malam! Your scooter is parked at the entrance.');
    }

    shout(dt, p) {
        for (const l of this.labels) if (l.obj.visible && (l.t -= dt) <= 0) l.obj.visible = false;
        this.shoutIn -= dt;
        if (this.shoutIn > 0) return;
        this.shoutIn = 1.6 + Math.random() * 2;
        if (Math.hypot(p.x - MARKET.x, p.z - 60) > 45) return;
        const l = this.labels.find(x => !x.obj.visible);
        if (!l) return;
        const s = pick(this.stalls);
        l.div.textContent = s.food && Math.random() < .5 ? `${s.name[0]}${s.name.slice(1).toLowerCase()}! ${pick(['Panas!', 'Sedap!', 'RM3 je!'])}` : pick(SHOUTS);
        l.obj.position.set(s.x + (s.west ? 1 : -1) * .9, 2.0, s.z);
        l.obj.visible = true; l.t = 2.4;
    }

    // Crowd murmur (filtered noise with a babble wobble) and wok sizzles.
    sound(level, dt = 0, p = null) {
        const ss = this.world.soundscape;
        if (!ss?.ctx) return;
        ss.set('market', (ctx) => {
            const src = ctx.createBufferSource(); src.buffer = ss.noise(5, false); src.loop = true;
            const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = .7;
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
            const g = ctx.createGain(); g.gain.value = .6;
            for (const [hz, depth] of [[4.3, .18], [6.7, .12], [.4, .2]]) { const o = ctx.createOscillator(); o.frequency.value = hz; const d = ctx.createGain(); d.gain.value = depth; o.connect(d).connect(g.gain); o.start(); }
            src.connect(bp).connect(lp).connect(g);
            return { src, chainEnd: g };
        }, this.world.inGarage ? 0 : level * .5);
        if (!p || level < .25) return;
        this.sizzleIn = (this.sizzleIn ?? 1) - dt;
        if (this.sizzleIn <= 0) { this.sizzleIn = 2.5 + Math.random() * 3; ss.spot('sizzle', .25 * level, { muffle: 7000, pan: Math.random() * 1.2 - .6 }); }
    }
}
