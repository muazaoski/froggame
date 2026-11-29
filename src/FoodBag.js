// "Put the Food in the Bag": the HopEats packing minigame and the bag you
// carry while delivering.
//
// One Matter.js world holds the restaurant counter and your bag. At pickup
// you drag the order from the counter into the bag (gravity, stacking,
// flings; you can take things back out). Then the counter goes away and the
// bag rides with you in a little window on the HUD: the food feels your real
// acceleration (braking, turns, jumps, landings, crashes), bumps crack the
// packaging, heavy things crush fragile ones, tipped drinks leak and make
// their neighbours soggy, and cold food melts next to hot food. The average
// condition of the food is the order's quality.
//
// Design notes from research: learnable rules (Bag It!: heavy crushes
// fragile), a visible settle so damage never feels random, finger-sized grab
// radius + springy drag + fling, and nothing you can't undo while packing.
import Matter from 'matter-js';
import { drawFood, shapePath } from './FoodArt.js';

const { Engine, Bodies, Body, Composite, Constraint, Events, Query, Vector } = Matter;

// ---- the menu: shape + traits per cuisine -------------------------------
const SIZE = 1.6; // all food a bit chunkier so it reads well on small screens
const T = (name, emoji, shape, w, h, color, traits = {}) => ({ name, emoji, shape, w: w * SIZE, h: h * SIZE, color, ...traits });
const CUISINE = {
    PIZZA: [T('Pizza box', '🍕', 'box', 96, 18, '#f2b441', { heavy: 1, hot: 1 })],
    RAMEN: [T('Ramen bowl', '🍜', 'bowl', 58, 30, '#ff7a6b', { liquid: 1, hot: 1 })],
    TACOS: [T('Taco tray', '🌮', 'box', 56, 22, '#ffd23f')],
    BURGER: [T('Burger box', '🍔', 'box', 44, 34, '#f6a191', { hot: 1 }), T('Fries', '🍟', 'cup', 28, 38, '#ff5a4a', { hot: 1 })],
    SUSHI: [T('Sushi tray', '🍣', 'box', 62, 18, '#9fe3c5', { fragile: 1, cold: 1 })],
    BAKERY: [T('Croissants', '🥐', 'round', 36, 36, '#f3d9a4'), T('Cake box', '🍰', 'box', 46, 40, '#ff8fc4', { fragile: 1 })],
    BOBA: [T('Boba', '🧋', 'cup', 26, 46, '#b7a6f2', { liquid: 1, cold: 1 })],
    CURRY: [T('Curry pot', '🍛', 'bowl', 54, 32, '#d9653b', { liquid: 1, hot: 1, heavy: 1 })],
    DONUTS: [T('Donut box', '🍩', 'box', 72, 22, '#ff8fc4')],
    NOODLES: [T('Noodle box', '🍜', 'box', 40, 40, '#3d9bf5', { hot: 1 })],
    KEBAB: [T('Kebab wrap', '🥙', 'box', 52, 22, '#f2b441', { hot: 1 })],
    SALAD: [T('Salad bowl', '🥗', 'bowl', 52, 28, '#58c25a', { cold: 1, fragile: 1 })],
    WAFFLES: [T('Waffle box', '🧇', 'box', 50, 24, '#f2b441')],
    'FLY FRY': [T('Fly bucket', '🪰', 'cup', 38, 40, '#7c5cd6', { hot: 1 })],
    'NASI LEMAK': [T('Nasi lemak', '🍛', 'box', 46, 26, '#23b5a5', { hot: 1 })],
    ROTI: [T('Roti pack', '🫓', 'box', 50, 16, '#ffd23f', { hot: 1 })],
    SATAY: [T('Satay box', '🍢', 'box', 64, 18, '#ff7a6b', { hot: 1 })],
    GELATO: [T('Gelato tub', '🍨', 'cup', 34, 34, '#9fe3c5', { cold: 1, fragile: 1 })],
    BBQ: [T('Ribs tray', '🍖', 'box', 70, 26, '#8a5a44', { heavy: 1, hot: 1 })],
    'DIM SUM': [T('Dim sum', '🥟', 'round', 44, 44, '#f6f0e4', { hot: 1, fragile: 1 })],
    // Pasar malam stalls (Market.js)
    'APAM BALIK': [T('Apam balik', '🥞', 'box', 54, 16, '#f2b441', { hot: 1 })],
    'RAMLY BURGER': [T('Ramly burger', '🍔', 'box', 42, 30, '#ff7a6b', { hot: 1 })],
    'AIR TEBU': [T('Air tebu', '🥤', 'cup', 24, 44, '#c8e26b', { liquid: 1, cold: 1 })],
    'KEROPOK LEKOR': [T('Keropok lekor', '🍢', 'box', 56, 18, '#e8b84a', { hot: 1 })],
    MURTABAK: [T('Murtabak', '🫓', 'box', 56, 20, '#f3d9a4', { hot: 1, heavy: 1 })],
    CENDOL: [T('Cendol', '🍧', 'cup', 28, 40, '#7ad17a', { cold: 1, liquid: 1 })],
    'CHAR KUEY TEOW': [T('Char kuey teow', '🍜', 'box', 42, 36, '#d9653b', { hot: 1 })],
    'KUIH MUIH': [T('Kuih box', '🍡', 'box', 48, 22, '#ff8fc4', { fragile: 1 })],
    'AYAM GOLEK': [T('Ayam golek', '🍗', 'box', 62, 28, '#c8742c', { hot: 1, heavy: 1 })],
    'JAGUNG MANIS': [T('Jagung cup', '🌽', 'cup', 26, 32, '#ffd23f', { hot: 1 })],
};
const DRINKS = [T('Iced tea', '🥤', 'cup', 24, 42, '#3d9bf5', { liquid: 1, cold: 1 }), T('Teh tarik', '☕', 'cup', 26, 34, '#d9b382', { liquid: 1, hot: 1 }), T('Boba', '🧋', 'cup', 26, 46, '#b7a6f2', { liquid: 1, cold: 1 })];
const SIDES = [T('Onsen eggs', '🥚', 'round', 28, 28, '#fffdf6', { fragile: 1 }), T('Sauce cup', '🥫', 'cup', 22, 20, '#e0283a', { liquid: 1 })];

