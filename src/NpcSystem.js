// Townsfolk: a pool of NPC frogs that walk the sidewalk loops around city
// blocks near the player, stop now and then, and chat in speech bubbles.
// Far-away NPCs are recycled to blocks near the player, so the city always
// feels busy without simulating every frog everywhere.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Frog } from './Frog.js';
import { toonFromStandard } from './ToonStyle.js';
import { CITY } from './CityGenerator.js';
import { Config } from './Config.js';

const COLORS = ['#4caf50', '#8bc34a', '#2e9a52', '#ffb74d', '#ff8a65', '#ba68c8', '#4fc3f7', '#f06292', '#ffd54f', '#7986cb', '#a1887f', '#26a69a'];
const LINES = [
    'Where is my noodles order?!', 'Hop hop hop!', 'Anyone seen a fly around here?', 'Order #42 is late AGAIN...',
    'Traffic is wild today', 'I could eat a whole pizza', 'Ribbit.', 'Lapar la...', 'Nasi lemak, best breakfast',
    'Did you see that frog swinging?!', 'Mmm, smells like curry', 'My tadpoles want boba', 'Rain later? hope not',
    'Free Wi-Fi at the plaza!', 'Croak croak', 'Which way to the beach?', 'Dim sum after work?', 'So many delivery frogs lately',
    'Teh tarik kurang manis please', 'I left my umbrella at home', 'Watch out for the bus!', 'Skate park is open!',
    'Tired... long day', 'Ooh, donuts', 'This city never sleeps', 'Satay smells amazing',
];
const GREETINGS = ['Hey, delivery frog!', 'Got my food?', 'Nice tongue!', 'Hi there!', 'Selamat petang!', 'Ribbit! Hello!', 'Careful on the road!'];
const BUMPS = ['Oi! Watch it!', 'Hey!', 'Ouch, my toes', 'Excuse YOU', 'Rude!'];
const OUCH = ['OWW!', 'Hey!! What was that for?!', 'Aduh!', 'My spine!', 'I\'m telling my mum!', 'Not cool, frog!', 'WAAAH', 'Ribbit... ow'];
const HIT_BY_CAR = ['WATCH THE ROAD!', 'Ouchhh!', 'Who taught you to drive?!', 'AAAAH'];
const _yAxis = new THREE.Vector3(0, 1, 0), _tq = new THREE.Quaternion();

const LOOP_HALF = 19.6;          // sidewalk loop half-size around a block centre
const SIDE = LOOP_HALF * 2;
const PERIMETER = SIDE * 4;
const GROUND_Y = 0.62;           // sidewalk top + frog body radius

const materialCache = new Map();
function npcMaterial(source, key, color) {
    const k = key + '|' + color;
    if (!materialCache.has(k)) {
        const m = toonFromStandard(source);
        if (color) m.color.set(color);
        materialCache.set(k, m);
    }
    return materialCache.get(k);
}

class Npc {
    constructor(system, index) {
        this.system = system;
        this.index = index;
        this.mesh = new THREE.Group();
        this.mesh.name = 'NPC frog';
        this.bodyGroup = new THREE.Group();
        this.mesh.add(this.bodyGroup);
        this.chatDiv = document.createElement('div');
        this.chatDiv.className = 'chat-container npc-chat';
        this.chat = new CSS2DObject(this.chatDiv);
        this.chat.position.set(0, 1.5, 0);
        this.mesh.add(this.chat);
        this.color = COLORS[index % COLORS.length];
        this.legs = [];
        this.modelReady = false;
        this.body = new CANNON.Body({
            type: CANNON.Body.KINEMATIC, shape: new CANNON.Sphere(0.5),
            collisionFilterGroup: system.world.physics.FILTER_FROG,
            collisionFilterMask: system.world.physics.FILTER_FROG,
        });
        this.active = false;
    }

