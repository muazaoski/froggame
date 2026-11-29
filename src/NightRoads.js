// Night life and the highway (the E99):
//
//   Mat rempit     at night (21:00-03:00) a gang of kapchai riders tears down
//                  the E99: weaving, wheelies and the "Superman" (lying flat on
//                  the seat), exhausts screaming. Get in their way and they
//                  swerve to clip you and jolt your bag. (RouteTraffic drives
//                  them; this file decides when, and makes the noise.)
//   Sekatan jalan  a police roadblock on the E99, on the flyover or past the
//   raya           toll plaza: cones, two patrol cars with flashing bars and
//                  officers waving light batons. Traffic crawls through. Pass
//                  it while wanted and you're busted (take Jalan Lama or the
//                  LRT); a rempit gang that rides into it is stopped.
//   Waktu puncak   rush hours (07:00-09:30, 17:00-19:30): city traffic slows,
//                  the E99 goes stop-and-go with more cars, more honking.
//
// Testing: ?rempit=1, ?roadblock=1 (flyover) or =2 (toll), ?rush=1.
import * as THREE from 'three/webgpu';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { toonMaterial, PALETTE as P } from './ToonStyle.js';
import { TYPES } from './TrafficSystem.js';
import { Frog } from './Frog.js';
import { DECK_Y } from './Elevated.js';

const SITES = [
    { name: 'jejantas E99', x: -255, z: -30, y: DECK_Y, half: 7.6, bypass: 'Jalan Lama di bawah' },
    { name: 'Plaza Tol Katak', x: -478, z: -30, y: .06, half: 10.6, bypass: 'Jalan Lama atau LRT' },
];
const REMPIT_SHOUT = ['Woooooo!', 'Tepi sikit, katak!', 'Ngeeeeng!', 'Laju lagi, bro!', 'Ini jalan kami!'];
const REMPIT_HIT = ['Tepiii!', 'Hahaha! Kena!', 'Jangan menyibuk!', 'Lambat sangat!'];
const COP_PASS = ['Lesen? Okay, jalan.', 'Perlahan sikit!', 'Bawa makanan? Jalan, jalan.', 'Jalan elok-elok, ya.', 'Ops! Sila beratur.'];
const COP_BUST = ['Tahan! Kau dikehendaki!', 'Berhenti! Tangan atas!', 'Dah lama kami cari kau!'];
const COP_GANG = ['Kena tahan, mat rempit!', 'Matikan enjin!', 'Lesen mana?!', 'Turun dari motor!'];
const rnd = (a, b) => a + Math.random() * (b - a), pick = l => l[Math.floor(Math.random() * l.length)];

export class NightRoads {
    constructor(world) {
        this.world = world;
        this.rush = false; this.cityJam = 1; this.t = 0;
        this.roadblock = null; this.gang = null;
        this.gangIn = 30; this.blockIn = rnd(150, 300);
        const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
        this.force = { rempit: q.has('rempit'), roadblock: q.get('roadblock'), rush: q.has('rush') };
        if (this.force.roadblock) this.blockIn = 2;
        if (this.force.rempit) this.gangIn = 3;
    }

    hour() { const s = this.world.environment?.state; return s ? s.hour + (s.minute || 0) / 60 : 12; }

    update(dt) {
        const w = this.world;
        this.t += dt;
        const frog = w.localFrog, p = frog?.body?.position;
        if (!p || w.inGarage) { this.updateAudio(null); return; }
        const h = this.hour();

        // waktu puncak
        const rush = this.force.rush || (h >= 7 && h < 9.5) || (h >= 17 && h < 19.5);
        if (rush !== this.rush) {
            this.rush = rush;
            w.showToast?.(rush ? '🚗 Waktu puncak! Jalan sesak, E99 merangkak. Cuba LRT.' : '🚗 Jalan dah lega.');
        }
        this.cityJam += ((rush ? .55 : 1) - this.cityJam) * Math.min(1, dt * .5);

        this.updateRoadblock(dt, frog, p, h);

        // mat rempit
        if (this.gang && this.gang.cars.every(c => c.done)) this.gang = null;
        const night = this.force.rempit || h >= 21 || h < 3;
        this.gangIn -= dt;
        if (!this.gang && night && this.gangIn <= 0 && w.routeTraffic) {
            this.gangIn = this.force.rempit ? 20 : rnd(70, 150);
            const nearE99 = (Math.abs(p.z + 30) < 170 && p.x < 220) || (Math.abs(p.x - 150) < 170 && p.z < 0);
            if (nearE99 || this.force.rempit) {
                const gang = { size: 4 + Math.floor(Math.random() * 3), speed: rnd(30, 35), cars: [], shouted: false, caught: false };
                if (w.routeTraffic.spawnGang(gang, p)) this.gang = gang;
            }
        }
        this.updateAudio(p);
    }

