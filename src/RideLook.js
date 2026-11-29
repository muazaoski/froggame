// Your personal scooter's look: paint, lights, the HopEats food box on the
// back (with stickers) and silly add-ons. One small "look" object is the
// whole description; it is saved on the server, sent to every player (so
// they all see your ride and your vest), and turned into meshes here.
//
// look = {
//   paint, trim, wheels, bag: '#rrggbb',
//   light: 'off' | 'warm' | 'white' | 'ice' | 'pink' | 'lime',     (needs Headlight part)
//   glow: '#rrggbb' | null,                                         (needs Underglow part)
//   addons: ['duck', 'dice', ...],                                  (each needs its part)
//   stickers: [{ s, f, u, v, r, k }],  s sticker id, f face 0 left / 1 back / 2 right,
//                                      u, v 0..1 on that face, r rotation, k scale
// }
import * as THREE from 'three/webgpu';
import { toonMaterial } from './ToonStyle.js';

export const PAINTS = ['#2ecc71', '#23b5a5', '#3d9bf5', '#7c5cd6', '#ff5a8a', '#e0283a', '#ff8a3d', '#ffd23f',
    '#f6f0e4', '#9aa0a6', '#3b3548', '#15131c', '#8a5a44', '#b6ff3b'];
export const LIGHTS = { off: null, warm: '#ffd9a0', white: '#ffffff', ice: '#9fe3ff', pink: '#ff8fc4', lime: '#c6ff6b' };
export const ADDONS = {
    duck: { name: 'Rubber Duck', icon: '🦆' },
    dice: { name: 'Fuzzy Dice', icon: '🎲' },
    flag: { name: 'Tall Flag', icon: '🚩' },
    spoiler: { name: 'Spoiler', icon: '🏁' },
    basket: { name: 'Flower Basket', icon: '🧺' },
    eyes: { name: 'Googly Eyes', icon: '👀' },
    horn: { name: 'Clown Horn', icon: '📯' },
};
// Horns (press H while riding). Sounds are clips from the SFX library in
// /soundfx/horns, except the free beep which is synthesised.
export const HORNS = {
    beep:    { name: 'Beep Beep',     icon: '📢', sound: null,           desc: 'The standard two-tone beep. Free.' },
    ribbit:  { name: 'Ribbit',        icon: '🐸', sound: 'horn_ribbit',  desc: 'A proud frog croak.' },
    honk:    { name: 'Clown Honk',    icon: '🤡', sound: 'horn_honk',    desc: 'Squeezy bulb honk.' },
    squeak:  { name: 'Squeaky Toy',   icon: '🦆', sound: 'horn_squeak',  desc: 'Like stepping on a rubber duck.' },
    bell:    { name: 'Bike Bell',     icon: '🔔', sound: 'horn_bell',    desc: 'Ring ring, coming through.' },
    boing:   { name: 'Boing!',        icon: '🌀', sound: 'horn_boing',   desc: 'Cartoon spring boing.' },
    bighorn: { name: 'Big Horn',      icon: '📯', sound: 'horn_bighorn', desc: 'Loud. Very loud.' },
    fanfare: { name: 'Royal Fanfare', icon: '🎺', sound: 'horn_fanfare', desc: 'Announce your arrival.' },
};
export const MAX_STICKERS = 12;
export const DEFAULT_LOOK = { paint: '#2ecc71', trim: '#f6f0e4', wheels: '#3b3548', bag: '#ffd23f', light: 'off', glow: null, horn: 'beep', speedo: 'classic', addons: [], stickers: [{ s: 'hop', f: 1, u: .5, v: .5, r: 0, k: 1.1 }] };

export const lookKey = (look) => JSON.stringify(look || null);
export const fullLook = (look) => ({ ...DEFAULT_LOOK, ...(look || {}), addons: [...(look?.addons || [])], stickers: [...(look?.stickers || DEFAULT_LOOK.stickers)] });

