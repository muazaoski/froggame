// Frog riders for the traffic bikes (kapchai, the roti man), made from the
// game's own frog model. The model's parts are merged into two geometries
// and drawn instanced: the skin (body, legs, mouth: tinted per rider) and
// the eyes (white and black, never tinted). Every rider in a traffic
// system costs two draw calls in total, not ten per frog.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Frog } from './Frog.js';
import { toonMaterial } from './ToonStyle.js';

// Same colours as the frogs walking about town.
export const RIDER_COLORS = [0x4caf50, 0x8bc34a, 0x2e9a52, 0xffb74d, 0xff8a65, 0xba68c8, 0x4fc3f7, 0xf06292, 0xffd54f, 0x7986cb, 0xa1887f, 0x26a69a];

// Where the frog sits on a bike, in the bike's frame (+z forward): on the
// seat (top ~1.06 m), leaning into the bars. Full size, like your own frog.
const SEAT = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 1.67, -.25),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, 0, 0)),
    new THREE.Vector3(1, 1, 1));
// The mat rempit "Superman": lying flat along the seat, chin over the bars.
export const SUPERMAN = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 1.36, -.5),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(1.25, 0, 0)),
    new THREE.Vector3(1, 1, 1));
// The bike's handlebar grips (bike frame; TrafficSystem's kapchaiParts draws the bar there).
export const GRIPS = { x: .34, y: 1.25, z: .36 };

// Swing a back leg forward from the hip so its foot lands on the grip on
// its side (rotate about x through the hip, scale a little to reach).
function legOnGrip(g, side) {
    g.computeBoundingBox();
    const box = g.boundingBox, p = g.attributes.position;
    const hip = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y - .09, box.min.z + .12);
    let foot = null; // the toe: the vertex furthest forward
    for (let i = 0; i < p.count; i++) if (!foot || p.getZ(i) > foot.z) foot = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    // the grip in the frog's own (rider) space
    const grip = new THREE.Vector3(side * GRIPS.x, GRIPS.y, GRIPS.z).applyMatrix4(SEAT.clone().invert());
    const cur = Math.atan2(foot.y - hip.y, foot.z - hip.z), want = Math.atan2(grip.y - hip.y, grip.z - hip.z);
    const k = Math.hypot(grip.y - hip.y, grip.z - hip.z) / Math.hypot(foot.y - hip.y, foot.z - hip.z);
    const m = new THREE.Matrix4().makeTranslation(-hip.x, -hip.y, -hip.z)
        .premultiply(new THREE.Matrix4().makeRotationX(cur - want))
        .premultiply(new THREE.Matrix4().makeScale(1, k, k))
        .premultiply(new THREE.Matrix4().makeTranslation(hip.x + (grip.x - foot.x) * .8, hip.y, hip.z));
    g.applyMatrix4(m);
}

// Helmets: blocky (to match the blocky frog), around the eyes, in six
// styles. Each style is a shell (main colour) plus an accent (second
// colour): a racing stripe, a flip-up visor, a peak and chin straps,
// a motocross peak and chin guard, goggles, or cat ears. In the frog
// model's own space; the eyes always look out of the front.
export const HELMET_STYLES = ['open', 'visor', 'cap', 'moto', 'goggles', 'ears'];
export const HELMET_COLORS = [0xffffff, 0xd94848, 0x222b4a, 0xf2c14e, 0x2f6fd0, 0xff8ac0, 0x1b1b1f, 0x2fa36b, 0xff8a3d, 0x8e44ad];
const ACCENT_COLORS = [0xffffff, 0x1b1b1f, 0xf2c14e, 0xd94848, 0x2f6fd0, 0x2a3550, 0xff8ac0, 0x34c3a0];
const pick = list => list[Math.floor(Math.random() * list.length)];
export function randomHelmet() {
    const color = pick(HELMET_COLORS);
    let accent = pick(ACCENT_COLORS);
    if (accent === color) accent = color === 0x1b1b1f ? 0xffffff : 0x1b1b1f;
    return { style: Math.floor(Math.random() * HELMET_STYLES.length), color, accent };
}

const X = .63, Y0 = .44, Y1 = 1.06, Z0 = -.62, Z1 = .56, T = .08;
const plate = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const tilted = (cx, cy, cz, sx, sy, sz, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(sx, sy, sz)
    .applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz))).translate(cx, cy, cz);
