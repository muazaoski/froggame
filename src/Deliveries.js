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
const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');
export const money = fmt;

// ---------------------------------------------------------------- wallet
// Pay preview (the server computes the real pay with the same formula).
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

    render() { if (this.amountEl) this.amountEl.textContent = fmt(this.money); }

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
        this.job = null;
        this.offers = [];
        this.offersAt = 0;
        this.listeners = new Set();
        this.stats = { done: 0, earned: 0 };
        this.upgrades = {};
        this.shop = {};
        this.registered = false;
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
            this.shop = st.shop || {};
            this.registered = !!st.registered;
            this.changed();
        });
        socket.on('econ:paid', (r) => this.onPaid(r));
        socket.on('econ:reject', (why) => {
            const j = this.job;
            // Position not synced yet: step back and retry in a moment.
            if (j && why === 'Not at the restaurant') { j.stage = 'pickup'; j.retryAt = performance.now() + 800; return; }
            if (j && why === 'Not at the customer') { j.stage = 'dropoff'; j.retryAt = performance.now() + 800; return; }
            if (j?.stage === 'delivering') j.stage = 'dropoff';
            if (why === 'Too fast' || why === 'No active order' || /voided/.test(why)) { this.job = null; this.beacon.visible = false; this.changed(); }
            this.world.showToast?.(`${APP_NAME}: ${why}`);
        });
    }

    // Upgrade effects (levels come from the server).
    get effects() {
        const u = this.upgrades || {};
        return { scooter: 1 + .12 * (u.scooter || 0), bag: Math.max(.3, 1 - .35 * (u.bag || 0)), jump: 1 + .1 * (u.legs || 0) };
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
        for (let tries = 0; offers.length < 3 && tries < 40; tries++) {
            const r = pool[Math.floor(Math.random() * pool.length)];
            if (used.has(r)) continue;
            const homes = city.houses.filter(h => { const d = dist(h.door, r.door); return d > 70 && d < 320; });
            if (!homes.length) continue;
            const h = homes[Math.floor(Math.random() * homes.length)];
            used.add(r);
            const toShop = dist(p, r.door), trip = dist(r.door, h.door);
            const menu = MENUS[r.name] || ['🥡 Takeaway'];
            const qty = 1 + Math.floor(Math.random() * 3);
            offers.push({
                id: Math.random().toString(36).slice(2), restaurant: r, house: h,
                item: menu[Math.floor(Math.random() * menu.length)], qty,
                customer: CUSTOMERS[Math.floor(Math.random() * CUSTOMERS.length)],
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
        if (this.job) return false;
        this.job = { ...offer, stage: 'pickup', timeLeft: offer.timeLimit, quality: 100, lastHealth: this.world.localFrog?.health ?? 0 };
        this.offers = this.offers.filter(o => o !== offer);
        this.world.showToast?.(`${APP_NAME}: pick up ${offer.qty}× ${offer.item} at ${offer.restaurant.name}`);
        this.changed();
        return true;
    }

    cancel(reason = 'cancelled') {
        if (!this.job) return;
        const msg = reason === 'timeout' ? 'Order cancelled — the customer gave up 😤' : 'Order cancelled.';
        this.job = null;
        this.beacon.visible = false;
        this.socket?.emit('econ:cancel');
        this.world.showToast?.(msg);
        this.changed();
    }

    // Where the player should go right now (for the beacon and the minimap).
    get target() {
        const j = this.job;
        if (!j) return null;
        const d = j.stage === 'pickup' ? j.restaurant.door : j.house.door;
        return { x: d.x, z: d.z, kind: j.stage };
    }

    update(dt) {
        const j = this.job, p = this.player();
        this.updateBeacon(dt);
        this.hudTimer = (this.hudTimer || 0) - dt;
        const hudDue = this.hudTimer <= 0;
        if (hudDue) this.hudTimer = .2; // the card refreshes 5x a second, not every frame
        if (!j || !p) { if (hudDue) this.renderHud(); return; }
        const frog = this.world.localFrog;
        // Food gets damaged when you do.
        if (frog) {
            if (frog.health < j.lastHealth && !frog.isDead) j.quality = Math.max(0, j.quality - (j.lastHealth - frog.health) * .45 * this.effects.bag);
            j.lastHealth = frog.health;
            if (frog.isDead && j.stage === 'dropoff') { j.quality = 0; }
        }
        const waiting = performance.now() < (j.retryAt || 0);
        if (j.stage === 'pickup') {
            if (!waiting && Math.hypot(p.x - j.restaurant.door.x, p.z - j.restaurant.door.z) < PICKUP_RADIUS && Math.abs(p.y - 1) < 4) {
                j.stage = 'dropoff';
                j.timeLeft = j.timeLimit;
                this.socket?.emit('econ:pickup', { id: j.id, restaurant: j.restaurant.name, rx: j.restaurant.door.x, rz: j.restaurant.door.z, hx: j.house.door.x, hz: j.house.door.z });
                if (!j.toldPickup) this.world.showToast?.(`Picked up ${j.qty}× ${j.item}! Deliver to ${j.customer}, ${j.house.address}`);
                j.toldPickup = true;
                this.world.audio?.playSpatial?.('respawn', frog.mesh.position, { volume: .5, playbackRate: 1.6 });
                this.changed();
            }
        } else if (j.stage === 'dropoff') {
            j.timeLeft -= dt;
            if (!waiting && Math.hypot(p.x - j.house.door.x, p.z - j.house.door.z) < DROP_RADIUS && Math.abs(p.y - 1) < 4) this.complete();
            else if (j.timeLeft < -45) this.cancel('timeout');
        }
        if (hudDue || !this.job) this.renderHud();
    }

    // At the door: the server checks where we are and pays (or says why not).
    complete() {
        const j = this.job;
        j.stage = 'delivering';
        if (!this.socket?.connected) { this.world.showToast?.(`${APP_NAME}: offline - can't get paid`); j.stage = 'dropoff'; return; }
        this.socket.emit('econ:deliver', { id: j.id, quality: Math.round(j.quality) });
    }

    onPaid(r) {
        const j = this.job;
        const rating = r.late ? '⭐⭐' : r.quality > 80 && r.tip > 0 ? '⭐⭐⭐⭐⭐' : r.quality > 50 ? '⭐⭐⭐⭐' : '⭐⭐⭐';
        this.wallet.pop(r.total);
        this.world.showToast?.(`Delivered! ${rating} +${money(r.total)}${r.tip ? ` (tip ${money(r.tip)})` : r.late ? ' (late)' : ''}`);
        if (this.world.localFrog?.mesh) this.world.audio?.playSpatial?.('respawn', this.world.localFrog.mesh.position, { volume: .7, playbackRate: 1.25 });
        if (j) { this.job = null; this.beacon.visible = false; }
        this.offersAt = 0; // fresh orders
        this.changed();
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
            const step = j.stage === 'pickup' ? `Pick up · <b>${j.restaurant.name}</b>` : `Deliver · <b>${j.customer}</b>`;
            const timer = j.stage === 'dropoff' ? Math.ceil(j.timeLeft) : null;
            const timeTxt = timer === null ? '' : timer >= 0 ? `${Math.floor(timer / 60)}:${String(timer % 60).padStart(2, '0')}` : 'LATE';
            html = `<div class="ms-head"><span class="ms-app">${APP_NAME}</span><span class="ms-item">${j.qty}× ${j.item}</span></div>
                <div class="ms-step ${j.stage}">${step}</div>
                <div class="ms-meta"><span>📍 ${dist} m</span>${timeTxt ? `<span class="ms-timer ${timer < 10 ? 'hot' : ''}">⏱ ${timeTxt}</span>` : `<span>💵 ${money(j.pay)}</span>`}
                <span class="ms-food" title="Food condition">🥡 ${Math.round(j.quality)}%</span></div>`;
        }
        if (force || html !== this._last) { this.hud.innerHTML = html; this._last = html; }
        this.hud.classList.toggle('active', !!j);
    }
}
