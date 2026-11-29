// The odd jobs that make a delivery more than A to B:
//
// Door notes (some orders come with one; shown on the order card and HUD):
//   🤫 sleeping  "Baby sleeping": honk near the house or ride up to the door
//                on your scooter and the baby wakes: no tip. Walk up quietly
//                and you knock instead of ringing.
//   🪜 balcony   "Leave it on the balcony": the drop-off is upstairs; hop up
//                the crates stacked by the door.
//   ☕ chatty    "Aunty wants to chat": she keeps you at the door a few
//                seconds, then tips extra.
// Durian: while you carry one, pedestrians nearby gag and run, green stink
// trails behind you, and UNIHOP won't let you in (see Store.js).
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { toonMaterial } from './ToonStyle.js';
import { CITY } from './CityGenerator.js';

export const NOTES = {
    sleeping: { icon: '🤫', short: 'Baby sleeping', text: 'Baby sleeping: no horn, no scooter at the door. Walk up and knock.' },
    balcony: { icon: '🪜', short: 'Balcony drop', text: 'Leave it on the balcony upstairs: hop up the crates by the door.' },
    chatty: { icon: '☕', short: 'Aunty wants to chat', text: 'Aunty wants to chat: stay a moment at the door for a bigger tip.' },
};
export function pickNote() {
    const r = Math.random();
    return r < .14 ? 'sleeping' : r < .26 ? 'balcony' : r < .36 ? 'chatty' : null;
}
const DURIAN_LINES = ['EUGH, durian!', 'What is that SMELL?!', 'My eyes!', 'Not in my street!', 'Who ordered durian?!', 'Run!'];
const CHAT = (name) => [`${name}: Wah, so fast! Come, come.`, `${name}: You eat already? So thin lah.`, `${name}: Here, extra for you. Ride safe ah!`];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class JobExtras {
    constructor(deliveries) {
        this.d = deliveries;
        this.stinkIn = 0;
        this.wisps = [];
    }
    get world() { return this.d.world; }

    // The job has a durian in the bag and it's out of the restaurant.
    carryingDurian(j = this.d.job) { return !!j && j.stage !== 'pickup' && !!j.items?.some(i => i.stinky); }

    onAccept(j) { if (j.note === 'balcony') this.buildBalcony(j.house); }
    onEnd(j) { if (!j || j.note === 'balcony') this.removeBalcony(); this.chat = null; }

    // Horn pressed: a sleeping baby nearby wakes up.
    onHonk(pos) {
        for (const j of this.d.jobs || []) {
            if (j.note !== 'sleeping' || j.stage !== 'dropoff' || j.woke) continue;
            if (Math.hypot(pos.x - j.house.door.x, pos.z - j.house.door.z) < 35) this.wake(j, 'Your horn woke the baby');
        }
    }
    wake(j, why) {
        j.woke = true;
        this.world.showToast?.(`😭 WAAAH! ${why}. No tip this time.`);
        this.world.audio?.play?.('fail', { volume: .6, randomizePitch: false });
        this.d.changed?.();
    }

    update(dt, j, p, first = true) {
        // Sleeping baby: riding the scooter right up to the door wakes it too.
        if (j.note === 'sleeping' && j.stage === 'dropoff' && !j.woke && this.world.localFrog?.isRidingScooter
            && Math.hypot(p.x - j.house.door.x, p.z - j.house.door.z) < 9) this.wake(j, 'The scooter woke the baby');
        if (this.carryingDurian(j)) this.stink(dt, p);
        if (first) this.updateWisps(dt);
    }

    // Is the frog where this order gets handed over? (Also runs Aunty's chat.)
    ready(j, p, near) {
        if (j.note === 'balcony' && this.balcony) {
            const b = this.balcony.spot;
            return Math.hypot(p.x - b.x, p.z - b.z) < 1.7 && p.y > 1.95;
        }
        if (!near) { if (this.chat && !this.chat.done) this.chat = null; return false; }
        if (j.note !== 'chatty') return true;
        if (!this.chat) {
            const frog = this.world.localFrog, lines = CHAT(j.customer);
            this.chat = { t: 0, done: false };
            if (frog) { frog.body.velocity.set(0, frog.body.velocity.y, 0); frog.arrestedUntil = performance.now() + 3600; }
            lines.forEach((l, i) => setTimeout(() => this.world.showToast?.(l), i * 1200));
            this.world.audio?.play?.('doorbell', { volume: .7, randomizePitch: false });
            setTimeout(() => { if (this.chat) this.chat.done = true; }, 3600);
            return false;
        }
        return this.chat.done;
    }

    // ---- durian -------------------------------------------------------------------
    stink(dt, p) {
        this.stinkIn -= dt;
        this.puffIn = (this.puffIn || 0) - dt;
        if (this.puffIn <= 0) { this.puffIn = .18; this.puff(p); }
        if (this.stinkIn > 0) return;
        this.stinkIn = .35;
        for (const npc of this.world.npcs?.npcs || []) {
            if (!npc.active || npc.down || npc.knocked || npc.reaction?.type === 'flee') continue;
            const q = npc.body?.position;
            if (!q || Math.hypot(q.x - p.x, q.z - p.z) > 7) continue;
            npc.startReaction?.('flee', { type: 'durian', position: new THREE.Vector3(p.x, p.y, p.z), attacker: 'player', priority: 0 });
            npc.say?.(pick(DURIAN_LINES), false);
        }
    }

    wispMaterial() {
        if (this.wispMat) return this.wispMat;
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const g = c.getContext('2d');
        g.strokeStyle = 'rgba(150,200,60,.9)'; g.lineWidth = 6; g.lineCap = 'round';
        g.beginPath(); g.moveTo(32, 58); g.bezierCurveTo(10, 44, 54, 30, 30, 18); g.bezierCurveTo(20, 12, 34, 6, 38, 4); g.stroke();
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        return (this.wispMat = new THREE.SpriteNodeMaterial({ map: t, transparent: true, depthWrite: false }));
    }
    puff(p) {
        let s = this.wisps.find(w => !w.sprite.visible);
        if (!s) {
            if (this.wisps.length >= 14) return;
            const sprite = new THREE.Sprite(this.wispMaterial().clone());
            sprite.raycast = () => {};
            this.world.scene.add(sprite);
            this.wisps.push(s = { sprite, t: 0 });
        }
        s.t = 0; s.sprite.visible = true;
        s.sprite.position.set(p.x + (Math.random() - .5) * .8, p.y + .6, p.z + (Math.random() - .5) * .8);
        s.sprite.scale.setScalar(.5);
    }
    updateWisps(dt) {
        for (const w of this.wisps) {
            if (!w.sprite.visible) continue;
            w.t += dt;
            w.sprite.position.y += dt * .9;
            w.sprite.scale.setScalar(.5 + w.t * .6);
            w.sprite.material.opacity = Math.max(0, 1 - w.t / 1.4);
            if (w.t > 1.4) w.sprite.visible = false;
        }
    }

    // ---- balcony --------------------------------------------------------------------
    // A small balcony over the customer's door, with two crates to hop up.
    buildBalcony(house) {
        this.removeBalcony();
        const door = house.door, [bi, bj] = house.block || [Math.round(door.x / CITY.pitch), Math.round(door.z / CITY.pitch)];
        const Y = door.y || 0; // houses up on Bukit Katak
        const cx = bi * CITY.pitch, cz = bj * CITY.pitch, dx = door.x - cx, dz = door.z - cz;
        // Outward from the building: the door's dominant side of its block.
        const out = Math.abs(dx) > Math.abs(dz) ? new THREE.Vector3(Math.sign(dx), 0, 0) : new THREE.Vector3(0, 0, Math.sign(dz));
        const side = new THREE.Vector3(-out.z, 0, out.x);
        const group = new THREE.Group(); group.name = 'Balcony';
        const bodies = [], phys = this.world.physics;
        const wood = toonMaterial({ color: 0xb07a4f }), rail = toonMaterial({ color: 0xf6f0e4 }), crate = toonMaterial({ color: 0xd9a25f });
        const put = (w, h, d, mat, at, y, collide = true) => {
            const along = Math.abs(out.x) > 0; // box dims in world axes
            const sx = along ? d : w, sz = along ? w : d;
            const m = new THREE.Mesh(new THREE.BoxGeometry(sx, h, sz), mat);
            m.position.set(at.x, y + Y, at.z); m.castShadow = true; m.receiveShadow = true; group.add(m);
            if (collide) { const b = new CANNON.Body({ mass: 0, material: phys.groundMaterial, shape: new CANNON.Box(new CANNON.Vec3(sx / 2, h / 2, sz / 2)) }); b.position.set(at.x, y + Y, at.z); phys.world.addBody(b); bodies.push(b); }
            return m;
        };
        const at = (o, s) => new THREE.Vector3(door.x + out.x * o + side.x * s, 0, door.z + out.z * o + side.z * s);
        const deck = at(-.4, 0);
        put(2.8, .2, 2, wood, deck, 2.2);                       // the deck (a crate-hop up: frogs jump ~1.1 m)
        put(2.8, .7, .08, rail, at(.55, 0), 2.65, false);       // front rail (you can hop over it)
        for (const s of [-1.4, 1.4]) put(.08, .7, 2, rail, at(-.4, s), 2.65, false);
        for (const s of [-1.3, 1.3]) put(.12, 2.1, .12, wood, at(.5, s), 1.05, false); // posts
        put(1.1, 1.6, 1.1, crate, at(.2, 2.1), .8);           // tall crate, right by the deck
        put(1.1, .8, 1.1, crate, at(.9, 3.2), .4);            // short crate, the first step
        // A little parcel mat to aim for.
        const mat = new THREE.Mesh(new THREE.BoxGeometry(.9, .03, .9), toonMaterial({ color: 0x23b5a5 }));
        mat.position.set(deck.x, 2.32 + Y, deck.z); group.add(mat);
        this.world.scene.add(group);
        this.balcony = { group, bodies, spot: { x: deck.x, z: deck.z } };
    }
    removeBalcony() {
        const b = this.balcony;
        if (!b) return;
        this.world.scene.remove(b.group);
        b.group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
        for (const body of b.bodies) this.world.physics.world.removeBody(body);
        this.balcony = null;
    }
}
