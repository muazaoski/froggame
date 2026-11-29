// UNIHOP: the clothes shop. Walk up to the red doors on the plaza and press
// E to go in. Inside (built like your garage: an off-map room, orbit camera,
// side panel) you stand on a fitting stage surrounded by the collection:
// a wall of folded tees in every colour, the UH graphic-tee wall, hats and
// shoes, racks of jackets and dressed-up mannequins. Pick anything to try it
// on instantly; buy it once and it's yours to wear; everyone sees your fit.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { toonMaterial } from './ToonStyle.js';
import { FITS, SLOTS, itemInfo, buildPiece, catalogue, itemCount } from './Fits.js';
import { STORE_ROOM as S } from './Garage.js';
import { drawUnihopLogo } from './CityGenerator.js';
import { money } from './Deliveries.js';
import { playBuySound } from './Horns.js';

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STAGE = { x: 0, z: 3.6, h: .2 };
const VIEW_FOR_SLOT = { top: 'front', hat: 'close', eyes: 'close', neck: 'front', back: 'back', feet: 'low', closet: 'front' };
const MANNEQUINS = [
    { top: 'puffer.quilt.4', hat: 'beanie.stripe.1', eyes: 'shades.plain.1', feet: 'boots.plain.8' },
    { top: 'tee.uh-frog.0', hat: 'cap.logo.4', neck: 'chain.plain.16', feet: 'sneakers.twotone.1' },
    { top: 'aloha.floral.12', hat: 'sunhat.ribbon.6', eyes: 'heartglass.plain.6', neck: 'lei.plain.6', feet: 'slides.plain.11' },
    { top: 'blazer.plain.3', hat: 'crown.gem.16', eyes: 'monocle.plain.16', neck: 'bowtie.dots.4', back: 'cape.plain.4' },
    { top: 'hoodie.logo.13', eyes: 'goggles.plain.12', back: 'jetpack.plain.17', feet: 'hightops.plain.4' },
];

export class Store {
    constructor(world, deliveries) {
        this.world = world;
        this.deliveries = deliveries;
        this.inside = false;
        this.slot = 'top';
        this.cat = catalogue();
        this.type = Object.keys(this.cat.top)[0];
        this.pattern = Object.keys(FITS.types[this.type].patterns)[0];
        this.color = 4;
        this.cam = { yaw: 0, pitch: .18, dist: 3.4, target: new THREE.Vector3(), want: null };
        this.buildUI();
    }

    get closet() { return this.deliveries.upgrades?._closet || []; }
    owns(id) { return this.closet.includes(id); }
    selectedId() {
        const t = FITS.types[this.type], colors = t.colors || Array.from({ length: 16 }, (_, i) => i);
        if (!colors.includes(this.color)) this.color = colors[0];
        return `${this.type}.${this.pattern}.${this.color}`;
    }