    // E99 stop-and-go in the rush: waves of braking roll back along the road.
    jamSpeed(car) { return 2 + 8 * (.5 + .5 * Math.sin(this.t * .45 + car.s * .035)); }

    // A rempit clips you: knocked about (off your feet, or the scooter
    // wobbles to a crawl), the bag gets a jolt.
    clip(car, frog) {
        const w = this.world, fp = frog.body.position;
        const dir = new THREE.Vector3(fp.x - car.pos.x, 0, fp.z - car.pos.z).normalize();
        if (frog.isRidingScooter && frog.currentScooter) {
            const sc = frog.currentScooter;
            sc.velocity *= .35; sc.stun = Math.max(sc.stun || 0, .7);
        } else frog.takeShove?.(dir, 6);
        w.deliveries?.bag?.step?.(1 / 60, { fwd: 0, up: 0 }, 16);
        w.audio?.playSpatial?.('car_hit', new THREE.Vector3(fp.x, fp.y, fp.z), { volume: .6 });
        w.triggerScreenShake?.(.2, .25);
        w.traffic?.shout?.(car, pick(REMPIT_HIT));
    }

    gangShout(car) { this.world.traffic?.shout?.(car, pick(REMPIT_SHOUT)); }

    // A gang rode into the roadblock.
    gangCaught(car) {
        const rb = this.roadblock;
        if (!rb || car.gang.caught) return;
        car.gang.caught = true;
        this.say(rb.cops[0], pick(COP_GANG));
        this.world.traffic?.shout?.(car, 'Alamak! Polis!');
    }

    // ---- sekatan jalan raya ------------------------------------------------------
    updateRoadblock(dt, frog, p, h) {
        const w = this.world, rb = this.roadblock;
        if (!rb) {
            this.blockIn -= dt;
            if (this.blockIn > 0) return;
            const site = this.force.roadblock ? SITES[(Number(this.force.roadblock) || 1) - 1] || SITES[0] : pick(SITES);
            if (!this.force.roadblock && Math.hypot(p.x - site.x, p.z - site.z) < 130) { this.blockIn = 30; return; } // never pop up in front of you
            this.roadblock = this.buildRoadblock(site);
            this.roadblock.t = this.force.roadblock ? 1e9 : rnd(150, 240);
            this.blockIn = (h >= 21 || h < 4) ? rnd(150, 260) : rnd(300, 600);
            w.showToast?.(`🚓 Sekatan jalan raya di ${site.name}! Guna ${site.bypass}.`);
            return;
        }
        rb.t -= dt;
        // flashing bars, waving batons
        const flash = Math.floor(this.t / .18) % 2 === 0;
        for (const bar of rb.bars) { bar.red.color.setHex(flash ? 0xff2b2b : 0x3a0a0a); bar.blue.color.setHex(flash ? 0x0a103a : 0x2b5bff); }
        rb.cops.forEach((c, i) => { c.userData.arm.rotation.z = Math.sin(this.t * 4 + i) * .7; });
        // you, passing through
        const inside = Math.abs(p.x - rb.x) < 16 && Math.abs(p.z - rb.z) < rb.half + 2 && Math.abs(p.y - rb.y) < 3.5;
        if (inside && !rb.checked && !frog.isDead) {
            rb.checked = true;
            const cop = rb.cops.reduce((a, b) => (a.position.distanceToSquared(p) < b.position.distanceToSquared(p) ? a : b));
            if (Math.ceil(w.wanted?.level || 0) > 0 && w.police?.bust) { this.say(cop, pick(COP_BUST)); w.police.bust(null); }
            else this.say(cop, pick(COP_PASS));
        }
        if (!inside && Math.hypot(p.x - rb.x, p.z - rb.z) > 30) rb.checked = false;
        // packs up once its time is over and you're not watching
        if (rb.t <= 0 && Math.hypot(p.x - rb.x, p.z - rb.z) > 90) this.removeRoadblock();
    }

