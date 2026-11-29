// Server-authoritative economy: HopEats pay, the shop, and leaderboards.
//
// The client never says "give me $X". It reports a pickup (at a restaurant)
// and a drop-off (at a house); the server checks the player's own
// server-side position at both moments, that the trip wasn't impossibly
// fast, rate-limits deliveries, and works out the pay itself from the
// distance and time. Purchases are priced and checked here too.
//
// Wallets belong to an account (persistent, ranked on the leaderboard) or,
// for guests, to a random token stored in their browser (persistent, not
// ranked).

const SHOP = {
    scooter: { name: 'Turbo Scooter', icon: '🛴', desc: 'Faster scooter: +12% speed per level.', prices: [150, 400, 900] },
    bigbag:  { name: 'Bigger Bag',    icon: '🎒', desc: 'More room to pack: +20% bag size per level.', prices: [180, 450] },
    suspension: { name: 'Suspension', icon: '🛞', desc: 'Softer ride: the food feels 30% fewer jolts per level.', prices: [140, 380, 800] },
    wrap:    { name: 'Bubble Wrap',   icon: '🫧', desc: 'Packaging takes less damage per hit: −35% per level.', prices: [120, 350] },
    cupholder: { name: 'Cup Holder',  icon: '🥤', desc: 'Drinks stay upright and never spill.', prices: [160] },
    pockets: { name: 'Pocket Dividers', icon: '🗂️', desc: 'Card walls you slide into place while packing: food stays in its pocket. +1 divider per level.', prices: [110, 280, 560] },
    drybag:  { name: 'Dry Bag Liner', icon: '💧', desc: 'Waterproof liner: flood water cannot soak the food in your bag.', prices: [160] },
    divider: { name: 'Insulated Divider', icon: '🧊', desc: 'Your dividers block heat: hot and cold can sit either side. Comes with one divider.', prices: [220] },
    vest:    { name: 'Hi-Vis Vest',   icon: '🦺', desc: 'Reflective vest: drivers spot you twice as far away at night and in storms.', prices: [180] },
    legs:    { name: 'Spring Legs',   icon: '🦵', desc: 'Jump higher: +10% per level.', prices: [200, 600] },
    nitro:   { name: 'Nitro (NOS)',   icon: '🔥', desc: 'Shift while riding: a burst of speed. Longer burst, quicker refill per level. Drinks battery.', prices: [250, 600, 1200] },
    brakes:  { name: 'Brek Cakera',   icon: '🛑', desc: 'Disc brakes: stop much faster, and hard braking jolts the food less.', prices: [120, 320] },
    tyres:   { name: 'Tayar Hujan',   icon: '🌧️', desc: 'Rain tyres: full grip and braking in the wet, and you push through floods.', prices: [150] },
    exhaust: { name: 'Ekzos Racing',  icon: '📢', desc: 'Loud racing exhaust: +6% top speed, frogs jump out of your way. Police hear you coming.', prices: [220] },
    guard:   { name: 'Crash Guard',   icon: '🛡️', desc: 'Crash bars: shrug off bumps that would throw you off. Stronger per level.', prices: [180, 450, 900] },
    doublebox: { name: 'Double-Decker Box', icon: '📦', desc: 'A second food box stacked on top: take two orders at once.', prices: [500] },
    sidecar: { name: 'Sidecar', icon: '🛺', desc: 'A sidecar for HopRide passengers: pick them up, drop them off, earn fares. Smooth riding earns tips.', prices: [650] },
    gps:     { name: 'Phone Holder + GPS', icon: '📱', desc: 'A phone on your handlebar shows the next turn, and arrows on the road lead you to the job or your map pin.', prices: [140] },
    battery: { name: 'Bateri Besar',  icon: '🔋', desc: 'Bigger battery: +40% range per level.', prices: [160, 400, 900] },
    charm:   { name: 'Lucky Charm',   icon: '🍀', desc: '+20% tips on every delivery.', prices: [300] },
    // Garage parts for your personal scooter (bought and fitted in the garage).
    p_lights:  { name: 'Headlight',     icon: '🔦', desc: 'A real headlight, in the colour you pick.', prices: [90], part: true },
    p_glow:    { name: 'Underglow',     icon: '🌈', desc: 'Neon glow under the deck.', prices: [220], part: true },
    p_duck:    { name: 'Rubber Duck',   icon: '🦆', desc: 'Rides on your handlebar. Wobbles.', prices: [60], part: true },
    p_dice:    { name: 'Fuzzy Dice',    icon: '🎲', desc: 'Swing when you steer.', prices: [60], part: true },
    p_flag:    { name: 'Tall Flag',     icon: '🚩', desc: 'So everyone sees you coming.', prices: [80], part: true },
    p_spoiler: { name: 'Spoiler',       icon: '🏁', desc: 'Adds 0 km/h. Looks fast.', prices: [150], part: true },
    p_basket:  { name: 'Flower Basket', icon: '🧺', desc: 'A wicker basket of flowers up front.', prices: [90], part: true },
    p_eyes:    { name: 'Googly Eyes',   icon: '👀', desc: 'They rattle when you ride.', prices: [50], part: true },
    p_horn:    { name: 'Clown Horn',    icon: '📯', desc: 'A brass horn with a squeezy bulb.', prices: [70], part: true },
    // Horns (garage): the free beep needs no item.
    hn_ribbit:  { name: 'Ribbit Horn',   icon: '🐸', desc: 'A proud frog croak.', prices: [40], part: true, horn: true },
    hn_honk:    { name: 'Clown Honk',    icon: '🤡', desc: 'Squeezy bulb honk.', prices: [50], part: true, horn: true },
    hn_squeak:  { name: 'Squeaky Toy',   icon: '🦆', desc: 'Like stepping on a rubber duck.', prices: [45], part: true, horn: true },
    hn_bell:    { name: 'Bike Bell',     icon: '🔔', desc: 'Ring ring, coming through.', prices: [35], part: true, horn: true },
    hn_boing:   { name: 'Boing!',        icon: '🌀', desc: 'Cartoon spring boing.', prices: [60], part: true, horn: true },
    hn_bighorn: { name: 'Big Horn',      icon: '📯', desc: 'Loud. Very loud.', prices: [90], part: true, horn: true },
    hn_fanfare: { name: 'Royal Fanfare', icon: '🎺', desc: 'Announce your arrival.', prices: [120], part: true, horn: true },
    // Speedometer skins (garage): the classic dial needs no item.
    sp_digital: { name: 'Kapchai Digital', icon: '📟', desc: 'Green LCD speedo with a bar graph.', prices: [60], part: true, speedo: true },
    sp_retro:   { name: 'Retro Chrome',    icon: '🪞', desc: 'Cream face, chrome bezel.', prices: [80], part: true, speedo: true },
    sp_neon:    { name: 'Neon Night',      icon: '🌃', desc: 'A glowing arc that fills as you go.', prices: [110], part: true, speedo: true },
    sp_racing:  { name: 'Racing Carbon',   icon: '🏁', desc: 'Carbon fibre, redline and a shift light.', prices: [140], part: true, speedo: true },
    sp_frog:    { name: 'Froggy',          icon: '🐸', desc: 'A frog face; the needle is its tongue.', prices: [100], part: true, speedo: true },
    sp_rempit:  { name: 'Rempit Turbo',    icon: '🔥', desc: 'Chrome and flames that grow with speed.', prices: [160], part: true, speedo: true },
    snack:   { name: 'Fly Smoothie',  icon: '🥤', desc: 'Heal to full right now.', prices: [25], consumable: true },
};