// ---- stickers (drawn, die-cut style) --------------------------------------------
const INK = '#15131c';
const die = (g, path, fill, lw = 1) => { // white die-cut border, ink line, fill
    path(); g.lineJoin = 'round'; g.strokeStyle = '#ffffff'; g.lineWidth = 10 * lw; g.stroke();
    path(); g.strokeStyle = INK; g.lineWidth = 3.2 * lw; g.stroke(); g.fillStyle = fill; g.fill();
};
const txt = (g, t, size, color, y = 0, stroke = INK) => { g.font = `900 ${size}px Outfit, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = '#ffffff'; g.lineWidth = size * .38; g.strokeText(t, 0, y); g.strokeStyle = stroke; g.lineWidth = size * .14; g.strokeText(t, 0, y); g.fillStyle = color; g.fillText(t, 0, y); };
const circ = (r) => (g) => () => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); };
const star = (g, r1, r2, n = 5) => () => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, a = -Math.PI / 2 + i * Math.PI / n; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); };

export const STICKERS = {
    hop: { name: 'HopEats', draw: (g) => { die(g, () => { g.beginPath(); g.roundRect(-34, -16, 68, 32, 10); }, '#23b5a5'); txt(g, 'HopEats', 15, '#ffffff', 1, '#0e6e64'); } },
    frog: { name: 'Frog', draw: (g) => { die(g, circ(26)(g), '#58c25a'); for (const x of [-11, 11]) { g.beginPath(); g.arc(x, -17, 9, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke(); g.beginPath(); g.arc(x, -16, 4, 0, Math.PI * 2); g.fillStyle = INK; g.fill(); } g.beginPath(); g.arc(0, 4, 12, .15 * Math.PI, .85 * Math.PI); g.strokeStyle = INK; g.lineWidth = 3; g.stroke(); } },
    star: { name: 'Star', draw: (g) => die(g, star(g, 28, 12), '#ffd23f') },
    heart: { name: 'Heart', draw: (g) => die(g, () => { g.beginPath(); g.moveTo(0, 22); g.bezierCurveTo(-34, -2, -18, -30, 0, -12); g.bezierCurveTo(18, -30, 34, -2, 0, 22); g.closePath(); }, '#ff5a8a') },
    flame: { name: 'Flames', draw: (g) => { die(g, () => { g.beginPath(); g.moveTo(0, 26); g.bezierCurveTo(-26, 20, -22, -6, -8, -26); g.bezierCurveTo(-6, -10, 2, -12, 4, -20); g.bezierCurveTo(22, -4, 26, 20, 0, 26); g.closePath(); }, '#ff8a3d'); g.beginPath(); g.moveTo(0, 22); g.bezierCurveTo(-12, 16, -10, 4, -2, -4); g.bezierCurveTo(4, 4, 12, 14, 0, 22); g.fillStyle = '#ffd23f'; g.fill(); } },
    bolt: { name: 'Bolt', draw: (g) => die(g, () => { g.beginPath(); g.moveTo(6, -28); g.lineTo(-16, 4); g.lineTo(-2, 4); g.lineTo(-8, 28); g.lineTo(16, -6); g.lineTo(2, -6); g.closePath(); }, '#ffd23f') },
    fast: { name: 'FAST', draw: (g) => { die(g, () => { g.beginPath(); g.moveTo(-34, -14); g.lineTo(30, -14); g.lineTo(38, 0); g.lineTo(30, 14); g.lineTo(-34, 14); g.lineTo(-28, 0); g.closePath(); }, '#e0283a'); txt(g, 'FAST', 16, '#ffffff', 1); } },
    smile: { name: 'Smiley', draw: (g) => { die(g, circ(25)(g), '#ffd23f'); g.fillStyle = INK; g.beginPath(); g.arc(-8, -6, 3.5, 0, 7); g.arc(8, -6, 3.5, 0, 7); g.fill(); g.beginPath(); g.arc(0, 2, 13, .1 * Math.PI, .9 * Math.PI); g.lineWidth = 3; g.strokeStyle = INK; g.stroke(); } },
    pizza: { name: 'Pizza', draw: (g) => { die(g, () => { g.beginPath(); g.moveTo(-24, -20); g.quadraticCurveTo(0, -30, 24, -20); g.lineTo(0, 28); g.closePath(); }, '#ffd23f'); g.fillStyle = '#e0283a'; for (const [x, y] of [[-8, -10], [8, -12], [0, 6]]) { g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); } } },
    fly: { name: 'Fly', draw: (g) => { for (const s of [-1, 1]) die(g, () => { g.beginPath(); g.ellipse(s * 13, -10, 13, 9, s * .5, 0, 7); }, '#d8f1ff'); die(g, () => { g.beginPath(); g.ellipse(0, 4, 9, 16, 0, 0, 7); }, '#3b3548'); g.fillStyle = '#e0283a'; g.beginPath(); g.arc(-4, -9, 3, 0, 7); g.arc(4, -9, 3, 0, 7); g.fill(); } },
    lily: { name: 'Lily Pad', draw: (g) => { die(g, () => { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 26, -1.25, 4.6); g.closePath(); }, '#3c9a3e'); g.fillStyle = '#ff8fc4'; g.beginPath(); g.arc(8, 6, 6, 0, 7); g.fill(); } },
    no1: { name: 'No.1', draw: (g) => { die(g, star(g, 30, 22, 12), '#ffb02e'); txt(g, '#1', 20, '#ffffff', 1); } },
    ribbit: { name: 'Ribbit!', draw: (g) => { die(g, () => { g.beginPath(); g.roundRect(-34, -18, 68, 30, 14); g.moveTo(-10, 12); g.lineTo(-18, 24); g.lineTo(2, 12); }, '#ffffff'); txt(g, 'Ribbit!', 14, '#2ecc71', -3); } },
    skull: { name: 'Skull', draw: (g) => { die(g, () => { g.beginPath(); g.arc(0, -4, 22, Math.PI * .8, Math.PI * .2); g.lineTo(10, 22); g.lineTo(-10, 22); g.closePath(); }, '#f6f0e4'); g.fillStyle = INK; g.beginPath(); g.arc(-8, -4, 6, 0, 7); g.arc(8, -4, 6, 0, 7); g.fill(); g.fillRect(-2, 8, 4, 6); } },
    peace: { name: 'Peace', draw: (g) => { die(g, circ(25)(g), '#7c5cd6'); g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.moveTo(0, -17); g.lineTo(0, 17); g.moveTo(0, 2); g.lineTo(-12, 12); g.moveTo(0, 2); g.lineTo(12, 12); g.stroke(); } },
    honk: { name: 'Honk if hungry', draw: (g) => { die(g, () => { g.beginPath(); g.roundRect(-38, -20, 76, 40, 8); }, '#ff8a3d'); txt(g, 'HONK IF', 11, '#ffffff', -7); txt(g, 'HUNGRY', 12, '#ffd23f', 8); } },
};

// Draw one face of the food box: base colour, a lid band, then its stickers.
export function paintBagFace(canvas, look, face) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = look.bag; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, 0, W, H * .12);           // lid seam
    g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(0, H * .12, W, 4);
    g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(0, H * .9, W, H * .1);       // scuffed bottom
    for (const st of look.stickers || []) {
        if (st.f !== face || !STICKERS[st.s]) continue;
        g.save();
        g.translate(st.u * W, st.v * H);
        g.rotate(st.r || 0);
        const k = (st.k || 1) * W / 150;
        g.scale(k, k);
        STICKERS[st.s].draw(g);
        g.restore();
    }
}

// ---- meshes ----------------------------------------------------------------------
const mats = new Map();
const mat = (color, basic = false) => {
    const key = color + (basic ? 'b' : 't');
    if (!mats.has(key)) mats.set(key, basic ? new THREE.MeshBasicNodeMaterial({ color }) : toonMaterial({ color }));
    return mats.get(key);
};
let glowTex = null;
function glowTexture() {
    if (glowTex || typeof document === 'undefined') return glowTex;
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 64, 4, 32, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(.5, 'rgba(255,255,255,.45)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 128);
    glowTex = new THREE.CanvasTexture(c);
    return glowTex;
}
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; return o; };

// Where things sit on the scooter (scooter-mesh space: deck top y≈.05,
// front +z, the rider sits around z 0, the deck ends at z -1.6).
export const BAG = { x: 0, y: .37, z: -1.36, w: .7, h: .62, d: .46 };

// Build the add-on parts + food box for a look. Returns { group, bag, faces, update(dt, speed, steer) }.
export function buildKit(look) {
    look = fullLook(look);
    const group = new THREE.Group();
    group.name = 'RideKit';

    // HopEats food box with three sticker faces (left, back, right).
    const faces = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = 256; c.height = 228; return c; });
    const texs = faces.map(c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; });
    faces.forEach((c, i) => paintBagFace(c, look, i));
    const side = (t) => toonMaterial({ color: 0xffffff, map: t });
    const plain = mat(look.bag), lid = mat(new THREE.Color(look.bag).multiplyScalar(.82).getStyle());
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z. Seen from behind, the
    // left face (f 0) is -x... the scooter faces +z, so its left is +x.
    const bag = new THREE.Mesh(new THREE.BoxGeometry(BAG.w, BAG.h, BAG.d), [side(texs[0]), side(texs[2]), lid, plain, plain, side(texs[1])]);
    bag.position.set(BAG.x, BAG.y, BAG.z);
    bag.castShadow = true; bag.name = 'FoodBox';
    group.add(bag);
    // Double-Decker Box: a second, slightly smaller box strapped on top.
    const TOP = BAG.y + BAG.h / 2 + (look.double ? BAG.h * .82 : 0);
    if (look.double) {
        const h2 = BAG.h * .8, upper = new THREE.Mesh(new THREE.BoxGeometry(BAG.w * .94, h2, BAG.d * .94), [plain, plain, lid, plain, plain, plain]);
        upper.position.set(BAG.x, BAG.y + BAG.h / 2 + h2 / 2 + .02, BAG.z);
        upper.castShadow = true; upper.name = 'FoodBox2';
        group.add(upper);
        group.add(mesh(new THREE.BoxGeometry(BAG.w * .5, .06, .03), mat('#3b3548'), 0, BAG.y + BAG.h * .35, BAG.z - BAG.d / 2 - .02)); // latch
    }
    // straps
    for (const x of [-.2, .2]) group.add(mesh(new THREE.BoxGeometry(.05, .02, BAG.d + .02), mat('#3b3548'), x, TOP + .01, BAG.z));
    // Sidecar: a tub on the right (-x) with its own wheel, joined by two bars.
    if (look.sidecar) {
        const sc = new THREE.Group(), body = mat(look.paint), dark = mat('#3b3548'), trim = mat(look.trim);
        sc.add(mesh(new THREE.BoxGeometry(.66, .34, 1.15), body, 0, -.12, 0));              // tub
        sc.add(mesh(new THREE.BoxGeometry(.56, .36, .5).translate(0, 0, .25), body, 0, -.1, .55).rotateX(-.35)); // nose
        sc.add(mesh(new THREE.BoxGeometry(.5, .06, .62), dark, 0, .06, -.2));                // seat opening
        sc.add(mesh(new THREE.BoxGeometry(.7, .05, 1.2), trim, 0, .06, 0));                  // rim
        sc.add(mesh(new THREE.CylinderGeometry(.2, .2, .12, 14).rotateZ(Math.PI / 2), dark, -.36, -.3, -.05)); // wheel
        sc.add(mesh(new THREE.BoxGeometry(.04, .3, .5), mat('#f6f0e4'), .0, .24, -.5));     // backrest
        sc.scale.setScalar(1.75); // big enough for a full-size frog
        sc.position.set(-1.3, .26, -.3);
        group.add(sc);
        for (const z of [.15, -.75]) group.add(mesh(new THREE.BoxGeometry(.8, .06, .06), dark, -.4, -.2, z)); // bars to the deck
    }

    const parts = {};
    // Headlight lamp (everyone sees it lit; your own also throws a beam on the road).
    const lightCol = LIGHTS[look.light];
    if (lightCol) {
        const lamp = new THREE.Group();
        lamp.add(mesh(new THREE.CylinderGeometry(.11, .13, .1, 16).rotateX(Math.PI / 2), mat('#3b3548'), 0, 0, 0));
        lamp.add(mesh(new THREE.CircleGeometry(.09, 16), mat(lightCol, true), 0, 0, .052));
        const halo = new THREE.Mesh(new THREE.PlaneGeometry(.7, .7), new THREE.MeshBasicNodeMaterial({ color: lightCol, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .5 }));
        halo.position.z = .06; lamp.add(halo); parts.halo = halo;
        lamp.position.set(0, .6, 1.0);
        group.add(lamp);
    }
    // Underglow: a tinted glow on the road under the deck.
    if (look.glow) {
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 3.2).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ color: look.glow, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .85 }));
        glow.position.set(0, -.43, -.25); glow.renderOrder = 2;
        group.add(glow); parts.glow = glow;
    }
    const has = new Set(look.addons);
    if (has.has('duck')) {
        const d = new THREE.Group();
        d.add(mesh(new THREE.SphereGeometry(.13, 14, 10).scale(1, .8, 1.25), mat('#ffd23f')));
        d.add(mesh(new THREE.SphereGeometry(.085, 14, 10), mat('#ffd23f'), 0, .13, .08));
        d.add(mesh(new THREE.BoxGeometry(.08, .03, .07), mat('#ff8a3d'), 0, .12, .17));
        for (const x of [-.04, .04]) d.add(mesh(new THREE.SphereGeometry(.016, 6, 6), mat('#15131c', true), x, .16, .15));
        d.add(mesh(new THREE.ConeGeometry(.05, .08, 8).rotateX(-Math.PI / 2.4), mat('#ffd23f'), 0, .05, -.15)); // tail
        d.position.set(0, .82, .86);
        group.add(d); parts.duck = d;
    }
    if (has.has('dice')) {
        const dice = new THREE.Group();
        dice.add(mesh(new THREE.CylinderGeometry(.008, .008, .22, 4), mat('#f6f0e4'), 0, -.11, 0));
        for (const [x, y, r] of [[-.05, -.26, .4], [.06, -.3, -.3]]) { const c = mesh(new THREE.BoxGeometry(.1, .1, .1), mat('#ff8fc4'), x, y, 0); c.rotation.set(r, r * 2, 0); dice.add(c); }
        dice.position.set(-.42, .72, .86);
        group.add(dice); parts.dice = dice;
    }
    if (has.has('flag')) {
        const f = new THREE.Group();
        f.add(mesh(new THREE.CylinderGeometry(.012, .012, 1.4, 6), mat('#f6f0e4'), 0, .7, 0));
        const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-.42, -.13), new THREE.Vector2(0, -.26)]);
        const flag = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateY(Math.PI / 2), new THREE.MeshToonNodeMaterial({ color: look.trim === '#f6f0e4' ? '#ff8a3d' : look.trim, side: THREE.DoubleSide }));
        flag.position.y = 1.38; f.add(flag); parts.flag = flag;
        f.position.set(.3, TOP, BAG.z - .18);
        group.add(f);
    }
    if (has.has('spoiler')) {
        const sp = new THREE.Group();
        for (const x of [-.28, .28]) sp.add(mesh(new THREE.BoxGeometry(.04, .18, .04), mat('#3b3548'), x, .09, 0));
        sp.add(mesh(new THREE.BoxGeometry(.98, .05, .26), mat(look.paint), 0, .2, -.02));
        for (const x of [-.49, .49]) sp.add(mesh(new THREE.BoxGeometry(.03, .16, .3), mat(look.paint), x, .2, -.02));
        sp.position.set(0, TOP, BAG.z - .08);
        group.add(sp);
    }
    if (has.has('basket')) {
        const b = new THREE.Group();
        b.add(mesh(new THREE.BoxGeometry(.5, .26, .32), mat('#c9893f')));
        for (let i = 0; i < 6; i++) b.add(mesh(new THREE.SphereGeometry(.06, 8, 6), mat(['#ff5a8a', '#ffd23f', '#ffffff', '#7c5cd6'][i % 4]), -.18 + (i % 3) * .18, .17, i < 3 ? -.06 : .07));
        b.position.set(0, .4, 1.16);
        group.add(b);
    }
    if (has.has('eyes')) {
        parts.pupils = [];
        for (const x of [-.13, .13]) {
            group.add(mesh(new THREE.SphereGeometry(.09, 14, 10).scale(1, 1, .5), mat('#ffffff', true), x, .32, .96));
            const p = mesh(new THREE.SphereGeometry(.04, 10, 8).scale(1, 1, .5), mat('#15131c', true), x, .3, 1.0);
            p.userData.home = p.position.clone();
            group.add(p); parts.pupils.push(p);
        }
    }
    if (has.has('horn')) {
        const h = new THREE.Group();
        h.add(mesh(new THREE.ConeGeometry(.07, .2, 12, 1, true).rotateZ(Math.PI / 2), mat('#e8b84a'), .1, 0, 0));
        h.add(mesh(new THREE.SphereGeometry(.07, 12, 10), mat('#e0283a'), -.04, 0, 0));
        h.position.set(.62, .78, .86);
        group.add(h);
    }

    let t = 0;
    return {
        group, bag, faces, texs, look,
        repaint(nextLook) { this.look = nextLook = fullLook(nextLook); faces.forEach((c, i) => paintBagFace(c, nextLook, i)); texs.forEach(tx => { tx.needsUpdate = true; }); },
        // Little bits of life: dice swing with steering, flag flutters, googly eyes rattle.
        update(dt, speed = 0, steer = 0) {
            t += dt;
            if (parts.dice) parts.dice.rotation.z += ((-steer * .6 + Math.sin(t * 3) * .05 * Math.min(1, Math.abs(speed) / 4)) - parts.dice.rotation.z) * Math.min(1, dt * 6);
            if (parts.flag) parts.flag.rotation.y = Math.sin(t * (4 + Math.abs(speed) * .4)) * (.15 + Math.min(.5, Math.abs(speed) / 30));
            if (parts.pupils) for (const p of parts.pupils) { const j = Math.min(.025, Math.abs(speed) * .002); p.position.set(p.userData.home.x + Math.sin(t * 23 + p.id) * j, p.userData.home.y + Math.cos(t * 19 + p.id) * j, p.userData.home.z); }
            if (parts.halo) parts.halo.material.opacity = .35 + .15 * Math.sin(t * 2);
            if (parts.duck) parts.duck.rotation.z = Math.sin(t * 5) * Math.min(.25, Math.abs(speed) * .02);
        },
        dispose() {
            group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); } });
            texs.forEach(tx => tx.dispose());
            bag.material.forEach((m, i) => { if (i === 0 || i === 1 || i === 5) m.dispose(); });
        },
    };
}
