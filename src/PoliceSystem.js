// Frog police (GTA-style). Wanted stars dispatch cruisers (one per star)
// that route through the street grid toward you with lights and siren.
// Near you they stop and cops jump out to chase you on foot; a cop who stays
// on you long enough arrests you (BUSTED). Break line of sight and the stars
// flash: stay hidden long enough and you lose them.
import * as THREE from 'three/webgpu';
import { Config } from './Config.js';

const _ray = new THREE.Raycaster();
const _from = new THREE.Vector3(), _dir = new THREE.Vector3();

export class PoliceSystem {
    constructor(world) {
        this.world = world;
        this.dispatchCooldown = 0;
        this.sightTimer = 0;
        this.busting = false;
        this.buildBanner();
        world.wanted?.onChange((kind) => {
            if (kind === 'evaded') this.showBanner('LOST THEM', 'evaded');
            if (kind === 'evaded' || kind === 'busted' || kind === 'died') this.standDown();
        });
    }

    buildBanner() {
        if (typeof document === 'undefined') return;
        this.banner = document.createElement('div');
        this.banner.id = 'police-banner';
        this.banner.setAttribute('aria-live', 'assertive');
        document.body.appendChild(this.banner);
    }

    showBanner(text, kind) {
        if (!this.banner) return;
        this.banner.textContent = text;
        this.banner.className = '';
        void this.banner.offsetWidth;
        this.banner.className = 'show ' + kind;
    }

    cruisers() {
        return (this.world.traffic?.vehicles || []).filter(v => v.active && v.police);
    }

    update(dt) {
        const world = this.world, wanted = world.wanted, frog = world.localFrog, traffic = world.traffic;
        if (!wanted || !traffic || !frog?.body) return;
        const level = Math.ceil(wanted.level);
        const pp = frog.body.position;
        const cars = this.cruisers();

        // Dispatch: one cruiser per star, a few seconds apart.
        this.dispatchCooldown -= dt;
        const chasing = cars.filter(v => v.police.chasing);
        if (level > 0 && !this.busting && chasing.length < Math.min(Config.policeMaxCars, level) && this.dispatchCooldown <= 0) {
            if (traffic.dispatchPolice(pp)) this.dispatchCooldown = 3.5;
            else this.dispatchCooldown = 1;
        }

        for (const v of cars) {
            const pol = v.police;
            if (pol.returning && !pol.cops.some(c => c.active)) this.driveOff(v);
            if (!pol.chasing) continue;
            pol.target.set(pp.x, 0, pp.z);
            const dist = Math.hypot(v.pos.x - pp.x, v.pos.z - pp.z);
            // Pull over only on a straight stretch, clear of crossings.
            const clearSpot = v.seg.kind === 'line' && v.s > 4 && v.seg.length - v.s > 12;
            if (!pol.deployed && dist < 16 && clearSpot) this.deploy(v, level);
            else if (pol.deployed && dist > 60) this.remount(v);
        }

        // Line of sight from any cop or cruiser (a few times a second).
        this.sightTimer -= dt;
        if (level > 0 && this.sightTimer <= 0) {
            this.sightTimer = .3;
            wanted.setSeen(this.canSeePlayer(cars));
        }

        // Arrest progress bar: the closest cop's progress.
        let arrest = 0;
        for (const cop of world.npcs?.cops || []) if (cop.active && cop.arrest) arrest = Math.max(arrest, cop.arrest / Config.arrestTime);
        wanted.setArrest(level > 0 ? arrest : 0);

        this.updateSiren(cars, pp);
    }

    canSeePlayer(cars) {
        const pp = this.world.localFrog.body.position;
        const blockers = this.world.cameraBlockers || [];
        const eyes = [];
        for (const cop of this.world.npcs?.cops || []) if (cop.active && !cop.knocked && !cop.down) eyes.push(cop.body.position);
        for (const v of cars) if (v.police.chasing) eyes.push(v.pos);
        const range = Config.policeSightRange;
        for (const e of eyes) {
            const dx = pp.x - e.x, dz = pp.z - e.z;
            const d = Math.hypot(dx, dz);
            if (d > range) continue;
            if (d < 6) return true;
            _from.set(e.x, (e.y || 0) + 1.2, e.z);
            _dir.set(pp.x - _from.x, pp.y + .3 - _from.y, pp.z - _from.z);
            const len = _dir.length(); _dir.divideScalar(len);
            _ray.set(_from, _dir); _ray.near = 0; _ray.far = len - .6;
            if (!_ray.intersectObjects(blockers, false).length) return true;
        }
        return false;
    }