export const TRAIT_ICONS = { heavy: '🧱', fragile: '🥚', liquid: '💧', hot: '🔥', cold: '❄️', live: '🦀', slosh: '🌊', spiky: '🌵', stinky: '🤢' };
// Special cargo: a live crab, a goldfish in a tied bag (like teh ikat), a durian.
export const SPECIALS = {
    crab: T('Live crab', '🦀', 'round', 34, 34, '#e8402a', { live: 1, special: 'crab' }),
    goldfish: T('Goldfish bag', '🐠', 'round', 32, 32, '#8fd3ff', { slosh: 1, fragile: 1, special: 'goldfish' }),
    durian: T('Durian', '🍈', 'round', 40, 40, '#a3b83a', { heavy: 1, spiky: 1, stinky: 1, special: 'durian' }),
};
const SPECIAL_FROM = { SUSHI: 'crab', 'DIM SUM': 'crab', BOBA: 'goldfish', 'NASI LEMAK': 'durian', ROTI: 'durian', SATAY: 'durian' };
export const TRAIT_TIPS = { heavy: 'Heavy: crushes what\'s under it', fragile: 'Fragile: cracks easily', liquid: 'Liquid: spills if it tips over', hot: 'Hot: melts cold food next to it', cold: 'Cold: melts next to hot food', live: 'Alive: scuttles about and pinches food it touches. Fence it in with a divider', slosh: 'Water bag: brake hard and it leaks', spiky: 'Spiky: spikes whatever it bumps into', stinky: "Stinky: people run from you and UNIHOP won't let you in" };

