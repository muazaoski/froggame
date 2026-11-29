// Scooter horns: press H while riding (or tap 📯 on a phone). You hear your
// own horn up close; the server tells everyone else, who hear it from where
// your frog is. Pedestrians nearby have opinions about it.
// The horn you've fitted lives in your ride look (garage → Horns).
import { HORNS } from './RideLook.js';

const HONKED = ['Beep yourself!', "I'm walking here!", 'Cute horn 😂', 'HONK HONK', 'Rude!', 'Was that a duck?', 'Nice horn, frog.', 'Not the sidewalk!'];
const COOLDOWN = 350;

export class Horns {
    constructor(world, input, deliveries) {
        this.world = world; this.input = input; this.deliveries = deliveries;
        this.last = 0;
        if (typeof window === 'undefined') return;
        window.addEventListener('keydown', (e) => {
            if (e.code !== 'KeyH' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
            if (this.input?.blocked || this.input?.chatOpen) return;
            this.honk();
        });
        // Phone: a horn button next to the other quick buttons, shown while riding.
        const utils = document.getElementById('mobile-utils');
        if (utils) {
            const b = this.btn = document.createElement('button');
            b.className = 'm-util-btn'; b.id = 'm-btn-horn'; b.type = 'button'; b.textContent = '📯'; b.hidden = true;
            b.setAttribute('aria-label', 'Horn');
            b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.honk(); });
            utils.prepend(b);
        }
    }

    // Hooked up once the network socket exists.
    bind() {
        const sock = this.deliveries.socket;
        if (this.bound || !sock) return;
        this.bound = true;
        sock.on('playerHonk', ({ id, horn } = {}) => {
            const frog = this.world.frogs?.[id];
            if (!frog || frog.isLocal || frog.awayInGarage || !frog.mesh) return;
            this.play(horn, frog.mesh.position, false);
        });
    }

    update() {
        this.bind();
        const riding = !!this.world.localFrog?.isRidingScooter && !this.world.inGarage;
        if (this.btn && this.btn.hidden === riding) this.btn.hidden = !riding;
    }

    get horn() { return HORNS[this.world.myScooter?.look?.horn] ? this.world.myScooter.look.horn : 'beep'; }

    honk(horn = this.horn, preview = false) {
        const frog = this.world.localFrog, now = performance.now();
        if (!preview && (!frog?.isRidingScooter || this.world.inGarage)) return;
        if (now - this.last < COOLDOWN) return;
        this.last = now;
        this.play(horn, frog?.mesh?.position, true);
        if (preview) return;
        this.deliveries.socket?.emit('honk');
        this.deliveries.extras?.onHonk(frog.mesh.position);
        // Pedestrians right there react.
        const p = frog.mesh.position;
        for (const npc of this.world.npcs?.npcs || []) {
            if (!npc.active || npc.down) continue;
            const q = npc.body?.position;
            if (q && Math.hypot(q.x - p.x, q.z - p.z) < 7 && Math.random() < .45) npc.say?.(HONKED[Math.floor(Math.random() * HONKED.length)], false);
        }
    }

    // local: your own horn (plain, close); otherwise positional from the honker.
    play(horn, position, local) {
        const def = HORNS[horn] || HORNS.beep, audio = this.world.audio;
        if (!def.sound) return this.beep(position, local);
        if (local || !position) audio?.play?.(def.sound, { volume: .85, randomizePitch: false });
        else audio?.playSpatial?.(def.sound, position, { volume: 1, refDistance: 9, randomizePitch: false });
    }

    // The free horn: a two-tone beep-beep synthesised on the spot.
    beep(position, local) {
        const listener = this.world.audio?.listener, ctx = listener?.context;
        if (!ctx || ctx.state !== 'running' || this.world.audio?.isMuted) return;
        let vol = .14;
        if (!local && position) { const c = this.world.camera.position; vol *= Math.max(0, 1 - Math.hypot(position.x - c.x, position.z - c.z) / 70); }
        if (vol < .004) return;
        const out = listener.getInput?.() || ctx.destination;
        for (let b = 0; b < 2; b++) {
            const t0 = ctx.currentTime + b * .19, dur = .14;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .012); g.gain.setValueAtTime(vol, t0 + dur - .03); g.gain.linearRampToValueAtTime(0, t0 + dur);
            const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
            for (const hz of [470, 590]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = hz; o.connect(f); o.start(t0); o.stop(t0 + dur + .02); }
            f.connect(g).connect(out);
        }
    }
}

// Shop sounds (garage + UNIHOP): ka-ching, then a sparkle when something gets fitted.
export function playBuySound(world, fitted = false) {
    world.audio?.play?.('buy', { volume: .8, randomizePitch: false });
    if (fitted) setTimeout(() => world.audio?.play?.('sparkle', { volume: .5, randomizePitch: false }), 260);
}
