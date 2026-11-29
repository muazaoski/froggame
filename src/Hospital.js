// Hop General: dying now ends in a hospital bed instead of a free respawn.
// You wake up in a ward, Hop General bills you ($8 + 10% of your cash, at
// most $50, charged by the server and allowed to push you into debt like
// police fines), you lie there a few seconds hooked up to a beeping heart
// monitor, then you're discharged at the plaza. Your scooter stays where you
// fell; call it from the phone.
//
// Like the garage, UNIHOP and the holding cell, the ward is a room built once
// far off the map; while you're in it the city holds still and other players
// can't see you.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { toonMaterial } from './ToonStyle.js';
import { money } from './Deliveries.js';
import { HOSPITAL_Z } from './Garage.js';

export const WARD = { x: 0, y: 0, z: HOSPITAL_Z, w: 8, d: 6, h: 3.6 };
const RECOVERY = 6; // seconds in bed
const BED = { x: -.9, z: -1.4, top: .78 };
const LINES = [
    'Nurse Lily checks your vitals.', 'Applying a very large plaster…', 'The doctor says: stop playing in traffic.',
    'Hospital food: flies, again.', 'Hop General · 2 stars on Croak Maps.', 'Feeling hoppier already.',
];

export class Hospital {
    constructor(world, deliveries) {
        this.world = world;
        this.deliveries = deliveries;
        this.inside = false;
        this.buildUI();
    }

