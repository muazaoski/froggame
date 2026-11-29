// HopEats: food-delivery jobs, the wallet, and their HUD.
//
// Loop (as in classic delivery games): take an order in the phone app ->
// ride to the restaurant -> the drop-off only appears after pickup -> race
// the timer to the customer's door. Pay scales with distance; a fast
// delivery earns a tip, damaged food (you got hit, crashed, fell) cuts it.
// Failure is soft: late orders pay less, very late ones get cancelled.
// Markers: a beacon in the world, a pin on the minimap (an arrow on its rim
// when the target is off the map) and a mission card under the health bar.
import * as THREE from 'three/webgpu';
import { FoodBag, makeOrder } from './FoodBag.js';
import { PackingPanel, BagHud } from './PackingUI.js';
import { JobPopup } from './JobPopup.js';
import { JobExtras, NOTES, pickNote } from './JobExtras.js';
import { rideReview } from './Sidecar.js';
export { NOTES };

export const APP_NAME = 'HopEats';

const MENUS = {
    PIZZA: ['🍕 Pepperoni Pizza', '🍕 Margherita'], RAMEN: ['🍜 Tonkotsu Ramen', '🍜 Spicy Miso Ramen'], TACOS: ['🌮 Fly Tacos', '🌮 Al Pastor'],
    BURGER: ['🍔 Double Croak Burger', '🍔 Lily Burger'], SUSHI: ['🍣 Salmon Set', '🍣 Ribbit Roll'], BAKERY: ['🥐 Croissants', '🥖 Garlic Bread'],
    BOBA: ['🧋 Brown Sugar Boba', '🧋 Taro Milk Tea'], CURRY: ['🍛 Chicken Curry', '🍛 Fish Head Curry'], DONUTS: ['🍩 Donut Box', '🍩 Glazed Dozen'],
    NOODLES: ['🍜 Mee Goreng', '🍜 Char Kway Teow'], KEBAB: ['🥙 Doner Wrap', '🥙 Kebab Plate'], SALAD: ['🥗 Pond Salad', '🥗 Caesar Bowl'],
    WAFFLES: ['🧇 Waffle Stack', '🧇 Choco Waffles'], 'FLY FRY': ['🪰 Crispy Flies', '🪰 Fly Nuggets'], 'NASI LEMAK': ['🍛 Nasi Lemak Ayam', '🍛 Nasi Lemak Rendang'],
    ROTI: ['🫓 Roti Canai', '🫓 Roti Telur'], SATAY: ['🍢 Satay x20', '🍢 Satay Combo'], GELATO: ['🍨 Gelato Tub', '🍨 Pistachio Cup'],
    BBQ: ['🍖 BBQ Ribs', '🍗 Smoked Chicken'], 'DIM SUM': ['🥟 Dim Sum Basket', '🥟 Har Gow'],
};
const CUSTOMERS = ['Kermit', 'Lily', 'Hopkins', 'Ribbitson', 'Toadette', 'Pond Auntie', 'Croaky', 'Mr. Puddle', 'Fernanda', 'Tad', 'Bullfrog Bob', 'Aunty Mei'];