// ---- personal ride looks: checked here so nobody shows parts they don't own ----
const HEX = /^#[0-9a-f]{6}$/i;
const LIGHTS = ['off', 'warm', 'white', 'ice', 'pink', 'lime'];
const ADDONS = ['duck', 'dice', 'flag', 'spoiler', 'basket', 'eyes', 'horn'];
const HORNS = ['beep', 'ribbit', 'honk', 'squeak', 'bell', 'boing', 'bighorn', 'fanfare'];
const SPEEDOS = ['classic', 'digital', 'retro', 'neon', 'racing', 'frog', 'rempit'];
const STICKER_IDS = ['hop', 'frog', 'star', 'heart', 'flame', 'bolt', 'fast', 'smile', 'pizza', 'fly', 'lily', 'no1', 'ribbit', 'skull', 'peace', 'honk'];
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
function sanitizeRide(raw, up) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const hex = (v, d) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
    return {
        paint: hex(r.paint, '#2ecc71'), trim: hex(r.trim, '#f6f0e4'), wheels: hex(r.wheels, '#3b3548'), bag: hex(r.bag, '#ffd23f'),
        light: up.p_lights && LIGHTS.includes(r.light) ? r.light : 'off',
        glow: up.p_glow ? hex(r.glow, null) : null,
        horn: HORNS.includes(r.horn) && (r.horn === 'beep' || up['hn_' + r.horn]) ? r.horn : 'beep',
        speedo: SPEEDOS.includes(r.speedo) && (r.speedo === 'classic' || up['sp_' + r.speedo]) ? r.speedo : 'classic',
        addons: Array.isArray(r.addons) ? [...new Set(r.addons.filter(a => ADDONS.includes(a) && up['p_' + a]))] : [],
        double: !!up.doublebox, sidecar: !!up.sidecar,
        stickers: Array.isArray(r.stickers) ? r.stickers.slice(0, 12).filter(st => st && STICKER_IDS.includes(st.s)).map(st => ({
            s: st.s, f: [0, 1, 2].includes(st.f) ? st.f : 1, u: num(st.u, 0, 1, .5), v: num(st.v, 0, 1, .5), r: num(st.r, -3.2, 3.2, 0), k: num(st.k, .5, 1.8, 1),
        })) : undefined,
    };
}
// ---- UNIHOP clothes: ids are "type.pattern.colour" from fits.json ----
const FITS = require('./fits.json');
const BASE_COLORS = Array.from({ length: 16 }, (_, i) => i);
function fitItem(id) {
    if (typeof id !== 'string' || id.length > 40) return null;
    const [type, pattern, c] = id.split('.');
    const t = Object.prototype.hasOwnProperty.call(FITS.types, type) ? FITS.types[type] : null;
    const color = Number(c);
    if (!t || !Object.prototype.hasOwnProperty.call(t.patterns, pattern) || !Number.isInteger(color) || !(t.colors || BASE_COLORS).includes(color)) return null;
    return { id, type, pattern, color, slot: t.slot, price: t.price + t.patterns[pattern], name: t.name };
}
const MAX_CLOSET = 400;
function sanitizeFit(raw, closet) {
    const own = new Set(closet || []), out = {};
    for (const slot of Object.keys(FITS.slots)) {
        const id = raw && typeof raw === 'object' ? raw[slot] : null;
        const it = fitItem(id);
        if (it && it.slot === slot && own.has(id)) out[slot] = id;
    }
    return out;
}
const lookOf = (w) => ({ vest: !!w.upgrades.vest && !w.upgrades._vestOff, ride: w.upgrades._ride || w.upgrades.doublebox || w.upgrades.sidecar ? sanitizeRide(w.upgrades._ride, w.upgrades) : null, fit: sanitizeFit(w.upgrades._fit, w.upgrades._closet) });

