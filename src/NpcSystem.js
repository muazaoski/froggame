// Townsfolk: a pool of NPC frogs that live around the player. They walk the
// sidewalks block to block, wander, cross streets, stop to chat in speech
// bubbles, and are real physics bodies near the player: they bump into you,
// fly when kicked or hit by traffic, bounce off walls, and simply get up and
// carry on from wherever they land. Far-away NPCs are recycled nearby.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Frog } from './Frog.js';
import { toonFromStandard, toonMaterial } from './ToonStyle.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
const FLEE = ['AAAAH!', 'Psycho frog!', 'Run!!', 'Somebody help!', 'Not today!', 'Lari!!', 'Mama!'];
const PANIC = ['What happened?!', 'Everybody run!', 'Eek!'];
const COWER = ['Please don\'t hurt me!', 'I have tadpoles!', 'Okay okay okay...'];
const FILM = ['📱 Recording!', 'This is going viral', 'Oh snap!', 'Worldfrog Star!', 'Did you see THAT?!'];
const REPORT = ['📞 Hello, police?!', '📞 A crazy frog is kicking people!', '📞 Yes, officer, right here!'];
const AMBULANCE = ['📞 Ambulance, please!', 'Call 999!', 'Is he okay?!', 'Oh no!!'];
const FIGHT = ['Pick on someone your size!', 'Oh, you want some?!', 'You\'re done, frog!', 'Come here!', 'That\'s my friend!'];
const SHOVE = ['Take that!', 'Hah!', 'How you like it?!', 'Hiyaa!'];
const RAIN_LINES = ['Ugh, I forgot my umbrella!', 'Frogs LOVE rain, actually.', 'Puddle party!', 'My socks are soaked...', 'Perfect weather. Ribbit.'];
const STORM_LINES = ['Did you hear that thunder?!', "Get inside, it's nasty out!", 'Is it safe to hop in this?', 'The sky is SO angry today.'];
const FOG_LINES = ["I can't see a thing!", 'Spooky fog today...', 'Where did the city go?', 'Is that you, Kevin?'];
const NIGHT_LINES = ['Late-night snack run?', 'The city looks pretty at night.', 'Who orders food at this hour?', "Can't sleep. Too many mosquitoes.", 'Night shift again...'];
const THUNDER_LINES = ['WAH!', 'Eek! Thunder!', 'That was close!', 'Mama!!', '*hides*'];
const DRIVER_SHOUT = ['Come back here!', 'Pay for the dent!', 'You owe me a paint job!', 'I\'m gonna flatten you!', 'Do you know what that car cost?!', 'Vandal!!'];
const DRIVER_DONE = ['And stay away from my car!', 'Hmph. Lesson learned.', 'Next time it\'s the bumper, frog.'];
const DRIVER_GIVEUP = ['Ugh. Not worth it.', 'Whatever, weirdo.', 'I\'m late anyway...', 'Insurance better cover this.'];
const DRIVER_HURT = ['Ow ow ow... my car, my back...', 'Okay okay! I\'m going!', 'You\'re crazy!'];
const DRIVER_RAGE = ['MY CAR!!', 'That\'s IT!', 'Get AWAY from my car!', 'Oh, it\'s ON now!'];
const CALM = ['...okay, he\'s gone.', 'Phew.', 'Crazy day.', 'Nobody saw nothing.'];
const COP_SHOUT = ['STOP! POLICE!', 'Freeze, frog!', 'Hands where I can see them!', 'You can\'t hop forever!', 'Pull over! ...oh wait', 'Stop right there!'];
const COP_ARREST = ['You\'re under arrest!', 'Gotcha!', 'Don\'t make this hard!'];
const COP_HIT = ['Officer down!', 'Assaulting an officer?!', 'That\'s another charge!', 'Backup! I need backup!'];
const KO_LINES = ['💫', 'x_x', '...ribbit...'];
const DAZED = ['...ow.', 'Where am I?', 'Seeing stars...', 'Ugh, my head', 'Okay. Okay. I\'m fine.'];
const _yAxis = new THREE.Vector3(0, 1, 0), _tq = new THREE.Quaternion();
const pick = list => list[Math.floor(Math.random() * list.length)];
let eventCounter = 0;

const LOOP_HALF = 19.6;     // sidewalk ring half-size around a block centre
const WALK_Y = 0.5;         // body centre height on the ground
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; // clockwise around a block


class Npc {
    constructor(system, index, role = 'civilian') {
        this.role = role;
        this.system = system;
        this.index = index;
        const physics = system.world.physics;
        this.mesh = new THREE.Group();
        this.mesh.name = 'NPC frog';
        this.bodyGroup = new THREE.Group();
        this.mesh.add(this.bodyGroup);
        this.chatDiv = document.createElement('div');
        this.chatDiv.className = 'chat-container npc-chat';
        this.chat = new CSS2DObject(this.chatDiv);
        this.chat.position.set(0, 1.5, 0);
        this.mesh.add(this.chat);
        this.color = role === 'cop' ? '#3557b7' : COLORS[index % COLORS.length];
        this.legs = [];
        this.modelReady = false;
        this.body = new CANNON.Body({
            mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Sphere(0.5), fixedRotation: true,
            material: physics.frogMaterial, linearDamping: 0.01,
            collisionFilterGroup: physics.FILTER_FROG,
            collisionFilterMask: physics.FILTER_TERRAIN | physics.FILTER_FROG | physics.FILTER_INTERACTIVE,
        });
        this.dynamic = false;
        this.target = new THREE.Vector3();
        // Personality (GTA-style): bravery decides fight vs flight, nosiness
        // decides whether they stop and film.
        this.bravery = Math.random();
        this.nosiness = Math.random();
        this.active = false;
    }

