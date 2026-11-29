// Helmets thrown at you by an angry bike rider (NpcSystem's driver who got
// off a kapchai). Each one flies in an arc at where you're heading, knocks
// you about and stings a little if it hits, then bounces and lies on the
// road for a while before it's gone.
import * as THREE from 'three/webgpu';
import { makeHelmet } from './RiderModel.js';
import { groundY } from './CityTerrain.js';
import { heightAt, LAND } from './Countryside.js';

const G = 22, MAX = 6, REST = 9;

export class HelmetThrows {
    constructor(world) {
        this.world = world;
        this.list = [];
    }

    floor(x, z) { return x < LAND.x1 ? heightAt(x, z) : groundY(x, z); }

    throw(from, frog, helmet, thrower) {
        const target = frog?.body?.position;
        if (!target) return;
        if (this.list.length >= MAX) this.remove(this.list[0]);
        const mesh = makeHelmet(helmet, true); // centred: it spins about its middle
        mesh.position.copy(from);
        this.world.scene.add(mesh);
        // aim where the frog will be, in a short arc
        const dist = Math.hypot(target.x - from.x, target.z - from.z);
        const t = THREE.MathUtils.clamp(dist / 14, .3, 1.1);
        const v = frog.body.velocity;
        const aim = new THREE.Vector3(target.x + v.x * t * .7, target.y + .3, target.z + v.z * t * .7);
        const vel = new THREE.Vector3((aim.x - from.x) / t, (aim.y - from.y + .5 * G * t * t) / t, (aim.z - from.z) / t);
        const spin = new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize();
        this.list.push({ mesh, vel, spin, rate: 9 + Math.random() * 6, flying: true, hit: false, life: REST, thrower });
        this.world.audio?.playSpatial?.('grab', from, { volume: .9 });
    }

    update(dt) {
        if (!this.list.length) return;
        const frog = this.world.localFrog, fp = frog?.body?.position;
        for (const h of [...this.list]) {
            const p = h.mesh.position;
            if (h.flying) {
                h.vel.y -= G * dt;
                p.addScaledVector(h.vel, dt);
                h.mesh.rotateOnAxis(h.spin, h.rate * dt);
                // hit the frog
                if (!h.hit && fp && !frog.isDead && p.distanceTo(fp) < 1.05) {
                    h.hit = true;
                    const dir = new THREE.Vector3(h.vel.x, 0, h.vel.z).normalize();
                    frog.takeShove?.(dir, 8); // (the shove itself stings a little)
                    this.world.audio?.playSpatial?.('car_hit', p.clone(), { volume: .7 });
                    this.world.particles?.spawnPunchImpact?.(p.clone(), dir);
                    this.world.triggerScreenShake?.(.18, .2);
                    h.thrower?.say?.('Hah! Kena!', false);
                    h.vel.set(-h.vel.x * .25, 3.5, -h.vel.z * .25);
                }
                // bounce on the ground, then come to rest
                const floor = this.floor(p.x, p.z) + .3;
                if (p.y < floor && h.vel.y < 0) {
                    p.y = floor;
                    if (h.vel.y < -3) {
                        h.vel.y *= -.35; h.vel.x *= .55; h.vel.z *= .55; h.rate *= .5;
                        this.world.audio?.playSpatial?.('bag_drop', p.clone(), { volume: .6 });
                    } else {
                        h.flying = false;
                        h.mesh.rotation.set(0, Math.random() * 6.28, Math.random() < .5 ? 0 : Math.PI / 2); // upright, or on its side
                        p.y = floor - .3 + (h.mesh.rotation.z ? .64 : .31);
                    }
                }
            } else {
                h.life -= dt;
                if (h.life < 1) h.mesh.scale.setScalar(Math.max(.01, h.life));
                if (h.life <= 0) this.remove(h);
            }
        }
    }

    remove(h) {
        h.mesh.removeFromParent();
        this.list.splice(this.list.indexOf(h), 1);
    }
}
