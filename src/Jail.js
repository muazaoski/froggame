// Holding cell: getting BUSTED now costs something. The cops fine you
// (server-side, scaled by your wanted stars, never more than you have) and
// you sit in a small HopPD holding cell for a few seconds before you're
// released at the plaza. Your scooter stays where you were arrested; call it
// from the phone.
//
// Like the garage and UNIHOP, the cell is a room built once far off the map.
// While you're inside, the city holds still and other players can't see you.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { toonMaterial } from './ToonStyle.js';
import { money } from './Deliveries.js';
import { CELL_Z } from './Garage.js';

export const CELL = { x: 0, y: 0, z: CELL_Z, w: 7, d: 5, h: 3.6 };
export const cellSeconds = (stars) => 5 + 2 * Math.max(1, Math.min(5, stars | 0)); // 7 to 15 s
const LINES = [
    'Processing your ribbit…', 'Taking your mugshot. Smile!', 'The sergeant is filling in forms.',
    'Someone is eating your fries.', 'Thinking about what you did…', 'The toilet is judging you.',
];

export class Jail {
    constructor(world, deliveries) {
        this.world = world;
        this.deliveries = deliveries;
        this.inside = false;
        this.buildUI();
    }

    // ---- the room ----------------------------------------------------------------
    build() {
        if (this.room) return;
        const C = CELL, room = new THREE.Group();
        room.name = 'HoldingCell';
        room.position.set(C.x, C.y, C.z);
        const tex = (w, h, draw, rep) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); } return t; };
        const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.receiveShadow = true; room.add(o); return o; };
        const T = (color, map) => toonMaterial({ color, ...(map ? { map } : {}) });

        // Cinder-block walls with tally marks and a scrawled frog.
        const blocks = (g, w, h) => {
            g.fillStyle = '#c9c4b6'; g.fillRect(0, 0, w, h);
            g.strokeStyle = 'rgba(60,55,45,.28)'; g.lineWidth = 3;
            for (let y = 0, r = 0; y <= h; y += 32, r++) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (r % 2) * 32; x <= w; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } }
            for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
        };
        const back = tex(512, 256, (g, w, h) => {
            blocks(g, w, h);
            g.strokeStyle = 'rgba(40,35,30,.65)'; g.lineWidth = 3; g.lineCap = 'round';
            for (let s = 0; s < 3; s++) { const x0 = 330 + s * 46; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(x0 + i * 7, 70); g.lineTo(x0 + i * 7, 104); g.stroke(); } g.beginPath(); g.moveTo(x0 - 4, 100); g.lineTo(x0 + 26, 74); g.stroke(); }
            g.beginPath(); g.ellipse(120, 92, 30, 20, 0, 0, 7); g.stroke();
            g.beginPath(); g.arc(106, 70, 8, 0, 7); g.stroke(); g.beginPath(); g.arc(134, 70, 8, 0, 7); g.stroke();
            g.beginPath(); g.arc(120, 96, 10, .2, Math.PI - .2); g.stroke();
            g.font = '700 22px "Comic Sans MS", Outfit, Arial'; g.fillStyle = 'rgba(40,35,30,.7)'; g.fillText('ribbit was here', 70, 150);
        });
        const side = tex(256, 256, blocks);
        const floor = tex(256, 256, (g, w, h) => {
            g.fillStyle = '#8f8d88'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .07})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
            g.fillStyle = 'rgba(30,30,30,.25)'; g.beginPath(); g.arc(w / 2, h / 2, 10, 0, 7); g.fill(); // drain
        }, [2, 2]);
        const floorMesh = box(C.w + 6, .1, C.d + 6, T(0xffffff, floor), 0, -.05, 1.5);
        floorMesh.name = 'CellFloor';
        box(C.w, C.h, .2, T(0xffffff, back), 0, C.h / 2, -C.d / 2);
        box(.2, C.h, C.d, T(0xffffff, side), -C.w / 2, C.h / 2, 0);
        box(.2, C.h, C.d, T(0xffffff, side), C.w / 2, C.h / 2, 0);
        box(C.w, .2, C.d + 6, T(0x9d9888), 0, C.h, 1.5); // ceiling
        // Corridor outside: a wall behind the camera and a stripe on the floor.
        box(C.w + 6, C.h, .2, T(0xb7b2a4, side), 0, C.h / 2, C.d / 2 + 4.4);
        box(.2, C.h, 4.4, T(0xb7b2a4, side), -C.w / 2 - 3, C.h / 2, C.d / 2 + 2.2);
        box(.2, C.h, 4.4, T(0xb7b2a4, side), C.w / 2 + 3, C.h / 2, C.d / 2 + 2.2);
        box(3, C.h, .2, T(0xb7b2a4, side), -C.w / 2 - 1.5, C.h / 2, C.d / 2); box(3, C.h, .2, T(0xb7b2a4, side), C.w / 2 + 1.5, C.h / 2, C.d / 2);
        box(C.w, .02, .25, T(0xffd23f), 0, .01, C.d / 2 + .5);

        // The bars: one instanced mesh, a frame and a door with a lock.
        const steel = T(0x5c6170);
        const n = 15, barGeo = new THREE.CylinderGeometry(.035, .035, C.h, 8);
        const bars = new THREE.InstancedMesh(barGeo, steel, n), m = new THREE.Matrix4();
        for (let i = 0; i < n; i++) { m.makeTranslation(-C.w / 2 + .25 + i * (C.w - .5) / (n - 1), C.h / 2, C.d / 2); bars.setMatrixAt(i, m); }
        room.add(bars);
        box(C.w, .12, .14, steel, 0, .06, C.d / 2); box(C.w, .12, .14, steel, 0, C.h - .3, C.d / 2); box(C.w, .08, .1, steel, 0, 1.9, C.d / 2);
        box(.12, C.h, .16, steel, .9, C.h / 2, C.d / 2); box(.12, C.h, .16, steel, 2.1, C.h / 2, C.d / 2);
        box(.22, .3, .14, T(0xd0a637), 1.95, 1.2, C.d / 2 + .06); // lock

        // Furniture: a bench, a steel toilet and sink, a barred window.
        const wood = T(0x8a5a44);
        box(3.2, .12, .7, wood, -1.4, .55, -C.d / 2 + .45);
        box(.12, .55, .6, steel, -2.8, .27, -C.d / 2 + .45); box(.12, .55, .6, steel, 0, .27, -C.d / 2 + .45);
        const toilet = new THREE.Mesh(new THREE.CylinderGeometry(.28, .22, .45, 16), T(0xcfd6dd)); toilet.position.set(C.w / 2 - .5, .23, -C.d / 2 + .6); room.add(toilet);
        box(.5, .5, .18, T(0xcfd6dd), C.w / 2 - .5, .6, -C.d / 2 + .2);
        box(.5, .12, .35, T(0xcfd6dd), C.w / 2 - .5, .9, -.4);
        const sky = new THREE.MeshBasicNodeMaterial({ color: 0x9fd2ff });
        box(1.1, .5, .05, sky, 1, 2.8, -C.d / 2 + .11);
        for (let i = 0; i < 4; i++) box(.04, .5, .06, steel, .6 + i * .27, 2.8, -C.d / 2 + .14);
        // Height chart for the mugshot, on the left wall.
        const chart = tex(128, 256, (g, w, h) => {
            g.fillStyle = '#f6f0e4'; g.fillRect(0, 0, w, h); g.fillStyle = '#15131c'; g.font = '700 16px Outfit, Arial';
            for (let i = 0; i <= 8; i++) { const y = h - 12 - i * 28; g.fillRect(0, y, i % 2 ? 30 : 50, 3); if (!(i % 2)) g.fillText(`${i / 2}ft`, 58, y + 6); }
        });
        box(.04, 2.2, 1, T(0xffffff, chart), -C.w / 2 + .12, 1.2, -.6).rotation.y = 0;
        // Sign over the bars, readable from the corridor.
        const sign = tex(512, 96, (g, w, h) => { g.fillStyle = '#2a3a6e'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 52px Outfit, Arial'; g.textAlign = 'center'; g.fillText('HOP PD · CELL 1', w / 2, 66); });
        box(2.4, .45, .06, T(0xffffff, sign), -2.1, C.h - .55, C.d / 2 + .12);

        room.traverse(o => { if (o.isMesh && o !== floorMesh) o.raycast = () => {}; });
        this.world.scene.add(room);
        this.room = room;

        // Physics: floor, walls and the bars, so you can pace the cell.
        const phys = this.world.physics, mat = phys.groundMaterial;
        const add = (hx, hy, hz, x, y, z) => { const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) }); b.position.set(C.x + x, C.y + y, C.z + z); phys.world.addBody(b); };
        add(C.w / 2 + 3, .5, C.d / 2 + 3, 0, -.5, 1.5);
        add(.2, C.h, C.d / 2, -C.w / 2, C.h / 2, 0); add(.2, C.h, C.d / 2, C.w / 2, C.h / 2, 0);
        add(C.w / 2, C.h, .2, 0, C.h / 2, -C.d / 2); add(C.w / 2, C.h, .15, 0, C.h / 2, C.d / 2);
        add(1.6, .3, .4, -1.4, .3, -C.d / 2 + .45); // bench (stand on it)
    }

    // ---- in / out ------------------------------------------------------------------
    // Called by the police a moment after the BUSTED banner.
    lockUp(stars = 1) {
        const w = this.world, frog = w.localFrog;
        if (this.inside || !frog?.body) return false;
        this.build();
        // In case you were busted on the way into an interior.
        if (w.garage?.inside) w.garage.leave(false);
        if (w.store?.inside) w.store.leave();
        if (frog.isRidingScooter) frog.currentScooter?.dismount();
        this.inside = true; w.inGarage = true;
        this.stars = Math.max(1, Math.min(5, stars | 0));
        this.total = cellSeconds(this.stars);
        this.left = this.total;
        this.fine = null;
        document.body.classList.add('in-garage', 'in-cell');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = 'hidden';
        frog.body.position.set(CELL.x - .6, CELL.y + 1.2, CELL.z - .4);
        frog.body.velocity.set(0, 0, 0);
        frog.facingAngle = 0; // facing the bars (and the camera)
        frog.arrestedUntil = 0;
        if (w.traffic) w.traffic._prevFrog = null;
        this.cam = { x: CELL.x - .6 };
        w.cameraOverride = (dt) => this.updateCamera(dt);
        this.line = 0; this.lineIn = 0;
        // The fine: asked of the server, which knows your wallet.
        const sock = this.deliveries.socket;
        if (sock?.connected) {
            sock.timeout(4000).emit('econ:busted', this.stars, (err, r) => {
                this.fine = err || !r?.ok ? { fine: 0, charged: 0, offline: true } : r;
                this.render();
                if (this.fine.fine > 0) w.audio?.play?.('buy', { volume: .55, randomizePitch: false });
            });
        } else this.fine = { fine: 0, charged: 0, offline: true };
        this.ui.hidden = false;
        this.render();
        flash();
        w.audio?.play?.('cell_door', { volume: .9, playbackRate: .9 });
        w.audio?.play?.('shutter', { volume: .8, delay: 1.1, randomizePitch: false });
        return true;
    }

    release() {
        if (!this.inside) return;
        const w = this.world, frog = w.localFrog;
        this.inside = false; w.inGarage = false; w.cameraOverride = null;
        document.body.classList.remove('in-garage', 'in-cell');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = '';
        this.ui.hidden = true;
        if (frog?.body) {
            const s = w.getSpawnPoint();
            frog.body.position.set(s.x, s.y, s.z);
            frog.body.velocity.set(0, 0, 0);
        }
        if (w.traffic) w.traffic._prevFrog = null;
        flash();
        w.audio?.play?.('cell_door', { volume: .7, playbackRate: 1.1 });
        w.showToast?.('Released. Your scooter is where they caught you: call it from the phone 📱');
    }

    // Every frame from World.step.
    update(dt) {
        if (!this.inside) return;
        this.left -= dt;
        this.lineIn -= dt;
        if (this.lineIn <= 0) { this.lineIn = 3.2; this.line = (this.line + 1) % LINES.length; this.render(); }
        else this.renderTimer();
        if (this.left <= 0) this.release();
    }

    // Outside the bars, sliding a little to keep the frog framed.
    updateCamera(dt) {
        const p = this.world.localFrog?.body?.position, cam = this.world.camera;
        const want = p ? THREE.MathUtils.clamp(p.x, CELL.x - 1.6, CELL.x + 1.6) : CELL.x;
        this.cam.x += (want - this.cam.x) * Math.min(1, dt * 3);
        cam.position.set(this.cam.x * .6, CELL.y + 2.3, CELL.z + CELL.d / 2 + 4.1);
        cam.lookAt(this.cam.x, CELL.y + 1, CELL.z - .6);
    }

    // ---- UI ------------------------------------------------------------------------
    buildUI() {
        if (typeof document === 'undefined') return;
        const ui = this.ui = document.createElement('div');
        ui.id = 'cell-ui'; ui.hidden = true;
        ui.setAttribute('role', 'status');
        document.body.appendChild(ui);
    }

    render() {
        if (!this.ui) return;
        const f = this.fine, stars = '★'.repeat(this.stars || 1);
        let fineText = 'Counting your fine…';
        if (f) {
            const owe = f.money < 0 ? ` · you owe <b>${money(-f.money)}</b>` : '';
            if (f.offline) fineText = 'No fine this time.';
            else if (f.fine >= f.charged) fineText = `Fined <b>${money(f.fine)}</b>${owe}`;
            else if (f.fine > 0) fineText = `Fined <b>${money(f.fine)}</b>${owe} (debt limit)`;
            else fineText = `Already <b>${money(f.maxDebt || 100)}</b> in debt: they let it slide`;
            if (f.money < 0) fineText += "<div class=\"cx-debt\">Deliveries pay it off. Shops won't sell to you until you're back in the green.</div>";
        }
        this.ui.innerHTML = `<div class="cx-title">🚔 HOLDING CELL</div>
            <div class="cx-stars">${stars}</div>
            <div class="cx-fine">${fineText}</div>
            <div class="cx-time"><span></span></div>
            <div class="cx-bar"><i></i></div>
            <div class="cx-line">${LINES[this.line || 0]}</div>`;
        this.timeEl = this.ui.querySelector('.cx-time span');
        this.barEl = this.ui.querySelector('.cx-bar i');
        this.renderTimer();
    }

    renderTimer() {
        if (!this.timeEl) return;
        const s = Math.max(0, Math.ceil(this.left));
        const txt = `Released in ${s}s`;
        if (this.timeEl.textContent !== txt) this.timeEl.textContent = txt;
        this.barEl.style.width = `${Math.max(0, Math.min(100, (1 - this.left / this.total) * 100))}%`;
    }
}

function flash() {
    const f = document.createElement('div');
    f.id = 'teleport-flash';
    document.body.appendChild(f);
    f.addEventListener('animationend', () => f.remove());
}