    // The frog model is ~10 meshes (body, eyes, pupils, mouth, legs...): 10
    // draw calls per NPC, twice with shadows. Everything that doesn't move
    // on its own is merged into ONE vertex-coloured mesh; only the two
    // walking legs stay separate. 10 draws -> 3.
    buildModel() {
        if (this.modelReady || !Frog.modelGeometry) return;
        const model = Frog.modelGeometry.clone();
        const dark = new THREE.Color(this.color).multiplyScalar(0.55).getHexString();
        model.updateMatrixWorld(true);
        const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
        const parts = [], merged = [];
        model.traverse((child) => { if (child.isMesh) parts.push(child); });
        for (const child of parts) {
            const name = child.name.toLowerCase();
            let color = this.color;
            if (name.includes('pupil')) color = '#000000';
            else if (name.includes('eye') || name.includes('white')) color = '#ffffff';
            else if (name.includes('mouth')) color = '#' + dark;
            if (name.includes('leftleg') || name.includes('rightleg')) {
                // Legs move, so they stay separate meshes, but share the one
                // vertex-coloured material (no new shader per frog colour).
                const lg = child.geometry.clone();
                for (const key of Object.keys(lg.attributes)) if (key !== 'position' && key !== 'normal') lg.deleteAttribute(key);
                const lc = new THREE.Color(color), ln = lg.attributes.position.count, lcol = new Float32Array(ln * 3);
                for (let i = 0; i < ln; i++) { lcol[i * 3] = lc.r; lcol[i * 3 + 1] = lc.g; lcol[i * 3 + 2] = lc.b; }
                lg.setAttribute('color', new THREE.BufferAttribute(lcol, 3));
                child.geometry = lg;
                child.material = Npc.bodyMaterial ||= toonMaterial({ vertexColors: true });
                child.castShadow = true; child.receiveShadow = true;
                this.legs.push({ mesh: child, base: child.rotation.x, side: name.includes('left') ? 1 : -1 });
                continue;
            }
            const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
            for (const key of Object.keys(g.attributes)) if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
            g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toModel, child.matrixWorld));
            const c = new THREE.Color(color), n = g.attributes.position.count, colors = new Float32Array(n * 3);
            for (let i = 0; i < n; i++) { colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
            g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            merged.push(g);
            child.parent.remove(child);
        }
        if (merged.length) {
            const body = new THREE.Mesh(mergeGeometries(merged), Npc.bodyMaterial ||= toonMaterial({ vertexColors: true }));
            body.name = 'NPC body';
            body.castShadow = true; body.receiveShadow = true;
            model.add(body);
            for (const g of merged) g.dispose();
        }
        this.shadowParts = [...model.children.filter(o => o.isMesh), ...this.legs.map(l => l.mesh)];
        this.bodyGroup.add(model);
        if (this.role === 'cop') this.bodyGroup.add(Npc.copCap());
        this.modelReady = true;
    }

    // Police cap: crown, peak and a gold badge, sitting between the eyes.
    static copCap() {
        const cap = new THREE.Group();
        Npc.capMaterials ||= {
            navy: toonFromStandard(new THREE.MeshStandardMaterial({ color: 0x1d2a5c })),
            ink: toonFromStandard(new THREE.MeshStandardMaterial({ color: 0x15131c })),
            gold: toonFromStandard(new THREE.MeshStandardMaterial({ color: 0xffd23f })),
        };
        const m = Npc.capMaterials;
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(.34, .3, .22, 12), m.navy); crown.position.set(0, .5, -.02);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(.4, .34, .08, 12), m.navy); top.position.set(0, .63, -.02);
        const peak = new THREE.Mesh(new THREE.BoxGeometry(.46, .05, .26), m.ink); peak.position.set(0, .42, .26); peak.rotation.x = .25;
        const badge = new THREE.Mesh(new THREE.BoxGeometry(.13, .13, .04), m.gold); badge.position.set(0, .52, .3);
        for (const mesh of [crown, top, peak, badge]) { mesh.castShadow = true; cap.add(mesh); }
        return cap;
    }

    // Near the player NPCs are dynamic bodies (walls, kicks, bumps work);
    // far away they glide kinematically where static colliders aren't loaded.
    setDynamic(on) {
        if (on === this.dynamic) return;
        this.dynamic = on;
        const b = this.body;
        if (on) { b.type = CANNON.Body.DYNAMIC; b.mass = 1; }
        else { b.type = CANNON.Body.KINEMATIC; b.mass = 0; b.velocity.set(0, 0, 0); b.position.y = Math.max(b.position.y, WALK_Y); }
        b.updateMassProperties();
        b.wakeUp?.();
    }

    corner(block, k) {
        const [sx, sz] = CORNERS[(k + 4) % 4];
        return new THREE.Vector3(block.x + sx * LOOP_HALF, WALK_Y, block.z + sz * LOOP_HALF);
    }

    spawn(block) {
        this.block = block;
        this.dir = Math.random() < 0.5 ? 1 : -1;
        this.cornerIndex = Math.floor(Math.random() * 4);
        // Start somewhere along the side leading to that corner.
        const from = this.corner(block, this.cornerIndex - this.dir), to = this.corner(block, this.cornerIndex);
        const start = from.lerp(to, Math.random());
        this.body.position.set(start.x, WALK_Y, start.z);
        this.body.velocity.set(0, 0, 0);
        this.target.copy(to);
        this.mode = 'loop';
        this.speed = 1.3 + Math.random() * 1.2;
        this.pause = Math.random() < 0.3 ? 1 + Math.random() * 3 : 0;
        this.chatIn = 3 + Math.random() * 18;
        this.greetedAt = -Infinity;
        this.knocked = null;
        this.down = null;
        this.health = Config.npcHealth;
        this.lastHurt = 0;
        this.reaction = null;
        this.pendingReaction = null;
        this.grudge = 0;
        this.bravery = Math.random(); this.nosiness = Math.random();
        this.phase = Math.random() * 10;
        this.stuckTimer = 0; this.stuckFrom = start.clone();
        this.yaw = undefined;
        if (!this.active) {
            this.system.world.scene.add(this.mesh);
            this.system.world.physics.world.addBody(this.body);
        }
        this.active = true;
        this.syncMesh(0, false);
    }

    // Cops appear next to their cruiser.
    spawnAt(pos, block) {
        this.block = block;
        this.body.position.set(pos.x, WALK_Y, pos.z);
        this.body.velocity.set(0, 0, 0);
        this.target.set(pos.x, WALK_Y, pos.z);
        this.mode = 'cop'; this.speed = 6.2; this.pause = .3;
        this.health = Config.copHealth; this.down = null; this.lastHurt = 0;
        this.knocked = null; this.reaction = null; this.pendingReaction = null;
        this.arrest = 0; this.shoutIn = .2; this.leaving = 0; this.saidArrest = false;
        this.car = null; this.saidLeave = false; this.leaveDir = null;
        this.phase = Math.random() * 10; this.yaw = undefined;
        this.stuckTimer = 0; this.stuckFrom = this.body.position.clone ? new THREE.Vector3(pos.x, WALK_Y, pos.z) : new THREE.Vector3();
        if (!this.active) {
            this.system.world.scene.add(this.mesh);
            this.system.world.physics.world.addBody(this.body);
        }
        this.active = true;
        this.setDynamic(true);
        this.syncMesh(0, false);
    }

    // Pursue the player on foot; stay close long enough and it's an arrest.
    copWalk(dt) {
        const world = this.system.world, frog = world.localFrog, wanted = world.wanted;
        const b = this.body, p = b.position;
        let vx = 0, vz = 0;
        if (this.pause > 0) this.pause -= dt;
        else if (!wanted?.level || !frog?.body || frog.isDead) {
            // Off duty: walk back to our cruiser's door and get in.
            this.leaving += dt;
            const car = this.car?.active && this.car.police ? this.car : null;
            if (car) {
                if (!this.saidLeave) { this.saidLeave = true; this.say(pick(['Lost him...', 'Back to the station.', 'Next time, frog.', 'Ugh. Paperwork.']), false); }
                const side = new THREE.Vector3(-car.fwd.z, 0, car.fwd.x);
                const sign = (p.x - car.pos.x) * side.x + (p.z - car.pos.z) * side.z >= 0 ? 1 : -1;
                const door = car.pos.clone().addScaledVector(side, sign * (car.spec.w / 2 + .7));
                const dx = door.x - p.x, dz = door.z - p.z, dist = Math.hypot(dx, dz);
                // Reaching the door, or bumping into our car from any side, counts.
                const touchingCar = world.traffic?.contact(car, p, 1.1);
                if (dist < .9 || touchingCar || this.leaving > 20) {
                    world.police?.copBoarded(this);
                    this.system.removeCop(this);
                    return;
                }
                vx = dx / dist * 4.5; vz = dz / dist * 4.5;
                this.faceTowards(Math.atan2(dx, dz), dt);
            } else {
                // No car to go back to: wander off, then clock out.
                if (this.leaving > 6) { this.system.removeCop(this); return; }
                const away = this.leaveDir ||= new THREE.Vector3(Math.random() - .5, 0, Math.random() - .5).normalize();
                vx = away.x * 2; vz = away.z * 2;
            }
        } else {
            this.saidLeave = false;
            const t = frog.body.position;
            const dx = t.x - p.x, dz = t.z - p.z, dist = Math.hypot(dx, dz);
            if (dist > 1.1) { vx = dx / dist * this.speed; vz = dz / dist * this.speed; }
            this.faceTowards(Math.atan2(dx, dz), dt);
            const playerSpeed = Math.hypot(frog.body.velocity.x, frog.body.velocity.z);
            const reachable = dist < 1.8 && Math.abs(t.y - p.y) < 1.6 && playerSpeed < 9 && !frog.isSwinging;
            this.arrest = reachable ? this.arrest + dt : Math.max(0, this.arrest - dt * .6);
            if (this.arrest > .3 && !this.saidArrest) { this.saidArrest = true; this.say(pick(COP_ARREST), false); }
            if (!reachable) this.saidArrest = false;
            if (this.arrest >= Config.arrestTime) world.police?.bust(this);
            this.shoutIn -= dt;
            if (this.shoutIn <= 0) { this.shoutIn = 3 + Math.random() * 3; if (dist < 45) this.say(pick(COP_SHOUT), false); }
        }
        const k = Math.min(1, dt * 10);
        b.velocity.x += (vx - b.velocity.x) * k;
        b.velocity.z += (vz - b.velocity.z) * k;
        this.moving = vx !== 0 || vz !== 0;
        this.speedNow = Math.hypot(vx, vz);
        if (this.moving && !wanted?.level && !this.car) this.faceTowards(Math.atan2(vx, vz), dt);
    }

    // Driver of a car you kicked: storms over, yells and shoves you around,
    // then walks back, gets in and drives off. Hurt them enough and they
    // run back to the car instead.
    driverWalk(dt) {
        const world = this.system.world, frog = world.localFrog, car = this.car;
        const b = this.body, p = b.position;
        let vx = 0, vz = 0;
        if (this.pause > 0) this.pause -= dt;
        else {
            this.driverTime += dt;
            const t = frog?.body?.position;
            const dist = t ? Math.hypot(t.x - p.x, t.z - p.z) : Infinity;
            if (this.driverState === 'confront') {
                const done = this.shoves >= this.maxShoves;
                if (!t || frog.isDead || dist > 28 || this.driverTime > 18 || done) {
                    this.driverState = 'return'; this.driverTime = 0;
                    this.say(pick(done ? DRIVER_DONE : DRIVER_GIVEUP), false);
                } else {
                    const dx = t.x - p.x, dz = t.z - p.z;
                    if (dist > 1.25) { vx = dx / dist * this.speed; vz = dz / dist * this.speed; }
                    this.faceTowards(Math.atan2(dx, dz), dt);
                    this.cooldown -= dt;
                    if (dist < 1.6 && this.cooldown <= 0 && Math.abs(t.y - p.y) < 1.6) {
                        frog.takeShove?.(new THREE.Vector3(dx / dist, 0, dz / dist), 7 + this.rage * 2 + this.bravery * 2);
                        this.say(pick(SHOVE), false);
                        this.cooldown = 1.05; this.shoves++;
                        this.hopAttack = .25;
                    }
                    this.shoutIn -= dt;
                    if (this.shoutIn <= 0) { this.shoutIn = 2.6 + Math.random() * 2.4; if (dist > 2) this.say(pick(DRIVER_SHOUT), false); }
                }
            } else {
                // Back to the car (running if scared).
                const live = car?.active && car.driverOut === this ? car : null;
                if (!live) {
                    if (this.driverTime > 6) { this.system.removeDriver(this); return; }
                    const away = this.leaveDir ||= new THREE.Vector3(Math.random() - .5, 0, Math.random() - .5).normalize();
                    vx = away.x * 2.5; vz = away.z * 2.5;
                } else {
                    const side = new THREE.Vector3(-live.fwd.z, 0, live.fwd.x);
                    const sign = (p.x - live.pos.x) * side.x + (p.z - live.pos.z) * side.z >= 0 ? 1 : -1;
                    const door = live.pos.clone().addScaledVector(side, sign * (live.spec.w / 2 + .7));
                    const dx = door.x - p.x, dz = door.z - p.z, d = Math.hypot(dx, dz) || 1;
                    if (d < .9 || world.traffic?.contact(live, p, 1.1) || this.driverTime > 30) {
                        world.traffic?.driverBoarded(live, this);
                        this.car = null;
                        this.system.removeDriver(this);
                        return;
                    }
                    const sp = this.scared ? 6.5 : 4.2;
                    vx = dx / d * sp; vz = dz / d * sp;
                }
                if (vx || vz) this.faceTowards(Math.atan2(vx, vz), dt);
            }
        }
        const k = Math.min(1, dt * 10);
        b.velocity.x += (vx - b.velocity.x) * k;
        b.velocity.z += (vz - b.velocity.z) * k;
        this.moving = vx !== 0 || vz !== 0;
        this.speedNow = Math.hypot(vx, vz);
    }

    // The player kicked us (or our car) again.
    driverProvoked(what) {
        if (this.role !== 'driver') return;
        this.rage = Math.min(4, this.rage + 1);
        if (what === 'hit' && this.health < 45) {
            // Had enough: back to the car, fast.
            this.scared = true; this.driverState = 'return'; this.driverTime = 0;
            this.say(pick(DRIVER_HURT), false);
            return;
        }
        if (!this.scared) {
            this.driverState = 'confront'; this.driverTime = 0;
            this.maxShoves = Math.min(6, this.maxShoves + 1);
            this.say(pick(DRIVER_RAGE), false);
        }
    }

    setShadows(on) {
        if (this.castsShadow === on || !this.shadowParts) return;
        this.castsShadow = on;
        for (const m of this.shadowParts) m.castShadow = on;
    }

    despawn() {
        if (!this.active) return;
        this.system.world.scene.remove(this.mesh);
        this.system.world.physics.world.removeBody(this.body);
        this.chatDiv.replaceChildren();
        this.active = false;
    }

    // ---- decisions ---------------------------------------------------------
    // Next thing to walk to: usually the next sidewalk corner; sometimes
    // wander a little, or cross the street to a neighbouring block.
    pickNextTarget() {
        const r = Math.random();
        const here = this.body.position;
        if (r < 0.15) {
            // Cross the street from this corner to the facing corner of the next block.
            const [sx, sz] = CORNERS[this.cornerIndex];
            const horizontal = Math.random() < 0.5;
            const di = horizontal ? sx : 0, dj = horizontal ? 0 : sz;
            const next = this.system.blockAt(this.block.i + di, this.block.j + dj);
            if (next) {
                const k = CORNERS.findIndex(([cx, cz]) => cx === (horizontal ? -sx : sx) && cz === (horizontal ? sz : -sz));
                this.block = next; this.cornerIndex = k; this.mode = 'cross';
                this.target.copy(this.corner(next, k));
                return;
            }
        }
        if (r < 0.27) {
            // Wander: a nearby spot on this block's sidewalk band.
            const a = this.corner(this.block, this.cornerIndex), b = this.corner(this.block, this.cornerIndex + this.dir);
            this.target.copy(a.lerp(b, .2 + Math.random() * .6));
            const inward = new THREE.Vector3(this.block.x - this.target.x, 0, this.block.z - this.target.z).normalize();
            this.target.addScaledVector(inward, (Math.random() - .5) * 2);
            this.mode = 'wander';
            return;
        }
        if (Math.random() < 0.1) this.dir *= -1;
        this.cornerIndex = (this.cornerIndex + this.dir + 4) % 4;
        this.target.copy(this.corner(this.block, this.cornerIndex));
        this.mode = 'loop';
        void here;
    }

    // After landing somewhere odd: head for the closest point of our block's
    // sidewalk ring (by walking there), then carry on as usual.
    headBackToSidewalk() {
        const p = this.body.position;
        // Use whichever block we're nearest to now, not where we started.
        this.block = this.system.nearestBlock(p) || this.block;
        const lx = THREE.MathUtils.clamp(p.x - this.block.x, -LOOP_HALF, LOOP_HALF);
        const lz = THREE.MathUtils.clamp(p.z - this.block.z, -LOOP_HALF, LOOP_HALF);
        if (Math.abs(lx) >= Math.abs(lz)) this.target.set(this.block.x + Math.sign(lx || 1) * LOOP_HALF, WALK_Y, this.block.z + lz);
        else this.target.set(this.block.x + lx, WALK_Y, this.block.z + Math.sign(lz || 1) * LOOP_HALF);
        // Nearest corner becomes the next waypoint after that.
        let best = 0, bestD = Infinity;
        for (let k = 0; k < 4; k++) { const d = this.corner(this.block, k).distanceToSquared(this.target); if (d < bestD) { bestD = d; best = k; } }
        this.cornerIndex = best;
        this.mode = 'return';
    }

    // ---- reactions -------------------------------------------------------------
    // Kicked or run over: becomes a free physics body and flies off.
    knock(dir, strength = 1, line = null, damage = 0) {
        if (this.down) {
            // Already out cold: just shove the body.
            this.body.velocity.x += dir.x * 4; this.body.velocity.z += dir.z * 4; this.body.velocity.y = Math.max(this.body.velocity.y, 3);
            return false;
        }
        if (this.knocked && this.knocked.time < .25) return false;
        this.health -= damage;
        this.lastHurt = performance.now();
        const ko = this.health <= 0;
        const flat = new THREE.Vector3(dir.x, 0, dir.z);
        if (flat.lengthSq() < 1e-4) flat.set(Math.random() - .5, 0, Math.random() - .5);
        flat.normalize();
        const k = THREE.MathUtils.clamp(strength, .6, 3);
        this.setDynamic(true);
        this.body.velocity.set(flat.x * 8 * k, 5 + 3 * k, flat.z * 8 * k);
        this.knocked = { axis: new THREE.Vector3(flat.z, 0, -flat.x), angle: 0, spin: 10 + 6 * k, time: 0, landed: false, still: 0, ko };
        this.reaction = null; this.pendingReaction = null;
        this.pause = 0;
        const lines = line || OUCH;
        if (!ko) this.say(lines[Math.floor(Math.random() * lines.length)], false);
        this.system.world.particles?.spawnPunchImpact?.(this.mesh.position, flat);
        return true;
    }

    touchingGround() {
        const b = this.body;
        if (b.position.y < WALK_Y + 0.08) return true;
        for (const c of this.system.world.physics.world.contacts) {
            if (c.bi === b && -c.ni.y > .5) return true;
            if (c.bj === b && c.ni.y > .5) return true;
        }
        return false;
    }

    updateKnocked(dt) {
        const k = this.knocked, v = this.body.velocity;
        k.time += dt;
        const grounded = this.touchingGround();
        if (!k.landed && grounded && k.time > .2) {
            k.landed = true;
            // Knocked out: come to rest flat on the back instead of upright.
            k.target = Math.ceil(k.angle / (Math.PI * 2)) * Math.PI * 2 + (k.ko ? Math.PI / 2 : 0);
            this.system.world.particles?.spawnLandingDust?.(this.mesh.position.clone().setY(this.mesh.position.y - .4), 8, this.color);
            this.system.world.blood?.spray(this.mesh.position, new THREE.Vector3(this.body.velocity.x, 0, this.body.velocity.z), .4);
        }
        if (k.landed) {
            k.angle += (k.target - k.angle) * Math.min(1, dt * 8);
            if (grounded) { v.x *= Math.max(0, 1 - dt * 5); v.z *= Math.max(0, 1 - dt * 5); }
            k.still += Math.hypot(v.x, v.z) < 1 ? dt : 0;
        } else {
            k.angle += k.spin * dt;
            k.dripIn = (k.dripIn ?? 0) - dt;
            if (k.time < .8 && k.dripIn <= 0) { k.dripIn = .06; this.system.world.blood?.drip(this.mesh.position); }
        }
        if (k.ko && k.landed && k.still > .4) {
            // Out cold: stays down, dizzy, then gets cleared away (a fresh
            // frog appears elsewhere later via recycling).
            this.knocked = null;
            this.down = { time: 0, axis: k.axis, angle: k.target };
            this.say(pick(KO_LINES), false);
            return;
        }
        if (k.landed && k.still > .9 && Math.abs(k.target - k.angle) < .05) {
            // Get up right here, a bit dazed, then walk on from this spot.
            this.knocked = null;
            this.pause = 1 + Math.random() * 1.5;
            if (this.role === 'cop') { this.pause = .6; this.arrest = 0; this.stuckTimer = 0; this.stuckFrom.copy(this.body.position); return; }
            if (this.role === 'driver') { this.pause = .5; this.driverProvoked('hit'); this.stuckTimer = 0; this.stuckFrom.copy(this.body.position); return; }
            this.headBackToSidewalk();
            // Victims respond once back on their feet: brave (or already
            // grudging) frogs fight back, the rest run away.
            if (this.victimOf) {
                const ev = this.victimOf; this.victimOf = null;
                if (ev.attacker === 'player' && (this.bravery + this.grudge * .3 > .55)) this.startReaction('fight', ev);
                else if (ev.attacker === 'player') this.startReaction('flee', ev);
                else if (Math.random() < .5) this.say(pick(DAZED), false);
            } else if (Math.random() < .5) this.say(pick(DAZED), false);
            this.stuckTimer = 0; this.stuckFrom.copy(this.body.position);
        }
    }

    say(text, stop = true) {
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble';
        bubble.textContent = text;
        this.chatDiv.prepend(bubble);
        while (this.chatDiv.children.length > 2) this.chatDiv.lastElementChild.remove();
        bubble.addEventListener('animationend', () => bubble.remove());
        if (stop) this.pause = Math.max(this.pause, 1.5 + text.length * 0.05); // stop to talk
    }

    // ---- per frame -------------------------------------------------------------
    // ---- witness reactions (GTA "shocking events") ----------------------------
    // Decide how this frog responds to an event it perceived.
    perceive(ev) {
        if (this.role !== 'civilian' || this.knocked || this.down || this === ev.victim) return;
        if (this.reaction && this.reaction.priority >= ev.priority) return;
        const p = this.body.position;
        const d = Math.hypot(p.x - ev.position.x, p.z - ev.position.z);
        let type;
        if (ev.type === 'panic') type = Math.random() < .45 ? 'flee' : null;
        else if (ev.type === 'carHit') {
            const r = Math.random();
            type = r < .35 ? 'report' : r < .35 + this.nosiness * .5 ? 'film' : r < .85 ? 'gasp' : 'flee';
        } else {
            // Melee / vandalism by the player.
            const friend = ev.victim && ev.victim !== 'player' && ev.victim.body && Math.hypot(p.x - ev.victimStart.x, p.z - ev.victimStart.z) < 7;
            const r = Math.random();
            if (this.grudge > 0 || (friend && this.bravery > .4) || (this.bravery > .82 && d < 12 && r < .55)) type = 'fight';
            else if (d < 7 && this.bravery < .3 && r < .5) type = 'cower';
            else if (r < .22 + (1 - this.bravery) * .15) type = 'report';
            else if (r < .45 + this.nosiness * .3) type = 'film';
            else type = 'flee';
        }
        if (!type) return;
        // Human reaction time before responding.
        this.pendingReaction = { type, ev, delay: .15 + Math.random() * .6 };
    }

    startReaction(type, ev) {
        const durations = { flee: 5 + Math.random() * 3, cower: 2.5, film: 6 + Math.random() * 4, report: 3.2, gasp: 2.5, fight: 12 };
        this.reaction = { type, ev, time: 0, duration: durations[type], priority: ev.priority, attacks: 0, cooldown: 0, said: false };
        this.pause = 0;
        if (type === 'flee') { this.say(pick(FLEE), false); this.system.emitEvent({ type: 'panic', position: this.body.position.clone(), severity: 0, radius: 10, priority: 0, source: this }); }
        else if (type === 'cower') this.say(pick(COWER), false);
        else if (type === 'film') this.say(pick(FILM), false);
        else if (type === 'report') this.say(pick(ev.type === 'carHit' ? AMBULANCE : REPORT), false);
        else if (type === 'gasp') this.say(pick(AMBULANCE.slice(2)), false);
        else if (type === 'fight') { this.grudge = Math.min(3, this.grudge + 1); this.say(pick(FIGHT), false); }
    }

    // Returns the desired walking velocity while reacting (or null when done).
    react(dt, out) {
        const r = this.reaction, p = this.body.position;
        r.time += dt;
        const threat = r.ev.attacker === 'player' ? this.system.playerPosition() : r.ev.position;
        const awayX = p.x - threat.x, awayZ = p.z - threat.z, dist = Math.hypot(awayX, awayZ) || 1;
        out.set(0, 0, 0);
        this.squash = 1;
        switch (r.type) {
        case 'flee': // sprint away from the threat
            out.set(awayX / dist * 6.5, 0, awayZ / dist * 6.5);
            if (r.time > r.duration || dist > 45) { this.reaction = null; if (Math.random() < .3) this.say(pick(CALM), false); }
            break;
        case 'cower': // duck and shiver, then bolt
            this.squash = .72 + Math.sin(r.time * 40) * .02;
            if (r.time > r.duration) this.startReaction('flee', r.ev);
            break;
        case 'film': // keep a filming distance and face the action
        case 'gasp': {
            const want = r.type === 'film' ? 9 : 6;
            if (dist < want - 2) out.set(awayX / dist * 2.5, 0, awayZ / dist * 2.5);
            else if (dist > want + 4 && r.type === 'film') out.set(-awayX / dist * 2.2, 0, -awayZ / dist * 2.2);
            this.faceTowards(Math.atan2(-awayX, -awayZ), dt);
            if (r.time > r.duration) this.reaction = null;
            break;
        }
        case 'report': // on the phone to the police
            this.faceTowards(Math.atan2(-awayX, -awayZ), dt);
            if (r.time > r.duration) {
                if (r.ev.attacker === 'player') this.system.world.wanted?.report(r.ev.id, r.ev.severity);
                this.startReaction(Math.random() < .5 ? 'film' : 'flee', r.ev);
            }
            break;
        case 'fight': { // chase the attacker and shove them
            const player = this.system.world.localFrog;
            r.cooldown -= dt;
            if (dist > 1.25) out.set(-awayX / dist * 5.2, 0, -awayZ / dist * 5.2);
            if (dist < 1.6 && r.cooldown <= 0 && player && !player.isDead) {
                // Push the player away from this frog.
                player.takeShove?.(new THREE.Vector3(-awayX / dist, 0, -awayZ / dist), 7 + this.bravery * 3);
                this.say(pick(SHOVE), false);
                r.cooldown = 1.1; r.attacks++;
                this.hopAttack = .25;
            }
            if (r.attacks >= 3 || r.time > r.duration || dist > 30) {
                this.reaction = null;
                this.say(r.attacks ? 'And stay down!' : 'Yeah, run!', false);
            }
            break;
        }
        }
        return this.reaction;
    }

    walk(dt) {
        const b = this.body, p = b.position;
        if (this.pendingReaction) {
            this.pendingReaction.delay -= dt;
            if (this.pendingReaction.delay <= 0) { const pr = this.pendingReaction; this.pendingReaction = null; this.startReaction(pr.type, pr.ev); }
        }
        if (this.reaction) {
            const want = this._react ||= new THREE.Vector3();
            if (this.react(dt, want)) {
                if (this.dynamic) {
                    const k = Math.min(1, dt * 10);
                    b.velocity.x += (want.x - b.velocity.x) * k;
                    b.velocity.z += (want.z - b.velocity.z) * k;
                } else { p.x += want.x * dt; p.z += want.z * dt; p.y = WALK_Y; }
                this.moving = want.lengthSq() > .01;
                if (this.moving && this.reaction?.type !== 'film' && this.reaction?.type !== 'gasp') this.faceTowards(Math.atan2(want.x, want.z), dt);
                this.speedNow = want.length();
                return;
            }
            this.headBackToSidewalk();
        }
        this.squash = 1;
        this.speedNow = this.speed;
        const toX = this.target.x - p.x, toZ = this.target.z - p.z;
        const dist = Math.hypot(toX, toZ);
        let vx = 0, vz = 0;
        if (this.pause > 0) this.pause -= dt;
        else if (dist < 0.7) {
            if (this.mode !== 'return' && Math.random() < 0.18) this.pause = 1 + Math.random() * 3;
            if (this.mode === 'return') { this.mode = 'loop'; this.target.copy(this.corner(this.block, this.cornerIndex)); }
            else this.pickNextTarget();
        } else {
            const hurry = 1 + (this.system.world.environment?.state?.rain || 0) * .6; // dash through the rain
            vx = toX / dist * this.speed * hurry; vz = toZ / dist * this.speed * hurry;
            this.speedNow = this.speed * hurry;
        }
        if (this.dynamic) {
            const k = Math.min(1, dt * 10);
            b.velocity.x += (vx - b.velocity.x) * k;
            b.velocity.z += (vz - b.velocity.z) * k;
        } else {
            p.x += vx * dt; p.z += vz * dt; p.y = WALK_Y;
        }
        this.moving = vx !== 0 || vz !== 0;
        if (this.moving) this.faceTowards(Math.atan2(vx, vz), dt);
        // Blocked (wall, parked car...)? Try the other way round the block.
        this.stuckTimer += dt;
        if (this.stuckTimer > 1.6) {
            const moved = Math.hypot(p.x - this.stuckFrom.x, p.z - this.stuckFrom.z);
            if (this.moving && moved < 0.5) {
                this.dir *= -1;
                this.cornerIndex = (this.cornerIndex + this.dir + 4) % 4;
                this.target.copy(this.corner(this.block, this.cornerIndex));
                this.mode = 'loop';
                if (this.dynamic) { b.velocity.x += (Math.random() - .5) * 4; b.velocity.z += (Math.random() - .5) * 4; }
            }
            this.stuckTimer = 0; this.stuckFrom.copy(p);
        }
    }

    faceTowards(yaw, dt) {
        if (this.yaw === undefined) { this.yaw = yaw; return; }
        let d = yaw - this.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        this.yaw += d * Math.min(1, dt * 8);
    }

    syncMesh(dt, tumbling) {
        const p = this.body.position;
        // Sidewalks are visual only (no collider); lift the model onto them.
        const lx = Math.abs(p.x - this.block.x), lz = Math.abs(p.z - this.block.z);
        // (Dynamic NPCs stand on the sidewalk collider already.)
        const onBlock = !this.dynamic && lx < CITY.block / 2 && lz < CITY.block / 2 && p.y < WALK_Y + .3;
        this.mesh.position.set(p.x, p.y + (onBlock ? .12 : 0), p.z);
        if (this.moving && !tumbling) this.phase += dt * (this.speedNow || this.speed) * 4.5;
        const hop = this.moving && !tumbling ? Math.abs(Math.sin(this.phase)) * 0.18 : 0;
        this.bodyGroup.position.y = THREE.MathUtils.lerp(this.bodyGroup.position.y, hop, Math.min(1, dt * 12));
        this.bodyGroup.scale.y = THREE.MathUtils.lerp(this.bodyGroup.scale.y, this.squash ?? 1, Math.min(1, dt * 14));
        if (this.hopAttack > 0) { this.hopAttack -= dt; this.bodyGroup.position.y += Math.sin(this.hopAttack / .25 * Math.PI) * .4; }
        this.mesh.quaternion.setFromAxisAngle(_yAxis, this.yaw ?? 0);
        const lying = this.knocked || this.down;
        if (tumbling && lying) this.mesh.quaternion.premultiply(_tq.setFromAxisAngle(lying.axis, lying.angle));
        for (const leg of this.legs) leg.mesh.rotation.x = leg.base + (this.moving && !tumbling ? Math.sin(this.phase * 2) * 0.45 * leg.side : 0);
    }

    update(dt, player) {
        const p = this.body.position;
        const dx = player.x - p.x, dz = player.z - p.z;
        const dist2 = dx * dx + dz * dz;
        this.setDynamic(this.role !== 'civilian' || !!this.knocked || dist2 < Config.npcPhysicsRadius * Config.npcPhysicsRadius);
        if (this.down) {
            this.moving = false;
            this.down.time += dt;
            const v = this.body.velocity; v.x *= .9; v.z *= .9;
            if (this.down.time > Config.npcDownTime) {
                if (this.role === 'cop') { this.system.removeCop(this); return; }
                if (this.role === 'driver') { this.system.removeDriver(this); return; }
                this.spawn(this.system.pickBlock(player, 50, Config.npcRadius * .85));
                return;
            }
        } else if (this.knocked) { this.moving = false; this.updateKnocked(dt); }
        else if (this.role === 'cop') this.copWalk(dt);
        else if (this.role === 'driver') this.driverWalk(dt);
        else this.walk(dt);
        if (!this.active) return; // a cop may have clocked out
        this.syncMesh(dt, !!this.knocked || !!this.down);
        if (this.role !== 'civilian') {
            const draw = Math.min(Config.viewDistance, Config.npcDrawDistance);
            this.mesh.visible = dist2 < draw * draw;
            this.setShadows(dist2 < 30 * 30);
            this.chat.visible = this.mesh.visible && dist2 < Config.chatBubbleDistance * Config.chatBubbleDistance;
            return;
        }

        const draw = Math.min(Config.viewDistance, Config.npcDrawDistance);
        this.mesh.visible = dist2 < draw * draw; // tiny at range; saves draw calls
        this.setShadows(dist2 < 30 * 30);
        // CSS2D labels ignore their parent's visibility, so the bubble needs
        // its own distance check (otherwise it shows from across the city).
        this.chat.visible = this.mesh.visible && dist2 < Config.chatBubbleDistance * Config.chatBubbleDistance;
        // Slow recovery for frogs that weren't knocked out.
        if (!this.down && this.health < (this.role === 'cop' ? Config.copHealth : Config.npcHealth) && performance.now() - this.lastHurt > 10000) this.health += 5 * dt;
        if (this.knocked || this.down || this.reaction || this.pendingReaction) return;
        // Greet the player when they hop close; complain when bumped.
        const now = performance.now();
        if (dist2 < 1.4 && now - this.greetedAt > 4000) { this.greetedAt = now; this.say(BUMPS[Math.floor(Math.random() * BUMPS.length)]); return; }
        if (dist2 < 25 && now - this.greetedAt > 25000) { this.greetedAt = now; this.say(GREETINGS[Math.floor(Math.random() * GREETINGS.length)]); return; }
        this.chatIn -= dt;
        if (this.chatIn <= 0) {
            this.chatIn = 10 + Math.random() * 22;
            if (dist2 < 60 * 60) this.say(this.system.chatterLine());
        }
    }
}

