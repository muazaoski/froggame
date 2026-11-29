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
    new THREE.Vector3(0, 1.44, -.06),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, 0, 0)),
    new THREE.Vector3(.62, .62, .62));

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
        this.meshes = [g.skin, g.eyes].map((geo, k) => {
            const mesh = new THREE.InstancedMesh(geo, material, this.capacity);
            mesh.name = k ? 'Bike riders (eyes)' : 'Bike riders';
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
    // Put rider `slot` on a bike whose world matrix is `bike`.
    set(slot, bike, color) {
        if (!this.ensure()) return;
        this.m.multiplyMatrices(bike, SEAT);
        const [skin, eyes] = this.meshes;
        skin.setMatrixAt(slot, this.m); eyes.setMatrixAt(slot, this.m);
        if (!this.shown.has(slot) || skin.userData['c' + slot] !== color) {
            skin.setColorAt(slot, this.c.setHex(color)); eyes.setColorAt(slot, this.c.setHex(0xffffff));
            skin.instanceColor.needsUpdate = eyes.instanceColor.needsUpdate = true;
            skin.userData['c' + slot] = color;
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
