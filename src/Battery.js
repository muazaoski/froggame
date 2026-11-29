// Your scooter runs on a battery. Riding drains it (nitro drains it three
// times faster, the racing exhaust a little); when it's flat the scooter
// only crawls. Charge it at a Stesen Cas: ride or walk up, press E, wait
// while it fills, pay for what went in (the server checks you're at the
// station and that you can pay: server/stations.json). Battery upgrades
// (garage) add 40% range per level. The charge is kept on this device.
import * as THREE from 'three/webgpu';
import STATIONS from '../server/stations.json';
import { toonMaterial } from './ToonStyle.js';
import { groundY } from './CityTerrain.js';
import { heightAt, LAND } from './Countryside.js';

const BASE_KM = 4;          // range on a full battery, no upgrades
const FILL_PER_S = 22;      // % per second at the charger
export const CHARGE_RATE = STATIONS.rate; // $ per %

export class Battery {
    constructor(world) {
        this.world = world;
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem('unfrog-battery') || 'null'); } catch { /* storage denied */ }
        this.pct = typeof saved?.pct === 'number' ? Math.max(0, Math.min(100, saved.pct)) : 100;
        this.warned = 100; this.saveIn = 2; this.charging = null;
        this.stations = STATIONS.stations.map((s, i) => ({ ...s, i, y: s.x < LAND.x1 ? heightAt(s.x, s.z) : groundY(s.x, s.z) }));
        this.build();
        world.interactables ||= [];
        world.interactables.push({ riding: true, test: (p) => this.offer(p), act: () => this.startCharge() });
    }

    get rangeKm() { return BASE_KM * (1 + .4 * (this.world.deliveries?.upgrades?.battery || 0)); }
    get empty() { return this.pct <= 0; }

    // Riding: metres travelled come off the charge.
    drain(metres, factor = 1) {
        if (metres <= 0 || this.charging) return;
        this.pct = Math.max(0, this.pct - metres / (this.rangeKm * 1000) * 100 * factor);
        const w = this.world;
        for (const step of [20, 10, 0]) if (this.pct <= step && this.warned > step) {
            this.warned = step;
            w.showToast?.(step === 0 ? '🪫 Bateri habis! The scooter can only crawl. Find a Stesen Cas.' : `🔋 Bateri ${step}%: find a Stesen Cas (⚡ on the map).`);
            w.audio?.play?.('notify', { volume: .6 });
        }
    }

    nearest(p) {
        let best = null, bd = Infinity;
        for (const s of this.stations) { const d = Math.hypot(p.x - s.x, p.z - s.z); if (d < bd) { bd = d; best = s; } }
        return best && bd < 3.6 && Math.abs(p.y - best.y - 1) < 3 ? best : null;
    }

    offer(p) {
        if (!p || this.charging) return null;
        const s = this.nearest(p);
        if (!s) return null;
        if (this.pct >= 99.5) return null; // full: let E dismount as usual
        const cost = Math.ceil((100 - this.pct) * CHARGE_RATE);
        return `Cas bateri ⚡ $${cost} · E`;
    }

    startCharge() {
        const w = this.world, p = w.localFrog?.body?.position, s = p && this.nearest(p);
        if (!s || this.pct >= 99.5) return;
        const money = w.wallet?.money ?? w.deliveries?.wallet?.money ?? 0;
        const affordable = Math.floor(Math.max(0, money) / CHARGE_RATE);
        const want = Math.min(100 - this.pct, affordable);
        if (want < 1) { w.showToast?.('💸 Tak cukup duit to charge.'); return; }
        this.charging = { station: s, from: this.pct, to: this.pct + want, start: this.pct };
        w.audio?.play?.('tap', { volume: .7 });
        w.showToast?.(`⚡ Charging at ${s.name}... stay close.`);
    }

    update(dt) {
        const w = this.world, frog = w.localFrog, p = frog?.body?.position;
        // pulse the chargers' screens
        this.t = (this.t || 0) + dt;
        for (const k of this.kiosks || []) k.screen.color.setHex(this.charging?.station === k.s ? (Math.floor(this.t * 4) % 2 ? 0x8dff7a : 0x2fd16a) : 0x2fd16a);
        const c = this.charging;
        if (c) {
            if (!p || Math.hypot(p.x - c.station.x, p.z - c.station.z) > 5.5 || frog.isDead) {
                this.finishCharge(); // walked off: pay for what went in
            } else {
                this.pct = Math.min(c.to, this.pct + FILL_PER_S * dt);
                if (this.pct >= c.to - .01) this.finishCharge();
            }
        }
        this.saveIn -= dt;
        if (this.saveIn <= 0) { this.saveIn = 2; try { localStorage.setItem('unfrog-battery', JSON.stringify({ pct: +this.pct.toFixed(2) })); } catch { /* storage denied */ } }
    }

    finishCharge() {
        const c = this.charging, w = this.world;
        this.charging = null;
        const added = Math.floor(this.pct - c.start);
        if (added < 1) { this.pct = c.start; return; }
        this.warned = 100;
        const sock = w.deliveries?.socket;
        if (!sock?.connected) { w.showToast?.('⚡ Offline: charged on the house.'); return; }
        sock.emit('econ:charge', { station: c.station.i, pct: added }, (r) => {
            if (!r?.ok) { this.pct = c.start; w.showToast?.(`⚡ ${r?.error || 'Charging failed'}`); return; }
            w.deliveries?.wallet?.pop?.(-r.cost);
            w.audio?.play?.('cash', { volume: .5 });
            w.showToast?.(`🔋 +${added}% · paid $${r.cost}`);
        });
    }

    // Charging posts: a white pillar with a green screen, a cable and a sign.
    build() {
        const g = new THREE.Group(); g.name = 'Stesen Cas';
        const white = toonMaterial({ color: 0xf4f6f2 }), green = toonMaterial({ color: 0x1f9e5b }), ink = toonMaterial({ color: 0x22262b }), yellow = toonMaterial({ color: 0xffd23a });
        this.kiosks = [];
        for (const s of this.stations) {
            const k = new THREE.Group();
            const post = new THREE.Mesh(new THREE.BoxGeometry(.7, 1.7, .45), white); post.position.y = .85;
            const cap = new THREE.Mesh(new THREE.BoxGeometry(.8, .16, .55), green); cap.position.y = 1.78;
            const screen = new THREE.MeshBasicNodeMaterial({ color: 0x2fd16a });
            const scr = new THREE.Mesh(new THREE.BoxGeometry(.46, .34, .04), screen); scr.position.set(0, 1.25, .24);
            const bolt = new THREE.Mesh(new THREE.BoxGeometry(.5, .12, .02), green); bolt.position.set(0, .9, .235);
            const cable = new THREE.Mesh(new THREE.TorusGeometry(.22, .035, 6, 14, Math.PI * 1.4), ink); cable.position.set(.36, .9, .1); cable.rotation.y = Math.PI / 2;
            const sign = new THREE.Mesh(new THREE.BoxGeometry(.9, .32, .06), green); sign.position.set(0, 2.15, 0);
            const pole = new THREE.Mesh(new THREE.BoxGeometry(.06, .3, .06), ink); pole.position.set(0, 1.95, 0);
            // a yellow lightning bolt on both faces of the sign
            const zap = [];
            for (const side of [1, -1]) for (const [x, y, r] of [[.05, 2.21, -.5], [-.05, 2.09, -.5]]) {
                const z = new THREE.Mesh(new THREE.BoxGeometry(.09, .2, .02), yellow); z.position.set(x * side, y, .04 * side); z.rotation.z = r * side; zap.push(z);
            }
            for (const m of [post, cap, scr, bolt, cable, sign, pole, ...zap]) { m.castShadow = true; k.add(m); }
            k.position.set(s.x, s.y, s.z);
            g.add(k);
            this.kiosks.push({ s, screen });
        }
        this.world.scene.add(g);
    }
}