    buildModel() {
        if (this.modelReady || !Frog.modelGeometry) return;
        const model = Frog.modelGeometry.clone();
        const dark = new THREE.Color(this.color).multiplyScalar(0.55).getHexString();
        model.traverse((child) => {
            if (!child.isMesh) return;
            const name = child.name.toLowerCase();
            let color = this.color;
            if (name.includes('pupil')) color = '#000000';
            else if (name.includes('eye') || name.includes('white')) color = '#ffffff';
            else if (name.includes('mouth')) color = '#' + dark;
            child.material = npcMaterial(child.material, name, color);
            child.castShadow = true;
            child.receiveShadow = true;
            if (name.includes('leftleg') || name.includes('rightleg')) {
                this.legs.push({ mesh: child, base: child.rotation.x, side: name.includes('left') ? 1 : -1 });
            }
        });
        this.bodyGroup.add(model);
        this.modelReady = true;
    }

    spawn(block, around) {
        this.block = block;
        this.u = Math.random() * PERIMETER;
        this.dir = Math.random() < 0.5 ? 1 : -1;
        this.speed = 1.3 + Math.random() * 1.2;
        this.pause = Math.random() < 0.3 ? 1 + Math.random() * 3 : 0;
        this.nextPauseIn = 6 + Math.random() * 14;
        this.chatIn = 3 + Math.random() * 18;
        this.greetedAt = -Infinity;
        this.knocked = null;
        this.recover = null;
        this.phase = Math.random() * 10;
        this.updatePose(0);
        if (!this.active) {
            this.system.world.scene.add(this.mesh);
            this.system.world.physics.world.addBody(this.body);
        }
        this.active = true;
    }

    despawn() {
        if (!this.active) return;
        this.system.world.scene.remove(this.mesh);
        this.system.world.physics.world.removeBody(this.body);
        this.chatDiv.replaceChildren();
        this.active = false;
    }

    // Point and heading on the sidewalk loop.
    pathPoint(u, out) {
        u = ((u % PERIMETER) + PERIMETER) % PERIMETER;
        const side = Math.floor(u / SIDE), t = u - side * SIDE - LOOP_HALF;
        const cx = this.block.x, cz = this.block.z;
        if (side === 0) out.set(cx + t, cz - LOOP_HALF, 0);
        else if (side === 1) out.set(cx + LOOP_HALF, cz + t, Math.PI / 2);
        else if (side === 2) out.set(cx - t, cz + LOOP_HALF, Math.PI);
        else out.set(cx - LOOP_HALF, cz - t, -Math.PI / 2);
        return out; // x, y(unused z), z(heading index) packed: x, z, angle
    }

    updatePose(dt) {
        const p = this.system._p;
        this.pathPoint(this.u, p);
        // p.x = x, p.y = z, p.z = heading along +u (0 = +x)
        const heading = p.z + (this.dir < 0 ? Math.PI : 0);
        const yaw = Math.atan2(Math.cos(heading), Math.sin(heading)); // same convention as Frog.facingAngle
        const moving = this.pause <= 0;
        if (moving) this.phase += dt * this.speed * 4.5;
        const hop = moving ? Math.abs(Math.sin(this.phase)) * 0.18 : 0;
        this.mesh.position.set(p.x, GROUND_Y, p.y);
        if (this.recover) {
            this.recover.t = Math.min(1, this.recover.t + dt / .6);
            const e = this.recover.t * this.recover.t * (3 - 2 * this.recover.t);
            this.mesh.position.lerpVectors(this.recover.from, this.mesh.position, e);
            if (this.recover.t >= 1) this.recover = null;
        }
        this.bodyGroup.position.y = THREE.MathUtils.lerp(this.bodyGroup.position.y, hop, Math.min(1, dt * 12));
        // Smooth turning at corners.
        let d = yaw - (this.yaw ?? yaw);
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        this.yaw = (this.yaw ?? yaw) + d * Math.min(1, dt * 8);
        this.mesh.quaternion.setFromAxisAngle(_yAxis, this.yaw);
        for (const leg of this.legs) leg.mesh.rotation.x = leg.base + (moving ? Math.sin(this.phase * 2) * 0.45 * leg.side : 0);
        this.body.position.copy(this.mesh.position);
    }