export { HIT_BY_CAR };

export class NpcSystem {
    constructor(world) {
        this.world = world;
        this.npcs = [];
        this.blocks = [];
        this.blockIndex = new Map();
        for (let i = CITY.minI; i <= CITY.maxI; i++) for (let j = CITY.minJ; j <= CITY.maxJ; j++) {
            const block = { i, j, x: i * CITY.pitch, z: j * CITY.pitch };
            this.blocks.push(block);
            this.blockIndex.set(i + ',' + j, block);
        }
        for (let k = 0; k < Config.npcCount; k++) this.npcs.push(new Npc(this, k));
        this.cops = [];
        this.all = [...this.npcs];
        this.checkTimer = 0;
    }

    spawnCop(position) {
        let cop = this.cops.find(c => !c.active);
        if (!cop) {
            if (this.cops.length >= Config.policeMaxCops) return null;
            cop = new Npc(this, 1000 + this.cops.length, 'cop');
            this.cops.push(cop);
        }
        cop.buildModel();
        cop.spawnAt(position, this.nearestBlock(position) || this.blocks[0]);
        this.all = this.activeAll();
        return cop;
    }

    // The driver of a kicked car climbs out next to it.
    spawnDriver(position, car) {
        this.drivers ||= [];
        let d = this.drivers.find(x => !x.active);
        if (!d) {
            if (this.drivers.length >= 4) return null;
            d = new Npc(this, 2000 + this.drivers.length * 3 + Math.floor(Math.random() * 3), 'driver');
            this.drivers.push(d);
        }
        d.buildModel();
        d.spawnAt(position, this.nearestBlock(position) || this.blocks[0]);
        d.mode = 'driver'; d.speed = 5.4 + Math.random() * .8;
        d.health = Config.npcHealth;
        d.car = car;
        d.driverState = 'confront'; d.driverTime = 0;
        d.shoves = 0; d.maxShoves = 2 + Math.floor(Math.random() * 2);
        d.rage = car.kicks > 1 ? 1 : 0; d.scared = false;
        d.cooldown = .4; d.shoutIn = 1.2; d.leaveDir = null;
        d.pause = .25;
        this.all = this.activeAll();
        return d;
    }