// An order: n items, mostly that restaurant's food, sometimes a drink or a side.
export function makeOrder(cuisine, n) {
    const mains = CUISINE[cuisine] || [T('Takeaway', '🥡', 'box', 46, 30, '#f6a191')];
    const items = [];
    for (let i = 0; i < n; i++) {
        // First item is the restaurant's dish; extras are a mix of more food,
        // drinks and sides (so the trait rules come into play).
        const r = Math.random();
        const src = i === 0 || r < .4 ? mains : r < .75 ? DRINKS : SIDES;
        items.push(src[Math.floor(Math.random() * src.length)]);
    }
    // Now and then the order includes special cargo from this kind of place.
    const sp = SPECIAL_FROM[cuisine];
    if (sp && Math.random() < .35) { if (items.length > 1) items[items.length - 1] = SPECIALS[sp]; else items.push(SPECIALS[sp]); }
    return items;
}

// ---- layout (world pixels) --------------------------------------------------
const W = 680, H = 330, FLOOR = 300;
const COUNTER = { x0: 24, x1: 330, y: 262 };
const BAG_BASE = { w: 205, h: 170 };

export class FoodBag {
    constructor(effects = {}) {
        this.effects = effects;
        this.engine = Engine.create({ gravity: { x: 0, y: 1, scale: .001 }, positionIterations: 8, velocityIterations: 6 });
        this.world = this.engine.world;
        const scale = effects.bagScale || 1;
        const bw = BAG_BASE.w * scale, bh = BAG_BASE.h * (1 + (scale - 1) * .5);
        this.bag = { x0: 380 + (300 - bw) / 2, x1: 380 + (300 - bw) / 2 + bw, top: FLOOR - bh, floor: FLOOR };
        this.items = [];
        this.stains = [];
        this.stage = 'packing';
        this.accum = 0;
        this.counter = [];
        this.buildStatics();
        Events.on(this.engine, 'collisionStart', (e) => this.onCollide(e));
    }

    buildStatics() {
        const b = this.bag, wall = 10, opt = { isStatic: true, friction: .8, label: 'wall' };
        this.walls = [
            Bodies.rectangle((b.x0 + b.x1) / 2, b.floor + wall / 2, b.x1 - b.x0 + wall * 2, wall, opt),
            Bodies.rectangle(b.x0 - wall / 2, (b.top + b.floor) / 2, wall, b.floor - b.top, opt),
            Bodies.rectangle(b.x1 + wall / 2, (b.top + b.floor) / 2, wall, b.floor - b.top, opt),
        ];
        // Pocket dividers (upgrade): card walls you slide along the bag while
        // packing; they stay put once zipped so food keeps to its pocket.
        // Insulated Divider makes them block heat too.
        const n = this.effects.pockets || 0;
        this.dividers = [];
        if (n) {
            const dh = Math.round((b.floor - b.top) * .58);
            let saved = null;
            try { saved = JSON.parse(localStorage.getItem('hopeats-dividers') || 'null'); } catch { /* none yet */ }
            for (let k = 0; k < n; k++) {
                const f = Array.isArray(saved) && saved.length === n ? saved[k] : (k + 1) / (n + 1);
                const x = b.x0 + clamp(f, .08, .92) * (b.x1 - b.x0);
                this.dividers.push(Bodies.rectangle(x, b.floor - dh / 2, DIV_W, dh, { ...opt, friction: .5, label: 'divider' }));
            }
            this.walls.push(...this.dividers);
        }
        this.counter = [
            Bodies.rectangle((COUNTER.x0 + COUNTER.x1) / 2, COUNTER.y + 8, COUNTER.x1 - COUNTER.x0, 16, { isStatic: true, friction: .9, label: 'counter' }),
            Bodies.rectangle(W / 2, H + 40, W * 2, 60, { isStatic: true, label: 'floor' }), // anything dropped lands somewhere
            Bodies.rectangle(-20, H / 2, 40, H * 2, { isStatic: true, label: 'edge' }),
            Bodies.rectangle(W + 20, H / 2, 40, H * 2, { isStatic: true, label: 'edge' }),
        ];
        Composite.add(this.world, [...this.walls, ...this.counter]);
    }