    // Kicked or run over: fly off in a tumble, land, complain, then walk
    // back onto the sidewalk loop.
    knock(dir, strength = 1, line = null) {
        if (this.knocked && this.knocked.time < .25) return false;
        const flat = new THREE.Vector3(dir.x, 0, dir.z);
        if (flat.lengthSq() < 1e-4) flat.set(Math.random() - .5, 0, Math.random() - .5);
        flat.normalize();
        const k = THREE.MathUtils.clamp(strength, .6, 3);
        this.knocked = {
            vel: new THREE.Vector3(flat.x * 8 * k, 5 + 3 * k, flat.z * 8 * k),
            axis: new THREE.Vector3(flat.z, 0, -flat.x), angle: 0, spin: 10 + 6 * k, time: 0, landed: false,
        };
        this.pause = 0;
        const lines = line || OUCH;
        this.say(lines[Math.floor(Math.random() * lines.length)]);
        this.system.world.particles?.spawnPunchImpact?.(this.mesh.position, flat);
        return true;
    }

    updateKnocked(dt) {
        const k = this.knocked, p = this.mesh.position;
        k.time += dt;
        p.addScaledVector(k.vel, dt);
        k.vel.y -= 34 * dt;
        const ground = 0.5 + (this.onSidewalk(p) ? .12 : 0);
        if (p.y <= ground) {
            p.y = ground;
            if (k.vel.y < -6) k.vel.y *= -0.3; else k.vel.y = 0; // small bounce
            if (!k.landed && k.time > .15) { k.landed = true; k.target = Math.ceil(k.angle / (Math.PI * 2)) * Math.PI * 2; }
            k.vel.x *= Math.max(0, 1 - dt * 4); k.vel.z *= Math.max(0, 1 - dt * 4);
        }
        if (k.landed) k.angle += (k.target - k.angle) * Math.min(1, dt * 8);
        else k.angle += k.spin * dt;
        _tq.setFromAxisAngle(k.axis, k.angle);
        this.mesh.quaternion.setFromAxisAngle(_yAxis, this.yaw ?? 0).premultiply(_tq);
        this.body.position.set(p.x, p.y, p.z);
        if (k.landed && k.time > 1.3 && Math.abs(k.target - k.angle) < .05) {
            // Back to the nearest point of our sidewalk loop (walk resumes there).
            this.knocked = null;
            this.recover = { from: p.clone(), t: 0 };
            this.u = this.nearestU(p);
            this.pause = 1.2;
            this.mesh.quaternion.setFromAxisAngle(_yAxis, this.yaw ?? 0);
        }
    }

    onSidewalk(p) {
        const lx = Math.abs(p.x - this.block.x), lz = Math.abs(p.z - this.block.z);
        return lx < CITY.block / 2 && lz < CITY.block / 2;
    }

    nearestU(p) {
        const lx = THREE.MathUtils.clamp(p.x - this.block.x, -LOOP_HALF, LOOP_HALF);
        const lz = THREE.MathUtils.clamp(p.z - this.block.z, -LOOP_HALF, LOOP_HALF);
        if (Math.abs(lx) >= Math.abs(lz)) return lx > 0 ? SIDE + lz + LOOP_HALF : 3 * SIDE + (LOOP_HALF - lz);
        return lz < 0 ? lx + LOOP_HALF : 2 * SIDE + (LOOP_HALF - lx);
    }

    say(text) {
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble';
        bubble.textContent = text;
        this.chatDiv.prepend(bubble);
        while (this.chatDiv.children.length > 2) this.chatDiv.lastElementChild.remove();
        bubble.addEventListener('animationend', () => bubble.remove());
        this.pause = Math.max(this.pause, 1.5 + text.length * 0.05); // stop to talk
    }

