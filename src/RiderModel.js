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
// seat, a touch forward, leaning into the bars.
const SEAT = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 1.44, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, 0, 0)),
    new THREE.Vector3(.62, .62, .62));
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

// Helmets: a blocky box (to match the blocky frog) around the eyes. Plates
// on top, at the sides and the back, and a frame at the front with a
// window the eyes look out of. In the frog model's own space.
export const HELMET_COLORS = [0xffffff, 0xd94848, 0x222b4a, 0xf2c14e, 0x2f6fd0, 0xff8ac0, 0x1b1b1f, 0x2fa36b];
let helmetGeo = null, helmetMat = null;
const helmetMats = new Map();
export function helmetGeometry() {
    if (helmetGeo) return helmetGeo;
    const X = .63, Y0 = .44, Y1 = 1.06, Z0 = -.62, Z1 = .56, T = .08;
    const plate = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    helmetGeo = mergeGeometries([
        plate(-X, X, Y1 - T, Y1, Z0, Z1),                 // top
        plate(-X, -X + T, Y0, Y1, Z0, Z1),                // left side
        plate(X - T, X, Y0, Y1, Z0, Z1),                  // right side
        plate(-X, X, Y0, Y1, Z0, Z0 + T),                 // back
        plate(-X, X, .92, Y1, Z1 - T, Z1),                // brow, over the eyes
        plate(-X, X, Y0, .52, Z1 - T, Z1),                // chin bar, under the eyes
        plate(-.03, .03, .52, .92, Z1 - T, Z1),           // a thin bar between the eyes
    ]);
    return helmetGeo;
}
// A single helmet mesh (worn by a frog who got off, or flying at you).
let helmetCentered = null;
export function makeHelmet(color, centered = false) {
    if (!helmetMats.has(color)) helmetMats.set(color, toonMaterial({ color }));
    const geo = centered ? (helmetCentered ||= helmetGeometry().clone().center()) : helmetGeometry();
    const mesh = new THREE.Mesh(geo, helmetMats.get(color));
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'Helmet';
    mesh.userData.color = color;
    return mesh;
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
        this.meshes = [g.skin, g.eyes, helmetGeometry()].map((geo, k) => {
            const mesh = new THREE.InstancedMesh(geo, k === 2 ? helmetMat : material, this.capacity);
            mesh.name = ['Bike riders', 'Bike riders (eyes)', 'Bike riders (helmets)'][k];
            mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            for (let i = 0; i < this.capacity; i++) mesh.setMatrixAt(i, this.zero);
            mesh.setColorAt(0, this.c.setHex(0xffffff)); // per-instance colour from the start (see warmUpGPU)
            this.scene.add(mesh);
            return mesh;
        });
        this.ready = true;
        return true;
    }
    // Put rider `slot` on a bike whose world matrix is `bike`, in a helmet
    // of `helmet` colour (or bare-headed if null: it was thrown at someone).
    set(slot, bike, color, helmet = null) {
        if (!this.ensure()) return;
        this.m.multiplyMatrices(bike, SEAT);
        const [skin, eyes, helmets] = this.meshes;
        skin.setMatrixAt(slot, this.m); eyes.setMatrixAt(slot, this.m);
        helmets.setMatrixAt(slot, helmet == null ? this.zero : this.m);
        if (!this.shown.has(slot) || skin.userData['c' + slot] !== color || helmets.userData['c' + slot] !== helmet) {
            skin.setColorAt(slot, this.c.setHex(color)); eyes.setColorAt(slot, this.c.setHex(0xffffff));
            if (helmet != null) helmets.setColorAt(slot, this.c.setHex(helmet));
            skin.instanceColor.needsUpdate = eyes.instanceColor.needsUpdate = helmets.instanceColor.needsUpdate = true;
            skin.userData['c' + slot] = color; helmets.userData['c' + slot] = helmet;
        }
        this.shown.add(slot); this.dirty = true;
    }
    hide(slot) {
        if (!this.ready || !this.shown.has(slot)) return;
        for (const mesh of this.meshes) mesh.setMatrixAt(slot, this.zero);
        this.shown.delete(slot); this.dirty = true;
    }
    flush() {
        if (!this.ready || !this.dirty) return;
        for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
        this.dirty = false;
    }
    setVisible(v) { if (this.ready) for (const mesh of this.meshes) mesh.visible = v; }
}
