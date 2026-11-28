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
        this.bodyGroup.position.y = THREE.MathUtils.lerp(this.bodyGroup.position.y, hop, Math.min(1, dt * 12));
        // Smooth turning at corners.
        let d = yaw - (this.yaw ?? yaw);
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        this.yaw = (this.yaw ?? yaw) + d * Math.min(1, dt * 8);
        this.mesh.rotation.y = this.yaw;
        for (const leg of this.legs) leg.mesh.rotation.x = leg.base + (moving ? Math.sin(this.phase * 2) * 0.45 * leg.side : 0);
        this.body.position.set(p.x, GROUND_Y, p.y);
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