    // Put the order on the counter.
    load(defs) {
        // Lay items left to right; when the counter is full, start a row above
        // so nothing spawns overlapping (it drops gently onto the first row).
        let x = COUNTER.x0 + 16, base = COUNTER.y, rowH = 0;
        for (const d of defs) {
            if (x + d.w > COUNTER.x1 - 8 && x > COUNTER.x0 + 16) { x = COUNTER.x0 + 30; base -= rowH + 6; rowH = 0; }
            const body = this.makeBody(d, x + d.w / 2, base - d.h / 2 - 2);
            x += d.w + 12; rowH = Math.max(rowH, d.h);
            this.items.push({ def: d, body, hp: 100, hit: 0, leaking: false, soggy: 0 });
        }
        Composite.add(this.world, this.items.map(i => i.body));
    }

    makeBody(d, x, y) {
        const opt = { friction: .6, frictionAir: .02, restitution: .15, density: d.heavy ? .004 : .0012, chamfer: { radius: Math.min(8, d.h / 3) }, label: 'food' };
        let body;
        if (d.shape === 'round') body = Bodies.circle(x, y, d.w / 2, { ...opt, chamfer: undefined });
        else if (d.shape === 'cup') body = Bodies.trapezoid(x, y, d.w, d.h, .22, { ...opt, chamfer: { radius: 3 } });
        else if (d.shape === 'bowl') body = Bodies.trapezoid(x, y, d.w, d.h, -.35, { ...opt, chamfer: { radius: 6 } });
        else body = Bodies.rectangle(x, y, d.w, d.h, opt);
        // Cup holder: drinks can't tip over.
        if (d.liquid && this.effects.cupholder) Body.setInertia(body, Infinity);
        return body;
    }

    // ---- packing ------------------------------------------------------------
    inBag(item) {
        const p = item.body.position, b = this.bag;
        return p.x > b.x0 && p.x < b.x1 && p.y > b.top - 6 && p.y < b.floor;
    }
    allPacked() { return this.items.every(i => this.inBag(i)); }
    settled() { return this.items.every(i => i.body.speed < .6); }

    grab(x, y) {
        // A divider under the pointer (and no food right there) slides instead.
        const dv = this.dividerAt(x, y);
        if (dv) { this.dragDivider = dv; return { divider: true }; }
        let best = null, bestD = 34; // finger-sized grab radius
        for (const it of this.items) {
            const inside = Query.point([it.body], { x, y }).length > 0;
            const d = inside ? 0 : Vector.magnitude(Vector.sub(it.body.position, { x, y })) - Math.max(it.def.w, it.def.h) / 2;
            if (d < bestD) { bestD = d; best = it; }
        }
        if (!best) return null;
        const local = Vector.rotate(Vector.sub({ x, y }, best.body.position), -best.body.angle);
        this.drag = Constraint.create({ pointA: { x, y }, bodyB: best.body, pointB: local, stiffness: .12, damping: .12, length: 0 });
        Composite.add(this.world, this.drag);
        best.held = true;
        return best;
    }
    move(x, y) {
        if (this.dragDivider) return this.slideDivider(this.dragDivider, x);
        if (this.drag) this.drag.pointA = { x, y };
    }
    // The divider under the pointer while packing (food on top wins).
    dividerAt(x, y) {
        if (this.stage !== 'packing' || this.items.some(it => Query.point([it.body], { x, y }).length)) return null;
        return this.dividers.find(d => Math.abs(d.position.x - x) < 16 && y > d.bounds.min.y - 22 && y < this.bag.floor + 4) || null;
    }
    // Slide a divider sideways; it stops against food instead of shoving it.
    slideDivider(dv, x) {
        const b = this.bag, others = this.dividers.filter(d => d !== dv);
        const target = clamp(x, b.x0 + 10, b.x1 - 10);
        const step = Math.sign(target - dv.position.x) * Math.min(Math.abs(target - dv.position.x), 6);
        for (let moved = 0; Math.abs(target - dv.position.x) > .5 && moved < 12; moved++) {
            const nx = dv.position.x + (Math.abs(target - dv.position.x) < Math.abs(step) ? target - dv.position.x : step);
            const box = { min: { x: nx - DIV_W / 2, y: dv.bounds.min.y + 5 }, max: { x: nx + DIV_W / 2, y: b.floor - 1 } };
            if (Query.region(this.items.map(i => i.body), box).length) break;
            if (others.some(o => Math.abs(o.position.x - nx) < 14)) break;
            Body.setPosition(dv, { x: nx, y: dv.position.y });
        }
    }
    release() {
        if (this.dragDivider) {
            const b = this.bag;
            this.dragDivider = null;
            const f = this.dividers.map(d => (d.position.x - b.x0) / (b.x1 - b.x0)).sort((p, q) => p - q);
            try { localStorage.setItem('hopeats-dividers', JSON.stringify(f)); } catch { /* private mode */ }
            return;
        }
        if (!this.drag) return;
        const it = this.items.find(i => i.body === this.drag.bodyB);
        if (it) it.held = false;
        Composite.remove(this.world, this.drag);
        this.drag = null;
    }

