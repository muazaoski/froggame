import * as THREE from 'three/webgpu';

const _instance = new THREE.Matrix4();
const _world = new THREE.Matrix4();
const _normal = new THREE.Matrix3();

// World-space face normal for a raycast hit, including InstancedMesh hits
// (whose face normal is in the shared geometry's space, before the
// per-instance rotation/scale).
export function hitNormal(hit, target = new THREE.Vector3()) {
    if (!hit?.face) return null;
    _world.copy(hit.object.matrixWorld);
    if (hit.instanceId !== undefined && hit.object.isInstancedMesh) {
        hit.object.getMatrixAt(hit.instanceId, _instance);
        _world.multiply(_instance);
    }
    return target.copy(hit.face.normal).applyMatrix3(_normal.getNormalMatrix(_world)).normalize();
}