    // ---- the room ---------------------------------------------------------------------
    build() {
        if (this.room) return;
        const room = new THREE.Group(); room.name = 'UNIHOP';
        room.position.set(S.x, S.y, S.z);
        const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
        const T = (color, map) => toonMaterial({ color, ...(map ? { map } : {}) });
        const B = (color, map, extra) => new THREE.MeshBasicNodeMaterial({ color, ...(map ? { map } : {}), ...(extra || {}) });
        const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.receiveShadow = true; room.add(o); return o; };
        const W = S.w, D = S.d, H = S.h;
        // Floor: pale wood; walls white; a red band round the top.
        const floor = tex(512, 512, (g, w, h) => { g.fillStyle = '#e9dcc4'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 32) { g.fillStyle = `rgba(150,110,60,${.06 + (y / 32 % 3) * .03})`; g.fillRect(0, y, w, 30); g.fillStyle = 'rgba(120,80,40,.25)'; g.fillRect(0, y + 30, w, 2); for (let x = ((y / 32) % 2) * 90; x < w; x += 180) g.fillRect(x, y, 2, 32); } });
        floor.wrapS = floor.wrapT = THREE.RepeatWrapping; floor.repeat.set(4, 3);
        box(W, 1, D, T(0xffffff, floor), 0, -.5, 0);
        const white = T(0xf7f5f0);
        box(W, H, .3, white, 0, H / 2, -D / 2); box(.3, H, D, white, -W / 2, H / 2, 0); box(.3, H, D, white, W / 2, H / 2, 0); box(W, H, .3, white, 0, H / 2, D / 2);
        box(W, .3, D, T(0xffffff), 0, H, 0);
        box(W - .4, .5, .1, B(0xe8202a), 0, H - .45, -D / 2 + .2);
        for (const x of [-7, 0, 7]) for (const z of [-4, 2]) box(3.4, .06, .5, B(0xfffbf0), x, H - .15, z); // light panels
        // Logo on the back wall + the front.
        const logo = tex(512, 512, (g, w, h) => drawUnihopLogo(g, 0, 0, w, h));
        const logoMat = B(0xffffff, logo, { transparent: true });
        const plane = (w, h, m, x, y, z, ry = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.y = ry; room.add(p); return p; };
        plane(3.2, 3.2, logoMat, 9.2, 4.6, -D / 2 + .17);
        plane(2.2, 2.2, logoMat, 0, 5.6, D / 2 - .17, Math.PI);

        // The tee wall: cubbies of folded shirts in every colour (one instanced mesh).
        const folded = [];
        const cols = 15, rows = 7, cw = 1.05, ch = .82, x0 = -W / 2 + 1.3, y0 = .45;
        const shelf = T(0xffffff);
        for (let r = 0; r <= rows; r++) box(cols * cw + .1, .05, .55, shelf, x0 + cols * cw / 2 - cw / 2, y0 - .05 + r * ch, -D / 2 + .45);
        for (let c = 0; c <= cols; c++) box(.05, rows * ch, .55, shelf, x0 - cw / 2 + c * cw, y0 - .05 + rows * ch / 2, -D / 2 + .45);
        for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
            const col = new THREE.Color(FITS.colors[(c + r * 3) % 16]).multiplyScalar(r % 2 ? .9 : 1);
            for (let k = 0; k < 4; k++) folded.push({ x: x0 + c * cw + (Math.random() - .5) * .03, y: y0 + r * ch + .07 + k * .13, z: -D / 2 + .48, w: .78, h: .11, d: .42, col });
        }
        // Tables of folded stacks in the middle.
        for (const tx of [-4.8, 4.8]) {
            box(3.2, .8, 1.6, T(0xd9b382), tx, .4, -1.6);
            for (let i = 0; i < 6; i++) for (let k = 0; k < 5; k++) folded.push({ x: tx - 1.2 + i * .48, y: .86 + k * .1, z: -1.6 + (i % 2 ? .3 : -.3), w: .42, h: .09, d: .5, col: new THREE.Color(FITS.colors[(i * 5 + (tx > 0 ? 3 : 8)) % 16]) });
        }
        const fm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), T(0xffffff), folded.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
        folded.forEach((f, i) => { fm.setMatrixAt(i, m4.compose(pos.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d))); fm.setColorAt(i, f.col); });
        room.add(fm);

        // UH graphic tee wall (left): one texture with 32 framed tees.
        const prints = ['uh-frog', 'uh-fly', 'uh-pizza', 'uh-ribbit', 'uh-star'];
        const uhWall = tex(2048, 768, (g, w, h) => {
            g.fillStyle = '#f7f5f0'; g.fillRect(0, 0, w, h);
            g.fillStyle = '#e8202a'; g.fillRect(0, 0, w, 64); g.fillStyle = '#fff'; g.font = '900 44px "Arial Black", Arial'; g.textAlign = 'left'; g.fillText('UH  ·  THE GRAPHIC TEE COLLECTION', 30, 48);
            for (let i = 0; i < 32; i++) {
                const cx = 128 + (i % 8) * 256, cy = 190 + Math.floor(i / 8) * 145, col = FITS.colors[(i * 7) % 16];
                g.fillStyle = '#ffffff'; g.fillRect(cx - 110, cy - 66, 220, 132); g.strokeStyle = '#d9d4ca'; g.lineWidth = 3; g.strokeRect(cx - 110, cy - 66, 220, 132);
                g.fillStyle = col; g.beginPath(); g.moveTo(cx - 40, cy - 52); g.lineTo(cx - 78, cy - 30); g.lineTo(cx - 64, cy - 8); g.lineTo(cx - 46, cy - 18); g.lineTo(cx - 46, cy + 56); g.lineTo(cx + 46, cy + 56); g.lineTo(cx + 46, cy - 18); g.lineTo(cx + 64, cy - 8); g.lineTo(cx + 78, cy - 30); g.lineTo(cx + 40, cy - 52); g.quadraticCurveTo(cx, cy - 34, cx - 40, cy - 52); g.fill();
                g.strokeStyle = '#15131c'; g.lineWidth = 3; g.stroke();
                const p = prints[i % prints.length];
                g.save(); g.translate(cx, cy + 10); g.scale(.6, .6); drawPrintMini(g, p, col); g.restore();
            }
        });
        plane(D - 2, (D - 2) * 768 / 2048, B(0xffffff, uhWall), -W / 2 + .17, 3.4, 0, Math.PI / 2);

        // Accessories wall (right): caps, hats and shoe pairs on shelves.
        for (let r = 0; r < 4; r++) box(.5, .05, D - 4, shelf, W / 2 - .4, 1 + r * 1.2, 0);
        plane(4, 1, B(0xffffff, tex(512, 128, (g, w, h) => { g.fillStyle = '#15131c'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 60px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ACCESSORIES', w / 2, h / 2 + 4); })), W / 2 - .17, 6.1, 0, -Math.PI / 2);
        const dome = new THREE.InstancedMesh(new THREE.SphereGeometry(.26, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .75, 1), T(0xffffff), 28);
        const brim = new THREE.InstancedMesh(new THREE.CylinderGeometry(.27, .27, .03, 14, 1, false, -Math.PI / 2, Math.PI), T(0xffffff), 28);
        const shoes = new THREE.InstancedMesh(new THREE.BoxGeometry(.26, .18, .5), T(0xffffff), 40);
        let ci = 0, si = 0;
        for (let r = 0; r < 2; r++) for (let k = 0; k < 14; k++, ci++) {
            const z = -D / 2 + 2.6 + k * .92, y = 1.03 + r * 1.2, col = new THREE.Color(FITS.colors[(k * 3 + r * 5) % 16]);
            dome.setMatrixAt(ci, m4.compose(pos.set(W / 2 - .4, y, z), q, sc.set(1, 1, 1))); dome.setColorAt(ci, col);
            brim.setMatrixAt(ci, m4.compose(pos.set(W / 2 - .58, y + .01, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2), sc.set(1, 1, 1.2))); brim.setColorAt(ci, col.clone().multiplyScalar(.8));
        }
        for (let r = 0; r < 2; r++) for (let k = 0; k < 10; k++) for (const o of [-.15, .15]) {
            const z = -D / 2 + 2.8 + k * 1.28 + o, y = 3.5 + r * 1.2, col = new THREE.Color(FITS.colors[(k * 5 + r * 2 + 1) % 16]);
            shoes.setMatrixAt(si, m4.compose(pos.set(W / 2 - .45, y, z), q, sc.set(1, 1, 1))); shoes.setColorAt(si++, col);
        }
        room.add(dome, brim, shoes);

        // Jacket racks.
        const hang = [];
        for (const rx of [-7.6, 7.6]) {
            for (const dx of [-1.6, 1.6]) box(.06, 1.9, .06, T(0x3b3548), rx + dx, .95, 4.2);
            box(3.4, .06, .06, T(0x3b3548), rx, 1.9, 4.2);
            for (let i = 0; i < 13; i++) hang.push({ x: rx - 1.45 + i * .24, col: new THREE.Color(FITS.colors[(i * 3 + (rx > 0 ? 2 : 9)) % 16]) });
        }
        const jm = new THREE.InstancedMesh(new THREE.BoxGeometry(.08, 1.1, .7), T(0xffffff), hang.length);
        hang.forEach((h, i) => { jm.setMatrixAt(i, m4.compose(pos.set(h.x, 1.3, 4.2), q, sc.set(1, 1, 1))); jm.setColorAt(i, h.col); });
        room.add(jm);

        // Mannequins wearing looks from the collection.
        const podium = T(0xffffff), dummy = T(0xe9e6e0), eye = T(0xffffff);
        box(13, .3, 2.2, podium, 0, .15, -5.6);
        MANNEQUINS.forEach((fit, i) => {
            const m = new THREE.Group();
            m.add(new THREE.Mesh(new THREE.BoxGeometry(1.14, 1.12, 1.15), dummy).translateY(.03).translateZ(-.275));
            for (const x of [-.215, .215]) m.add(new THREE.Mesh(new THREE.SphereGeometry(.17, 14, 10), eye).translateX(x).translateY(.71).translateZ(.27));
            for (const x of [-.72, .72]) m.add(new THREE.Mesh(new THREE.BoxGeometry(.32, 1, .66), dummy).translateX(x).translateY(-.1).translateZ(-.32));
            for (const id of Object.values(fit)) { const p = buildPiece(id); if (!p) continue; m.add(p.group); for (const s of p.onLegs || []) m.add(s); }
            m.position.set(-5.2 + i * 2.6, .3 + .62, -5.6);
            m.rotation.y = (i - 2) * -.12;
            room.add(m);
        });

        // Fitting stage with a mirror frame, checkout counter, door.
        const stage = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.68, STAGE.h, 40), T(0x15131c)); stage.position.set(STAGE.x, STAGE.h / 2, STAGE.z); room.add(stage);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, .035, 6, 56).rotateX(Math.PI / 2), B(0xe8202a)); ring.position.set(STAGE.x, STAGE.h + .005, STAGE.z); room.add(ring);
        this.stageRing = ring;
        box(8, 1.1, 1, T(0xe8202a), 6.5, .55, 7.2); box(8.2, .08, 1.2, T(0xffffff), 6.5, 1.14, 7.2);
        plane(2.2, 1.1, B(0xffffff, tex(256, 128, (g, w, h) => { g.fillStyle = '#e8202a'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 40px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PAY HERE', w / 2, h / 2); })), 6.5, 2.4, 7.2, 0);
        box(3, 3.4, .12, T(0xbfe6ff), -6.5, 1.7, D / 2 - .2);
        // Hanging banners.
        const banner = tex(256, 512, (g, w, h) => { g.fillStyle = '#e8202a'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 52px "Arial Black", Arial'; g.textAlign = 'center'; for (const [i, l] of ['L', 'I', 'F', 'E', 'H', 'O', 'P'].entries()) g.fillText(l, w / 2, 70 + i * 64); });
        for (const x of [-9, 9]) plane(1, 2.4, B(0xffffff, banner, { side: THREE.DoubleSide }), x, 5, 1.5);

        room.traverse(o => { if (o.isMesh) { o.raycast = () => {}; o.castShadow = false; } });
        this.world.scene.add(room);
        this.room = room;

        const phys = this.world.physics, mat = phys.groundMaterial;
        const add = (hx, hy, hz, x, y, z) => { const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) }); b.position.set(S.x + x, S.y + y, S.z + z); phys.world.addBody(b); };
        add(W / 2, .5, D / 2, 0, -.5, 0);
        add(1.6, STAGE.h / 2, 1.6, STAGE.x, STAGE.h / 2, STAGE.z);
        add(.2, H, D / 2, -W / 2, H / 2, 0); add(.2, H, D / 2, W / 2, H / 2, 0); add(W / 2, H, .2, 0, H / 2, -D / 2); add(W / 2, H, .2, 0, H / 2, D / 2);
    }

    // ---- enter / leave ------------------------------------------------------------------
    nearDoor(p) {
        const d = this.world.city?.unihop?.door;
        return !!d && !!p && Math.hypot(p.x - d.x, p.z - d.z) < 3.4;
    }

    enter() {
        const w = this.world, frog = w.localFrog;
        if (this.inside || w.inGarage || !frog?.body) return false;
        if ((w.wanted?.level || 0) > 0) { w.showToast?.('UNIHOP security: "No wanted frogs, sorry!" 🚨'); return false; }
        if (w.deliveries?.packing) return false;
        if (w.deliveries?.extras?.carryingDurian()) { w.showToast?.('UNIHOP: "NO DURIAN" 🚫🍈 Deliver it first.'); return false; }
        this.build();
        const door = w.city.unihop.door, a = (w.city.unihop.facing || 0);
        this.door = { x: door.x + Math.sin(a) * 1.4, z: door.z + Math.cos(a) * 1.4, a };
        if (frog.isRidingScooter) frog.currentScooter?.dismount();
        this.inside = true; w.inGarage = true; w.store = this;
        document.body.classList.add('in-garage');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = 'hidden';
        frog.body.position.set(S.x + STAGE.x, S.y + STAGE.h + 1, S.z + STAGE.z);
        frog.body.velocity.set(0, 0, 0);
        frog.facingAngle = 0;
        if (w.traffic) w.traffic._prevFrog = null;
        this.wearing = { ...(this.deliveries.upgrades?._fit || {}) };
        this.preview = null;
        this.setView(VIEW_FOR_SLOT[this.slot], true);
        w.cameraOverride = (dt) => this.updateCamera(dt);
        this.ui.hidden = false;
        this.render();
        flash();
        w.audio?.play?.('shop_door', { volume: .7 });
        w.audio?.play?.('shop_chime', { volume: .55, delay: .35, randomizePitch: false });
        return true;
    }

    leave() {
        if (!this.inside) return;
        const w = this.world, frog = w.localFrog;
        this.saveNow();
        this.inside = false; w.inGarage = false; w.cameraOverride = null;
        document.body.classList.remove('in-garage');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = '';
        this.ui.hidden = true;
        frog?.setFit(this.wearing);                // drop anything you were only trying on
        if (frog?.body) { frog.body.position.set(this.door.x, 1.4, this.door.z); frog.body.velocity.set(0, 0, 0); frog.facingAngle = this.door.a; }
        if (w.traffic) w.traffic._prevFrog = null;
        flash();
        w.audio?.play?.('shop_door', { volume: .6, playbackRate: 1.1 });
    }

    update(dt) {
        if (!this.inside) return;
        const frog = this.world.localFrog;
        if (frog?.body) { frog.body.velocity.x = 0; frog.body.velocity.z = 0; }
        // Spin on the stage when you leave it alone for a bit.
        if (frog && performance.now() - (this.touchedAt || 0) > 7000) frog.facingAngle += dt * .4;
        if (this.stageRing) this.stageRing.rotation.y += dt * .3;
    }

    // ---- camera (same rig as the garage) -----------------------------------------------
    // Aim at the frog on the stage (its physics body: the mesh may still be
    // where it was outside on the first frame).
    frogTarget(dy = .25) { const p = this.world.localFrog?.body?.position; return p ? new THREE.Vector3(p.x, Math.max(S.y + .5, p.y) + dy, p.z) : new THREE.Vector3(S.x, 1, S.z + STAGE.z); }
    setView(name, snap = false) {
        const a = this.world.localFrog?.facingAngle || 0;
        const v = {
            front: { yaw: a, pitch: .16, dist: 3.4, target: this.frogTarget() },
            side: { yaw: a + Math.PI / 2, pitch: .2, dist: 3.4, target: this.frogTarget() },
            back: { yaw: a + Math.PI, pitch: .25, dist: 3.4, target: this.frogTarget() },
            close: { yaw: a + .35, pitch: .22, dist: 2.1, target: this.frogTarget(.6) },
            low: { yaw: a + .5, pitch: .05, dist: 2.4, target: this.frogTarget(-.35) },
            wide: { yaw: a + .5, pitch: .3, dist: 8, target: this.frogTarget(1.2) },
        }[name];
        if (!v) return;
        this.viewName = name;
        this.targetDy = { close: .6, low: -.35, wide: 1.2 }[name] ?? .25;
        const c = this.cam;
        c.want = { ...v, target: v.target.clone() };
        if (snap) { c.yaw = v.yaw; c.pitch = v.pitch; c.dist = v.dist; c.target.copy(v.target); }
        this.touchedAt = performance.now();
        for (const b of this.ui.querySelectorAll('[data-view]')) b.classList.toggle('on', b.dataset.view === name);
    }
    updateCamera(dt) {
        const c = this.cam, k = Math.min(1, dt * 5);
        if (c.want) {
            let dy = c.want.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            c.yaw += dy * k; c.pitch += (c.want.pitch - c.pitch) * k; c.dist += (c.want.dist - c.dist) * k; c.target.lerp(c.want.target, k);
            if (Math.abs(dy) < .002 && Math.abs(c.want.dist - c.dist) < .01) c.want = null;
        } else c.target.lerp(this.frogTarget(this.targetDy ?? .25), k); // keep the frog framed
        c.pitch = THREE.MathUtils.clamp(c.pitch, -.1, 1.2); c.dist = THREE.MathUtils.clamp(c.dist, 1.3, 9);
        const cam = this.world.camera, t = c.target;
        cam.position.set(t.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, t.y + Math.sin(c.pitch) * c.dist, t.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist);
        cam.position.x = THREE.MathUtils.clamp(cam.position.x, S.x - S.w / 2 + .6, S.x + S.w / 2 - .6);
        cam.position.z = THREE.MathUtils.clamp(cam.position.z, S.z - S.d / 2 + .6, S.z + S.d / 2 - .6);
        cam.position.y = THREE.MathUtils.clamp(cam.position.y, S.y + .25, S.y + S.h - .4);
        cam.lookAt(t);
    }
    bindPointer() {
        const el = this.world.renderer?.domElement;
        if (!el || this.bound) return;
        this.bound = true;
        const pts = new Map(); let pinch = 0;
        el.addEventListener('pointerdown', (e) => { if (!this.inside) return; this.touchedAt = performance.now(); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
        el.addEventListener('pointermove', (e) => {
            if (!this.inside || !pts.has(e.pointerId)) return;
            const p = pts.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y;
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            this.cam.want = null; this.touchedAt = performance.now();
            if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) this.cam.dist *= pinch / d; pinch = d; return; }
            this.cam.yaw -= dx * .008; this.cam.pitch += dy * .006;
        });
        const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
        el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
        el.addEventListener('wheel', (e) => { if (!this.inside) return; e.preventDefault(); this.cam.want = null; this.cam.dist *= 1 + Math.sign(e.deltaY) * .1; this.touchedAt = performance.now(); }, { passive: false });
    }

    // ---- shopping ---------------------------------------------------------------------
    tryOn() {
        const id = this.selectedId();
        this.preview = { ...this.wearing, [this.slot]: id };
        this.world.audio?.play?.('rustle', { volume: .45 });
        this.world.localFrog?.setFit(this.preview);
    }
    async buy() {
        const id = this.selectedId(), it = itemInfo(id), sock = this.deliveries.socket;
        if (!it || !sock?.connected) return;
        const r = await new Promise(res => sock.emit('econ:fitbuy', id, res));
        if (!r?.ok) { this.world.showToast?.(r?.error || "Couldn't buy that"); return; }
        this.deliveries.upgrades._closet = [...this.closet, id];
        playBuySound(this.world, true);
        this.wear(id);
        this.world.showToast?.(`🛍️ ${it.name} (${it.colorName}) is yours! −${money(it.price)}`);
    }
    wear(id) {
        const it = itemInfo(id);
        if (!it || !this.owns(id)) return;
        this.wearing = { ...this.wearing, [it.slot]: id };
        this.preview = null;
        this.world.localFrog?.setFit(this.wearing);
        this.queueSave();
        this.render();
    }
    takeOff(slot) {
        const next = { ...this.wearing }; delete next[slot];
        this.wearing = next; this.preview = null;
        this.world.localFrog?.setFit(this.wearing);
        this.queueSave(); this.render();
    }
    queueSave() { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.saveNow(), 500); }
    saveNow() {
        clearTimeout(this.saveT);
        const sock = this.deliveries.socket;
        if (!sock?.connected || !this.wearing) return;
        sock.emit('econ:fit', this.wearing, (r) => {
            if (!r?.ok) { if (r?.error === 'Too fast') this.saveT = setTimeout(() => this.saveNow(), 400); return; }
            this.deliveries.upgrades._fit = r.fit;
        });
    }

    act(a, arg) {
        this.touchedAt = performance.now();
        switch (a) {
            case 'slot': this.slot = arg; if (arg !== 'closet') { this.type = Object.keys(this.cat[arg])[0]; this.pattern = Object.keys(FITS.types[this.type].patterns)[0]; } this.setView(VIEW_FOR_SLOT[arg]); if (arg !== 'closet') this.tryOn(); return this.render();
            case 'type': this.type = arg; this.pattern = Object.keys(FITS.types[arg].patterns)[0]; this.tryOn(); return this.render();
            case 'pattern': this.pattern = arg; this.tryOn(); return this.render();
            case 'color': this.color = Number(arg); this.tryOn(); return this.render();
            case 'buy': return this.buy();
            case 'wear': return this.wear(arg || this.selectedId());
            case 'off': return this.takeOff(arg);
            case 'view': return this.setView(arg);
            case 'random': { // shuffle a look from things in this slot
                const types = Object.keys(this.cat[this.slot]); this.type = types[Math.floor(Math.random() * types.length)];
                const pats = Object.keys(FITS.types[this.type].patterns); this.pattern = pats[Math.floor(Math.random() * pats.length)];
                const cols = FITS.types[this.type].colors || Array.from({ length: 16 }, (_, i) => i); this.color = cols[Math.floor(Math.random() * cols.length)];
                this.tryOn(); return this.render();
            }
            case 'vest': this.deliveries.setVestOn(!this.deliveries.vestOn); return this.render();
            case 'leave': return this.leave();
        }
    }

    // ---- UI ----------------------------------------------------------------------------
    buildUI() {
        if (typeof document === 'undefined') return;
        const el = this.ui = document.createElement('div');
        el.id = 'store-ui'; el.hidden = true;
        el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'UNIHOP');
        document.body.appendChild(el);
        el.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b && !b.disabled) this.act(b.dataset.s, b.dataset.arg); });
        window.addEventListener('keydown', (e) => { if (this.inside && e.code === 'Escape') { e.stopImmediatePropagation(); this.leave(); } }, true);
    }

    render() {
        if (!this.ui || !this.inside) return;
        const cash = this.deliveries.wallet?.money ?? 0;
        const tabs = [...SLOTS.map(s => [s, FITS.slots[s].icon, FITS.slots[s].name]), ['closet', '🚪', 'Closet']];
        let body = '';
        if (this.slot === 'closet') {
            const mine = this.closet.map(itemInfo).filter(Boolean);
            const vest = this.deliveries.upgrades?.vest ? `<h3>🦺 Hi-Vis Vest</h3><div class="sx-list"><button type="button" class="sx-item ${this.deliveries.vestOn ? 'on' : ''}" data-s="vest"><i style="--c:#d4ff2a"></i>${this.deliveries.vestOn ? 'Wearing it' : 'Not wearing it'} <small>tap to switch</small></button></div>` : '';
            body = `<p class="sx-count">${mine.length} item${mine.length === 1 ? '' : 's'} in your closet</p>` + vest + (mine.length ? SLOTS.map(slot => {
                const list = mine.filter(i => i.slot === slot);
                if (!list.length) return '';
                return `<h3>${FITS.slots[slot].icon} ${FITS.slots[slot].name}</h3><div class="sx-list">${list.map(i => `<button type="button" class="sx-item ${this.wearing[slot] === i.id ? 'on' : ''}" data-s="wear" data-arg="${i.id}"><i style="--c:${i.hex}"></i>${esc(i.name)} <small>${esc(i.colorName)}</small></button>`).join('')}</div>`;
            }).join('') : '<p class="sx-hint">Nothing yet. Go shopping! 🛍️</p>');
        } else {
            const types = this.cat[this.slot], t = FITS.types[this.type];
            const lines = Object.keys(types).map(id => { const ty = FITS.types[id]; return `<button type="button" class="sx-chip ${id === this.type ? 'on' : ''}" data-s="type" data-arg="${id}">${esc(ty.name)}<small>from ${money(ty.price)}</small></button>`; }).join('');
            const pats = Object.keys(t.patterns);
            const patBtns = pats.length > 1 ? `<div class="sx-pats">${pats.map(p => `<button type="button" class="sx-chip small ${p === this.pattern ? 'on' : ''}" data-s="pattern" data-arg="${p}">${esc(FITS.patternNames[p] || 'Plain')}${t.patterns[p] ? ` <small>+${money(t.patterns[p])}</small>` : ''}</button>`).join('')}</div>` : '';
            const colors = t.colors || Array.from({ length: 16 }, (_, i) => i);
            const sw = `<div class="sx-sw">${colors.map(c => `<button type="button" class="${c === this.color ? 'on' : ''}" data-s="color" data-arg="${c}" style="--c:${FITS.colors[c]}" title="${esc(FITS.colorNames[c])}" aria-label="${esc(FITS.colorNames[c])}"></button>`).join('')}</div>`;
            const id = this.selectedId(), it = itemInfo(id), owned = this.owns(id), worn = this.wearing[this.slot] === id;
            const n = Object.values(types).reduce((m, l) => m + l.length, 0);
            body = `<p class="sx-count">${n} ${esc(FITS.slots[this.slot].name.toLowerCase())} · ${itemCount()} items in store</p>
                <div class="sx-lines">${lines}</div>${patBtns}${sw}
                <div class="sx-tag">
                    <div class="sx-tag-top"><b>${esc(it.name)}</b><span>${esc(it.colorName)}</span></div>
                    <div class="sx-tag-line">${esc(it.line)} · <b>${owned ? 'Owned' : money(it.price)}</b></div>
                    <div class="sx-tag-btns">
                        ${owned ? `<button type="button" class="sx-wear ${worn ? 'on' : ''}" data-s="wear" ${worn ? 'disabled' : ''}>${worn ? 'Wearing ✓' : 'Wear it'}</button>` : `<button type="button" class="sx-buy" data-s="buy" ${cash < it.price ? 'disabled' : ''}>Buy · ${money(it.price)}</button>`}
                        <button type="button" class="sx-ghost" data-s="random">🎲</button>
                        ${this.wearing[this.slot] ? `<button type="button" class="sx-ghost" data-s="off" data-arg="${this.slot}">Take off</button>` : ''}
                    </div>
                </div>
                <p class="sx-hint">Tap anything to try it on. Buy it once, wear it forever.</p>`;
        }
        const outfit = SLOTS.map(s => { const i = itemInfo(this.wearing[s]); return `<span title="${esc(i ? i.name : 'Nothing')}" class="${i ? 'on' : ''}" style="${i ? `--c:${i.hex}` : ''}">${FITS.slots[s].icon}</span>`; }).join('');
        this.ui.innerHTML = `
            <div class="sx-head"><span class="sx-logo">UNI<br>HOP</span><span class="sx-title">LifeHop<small>Clothes for frogs</small></span><span class="sx-cash">${esc(money(cash))}</span></div>
            <div class="sx-tabs" role="tablist">${tabs.map(([id, icon, name]) => `<button type="button" role="tab" aria-selected="${this.slot === id}" data-s="slot" data-arg="${id}" class="${this.slot === id ? 'on' : ''}">${icon}<span>${name}</span></button>`).join('')}</div>
            <div class="sx-body">${body}</div>
            <div class="sx-outfit"><small>Wearing</small>${outfit}</div>
            <div class="sx-views">${['front', 'side', 'back', 'close', 'wide'].map(v => `<button type="button" data-s="view" data-arg="${v}" data-view="${v}" class="${this.viewName === v ? 'on' : ''}">${{ front: 'Front', side: 'Side', back: 'Back', close: 'Close', wide: 'Store' }[v]}</button>`).join('')}</div>
            <button type="button" class="sx-leave" data-s="leave">🚪 Leave store</button>`;
    }
}

