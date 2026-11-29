// Your garage: "Home" on the phone takes you inside. Your personal scooter
// sits on a turntable; orbit round it, zoom in close, and customise it:
// paint, headlight + underglow, the HopEats food box (colour + stickers you
// slap on with a click) and silly add-ons. Unowned parts can be tried on
// before you buy them; the saved look goes to the server, which shares it
// with every player.
//
// The room is built once, far off the map (everyone's garage is at the same
// spot, but each player only ever sees their own: other frogs standing in
// the garage zone are hidden). Lighting is forced to indoor daylight while
// you're inside, and traffic / pedestrians pause.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { toonMaterial } from './ToonStyle.js';
import { PAINTS, LIGHTS, ADDONS, HORNS, STICKERS, MAX_STICKERS, BAG, fullLook } from './RideLook.js';
import { SPEEDOS, drawSpeedo } from './Speedometer.js';
import { playBuySound } from './Horns.js';
import { money, APP_NAME } from './Deliveries.js';

export const GARAGE = { x: 0, y: 0, z: -1500, w: 16, d: 12, h: 5.4 };
export const STORE_ROOM = { x: 0, y: 0, z: -1750, w: 24, d: 18, h: 7.5 };
// Inside any interior (your garage, the UNIHOP store): hidden from other players.
export const CELL_Z = -2000; // the HopPD holding cell (Jail.js)
export const HOSPITAL_Z = -2250; // Hop General's ward (Hospital.js)
export const inGarageZone = (p) => !!p && Math.abs(p.x) < 40 && ((Math.abs(p.z - GARAGE.z) < 30) || Math.abs(p.z - STORE_ROOM.z) < 30 || Math.abs(p.z - CELL_Z) < 30 || Math.abs(p.z - HOSPITAL_Z) < 30);

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TABS = [['upgrades', '⚙️', 'Upgrades'], ['paint', '🎨', 'Paint'], ['lights', '💡', 'Lights'], ['horns', '📯', 'Horns'], ['speedo', '⏱️', 'Speedo'], ['box', '🥡', 'Food Box'], ['addons', '🦆', 'Add-ons']];
// Upgrades (moved here from the phone), grouped by what they improve.
const UPGRADE_GROUPS = [['🛴 Scooter', ['scooter', 'nitro', 'brakes', 'tyres', 'exhaust', 'guard', 'battery', 'suspension']], ['📦 Delivery gear', ['gps', 'doublebox', 'sidecar']], ['🥡 Food Bag', ['bigbag', 'wrap', 'drybag', 'cupholder', 'pockets', 'divider']], ['🐸 You', ['vest', 'legs', 'charm', 'snack']]];
const VIEW_FOR_TAB = { upgrades: 'three', paint: 'side', lights: 'front', horns: 'front', speedo: 'three', box: 'box', addons: 'three' };

export class Garage {
    constructor(world, deliveries) {
        this.world = world;
        this.deliveries = deliveries;
        this.inside = false;
        this.tab = 'upgrades';
        this.sticker = 'star';        // sticker in hand
        this.stickerSize = 1;
        this.stickerSpin = 0;
        this.cam = { yaw: 0, pitch: .32, dist: 4.6, target: new THREE.Vector3(), want: null };
        this.buildUI();
    }

    // ---- the room ----------------------------------------------------------------
    build() {
        if (this.room) return;
        const G = GARAGE, room = new THREE.Group();
        room.name = 'Garage';
        room.position.set(G.x, G.y, G.z);
        const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
        const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = false; o.receiveShadow = true; room.add(o); return o; };
        const T = (color, map) => toonMaterial({ color, ...(map ? { map } : {}) });
        const B = (color, map) => new THREE.MeshBasicNodeMaterial({ color, ...(map ? { map } : {}) });