const NEAR = 9;                 // metres: server position must be this close to the door
const MIN_GAP_MS = 4000;        // at most one delivery every 4 s (two orders can share a street)
// How many orders you can carry: one, plus the Double-Decker Box.
const maxJobs = (w) => 1 + (w?.upgrades?.doublebox ? 1 : 0);
// ... and one HopRide passenger with the Sidecar.
const maxRides = (w) => (w?.upgrades?.sidecar ? 1 : 0);
const MAX_SPEED = 45;           // faster than any legal way of moving (scooter, swings)

// Getting busted: fine by wanted stars (index = stars).
const POLICE_FINES = [0, 5, 10, 18, 28, 40];
// Charging stations (shared with the client): price per % of battery.
const STATIONS = require('./stations.json');
const SPECIAL_PAY = { durian: 10, crab: 7, goldfish: 7 };
const MAX_DEBT = 100;             // unpaid fines / bills can take you down to -$100
// Dying: Hop General's bill is $8 plus 10% of the cash you have, at most $50.
const hospitalBill = (money) => Math.min(50, 8 + Math.round(Math.max(0, money) * .1));
const tripPay = (trip) => ({ base: Math.round(10 + trip * .12), tipMax: Math.round(4 + trip * .05), timeLimit: Math.round(trip / 6.5 + 22) });
const finite = (...v) => v.every(n => typeof n === 'number' && Number.isFinite(n));
const weekStartUtc = () => {
    const d = new Date(); const day = (d.getUTCDay() + 6) % 7; // Monday = 0
    d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - day);
    return d.toISOString().replace('T', ' ').slice(0, 19);
};

