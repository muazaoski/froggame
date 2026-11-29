// The tanah perkuburan after dark: low mist drifting between the graves, an
// owl somewhere in the frangipani, and (some nights) a pale figure standing
// under one of the trees, the way Malaysian ghost stories put her there. She's
// only ever seen from a distance: walk closer and she's gone, with a gust.
//
// Cheap: eight mist sprites and one small figure, updated only when you're
// near the cemetery at night; sounds are synthesised.
import * as THREE from 'three/webgpu';
import { DAY_MS } from './EnvironmentCycle.js';

const MISTS = 8;
const rnd = (a, b) => a + Math.random() * (b - a);

export class CemeteryNight {
    constructor(world) {
        this.world = world;
        this.hootIn = 4;
        this.ghostShownFor = 0;
    }

    get yard() { return this.world.city?.cemetery; }

    build() {
        const c = this.yard, scene = this.world.scene;
        // Mist: soft round sprites lying low.
        const cv = document.createElement('canvas'); cv.width = cv.height = 128;
        const g = cv.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
        grad.addColorStop(0, 'rgba(235,240,255,.55)'); grad.addColorStop(1, 'rgba(235,240,255,0)');
        g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        this.mists = Array.from({ length: MISTS }, () => {
            const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
            s.scale.set(rnd(7, 11), rnd(1.6, 2.4), 1);
            s.position.set(c.cx + rnd(-c.half + 3, c.half - 3), rnd(.5, .9), c.cz + rnd(-c.half + 3, c.half - 3));
            s.userData.v = rnd(.2, .45) * (Math.random() < .5 ? -1 : 1);
            s.raycast = () => {}; s.visible = false;
            scene.add(s);
            return s;
        });
        // The figure: a long white robe, long black hair, sitting on a branch.
        const fig = this.figure = new THREE.Group();
        const robe = new THREE.Mesh(new THREE.ConeGeometry(.34, 1.3, 8), new THREE.MeshBasicNodeMaterial({ color: 0xf2f4f8, transparent: true, opacity: .9 }));
        robe.position.y = .1;
        const hair = new THREE.Mesh(new THREE.BoxGeometry(.36, .9, .3), new THREE.MeshBasicNodeMaterial({ color: 0x0c0b10 }));
        hair.position.set(0, .55, -.04);
        const face = new THREE.Mesh(new THREE.BoxGeometry(.24, .26, .06), new THREE.MeshBasicNodeMaterial({ color: 0xdfe6ee }));
        face.position.set(0, .7, .13);
        fig.add(robe, hair, face);
        fig.traverse(o => { o.raycast = () => {}; });
        fig.visible = false;
        scene.add(fig);
        this.built = true;
    }

    update(dt) {
        const w = this.world, c = this.yard, p = w.localFrog?.body?.position;
        if (!c || !p) return;
        const s = w.environment?.state, night = 1 - (s?.daylight ?? 1);
        const d = Math.hypot(p.x - c.cx, p.z - c.cz);
        const active = night > .5 && d < 140 && !w.inGarage;
        if (!active && !this.built) return;
        if (!this.built) this.build();
        // Mist fades in after dark.
        for (const m of this.mists) {
            m.visible = active;
            if (!active) continue;
            m.material.opacity += ((night - .5) * 1.1 - m.material.opacity) * Math.min(1, dt);
            m.position.x += m.userData.v * dt;
            if (Math.abs(m.position.x - c.cx) > c.half - 2) m.userData.v *= -1;
        }
        if (!active) { this.figure.visible = false; return; }
        // An owl, now and then, when you're nearby.
        this.hootIn -= dt;
        if (this.hootIn <= 0) { this.hootIn = rnd(7, 15); if (d < 70) this.hoot(c.cx + rnd(-10, 10), c.cz + rnd(-10, 10)); }
        this.updateFigure(dt, p, s);
    }

    // Some nights (late, after 21:00), in one of the frangipani trees.
    updateFigure(dt, p, s) {
        const fig = this.figure, trees = (this.world.city?.frangipanis || []).filter(t => Math.hypot(t[0] - this.yard.cx, t[1] - this.yard.cz) < this.yard.half);
        const late = s && (s.hour >= 21 || s.hour < 5);
        const night = Math.floor(Date.now() / DAY_MS);
        if (!late || !trees.length || night % 2 === 1) { fig.visible = false; return; }
        const tree = this.tree ||= trees[Math.floor(Math.random() * trees.length)];
        const d = Math.hypot(p.x - tree[0], p.z - tree[1]);
        if (fig.visible && d < 13) {
            // Gone, the moment you get close.
            fig.visible = false; this.tree = null; this.gone = performance.now() + 60000;
            this.gust(tree[0], tree[1]);
            return;
        }
        if (performance.now() < (this.gone || 0)) return;
        fig.visible = d > 13 && d < 55;
        if (!fig.visible) return;
        // Standing under the tree, on your side of the trunk, facing you.
        const ax = p.x - tree[0], az = p.z - tree[1], ad = Math.hypot(ax, az) || 1;
        fig.position.set(tree[0] + ax / ad * .9, .72 + Math.sin(performance.now() / 900) * .03, tree[1] + az / ad * .9);
        fig.rotation.y = Math.atan2(ax, az);
    }

    // ---- sounds ------------------------------------------------------------------
    voice(build) {
        const a = this.world.audio, ctx = a?.listener?.context;
        if (!ctx || ctx.state !== 'running' || a.isMuted) return;
        build(ctx, a.listener.getInput(), ctx.currentTime);
    }
    pan(ctx, out, x, z) {
        const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 10; p.rolloffFactor = 1.2;
        p.positionX.value = x; p.positionY.value = 4; p.positionZ.value = z; p.connect(out); return p;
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
    gust(x, z) { // a cold rush of air through the leaves
        this.voice((ctx, out, t) => {
            const len = Math.floor(ctx.sampleRate * 1.4), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
            const s = ctx.createBufferSource(); s.buffer = b;
            const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.5;
            f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(1600, t + 1.2);
            const g = ctx.createGain(); g.gain.value = .18;
            s.connect(f).connect(g).connect(this.pan(ctx, out, x, z)); s.start(t);
        });
    }
}
