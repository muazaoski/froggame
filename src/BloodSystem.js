// Cartoon blood: chunky red droplets that spray from hits, drip while a
// frog tumbles, and leave toon splats on the ground that shrink away after a
// while. Everything is pooled in two instanced meshes. Can be switched off in
// Settings (Config.bloodEnabled, remembered per browser).
import * as THREE from 'three/webgpu';
import { CITY } from './CityGenerator.js';
import { toonMaterial } from './ToonStyle.js';
import { Config } from './Config.js';

const MAX_DROPS = 320, MAX_SPLATS = 220;
const SPLAT_LIFE = 28;      // seconds before a ground splat starts to shrink
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const REDS = [0xa8001a, 0xc20f2b, 0x8c0014, 0xd11a30]; // deep, so it reads on coral tiles too

export class BloodSystem {
    constructor(world) {
        this.world = world;
        this.drops = Array.from({ length: MAX_DROPS }, () => ({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), size: .1, life: 0 }));
        this.splats = Array.from({ length: MAX_SPLATS }, () => ({ alive: false, pos: new THREE.Vector3(), size: 1, age: 0, rot: 0, grow: 0 }));
        this.nextDrop = 0; this.nextSplat = 0;

        this.dropMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.5, 0), toonMaterial({ color: 0xffffff }), MAX_DROPS);
        // Splat: irregular blob (a circle with wobbly edge), lying flat.
        const blob = new THREE.CircleGeometry(.5, 14);
        const pos = blob.attributes.position;
        for (let i = 1; i < pos.count; i++) {
            const k = .78 + Math.sin(i * 2.7) * .14 + Math.sin(i * 5.3) * .08;
            pos.setXY(i, pos.getX(i) * k, pos.getY(i) * k);
        }
        blob.rotateX(-Math.PI / 2);
        const splatMat = toonMaterial({ color: 0xffffff });
        splatMat.polygonOffset = true; splatMat.polygonOffsetFactor = -2; splatMat.polygonOffsetUnits = -2;
        this.splatMesh = new THREE.InstancedMesh(blob, splatMat, MAX_SPLATS);
        const c = new THREE.Color();
        for (const [mesh, n] of [[this.dropMesh, MAX_DROPS], [this.splatMesh, MAX_SPLATS]]) {
            mesh.frustumCulled = false;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, _zero); mesh.setColorAt(i, c.setHex(REDS[i % REDS.length])); }
            mesh.instanceColor.needsUpdate = true;
            world.scene.add(mesh);
        }
        this.dropMesh.castShadow = true;
        this.splatMesh.receiveShadow = true;
        this.splatMesh.renderOrder = 1;
    }

    get enabled() { return Config.bloodEnabled !== false; }

    // Ground height under a point: sidewalks/blocks are slightly raised.
    groundY(x, z) {
        if (z > CITY.shoreZ) return 0.005;
        const i = Math.round(x / CITY.pitch), j = Math.round(z / CITY.pitch);
        const lx = Math.abs(x - i * CITY.pitch), lz = Math.abs(z - j * CITY.pitch);
        return lx < CITY.block / 2 && lz < CITY.block / 2 ? .125 : .006;
    }

    /**
     * Burst of droplets from `origin`, mostly along `dir`.
     * strength ~1 for a kick, 2-3 for a car hit.
     */
    spray(origin, dir, strength = 1) {
        if (!this.enabled || !origin) return;
        const count = Math.round(10 + strength * 14);
        const d = new THREE.Vector3(dir?.x || 0, 0, dir?.z || 0);
        if (d.lengthSq() < 1e-4) d.set(Math.random() - .5, 0, Math.random() - .5);
        d.normalize();
        for (let k = 0; k < count; k++) {
            const drop = this.drops[this.nextDrop];
            this.nextDrop = (this.nextDrop + 1) % MAX_DROPS;
            drop.alive = true;
            drop.life = 0;
            drop.size = .09 + Math.random() * .13 * Math.min(strength, 2);
            drop.pos.set(origin.x + (Math.random() - .5) * .3, origin.y + .2 + Math.random() * .3, origin.z + (Math.random() - .5) * .3);
            const speed = (3 + Math.random() * 5) * (.7 + strength * .35);
            const spread = .9;
            drop.vel.set(
                d.x * speed + (Math.random() - .5) * speed * spread,
                2 + Math.random() * 4 * (.6 + strength * .3),
                d.z * speed + (Math.random() - .5) * speed * spread,
            );
        }
        // An immediate stain where the hit happened.
        this.splat(origin.x, origin.z, Math.min(1.8, .9 + strength * .4));
    }

    // A single drip (tumbling frogs leave a trail).
    drip(pos) {
        if (!this.enabled || !pos) return;
        const drop = this.drops[this.nextDrop];
        this.nextDrop = (this.nextDrop + 1) % MAX_DROPS;
        drop.alive = true; drop.life = 0;
        drop.size = .06 + Math.random() * .06;
        drop.pos.set(pos.x, pos.y, pos.z);
        drop.vel.set((Math.random() - .5) * 1.5, -.5, (Math.random() - .5) * 1.5);
    }

    splat(x, z, size) {
        const s = this.splats[this.nextSplat];
        this.nextSplat = (this.nextSplat + 1) % MAX_SPLATS;
        s.alive = true; s.age = 0; s.grow = 0;
        s.size = size * (.8 + Math.random() * .4);
        s.rot = Math.random() * Math.PI * 2;
        s.pos.set(x, this.groundY(x, z) + .004 + Math.random() * .003, z);
    }

    clear() {
        for (const d of this.drops) d.alive = false;
        for (const s of this.splats) s.alive = false;
        for (let i = 0; i < MAX_DROPS; i++) this.dropMesh.setMatrixAt(i, _zero);
        for (let i = 0; i < MAX_SPLATS; i++) this.splatMesh.setMatrixAt(i, _zero);
        this.dropMesh.instanceMatrix.needsUpdate = this.splatMesh.instanceMatrix.needsUpdate = true;
    }

    update(dt) {
        if (!dt) return;
        if (!this.enabled) { if (!this.cleared) { this.clear(); this.cleared = true; } return; }
        this.cleared = false;
        const g = Config.gravity;
        let anyDrop = false, anySplat = false;
        for (let i = 0; i < MAX_DROPS; i++) {
            const d = this.drops[i];
            if (!d.alive) continue;
            anyDrop = true;
            d.life += dt;
            d.vel.y += g * dt;
            d.pos.addScaledVector(d.vel, dt);
            const floor = this.groundY(d.pos.x, d.pos.z);
            if (d.pos.y <= floor || d.life > 3) {
                // Landed: leave a little splat (bigger drops, bigger stains).
                if (d.pos.y <= floor + .05) this.splat(d.pos.x, d.pos.z, d.size * 4.5);
                d.alive = false;
                this.dropMesh.setMatrixAt(i, _zero);
                continue;
            }
            // Stretch along velocity: reads as a flying drop, not a pebble.
            const speed = d.vel.length();
            _q.setFromUnitVectors(_up, _p.copy(d.vel).divideScalar(speed || 1));
            _s.set(d.size, d.size * (1 + Math.min(speed * .08, 1.4)), d.size);
            this.dropMesh.setMatrixAt(i, _m.compose(d.pos, _q, _s));
        }
        for (let i = 0; i < MAX_SPLATS; i++) {
            const s = this.splats[i];
            if (!s.alive) continue;
            anySplat = true;
            s.age += dt;
            s.grow = Math.min(1, s.grow + dt * 9); // quick splash-in
            const fade = s.age < SPLAT_LIFE ? 1 : Math.max(0, 1 - (s.age - SPLAT_LIFE) / 6);
            if (fade <= 0) { s.alive = false; this.splatMesh.setMatrixAt(i, _zero); continue; }
            const size = s.size * (.4 + .6 * s.grow) * fade;
            _q.setFromAxisAngle(_up, s.rot);
            this.splatMesh.setMatrixAt(i, _m.compose(s.pos, _q, _s.set(size, 1, size)));
        }
        if (anyDrop || this._hadDrops) this.dropMesh.instanceMatrix.needsUpdate = true;
        if (anySplat || this._hadSplats) this.splatMesh.instanceMatrix.needsUpdate = true;
        this._hadDrops = anyDrop; this._hadSplats = anySplat;
    }
}