    update(dt, player) {
        if (this.knocked) { this.updateKnocked(dt); return; }
        if (this.pause > 0) this.pause -= dt;
        else {
            this.u += this.dir * this.speed * dt;
            this.nextPauseIn -= dt;
            if (this.nextPauseIn <= 0) { this.pause = 1 + Math.random() * 3; this.nextPauseIn = 8 + Math.random() * 16; if (Math.random() < 0.3) this.dir *= -1; }
        }
        this.updatePose(dt);
        if (!player) return;
        const dx = player.x - this.mesh.position.x, dz = player.z - this.mesh.position.z;
        const dist2 = dx * dx + dz * dz;
        const draw = Math.min(Config.viewDistance, Config.npcDrawDistance);
        this.mesh.visible = dist2 < draw * draw; // tiny at range; saves draw calls
        // CSS2D labels ignore their parent's visibility, so the bubble needs
        // its own distance check (otherwise it shows from across the city).
        this.chat.visible = this.mesh.visible && dist2 < Config.chatBubbleDistance * Config.chatBubbleDistance;
        // Greet the player when they hop close; complain when bumped.
        const now = performance.now();
        if (dist2 < 1.4 && now - this.greetedAt > 4000) { this.greetedAt = now; this.say(BUMPS[Math.floor(Math.random() * BUMPS.length)]); return; }
        if (dist2 < 25 && now - this.greetedAt > 25000) { this.greetedAt = now; this.say(GREETINGS[Math.floor(Math.random() * GREETINGS.length)]); return; }
        this.chatIn -= dt;
        if (this.chatIn <= 0) {
            this.chatIn = 10 + Math.random() * 22;
            if (dist2 < 60 * 60) this.say(LINES[Math.floor(Math.random() * LINES.length)]);
        }
    }
}

export { HIT_BY_CAR };

export class NpcSystem {
    constructor(world) {
        this.world = world;
        this._p = new THREE.Vector3();
        this._v = new THREE.Vector3();
        this.npcs = [];
        this.blocks = [];
        for (let i = CITY.minI; i <= CITY.maxI; i++) for (let j = CITY.minJ; j <= CITY.maxJ; j++) {
            this.blocks.push({ i, j, x: i * CITY.pitch, z: j * CITY.pitch });
        }
        for (let k = 0; k < Config.npcCount; k++) this.npcs.push(new Npc(this, k));
        this.checkTimer = 0;
    }

    pickBlock(center, minDist, maxDist) {
        const options = this.blocks.filter(b => {
            const d = Math.hypot(b.x - center.x, b.z - center.z);
            return d >= minDist && d <= maxDist;
        });
        const list = options.length ? options : this.blocks;
        return list[Math.floor(Math.random() * list.length)];
    }

    // Called from the player's kick. Returns true if any NPC was hit.
    kick(position, direction, radius) {
        let hit = false;
        for (const npc of this.npcs) {
            if (!npc.active || !npc.mesh.visible) continue;
            const d = npc.mesh.position.distanceTo(position);
            if (d < radius + .6) {
                const away = npc.mesh.position.clone().sub(position).setY(0);
                const dir = direction.clone().setY(0).normalize().multiplyScalar(.7).add(away.normalize().multiplyScalar(.3));
                hit = npc.knock(dir, 1.2) || hit;
            }
        }
        return hit;
    }

    update(dt) {
        const player = this.world.localFrog?.mesh?.position || this.world.camera.position;
        if (!Frog.modelGeometry) return;
        const keep = Config.npcRadius;
        // Recycle frogs that drifted too far (checked a few times a second).
        this.checkTimer -= dt;
        const recycle = this.checkTimer <= 0;
        if (recycle) this.checkTimer = 0.5;
        for (const npc of this.npcs) {
            npc.buildModel();
            if (!npc.active) { npc.spawn(this.pickBlock(player, 0, keep * 0.8)); continue; }
            if (recycle) {
                const d = Math.hypot(npc.mesh.position.x - player.x, npc.mesh.position.z - player.z);
                if (d > keep) npc.spawn(this.pickBlock(player, 50, keep * 0.85));
            }
            npc.update(dt, player);
        }
    }
}