function setup(db) {
    for (const col of ['money INTEGER DEFAULT 0', 'deliveries INTEGER DEFAULT 0', 'earned INTEGER DEFAULT 0', "upgrades TEXT DEFAULT '{}'"]) {
        try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch { /* exists */ }
    }
    db.exec(`
        CREATE TABLE IF NOT EXISTS guest_wallets (
            token TEXT PRIMARY KEY, money INTEGER DEFAULT 0, deliveries INTEGER DEFAULT 0, earned INTEGER DEFAULT 0,
            upgrades TEXT DEFAULT '{}', updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS economy_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, user_id INTEGER, amount INTEGER NOT NULL,
            label TEXT NOT NULL, kind TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_econ_owner ON economy_log(owner, id);
        CREATE INDEX IF NOT EXISTS idx_econ_board ON economy_log(kind, created_at);
    `);
    return {
        getUser: db.prepare('SELECT id, username, money, deliveries, earned, upgrades FROM users WHERE id = ?'),
        setUser: db.prepare('UPDATE users SET money = ?, deliveries = ?, earned = ?, upgrades = ? WHERE id = ?'),
        getGuest: db.prepare('SELECT token, money, deliveries, earned, upgrades FROM guest_wallets WHERE token = ?'),
        newGuest: db.prepare('INSERT OR IGNORE INTO guest_wallets (token) VALUES (?)'),
        setGuest: db.prepare('UPDATE guest_wallets SET money = ?, deliveries = ?, earned = ?, upgrades = ?, updated_at = CURRENT_TIMESTAMP WHERE token = ?'),
        log: db.prepare('INSERT INTO economy_log (owner, user_id, amount, label, kind) VALUES (?, ?, ?, ?, ?)'),
        history: db.prepare('SELECT amount, label, created_at FROM economy_log WHERE owner = ? ORDER BY id DESC LIMIT 12'),
        topAll: db.prepare(`SELECT username AS name, earned, deliveries, (upgrades LIKE '%"_smooth":1%') AS smooth FROM users WHERE earned > 0 ORDER BY earned DESC, deliveries DESC LIMIT 10`),
        rankAll: db.prepare('SELECT COUNT(*) + 1 AS rank FROM users WHERE earned > ?'),
        topWeek: db.prepare(`SELECT u.username AS name, SUM(l.amount) AS earned, COUNT(*) AS deliveries, (u.upgrades LIKE '%"_smooth":1%') AS smooth FROM economy_log l JOIN users u ON u.id = l.user_id
            WHERE l.kind = 'delivery' AND l.user_id IS NOT NULL AND l.created_at >= ? GROUP BY l.user_id ORDER BY earned DESC LIMIT 10`),
        weekOf: db.prepare(`SELECT COALESCE(SUM(amount), 0) AS earned FROM economy_log WHERE kind = 'delivery' AND user_id = ? AND created_at >= ?`),
        rankWeek: db.prepare(`SELECT COUNT(*) + 1 AS rank FROM (SELECT user_id, SUM(amount) AS e FROM economy_log WHERE kind = 'delivery' AND user_id IS NOT NULL AND created_at >= ? GROUP BY user_id) WHERE e > ?`),
    };
}

