// The tanah perkuburan after dark. Everything here is local to you and
// only runs near the cemetery at night:
//   mood     the edges of the screen darken as you walk in, mist hangs
//            low between the graves, the gate lamp flickers (and dies when
//            something's about), the iron gate swings and creaks, an eerie
//            drone hums under it all and your heartbeat thuds inside the walls
//   sounds   an owl, dogs howling somewhere out in the dark
//   her      some nights a pale woman with long black hair and red eyes
//            stands under a frangipani. Her giggle is loudest when she's
//            far (the folklore says that's when she's closest). Walk up and
//            she's gone... and then she's right behind you.
//   others   a pocong (a shrouded corpse, tied at the head) hops between the
//            graves in the mist; red eyes blink in the frangipani crowns.
// Cheap: a handful of sprites and tiny meshes, synth voices and four clips.
import * as THREE from 'three/webgpu';
import { DAY_MS } from './EnvironmentCycle.js';

const MISTS = 14;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class CemeteryNight {
    constructor(world) {
        this.world = world;
        this.hootIn = 4; this.howlIn = 8; this.beatIn = 0; this.giggleIn = 3; this.creakIn = 5;
        this.pocongIn = 12; this.scareAt = 0; this.lampDead = 0;
        // ?ghost=1: she's out every night (for testing)
        this.forceHer = typeof location !== 'undefined' && new URLSearchParams(location.search).get('ghost') === '1';
    }

    get yard() { return this.world.city?.cemetery; }

    build() {
        const c = this.yard, scene = this.world.scene;
        const basic = (color, extra = {}) => new THREE.MeshBasicNodeMaterial({ color, ...extra });
        const noRay = (o) => { o.traverse(x => { x.raycast = () => {}; }); return o; };
        // Mist: soft round sprites lying low.
        const cv = document.createElement('canvas'); cv.width = cv.height = 128;
        const g = cv.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
        grad.addColorStop(0, 'rgba(225,235,250,.7)'); grad.addColorStop(1, 'rgba(225,235,250,0)');
        g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        this.mists = Array.from({ length: MISTS }, () => {
            // tinted grey-blue: unlit sprites would glow white in the dark
            const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: tex, color: 0x6a7690, transparent: true, depthWrite: false, opacity: 0 }));
            s.scale.set(rnd(8, 13), rnd(1.8, 2.8), 1);
            s.position.set(c.cx + rnd(-c.half + 2, c.half - 2), rnd(.5, 1.1), c.cz + rnd(-c.half + 2, c.half - 2));
            s.userData.v = rnd(.2, .5) * (Math.random() < .5 ? -1 : 1);
            s.visible = false; scene.add(noRay(s));
            return s;
        });
        // The gate lamp's flickering glow.
        this.glow = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: tex, color: 0xffe9a8, transparent: true, depthWrite: false, opacity: 0 }));
        this.glow.scale.set(3, 3, 1); this.glow.position.set(c.lamp.x, 5.05, c.lamp.z); this.glow.visible = false;
        scene.add(noRay(this.glow));
        // Iron gate leaves on hinges at the gate posts.
        const iron = basic(0x1c1d22);
        this.gates = [-1, 1].map(side => {
            const pivot = new THREE.Group(); pivot.position.set(c.gate.x + side * c.gate.w / 2, 0, c.gate.z);
            const leaf = new THREE.Group(); leaf.position.x = -side * c.gate.w / 4;
            for (let k = 0; k < 6; k++) { const bar = new THREE.Mesh(new THREE.BoxGeometry(.05, 1.9, .05), iron); bar.position.set((k - 2.5) * c.gate.w / 12, 1.1, 0); leaf.add(bar); }
            for (const y of [.25, 1.1, 1.95]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(c.gate.w / 2, .06, .06), iron); rail.position.y = y; leaf.add(rail); }
            pivot.add(leaf); pivot.userData.side = side;
            scene.add(noRay(pivot));
            return pivot;
        });
        // Her (the pontianak): a long white dress flaring to a ragged hem that
        // floats above the ground, long thin arms with dark nails, a gaunt
        // grey-white face tilted to one side, dark sunken eyes with red glints,
        // and long black hair falling to her waist, some of it over her face.
        const fig = this.figure = new THREE.Group();
        const dressMat = new THREE.MeshBasicNodeMaterial({ color: 0xeef1f6, transparent: true, opacity: .93, side: THREE.DoubleSide });
        const skin = basic(0xcfd7df), ink = basic(0x07060a), nail = basic(0x2b2025);
        const lathe = (pts, mat, seg = 14) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat); return m; };
        const dress = lathe([[.05, 1.42], [.2, 1.38], [.24, 1.15], [.27, .8], [.36, .4], [.5, .08], [.48, .05]], dressMat, 16);
        fig.add(dress);
        for (let k = 0; k < 14; k++) { // ragged, torn hem
            const a = k / 14 * Math.PI * 2, len = .18 + (k * 37 % 11) / 40;
            const shred = new THREE.Mesh(new THREE.ConeGeometry(.07, len, 3), dressMat);
            shred.position.set(Math.cos(a) * .47, .05 - len / 2, Math.sin(a) * .47); shred.rotation.x = Math.PI; fig.add(shred);
        }
        for (const [y, x] of [[.55, .2], [.9, -.15], [.3, -.3]]) { const stain = new THREE.Mesh(new THREE.CircleGeometry(.07, 6), basic(0x8a8176, { transparent: true, opacity: .5 })); stain.position.set(x, y, .3 + (1 - y) * .12); fig.add(stain); }
        // long thin arms hanging down, a little forward, with long dark nails
        for (const s of [-1, 1]) {
            const arm = new THREE.Group(); arm.position.set(s * .22, 1.34, .02); arm.rotation.set(-.12, 0, s * .06);
            const upper = new THREE.Mesh(new THREE.CylinderGeometry(.04, .035, .82, 6), dressMat); upper.position.y = -.41; arm.add(upper);
            const hand = new THREE.Mesh(new THREE.BoxGeometry(.07, .1, .04), skin); hand.position.y = -.86; arm.add(hand);
            for (let f = 0; f < 4; f++) { const fin = new THREE.Mesh(new THREE.CylinderGeometry(.008, .004, .16, 4), nail); fin.position.set((f - 1.5) * .018, -.98, .01); fin.rotation.x = .2; arm.add(fin); }
            fig.add(arm);
        }
        // the head, tilted, with hollow eyes and a thin dark mouth
        const head = this.ghostHead = new THREE.Group(); head.position.set(0, 1.6, .02); head.rotation.set(.12, 0, .28);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(.15, 12, 10), skin); skull.scale.set(1, 1.2, .95); head.add(skull);
        for (const s of [-1, 1]) {
            const socket = new THREE.Mesh(new THREE.SphereGeometry(.042, 8, 6), ink); socket.scale.set(1.1, .8, .4); socket.position.set(s * .055, .03, .13); head.add(socket);
            const glint = new THREE.Mesh(new THREE.SphereGeometry(.013, 6, 4), basic(0xff2a1a)); glint.position.set(s * .055, .03, .145); head.add(glint);
        }
        const mouth = new THREE.Mesh(new THREE.BoxGeometry(.07, .018, .02), ink); mouth.position.set(0, -.08, .135); mouth.rotation.z = -.15; head.add(mouth);
        // hair: a dark cap, strands down the back and sides, a few over the face
        const cap = new THREE.Mesh(new THREE.SphereGeometry(.165, 12, 8, 0, Math.PI * 2, 0, Math.PI * .4), ink); cap.scale.set(1.06, 1.2, 1.06); cap.position.set(0, .03, -.025); head.add(cap);
        this.strands = [];
        const lockAt = (a, len, w, front) => {
            const strand = new THREE.Group(); strand.position.set(Math.sin(a) * .15, .08, Math.cos(a) * .15 + (front ? .02 : 0));
            const lock = new THREE.Mesh(new THREE.BoxGeometry(w, len, .025), ink); lock.position.y = -len / 2; strand.add(lock);
            strand.rotation.set(0, a, 0); head.add(strand); this.strands.push(strand);
        };
        for (let k = 0; k < 14; k++) lockAt(Math.PI * .32 + k / 13 * Math.PI * 1.36, .95 + (k * 13 % 7) / 14, .08, false); // sides and back, to the waist
        for (const a of [-.2, .2]) lockAt(Math.PI * a, .78, .055, true);                                                       // framing the face
        lockAt(Math.PI * -.06, .5, .04, true);                                                                                    // one lock across an eye
        fig.add(head);
        // a faint cold glow around her
        const aura = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: tex, color: 0xb8c8e8, transparent: true, depthWrite: false, opacity: .28 }));
        aura.scale.set(1.8, 2.6, 1); aura.position.y = .95; fig.add(aura);
        fig.userData.faceY = 1.63;
        fig.visible = false; scene.add(noRay(fig));
        // The pocong: a body wrapped in a white shroud, tied at the feet, waist,
        // neck and above the head (the ends fanning out); a sunken grey face
        // with hollow eyes in the opening. It can only hop.
        const poc = this.pocong = new THREE.Group();
        const cloth = new THREE.MeshBasicNodeMaterial({ color: 0xe6e1d3 }), cord = basic(0xa89a7e);
        poc.add(lathe([[.02, 0], [.12, .04], [.27, .22], [.31, .6], [.32, 1.1], [.33, 1.32], [.2, 1.6], [.25, 1.74], [.24, 1.92], [.12, 2.04], [.05, 2.1]], cloth, 14));
        for (const [y, r] of [[.2, .26], [.95, .32], [1.6, .2], [2.04, .12]]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, .028, 4, 14), cord); t.position.y = y; t.rotation.x = Math.PI / 2; poc.add(t); }
        for (let k = 0; k < 5; k++) { // the knotted ends sticking up
            const end = new THREE.Mesh(new THREE.ConeGeometry(.05, .26, 3), cloth); const a = k / 5 * Math.PI * 2;
            end.position.set(Math.cos(a) * .05, 2.2, Math.sin(a) * .05); end.rotation.set(Math.sin(a) * .5, 0, -Math.cos(a) * .5); poc.add(end);
        }
        const hole = new THREE.Mesh(new THREE.SphereGeometry(.13, 10, 8), ink); hole.scale.set(1, 1.15, .35); hole.position.set(0, 1.82, .2); poc.add(hole);
        const pface = new THREE.Mesh(new THREE.SphereGeometry(.105, 10, 8), basic(0x8d9488)); pface.scale.set(1, 1.15, .4); pface.position.set(0, 1.81, .225); poc.add(pface);
        for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.026, 6, 4), ink); e.position.set(s * .038, 1.84, .26); poc.add(e); const pin = new THREE.Mesh(new THREE.SphereGeometry(.007, 4, 3), basic(0xf4f0e0)); pin.position.set(s * .038, 1.84, .284); poc.add(pin); }
        for (const [y, x, z] of [[.5, .2, .24], [1.15, -.18, .26], [.3, -.12, -.25]]) { const stain = new THREE.Mesh(new THREE.SphereGeometry(.07, 6, 4), basic(0x9a8a6c)); stain.scale.set(1, 1.4, .25); stain.position.set(x, y, z); poc.add(stain); }
        poc.visible = false; scene.add(noRay(poc));
        // Red eyes in the trees.
        const eyeTex = (() => { const e = document.createElement('canvas'); e.width = 64; e.height = 32; const eg = e.getContext('2d'); for (const x of [16, 48]) { const r = eg.createRadialGradient(x, 16, 1, x, 16, 12); r.addColorStop(0, 'rgba(255,60,40,1)'); r.addColorStop(1, 'rgba(255,0,0,0)'); eg.fillStyle = r; eg.fillRect(0, 0, 64, 32); } const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; return t; })();
        const trees = this.trees();
        this.eyes = trees.slice(0, 3).map(t => {
            const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: eyeTex, transparent: true, depthWrite: false }));
            s.scale.set(.5, .25, 1); s.position.set(t[0] + rnd(-.6, .6), 2.9 * (t[2] || 1), t[1] + rnd(-.6, .6)); s.visible = false;
            scene.add(noRay(s));
            return { s, blink: rnd(0, 4) };
        });
        // Vignette over the screen while you're in there.
        this.dark = document.createElement('div');
        this.dark.id = 'cemetery-dark';
        Object.assign(this.dark.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '900', opacity: '0', transition: 'opacity .8s',
            background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(4,6,14,.55) 70%, rgba(2,3,8,.88) 100%)' });
        document.body.appendChild(this.dark);
        this.built = true;
    }

    trees() { const c = this.yard; return (this.world.city?.frangipanis || []).filter(t => Math.abs(t[0] - c.cx) < c.half && Math.abs(t[1] - c.cz) < c.half); }

    update(dt) {
        const w = this.world, c = this.yard, p = w.localFrog?.body?.position;
        if (!c || !p) return;
        const s = w.environment?.state, night = 1 - (s?.daylight ?? 1);
        const d = Math.hypot(p.x - c.cx, p.z - c.cz);
        const inside = Math.abs(p.x - c.cx) < c.half + 1 && Math.abs(p.z - c.cz) < c.half + 1;
        const active = night > .5 && d < 140 && !w.inGarage && !w.localFrog.isDead;
        if (!active && !this.built) return;
        if (!this.built) this.build();
        // Screen edges close in once you're through the gate.
        this.dark.style.opacity = active && inside ? String(Math.min(1, (night - .5) * 2)) : '0';
        for (const m of this.mists) {
            m.visible = active;
            if (!active) continue;
            m.material.opacity += ((night - .5) * .9 - m.material.opacity) * Math.min(1, dt);
            m.position.x += m.userData.v * dt;
            if (Math.abs(m.position.x - c.cx) > c.half - 1.5) m.userData.v *= -1;
        }
        const ss = w.soundscape;
        if (ss?.ctx) ss.set('eerie', 'eerie', active ? Math.max(0, 1 - d / 70) * .55 * night : 0, 20000, .8);
        if (!active) { for (const o of [this.figure, this.pocong, this.glow]) o.visible = false; for (const e of this.eyes) e.s.visible = false; return; }
        this.updateLamp(dt);
        this.updateGates(dt, d);
        this.updateEyes(dt, p);
        // Sounds of the place.
        this.hootIn -= dt;
        if (this.hootIn <= 0) { this.hootIn = rnd(7, 15); if (d < 70) this.hoot(c.cx + rnd(-10, 10), c.cz + rnd(-10, 10)); }
        this.howlIn -= dt;
        if (this.howlIn <= 0) { this.howlIn = rnd(14, 28); if (d < 120) this.howl(p); }
        const near = this.figure.visible ? Math.hypot(p.x - this.figure.position.x, p.z - this.figure.position.z) : 99;
        this.beatIn -= dt;
        if (inside && this.beatIn <= 0) { this.beatIn = near < 25 ? .55 : .95; w.audio?.play?.('heartbeat', { volume: near < 25 ? .9 : .55, randomizePitch: false }); }
        this.updateFigure(dt, p, s);
        this.updatePocong(dt, p, inside || d < 45);
        this.updateScare(dt, p);
    }

    updateLamp(dt) {
        const now = performance.now();
        let k = .85 + Math.random() * .15;
        if (Math.random() < dt * 1.5) this.flickerT = now + rnd(60, 400);       // a stutter now and then
        if (now < (this.flickerT || 0)) k = Math.random() < .5 ? .1 : .6;
        if (now < this.lampDead) k = 0;                                           // something's here
        this.glow.visible = true;
        this.glow.material.opacity = k * .9;
    }

    updateGates(dt, d) {
        this.wind = (this.wind || 0) + dt;
        for (const gp of this.gates) {
            const sway = gp.userData.side < 0 ? .35 + Math.sin(this.wind * .6) * .3 + Math.sin(this.wind * 1.7) * .08 : .08;
            gp.rotation.y = -gp.userData.side * sway;
        }
        this.creakIn -= dt;
        if (this.creakIn <= 0) { this.creakIn = rnd(6, 13); if (d < 50) this.world.audio?.playSpatial?.('gate_creak', this.gates[0].position, { volume: .9, refDistance: 8 }); }
    }

    updateEyes(dt, p) {
        for (const e of this.eyes) {
            e.blink -= dt;
            const d = Math.hypot(p.x - e.s.position.x, p.z - e.s.position.z);
            if (e.blink <= 0) { e.blink = rnd(2, 6); e.on = Math.random() < .6; }
            e.s.visible = e.on && d > 12 && d < 60 && e.blink > .15;
        }
    }

    // Some nights (late, after 21:00), under one of the frangipani trees.
    updateFigure(dt, p, s) {
        const fig = this.figure, trees = this.trees();
        const late = s && (s.hour >= 21 || s.hour < 5);
        const night = Math.floor(Date.now() / DAY_MS);
        if (!late || !trees.length || (night % 2 === 1 && !this.forceHer)) { fig.visible = false; return; }
        if (performance.now() < (this.gone || 0) || this.scare) { fig.visible = false; return; }
        const tree = this.tree ||= pick(trees);
        const d = Math.hypot(p.x - tree[0], p.z - tree[1]);
        if (fig.visible && d < 13) {
            // Gone the moment you get close, and the lamp dies... then she's behind you.
            fig.visible = false; this.tree = null; this.gone = performance.now() + 90000;
            this.lampDead = performance.now() + 3500;
            this.gust(tree[0], tree[1]);
            this.scare = { at: performance.now() + rnd(1800, 3200), until: 0 };
            return;
        }
        fig.visible = d > 13 && d < 60;
        if (!fig.visible) return;
        const ax = p.x - tree[0], az = p.z - tree[1], ad = Math.hypot(ax, az) || 1;
        fig.position.set(tree[0] + ax / ad * .9, .18 + Math.sin(performance.now() / 900) * .06, tree[1] + az / ad * .9);
        this.sway();
        fig.rotation.y = Math.atan2(ax, az);
        // Her laugh: faint when she's near, loud when she's far (so the stories go).
        this.giggleIn -= dt;
        if (this.giggleIn <= 0) { this.giggleIn = rnd(6, 11); this.giggle(Math.min(1, .25 + (d - 13) / 40)); }
    }

    // ...and then she's right behind you, between you and the camera.
    updateScare(dt, p) {
        const sc = this.scare, fig = this.figure, now = performance.now();
        if (!sc) return;
        if (!sc.until && now >= sc.at) {
            // A few metres in front of the lens, floating (they fly, so the
            // stories say): right in your face whatever the camera is doing.
            const camera = this.world.camera, cam = camera.position, fwd = camera.getWorldDirection(new THREE.Vector3());
            fig.position.copy(cam).addScaledVector(fwd, 3.4);
            fig.position.y = cam.y - fig.userData.faceY * 1.25;
            fig.rotation.y = Math.atan2(cam.x - fig.position.x, cam.z - fig.position.z);
            fig.visible = true; fig.scale.setScalar(1.25);
            sc.until = now + 900;
            this.world.audio?.play?.('stinger', { volume: 1, randomizePitch: false });
            this.world.triggerScreenShake?.(.25, .35);
            this.lampDead = now + 1500;
        } else if (sc.until && now >= sc.until) {
            fig.visible = false; fig.scale.setScalar(1);
            this.scare = null;
        } else if (sc.until) {
            // hold her there, in front of the lens, until it's over
            const camera = this.world.camera, fwd = camera.getWorldDirection(new THREE.Vector3());
            fig.position.copy(camera.position).addScaledVector(fwd, 3.4); fig.position.y = camera.position.y - fig.userData.faceY * 1.25; this.sway(3);
            fig.rotation.y = Math.atan2(camera.position.x - fig.position.x, camera.position.z - fig.position.z);
            fig.visible = true;
        }
    }

    // A pocong hops across the graves in the mist, then is simply not there.
    updatePocong(dt, p, near) {
        const pc = this.pocong, c = this.yard;
        if (!pc.userData.path) {
            pc.visible = false;
            this.pocongIn -= dt;
            if (!near || this.pocongIn > 0) return;
            this.pocongIn = rnd(35, 70);
            // From one side of the yard to the other, away from you.
            for (let k = 0; k < 6; k++) {
                const a = Math.random() * Math.PI * 2, r0 = rnd(16, 26);
                const sx = p.x + Math.cos(a) * r0, sz = p.z + Math.sin(a) * r0;
                if (Math.abs(sx - c.cx) > c.half - 2 || Math.abs(sz - c.cz) > c.half - 2) continue;
                const b = a + rnd(1, 2) * (Math.random() < .5 ? -1 : 1);
                pc.userData.path = { x: sx, z: sz, vx: Math.cos(b) * 1.1, vz: Math.sin(b) * 1.1, hops: 0, t: 0 };
                break;
            }
            return;
        }
        const path = pc.userData.path;
        path.t += dt;
        const phase = (path.t % .9) / .9; // one hop every 0.9 s
        if (phase < (path.prev ?? 0)) { path.hops++; this.thud(path.x, path.z); }
        path.prev = phase;
        if (phase < .6) { path.x += path.vx * dt * 1.7; path.z += path.vz * dt * 1.7; }
        const d = Math.hypot(p.x - path.x, p.z - path.z);
        if (path.hops > 9 || d < 9 || Math.abs(path.x - c.cx) > c.half - 1 || Math.abs(path.z - c.cz) > c.half - 1) { pc.userData.path = null; pc.visible = false; return; }
        pc.visible = true;
        const air = Math.sin(Math.min(1, phase / .6) * Math.PI);
        pc.position.set(path.x, air * .5, path.z);
        pc.scale.set(1 + (1 - air) * .06, 1 - (1 - air) * .08 + air * .04, 1 + (1 - air) * .06);
        pc.rotation.y = Math.atan2(p.x - path.x, p.z - path.z);
    }

    // Her hair drifts as if there's a wind only she can feel.
    sway(k = 1) {
        const t = performance.now() / 1000;
        (this.strands || []).forEach((st, i) => { st.rotation.x = Math.sin(t * 1.3 + i) * .07 * k + .04; st.rotation.z = Math.sin(t * .9 + i * 1.7) * .05 * k; });
        if (this.ghostHead) this.ghostHead.rotation.z = .28 + Math.sin(t * .6) * .05 * k;
    }

    // ---- sounds ------------------------------------------------------------------
    voice(build) {
        const a = this.world.audio, ctx = a?.listener?.context;
        if (!ctx || ctx.state !== 'running' || a.isMuted) return;
        build(ctx, a.listener.getInput(), ctx.currentTime);
    }
    pan(ctx, out, x, z, y = 4, ref = 10) {
        const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = ref; p.rolloffFactor = 1.2;
        p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; p.connect(out); return p;
    }
    hoot(x, z) { // "hoo... hoo-hoo"
        this.voice((ctx, out, t) => {
            const dest = this.pan(ctx, out, x, z);
            for (const [at, len] of [[0, .45], [.75, .22], [1.05, .4]]) {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'sine'; o.frequency.setValueAtTime(390, t + at); o.frequency.linearRampToValueAtTime(350, t + at + len);
                g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(.09, t + at + .06); g.gain.linearRampToValueAtTime(0, t + at + len);
                o.connect(g).connect(dest); o.start(t + at); o.stop(t + at + len + .05);
            }
        });
    }
    howl(p) { // a dog somewhere out in the dark: a long rising, wavering howl
        this.voice((ctx, out, t) => {
            const a = Math.random() * Math.PI * 2, dest = this.pan(ctx, out, p.x + Math.cos(a) * 80, p.z + Math.sin(a) * 80, 2, 30);
            const o = ctx.createOscillator(), vib = ctx.createOscillator(), vg = ctx.createGain(), g = ctx.createGain(), f = ctx.createBiquadFilter();
            o.type = 'sawtooth'; o.frequency.setValueAtTime(420, t); o.frequency.linearRampToValueAtTime(720, t + .9); o.frequency.linearRampToValueAtTime(650, t + 2.4); o.frequency.linearRampToValueAtTime(480, t + 3);
            vib.frequency.value = 5.5; vg.gain.value = 9; vib.connect(vg).connect(o.frequency);
            f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 3;
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.07, t + .5); g.gain.setValueAtTime(.07, t + 2.4); g.gain.linearRampToValueAtTime(0, t + 3);
            o.connect(f).connect(g).connect(dest); o.start(t); vib.start(t); o.stop(t + 3.1); vib.stop(t + 3.1);
        });
    }
    giggle(level) { // a thin, high "hi-hi-hi-hiii" that falls away
        this.voice((ctx, out, t) => {
            const fig = this.figure.position, dest = this.pan(ctx, out, fig.x, fig.z, 2, 40);
            for (let k = 0; k < 6; k++) {
                const t0 = t + k * .17, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
                o.type = 'triangle'; o.frequency.setValueAtTime(1150 - k * 55, t0); o.frequency.linearRampToValueAtTime(980 - k * 60, t0 + .12);
                f.type = 'bandpass'; f.frequency.value = 1600; f.Q.value = 1.4;
                g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.06 * level, t0 + .02); g.gain.exponentialRampToValueAtTime(.0005, t0 + (k === 5 ? .5 : .14));
                o.connect(f).connect(g).connect(dest); o.start(t0); o.stop(t0 + .55);
            }
        });
    }
    thud(x, z) { // the pocong landing
        this.voice((ctx, out, t) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(45, t + .18);
            g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + .22);
            o.connect(g).connect(this.pan(ctx, out, x, z, .3, 6)); o.start(t); o.stop(t + .25);
        });
    }
    gust(x, z) { // a cold rush of air through the leaves
        this.voice((ctx, out, t) => {
            const len = Math.floor(ctx.sampleRate * 1.4), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
            const s = ctx.createBufferSource(); s.buffer = b;
            const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.5;
            f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(1600, t + 1.2);
            const g = ctx.createGain(); g.gain.value = .2;
            s.connect(f).connect(g).connect(this.pan(ctx, out, x, z)); s.start(t);
        });
    }
}
