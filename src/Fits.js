// UNIHOP clothes: the catalogue (shared with the server: server/fits.json)
// and the 3D pieces a frog wears. Six slots, one item each: top, hat, eyes,
// neck, back, feet. Every piece is a few cheap primitives plus a small
// canvas pattern, built in the frog's body space (the body is a near-square
// block: faces ±.57, y -.54..0.6, centred at z -.275; the eyes sit on the
// top front; legs are the side flaps). Shoes ride on the leg meshes so they
// move with the hop and jiggle.
import * as THREE from 'three/webgpu';
import { toonMaterial } from './ToonStyle.js';
import FITS from '../server/fits.json';

export { FITS };
const BASE = Array.from({ length: 16 }, (_, i) => i);
export const SLOTS = Object.keys(FITS.slots);

export function itemInfo(id) {
    if (typeof id !== 'string') return null;
    const [type, pattern, c] = id.split('.');
    const t = FITS.types[type], color = Number(c);
    if (!t || !(pattern in t.patterns) || !(t.colors || BASE).includes(color)) return null;
    const pn = FITS.patternNames[pattern];
    return {
        id, type, pattern, color, slot: t.slot, line: t.line,
        price: t.price + t.patterns[pattern],
        name: t.name + (pn ? ` · ${pn}` : ''),
        colorName: FITS.colorNames[color], hex: FITS.colors[color],
    };
}
// Every item in the store, grouped: { slot: { type: [ids...] } }
export function catalogue() {
    const out = {};
    for (const [type, t] of Object.entries(FITS.types)) {
        const list = ((out[t.slot] ||= {})[type] = []);
        for (const p of Object.keys(t.patterns)) for (const c of t.colors || BASE) list.push(`${type}.${p}.${c}`);
    }
    return out;
}
export const itemCount = () => Object.values(catalogue()).reduce((n, types) => n + Object.values(types).reduce((m, l) => m + l.length, 0), 0);

// ---- materials + pattern textures (cached) --------------------------------------
const INK = '#15131c';
const matCache = new Map();
const M = (color, opts = {}) => {
    const key = `${color}|${opts.map?.uuid || ''}|${opts.basic ? 1 : 0}|${opts.side || 0}`;
    if (!matCache.has(key)) {
        const p = { color, ...(opts.map ? { map: opts.map } : {}), ...(opts.side ? { side: opts.side } : {}) };
        matCache.set(key, opts.basic ? new THREE.MeshBasicNodeMaterial(p) : toonMaterial(p));
    }
    return matCache.get(key);
};
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const contrast = (hex) => { const c = new THREE.Color(hex); return c.r * .3 + c.g * .59 + c.b * .11 > .55 ? INK : '#ffffff'; };
const texCache = new Map();
function canvasTex(key, w, h, draw, repeat) {
    if (texCache.has(key)) return texCache.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    texCache.set(key, t);
    return t;
}