function attach(io, db, { auth, players }) {
    const q = setup(db);
    const sessions = new Map(); // socket.id -> { owner, userId, token, job, lastDelivery }

    const load = (s) => {
        const row = s.userId ? q.getUser.get(s.userId) : q.getGuest.get(s.token);
        if (!row) return null;
        let upgrades = {};
        try { upgrades = JSON.parse(row.upgrades || '{}'); } catch { /* corrupt -> reset */ }
        return { money: row.money || 0, deliveries: row.deliveries || 0, earned: row.earned || 0, upgrades };
    };
    const save = (s, w) => {
        // When did this wallet go into the red? (The loan shark keeps count.)
        if (w.money < 0) w.upgrades._debtSince ||= Date.now(); else delete w.upgrades._debtSince;
        const up = JSON.stringify(w.upgrades);
        if (s.userId) q.setUser.run(w.money, w.deliveries, w.earned, up, s.userId);
        else q.setGuest.run(w.money, w.deliveries, w.earned, up, s.token);
    };
    const state = (s) => {
        const w = load(s);
        if (!w) return null;
        return { ...w, registered: !!s.userId, history: q.history.all(s.owner), shop: SHOP };
    };

    io.on('connection', (socket) => {
        const session = () => sessions.get(socket.id);

        // Client says hello after joining; we bind the wallet (account or guest token).
        socket.on('econ:hello', (data) => {
            const userId = auth.getUserId(socket.id);
            let token = typeof data?.guestToken === 'string' && /^[a-z0-9]{16,40}$/i.test(data.guestToken) ? data.guestToken : null;
            if (!userId && !token) return;
            const s = { userId: userId || null, token, owner: userId ? `u:${userId}` : `g:${token}`, jobs: [], lastDelivery: 0, lastMsg: 0 };
            if (!userId) q.newGuest.run(token);
            sessions.set(socket.id, s);
            socket.emit('econ:state', state(s));
            shareLook(s);
        });

        // Everyone sees your vest and scooter: the look lives on players[id]
        // (so late joiners get it in currentPlayers) and changes are broadcast.
        const shareLook = (s) => {
            const w = load(s);
            if (!w) return;
            s.look = lookOf(w);
            if (players[socket.id]) { players[socket.id].look = s.look; io.emit('playerLook', { id: socket.id, look: s.look }); }
        };
        // joinGame may arrive after econ:hello: attach the look once the player exists.
        socket.on('joinGame', () => setImmediate(() => {
            const s = session();
            if (s?.look && players[socket.id]) { players[socket.id].look = s.look; socket.broadcast.emit('playerLook', { id: socket.id, look: s.look }); }
        }));

        // Honk: everyone nearby hears your horn (the one you own and fitted).
        socket.on('honk', () => {
            const s = session(), p = players[socket.id], now = Date.now();
            if (!p || now - (s?.lastHonk || 0) < 350) return;
            if (s) s.lastHonk = now;
            const horn = s?.look?.ride?.horn || 'beep';
            socket.broadcast.emit('playerHonk', { id: socket.id, horn });
        });

        // Garage: save your scooter's look (rate-limited, validated against what you own).
        socket.on('econ:look', (ride, cb) => {
            const s = session(), reply = typeof cb === 'function' ? cb : () => {};
            if (!s) return reply({ ok: false });
            const now = Date.now();
            if (now - (s.lastLook || 0) < 400) return reply({ ok: false, error: 'Too fast' });
            s.lastLook = now;
            const w = load(s);
            w.upgrades._ride = sanitizeRide(ride, w.upgrades);
            save(s, w);
            shareLook(s);
            reply({ ok: true, ride: w.upgrades._ride });
        });

        // Picked up an order: the server must see the player at the restaurant.
        socket.on('econ:pickup', (d) => {
            const s = session(), p = players[socket.id];
            if (!s || !p || !d || !finite(d.rx, d.rz, d.hx, d.hz)) return;
            const id = String(d.id || '').slice(0, 24);
            if (Math.hypot(p.x - d.rx, p.z - d.rz) > NEAR) return socket.emit('econ:reject', 'Not at the restaurant', id);
            const trip = Math.hypot(d.hx - d.rx, d.hz - d.rz);
            if (trip < 30 || trip > 700) return socket.emit('econ:reject', 'Bad order', id);
            s.jobs = s.jobs.filter(j => j.id !== id);
            const ride = d.kind === 'ride', w = load(s);
            if (s.jobs.filter(j => j.ride === ride).length >= (ride ? maxRides(w) : maxJobs(w))) return socket.emit('econ:reject', ride ? 'No seat free' : 'Your box is full', id);
            s.jobs.push({ id, ride, rx: d.rx, rz: d.rz, hx: d.hx, hz: d.hz, trip, pickedAt: Date.now(), restaurant: String(d.restaurant || 'Order').slice(0, 24),
                path: 0, last: { x: p.x, z: p.z }, teleported: false });
        });

        // Watch the trip: the player has to actually travel it. A jump of
        // more than 40 m between two position updates is a teleport.
        socket.on('playerMove', (d) => {
            const jobs = session()?.jobs;
            if (!jobs?.length || !d || !finite(d.x, d.z)) return;
            for (const j of jobs) {
                const step = Math.hypot(d.x - j.last.x, d.z - j.last.z);
                if (step > 40) j.teleported = true;
                else j.path += step;
                j.last = { x: d.x, z: d.z };
            }
        });

        // Cancel one order (by id), or all of them.
        socket.on('econ:cancel', (id) => { const s = session(); if (s) s.jobs = id ? s.jobs.filter(j => j.id !== String(id)) : []; });

        // Delivered: at the door, not impossibly fast, not too often. Pay is computed here.
        socket.on('econ:deliver', (d) => {
            const s = session(), p = players[socket.id];
            if (!s || !p || !d) return;
            const id = String(d.id), j = s.jobs.find(x => x.id === id);
            if (!j) return socket.emit('econ:reject', 'No active order', id);
            if (Math.hypot(p.x - j.hx, p.z - j.hz) > NEAR) return socket.emit('econ:reject', 'Not at the customer', id);
            const now = Date.now(), elapsed = (now - j.pickedAt) / 1000;
            if (elapsed < j.trip / MAX_SPEED || j.teleported || j.path < j.trip * .6) { s.jobs = s.jobs.filter(x => x !== j); return socket.emit('econ:reject', j.teleported ? 'Order voided (teleport)' : 'Too fast', id); }
            if (now - s.lastDelivery < MIN_GAP_MS) return socket.emit('econ:reject', 'Slow down', id);
            const w = load(s);
            const quality = Math.max(0, Math.min(100, finite(d.quality) ? d.quality : 100)) / 100;
            const tp = tripPay(j.trip), tipMax = tp.tipMax, timeLimit = tp.timeLimit, base = j.ride ? Math.round(tp.base * 1.3) : tp.base; // passengers pay a bit more
            const late = elapsed > timeLimit;
            const charm = w.upgrades.charm ? 1.2 : 1;
            // Pro Packer: a well-packed bag earns a bigger tip (grade from the packing screen).
            const packing = { A: 1.25, B: 1.1 }[d.grade] || 1;
            // Door notes: wake the baby and there's no tip; sit through Aunty's chat and it's bigger.
            const woke = d.woke === true, chat = d.chat === true && !woke;
            const tip = late || woke ? 0 : Math.round(tipMax * ((timeLimit - elapsed) / timeLimit + .25) * quality * charm * packing * (chat ? 1.6 : 1));
            // Special cargo (durian, live crab, goldfish) pays a little extra.
            const special = SPECIAL_PAY[d.special] || 0;
            const pay = Math.round((late ? base * .5 : base) * (.6 + .4 * quality)) + special;
            const total = pay + tip;
            w.money += total; w.deliveries += 1; w.earned += total;
            // Smooth Operator: 10 deliveries in a row with zero damage.
            w.upgrades._streak = quality >= .99 && !late ? (w.upgrades._streak || 0) + 1 : 0;
            const badge = w.upgrades._streak >= 10 && !w.upgrades._smooth;
            if (badge) w.upgrades._smooth = 1;
            save(s, w);
            q.log.run(s.owner, s.userId, total, `${j.ride ? 'HopRide' : 'HopEats'} · ${j.restaurant}`, 'delivery');
            s.jobs = s.jobs.filter(x => x !== j); s.lastDelivery = now;
            socket.emit('econ:paid', { id, total, tip, late, special, woke, chat, quality: Math.round(quality * 100), elapsed: Math.round(elapsed), proPacker: packing > 1.2 && !late, streak: w.upgrades._streak, badge });
            socket.emit('econ:state', state(s));
        });

        // Shop: the server knows the prices and what you own.
        socket.on('econ:buy', (itemId, cb) => {
            const s = session(), item = Object.prototype.hasOwnProperty.call(SHOP, itemId) ? SHOP[itemId] : null;
            const reply = typeof cb === 'function' ? cb : () => {};
            if (!s || !item) return reply({ ok: false, error: 'Unknown item' });
            const w = load(s), level = w.upgrades[itemId] || 0;
            if (!item.consumable && level >= item.prices.length) return reply({ ok: false, error: 'Maxed out' });
            const price = item.prices[item.consumable ? 0 : level];
            if (w.money < price) return reply({ ok: false, error: 'Not enough cash' });
            w.money -= price;
            if (!item.consumable) w.upgrades[itemId] = level + 1;
            save(s, w);
            q.log.run(s.owner, s.userId, -price, `Shop · ${item.name}${item.consumable ? '' : ` Lv.${level + 1}`}`, 'purchase');
            reply({ ok: true, item: itemId, level: w.upgrades[itemId] || 0, price });
            socket.emit('econ:state', state(s));
            if (itemId === 'vest' || item.part || itemId === 'doublebox') shareLook(s);
        });

        // Stesen Cas: pay for the battery % that went in, at the station.
        socket.on('econ:charge', (d, cb) => {
            const s = session(), p = players[socket.id], reply = typeof cb === 'function' ? cb : () => {};
            if (!s || !p || !d) return reply({ ok: false, error: 'Not signed in' });
            const st = STATIONS.stations[d.station | 0], pct = Math.round(Number(d.pct));
            if (!st || !Number.isFinite(pct) || pct < 1 || pct > 100) return reply({ ok: false, error: 'Bad charge' });
            if (Math.hypot(p.x - st.x, p.z - st.z) > 9) return reply({ ok: false, error: 'Not at the station' });
            const now = Date.now();
            if (now - (s.lastCharge || 0) < 1500) return reply({ ok: false, error: 'Too fast' });
            const cost = Math.ceil(pct * STATIONS.rate);
            const w = load(s);
            if (w.money < cost) return reply({ ok: false, error: 'Not enough cash' });
            s.lastCharge = now;
            w.money -= cost;
            save(s, w);
            q.log.run(s.owner, s.userId, -cost, `Stesen Cas · ${st.name} (${pct}%)`, 'purchase');
            reply({ ok: true, cost });
            socket.emit('econ:state', state(s));
        });

        // UNIHOP: buy an item into your closet (once), then wear what you own.
        socket.on('econ:fitbuy', (id, cb) => {
            const s = session(), reply = typeof cb === 'function' ? cb : () => {};
            const it = fitItem(id);
            if (!s || !it) return reply({ ok: false, error: 'Unknown item' });
            const w = load(s), closet = Array.isArray(w.upgrades._closet) ? w.upgrades._closet : [];
            if (closet.includes(id)) return reply({ ok: false, error: 'Already yours' });
            if (closet.length >= MAX_CLOSET) return reply({ ok: false, error: 'Closet full' });
            if (w.money < it.price) return reply({ ok: false, error: 'Not enough cash' });
            w.money -= it.price;
            w.upgrades._closet = [...closet, id];
            save(s, w);
            q.log.run(s.owner, s.userId, -it.price, `UNIHOP · ${it.name}`, 'purchase');
            reply({ ok: true, id, price: it.price });
            socket.emit('econ:state', state(s));
        });
        // Hi-Vis Vest on or off (you keep owning it either way).
        socket.on('econ:vest', (on, cb) => {
            const s = session(), reply = typeof cb === 'function' ? cb : () => {};
            if (!s) return reply({ ok: false });
            const w = load(s);
            if (!w.upgrades.vest) return reply({ ok: false, error: "You don't own a vest" });
            if (on) delete w.upgrades._vestOff; else w.upgrades._vestOff = 1;
            save(s, w);
            shareLook(s);
            reply({ ok: true, on: !!on });
            socket.emit('econ:state', state(s));
        });
        socket.on('econ:fit', (fit, cb) => {
            const s = session(), reply = typeof cb === 'function' ? cb : () => {};
            if (!s) return reply({ ok: false });
            const now = Date.now();
            if (now - (s.lastFit || 0) < 300) return reply({ ok: false, error: 'Too fast' });
            s.lastFit = now;
            const w = load(s);
            w.upgrades._fit = sanitizeFit(fit, w.upgrades._closet);
            save(s, w);
            shareLook(s);
            reply({ ok: true, fit: w.upgrades._fit });
        });

        // Busted: the police fine scales with your wanted stars. Can't pay?
        // It goes on your tab: cash can go negative (down to -MAX_DEBT) and
        // your next deliveries pay it off; the shops won't sell to you until
        // you're back above the price. (The stars are the client's word, but a
        // fine only ever costs the sender, so there's nothing to gain by lying.)
        socket.on('econ:busted', (stars, cb) => {
            const s = session(), reply = typeof cb === 'function' ? cb : () => {};
            if (!s) return reply({ ok: false, fine: 0 });
            const now = Date.now();
            if (now - (s.lastBust || 0) < 8000) return reply({ ok: false, fine: 0 });
            s.lastBust = now;
            const st = Math.max(1, Math.min(5, Math.floor(Number(stars)) || 1));
            const w = load(s), after = Math.max(-MAX_DEBT, Math.min(w.money, w.money - POLICE_FINES[st])), fine = w.money - after;
            if (fine > 0) {
                w.money = after;
                save(s, w);
                q.log.run(s.owner, s.userId, -fine, `Police fine · ${'★'.repeat(st)}`, 'fine');
            }
            reply({ ok: true, fine, charged: POLICE_FINES[st], stars: st, money: w.money, maxDebt: MAX_DEBT });
            socket.emit('econ:state', state(s));
        });

        // Died: the hospital bill. Like fines, it can push you into debt.
        socket.on('econ:hospital', (cb) => {
            const s = session(), reply = typeof cb === 'function' ? cb : () => {};
            if (!s) return reply({ ok: false, bill: 0 });
            const now = Date.now();
            if (now - (s.lastHospital || 0) < 8000) return reply({ ok: false, bill: 0 });
            s.lastHospital = now;
            const w = load(s), charged = hospitalBill(w.money);
            const after = Math.max(-MAX_DEBT, Math.min(w.money, w.money - charged)), bill = w.money - after;
            if (bill > 0) {
                w.money = after;
                save(s, w);
                q.log.run(s.owner, s.userId, -bill, 'Hop General · medical bill', 'hospital');
            }
            reply({ ok: true, bill, charged, money: w.money, maxDebt: MAX_DEBT });
            socket.emit('econ:state', state(s));
        });

        socket.on('econ:leaderboard', (cb) => {
            if (typeof cb !== 'function') return;
            const s = session(), week = weekStartUtc();
            const out = { allTime: q.topAll.all(), weekly: q.topWeek.all(week), you: null, registered: !!s?.userId };
            if (s?.userId) {
                const u = q.getUser.get(s.userId), wk = q.weekOf.get(s.userId, week).earned;
                out.you = { name: u.username, earned: u.earned || 0, deliveries: u.deliveries || 0, rankAll: u.earned ? q.rankAll.get(u.earned).rank : null, weekEarned: wk, rankWeek: wk ? q.rankWeek.get(week, wk).rank : null };
            }
            cb(out);
        });

        socket.on('disconnect', () => sessions.delete(socket.id));
    });
}

module.exports = { attach, SHOP, sanitizeRide, sanitizeFit, fitItem };