// the full box: top, sides, back and a front frame around the eyes
const boxShell = () => [
    plate(-X, X, Y1 - T, Y1, Z0, Z1), plate(-X, -X + T, Y0, Y1, Z0, Z1), plate(X - T, X, Y0, Y1, Z0, Z1), plate(-X, X, Y0, Y1, Z0, Z0 + T),
    plate(-X, X, .92, Y1, Z1 - T, Z1), plate(-X, X, Y0, .52, Z1 - T, Z1), plate(-.03, .03, .52, .92, Z1 - T, Z1),
];
// a shallow cap: top, and sides and back that stop above the eyes
const capShell = () => [plate(-X, X, Y1 - T, Y1, Z0, Z1), plate(-X, -X + T, .8, Y1, Z0, Z1), plate(X - T, X, .8, Y1, Z0, Z1), plate(-X, X, .8, Y1, Z0, Z0 + T)];
function styleParts(style) {
    switch (style) {
        case 'open': return { shell: boxShell(), accent: [plate(-.13, .13, Y1, Y1 + .03, Z0, Z1 + .01)] };
        case 'visor': return { shell: boxShell(), accent: [tilted(0, 1.1, .68, 1.28, .08, .5, -.42), plate(-X - .01, -X + .03, .86, 1.0, .5, .62), plate(X - .03, X + .01, .86, 1.0, .5, .62)] };               // flipped up, tinted
        case 'cap': return { shell: capShell(), accent: [tilted(0, .87, .72, .86, .05, .34, .12), plate(-X - .01, -X + .02, Y0 - .04, .82, .02, .1), plate(X - .02, X + .01, Y0 - .04, .82, .02, .1), plate(-X, X, Y0 - .06, Y0 - .02, .02, .1)] };
        case 'moto': return { shell: [...boxShell(), plate(-.3, .3, Y0, .6, Z1, Z1 + .22)], accent: [tilted(0, 1.09, .82, .98, .05, .6, .16), plate(-X - .01, -X + .02, .62, .72, Z0, Z1), plate(X - .02, X + .01, .62, .72, Z0, Z1)] };
        case 'goggles': return { shell: capShell(), accent: [
            plate(-.5, .5, .9, .95, Z1 - .04, Z1 + .02), plate(-.5, .5, .5, .55, Z1 - .04, Z1 + .02), plate(-.5, -.45, .5, .95, Z1 - .04, Z1 + .02), plate(.45, .5, .5, .95, Z1 - .04, Z1 + .02),
            plate(-X - .01, -X + .02, .68, .76, Z0, Z1), plate(X - .02, X + .01, .68, .76, Z0, Z1), plate(-X, X, .68, .76, Z0 - .02, Z0 + .01)] };
        case 'ears': return { shell: boxShell(), accent: [tilted(-.36, 1.1, -.12, .26, .26, .1, 0, 0, Math.PI / 4), tilted(.36, 1.1, -.12, .26, .26, .1, 0, 0, Math.PI / 4)] };
    }
}
let helmetGeos = null, helmetMat = null;
const helmetMats = new Map(), centeredGeos = new Map();
export function helmetGeometries() {
    return helmetGeos ||= HELMET_STYLES.map(name => { const p = styleParts(name); return { shell: mergeGeometries(p.shell), accent: mergeGeometries(p.accent) }; });
}
const matFor = color => { if (!helmetMats.has(color)) helmetMats.set(color, toonMaterial({ color })); return helmetMats.get(color); };
// One helmet (worn by a frog who got off, or flying at you): a group of shell + accent.
// `centered` puts its middle at the origin, so it spins about its middle in the air.
export function makeHelmet(h, centered = false) {
    let { shell, accent } = helmetGeometries()[h.style];
    if (centered) {
        if (!centeredGeos.has(h.style)) {
            shell.computeBoundingBox(); const c = shell.boundingBox.getCenter(new THREE.Vector3()).negate();
            centeredGeos.set(h.style, { shell: shell.clone().translate(c.x, c.y, c.z), accent: accent.clone().translate(c.x, c.y, c.z) });
        }
        ({ shell, accent } = centeredGeos.get(h.style));
    }
    const group = new THREE.Group(); group.name = 'Helmet'; group.userData.helmet = h;
    for (const [geo, color] of [[shell, h.color], [accent, h.accent]]) {
        const mesh = new THREE.Mesh(geo, matFor(color)); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    }
    return group;
}

let geometries = null, material = null;
function riderGeometries() {
    if (geometries) return geometries;
    const src = Frog.modelGeometry;
    if (!src) return null;
    const model = src.clone(); model.updateMatrixWorld(true);
    const skin = [], eyes = [], color = new THREE.Color();
    model.traverse((child) => {
        if (!child.isMesh) return;
        const name = child.name.toLowerCase();
        const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
        for (const key of Object.keys(g.attributes)) if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
        g.applyMatrix4(child.matrixWorld);
        // hands (well, back feet) on the handlebars
        if (name.includes('leftleg') || name.includes('rightleg')) { g.computeBoundingBox(); legOnGrip(g, g.boundingBox.min.x + g.boundingBox.max.x > 0 ? 1 : -1); }
        let list = skin;
        if (name.includes('pupil')) { color.setHex(0x111111); list = eyes; }
        else if (name.includes('eye')) { color.setHex(0xffffff); list = eyes; }
        else if (name.includes('mouth')) color.setScalar(.55);   // darker than the skin
        else color.setHex(0xffffff);                              // tinted by the instance colour
        const n = g.attributes.position.count, cols = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { cols[i * 3] = color.r; cols[i * 3 + 1] = color.g; cols[i * 3 + 2] = color.b; }
        g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        list.push(g);
    });
    geometries = { skin: mergeGeometries(skin), eyes: mergeGeometries(eyes) };
    material = toonMaterial({ vertexColors: true });
    return geometries;
}

