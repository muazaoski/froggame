// Ah Long, the loan shark. Unpaid fines and hospital bills put you in debt
// (cash below $0); the server notes when that started. Stay in debt too
// long and it escalates, like debt collectors in games usually do:
//   after 2 min   texts on your phone, and "BAYAR HUTANG!" sprayed across
//                 your garage wall with what you owe
//   after 5 min   while you're out in the city, Ah Long comes for you: a
//                 shark-finned frog in shades with a pistol. Every shot is
//                 telegraphed (he stops, racks the slide, a red laser finds
//                 you for most of a second) and bullets are visible tracers,
//                 so you can dodge, hide or punch him down.
// He leaves when you're paid up (cash back to $0 or more), when you go
// indoors, after two bursts, or once he's knocked you out; then he leaves
// you alone for a few minutes. He's local to you: other players don't see him.
import * as THREE from 'three/webgpu';
import { GARAGE } from './Garage.js';
import { money } from './Deliveries.js';

const WARN_AFTER = 120, HUNT_AFTER = 300;     // seconds in debt
const BULLET_SPEED = 30, DAMAGE = 12, AIM_TIME = .9, BURSTS = 2, SHOTS = 3;
const THREATS = ["Where's my money, frog?!", 'Ah Long wants his money!', 'You think you can hide?', 'Pay up!', 'Interest is going up, ah!'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class LoanShark {
    constructor(world, deliveries) {
        this.world = world;
        this.deliveries = deliveries;
        this.shark = null;
        this.cooldown = 15;
        this.warnedAt = -1e9;
        this.bullets = [];
        this.graffitiOwe = 0;
    }

    // Seconds you've been in debt (0 if you aren't).
    get debtAge() {
        const since = this.deliveries.upgrades?._debtSince, cash = this.deliveries.wallet?.money ?? 0;
        return since && cash < 0 ? Math.max(0, (Date.now() - since) / 1000) : 0;
    }
    get owe() { return Math.max(0, -(this.deliveries.wallet?.money ?? 0)); }

    update(dt) {
        const w = this.world, age = this.debtAge, frog = w.localFrog;
        this.updateGraffiti(age >= WARN_AFTER ? this.owe : 0);
        const now = performance.now();
        if (age >= WARN_AFTER && now - this.warnedAt > 150000 && !w.inGarage) {
            this.warnedAt = now;
            w.audio?.play?.('notify', { volume: .7, randomizePitch: false });
            w.showToast?.(`📱 Ah Long: "You owe me ${money(this.owe)}, frog. Pay up, or I come find you." 🦈`);
        }
        // Time for a visit?
        if (!this.shark && age >= HUNT_AFTER && frog?.body && !frog.isDead && !w.inGarage) {
            this.cooldown -= dt;
            if (this.cooldown <= 0) this.send();
        }
        // Going indoors (garage, shop, cell, hospital) shakes him off.
        if (this.shark && w.inGarage) w.npcs?.removeShark(this.shark);
        this.updateBullets(dt);
        this.updateLaser();
    }

    send() {
        const w = this.world, p = w.localFrog.body.position;
        const a = Math.random() * Math.PI * 2;
        const at = new THREE.Vector3(p.x + Math.cos(a) * 24, 0, p.z + Math.sin(a) * 24);
        const npc = w.npcs?.spawnShark?.(at);
        if (!npc) { this.cooldown = 10; return; }
        npc.ah = { state: 'approach', t: 0, bursts: 0, shots: 0, shotIn: 0, shoutIn: .3, got: false };
        this.shark = npc;
        w.audio?.play?.('notify', { volume: .8, randomizePitch: false });
        w.showToast?.(`🦈 Ah Long is coming for his ${money(this.owe)}! Pay up, hide indoors, or fight.`);
    }

    onGone(npc) {
        if (npc !== this.shark) return;
        this.cooldown = npc.ah?.got ? 240 : 150;
        this.shark = null;
        this.setLaser(null);
    }

    // ---- his brain (called from NpcSystem for role 'shark') ----------------------
    walk(npc, dt) {
        const w = this.world, frog = w.localFrog, t = frog?.body?.position, p = npc.body.position, s = npc.ah ||= { state: 'leave', t: 0 };
        let vx = 0, vz = 0;
        s.t += dt;
        const dx = t ? t.x - p.x : 0, dz = t ? t.z - p.z : 0, dist = t ? Math.hypot(dx, dz) : Infinity;
        const paid = (this.deliveries.wallet?.money ?? 0) >= 0;
        if (frog?.isDead && s.state !== 'leave') s.got = true;
        if (s.state !== 'leave' && (!t || frog.isDead || w.inGarage || paid || dist > 70)) {
            s.state = 'leave'; s.t = 0; this.setLaser(null);
            npc.say(paid ? 'Pleasure doing business. 💰' : s.got ? 'That\'s interest. See you, frog.' : 'Next time, frog.', false);
        }
        const face = () => { if (t) npc.faceTowards(Math.atan2(dx, dz), dt * 2); };
        switch (s.state) {
        case 'approach':
            if (dist > 10) { vx = dx / dist * npc.speed; vz = dz / dist * npc.speed; face(); }
            else { s.state = 'aim'; s.t = 0; w.audio?.playSpatial?.('gun_cock', p, { volume: 1, refDistance: 10 }); npc.say('Last warning!', false); }
            s.shoutIn -= dt;
            if (s.shoutIn <= 0) { s.shoutIn = 3 + Math.random() * 2; npc.say(pick(THREATS), false); }
            break;
        case 'aim': // the tell: he stands still and the laser finds you
            face();
            this.setLaser(npc);
            if (s.t > AIM_TIME) { s.state = 'shoot'; s.t = 0; s.shots = 0; s.shotIn = 0; }
            break;
        case 'shoot':
            face();
            this.setLaser(npc);
            s.shotIn -= dt;
            if (s.shotIn <= 0 && s.shots < SHOTS) { this.fire(npc); s.shots++; s.shotIn = .24; }
            if (s.shots >= SHOTS && s.shotIn <= 0) {
                this.setLaser(null);
                s.bursts++;
                s.state = s.bursts >= BURSTS ? 'leave' : 'cool'; s.t = 0;
                if (s.state === 'leave') npc.say('Tomorrow, double!', false);
            }
            break;
        case 'cool': { // sidestep, keep his distance, then aim again
            const side = (npc.index % 2 ? 1 : -1);
            const want = dist < 8 ? -1 : dist > 13 ? 1 : 0;
            vx = (-dz / dist * side * 3) + dx / dist * want * 4; vz = (dx / dist * side * 3) + dz / dist * want * 4;
            face();
            if (s.t > 2.2) { s.state = dist < 15 ? 'aim' : 'approach'; s.t = 0; if (s.state === 'aim') w.audio?.playSpatial?.('gun_cock', p, { volume: 1, refDistance: 10 }); }
            break;
        }
        default: { // leave
            const ax = -dx / (dist || 1), az = -dz / (dist || 1);
            vx = (isFinite(ax) ? ax : 1) * 4.5; vz = (isFinite(az) ? az : 0) * 4.5;
            npc.faceTowards(Math.atan2(vx, vz), dt);
            if (s.t > 7 || dist > 50) { this.world.npcs.removeShark(npc); return; }
        }
        }
        const b = npc.body, k = Math.min(1, dt * 10);
        b.velocity.x += (vx - b.velocity.x) * k;
        b.velocity.z += (vz - b.velocity.z) * k;
        npc.moving = vx !== 0 || vz !== 0;
        npc.speedNow = Math.hypot(vx, vz);
    }

    muzzle(npc) {
        const m = new THREE.Vector3();
        if (npc.gun) { npc.gun.updateWorldMatrix(true, false); npc.gun.getWorldPosition(m); }
        else m.copy(npc.mesh.position).add(new THREE.Vector3(0, .6, 0));
        return m;
    }

    // ---- shots ----------------------------------------------------------------------
    fire(npc) {
        const w = this.world, frog = w.localFrog;
        if (!frog?.body) return;
        const from = this.muzzle(npc);
        const aim = new THREE.Vector3(frog.body.position.x, frog.body.position.y + .2, frog.body.position.z);
        const dir = aim.sub(from).normalize();
        dir.x += (Math.random() - .5) * .07; dir.y += (Math.random() - .5) * .04; dir.z += (Math.random() - .5) * .07; dir.normalize();
        let b = this.bullets.find(x => !x.mesh.visible);
        if (!b) {
            this.tracerMat ||= new THREE.MeshBasicNodeMaterial({ color: 0xffe066 });
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(.06, .06, .7), this.tracerMat);
            mesh.raycast = () => {};
            w.scene.add(mesh);
            this.bullets.push(b = { mesh, vel: new THREE.Vector3(), life: 0 });
        }
        b.mesh.visible = true; b.life = 1.6;
        b.mesh.position.copy(from);
        b.vel.copy(dir).multiplyScalar(BULLET_SPEED);
        b.mesh.lookAt(from.clone().add(dir));
        w.audio?.playSpatial?.('gunshot', from, { volume: 1.1, refDistance: 14, maxVoices: 3 });
        w.npcs?.emitEvent?.({ type: 'panic', position: from.clone(), severity: 1, radius: 26, priority: 1 });
        w.triggerScreenShake?.(.05, .08);
    }

    updateBullets(dt) {
        const frog = this.world.localFrog, fp = frog?.body?.position;
        for (const b of this.bullets) {
            if (!b.mesh.visible) continue;
            b.life -= dt;
            const prev = b.mesh.position.clone();
            b.mesh.position.addScaledVector(b.vel, dt);
            if (b.life <= 0 || b.mesh.position.y < -.5) { b.mesh.visible = false; continue; }
            // Hit test along the step (no tunnelling at 30 m/s).
            if (fp && !frog.isDead && !this.world.inGarage) {
                const seg = b.mesh.position.clone().sub(prev), len = seg.length() || 1e-6;
                const c = new THREE.Vector3(fp.x, fp.y + .1, fp.z);
                const tt = THREE.MathUtils.clamp(c.clone().sub(prev).dot(seg) / (len * len), 0, 1);
                const closest = prev.clone().addScaledVector(seg, tt);
                if (closest.distanceTo(c) < .62) {
                    b.mesh.visible = false;
                    const dir = b.vel.clone().setY(0).normalize();
                    frog.hurt?.(DAMAGE, 'shot');
                    // A knock back, not a shove (takeShove would add its own damage).
                    const v = frog.body.velocity; v.x += dir.x * 3.5; v.z += dir.z * 3.5; v.y = Math.max(v.y, 2.5);
                    frog.showHitTint?.();
                    this.world.triggerScreenShake?.(.12, .12);
                    this.world.blood?.spray(closest, dir, 1.2);
                    this.world.audio?.playSpatial?.('punch', closest, { volume: .7 });
                }
            }
        }
    }

    // ---- the laser tell ------------------------------------------------------------
    setLaser(npc) { this.laserFrom = npc; if (!npc && this.laser) this.laser.visible = false; }
    updateLaser() {
        const npc = this.laserFrom, frog = this.world.localFrog;
        if (!npc || !npc.active || !frog?.body) { if (this.laser) this.laser.visible = false; return; }
        if (!this.laser) {
            this.laser = new THREE.Mesh(new THREE.BoxGeometry(.035, .035, 1), new THREE.MeshBasicNodeMaterial({ color: 0xff2a2a, transparent: true, opacity: .8, depthWrite: false }));
            this.laser.raycast = () => {};
            this.world.scene.add(this.laser);
        }
        const from = this.muzzle(npc), to = new THREE.Vector3(frog.body.position.x, frog.body.position.y + .2, frog.body.position.z);
        const len = from.distanceTo(to);
        this.laser.visible = true;
        this.laser.position.copy(from).lerp(to, .5);
        this.laser.scale.set(1, 1, len);
        this.laser.lookAt(to);
        this.laser.material.opacity = .45 + .45 * Math.abs(Math.sin(performance.now() / 60));
    }

    // ---- garage wall graffiti --------------------------------------------------------
    updateGraffiti(owe) {
        const room = this.world.garage?.room;
        if (!room) return;
        owe = Math.round(owe);
        if (owe === this.graffitiOwe) return;
        this.graffitiOwe = owe;
        if (!this.graffiti) {
            this.graffitiCanvas = document.createElement('canvas'); this.graffitiCanvas.width = 1024; this.graffitiCanvas.height = 400;
            this.graffitiTex = new THREE.CanvasTexture(this.graffitiCanvas); this.graffitiTex.colorSpace = THREE.SRGBColorSpace;
            this.graffiti = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.75), new THREE.MeshBasicNodeMaterial({ map: this.graffitiTex, transparent: true, depthWrite: false }));
            this.graffiti.position.set(-1.7, 2.2, -GARAGE.d / 2 + .16); // the room is built around its centre; clear of the neon sign
            this.graffiti.raycast = () => {};
            room.add(this.graffiti);
        }
        this.graffiti.visible = owe > 0;
        if (owe <= 0) return;
        const g = this.graffitiCanvas.getContext('2d'), W = 1024, H = 400;
        g.clearRect(0, 0, W, H);
        const spray = (text, x, y, size, rot, color) => {
            g.save(); g.translate(x, y); g.rotate(rot);
            g.font = `900 ${size}px Impact, "Arial Black", sans-serif`; g.textAlign = 'center';
            g.fillStyle = color; g.shadowColor = color; g.shadowBlur = 10;
            for (let k = 0; k < 3; k++) g.fillText(text, (Math.random() - .5) * 4, (Math.random() - .5) * 4);
            g.restore();
            // drips
            g.fillStyle = color;
            for (let k = 0; k < 9; k++) { const dx = x + (Math.random() - .5) * size * text.length * .5, len = 20 + Math.random() * 60; g.fillRect(dx, y + 6, 4 + Math.random() * 3, len); g.beginPath(); g.arc(dx + 3, y + 6 + len, 5, 0, 7); g.fill(); }
        };
        spray('BAYAR HUTANG!', W * .5, 170, 150, -.06, '#e8202a');
        spray(`YOU OWE ${money(owe)}  -AH LONG`, W * .55, 320, 64, .03, '#15131c');
        this.graffitiTex.needsUpdate = true;
    }
}