    // Grade how well it's packed: heavy low, drinks upright, nothing heavy on fragile.
    grade() {
        const b = this.bag, mid = (b.top + b.floor) / 2;
        let score = 0, max = 0;
        const issues = [];
        for (const it of this.items) {
            const d = it.def, p = it.body.position;
            if (d.heavy) { max += 2; if (p.y > mid) score += 2; else issues.push('heavy-high'); }
            if (d.liquid) { max += 2; if (Math.abs(wrapAngle(it.body.angle)) < .45) score += 2; else issues.push('liquid-tilted'); }
            if (d.fragile) { max += 2; if (!this.heavyAbove(it)) score += 2; else issues.push('fragile-under-heavy'); }
            if (d.hot || d.cold) { max += 1; if (!this.items.some(o => o !== it && (d.cold ? o.def.hot : o.def.cold) && this.warms(o, it))) score += 1; else issues.push('hot-cold'); }
        }
        const pct = max ? score / max : 1;
        return { grade: pct >= .9 ? 'A' : pct >= .65 ? 'B' : 'C', pct, issues };
    }

    // A hot item next to (or on) a cold one, unless the insulated divider sits between them.
    // Can a (the crab) get at b? Touching, and no divider standing between them.
    reaches(a, b) {
        if (!touching(a, b, 6)) return false;
        const lo = Math.min(a.body.position.x, b.body.position.x), hi = Math.max(a.body.position.x, b.body.position.x);
        return !this.dividers.some(d => d.position.x > lo && d.position.x < hi);
    }

    warms(a, b) {
        if (!touching(a, b, 10)) return false;
        if (!this.effects.divider) return true;
        // Insulated: any divider standing between them blocks the heat.
        const lo = Math.min(a.body.position.x, b.body.position.x), hi = Math.max(a.body.position.x, b.body.position.x);
        return !this.dividers.some(d => d.position.x > lo && d.position.x < hi);
    }

    heavyAbove(it) {
        return this.items.some(o => o !== it && o.def.heavy && o.body.position.y < it.body.position.y - 4 && Math.abs(o.body.position.x - it.body.position.x) < (o.def.w + it.def.w) / 2 - 4);
    }

    // Packing done: clear the counter, keep only the bag.
    zip() {
        this.release();
        Composite.remove(this.world, this.counter);
        this.counter = [];
        this.stage = 'riding';
        this.packGrade = this.grade();
        // Lid: a light flap so nothing flies out of the top on big jumps.
        const b = this.bag;
        this.lid = Bodies.rectangle((b.x0 + b.x1) / 2, b.top - 4, b.x1 - b.x0 + 20, 8, { isStatic: true, label: 'lid' });
        Composite.add(this.world, this.lid);
    }