    removeDriver(d) {
        if (d.car) this.world.traffic?.driverLost(d.car, d);
        d.car = null;
        d.despawn();
        this.all = this.activeAll();
    }

    activeAll() {
        return [...this.npcs, ...this.cops.filter(c => c.active), ...(this.drivers || []).filter(c => c.active)];
    }

    removeCop(cop) {
        cop.despawn();
        cop.leaveDir = null;
        this.all = this.activeAll();
    }

    blockAt(i, j) { return this.blockIndex.get(i + ',' + j) || null; }

    nearestBlock(p) {
        return this.blockAt(Math.round(p.x / CITY.pitch), Math.round(p.z / CITY.pitch));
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
        const hits = [];
        for (const npc of this.all) {
            if (!npc.active || !npc.mesh.visible) continue;
            const d = npc.mesh.position.distanceTo(position);
            if (d < radius + .6) {
                const away = npc.mesh.position.clone().sub(position).setY(0);
                const dir = direction.clone().setY(0).normalize().multiplyScalar(.7).add(away.normalize().multiplyScalar(.3));
                if (npc.knock(dir, 1.2, null, 32 + Math.random() * 18)) { hits.push(npc); this.world.blood?.spray(npc.mesh.position, dir, npc.health <= 0 ? 1.8 : 1); }
            }
        }
        // Witnesses: a fight broke out here.
        for (const npc of hits) {
            const knockedOut = npc.health <= 0;
            if (npc.role === 'cop') {
                // Assaulting an officer: no witness needed, instant extra star(s).
                if (!knockedOut) npc.say(pick(COP_HIT), false);
                this.world.wanted?.report('cop-' + (++eventCounter), knockedOut ? 2 : 1);
                continue;
            }
            // Knocking someone out is a bigger crime than a scuffle.
            const ev = this.emitEvent({ type: 'melee', position: npc.body.position.clone(), victim: npc, attacker: 'player', severity: knockedOut ? 2 : 1 });
            npc.victimOf = ev;
        }
        return hits.length > 0;
    }