    buildRoadblock(site) {
        const g = new THREE.Group(); g.name = 'Sekatan jalan raya';
        const rb = { ...site, group: g, cops: [], bars: [], checked: false };
        const orange = toonMaterial({ color: 0xff7a1a }), white = toonMaterial({ color: 0xffffff });
        // cones: a funnel each way, squeezing the traffic into one lane
        const cones = [];
        for (const s of [-1, 1]) for (let k = -6; k <= 6; k++) {
            const narrow = Math.max(0, 1 - Math.abs(k) / 6);
            cones.push([site.x + k * 2.6, site.z + s * (site.half - 1 - narrow * 3.4)]);
        }
        const cm = new THREE.InstancedMesh(new THREE.ConeGeometry(.28, .78, 10), orange, cones.length);
        const sm = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18, .23, .12, 10), white, cones.length);
        const m = new THREE.Matrix4();
        cones.forEach(([x, z], i) => { cm.setMatrixAt(i, m.makeTranslation(x, site.y + .39, z)); sm.setMatrixAt(i, m.makeTranslation(x, site.y + .44, z)); });
        for (const im of [cm, sm]) { im.castShadow = true; im.instanceMatrix.needsUpdate = true; g.add(im); }
        // patrol cars on the shoulders, lights flashing
        for (const s of [-1, 1]) {
            const car = this.patrolCar(rb);
            car.position.set(site.x + s * 9, site.y, site.z + s * (site.half - 1.7));
            car.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; // parked along the road
            g.add(car);
        }
        // officers on the median and by the cars, waving light batons
        for (const [dx, dz] of [[-3, -.7], [3, .7], [-9, -(site.half - 4)]]) {
            const cop = this.copFrog();
            cop.position.set(site.x + dx, site.y + .62, site.z + dz);
            cop.rotation.y = dx < 0 ? Math.PI / 2 : -Math.PI / 2;
            g.add(cop); rb.cops.push(cop);
        }
        // signs facing the traffic coming each way
        for (const s of [-1, 1]) {
            const sign = this.sign();
            sign.position.set(site.x + s * 24, site.y, site.z + s * .9);
            sign.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
            g.add(sign);
        }
        this.world.scene.add(g);
        return rb;
    }

    patrolCar(rb) {
        const car = new THREE.Group(), mats = new Map();
        const mat = c => { if (!mats.has(c)) mats.set(c, toonMaterial({ color: c })); return mats.get(c); };
        const parts = TYPES.police.parts();
        const red = new THREE.MeshBasicNodeMaterial({ color: 0xff2b2b }), blue = new THREE.MeshBasicNodeMaterial({ color: 0x2b5bff });
        parts.forEach((p, i) => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(p[3], p[4], p[5]), i === 8 ? red : i === 9 ? blue : mat(p[6]));
            mesh.position.set(p[0], p[1], p[2]); mesh.castShadow = true; car.add(mesh);
        });
        const wheel = new THREE.CylinderGeometry(.42, .42, .36, 12).rotateZ(Math.PI / 2), ink = mat(0x22222a);
        for (const [x, z] of TYPES.police.wheels || []) { const w = new THREE.Mesh(wheel, ink); w.position.set(x, .42, z); car.add(w); }
        rb.bars.push({ red: red, blue: blue });
        return car;
    }

    copFrog() {
        const group = new THREE.Group();
        const src = Frog.modelGeometry;
        if (src) {
            const model = src.clone();
            const blue = toonMaterial({ color: 0x3557b7 }), dark = toonMaterial({ color: 0x223a7a }), eye = toonMaterial({ color: 0xffffff }), pupil = toonMaterial({ color: 0x111111 });
            model.traverse(o => {
                if (!o.isMesh) return;
                const n = o.name.toLowerCase();
                o.material = n.includes('pupil') ? pupil : n.includes('eye') ? eye : n.includes('mouth') ? dark : blue;
                o.castShadow = true;
            });
            group.add(model);
        }
        // police cap
        const navy = toonMaterial({ color: 0x1d2a55 });
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.1, .2, 1.0), navy); cap.position.set(0, .7, -.3);
        const brim = new THREE.Mesh(new THREE.BoxGeometry(.9, .05, .35), navy); brim.position.set(0, .62, .3);
        const badge = new THREE.Mesh(new THREE.BoxGeometry(.18, .12, .04), toonMaterial({ color: 0xf2c14e })); badge.position.set(0, .72, .21);
        group.add(cap, brim, badge);
        // a light baton in one hand, waved about
        const arm = new THREE.Group(); arm.position.set(.7, .15, .2);
        const baton = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .8, 8), new THREE.MeshBasicNodeMaterial({ color: 0xff6a1a }));
        baton.position.set(0, .4, 0); arm.add(baton); group.add(arm);
        group.userData.arm = arm;
        // speech bubble
        const div = document.createElement('div'); div.className = 'chat-container npc-chat';
        const bubble = new CSS2DObject(div); bubble.position.set(0, 1.6, 0); group.add(bubble);
        group.userData.chat = div;
        return group;
    }

    sign() {
        const g = new THREE.Group();
        const c = document.createElement('canvas'); c.width = 512; c.height = 160;
        const x = c.getContext('2d');
        x.fillStyle = '#1d2a55'; x.fillRect(0, 0, 512, 160);
        x.fillStyle = '#f2c14e'; x.fillRect(0, 0, 512, 14); x.fillRect(0, 146, 512, 14);
        x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.font = '900 54px Outfit, Arial'; x.fillText('POLIS', 256, 52);
        x.font = '800 38px Outfit, Arial'; x.fillText('SEKATAN JALAN RAYA', 256, 108);
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1), new THREE.MeshBasicNodeMaterial({ map: tex, side: THREE.DoubleSide }));
        board.position.y = 1.5; g.add(board);
        const leg = toonMaterial({ color: 0xffffff });
        for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.1, .1), leg); l.position.set(s * 1.3, .55, 0); g.add(l); }
        return g;
    }

    say(cop, text) {
        const div = cop?.userData?.chat;
        if (!div) return;
        const b = document.createElement('div'); b.className = 'chat-bubble'; b.textContent = text;
        div.prepend(b);
        while (div.children.length > 2) div.lastElementChild.remove();
        b.addEventListener('animationend', () => b.remove());
        setTimeout(() => b.remove(), 3500);
    }

    removeRoadblock() {
        const rb = this.roadblock;
        if (!rb) return;
        rb.group.removeFromParent();
        rb.group.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
        this.roadblock = null;
    }

    // ---- the gang's exhausts -----------------------------------------------------
    // Two detuned oscillators through a low-pass, a fast wobble for the
    // two-stroke "ngeeeng", panned at the gang; louder and higher on a wheelie.
    updateAudio(p) {
        const audio = this.world.audio, ctx = this.world.soundscape?.ctx;
        const live = this.gang?.cars.filter(c => !c.done && !c.caughtStop) || [];
        if (!ctx || !p || !live.length || audio?.isMuted) {
            if (this.voice && ctx) this.voice.g.gain.setTargetAtTime(0, ctx.currentTime, .25);
            return;
        }
        if (!this.voice) {
            const a = ctx.createOscillator(); a.type = 'sawtooth';
            const b = ctx.createOscillator(); b.type = 'square'; b.detune.value = 14;
            const wob = ctx.createOscillator(); wob.frequency.value = 11; const wg = ctx.createGain(); wg.gain.value = 14;
            wob.connect(wg); wg.connect(a.frequency); wg.connect(b.frequency);
            const bg = ctx.createGain(); bg.gain.value = .45;
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 2;
            const g = ctx.createGain(); g.gain.value = 0;
            const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 12; pan.rolloffFactor = 1.1; pan.maxDistance = 400;
            a.connect(lp); b.connect(bg).connect(lp); lp.connect(g).connect(pan).connect(audio.listener.getInput());
            a.start(); b.start(); wob.start();
            this.voice = { a, b, lp, g, pan };
        }
        const v = this.voice, t = ctx.currentTime;
        let x = 0, y = 0, z = 0, wh = 0;
        for (const c of live) { x += c.pos.x; y += c.pos.y || 0; z += c.pos.z; wh += c.wheelie || 0; }
        const n = live.length; wh /= n;
        if (v.pan.positionX) { v.pan.positionX.setTargetAtTime(x / n, t, .05); v.pan.positionY.setTargetAtTime(y / n + 1, t, .05); v.pan.positionZ.setTargetAtTime(z / n, t, .05); }
        else v.pan.setPosition(x / n, y / n + 1, z / n);
        const pitch = 150 + wh * 70 + Math.sin(this.t * 2.3) * 12;
        v.a.frequency.setTargetAtTime(pitch, t, .08); v.b.frequency.setTargetAtTime(pitch * 2.01, t, .08);
        v.g.gain.setTargetAtTime(.32 + .1 * wh, t, .2);
    }
}