        // Floor: concrete, painted bay lines, an oil stain.
        const floor = tex(512, 384, (g, w, h) => {
            g.fillStyle = '#b9b6b0'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .05})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
            g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 2; for (let x = 0; x <= w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
            g.fillStyle = '#ffd23f'; g.fillRect(w * .2, h * .08, 10, h * .84); g.fillRect(w * .8 - 10, h * .08, 10, h * .84);
            g.fillStyle = 'rgba(30,25,35,.35)'; g.beginPath(); g.ellipse(w * .62, h * .7, 46, 22, .4, 0, 7); g.fill();
        });
        box(G.w, 1, G.d, T(0xffffff, floor), 0, -.5, 0).name = 'GarageFloor';
        // Walls: brick at the back, pegboard on the sides, a roller door at the front.
        const brick = tex(512, 192, (g, w, h) => { g.fillStyle = '#c9604a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#efe2d0'; g.lineWidth = 3; for (let r = 0; r * 24 < h; r++) { g.beginPath(); g.moveTo(0, r * 24); g.lineTo(w, r * 24); g.stroke(); for (let x = (r % 2) * 24; x < w; x += 48) { g.beginPath(); g.moveTo(x, r * 24); g.lineTo(x, r * 24 + 24); g.stroke(); } } });
        brick.wrapS = brick.wrapT = THREE.RepeatWrapping; brick.repeat.set(2, 2);
        const peg = tex(256, 256, (g, w, h) => { g.fillStyle = '#e8d3a8'; g.fillRect(0, 0, w, h); g.fillStyle = '#b89b6a'; for (let x = 8; x < w; x += 16) for (let y = 8; y < h; y += 16) { g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); } });
        peg.wrapS = peg.wrapT = THREE.RepeatWrapping; peg.repeat.set(3, 1.2);
        const door = tex(256, 256, (g, w, h) => { for (let y = 0; y < h; y += 16) { g.fillStyle = y % 32 ? '#9aa0a6' : '#b5bbc2'; g.fillRect(0, y, w, 16); } g.fillStyle = '#ffd23f'; g.fillRect(0, h - 18, w, 18); g.fillStyle = '#15131c'; for (let x = 0; x < w; x += 36) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 18, h - 18); g.lineTo(x + 30, h - 18); g.lineTo(x + 12, h); g.fill(); } });
        box(G.w, G.h, .3, T(0xffffff, brick), 0, G.h / 2, -G.d / 2);
        box(.3, G.h, G.d, T(0xffffff, peg), -G.w / 2, G.h / 2, 0);
        box(.3, G.h, G.d, T(0xffffff, peg), G.w / 2, G.h / 2, 0);
        box(G.w, G.h, .3, T(0xdde3ea), 0, G.h / 2, G.d / 2);
        box(6, 4, .1, T(0xffffff, door), 0, 2, G.d / 2 - .2);
        box(G.w, .3, G.d, T(0x3b3548), 0, G.h, 0);
        for (const x of [-4, 0, 4]) box(.5, .08, G.d * .7, B(0xfff8e0), x, G.h - .2, 0);   // strip lights
        // Turntable.
        this.turntable = new THREE.Group();
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.08, .14, 48), T(0x3b3548)); disc.position.y = .07; disc.receiveShadow = true;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.85, .04, 6, 64).rotateX(Math.PI / 2), B(0xffd23f)); ring.position.y = .145;
        this.turntable.add(disc, ring);
        room.add(this.turntable);
        // Workbench with a toolbox, tyre stack, paint shelf.
        const wood = T(0xc9893f), dark = T(0x3b3548);
        box(3.2, .12, 1, wood, -4.4, 1, -G.d / 2 + .8); for (const x of [-5.8, -3]) for (const z of [-G.d / 2 + .45, -G.d / 2 + 1.15]) box(.1, 1, .1, dark, x, .5, z);
        box(.9, .4, .4, T(0xe0283a), -4.9, 1.26, -G.d / 2 + .8); box(.5, .08, .1, dark, -4.9, 1.5, -G.d / 2 + .8);
        for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(.45, .2, 10, 24).rotateX(Math.PI / 2), T(0x24212c)); t.position.set(G.w / 2 - .9, .2 + i * .4, -G.d / 2 + .9); room.add(t); }
        box(.4, .08, 3, wood, -G.w / 2 + .4, 2.2, 1); box(.4, .08, 3, wood, -G.w / 2 + .4, 3.1, 1);
        PAINTS.slice(0, 10).forEach((c, i) => { const can = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .3, 12), T(c)); can.position.set(-G.w / 2 + .4, i < 5 ? 2.4 : 3.3, -.1 + (i % 5) * .55); room.add(can); });
        // Neon sign + HopEats poster + your stats plaque.
        const neon = tex(512, 128, (g, w, h) => { g.fillStyle = '#1c1830'; g.fillRect(0, 0, w, h); g.font = '900 74px Outfit, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = '#ff5a8a'; g.shadowBlur = 24; g.fillStyle = '#ffd1e3'; g.fillText('GARAGE', w / 2, h / 2 + 4); });
        box(4, 1, .06, B(0xffffff, neon), 1.6, 3.9, -G.d / 2 + .2);
        const poster = tex(256, 352, (g, w, h) => { g.fillStyle = '#23b5a5'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(w / 2, h * .42, 70, 0, 7); g.fill(); g.fillStyle = '#58c25a'; g.beginPath(); g.arc(w / 2, h * .45, 46, 0, 7); g.fill(); g.fillStyle = '#fff'; for (const x of [-18, 18]) { g.beginPath(); g.arc(w / 2 + x, h * .36, 13, 0, 7); g.fill(); } g.fillStyle = '#15131c'; for (const x of [-18, 18]) { g.beginPath(); g.arc(w / 2 + x, h * .36, 6, 0, 7); g.fill(); } g.font = '900 34px Outfit, Arial'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.fillText(APP_NAME, w / 2, 56); g.font = '800 20px Outfit, Arial'; g.fillText('RIDER OF THE MONTH', w / 2, h - 40); });
        box(.06, 2.2, 1.6, T(0xffffff, poster), G.w / 2 - .2, 2.6, -1.8);
        this.plaqueCanvas = document.createElement('canvas'); this.plaqueCanvas.width = 512; this.plaqueCanvas.height = 192;
        this.plaqueTex = new THREE.CanvasTexture(this.plaqueCanvas); this.plaqueTex.colorSpace = THREE.SRGBColorSpace;
        box(.06, 1.2, 3.2, T(0xffffff, this.plaqueTex), G.w / 2 - .2, 2.6, 1.6);
        room.traverse(o => { if (o.isMesh) o.raycast = o.name === 'GarageFloor' ? o.raycast : () => {}; });
        this.world.scene.add(room);
        this.room = room;

        // Physics: floor and walls so you stay inside.
        const phys = this.world.physics, mat = phys.groundMaterial;
        const add = (hx, hy, hz, x, y, z) => { const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) }); b.position.set(G.x + x, G.y + y, G.z + z); phys.world.addBody(b); };
        add(G.w / 2, .5, G.d / 2, 0, -.5, 0);
        add(.2, G.h, G.d / 2, -G.w / 2, G.h / 2, 0); add(.2, G.h, G.d / 2, G.w / 2, G.h / 2, 0);
        add(G.w / 2, G.h, .2, 0, G.h / 2, -G.d / 2); add(G.w / 2, G.h, .2, 0, G.h / 2, G.d / 2);
    }

    drawPlaque() {
        const g = this.plaqueCanvas.getContext('2d'), w = 512, h = 192, st = this.deliveries.stats || {}, up = this.deliveries.upgrades || {};
        g.fillStyle = '#3b3548'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffd23f'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
        g.fillStyle = '#ffd23f'; g.font = '900 30px Outfit, Arial'; g.textAlign = 'left'; g.fillText('🏆 HALL OF FAME', 28, 52);
        g.fillStyle = '#ffffff'; g.font = '800 26px Outfit, Arial';
        g.fillText(`Deliveries: ${st.done || 0}`, 28, 100); g.fillText(`Earned: ${money(st.earned || 0)}`, 28, 140);
        g.fillText(up._smooth ? '🏅 Smooth Operator' : `Streak: ${up._streak || 0}/10`, 280, 100);
        g.fillText(`Rating: ${(this.deliveries.rating || 5).toFixed(1)} ⭐`, 280, 140);
        this.plaqueTex.needsUpdate = true;
    }

    // ---- enter / leave ---------------------------------------------------------------
    enter(doorPoint) {
        const w = this.world, frog = w.localFrog, sc = w.myScooter;
        if (this.inside || !frog?.body || !sc || w.jail?.inside || w.hospital?.inside) return false;
        this.build();
        this.door = doorPoint ? { ...doorPoint } : { x: frog.body.position.x, z: frog.body.position.z, a: frog.facingAngle || 0 };
        if (frog.isRidingScooter) frog.currentScooter?.dismount();
        this.inside = true; w.inGarage = true;
        document.body.classList.add('in-garage');
        // Name tags / chat bubbles are HTML on top of the 3D view, so city
        // ones would show through the garage walls: hide them while inside.
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = 'hidden';
        // Park the scooter on the turntable (out of the physics world while it's on show).
        sc.wreck = null;
        if (sc.body && sc.physicsWorld) sc.physicsWorld.world.removeBody(sc.body);
        sc.showroom = true;
        this.spin = Math.PI * .8;
        this.poseScooter();
        // You stand beside it.
        // You stand off to the side by the workbench, out of the camera's way.
        frog.body.position.set(GARAGE.x - 4.4, GARAGE.y + 1.2, GARAGE.z - 2.6);
        frog.body.velocity.set(0, 0, 0);
        frog.facingAngle = Math.atan2(4.4, 2.6);
        if (w.traffic) w.traffic._prevFrog = null;
        this.drawPlaque();
        this.look = fullLook(this.deliveries.upgrades?._ride);
        this.setView(VIEW_FOR_TAB[this.tab], true);
        w.cameraOverride = (dt) => this.updateCamera(dt);
        this.ui.hidden = false;
        this.render();
        this.flash();
        w.audio?.play?.('garage_door', { volume: .8 });
        return true;
    }

    leave(ride = false) {
        if (!this.inside) return;
        const w = this.world, frog = w.localFrog, sc = w.myScooter;
        this.saveNow();
        this.inside = false; w.inGarage = false; w.cameraOverride = null;
        document.body.classList.remove('in-garage');
        if (w.labelRenderer) w.labelRenderer.domElement.style.visibility = '';
        this.ui.hidden = true;
        // Back outside the front door, scooter parked beside you.
        const d = this.door, a = d.a || 0;
        if (frog?.body) { frog.body.position.set(d.x, 1.4, d.z); frog.body.velocity.set(0, 0, 0); frog.facingAngle = a; }
        if (sc) {
            sc.showroom = false;
            sc.applyLook(this.deliveries.upgrades?._ride); // drop any try-on parts
            const px = d.x + Math.cos(a) * 1.8, pz = d.z - Math.sin(a) * 1.8;
            sc.mesh.position.set(px, 1.2, pz);
            if (sc.body) { sc.body.position.set(px, 1.2, pz); sc.body.velocity.set(0, 0, 0); if (!sc.body.world) sc.physicsWorld.world.addBody(sc.body); }
            sc.facingAngle = a;
            if (ride && frog) setTimeout(() => { if (!frog.isRidingScooter) sc.mount(frog); }, 60);
        }
        if (w.traffic) w.traffic._prevFrog = null;
        this.flash();
        w.audio?.play?.('garage_door', { volume: .7, playbackRate: 1.15 });
    }

    poseScooter() {
        const sc = this.world.myScooter;
        if (!sc) return;
        sc.facingAngle = this.spin;
        sc.mesh.position.set(GARAGE.x, GARAGE.y + .14 + .45, GARAGE.z);
        sc.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.spin);
        if (this.turntable) this.turntable.rotation.y = this.spin;
    }

    // Called every frame from World.step while inside.
    update(dt) {
        if (!this.inside) return;
        const frog = this.world.localFrog;
        if (frog?.body) { frog.body.velocity.x = 0; frog.body.velocity.z = 0; }
        // The turntable turns slowly when you leave it alone for a bit.
        // (Not while you're placing stickers: the box would move under the cursor.)
        if (this.tab !== 'box' && performance.now() - (this.touchedAt || 0) > 6000) { this.spin += dt * .25; this.poseScooter(); }
    }

    // ---- camera -------------------------------------------------------------------
    setView(name, snap = false) {
        const a = this.spin ?? 0, c = this.cam, sc = this.world.myScooter;
        const centre = new THREE.Vector3(GARAGE.x, GARAGE.y + .85, GARAGE.z);
        const v = {
            side: { yaw: a + Math.PI / 2, pitch: .25, dist: 4.4, target: centre },
            front: { yaw: a, pitch: .2, dist: 3.8, target: centre },
            back: { yaw: a + Math.PI, pitch: .3, dist: 4.2, target: centre },
            three: { yaw: a + Math.PI * .25, pitch: .38, dist: 4.8, target: centre },
            box: { yaw: a + Math.PI * .82, pitch: .3, dist: 2.3, target: sc ? sc.mesh.localToWorld(new THREE.Vector3(BAG.x, BAG.y, BAG.z)) : centre },
        }[name] || null;
        if (!v) return;
        this.viewName = name;
        c.want = { yaw: v.yaw, pitch: v.pitch, dist: v.dist, target: v.target.clone() };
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
        }
        c.pitch = THREE.MathUtils.clamp(c.pitch, -.05, 1.2);
        c.dist = THREE.MathUtils.clamp(c.dist, 1.4, 6.5);
        const cam = this.world.camera, t = c.target;
        cam.position.set(t.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, t.y + Math.sin(c.pitch) * c.dist, t.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist);
        // stay inside the room
        cam.position.x = THREE.MathUtils.clamp(cam.position.x, GARAGE.x - GARAGE.w / 2 + .5, GARAGE.x + GARAGE.w / 2 - .5);
        cam.position.z = THREE.MathUtils.clamp(cam.position.z, GARAGE.z - GARAGE.d / 2 + .5, GARAGE.z + GARAGE.d / 2 - .5);
        cam.position.y = THREE.MathUtils.clamp(cam.position.y, GARAGE.y + .3, GARAGE.y + GARAGE.h - .4);
        cam.lookAt(t);
    }

    // Drag to orbit, wheel / pinch to zoom, click the food box to stick a sticker.
    bindPointer() {
        const el = this.world.renderer?.domElement;
        if (!el || this.bound) return;
        this.bound = true;
        const pts = new Map();
        let down = null, pinch = 0;
        el.addEventListener('pointerdown', (e) => {
            if (!this.inside) return;
            this.touchedAt = performance.now();
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pts.size === 1) down = { x: e.clientX, y: e.clientY, moved: 0 };
            if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
            el.setPointerCapture?.(e.pointerId);
        });
        el.addEventListener('pointermove', (e) => {
            if (!this.inside || !pts.has(e.pointerId)) return;
            const prev = pts.get(e.pointerId), dx = e.clientX - prev.x, dy = e.clientY - prev.y;
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            this.cam.want = null; this.touchedAt = performance.now();
            if (pts.size === 2) {
                const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
                if (pinch) this.cam.dist *= pinch / d;
                pinch = d; return;
            }
            if (down) down.moved += Math.abs(dx) + Math.abs(dy);
            this.cam.yaw -= dx * .008; this.cam.pitch += dy * .006;
        });
        const up = (e) => {
            if (!pts.has(e.pointerId)) return;
            pts.delete(e.pointerId);
            if (pts.size < 2) pinch = 0;
            if (down && down.moved < 6 && pts.size === 0) this.clickAt(e.clientX, e.clientY, e.button === 2);
            if (pts.size === 0) down = null;
        };
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('wheel', (e) => { if (!this.inside) return; e.preventDefault(); this.cam.want = null; this.cam.dist *= 1 + Math.sign(e.deltaY) * .1; this.touchedAt = performance.now(); }, { passive: false });
        el.addEventListener('contextmenu', (e) => { if (this.inside) e.preventDefault(); });
    }

    clickAt(x, y, remove) {
        const sc = this.world.myScooter, bag = sc?.kit?.bag;
        if (!bag) return;
        const r = this.world.renderer.domElement.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.world.camera);
        const hit = ray.intersectObject(bag, false)[0];
        if (!hit) return;
        const face = { 0: 0, 1: 2, 5: 1 }[hit.face.materialIndex];
        if (face === undefined || !hit.uv) { this.toast('Stickers go on the sides and back of the box.'); return; }
        const u = hit.uv.x, v = 1 - hit.uv.y;
        const list = this.look.stickers;
        if (remove || this.tab !== 'box') {
            // Peel the nearest sticker on that face.
            let best = -1, bd = .2;
            list.forEach((st, i) => { if (st.f === face) { const d = Math.hypot(st.u - u, st.v - v); if (d < bd) { bd = d; best = i; } } });
            if (best >= 0) { list.splice(best, 1); this.changed(); }
            return;
        }
        if (list.length >= MAX_STICKERS) { this.toast(`That's a lot of stickers! (max ${MAX_STICKERS}) Right-click one to peel it.`); return; }
        list.push({ s: this.sticker, f: face, u: +u.toFixed(3), v: +v.toFixed(3), r: +this.stickerSpin.toFixed(2), k: +this.stickerSize.toFixed(2) });
        this.stickerSpin = (Math.random() - .5) * .5; // a little wonky, like real stickers
        this.changed();
    }

    // ---- look edits ---------------------------------------------------------------
    owned(part) { return !!this.deliveries.upgrades?.['p_' + part]; }
    hornOwned(h) { return h === 'beep' || !!this.deliveries.upgrades?.['hn_' + h]; }
    speedoOwned(s) { return s === 'classic' || !!this.deliveries.upgrades?.['sp_' + s]; }
    // Parts on the scooter right now that you don't own (worked out from the
    // look itself, so switching one off drops it from the list).
    get trying() {
        const L = this.look;
        if (!L) return [];
        const out = L.addons.filter(a => !this.owned(a));
        if (L.light && L.light !== 'off' && !this.owned('lights')) out.push('lights');
        if (L.glow && !this.owned('glow')) out.push('glow');
        if (L.horn && !this.hornOwned(L.horn)) out.push('horn:' + L.horn);
        if (L.speedo && !this.speedoOwned(L.speedo)) out.push('speedo:' + L.speedo);
        return out;
    }
    previewLook() {
        // What you see: saved look + parts you're trying on.
        const l = fullLook(this.look);
        return l;
    }
    changed(save = true) {
        this.world.myScooter?.applyLook(this.previewLook());
        if (save) { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.saveNow(), 700); }
        this.render();
    }
    saveNow() {
        clearTimeout(this.saveT);
        const sock = this.deliveries.socket;
        if (!sock?.connected || !this.look) return;
        const ride = fullLook(this.look);
        sock.emit('econ:look', ride, (r) => {
            if (!r?.ok) { if (r?.error === 'Too fast') this.saveT = setTimeout(() => this.saveNow(), 500); return; }
            this.deliveries.upgrades._ride = r.ride;
        });
    }

    async buy(part) {
        const r = await this.deliveries.buy('p_' + part);
        if (!r?.ok) { this.toast(r?.error || 'Could not buy that'); return; }
        playBuySound(this.world, true);
        this.toast(`Fitted: ${this.deliveries.shop?.['p_' + part]?.name || part} ✨`);
        this.changed();
    }

    async buyHorn(h) {
        const r = await this.deliveries.buy('hn_' + h);
        if (!r?.ok) { this.toast(r?.error || "Couldn't buy that"); return; }
        playBuySound(this.world, true);
        this.look.horn = h;
        this.toast(`${HORNS[h].icon} ${HORNS[h].name} fitted! Press H while riding.`);
        this.changed();
    }

    async buySpeedo(s) {
        const r = await this.deliveries.buy('sp_' + s);
        if (!r?.ok) { this.toast(r?.error || "Couldn't buy that"); return; }
        playBuySound(this.world, true);
        this.look.speedo = s;
        this.toast(`${SPEEDOS[s].icon} ${SPEEDOS[s].name} speedo fitted!`);
        this.changed();
    }

    async buyUpgrade(id) {
        const it = this.deliveries.shop?.[id];
        const r = await this.deliveries.buy(id);
        if (r?.ok) playBuySound(this.world, !it?.consumable);
        this.toast(r?.ok ? `${it?.icon || '⚙️'} ${it?.name || 'Upgrade'}${r.level && !it?.consumable ? ` Lv.${r.level}` : ''}: done!` : r?.error || "Couldn't buy that");
        this.render();
    }

    act(a, arg) {
        const L = this.look;
        this.touchedAt = performance.now();
        switch (a) {
            case 'tab': this.tab = arg; this.setView(VIEW_FOR_TAB[arg]); return this.render();
            case 'view': return this.setView(arg);
            case 'paint': { const [slot, col] = arg.split(':'); L[slot] = col; return this.changed(); }
            case 'light': L.light = arg; return this.changed();
            case 'glow': L.glow = arg === 'off' ? null : arg; return this.changed();
            case 'addon': {
                const on = L.addons.includes(arg);
                L.addons = on ? L.addons.filter(x => x !== arg) : [...L.addons, arg];
                return this.changed();
            }
            case 'buy': return this.buy(arg);
            case 'upgrade': return this.buyUpgrade(arg);
            case 'horn': L.horn = arg; this.world.horns?.honk(arg, true); return this.changed();
            case 'hear': return this.world.horns?.honk(arg, true);
            case 'buyhorn': return this.buyHorn(arg);
            case 'speedo': L.speedo = arg; return this.changed();
            case 'buyspeedo': return this.buySpeedo(arg);
            case 'vest': this.deliveries.setVestOn(!this.deliveries.vestOn); return this.render();
            case 'sticker': this.sticker = arg; return this.render();
            case 'size': this.stickerSize = Math.max(.6, Math.min(1.7, this.stickerSize + (arg === '+' ? .15 : -.15))); return this.render();
            case 'undo': L.stickers.pop(); return this.changed();
            case 'clear': L.stickers = []; return this.changed();
            case 'ride': return this.leave(true);
            case 'leave': return this.leave(false);
        }
    }

    // ---- UI -----------------------------------------------------------------------
    buildUI() {
        if (typeof document === 'undefined') return;
        const el = this.ui = document.createElement('div');
        el.id = 'garage-ui';
        el.hidden = true;
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'Garage');
        document.body.appendChild(el);
        el.addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b && !b.disabled) this.act(b.dataset.g, b.dataset.arg); });
        window.addEventListener('keydown', (e) => { if (this.inside && e.code === 'Escape') { e.stopImmediatePropagation(); this.leave(false); } }, true);
    }

    swatches(slot, current) {
        return `<div class="gx-sw">${PAINTS.map(c => `<button type="button" data-g="paint" data-arg="${slot}:${c}" class="${c === current ? 'on' : ''}" style="--c:${c}" aria-label="${c}"></button>`).join('')}</div>`;
    }

    partRow(part, info, extra = '') {
        const owned = this.owned(part), shop = this.deliveries.shop?.['p_' + part], price = shop?.prices?.[0] ?? 0;
        const cash = this.deliveries.wallet?.money ?? 0;
        return `<div class="gx-part ${owned ? 'owned' : ''}">
            <div class="gx-part-top"><b>${info.icon} ${esc(info.name)}</b>${owned ? '<span class="gx-own">OWNED</span>' : this.trying.includes(part) ? '<span class="gx-try">TRYING ON</span>' : ''}</div>
            ${shop?.desc ? `<p>${esc(shop.desc)}</p>` : ''}${extra}
            ${owned ? '' : `<button type="button" class="gx-buy" data-g="buy" data-arg="${part}" ${cash < price ? 'disabled' : ''}>Buy · ${money(price)}</button>`}
        </div>`;
    }

    render() {
        if (!this.ui || !this.inside) return;
        const L = this.look, cash = this.deliveries.wallet?.money ?? 0;
        let body = '';
        if (this.tab === 'upgrades') {
            const shop = this.deliveries.shop || {}, up = this.deliveries.upgrades || {};
            const listed = new Set(UPGRADE_GROUPS.flatMap(([, ids]) => ids));
            const extra = Object.keys(shop).filter(id => !shop[id].part && !listed.has(id));
            const groups = extra.length ? [...UPGRADE_GROUPS, ['More', extra]] : UPGRADE_GROUPS;
            body = groups.map(([title, ids]) => {
                const rows = ids.filter(id => shop[id]).map(id => {
                    const it = shop[id], lvl = up[id] || 0, max = it.prices.length, done = !it.consumable && lvl >= max;
                    const price = it.prices[it.consumable ? 0 : Math.min(lvl, max - 1)];
                    const dots = it.consumable ? '' : `<span class="gx-dots">${Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>`;
                    const wear = id === 'vest' && lvl ? `<button type="button" class="gx-toggle ${this.deliveries.vestOn ? 'on' : ''}" data-g="vest">${this.deliveries.vestOn ? 'Wearing ✓' : 'Not wearing'}</button>` : '';
                    return `<div class="gx-part ${done ? 'owned' : ''}"><div class="gx-part-top"><b>${it.icon} ${esc(it.name)}</b>${dots}</div><p>${esc(it.desc)}</p>
                        ${wear || `<button type="button" class="gx-buy" data-g="upgrade" data-arg="${id}" ${done || cash < price ? 'disabled' : ''}>${done ? 'MAXED' : `${it.consumable ? 'Buy' : lvl ? 'Upgrade' : 'Buy'} · ${money(price)}`}</button>`}</div>`;
                }).join('');
                return rows ? `<h3>${esc(title)}</h3>${rows}` : '';
            }).join('') || '<p class="gx-hint">Loading the upgrades…</p>';
        } else if (this.tab === 'horns') {
            body = Object.entries(HORNS).map(([h, d]) => {
                const owned = this.hornOwned(h), on = L.horn === h, price = this.deliveries.shop?.['hn_' + h]?.prices?.[0] ?? 0;
                return `<div class="gx-part ${owned ? 'owned' : ''}">
                    <div class="gx-part-top"><b>${d.icon} ${esc(d.name)}</b>${on && owned ? '<span class="gx-own">FITTED</span>' : on ? '<span class="gx-try">TRYING ON</span>' : owned ? '<span class="gx-own">OWNED</span>' : ''}</div>
                    <p>${esc(d.desc)}</p>
                    <div class="gx-row"><button type="button" data-g="hear" data-arg="${h}">▶ Hear it</button>
                    ${owned ? `<button type="button" class="gx-toggle ${on ? 'on' : ''}" data-g="horn" data-arg="${h}" ${on ? 'disabled' : ''}>${on ? 'Fitted ✓' : 'Fit it'}</button>`
                    : `<button type="button" class="gx-toggle ${on ? 'on' : ''}" data-g="horn" data-arg="${h}">${on ? 'Trying ✓' : 'Try'}</button><button type="button" class="gx-buy" data-g="buyhorn" data-arg="${h}" ${cash < price ? 'disabled' : ''}>Buy · ${money(price)}</button>`}</div>
                </div>`;
            }).join('') + '<p class="gx-hint">Honk with <b>H</b> while riding (📯 on phones). Everyone nearby hears it.</p>';
        } else if (this.tab === 'speedo') {
            body = Object.entries(SPEEDOS).map(([s, d]) => {
                const owned = this.speedoOwned(s), on = L.speedo === s, price = this.deliveries.shop?.['sp_' + s]?.prices?.[0] ?? 0;
                return `<div class="gx-part gx-speedo ${owned ? 'owned' : ''}">
                    <canvas data-speedo="${s}" width="110" height="110"></canvas>
                    <div><div class="gx-part-top"><b>${d.icon} ${esc(d.name)}</b>${on && owned ? '<span class="gx-own">FITTED</span>' : on ? '<span class="gx-try">TRYING ON</span>' : owned ? '<span class="gx-own">OWNED</span>' : ''}</div>
                    <p>${esc(d.desc)}</p>
                    <div class="gx-row">${owned ? `<button type="button" class="gx-toggle ${on ? 'on' : ''}" data-g="speedo" data-arg="${s}" ${on ? 'disabled' : ''}>${on ? 'Fitted ✓' : 'Fit it'}</button>`
                    : `<button type="button" class="gx-toggle ${on ? 'on' : ''}" data-g="speedo" data-arg="${s}">${on ? 'Trying ✓' : 'Try'}</button><button type="button" class="gx-buy" data-g="buyspeedo" data-arg="${s}" ${cash < price ? 'disabled' : ''}>Buy · ${money(price)}</button>`}</div></div>
                </div>`;
            }).join('') + '<p class="gx-hint">Your speedo shows bottom right whenever you ride.</p>';
        } else if (this.tab === 'paint') {
            body = `<h3>Body</h3>${this.swatches('paint', L.paint)}<h3>Handlebar</h3>${this.swatches('trim', L.trim)}<h3>Wheels</h3>${this.swatches('wheels', L.wheels)}`;
        } else if (this.tab === 'lights') {
            const lightBtns = Object.entries(LIGHTS).map(([k, c]) => `<button type="button" data-g="light" data-arg="${k}" class="${L.light === k ? 'on' : ''}" style="--c:${c || '#3b3548'}">${k === 'off' ? 'Off' : ''}</button>`).join('');
            const glowBtns = `<button type="button" data-g="glow" data-arg="off" class="${!L.glow ? 'on' : ''}" style="--c:#3b3548">Off</button>` + PAINTS.slice(0, 8).concat(['#b6ff3b']).map(c => `<button type="button" data-g="glow" data-arg="${c}" class="${L.glow === c ? 'on' : ''}" style="--c:${c}"></button>`).join('');
            body = this.partRow('lights', { icon: '🔦', name: 'Headlight' }, `<div class="gx-sw">${lightBtns}</div>`)
                + this.partRow('glow', { icon: '🌈', name: 'Underglow' }, `<div class="gx-sw">${glowBtns}</div>`)
                + '<p class="gx-hint">Your headlight also helps drivers see you at night.</p>';
        } else if (this.tab === 'box') {
            const stickerBtns = Object.entries(STICKERS).map(([id, st]) => `<button type="button" data-g="sticker" data-arg="${id}" class="gx-stk ${this.sticker === id ? 'on' : ''}" title="${esc(st.name)}"><canvas data-stk="${id}" width="64" height="64"></canvas></button>`).join('');
            body = `<h3>Box colour</h3>${this.swatches('bag', L.bag)}
                <h3>Stickers <small>${L.stickers.length}/${MAX_STICKERS}</small></h3>
                <div class="gx-stks">${stickerBtns}</div>
                <div class="gx-row"><span>Size</span><button type="button" data-g="size" data-arg="-">−</button><b>${Math.round(this.stickerSize * 100)}%</b><button type="button" data-g="size" data-arg="+">+</button>
                <button type="button" data-g="undo" ${L.stickers.length ? '' : 'disabled'}>Undo</button><button type="button" data-g="clear" ${L.stickers.length ? '' : 'disabled'}>Peel all</button></div>
                <p class="gx-hint">Pick a sticker, then <b>click the food box</b> (sides or back). Right-click a sticker to peel it.</p>`;
        } else {
            body = Object.entries(ADDONS).map(([id, a]) => this.partRow(id, a,
                `<button type="button" class="gx-toggle ${L.addons.includes(id) ? 'on' : ''}" data-g="addon" data-arg="${id}">${L.addons.includes(id) ? 'On' : this.owned(id) ? 'Off' : 'Try on'}</button>`)).join('');
        }
        const trying = this.trying;
        this.ui.innerHTML = `
            <div class="gx-head"><span class="gx-title">🏠 Your Garage</span><span class="gx-cash">${esc(money(cash))}</span></div>
            <div class="gx-tabs" role="tablist">${TABS.map(([id, icon, name]) => `<button type="button" role="tab" aria-selected="${this.tab === id}" data-g="tab" data-arg="${id}" class="${this.tab === id ? 'on' : ''}">${icon}<span>${name}</span></button>`).join('')}</div>
            <div class="gx-body">${body}</div>
            ${trying.length ? `<p class="gx-warn">Trying on: ${trying.map(p => esc(p.startsWith('speedo:') ? SPEEDOS[p.slice(7)].name + ' speedo' : p.startsWith('horn:') ? HORNS[p.slice(5)].name : (ADDONS[p] || { name: p === 'lights' ? 'Headlight' : 'Underglow' }).name)).join(', ')}. Buy to keep them.</p>` : ''}
            <div class="gx-views">${['front', 'side', 'back', 'three', 'box'].map(v => `<button type="button" data-g="view" data-arg="${v}" data-view="${v}" class="${this.viewName === v ? 'on' : ''}">${{ front: 'Front', side: 'Side', back: 'Back', three: '¾', box: 'Box' }[v]}</button>`).join('')}</div>
            <div class="gx-foot"><button type="button" class="gx-leave" data-g="leave">🚪 Walk out</button><button type="button" class="gx-ride" data-g="ride">🛵 Ride out</button></div>`;
        // speedo previews: each skin at a demo speed
        for (const c of this.ui.querySelectorAll('canvas[data-speedo]')) {
            const g = c.getContext('2d'); g.translate(55, 57); g.scale(.48, .48);
            drawSpeedo(g, c.dataset.speedo, 46, { t: 0, trip: 12.3, top: 65 });
        }
        for (const c of this.ui.querySelectorAll('canvas[data-stk]')) {
            const g = c.getContext('2d'); g.translate(32, 32); g.scale(.78, .78); STICKERS[c.dataset.stk].draw(g);
        }
    }

    toast(msg) { this.world.showToast?.(msg); }
    flash() { const f = document.createElement('div'); f.id = 'teleport-flash'; document.body.appendChild(f); f.addEventListener('animationend', () => f.remove()); }
}