    // Small talk that fits the weather and the time of day.
    chatterLine() {
        const s = this.world.environment?.state, r = Math.random();
        if (s) {
            if (s.storm > .5 && r < .6) return pick(STORM_LINES);
            if (s.rain > .3 && r < .55) return pick(RAIN_LINES);
            if (s.fog > .5 && r < .5) return pick(FOG_LINES);
            if (s.daylight < .3 && r < .4) return pick(NIGHT_LINES);
        }
        return pick(LINES);
    }

    // A thunderclap: frogs nearby jump out of their skin.
    onThunder(distance) {
        if (distance > .55) return;
        const player = this.playerPosition();
        for (const npc of this.npcs) {
            if (!npc.active || npc.knocked || npc.down || npc.reaction || !npc.mesh.visible) continue;
            const d2 = (npc.body.position.x - player.x) ** 2 + (npc.body.position.z - player.z) ** 2;
            if (d2 > 40 * 40 || Math.random() > .45) continue;
            npc.say(pick(THUNDER_LINES), false);
            npc.hopAttack = .25; // little startled hop
        }
    }

    playerPosition() {
        return this.world.localFrog?.body?.position || this.world.camera.position;
    }

    /**
     * Broadcast a "shocking event" (GTA-style). Every NPC in range that can
     * see it (line of sight, not behind a building) reacts after a short,
     * human reaction delay according to its personality.
     *   type: 'melee' | 'vandal' | 'carHit' | 'panic'
     */
    emitEvent({ type, position, victim = null, attacker = null, severity = 1, radius = null, priority = null, source = null }) {
        if (!position || !Number.isFinite(position.x + position.y + position.z)) return null;
        const ev = {
            id: ++eventCounter, type, position: position.clone ? position.clone() : new THREE.Vector3(position.x, position.y, position.z),
            victim, attacker, severity, priority: priority ?? (type === 'panic' ? 0 : type === 'carHit' ? 1 : 2),
            radius: radius ?? (type === 'carHit' ? 30 : type === 'vandal' ? 18 : 26),
            victimStart: victim?.body?.position ? victim.body.position.clone() : position,
        };
        const blockers = this.world.cameraBlockers || [];
        const ray = this._ray ||= new THREE.Raycaster();
        const from = new THREE.Vector3(), dir = new THREE.Vector3();
        for (const npc of this.npcs) {
            if (!npc.active || npc === source || npc === victim) continue;
            const p = npc.body.position;
            const d = Math.hypot(p.x - ev.position.x, p.z - ev.position.z);
            if (d > ev.radius) continue;
            // Can they see it? (cheap: only for frogs in range)
            if (type !== 'panic' && d > 4 && blockers.length) {
                from.set(p.x, p.y + .6, p.z);
                dir.set(ev.position.x - from.x, ev.position.y + .6 - from.y, ev.position.z - from.z);
                const len = dir.length(); dir.divideScalar(len);
                ray.set(from, dir); ray.far = len - .5;
                if (ray.intersectObjects(blockers, false).length) continue;
            }
            npc.perceive(ev);
        }
        return ev;
    }