    // ---- riding ---------------------------------------------------------------
    // a: frog acceleration in world units/s² ({ fwd, up }); kick: extra crash shake.
    step(dt, a = { fwd: 0, up: 0 }, kick = 0) {
        const s = this.effects.suspension ?? 1;
        const gx = clamp(-a.fwd / 34 * s, -2.5, 2.5), gy = clamp(1 + (a.up / 34) * s, -1, 3.5);
        this.engine.gravity.x = this.stage === 'riding' ? gx : 0;
        this.engine.gravity.y = this.stage === 'riding' ? gy : 1;
        if (kick > 0) for (const it of this.items) Body.applyForce(it.body, it.body.position, { x: (Math.random() - .5) * kick * .004 * it.body.mass * s, y: -Math.random() * kick * .004 * it.body.mass * s });
        this.accum += Math.min(dt, .1);
        while (this.accum >= 1 / 60) {
            // The item in your hand stays steady and eases upright (like carrying it
            // by the base), so a cup only tips if you drop it badly or crash later.
            const held = this.drag?.bodyB;
            if (held) Body.setAngularVelocity(held, -wrapAngle(held.angle) * .18);
            Engine.update(this.engine, 1000 / 60); this.accum -= 1 / 60; this.tick(1 / 60);
        }
    }

    tick(dt) {
        // The crab is alive the whole time, packing included.
        for (const it of this.items) if (it.def.live && it.body !== this.drag?.bodyB) {
            it.scuttle = (it.scuttle ?? .6) - dt;
            if (it.scuttle <= 0) {
                it.scuttle = .45 + Math.random() * .7;
                const m = it.body.mass;
                Body.applyForce(it.body, it.body.position, { x: (Math.random() < .5 ? -1 : 1) * .006 * m, y: -.004 * m });
            }
        }
        if (this.stage !== 'riding') return;
        const wrap = this.effects.wrap ?? 1;
        for (const it of this.items) {
            if (it.hit > 0) it.hit -= dt;
            // Crab: pinches whatever it's touching (a divider in between stops it).
            if (it.def.live) {
                it.pinchIn = (it.pinchIn ?? 1) - dt;
                if (it.pinchIn <= 0) {
                    it.pinchIn = 1.1 + Math.random() * .5;
                    for (const o of this.items) if (o !== it && this.reaches(it, o)) { this.hurt(o, 6 * wrap, 'pinched'); o.hit = .35; }
                }
            }
            // Goldfish bag: hard braking or a big jolt makes it slosh and leak.
            if (it.def.slosh && (Math.abs(this.engine.gravity.x) > 1.15 || this.engine.gravity.y > 2.4)) {
                this.hurt(it, 14 * dt, 'sloshed');
                if (Math.random() < dt * 8) this.stains.push({ x: it.body.position.x + (Math.random() - .5) * 18, y: this.bag.floor - 2 - Math.random() * 6, r: 4 + Math.random() * 6, c: '#8fd3ff' });
                for (const o of this.items) if (o !== it && dist(o, it) < 46) { this.hurt(o, 1.5 * dt, 'soggy'); o.soggy = Math.min(1, o.soggy + dt * .3); }
            }
            // Heavy on top of fragile: slow crush.
            if (it.def.fragile && this.heavyAbove(it)) this.hurt(it, 9 * dt * wrap, 'crushed');
            // Tipped liquids leak (unless the cup holder keeps them upright).
            const tipped = Math.abs(wrapAngle(it.body.angle)) > 1.25;
            it.leaking = it.def.liquid && tipped && !this.effects.cupholder;
            if (it.leaking) {
                this.hurt(it, 7 * dt, 'spilled');
                if (Math.random() < dt * 6) this.stains.push({ x: it.body.position.x + (Math.random() - .5) * 20, y: this.bag.floor - 2 - Math.random() * 6, r: 5 + Math.random() * 7, c: it.def.color });
                for (const o of this.items) if (o !== it && dist(o, it) < 48) { this.hurt(o, 2.2 * dt, 'soggy'); o.soggy = Math.min(1, o.soggy + dt * .4); }
            }
            // Cold next to hot melts (the divider stops it).
            it.melting = it.def.cold && this.items.some(o => o.def.hot && this.warms(o, it));
            if (it.melting) this.hurt(it, 1.6 * dt, 'melted');
        }
    }

