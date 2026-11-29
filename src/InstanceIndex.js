// A uniform grid over the instances of static InstancedMeshes, so a ray only
// tests the instances near it. (three.js raycasts an InstancedMesh by testing
// every instance: the tongue's swing-anchor search fires ~43 rays a frame at
// ~15,000 city instances, which cost ~2.3 ms a frame before this.)
//
// Built once after the city: each instance's bounding sphere goes into every
// grid cell it overlaps. A query first gathers the instances within range of
// a point, then each ray tests those spheres, and only the spheres it passes
// through get the exact per-triangle test (same as InstancedMesh.raycast).
import * as THREE from 'three/webgpu';

const _m = new THREE.Matrix4(), _sphere = new THREE.Sphere(), _proxy = new THREE.Mesh(), _hits = [];

export class InstanceIndex {
    constructor(meshes, cell = 24) {
        this.cell = cell;
        this.grid = new Map();
        this.items = [];
        this.stamp = 0;
        for (const mesh of meshes) {
            if (!mesh.isInstancedMesh) continue;
            mesh.updateMatrixWorld(true);
            const g = mesh.geometry;
            if (!g.boundingSphere) g.computeBoundingSphere();
            const bs = g.boundingSphere;
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, _m); _m.premultiply(mesh.matrixWorld);
                const r = bs.radius * _m.getMaxScaleOnAxis();
                if (!(r > 0)) continue;
                const c = bs.center.clone().applyMatrix4(_m);
                const item = { mesh, i, x: c.x, y: c.y, z: c.z, r, seen: 0 };
                this.items.push(item);
                const x0 = Math.floor((c.x - r) / cell), x1 = Math.floor((c.x + r) / cell);
                const z0 = Math.floor((c.z - r) / cell), z1 = Math.floor((c.z + r) / cell);
                for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
                    const key = x * 100003 + z;
                    let list = this.grid.get(key);
                    if (!list) this.grid.set(key, list = []);
                    list.push(item);
                }
            }
        }
    }

    // Instances whose bounding sphere comes within `range` of p.
    near(p, range, out = []) {
        out.length = 0;
        const s = ++this.stamp, cell = this.cell;
        const x0 = Math.floor((p.x - range) / cell), x1 = Math.floor((p.x + range) / cell);
        const z0 = Math.floor((p.z - range) / cell), z1 = Math.floor((p.z + range) / cell);
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
            const list = this.grid.get(x * 100003 + z);
            if (!list) continue;
            for (const it of list) {
                if (it.seen === s) continue;
                it.seen = s;
                const dx = it.x - p.x, dy = it.y - p.y, dz = it.z - p.z, lim = range + it.r;
                if (dx * dx + dy * dy + dz * dz <= lim * lim) out.push(it);
            }
        }
        return out;
    }

    // Like raycaster.intersectObjects(meshes), but only over `candidates`
    // (from near()). Hits carry object = the InstancedMesh and instanceId.
    raycast(raycaster, candidates) {
        const ray = raycaster.ray, far = raycaster.far, near = raycaster.near;
        const out = [];
        for (const it of candidates) {
            _sphere.center.set(it.x, it.y, it.z); _sphere.radius = it.r;
            if (!ray.intersectsSphere(_sphere)) continue;
            const along = (it.x - ray.origin.x) * ray.direction.x + (it.y - ray.origin.y) * ray.direction.y + (it.z - ray.origin.z) * ray.direction.z;
            if (along - it.r > far || along + it.r < near) continue;
            const mesh = it.mesh;
            mesh.getMatrixAt(it.i, _m); _m.premultiply(mesh.matrixWorld);
            _proxy.geometry = mesh.geometry; _proxy.material = mesh.material; _proxy.matrixWorld.copy(_m);
            _hits.length = 0;
            _proxy.raycast(raycaster, _hits);
            for (const h of _hits) { h.object = mesh; h.instanceId = it.i; out.push(h); }
        }
        out.sort((a, b) => a.distance - b.distance);
        return out;
    }
}