    update(dt) {
        const player = this.world.localFrog?.mesh?.position || this.world.camera.position;
        if (!Frog.modelGeometry || !dt) return;
        const keep = Config.npcRadius;
        // Recycle frogs that drifted too far (checked a few times a second).
        this.checkTimer -= dt;
        const recycle = this.checkTimer <= 0;
        if (recycle) this.checkTimer = 0.5;
        for (const cop of this.cops) if (cop.active) cop.update(dt, player);
        for (const d of this.drivers || []) if (d.active) d.update(dt, player);
        for (const npc of this.npcs) {
            npc.buildModel();
            if (!npc.active) { npc.spawn(this.pickBlock(player, 0, keep * 0.8)); continue; }
            // Safety net: a non-finite physics state would poison every
            // distance check (and broadcast bogus events). Respawn instead.
            const bp = npc.body.position, bv = npc.body.velocity;
            if (!Number.isFinite(bp.x + bp.y + bp.z + bv.x + bv.y + bv.z)) { npc.spawn(this.pickBlock(player, 30, keep * 0.85)); continue; }
            if (recycle && !npc.knocked) {
                const d = Math.hypot(npc.body.position.x - player.x, npc.body.position.z - player.z);
                if (d > keep || npc.body.position.y < -20) npc.spawn(this.pickBlock(player, 50, keep * 0.85));
            }
            npc.update(dt, player);
        }
    }
}