    // ---- the room ----------------------------------------------------------------
    build() {
        if (this.room) return;
        const R = WARD, room = new THREE.Group();
        room.name = 'HospitalWard';
        room.position.set(R.x, R.y, R.z);
        const tex = (w, h, draw, rep) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); } return t; };
        const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.receiveShadow = true; room.add(o); return o; };
        const T = (color, map) => toonMaterial({ color, ...(map ? { map } : {}) });

        // Mint walls with a stripe, speckled tile floor.
        const wall = tex(256, 256, (g, w, h) => {
            g.fillStyle = '#cfeee2'; g.fillRect(0, 0, w, h);
            g.fillStyle = '#9fd8c4'; g.fillRect(0, h * .62, w, h * .38);
            g.fillStyle = '#23b5a5'; g.fillRect(0, h * .6, w, 8);
        });
        const floor = tex(256, 256, (g, w, h) => {
            g.fillStyle = '#eef1ee'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(60,80,90,${Math.random() * .12})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
            g.strokeStyle = 'rgba(90,110,120,.22)'; g.lineWidth = 2; for (let x = 0; x <= w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.beginPath(); g.moveTo(0, x); g.lineTo(w, x); g.stroke(); }
        }, [3, 2]);
        const fl = box(R.w, .1, R.d, T(0xffffff, floor), 0, -.05, 0); fl.name = 'WardFloor';
        box(R.w, R.h, .2, T(0xffffff, wall), 0, R.h / 2, -R.d / 2);
        box(.2, R.h, R.d, T(0xffffff, wall), -R.w / 2, R.h / 2, 0);
        box(.2, R.h, R.d, T(0xffffff, wall), R.w / 2, R.h / 2, 0);
        box(R.w, R.h, .2, T(0xffffff, wall), 0, R.h / 2, R.d / 2);
        box(R.w, .2, R.d, T(0xf4f7f5), 0, R.h, 0);
        box(1.6, .08, .5, new THREE.MeshBasicNodeMaterial({ color: 0xfffbe8 }), -.9, R.h - .12, -1.2); // ceiling light

        // The bed: steel frame, mattress, teal blanket, pillow.
        const steel = T(0xb9c2cc), B = BED;
        box(1.9, .5, 2.8, steel, B.x, .25, B.z + .3);
        box(1.8, .2, 2.7, T(0xffffff), B.x, .6, B.z + .3);
        box(1.86, .22, 1.75, T(0x23b5a5), B.x, .78, B.z + .75);
        box(1.88, .1, .2, T(0xf6f0e4), B.x, .9, B.z - .05); // sheet folded over the blanket
        box(1.1, .16, .45, T(0xf6f0e4), B.x, .78, B.z - .78);
        box(1.9, 1, .08, steel, B.x, .85, B.z - 1.08); // headboard
        box(1.9, .55, .08, steel, B.x, .62, B.z + 1.68); // footboard
        // Clipboard chart on the footboard.
        const chart = tex(128, 160, (g, w, h) => {
            g.fillStyle = '#8a5a44'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect(10, 18, w - 20, h - 26);
            g.fillStyle = '#15131c'; g.font = '700 14px Outfit, Arial'; g.fillText('PATIENT: FROG', 16, 40);
            g.font = '12px Outfit, Arial'; ['Hit by: life', 'Diet: flies', 'Mood: ribbit'].forEach((t, i) => g.fillText(t, 16, 64 + i * 18));
            g.strokeStyle = '#e8202a'; g.lineWidth = 2; g.beginPath(); g.moveTo(16, 132); for (let x = 0; x < 90; x += 6) g.lineTo(16 + x, 132 - Math.abs(Math.sin(x * .3)) * 14); g.stroke();
        });
        box(.4, .5, .03, T(0xffffff, chart), B.x, .72, B.z + 1.73);

        // IV stand with a bag.
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 2, 8), steel); pole.position.set(B.x - 1.25, 1, B.z - .5); room.add(pole);
        box(.5, .04, .04, steel, B.x - 1.25, 2, B.z - .5);
        box(.18, .3, .06, T(0xd8f1ff), B.x - 1.1, 1.8, B.z - .5);

        // Heart monitor on a wall arm, with a live ECG screen.
        this.ecg = document.createElement('canvas'); this.ecg.width = 256; this.ecg.height = 128;
        this.ecgTex = new THREE.CanvasTexture(this.ecg); this.ecgTex.colorSpace = THREE.SRGBColorSpace;
        box(.9, .6, .3, T(0x3b3548), B.x + 1.15, 1.75, -R.d / 2 + .3);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(.78, .46), new THREE.MeshBasicNodeMaterial({ map: this.ecgTex }));
        screen.position.set(B.x + 1.15, 1.75, -R.d / 2 + .46); room.add(screen);
        this.ecgX = 0; this.ecgY = 64;

        // Side table: flowers and a get-well balloon.
        const TX = B.x + 1.55;
        box(.6, .6, .5, T(0xe8d3a8), TX, .3, B.z - .6);
        const vase = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, .25, 12), T(0x7c5cd6)); vase.position.set(TX - .1, .72, B.z - .6); room.add(vase);
        for (const [dx, c] of [[-.06, 0xff8fc4], [.05, 0xffd23f], [0, 0xff7a6b]]) { const f = new THREE.Mesh(new THREE.SphereGeometry(.06, 8, 6), T(c)); f.position.set(TX - .1 + dx, .92 + Math.random() * .06, B.z - .6); room.add(f); }
        this.balloon = new THREE.Mesh(new THREE.SphereGeometry(.24, 16, 12), T(0xff5a8a)); this.balloon.scale.y = 1.15;
        this.balloon.position.set(TX + .15, 2.05, B.z - .5); room.add(this.balloon);
        const string = new THREE.Mesh(new THREE.CylinderGeometry(.006, .006, 1.4, 4), T(0xffffff)); string.position.set(TX + .15, 1.2, B.z - .5); room.add(string);
        const getWell = tex(256, 64, (g, w, h) => { g.fillStyle = '#ffffff'; g.font = '900 34px Outfit, Arial'; g.textAlign = 'center'; g.fillText('GET WELL!', w / 2, 44); });
        const tag = new THREE.Mesh(new THREE.PlaneGeometry(.42, .1), new THREE.MeshBasicNodeMaterial({ map: getWell, transparent: true })); tag.position.set(0, 0, .25); this.balloon.add(tag);

        // Privacy curtain on the right, a window, the ward sign.
        box(.04, .04, R.d - .6, steel, 3.4, R.h - .25, 0);
        const curtain = tex(128, 256, (g, w, h) => { g.fillStyle = '#ffb3c7'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.35)'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 6, h); });
        box(.05, 2.6, 1.6, T(0xffffff, curtain), 3.4, R.h - 1.6, -1.8); // pulled back
        box(1.6, 1, .05, new THREE.MeshBasicNodeMaterial({ color: 0x9fd2ff }), -R.w / 2 + .12 + 0, 2.1, .4).rotation.y = Math.PI / 2;
        const sign = tex(512, 96, (g, w, h) => { g.fillStyle = '#23b5a5'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 50px Outfit, Arial'; g.textAlign = 'center'; g.fillText('✚ HOP GENERAL · WARD 3', w / 2, 64); });
        box(2.6, .48, .05, T(0xffffff, sign), 1.4, R.h - .5, -R.d / 2 + .13);

        room.traverse(o => { if (o.isMesh && o !== fl) o.raycast = () => {}; });
        this.world.scene.add(room);
        this.room = room;

        const phys = this.world.physics, mat = phys.groundMaterial;
        const add = (hx, hy, hz, x, y, z) => { const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) }); b.position.set(R.x + x, R.y + y, R.z + z); phys.world.addBody(b); };
        add(R.w / 2, .5, R.d / 2, 0, -.5, 0);
        add(.2, R.h, R.d / 2, -R.w / 2, R.h / 2, 0); add(.2, R.h, R.d / 2, R.w / 2, R.h / 2, 0);
        add(R.w / 2, R.h, .2, 0, R.h / 2, -R.d / 2); add(R.w / 2, R.h, .2, 0, R.h / 2, R.d / 2);
    }

    // ---- in / out ------------------------------------------------------------------
    // Called when the local frog respawns after dying.
    admit() {
        const w = this.world, frog = w.localFrog;
        if (this.inside || !frog?.body || w.jail?.inside) return false;
        this.build();
        if (w.garage?.inside) w.garage.leave(false);
        if (w.store?.inside) w.store.leave();
        if (frog.isRidingScooter) frog.currentScooter?.dismount();
        // A trip to hospital wipes your wanted level, like in the games.
        if ((w.wanted?.level || 0) > 0) w.wanted.clear('died');
        this.inside = true; w.inGarage = true;
        this.left = RECOVERY;
        this.bill = null;
        document.body.classList.add('in-garage', 'in-ward');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = 'hidden';
        this.tuckIn();
        if (w.traffic) w.traffic._prevFrog = null;
        w.cameraOverride = () => this.updateCamera();
        this.line = 0; this.lineIn = 2.6; this.beepIn = .4;
        const sock = this.deliveries.socket;
        if (sock?.connected) {
            sock.timeout(4000).emit('econ:hospital', (err, r) => {
                this.bill = err || !r?.ok ? { bill: 0, charged: 0, offline: true } : r;
                this.render();
                if (this.bill.bill > 0) w.audio?.play?.('cash', { volume: .55, playbackRate: .85 });
            });
        } else this.bill = { bill: 0, charged: 0, offline: true };
        this.ui.hidden = false;
        this.render();
        flash();
        return true;
    }

    // Keep the patient in bed, sitting up, facing the camera.
    tuckIn() {
        const frog = this.world.localFrog;
        if (!frog?.body) return;
        frog.body.position.set(WARD.x + BED.x, WARD.y + BED.top + .45, WARD.z + BED.z - .35);
        frog.body.velocity.set(0, 0, 0);
        frog.facingAngle = 0;
        frog.arrestedUntil = performance.now() + 400; // no hopping out early
    }

    discharge() {
        if (!this.inside) return;
        const w = this.world, frog = w.localFrog;
        this.inside = false; w.inGarage = false; w.cameraOverride = null;
        document.body.classList.remove('in-garage', 'in-ward');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = '';
        this.ui.hidden = true;
        if (frog?.body) {
            const s = w.getSpawnPoint();
            frog.body.position.set(s.x, s.y, s.z);
            frog.body.velocity.set(0, 0, 0);
            frog.arrestedUntil = 0;
        }
        if (w.traffic) w.traffic._prevFrog = null;
        flash();
        w.audio?.play?.('shop_door', { volume: .6, playbackRate: .95 });
        w.showToast?.('Discharged. Get well soon! Your scooter is where you fell: call it from the phone 📱');
    }

    // Every frame from World.step.
    update(dt) {
        if (!this.inside) return;
        this.tuckIn();
        this.left -= dt;
        this.lineIn -= dt;
        if (this.lineIn <= 0) { this.lineIn = 2.6; this.line = (this.line + 1) % LINES.length; this.render(); }
        else this.renderTimer();
        this.beepIn -= dt;
        if (this.beepIn <= 0) { this.beepIn = .85; this.beep(); this.ecgY = 10; }
        this.drawEcg(dt);
        if (this.balloon) this.balloon.position.y = 2.05 + Math.sin(performance.now() / 700) * .04;
        if (this.left <= 0) this.discharge();
    }

    // Heart monitor: a short sine beep with each heartbeat.
    beep() {
        const ctx = this.world.audio?.listener?.context;
        if (!ctx || ctx.state !== 'running' || this.world.audio.isMuted) return;
        const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = 1046;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.05, t + .01); g.gain.setValueAtTime(.05, t + .09); g.gain.linearRampToValueAtTime(0, t + .13);
        o.connect(g).connect(this.world.audio.listener.getInput());
        o.start(t); o.stop(t + .15);
    }

    drawEcg(dt) {
        const g = this.ecg?.getContext('2d');
        if (!g) return;
        const w = this.ecg.width, h = this.ecg.height;
        if (this.ecgX === 0) { g.fillStyle = '#0d1f1a'; g.fillRect(0, 0, w, h); }
        const step = Math.max(1, Math.round(dt * 160));
        g.fillStyle = '#0d1f1a'; g.fillRect(this.ecgX, 0, step + 6, h);
        this.ecgY += (64 - this.ecgY) * .35;
        const y = this.ecgY + (Math.random() - .5) * 3;
        g.strokeStyle = '#45d36a'; g.lineWidth = 3; g.beginPath(); g.moveTo(this.ecgX, this.lastY ?? 64); g.lineTo(this.ecgX + step, y); g.stroke();
        this.lastY = y;
        this.ecgX = (this.ecgX + step) % w;
        if (this.ecgX < step) this.lastY = 64;
        this.ecgTex.needsUpdate = true;
    }

    // From the doorway, looking at the bed.
    updateCamera() {
        const cam = this.world.camera;
        cam.position.set(WARD.x + 1.5, WARD.y + 2.4, WARD.z + WARD.d / 2 - .25);
        cam.lookAt(WARD.x + BED.x + .3, WARD.y + .9, WARD.z + BED.z - .1);
    }

    // ---- UI ------------------------------------------------------------------------
    buildUI() {
        if (typeof document === 'undefined') return;
        const ui = this.ui = document.createElement('div');
        ui.id = 'ward-ui'; ui.hidden = true;
        ui.setAttribute('role', 'status');
        document.body.appendChild(ui);
    }

    render() {
        if (!this.ui) return;
        const b = this.bill;
        let text = 'Printing your bill…';
        if (b) {
            const owe = b.money < 0 ? ` · you owe <b>${money(-b.money)}</b>` : '';
            if (b.offline) text = 'No bill this time.';
            else if (b.bill >= b.charged) text = `Medical bill <b>${money(b.bill)}</b>${owe}`;
            else if (b.bill > 0) text = `Medical bill <b>${money(b.bill)}</b>${owe} (debt limit)`;
            else text = `Already <b>${money(b.maxDebt || 100)}</b> in debt: this one's on the house`;
            if (b.money < 0) text += "<div class=\"cx-debt\">Deliveries pay it off. Shops won't sell to you until you're back in the green.</div>";
        }
        this.ui.innerHTML = `<div class="cx-title">✚ HOP GENERAL</div>
            <div class="cx-fine">${text}</div>
            <div class="cx-time"><span></span></div>
            <div class="cx-bar"><i></i></div>
            <div class="cx-line">${LINES[this.line || 0]}</div>`;
        this.timeEl = this.ui.querySelector('.cx-time span');
        this.barEl = this.ui.querySelector('.cx-bar i');
        this.renderTimer();
    }

    renderTimer() {
        if (!this.timeEl) return;
        const txt = `Discharged in ${Math.max(0, Math.ceil(this.left))}s`;
        if (this.timeEl.textContent !== txt) this.timeEl.textContent = txt;
        this.barEl.style.width = `${Math.max(0, Math.min(100, (1 - this.left / RECOVERY) * 100))}%`;
    }
}

function flash() {
    const f = document.createElement('div');
    f.id = 'teleport-flash';
    document.body.appendChild(f);
    f.addEventListener('animationend', () => f.remove());
}