// Small versions of the UH prints for the tee wall texture.
function drawPrintMini(g, p, col) {
    const s = 60, light = new THREE.Color(col); const fg = light.r * .3 + light.g * .59 + light.b * .11 > .55 ? '#15131c' : '#ffffff';
    if (p === 'uh-frog') { g.fillStyle = '#58c25a'; g.beginPath(); g.arc(0, 0, s * .42, 0, 7); g.fill(); g.fillStyle = '#fff'; for (const x of [-.2, .2]) { g.beginPath(); g.arc(x * s, -s * .22, s * .14, 0, 7); g.fill(); } }
    if (p === 'uh-fly') { g.fillStyle = '#d8f1ff'; for (const x of [-1, 1]) { g.beginPath(); g.ellipse(x * s * .25, -s * .1, s * .25, s * .15, x * .5, 0, 7); g.fill(); } g.fillStyle = '#15131c'; g.beginPath(); g.ellipse(0, s * .1, s * .13, s * .28, 0, 0, 7); g.fill(); }
    if (p === 'uh-pizza') { g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(-s * .4, -s * .3); g.lineTo(s * .4, -s * .3); g.lineTo(0, s * .45); g.closePath(); g.fill(); g.fillStyle = '#e8202a'; g.beginPath(); g.arc(0, -s * .05, s * .08, 0, 7); g.fill(); }
    if (p === 'uh-ribbit') { g.fillStyle = fg; g.font = `900 ${s * .38}px "Arial Black", Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RIBBIT', 0, 0); }
    if (p === 'uh-star') { g.fillStyle = '#ffd23f'; g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? s * .2 : s * .45, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); }
}
function flash() { const f = document.createElement('div'); f.id = 'teleport-flash'; document.body.appendChild(f); f.addEventListener('animationend', () => f.remove()); }