    onCollide(e) {
        if (this.stage !== 'riding') return;
        const wrap = this.effects.wrap ?? 1;
        for (const pair of e.pairs) {
            const a = pair.bodyA, b = pair.bodyB;
            const rel = Vector.magnitude(Vector.sub(a.velocity, b.velocity));
            if (rel < 2) continue; // gentle settling is free; real thumps cost
            for (const body of [a, b]) {
                const it = this.items.find(i => i.body === body);
                if (!it) continue;
                const other = body === a ? b : a;
                const od = this.items.find(i => i.body === other)?.def;
                const heavyHit = od?.heavy ? 1.6 : 1;
                // Durian spikes: anything it bumps into takes a lot more, and it barely notices.
                const spike = od?.spiky ? 1.8 : 1, tough = it.def.spiky ? .3 : 1;
                this.hurt(it, (rel - 2) * 6 * (it.def.fragile ? 2.2 : 1) * heavyHit * spike * tough * wrap, od?.spiky ? 'spiked' : 'bumped');
            }
        }
    }

    // Flood water seeping in: everything gets soggy, paper packaging worst.
    soak(dt) {
        for (const it of this.items) {
            it.soggy = Math.min(1, it.soggy + dt * .25);
            this.hurt(it, (it.def.shape === 'box' ? 3 : 1.6) * dt, 'soggy');
        }
    }

    hurt(it, amount, why) {
        if (amount <= 0 || it.hp <= 0) return;
        it.hp = Math.max(0, it.hp - amount);
        this.onHurt?.(amount, it, why);
        if (amount > 1) it.hit = .35;
        (it.why ||= {})[why] = (it.why[why] || 0) + amount;
    }

    get quality() {
        if (!this.items.length) return 100;
        return this.items.reduce((s, i) => s + i.hp, 0) / this.items.length;
    }

    // What went wrong (for customer reviews).
    summary() {
        const total = {};
        for (const it of this.items) for (const [k, v] of Object.entries(it.why || {})) total[k] = (total[k] || 0) + v;
        return total;
    }