// One per traffic system: a rider slot for every vehicle slot.
export class RiderInstances {
    constructor(scene, capacity) {
        this.scene = scene; this.capacity = capacity;
        this.ready = false; this.shown = new Set(); this.dirty = false;
        this.m = new THREE.Matrix4(); this.c = new THREE.Color(); this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    }
    // The frog model loads asynchronously: build once it's there.
    ensure() {
        if (this.ready) return true;
        const g = riderGeometries();
        if (!g) return false;
        helmetMat ||= toonMaterial({ color: 0xffffff });
        const make = (geo, mat, name) => {
            const mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
            mesh.name = name;
            mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            for (let i = 0; i < this.capacity; i++) mesh.setMatrixAt(i, this.zero);
            mesh.setColorAt(0, this.c.setHex(0xffffff)); // per-instance colour from the start (see warmUpGPU)
            this.scene.add(mesh);
            return mesh;
        };
        this.skin = make(g.skin, material, 'Bike riders');
        this.eyes = make(g.eyes, material, 'Bike riders (eyes)');
        this.helmets = helmetGeometries().map((h, k) => ({
            shell: make(h.shell, helmetMat, 'Helmets ' + HELMET_STYLES[k]),
            accent: make(h.accent, helmetMat, 'Helmets ' + HELMET_STYLES[k] + ' (accent)'),
        }));
        this.meshes = [this.skin, this.eyes, ...this.helmets.flatMap(h => [h.shell, h.accent])];
        this.slotStyle = new Int8Array(this.capacity).fill(-1);
        this.slotKey = new Array(this.capacity).fill('');
        this.ready = true;
        return true;
    }
    // Put rider `slot` on a bike whose world matrix is `bike`, wearing helmet
    // `helmet` ({ style, color, accent }) or bare-headed if null (thrown it).
    set(slot, bike, color, helmet = null, pose = SEAT) {
        if (!this.ensure()) return;
        this.m.multiplyMatrices(bike, pose);
        this.skin.setMatrixAt(slot, this.m); this.eyes.setMatrixAt(slot, this.m);
        const style = helmet ? helmet.style : -1, prev = this.slotStyle[slot];
        if (prev >= 0 && prev !== style) { this.helmets[prev].shell.setMatrixAt(slot, this.zero); this.helmets[prev].accent.setMatrixAt(slot, this.zero); }
        if (style >= 0) { this.helmets[style].shell.setMatrixAt(slot, this.m); this.helmets[style].accent.setMatrixAt(slot, this.m); }
        this.slotStyle[slot] = style;
        const key = color + '|' + (helmet ? helmet.style + '|' + helmet.color + '|' + helmet.accent : '-');
        if (this.slotKey[slot] !== key) {
            this.slotKey[slot] = key;
            this.skin.setColorAt(slot, this.c.setHex(color)); this.eyes.setColorAt(slot, this.c.setHex(0xffffff));
            this.skin.instanceColor.needsUpdate = this.eyes.instanceColor.needsUpdate = true;
            if (helmet) {
                const h = this.helmets[style];
                h.shell.setColorAt(slot, this.c.setHex(helmet.color)); h.accent.setColorAt(slot, this.c.setHex(helmet.accent));
                h.shell.instanceColor.needsUpdate = h.accent.instanceColor.needsUpdate = true;
            }
        }
        this.shown.add(slot); this.dirty = true;
    }
    hide(slot) {
        if (!this.ready || !this.shown.has(slot)) return;
        this.skin.setMatrixAt(slot, this.zero); this.eyes.setMatrixAt(slot, this.zero);
        const prev = this.slotStyle[slot];
        if (prev >= 0) { this.helmets[prev].shell.setMatrixAt(slot, this.zero); this.helmets[prev].accent.setMatrixAt(slot, this.zero); }
        this.slotStyle[slot] = -1;
        this.shown.delete(slot); this.dirty = true;
    }
    flush() {
        if (!this.ready || !this.dirty) return;
        for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
        this.dirty = false;
    }
    setVisible(v) { if (this.ready) for (const mesh of this.meshes) mesh.visible = v; }
}