const PICKUP_RADIUS = 3.4, DROP_RADIUS = 3.4;
// Negative cash (unpaid police fines) reads -$28, not $-28.
const fmt = (n) => (Math.round(n) < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
export const money = fmt;

// ---------------------------------------------------------------- wallet
// Pay preview (the server computes the real pay with the same formula).
// What the order is, for cards and toasts: "🍕 Pizza box" or "4 items 🍕🥤🥚🍕".
export function orderLabel(j) {
    if (j.kind === 'ride') return `🛺 Ride to ${j.to}`;
    const it = j.items;
    if (!it?.length) return `${j.qty}× ${j.item}`;
    return it.length === 1 ? `${it[0].emoji} ${it[0].name}` : `${it.length} items ${it.map(i => i.emoji).join('')}`;
}

export const tripPay = (trip) => ({ base: Math.round(10 + trip * .12), tipMax: Math.round(4 + trip * .05), timeLimit: Math.round(trip / 6.5 + 22) });

// The wallet only displays what the server says (money, history).
export class Wallet {
    constructor() {
        this.money = 0;
        this.history = [];
        this.build();
    }

    setState(st) {
        this.money = st.money || 0;
        this.history = (st.history || []).map(h => ({ amount: h.amount, label: h.label, at: h.created_at }));
        this.render();
    }

    build() {
        if (typeof document === 'undefined') return;
        this.el = document.createElement('div');
        this.el.id = 'money-hud';
        this.el.setAttribute('aria-label', 'Money');
        this.el.innerHTML = '<span class="mh-amount"></span>';
        document.body.appendChild(this.el);
        this.amountEl = this.el.querySelector('.mh-amount');
        this.render();
    }

    render() {
        if (!this.amountEl) return;
        this.amountEl.textContent = fmt(this.money);
        this.el.classList.toggle('debt', this.money < 0);
        this.el.title = this.money < 0 ? 'You owe the police. Deliveries pay it off.' : '';
    }

    // Visual "+$34" / "-$150" pop (the amount itself comes from the server).
    pop(amount) {
        amount = Math.round(amount);
        if (!amount) return;
        if (!this.el) return;
        const pop = document.createElement('span');
        pop.className = 'mh-pop ' + (amount > 0 ? 'gain' : 'loss');
        pop.textContent = (amount > 0 ? '+' : '−') + fmt(Math.abs(amount));
        this.el.appendChild(pop);
        pop.addEventListener('animationend', () => pop.remove());
        this.el.classList.remove('bump'); void this.el.offsetWidth; this.el.classList.add('bump');
    }
}

// ------------------------------------------------------------ deliveries
export class Deliveries {
    constructor(world, wallet) {
        this.world = world;
        this.wallet = wallet;
        this.jobs = [];   // orders you're carrying (two with the Double-Decker Box)
        this.focus = null; // the one the HUD, beacon and GPS point at: your nearest next stop
        this.offers = [];
        this.offersAt = 0;
        this.listeners = new Set();
        this.stats = { done: 0, earned: 0 };
        this.upgrades = {};
        this.shop = {};
        this.registered = false;
        this.streak = 0;
        try { this.reviews = JSON.parse(localStorage.getItem('unfrog-reviews') || '[]'); } catch { this.reviews = []; }
        this.extras = new JobExtras(this);
        if (typeof document !== 'undefined') { this.packer = new PackingPanel(); this.packer.audio = world.audio; this.bagHud = new BagHud(); this.popup = new JobPopup(world); }
        this.buildBeacon();
        this.buildHud();
        this.connect();
    }

    // ---- server economy -----------------------------------------------------
    connect() {
        const socket = this.world.network?.socket;
        if (!socket) return;
        this.socket = socket;
        let token = null;
        try {
            token = localStorage.getItem('unfrog-guest-token');
            if (!token) { token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('unfrog-guest-token', token); }
        } catch { token = null; }
        const hello = () => socket.emit('econ:hello', { guestToken: token });
        socket.on('selfJoined', () => setTimeout(hello, 100));
        socket.on('econ:state', (st) => {
            if (!st) return;
            this.wallet.setState(st);
            this.stats = { done: st.deliveries || 0, earned: st.earned || 0 };
            this.upgrades = st.upgrades || {};
            this.world.localFrog?.setVest?.(this.vestOn);
            if (!this.world.garage?.inside) this.world.myScooter?.applyLook(this.upgrades._ride);
            else this.world.garage.render();
            if (!this.world.store?.inside) this.world.localFrog?.setFit?.(this.upgrades._fit || {});
            else this.world.store.render();
            this.streak = st.upgrades?._streak || 0;
            this.smooth = !!st.upgrades?._smooth;
            this.shop = st.shop || {};
            this.registered = !!st.registered;
            this.changed();
        });
        socket.on('econ:paid', (r) => this.onPaid(r));
        socket.on('econ:reject', (why, id) => {
            const j = (id && this.jobs.find(x => x.id === id)) || this.jobs.find(x => x.stage === 'delivering' || x.stage === 'packed') || this.job;
            // Position not synced yet: step back and retry in a moment.
            if (j && why === 'Not at the restaurant') { j.stage = 'packed'; j.retryAt = performance.now() + 800; return; }
            if (j && why === 'Not at the customer') { j.stage = 'dropoff'; j.retryAt = performance.now() + 800; return; }
            if (j && why === 'Slow down') { j.stage = 'dropoff'; j.retryAt = performance.now() + 1500; return; }
            if (j?.stage === 'delivering') j.stage = 'dropoff';
            if (j && (why === 'Too fast' || why === 'No active order' || why === 'Your box is full' || /voided/.test(why))) {
                this.drop(j);
                this.world.audio?.play?.('fail', { volume: .6, randomizePitch: false }); this.popup?.show({ kind: 'fail', title: 'Order voided', sub: why });
                return;
            }
            this.world.showToast?.(`${APP_NAME}: ${why}`);
        });
    }

    // Upgrade effects (levels come from the server).
    // Wearing the Hi-Vis Vest: owned and not switched off.
    get vestOn() { return !!this.upgrades?.vest && !this.upgrades?._vestOff; }
    setVestOn(on) {
        if (!this.upgrades?.vest) return;
        if (on) delete this.upgrades._vestOff; else this.upgrades._vestOff = 1; // instant locally
        this.world.localFrog?.setVest?.(this.vestOn);
        this.socket?.emit('econ:vest', !!on);
    }

    // The order in focus (HUD card, beacon, GPS, minimap arrow).
    get job() { return this.focus && this.jobs.includes(this.focus) ? this.focus : this.jobs[0] || null; }
    // Its bag (the HUD bag window, the flood soaking it).
    get bag() { return this.job?.bag || null; }
    // How many orders fit: one, two with the Double-Decker Box.
    get capacity() { return 1 + (this.upgrades?.doublebox ? 1 : 0); }
    get foodJobs() { return this.jobs.filter(j => j.kind !== 'ride'); }
    get full() { return this.foodJobs.length >= this.capacity; }
    // HopRide: one passenger at a time, with the Sidecar.
    get rideFree() { return !!this.upgrades?.sidecar && !this.jobs.some(j => j.kind === 'ride'); }
    getRideOffers() {
        if (this.rideOffers?.length && performance.now() - this.rideOffersAt < 45000) return this.rideOffers;
        this.rideOffers = this.world.sidecar?.offers(this.player(), CUSTOMERS, tripPay) || [];
        this.rideOffersAt = performance.now();
        return this.rideOffers;
    }
    stopOf(j) { return j.stage === 'pickup' ? j.restaurant.door : j.house.door; }
    // Point at whichever stop is nearest (sticky, so it doesn't flicker).
    pickFocus(p) {
        if (!p || this.jobs.length < 2) { this.focus = this.jobs[0] || null; return; }
        const d = (j) => { const s = this.stopOf(j); return Math.hypot(p.x - s.x, p.z - s.z) * (j.stage === 'pickup' && this.packing ? 9 : 1); };
        let best = this.job, bd = best ? d(best) : Infinity;
        for (const j of this.jobs) if (j !== best && d(j) < bd * .8) { best = j; bd = d(j); }
        if (best !== this.focus) { this.focus = best; if (best?.bag && best.stage !== 'pickup') this.bagHud?.show(best.bag); }
    }
    // Forget an order (paid, cancelled or voided).
    drop(j) {
        this.jobs = this.jobs.filter(x => x !== j);
        if (this.focus === j) this.focus = null;
        this.extras.onEnd(j);
        const next = this.job;
        if (next?.bag && next.stage !== 'pickup') this.bagHud?.show(next.bag); else this.bagHud?.hide();
        if (!this.jobs.length) this.beacon.visible = false;
        this.changed();
    }

    get effects() {
        const u = this.upgrades || {};
        return {
            scooter: 1 + .12 * (u.scooter || 0), jump: 1 + .1 * (u.legs || 0),
            bagScale: 1 + .2 * (u.bigbag || 0),                 // Bigger Bag
            suspension: [1, .7, .5, .35][u.suspension || 0],     // softer jolts
            wrap: [1, .65, .35][u.wrap || 0],                    // Bubble Wrap: less damage per hit
            cupholder: !!u.cupholder, divider: !!u.divider, drybag: !!u.drybag,
            nitro: u.nitro || 0, brakes: u.brakes || 0, tyres: !!u.tyres, exhaust: !!u.exhaust, guard: u.guard || 0, battery: u.battery || 0, gps: !!u.gps,
            pockets: Math.max(u.pockets || 0, u.divider ? 1 : 0),   // movable bag dividers
        };
    }

    buy(itemId) {
        return new Promise((resolve) => {
            if (!this.socket?.connected) return resolve({ ok: false, error: 'Offline' });
            this.socket.emit('econ:buy', itemId, (r) => {
                if (r?.ok) {
                    this.wallet.pop(-r.price);
                    if (itemId === 'snack') { const f = this.world.localFrog; if (f && !f.isDead) f.health = 200; }
                }
                resolve(r || { ok: false, error: 'No reply' });
            });
        });
    }

    leaderboard() {
        return new Promise((resolve) => {
            if (!this.socket?.connected) return resolve(null);
            this.socket.emit('econ:leaderboard', (r) => resolve(r));
            setTimeout(() => resolve(null), 4000);
        });
    }

    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    changed() { for (const fn of this.listeners) fn(this); }
    player() { return this.world.localFrog?.body?.position; }

    // Three fresh orders near the player (refreshed every 45 s or when used).
    getOffers() {
        const city = this.world.city, p = this.player();
        if (!city || !p) return [];
        if (this.offers.length && performance.now() - this.offersAt < 45000) return this.offers;
        const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
        const near = city.restaurants.filter(r => { const d = dist(r.door, p); return d > 25 && d < 230; });
        const pool = near.length >= 3 ? near : city.restaurants;
        const used = new Set();
        const offers = [];
        // Pasar malam tonight: one of the orders comes from a stall in the crowd.
        const stalls = (this.world.market?.orderStalls() || []).filter(r => dist(r.door, p) < 260);
        for (let tries = 0; offers.length < 3 && tries < 40; tries++) {
            const r = !offers.length && stalls.length && tries < 10 ? stalls[Math.floor(Math.random() * stalls.length)] : pool[Math.floor(Math.random() * pool.length)];
            if (used.has(r)) continue;
            const homes = city.houses.filter(h => { const d = dist(h.door, r.door); return d > 70 && d < 320; });
            if (!homes.length) continue;
            const h = homes[Math.floor(Math.random() * homes.length)];
            used.add(r);
            const toShop = dist(p, r.door), trip = dist(r.door, h.door);
            const menu = MENUS[r.name] || ['🥡 Takeaway'];
            // Orders grow as you gain experience: 1-2 items at first, up to 5.
            const qty = Math.max(1, Math.min(5, 1 + Math.floor(this.stats.done / 4) + (Math.random() < .4 ? 1 : 0)));
            const items = makeOrder(r.name, qty);
            offers.push({
                id: Math.random().toString(36).slice(2), restaurant: r, house: h,
                item: menu[Math.floor(Math.random() * menu.length)], qty, items,
                customer: CUSTOMERS[Math.floor(Math.random() * CUSTOMERS.length)],
                note: pickNote(), special: items.find(i => i.special)?.special || null,
                toShop, trip,
                ...tripPay(trip), // same formula as the server
                pay: tripPay(trip).base,
            });
        }
        this.offers = offers.sort((a, b) => a.toShop - b.toShop);
        this.offersAt = performance.now();
        return this.offers;
    }

    accept(offer) {
        if (offer.kind === 'ride' ? !this.rideFree : this.full) return false;
        const j = { ...offer, stage: 'pickup', timeLeft: offer.timeLimit, quality: 100 };
        if (j.note === 'balcony' && this.jobs.some(x => x.note === 'balcony')) j.note = null; // one balcony drop at a time
        this.jobs.push(j);
        if (this.jobs.length === 1) this.focus = j;
        this.offers = this.offers.filter(o => o !== offer);
        if (this.rideOffers) this.rideOffers = this.rideOffers.filter(o => o !== offer);
        this.extras.onAccept(j);
        this.popup?.show({ kind: 'accept', title: 'Order accepted', sub: `Pick up at ${offer.restaurant.name}`, detail: `${orderLabel(offer)} · ${money(offer.pay)} + tip` });
        this.changed();
        return true;
    }

    cancel(reason = 'cancelled', j = this.job) {
        if (!j || !this.jobs.includes(j)) return;
        const sub = reason === 'timeout' ? `${j.customer} gave up 😤` : 'No pay this time';
        if (this.packing === j) { this.packing = false; this.packer?.close(false); }
        this.socket?.emit('econ:cancel', j.id);
        this.drop(j);
        this.world.audio?.play?.('fail', { volume: .6, randomizePitch: false }); this.popup?.show({ kind: 'fail', title: 'Order cancelled', sub });
    }
    cancelAll(reason) { for (const j of [...this.jobs]) this.cancel(reason, j); }

    // Where the player should go right now (for the beacon and the minimap).
    get target() {
        const j = this.job;
        if (!j) return null;
        const d = j.stage === 'pickup' ? j.restaurant.door : j.house.door;
        return { x: d.x, z: d.z, kind: j.stage };
    }

    update(dt) {
        const p = this.player();
        // Wear the Hi-Vis Vest you own (also after a respawn / late frog load).
        const me = this.world.localFrog;
        if (me && this.vestOn !== !!me.vest?.visible) me.setVest?.(this.vestOn);
        this.hudTimer = (this.hudTimer || 0) - dt;
        const hudDue = this.hudTimer <= 0;
        if (hudDue) { this.hudTimer = .2; this.pickFocus(p); } // the card refreshes 5x a second, not every frame
        this.updateBeacon(dt);
        if (!this.jobs.length || !p) { if (hudDue) this.renderHud(); return; }
        const frog = this.world.localFrog;
        // The bags ride with you: they feel your acceleration, crashes shake them.
        if (frog && this.jobs.some(j => j.bag && j.stage !== 'pickup')) {
            let kick = 0;
            if (frog.health < (this.lastHealth ?? frog.health)) kick = (this.lastHealth - frog.health) * .25;
            if (frog.isDead) kick = 40;
            this.lastHealth = frog.health;
            const v = frog.body.velocity, prev = this._prevVel || { x: v.x, y: v.y, z: v.z };
            const h = Math.max(dt, 1 / 240);
            let ax = (v.x - prev.x) / h, ay = (v.y - prev.y) / h, az = (v.z - prev.z) / h;
            if (Math.hypot(v.x - prev.x, v.y - prev.y, v.z - prev.z) > 60) ax = ay = az = 0; // teleport/respawn, not a bump
            this._prevVel = { x: v.x, y: v.y, z: v.z };
            const fa = (frog.isRidingScooter && frog.currentScooter ? frog.currentScooter.facingAngle : frog.facingAngle) || 0;
            let fwd = ax * Math.sin(fa) + az * Math.cos(fa);
            if (fwd < 0 && frog.isRidingScooter) fwd *= [1, .6, .4][this.upgrades?.brakes || 0]; // disc brakes: smooth stops
            const sm = this._acc ||= { fwd: 0, up: 0 };
            sm.fwd += (fwd - sm.fwd) * .5; sm.up += (ay - sm.up) * .5; // light smoothing
            for (const j of this.jobs) if (j.bag && j.stage !== 'pickup') { j.bag.step(dt, sm, kick); j.quality = j.bag.quality; }
            this.bagHud?.draw();
        } else this.lastHealth = frog?.health;
        // Passengers feel the ride: hard braking, bumps, big drops and crashes cost comfort.
        for (const j of this.jobs) if (j.kind === 'ride' && j.stage === 'dropoff' && frog?.isRidingScooter) {
            const sm = this._acc || { fwd: 0, up: 0 }, hit = frog.health < (j.hp ?? frog.health) ? (j.hp - frog.health) : 0;
            j.hp = frog.health;
            j.quality = Math.max(0, j.quality - (Math.max(0, Math.abs(sm.fwd) - 7) * .9 + Math.max(0, Math.abs(sm.up) - 14) * .35) * dt - hit * .6);
            if (!this.jobs.some(x => x.bag && x.stage !== 'pickup')) { // no bag doing it: work out the acceleration here
                const v = frog.body.velocity, prev = this._prevVel || { x: v.x, y: v.y, z: v.z }, h = Math.max(dt, 1 / 240);
                const fa = frog.currentScooter?.facingAngle || 0, ok = Math.hypot(v.x - prev.x, v.y - prev.y, v.z - prev.z) < 60;
                const s2 = this._acc ||= { fwd: 0, up: 0 };
                let f2 = ok ? ((v.x - prev.x) * Math.sin(fa) + (v.z - prev.z) * Math.cos(fa)) / h : 0;
                if (f2 < 0) f2 *= [1, .6, .4][this.upgrades?.brakes || 0]; // disc brakes: smooth stops
                s2.fwd += (f2 - s2.fwd) * .5;
                s2.up += ((ok ? (v.y - prev.y) / h : 0) - s2.up) * .5;
                this._prevVel = { x: v.x, y: v.y, z: v.z };
            }
        }
        this.jobs.forEach((j, i) => this.updateJob(dt, j, p, i === 0));
        if (hudDue || !this.jobs.length) this.renderHud();
    }

    updateJob(dt, j, p, first) {
        this.extras.update(dt, j, p, first);
        const waiting = performance.now() < (j.retryAt || 0);
        if (j.kind === 'ride') return this.updateRide(dt, j, p, waiting);
        if (j.stage === 'pickup') {
            if (!waiting && !this.packing && Math.hypot(p.x - j.restaurant.door.x, p.z - j.restaurant.door.z) < PICKUP_RADIUS && Math.abs(p.y - 1 - (j.restaurant.door.y || 0)) < 4) this.startPacking(j);
        } else if (j.stage === 'packed') {
            // After the packing screen: tell the server and start the clock.
            if (!waiting) {
                j.stage = 'dropoff';
                if (!j.clockStarted) { j.timeLeft = j.timeLimit; j.clockStarted = true; }
                this.socket?.emit('econ:pickup', { id: j.id, restaurant: j.restaurant.name, rx: j.restaurant.door.x, rz: j.restaurant.door.z, hx: j.house.door.x, hz: j.house.door.z });
                j.toldPickup = true;
                this.changed();
            }
        } else if (j.stage === 'dropoff') {
            j.timeLeft -= dt;
            const near = Math.hypot(p.x - j.house.door.x, p.z - j.house.door.z) < DROP_RADIUS && Math.abs(p.y - 1 - (j.house.door.y || 0)) < 4;
            if (!waiting && this.extras.ready(j, p, near)) this.complete(j);
            else if (j.timeLeft < -45) this.cancel('timeout', j);
        }
    }

    // A HopRide passenger: ride up to them, they hop in; ride them there.
    updateRide(dt, j, p, waiting) {
        const frog = this.world.localFrog, riding = !!frog?.isRidingScooter && !!frog.currentScooter?.look?.sidecar;
        const at = (d) => Math.hypot(p.x - d.x, p.z - d.z) < 4.5 && Math.abs(p.y - 1 - (d.y || 0)) < 4;
        if (j.stage === 'pickup') {
            if (!at(j.restaurant.door)) return;
            if (!riding) { if (!j.toldRide) { j.toldRide = true; this.world.showToast?.(`🛺 ${j.customer}: "Where's the sidecar? Come on your scooter!"`); } return; }
            j.stage = 'packed'; j.hp = frog.health; j.quality = 100;
            this.world.audio?.play?.('doorbell', { volume: .6, randomizePitch: false });
            this.popup?.show({ kind: 'packed', title: `${j.customer} hopped in 🛺`, sub: `Ride to ${j.to}`, detail: 'Smooth riding = bigger tip' });
            this.focus = j;
        } else if (j.stage === 'packed') {
            if (!waiting) {
                j.stage = 'dropoff';
                if (!j.clockStarted) { j.timeLeft = j.timeLimit; j.clockStarted = true; }
                this.socket?.emit('econ:pickup', { id: j.id, kind: 'ride', restaurant: j.customer, rx: j.restaurant.door.x, rz: j.restaurant.door.z, hx: j.house.door.x, hz: j.house.door.z });
                this.changed();
            }
        } else if (j.stage === 'dropoff') {
            j.timeLeft -= dt;
            if (!waiting && riding && at(j.house.door)) this.complete(j);
            else if (j.timeLeft < -45) this.cancel('timeout', j);
        }
    }

    // At the door: the server checks where we are and pays (or says why not).
    complete(j = this.job) {
        j.stage = 'delivering';
        if (!this.socket?.connected) { this.world.showToast?.(`${APP_NAME}: offline - can't get paid`); j.stage = 'dropoff'; return; }
        if (j.kind === 'ride') j.packGrade = { grade: j.quality >= 92 ? 'B' : 'C' }; // a comfy ride tips like a well-packed bag
        this.socket.emit('econ:deliver', { id: j.id, quality: Math.round(j.quality), grade: j.packGrade?.grade || 'C', special: j.special || undefined, woke: j.woke === true, chat: j.note === 'chatty' });
    }

    onPaid(r) {
        const j = (r.id && this.jobs.find(x => x.id === r.id)) || this.jobs.find(x => x.stage === 'delivering') || null;
        const review = this.review(j, r);
        const rating = '⭐'.repeat(review.stars);
        this.wallet.pop(r.total);
        const extras = [r.tip ? `tip ${money(r.tip)}` : r.woke ? 'woke the baby 😭' : r.late ? 'late' : '', r.special ? `special cargo +${money(r.special)}` : '', r.chat ? 'Aunty tipped extra ☕' : '', r.proPacker ? 'Pro Packer!' : ''].filter(Boolean).join(' · ');
        this.popup?.show({ kind: 'done', title: j?.kind === 'ride' ? 'Dropped off!' : 'Delivered!', amount: r.total, sub: `${rating}  ${review.customer}`, detail: extras || `“${review.text}”` });
        setTimeout(() => this.world.showToast?.(`${review.customer}: “${review.text}”`), 2600);
        if (r.badge) this.popup?.show({ kind: 'badge', title: 'Smooth Operator!', sub: '10 perfect deliveries in a row' });
        // Ding-dong at the door, then the till.
        const au = this.world.audio;
        if (j?.note === 'sleeping') au?.play?.('knock', { volume: .5 }); else if (j?.note !== 'chatty') au?.play?.('doorbell', { volume: .8, randomizePitch: false });
        au?.play?.('cash', { volume: .7, delay: .75, randomizePitch: false });
        if (r.tip) au?.play?.('coins', { volume: .6, delay: 1.05 });
        this.offersAt = 0; // fresh orders
        if (j) this.drop(j); else this.changed();
    }

    // ---- packing at the restaurant -------------------------------------------
    startPacking(j = this.job) {
        if (!j || !this.packer) { if (j) j.stage = 'packed'; return; }
        this.packing = j;
        this.focus = j;
        const frog = this.world.localFrog;
        if (frog?.body) frog.body.velocity.set(0, frog.body.velocity.y, 0);
        if (frog?.isRidingScooter && frog.currentScooter) frog.currentScooter.dismount();
        this.world.phone?.toggle(false);
        const bag = j.bag = new FoodBag(this.effects);
        this.world.audio?.play?.('order_up', { volume: .75, randomizePitch: false });
        let squishAt = 0;
        bag.onHurt = (amount) => {
            const now = performance.now();
            if (amount < 3 || now - squishAt < 250) return;
            squishAt = now;
            this.world.audio?.play?.('squish', { volume: Math.min(1.6, .6 + amount / 12) });
        };
        bag.load(j.items || makeOrder(j.restaurant.name, j.qty));
        this.packer.open(bag, j, {
            onDone: (grade) => {
                this.packing = false;
                if (!this.jobs.includes(j)) return;
                j.packGrade = grade;
                j.stage = 'packed';
                this.lastHealth = frog?.health ?? 0;
                this._prevVel = null;
                this.focus = j;
                this.bagHud?.show(bag);
                this.world.audio?.play?.('bag_zip', { volume: .8 });
                this.popup?.show({ kind: 'packed', title: `Packed · Grade ${grade.grade}${grade.grade === 'A' ? ' 🏆' : ''}`, sub: `Deliver to ${j.customer}`, detail: j.house.address });
            },
            onCancel: () => { this.packing = false; this.cancel('cancelled', j); },
        });
    }

    // ---- customer reviews --------------------------------------------------------
    review(j, r) {
        const q = r.quality, sum = j?.bag?.summary() || {}, grade = j?.packGrade?.grade || 'C';
        let stars = r.late ? 2 : q >= 95 ? 5 : q >= 80 ? 4 : q >= 55 ? 3 : q >= 30 ? 2 : 1;
        if (!r.late && grade === 'A' && stars < 5 && q >= 85) stars++;
        const worst = Object.entries(sum).sort((a, b) => b[1] - a[1])[0]?.[0];
        const pick = (l) => l[Math.floor(Math.random() * l.length)];
        const LINES = {
            perfect: ['Perfect, still hot! Tipping extra 🐸', 'Fastest frog in the city!', 'Packed like art. 10/10', 'Not a single drop spilled. Hero.'],
            late: ['Took forever... food is cold 😒', 'I almost ordered from another app.', 'Late again, frog.'],
            spilled: ['My drink was SIDEWAYS 😡', 'Everything is soaked in boba.', 'Who packs soup upside down?!'],
            crushed: ['Why is my cake flat?!', 'Something heavy sat on my sushi.', 'Crushed. Literally.'],
            melted: ['My gelato is soup now 🫠', 'Ice cream next to curry? Really?'],
            soggy: ['Everything is soggy...', 'My fries drowned.'],
            bumped: ['Did you ride through a war zone?', 'The box looks like it fought a car.', 'Food was... shaken. Not stirred.'],
            ok: ['Thanks, frog!', 'Good enough. Ribbit.', 'Food arrived. That\'s the job.'],
        };
        const text = j?.kind === 'ride' ? rideReview(r) : r.late ? pick(LINES.late) : q >= 95 ? pick(LINES.perfect) : worst && sum[worst] > 8 ? pick(LINES[worst] || LINES.ok) : pick(LINES.ok);
        const review = { stars, text, customer: j?.customer || 'Customer', restaurant: j?.restaurant?.name || '', at: Date.now() };
        this.reviews.unshift(review);
        this.reviews.length = Math.min(this.reviews.length, 20);
        try { localStorage.setItem('unfrog-reviews', JSON.stringify(this.reviews)); } catch { /* storage denied */ }
        return review;
    }

    get rating() {
        if (!this.reviews.length) return null;
        return this.reviews.reduce((s, r) => s + r.stars, 0) / this.reviews.length;
    }

    // ---- world beacon: a tall light column + bobbing arrow over the target
    buildBeacon() {
        const g = new THREE.Group();
        g.name = 'Delivery beacon';
        this.beamMat = new THREE.MeshBasicNodeMaterial({ color: 0xff7a6b, transparent: true, opacity: .35, depthWrite: false, fog: false });
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 60, 18, 1, true), this.beamMat);
        beam.position.y = 30; beam.renderOrder = 5;
        this.ringMat = new THREE.MeshBasicNodeMaterial({ color: 0xff7a6b, transparent: true, opacity: .8, depthWrite: false });
        const ring = new THREE.Mesh(new THREE.RingGeometry(PICKUP_RADIUS - .45, PICKUP_RADIUS, 40).rotateX(-Math.PI / 2), this.ringMat);
        ring.position.y = .2;
        this.arrowMat = new THREE.MeshBasicNodeMaterial({ color: 0xffd23f });
        this.arrow = new THREE.Mesh(new THREE.ConeGeometry(.9, 1.6, 4).rotateX(Math.PI), this.arrowMat);
        this.arrow.position.y = 5;
        g.add(beam, ring, this.arrow);
        for (const m of [beam, ring, this.arrow]) { m.raycast = () => {}; m.castShadow = false; }
        g.visible = false;
        this.beacon = g;
        this.world.scene.add(g);
    }

    updateBeacon(dt) {
        const t = this.target;
        this.beacon.visible = !!t;
        if (!t) return;
        this.beacon.position.set(t.x, 0, t.z);
        const color = t.kind === 'pickup' ? 0xff7a6b : 0x23b5a5;
        this.beamMat.color.setHex(color); this.ringMat.color.setHex(color);
        this.arrow.rotation.y += dt * 2;
        this.arrow.position.y = 4.6 + Math.sin(performance.now() / 300) * .4;
    }

    // ---- mission card under the health bar
    buildHud() {
        if (typeof document === 'undefined') return;
        this.hud = document.createElement('div');
        this.hud.id = 'mission-hud';
        this.hud.setAttribute('aria-live', 'polite');
        const mount = document.getElementById('radar') || document.body;
        mount.appendChild(this.hud);
        this.renderHud(true);
    }

    renderHud(force = false) {
        if (!this.hud) return;
        if (!this.hud.isConnected) { const mount = document.getElementById('radar'); if (mount) mount.appendChild(this.hud); }
        const j = this.job, p = this.player();
        let html;
        if (!j) {
            const key = document.body.classList.contains('touch-device') ? 'Tap 📱' : '📱 <b>M</b>';
            html = `<div class="ms-idle">${key} · ${APP_NAME} jobs</div>`;
        } else {
            const d = j.stage === 'pickup' ? j.restaurant.door : j.house.door;
            const dist = p ? Math.round(Math.hypot(p.x - d.x, p.z - d.z)) : 0;
            const step = j.kind === 'ride' ? (j.stage === 'pickup' ? `Pick up · <b>🧍 ${j.customer}</b>` : `Drop off · <b>${j.to}</b>`)
                : j.stage === 'pickup' ? `Pick up · <b>${j.restaurant.name}</b>` : `Deliver · <b>${j.customer}</b>`;
            const timer = j.stage === 'dropoff' ? Math.ceil(j.timeLeft) : null;
            const timeTxt = timer === null ? '' : timer >= 0 ? `${Math.floor(timer / 60)}:${String(timer % 60).padStart(2, '0')}` : 'LATE';
            html = `<div class="ms-head"><span class="ms-app">${APP_NAME}</span><span class="ms-item">${orderLabel(j)}</span></div>
                <div class="ms-step ${j.stage}">${step}</div>${j.note ? `<div class="ms-note">${j.note === 'sleeping' && j.woke ? '😭 Baby awake: no tip' : `${NOTES[j.note].icon} ${NOTES[j.note].short}`}</div>` : ''}${this.extras.carryingDurian(j) ? '<div class="ms-note">🍈 Durian on board: people will run</div>' : ''}
                <div class="ms-meta"><span>📍 ${dist} m</span>${timeTxt ? `<span class="ms-timer ${timer < 10 ? 'hot' : ''}">⏱ ${timeTxt}</span>` : `<span>💵 ${money(j.pay)}</span>`}
                <span class="ms-food" title="${j.kind === 'ride' ? 'Passenger comfort' : 'Food condition'}">${j.kind === 'ride' ? '😊' : '🥡'} ${Math.round(j.quality)}%</span></div>`;
        }
        // the other order in the box
        for (const other of j && p ? this.jobs.filter(x => x !== j) : []) {
            const s = this.stopOf(other), dd = Math.round(Math.hypot(p.x - s.x, p.z - s.z));
            html += `<div class="ms-also">${other.kind === 'ride' ? `🛺 ${other.stage === 'pickup' ? `pick up ${other.customer}` : `drop ${other.customer} at ${other.to}`}` : `📦 ${other.stage === 'pickup' ? `pick up ${other.restaurant.name}` : `deliver ${other.customer}`}`} · ${dd} m</div>`;
        }
        if (force || html !== this._last) { this.hud.innerHTML = html; this._last = html; }
        this.hud.classList.toggle('active', !!j);
    }
}