    // ---- drawing (same picture for the packing screen and the HUD) ------------
    draw(ctx, view, opts = {}) {
        const { x, y, w, h } = view, sx = ctx.canvas.width / w;
        ctx.save();
        ctx.setTransform(sx, 0, 0, sx, -x * sx, -y * sx);
        const b = this.bag;
        if (opts.counter && this.counter.length) {
            // counter top
            ctx.fillStyle = '#fbe9c8'; ctx.strokeStyle = INK; ctx.lineWidth = 3;
            roundRect(ctx, COUNTER.x0, COUNTER.y, COUNTER.x1 - COUNTER.x0, 16, 4); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#d9b382'; ctx.fillRect(COUNTER.x0 + 10, COUNTER.y + 16, COUNTER.x1 - COUNTER.x0 - 20, 40);
            ctx.strokeRect(COUNTER.x0 + 10, COUNTER.y + 16, COUNTER.x1 - COUNTER.x0 - 20, 40);
        }
        // bag: kraft paper with the HopEats tag
        ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.fillStyle = '#e3c08f';
        ctx.beginPath();
        ctx.moveTo(b.x0 - 5, b.top - 14); ctx.lineTo(b.x0 - 5, b.floor + 5); ctx.lineTo(b.x1 + 5, b.floor + 5); ctx.lineTo(b.x1 + 5, b.top - 14);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#d2a970';
        ctx.fillRect(b.x0, b.top - 10, b.x1 - b.x0, 10);
        ctx.save(); ctx.globalAlpha = .25; ctx.fillStyle = INK; ctx.font = '900 18px Outfit, Arial'; ctx.textAlign = 'center';
        ctx.fillText('HopEats', (b.x0 + b.x1) / 2, (b.top + b.floor) / 2 + 6); ctx.restore();
        // spills
        for (const st of this.stains) { ctx.globalAlpha = .55; ctx.fillStyle = st.c; ctx.beginPath(); ctx.ellipse(st.x, st.y, st.r * 1.6, st.r * .5, 0, 0, Math.PI * 2); ctx.fill(); }
        ctx.globalAlpha = 1;
        // dividers: card (or insulated foil) walls; a grip knob while packing
        for (const d of this.dividers) {
            const x0 = d.bounds.min.x, y0 = d.bounds.min.y, dh = b.floor - y0;
            ctx.fillStyle = this.effects.divider ? '#bfe9ff' : '#c99b60'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
            roundRect(ctx, x0, y0, DIV_W, dh, 2); ctx.fill(); ctx.stroke();
            if (this.effects.divider) { ctx.fillStyle = '#ffffff'; for (let yy = y0 + 6; yy < b.floor - 4; yy += 10) ctx.fillRect(x0 + 2, yy, DIV_W - 4, 3); }
            if (opts.counter && this.stage === 'packing') {
                const on = d === this.dragDivider;
                ctx.fillStyle = on ? '#ffd23f' : '#ffffff'; ctx.lineWidth = 2.5;
                ctx.beginPath(); ctx.arc(d.position.x, y0 - 9, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = INK; ctx.font = '900 11px Outfit, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText('↔', d.position.x, y0 - 9);
            }
        }
        // food
        for (const it of this.items) this.drawItem(ctx, it, opts);
        if (this.lid && opts.lid) { ctx.fillStyle = '#c99b60'; ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.fillRect(b.x0 - 8, b.top - 16, b.x1 - b.x0 + 16, 8); ctx.strokeRect(b.x0 - 8, b.top - 16, b.x1 - b.x0 + 16, 8); }
        ctx.restore();
    }

    drawItem(ctx, it, opts) {
        const { body, def } = it;
        ctx.save();
        ctx.translate(body.position.x, body.position.y);
        ctx.rotate(body.angle);
        const w = def.w, h = def.h, damaged = it.hp / 100;
        drawFood(ctx, def, { flash: it.hit, soggy: it.soggy });
        // dents and cracks as the packaging takes damage
        if (damaged < .75) {
            ctx.save(); shapePath(ctx, def); ctx.clip();
            ctx.strokeStyle = INK; ctx.lineWidth = 2;
            const n = damaged < .35 ? 3 : damaged < .55 ? 2 : 1;
            for (let k = 0; k < n; k++) { const ox = (k - 1) * w * .22; ctx.beginPath(); ctx.moveTo(ox, -h / 2); ctx.lineTo(ox + 5, -h / 6); ctx.lineTo(ox - 4, h / 8); ctx.lineTo(ox + 3, h / 2 - 2); ctx.stroke(); }
            ctx.restore();
        }
        ctx.rotate(-body.angle);
        if (opts.traits) {
            const tr = Object.keys(TRAIT_ICONS).filter(k => def[k]).map(k => TRAIT_ICONS[k]).join('');
            if (tr) { ctx.font = '11px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK; ctx.fillText(tr, 0, -Math.max(w, h) / 2 - 18); }
        }
        if (it.leaking) { ctx.fillStyle = def.color; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc((Math.random() - .5) * w, h / 2 + 4 + Math.random() * 8, 2.5, 0, Math.PI * 2); ctx.fill(); } }
        ctx.restore();
    }

    get size() { return { W, H }; }
    get bagView() { const b = this.bag; return { x: b.x0 - 24, y: b.top - 30, w: b.x1 - b.x0 + 48, h: b.floor - b.top + 44 }; }
}

const INK = '#15131c';
const DIV_W = 9;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Bounding boxes closer than `gap` px: side by side or stacked, either counts.
const touching = (a, b, gap) => { const p = a.body.bounds, q = b.body.bounds; return p.min.x - gap < q.max.x && q.min.x - gap < p.max.x && p.min.y - gap < q.max.y && q.min.y - gap < p.max.y; };
const dist = (a, b) => Math.hypot(a.body.position.x - b.body.position.x, a.body.position.y - b.body.position.y);
const wrapAngle = (a) => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function mix(c1, c2, t) {
    const p = (c) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const a = p(c1), b = p(c2);
    return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