    // Cruiser pulls up and the cops jump out.
    deploy(v, level) {
        v.police.deployed = true;
        v.stunned = 1e9; v.speed = 0;
        this.world.traffic.leaveCrossing(v); // don't hold a crossing while parked
        const side = new THREE.Vector3(-v.fwd.z, 0, v.fwd.x);
        const count = level >= 2 ? 2 : 1;
        for (let k = 0; k < count; k++) {
            const pos = v.pos.clone().addScaledVector(side, (k ? -1 : 1) * (v.spec.w / 2 + .9)).addScaledVector(v.fwd, k ? -.6 : .6);
            const cop = this.world.npcs?.spawnCop(pos);
            if (cop) { cop.car = v; v.police.cops.push(cop); }
        }
    }

    // Player got away from this unit: cops "get back in" and it drives on.
    remount(v) {
        const pp = this.world.localFrog.body.position;
        v.police.cops = v.police.cops.filter(cop => {
            if (!cop.active) return false;
            const far = Math.hypot(cop.body.position.x - pp.x, cop.body.position.z - pp.z) > 30;
            if (far) this.world.npcs.removeCop(cop);
            return !far;
        });
        v.police.deployed = false;
        v.stunned = 0;
    }

    // Stars gone: units on the move just drive off; parked units wait for
    // their cops to walk back and get in (see returnToCar), then leave.
    standDown() {
        for (const v of this.cruisers()) {
            v.police.chasing = false;
            if (v.police.deployed && v.police.cops.some(c => c.active)) v.police.returning = true;
            else { v.police.deployed = false; v.stunned = 0; v.police.cops = []; }
        }
    }

    // A cop got back in: once the whole crew is aboard the cruiser leaves.
    copBoarded(cop) {
        const v = cop.car;
        cop.car = null;
        if (!v?.police) return;
        v.police.cops = v.police.cops.filter(c => c !== cop && c.active);
        if (v.police.returning && !v.police.cops.length) this.driveOff(v);
    }

    driveOff(v) {
        v.police.returning = false;
        v.police.deployed = false;
        v.police.chasing = false;
        v.stunned = 0;
        v.speed = 0;
    }

    // BUSTED: arrested by a cop. Brief cuffed pause, then a fine and a few
    // seconds in the holding cell (Jail.js), then released at the plaza.
    bust(cop) {
        if (this.busting) return;
        this.busting = true;
        const frog = this.world.localFrog, stars = Math.max(1, this.world.wanted?.level || 1);
        this.world.wanted?.clear('busted');
        this.showBanner('BUSTED', 'busted');
        this.world.audio?.play?.('cuffs', { volume: .9, delay: .25 });
        cop?.say?.("Book 'em!", false);
        const pause = this.world.jail ? 1700 : 2600;
        if (frog) {
            frog.arrestedUntil = performance.now() + pause;
            frog.finishTongue?.(true);
            if (frog.isRidingScooter && frog.currentScooter) frog.currentScooter.dismount();
            frog.body.velocity.set(0, 0, 0);
        }
        setTimeout(() => {
            if (frog?.body && this.world.jail && !frog.isDead) this.world.jail.lockUp(stars);
            else if (frog?.body) {
                const s = this.world.getSpawnPoint();
                frog.body.position.set(s.x, s.y, s.z);
                frog.body.velocity.set(0, 0, 0);
                this.world.traffic && (this.world.traffic._prevFrog = null);
                this.world.showToast?.('Released with a warning. Behave, frog.');
            }
            for (const c of [...(this.world.npcs?.cops || [])]) if (c.active) this.world.npcs.removeCop(c);
            this.busting = false;
        }, pause);
    }

    // Two-tone siren synthesised with WebAudio; louder as cruisers get close.
    updateSiren(cars, pp) {
        let nearest = Infinity;
        for (const v of cars) if (v.police.chasing || v.police.deployed) nearest = Math.min(nearest, Math.hypot(v.pos.x - pp.x, v.pos.z - pp.z));
        const target = nearest === Infinity ? 0 : Math.max(0, 1 - nearest / 140) * .06;
        if (!this.siren) {
            if (target <= 0) return;
            const ctx = this.world.audio?.listener?.context;
            if (!ctx) return;
            const osc = ctx.createOscillator(), gain = ctx.createGain(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
            osc.type = 'square'; osc.frequency.value = 760;
            lfo.type = 'square'; lfo.frequency.value = 1.6; lfoGain.gain.value = 140; // hi-lo wail
            lfo.connect(lfoGain).connect(osc.frequency);
            gain.gain.value = 0;
            const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 1800;
            osc.connect(filter).connect(gain).connect(this.world.audio.listener.getInput()); // so mute/volume apply
            osc.start(); lfo.start();
            this.siren = { ctx, osc, lfo, gain };
        }
        const g = this.siren.gain.gain;
        g.setTargetAtTime(target, this.siren.ctx.currentTime, .3);
    }
}