// Graphic prints for the UH tee line (drawn, not emoji).
const PRINTS = {
    'uh-frog': (g, s, fg) => { g.fillStyle = '#58c25a'; g.beginPath(); g.arc(0, 4, s * .42, 0, 7); g.fill(); for (const x of [-.2, .2]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x * s, -s * .22, s * .16, 0, 7); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc(x * s, -s * .2, s * .07, 0, 7); g.fill(); } g.strokeStyle = INK; g.lineWidth = s * .06; g.beginPath(); g.arc(0, s * .05, s * .22, .2, Math.PI - .2); g.stroke(); },
    'uh-fly': (g, s) => { g.fillStyle = '#d8f1ff'; for (const x of [-1, 1]) { g.beginPath(); g.ellipse(x * s * .25, -s * .15, s * .25, s * .16, x * .5, 0, 7); g.fill(); } g.fillStyle = INK; g.beginPath(); g.ellipse(0, s * .08, s * .14, s * .3, 0, 0, 7); g.fill(); g.fillStyle = '#e0283a'; g.beginPath(); g.arc(-s * .07, -s * .15, s * .06, 0, 7); g.arc(s * .07, -s * .15, s * .06, 0, 7); g.fill(); },
    'uh-pizza': (g, s) => { g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(-s * .4, -s * .35); g.quadraticCurveTo(0, -s * .5, s * .4, -s * .35); g.lineTo(0, s * .45); g.closePath(); g.fill(); g.fillStyle = '#c9893f'; g.fillRect(-s * .4, -s * .42, s * .8, s * .1); g.fillStyle = '#e0283a'; for (const [x, y] of [[-.15, -.15], [.12, -.18], [0, .1]]) { g.beginPath(); g.arc(x * s, y * s, s * .07, 0, 7); g.fill(); } },
    'uh-ribbit': (g, s, fg) => { g.fillStyle = fg; g.font = `900 ${s * .42}px "Arial Black", Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RIBBIT', 0, 0); },
    'uh-star': (g, s) => { g.fillStyle = '#ffd23f'; g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? s * .2 : s * .45, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = s * .04; g.stroke(); },
};

// The wrap texture for tops: u runs round the body (0 = back centre,
// .5 = front centre), v bottom to top.
function topTexture(type, pattern, hex) {
    return canvasTex(`top|${type}|${pattern}|${hex}`, 512, 128, (g, w, h) => {
        const fg = contrast(hex), dk = shade(hex, .78);
        g.fillStyle = hex; g.fillRect(0, 0, w, h);
        if (pattern === 'stripe') { g.fillStyle = fg === INK ? '#2a3a6e' : '#f6f0e4'; for (let y = 6; y < h; y += 22) g.fillRect(0, y, w, 9); }
        if (pattern === 'ringer' || type === 'polo' || type === 'jersey') { g.fillStyle = fg === INK ? INK : '#f6f0e4'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 8, w, 8); }
        if (pattern === 'pocket') { g.fillStyle = dk; g.fillRect(w * .5 + 28, h * .52, 34, 30); g.strokeStyle = shade(hex, .6); g.lineWidth = 2; g.strokeRect(w * .5 + 28, h * .52, 34, 30); }
        if (pattern === 'rib' || type === 'heat') { g.fillStyle = 'rgba(0,0,0,.08)'; for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 3, h); }
        if (pattern === 'twotone') { g.fillStyle = dk; g.fillRect(0, h * .55, w, h); }
        if (pattern === 'check' || type === 'flannel') {
            const a = shade(hex, .55);
            g.globalAlpha = .45; g.fillStyle = a; for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 14, h); for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 14);
            g.globalAlpha = .5; g.fillStyle = '#f6f0e4'; for (let x = 22; x < w; x += 32) g.fillRect(x, 0, 2, h); g.globalAlpha = 1;
        }
        if (type === 'puffer') { g.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 14; y < h; y += 24) g.fillRect(0, y, w, 4); g.fillStyle = 'rgba(255,255,255,.18)'; for (let y = 4; y < h; y += 24) g.fillRect(0, y, w, 6); g.fillStyle = '#cfd6dd'; g.fillRect(w * .5 - 2, 0, 4, h); }
        if (type === 'aloha') { for (let i = 0; i < 46; i++) { const x = (i * 97) % w, y = (i * 53) % h, c = ['#ffd23f', '#ff8fc4', '#f6f0e4', '#2ecc71'][i % 4]; g.fillStyle = c; for (let k = 0; k < 5; k++) { const a = k * 1.256; g.beginPath(); g.arc(x + Math.cos(a) * 6, y + Math.sin(a) * 6, 5, 0, 7); g.fill(); } g.fillStyle = INK; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill(); } }
        if (type === 'blazer') { // lapels + shirt V + buttons at the front
            g.fillStyle = '#f6f0e4'; g.beginPath(); g.moveTo(w * .5 - 30, h); g.lineTo(w * .5, h * .25); g.lineTo(w * .5 + 30, h); g.fill();
            g.fillStyle = dk; g.beginPath(); g.moveTo(w * .5 - 44, h); g.lineTo(w * .5 - 12, h * .2); g.lineTo(w * .5 - 30, h); g.fill(); g.beginPath(); g.moveTo(w * .5 + 44, h); g.lineTo(w * .5 + 12, h * .2); g.lineTo(w * .5 + 30, h); g.fill();
            g.fillStyle = INK; for (const y of [.35, .65]) { g.beginPath(); g.arc(w * .5 + 40, h * y, 4, 0, 7); g.fill(); }
        }
        if (type === 'hoodie') { g.fillStyle = dk; g.fillRect(w * .5 - 56, h * .1, 112, 40); /* pouch */ if (pattern === 'logo') { g.fillStyle = fg; g.font = '900 26px "Arial Black", Arial'; g.textAlign = 'center'; g.fillText('UNIHOP', w * .5, h * .72); } }
        if (type === 'jersey') { g.fillStyle = fg; g.font = '900 64px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; const n = pattern === 'num99' ? '99' : '01'; g.fillText(n, 44, h * .5); g.fillText(n, w - 44, h * .5); g.font = '900 22px "Arial Black", Arial'; g.fillText('POND', w * .5, h * .62); }
        if (PRINTS[pattern]) { g.save(); g.translate(w * .5, h * .6); PRINTS[pattern](g, 52, fg); g.restore(); g.save(); g.translate(48, h * .45); PRINTS[pattern](g, 40, fg); g.restore(); }
        // a faint UH tag on the back collar of every tee
        if (type === 'tee') { g.fillStyle = 'rgba(232,32,42,.9)'; g.fillRect(4, h - 26, 26, 14); }
    });
}
function smallPattern(pattern, hex) {
    return canvasTex(`p|${pattern}|${hex}`, 128, 128, (g, w, h) => {
        const fg = contrast(hex);
        g.fillStyle = hex; g.fillRect(0, 0, w, h);
        if (pattern === 'stripe') { g.fillStyle = fg === INK ? '#f6f0e4' : '#f6f0e4'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 14); }
        if (pattern === 'check') { g.globalAlpha = .4; g.fillStyle = shade(hex, .5); for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 14, h); for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 14); g.globalAlpha = 1; }
        if (pattern === 'dots') { g.fillStyle = fg === INK ? '#ff5a8a' : '#ffffff'; for (let x = 12; x < w; x += 32) for (let y = 12; y < h; y += 32) { g.beginPath(); g.arc(x + (y % 64 ? 16 : 0), y, 7, 0, 7); g.fill(); } }
        if (pattern === 'paisley') { g.fillStyle = '#f6f0e4'; for (let i = 0; i < 10; i++) { const x = (i * 41) % w, y = (i * 67) % h; g.beginPath(); g.ellipse(x, y, 9, 5, i, 0, 7); g.fill(); g.beginPath(); g.arc(x + 9, y - 3, 3, 0, 7); g.fill(); } }
        if (pattern === 'twotone') { g.fillStyle = '#f6f0e4'; g.fillRect(0, 0, w / 2, h); }
        if (pattern === 'logo') { g.fillStyle = '#e8202a'; g.fillRect(w / 2 - 26, h / 2 - 26, 52, 52); g.fillStyle = '#fff'; g.font = '900 18px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('UNI', w / 2, h / 2 - 9); g.fillText('HOP', w / 2, h / 2 + 11); }
    });
}

// ---- geometry helpers ---------------------------------------------------------------
const BODY = { cz: -.275 };
// A rounded-square tube round the body. topAt(x, z) gives the top edge height
// so tops can dip under the frog's mouth at the front.
function wrapTube(hw, r, y0, topAt, segs = 6) {
    const pts = [], e = hw - r;
    // back centre -> back-left corner -> left side -> front-left -> front centre -> ... -> back centre
    pts.push([0, -hw]);
    for (let i = 0; i <= segs; i++) { const a = -Math.PI / 2 - i / segs * Math.PI / 2; pts.push([-e + Math.cos(a) * r, -e + Math.sin(a) * r]); }
    for (let i = 0; i <= segs; i++) { const a = Math.PI - i / segs * Math.PI / 2; pts.push([-e + Math.cos(a) * r, e + Math.sin(a) * r]); }
    pts.push([0, hw]);
    for (let i = 0; i <= segs; i++) { const a = Math.PI / 2 - i / segs * Math.PI / 2; pts.push([e + Math.cos(a) * r, e + Math.sin(a) * r]); }
    for (let i = 0; i <= segs; i++) { const a = -i / segs * Math.PI / 2; pts.push([e + Math.cos(a) * r, -e + Math.sin(a) * r]); }
    pts.push([0, -hw]);
    let total = 0; const len = [0];
    for (let i = 1; i < pts.length; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); len.push(total); }
    let ymax = y0; for (const [x, z] of pts) ymax = Math.max(ymax, topAt(x, z));
    const pos = [], uv = [], nor = [], idx = [];
    pts.forEach(([x, z], i) => {
        const yt = topAt(x, z), u = len[i] / total;
        const nx = Math.abs(x) > e - 1e-4 ? Math.sign(x) * (Math.abs(x) - e) : 0, nz = Math.abs(z) > e - 1e-4 ? Math.sign(z) * (Math.abs(z) - e) : 0;
        const nl = Math.hypot(nx, nz) || 1;
        pos.push(x, y0, z + BODY.cz, x, yt, z + BODY.cz);
        uv.push(u, 0, u, (yt - y0) / (ymax - y0));
        nor.push(nx / nl, 0, nz / nl, nx / nl, 0, nz / nl);
        if (i > 0) { const a = (i - 1) * 2, b = i * 2; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Top edge: high at the back and sides, dipping under the mouth at the front.
const shirtTop = (hi, lo) => (x, z) => hi + (lo - hi) * smooth(.3, .52, z) * (1 - smooth(.3, .5, Math.abs(x)));
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; return o; };
function starShape(r1, r2) { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? r2 : r1, a = Math.PI / 2 + i * Math.PI / 5; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); return s; }
function heartShape(k) { const s = new THREE.Shape(); s.moveTo(0, -k); s.bezierCurveTo(-k * 1.6, -k * .1, -k * .8, k * 1.2, 0, k * .45); s.bezierCurveTo(k * .8, k * 1.2, k * 1.6, -k * .1, 0, -k); return s; }

// Eyes: centres of the two big eyes in body space.
const EYES = [[-.215, .71, .3], [.215, .71, .3]];
const HAT = { x: 0, y: .6, z: -.4 };

// ---- the pieces ---------------------------------------------------------------------
// Returns { group, onLegs?: [left, right] groups in body space, update?(dt, t) }.
export function buildPiece(id) {
    const it = itemInfo(id);
    if (!it) return null;
    const hex = it.hex, g = new THREE.Group(); g.name = `fit:${id}`;
    const dk = shade(hex, .75);
    const T = it.type;
    let update = null, onLegs = null;

    if (it.slot === 'top') {
        const puffy = T === 'puffer' ? .05 : T === 'blazer' || T === 'hoodie' || T === 'flannel' ? .025 : 0;
        const geo = wrapTube(.6 + puffy, .14 + puffy, -.5, shirtTop(T === 'heat' ? .45 : .32, -.08));
        g.add(mesh(geo, M('#ffffff', { map: topTexture(T, it.pattern, hex), side: THREE.DoubleSide })));
        if (T === 'hoodie') {
            g.add(mesh(new THREE.SphereGeometry(.42, 18, 10).scale(1.25, .5, .55), M(dk), 0, .34, -.88)); // hood
            for (const x of [-.12, .12]) g.add(mesh(new THREE.CylinderGeometry(.018, .018, .26, 5), M('#f6f0e4'), x, -.2, .33));
        }
        if (T === 'polo' || T === 'blazer' || T === 'flannel' || T === 'aloha') { // collar under the mouth
            const col = T === 'blazer' ? '#f6f0e4' : T === 'polo' ? contrast(hex) === INK ? INK : '#f6f0e4' : dk;
            for (const s of [-1, 1]) { const c = mesh(new THREE.BoxGeometry(.24, .03, .16), M(col), s * .15, -.07, .36); c.rotation.set(-.3, 0, s * -.35); g.add(c); }
        }
        if (T === 'puffer') g.add(mesh(new THREE.TorusGeometry(.55, .06, 6, 28).scale(1.05, 1, 1.05).rotateX(Math.PI / 2), M(dk), 0, -.06, BODY.cz));
    }

    else if (it.slot === 'hat') {
        const P = (geo, m, x = 0, y = 0, z = 0) => g.add(mesh(geo, m, HAT.x + x, HAT.y + y, HAT.z + z));
        const pat = it.pattern !== 'plain' ? smallPattern(it.pattern, hex) : null;
        const main = pat ? M('#ffffff', { map: pat }) : M(hex);
        const dome = (r, sy) => new THREE.SphereGeometry(r, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, sy, 1);
        if (T === 'cap') { P(dome(.42, .7), main); const b = new THREE.CylinderGeometry(.42, .42, .035, 22, 1, false, Math.PI * .5, Math.PI).scale(1, 1, 1.1); P(b, M(it.pattern === 'twotone' ? '#f6f0e4' : dk), 0, .02, -.12); P(new THREE.SphereGeometry(.05, 8, 6), M(dk), 0, .3, 0); } // worn backwards (the eyes are in front)
        if (T === 'beanie') { P(dome(.44, .95), main); P(new THREE.CylinderGeometry(.45, .46, .12, 22), M(dk), 0, .05, 0); P(new THREE.SphereGeometry(.1, 10, 8), M('#f6f0e4'), 0, .45, 0); }
        if (T === 'bucket') { P(new THREE.CylinderGeometry(.32, .38, .28, 22), main, 0, .14, 0); P(new THREE.CylinderGeometry(.56, .56, .03, 26), main, 0, .02, 0); }
        if (T === 'sunhat') { P(new THREE.CylinderGeometry(.68, .68, .03, 28), M('#e8c77a'), 0, .03, 0); P(dome(.34, .8), M('#e8c77a')); P(new THREE.CylinderGeometry(.345, .345, .07, 22), M(hex), 0, .06, 0); }
        if (T === 'beret') { const b = mesh(new THREE.SphereGeometry(.46, 20, 10).scale(1, .28, 1), main, HAT.x + .05, HAT.y + .08, HAT.z); b.rotation.z = -.2; g.add(b); P(new THREE.CylinderGeometry(.02, .02, .08, 5), M(dk), 0, .2, 0); }
        if (T === 'party') { const c = new THREE.ConeGeometry(.22, .56, 18); P(c, M('#ffffff', { map: smallPattern('dots', hex) }), 0, .3, 0); P(new THREE.SphereGeometry(.07, 10, 8), M('#ffd23f'), 0, .6, 0); }
        if (T === 'cowboy') { P(new THREE.CylinderGeometry(.66, .66, .04, 26).scale(1, 1, .8), M(hex), 0, .03, 0); P(new THREE.CylinderGeometry(.3, .34, .34, 18), M(hex), 0, .2, 0); P(new THREE.CylinderGeometry(.345, .345, .06, 18), M(dk), 0, .07, 0); }
        if (T === 'chef') { P(new THREE.CylinderGeometry(.32, .3, .34, 20), M('#ffffff'), 0, .17, 0); P(new THREE.SphereGeometry(.4, 18, 10).scale(1, .55, 1), M('#ffffff'), 0, .4, 0); }
        if (T === 'crown') {
            const gold = M(hex);
            P(new THREE.CylinderGeometry(.32, .3, .18, 20, 1, true), M(hex, { side: THREE.DoubleSide }), 0, .09, 0);
            for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; P(new THREE.ConeGeometry(.07, .2, 6), gold, Math.cos(a) * .3, .28, Math.sin(a) * .3); P(new THREE.SphereGeometry(.035, 6, 6), M(['#e8202a', '#3d9bf5', '#2ecc71'][i % 3], { basic: true }), Math.cos(a) * .31, .1, Math.sin(a) * .31); }
        }
    }

    else if (it.slot === 'eyes') {
        const frame = M(T === 'goggles' ? hex : hex), lens = (c, o = .55) => new THREE.MeshBasicNodeMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
        for (const [x, y] of EYES) {
            const z = .47;
            if (T === 'round') g.add(mesh(new THREE.TorusGeometry(.2, .025, 6, 24), frame, x, y, z));
            if (T === 'shades') { g.add(mesh(new THREE.BoxGeometry(.38, .25, .04), M('#15131c'), x, y, z)); g.add(mesh(new THREE.BoxGeometry(.4, .04, .05), frame, x, y + .13, z)); }
            if (T === 'starglass') { const s = mesh(new THREE.ExtrudeGeometry(starShape(.25, .12), { depth: .03, bevelEnabled: false }), frame, x, y, z); g.add(s); g.add(mesh(new THREE.ShapeGeometry(starShape(.18, .08)), lens('#7c5cd6'), x, y, z + .035)); }
            if (T === 'heartglass') { g.add(mesh(new THREE.ExtrudeGeometry(heartShape(.18), { depth: .03, bevelEnabled: false }), frame, x, y, z)); g.add(mesh(new THREE.ShapeGeometry(heartShape(.13)), lens('#ff5a8a'), x, y, z + .035)); }
            if (T === 'goggles') { const c = mesh(new THREE.CylinderGeometry(.19, .19, .08, 20).rotateX(Math.PI / 2), frame, x, y, z); g.add(c); g.add(mesh(new THREE.CircleGeometry(.15, 18), lens('#9fe3ff', .6), x, y, z + .045)); }
            if (T === 'monocle' && x > 0) { g.add(mesh(new THREE.TorusGeometry(.2, .022, 6, 24), frame, x, y, z)); g.add(mesh(new THREE.CircleGeometry(.18, 18), lens('#e8f6ff', .3), x, y, z)); g.add(mesh(new THREE.CylinderGeometry(.008, .008, .5, 4), frame, x + .19, y - .28, z - .02)); }
        }
        if (T !== 'monocle') {
            g.add(mesh(new THREE.BoxGeometry(.1, .03, .03), frame, 0, .74, .47)); // bridge
            for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(.03, .03, .4), T === 'goggles' ? M(dk) : frame, s * .42, .72, .28)); // arms
        }
    }

    else if (it.slot === 'neck') {
        const pat = it.pattern !== 'plain' ? smallPattern(it.pattern, hex) : null;
        const main = pat ? M('#ffffff', { map: pat }) : M(hex);
        if (T === 'scarf') {
            g.add(mesh(wrapTube(.63, .18, -.24, () => -.06), pat ? M('#ffffff', { map: pat, side: THREE.DoubleSide }) : M(hex, { side: THREE.DoubleSide })));
            const tail = mesh(new THREE.BoxGeometry(.16, .42, .05), main, .2, -.36, .38); tail.rotation.z = .12; g.add(tail);
        }
        if (T === 'bowtie') {
            for (const s of [-1, 1]) { const w = mesh(new THREE.ConeGeometry(.09, .16, 4).rotateZ(s * Math.PI / 2), main, s * .08, -.14, .34); w.scale.set(1, 1, .4); g.add(w); }
            g.add(mesh(new THREE.SphereGeometry(.04, 8, 6), M(dk), 0, -.14, .35));
        }
        if (T === 'chain') { const c = mesh(new THREE.TorusGeometry(.3, .022, 6, 28, Math.PI), M(hex), 0, -.08, .33); c.rotation.z = Math.PI; g.add(c); g.add(mesh(new THREE.CylinderGeometry(.09, .09, .03, 16).rotateX(Math.PI / 2), M(hex), 0, -.42, .35)); g.add(mesh(new THREE.TorusGeometry(.05, .012, 4, 12), M('#15131c'), 0, -.42, .37)); }
        if (T === 'bandana') { const sh = new THREE.Shape([new THREE.Vector2(-.36, 0), new THREE.Vector2(.36, 0), new THREE.Vector2(0, -.36)]); g.add(mesh(new THREE.ShapeGeometry(sh), M('#ffffff', { map: smallPattern('paisley', hex), side: THREE.DoubleSide }), 0, -.08, .33)); }
        if (T === 'lei') { for (let i = 0; i <= 12; i++) { const a = Math.PI * (i / 12), x = Math.cos(a) * .55, z = .3 - Math.sin(a) * .0 + (Math.abs(x) > .5 ? -.25 : 0); g.add(mesh(new THREE.SphereGeometry(.07, 8, 6), M(['#ff5a8a', '#ffd23f', '#f6f0e4', hex][i % 4]), x * .9, -.12 - Math.sin(a) * .1, Math.abs(x) > .45 ? .12 : .34)); } }
        if (T === 'lanyard') {
            for (const s of [-1, 1]) { const st = mesh(new THREE.BoxGeometry(.04, .4, .02), M(hex), s * .12, -.2, .34); st.rotation.z = s * .3; g.add(st); }
            const card = canvasTex('crew-card', 64, 80, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#23b5a5'; c.fillRect(0, 0, w, 22); c.fillStyle = '#fff'; c.font = '900 13px Arial'; c.textAlign = 'center'; c.fillText('HopEats', w / 2, 16); c.fillStyle = '#58c25a'; c.beginPath(); c.arc(w / 2, 46, 14, 0, 7); c.fill(); c.fillStyle = INK; c.font = '900 12px Arial'; c.fillText('CREW', w / 2, 74); });
            g.add(mesh(new THREE.PlaneGeometry(.18, .22), M('#ffffff', { map: card, basic: true }), 0, -.44, .35));
        }
    }

    else if (it.slot === 'back') {
        if (T === 'backpack') {
            g.add(mesh(new THREE.BoxGeometry(.72, .6, .3), M(hex), 0, .28, -1.0));
            g.add(mesh(new THREE.BoxGeometry(.5, .26, .08), M(dk), 0, .16, -1.18));
            g.add(mesh(new THREE.BoxGeometry(.1, .1, .02), M('#e8202a'), .18, .44, -1.16));
            for (const x of [-.24, .24]) g.add(mesh(new THREE.BoxGeometry(.08, .04, 1.2), M(dk), x, .61, -.3)); // straps over the top
        }
        if (T === 'cape') {
            const c = mesh(new THREE.PlaneGeometry(1.15, 1.25, 1, 6).translate(0, -.62, 0), M(hex, { side: THREE.DoubleSide }), 0, .58, -.88);
            c.rotation.x = .28; g.add(c);
            g.add(mesh(new THREE.BoxGeometry(1.2, .06, .1), M(dk), 0, .58, -.86));
            update = (dt, t, speed) => { c.rotation.x = .28 + Math.min(.9, speed * .05) + Math.sin(t * 4) * .05; };
        }
        if (T === 'wings') {
            const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(.3, .5, .9, .55, .95, .2); sh.bezierCurveTo(.8, -.1, .4, -.25, 0, 0);
            const wings = [];
            for (const s of [-1, 1]) { const w = mesh(new THREE.ShapeGeometry(sh), M(hex, { side: THREE.DoubleSide, basic: false }), s * .18, .35, -.9); w.scale.x = s; w.rotation.y = s * -.6; g.add(w); wings.push([w, s]); }
            update = (dt, t) => { for (const [w, s] of wings) w.rotation.y = s * (-.6 - Math.sin(t * 9) * .25); };
        }
        if (T === 'shell') {
            const tex = canvasTex(`shell|${hex}`, 128, 128, (c, w, h) => { c.fillStyle = hex; c.fillRect(0, 0, w, h); c.strokeStyle = shade(hex, .6); c.lineWidth = 4; for (let y = 0; y < h; y += 32) for (let x = (y / 32 % 2) * 16; x < w; x += 32) { c.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; c.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14); } c.closePath(); c.stroke(); } });
            g.add(mesh(new THREE.SphereGeometry(.62, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .45, 1).rotateX(-Math.PI / 2), M('#ffffff', { map: tex }), 0, .12, -.86));
        }
        if (T === 'jetpack') {
            for (const x of [-.18, .18]) {
                g.add(mesh(new THREE.CylinderGeometry(.14, .14, .6, 14), M(hex), x, .26, -1.02));
                g.add(mesh(new THREE.SphereGeometry(.14, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M('#e8202a'), x, .56, -1.02));
                g.add(mesh(new THREE.CylinderGeometry(.08, .12, .1, 12), M('#3b3548'), x, -.08, -1.02));
            }
            const flames = [-.18, .18].map(x => { const f = mesh(new THREE.ConeGeometry(.08, .3, 10).rotateX(Math.PI), M('#ffb02e', { basic: true }), x, -.28, -1.02); g.add(f); return f; });
            update = (dt, t) => { for (const f of flames) f.scale.y = .7 + Math.random() * .6; };
        }
    }

    else if (it.slot === 'feet') {
        onLegs = [-1, 1].map(s => {
            const shoe = new THREE.Group(), x = s * .72, y = -.56, z = -.25;
            const H = T === 'boots' ? .46 : T === 'hightops' ? .34 : .2;
            if (T === 'flippers') {
                const sh = new THREE.Shape([new THREE.Vector2(-.18, 0), new THREE.Vector2(.18, 0), new THREE.Vector2(.3, .75), new THREE.Vector2(-.3, .75)]);
                const f = mesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), M(hex, { side: THREE.DoubleSide }), 0, -.04, -.25); shoe.add(f);
                shoe.add(mesh(new THREE.BoxGeometry(.4, .14, .4), M(hex), 0, .03, 0));
            } else if (T === 'slides') {
                shoe.add(mesh(new THREE.BoxGeometry(.42, .06, .82), M('#f6f0e4'), 0, -.04, 0));
                shoe.add(mesh(new THREE.BoxGeometry(.44, .1, .24), M(hex), 0, .04, .12));
            } else {
                shoe.add(mesh(new THREE.BoxGeometry(.42, .07, .84), M(T === 'boots' ? dk : '#f6f0e4'), 0, -.03, .02)); // sole
                shoe.add(mesh(new THREE.BoxGeometry(.4, H, .78), M(hex), 0, H / 2, 0));
                if (it.pattern === 'twotone') shoe.add(mesh(new THREE.BoxGeometry(.405, .08, .5), M('#f6f0e4'), 0, H * .55, .05));
                if (T !== 'boots') for (let k = 0; k < 3; k++) shoe.add(mesh(new THREE.BoxGeometry(.2, .02, .03), M('#f6f0e4'), 0, H + .005, .1 + k * .1));
            }
            shoe.position.set(x, y, z);
            return shoe;
        });
    }
    g.traverse(o => { if (o.isMesh) o.raycast = () => {}; });
    return { id, slot: it.slot, group: g, onLegs, update };
}
