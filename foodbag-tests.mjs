// Headless checks for the HopEats bag (src/FoodBag.js): grading rules and the
// cost of stepping a full bag while riding. Run: node foodbag-tests.mjs
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { FoodBag, makeOrder, SPECIALS } from './src/FoodBag.js';

const { Body } = Matter;
let pass = 0;
const test = (name, fn) => { fn(); pass++; console.log('ok -', name); };
const settle = (bag, s = 2) => { for (let i = 0; i < s * 60; i++) bag.step(1 / 60); };
const fx = (o = {}) => ({ suspension: 1, wrap: 1, cupholder: false, divider: false, bagScale: 1, ...o });

// Put item `it` straight into the bag at (x, bottom-aligned on y) and let it settle.
const place = (bag, it, x, yBottom, angle = 0) => {
    Body.setPosition(it.body, { x, y: yBottom - it.def.h / 2 });
    Body.setAngle(it.body, angle);
    Body.setVelocity(it.body, { x: 0, y: 0 });
    Body.setAngularVelocity(it.body, 0);
};

const defsByName = (names) => {
    const pool = Array.from({ length: 40 }, () => ['PIZZA', 'BURGER', 'BOBA', 'SUSHI', 'BAKERY', 'CURRY', 'KEBAB', 'WAFFLES'].flatMap(c => makeOrder(c, 5))).flat();
    return names.map(n => { const d = pool.find(p => p.name === n); assert.ok(d, 'missing ' + n); return d; });
};

test('makeOrder gives n items, first is the restaurant dish', () => {
    for (let n = 1; n <= 5; n++) {
        const o = makeOrder('PIZZA', n);
        assert.equal(o.length, n);
        assert.equal(o[0].name, 'Pizza box');
    }
});

test('upright drink on a flat box: grade A', () => {
    const bag = new FoodBag(fx());
    bag.load(defsByName(['Waffle box', 'Boba']));
    const [pizza, boba] = bag.items, b = bag.bag;
    place(bag, pizza, (b.x0 + b.x1) / 2, b.floor - 1);
    place(bag, boba, b.x0 + 30, b.floor - pizza.def.h - 2);
    settle(bag);
    assert.ok(bag.allPacked());
    assert.equal(bag.grade().grade, 'A', JSON.stringify(bag.grade()));
});

test('tipped drink is flagged', () => {
    const bag = new FoodBag(fx());
    bag.load(defsByName(['Boba']));
    const [boba] = bag.items, b = bag.bag;
    place(bag, boba, (b.x0 + b.x1) / 2, b.floor - 1 - (boba.def.h - boba.def.w) / 2, Math.PI / 2);
    settle(bag);
    assert.ok(bag.grade().issues.includes('liquid-tilted'));
});

test('hot stacked on cold counts as touching (no centre-distance loophole)', () => {
    const bag = new FoodBag(fx());
    bag.load(defsByName(['Boba', 'Fries']));
    const [boba, fries] = bag.items, b = bag.bag;
    const x = b.x1 - 30;
    place(bag, boba, x, b.floor - 1);
    place(bag, fries, x, b.floor - boba.def.h - 2);
    settle(bag);
    assert.ok(bag.grade().issues.includes('hot-cold'), JSON.stringify(bag.grade()));
});

test('hot and cold on opposite ends are fine; divider separates neighbours', () => {
    const bag = new FoodBag(fx());
    bag.load(defsByName(['Boba', 'Fries']));
    const [boba, fries] = bag.items, b = bag.bag;
    place(bag, boba, b.x1 - 25, b.floor - 1);
    place(bag, fries, b.x0 + 25, b.floor - 1);
    settle(bag);
    assert.ok(!bag.grade().issues.includes('hot-cold'));

    const div = new FoodBag(fx({ divider: true, pockets: 1 }));
    div.load(defsByName(['Boba', 'Fries']));
    const [b2, f2] = div.items, m = (div.bag.x0 + div.bag.x1) / 2;
    place(div, b2, m + 26, div.bag.floor - 1);
    place(div, f2, m - 26, div.bag.floor - 1);
    settle(div);
    assert.ok(!div.grade().issues.includes('hot-cold'), JSON.stringify(div.grade()));
});

test('pocket dividers slide while packing, stop at food, stay when zipped', () => {
    const bag = new FoodBag(fx({ pockets: 2 }));
    assert.equal(bag.dividers.length, 2);
    bag.load(defsByName(['Burger box']));
    const [burger] = bag.items, b = bag.bag, [d1, d2] = bag.dividers;
    // grab the first divider by its knob and slide it to the left wall
    const top = d1.bounds.min.y;
    assert.ok(bag.grab(d1.position.x, top - 8)?.divider, 'knob grabs the divider');
    for (let x = d1.position.x; x > b.x0; x -= 4) bag.move(x, top);
    bag.release();
    assert.ok(d1.position.x < b.x0 + 14, 'slid to the wall: ' + d1.position.x);
    // a burger in the middle blocks the second divider
    place(bag, burger, (b.x0 + b.x1) / 2, b.floor - 1);
    settle(bag, 1);
    bag.grab(d2.position.x, top - 8);
    for (let x = d2.position.x; x > b.x0; x -= 4) bag.move(x, top);
    bag.release();
    assert.ok(d2.position.x > burger.body.bounds.max.x - 1, 'stopped at the burger');
    const at = d2.position.x;
    bag.zip();
    assert.equal(bag.grab(d2.position.x, top - 8), null, 'locked once zipped');
    for (let i = 0; i < 60; i++) bag.step(1 / 60, { fwd: 150, up: 0 });
    assert.equal(d2.position.x, at);
});

test('insulated divider between hot and cold stops melting', () => {
    const mk = (fxo) => {
        const bag = new FoodBag(fx(fxo));
        bag.load(defsByName(['Boba', 'Fries']));
        const [boba, fries] = bag.items, b = bag.bag, m = bag.dividers[0]?.position.x ?? (b.x0 + b.x1) / 2;
        place(bag, fries, m - 4 - fries.def.w / 2, b.floor - 1);
        place(bag, boba, m + 5 + boba.def.w / 2, b.floor - 1);
        settle(bag);
        bag.zip(); settle(bag, .5);
        return bag.items[0].melting;
    };
    assert.equal(mk({ pockets: 1 }), true, 'plain card divider: still melts');
    assert.equal(mk({ pockets: 1, divider: true }), false, 'insulated: no melting');
});

test('heavy on fragile is flagged', () => {
    const bag = new FoodBag(fx());
    bag.load(defsByName(['Sushi tray', 'Pizza box']));
    const [sushi, pizza] = bag.items, b = bag.bag, x = (b.x0 + b.x1) / 2;
    place(bag, sushi, x, b.floor - 1);
    place(bag, pizza, x, b.floor - sushi.def.h - 2);
    settle(bag);
    assert.ok(bag.grade().issues.includes('fragile-under-heavy'), JSON.stringify(bag.grade()));
});

test('riding: braking hard damages, suspension + bubble wrap soften it', () => {
    const run = (effects, names = ['Cake box', 'Croissants']) => {
        const bag = new FoodBag(fx(effects));
        bag.load(defsByName(names));
        const b = bag.bag;
        bag.items.forEach((it, i) => place(bag, it, b.x0 + 40 + i * 90, b.floor - 1));
        settle(bag);
        bag.zip();
        // Ten emergency stops / launches.
        for (let k = 0; k < 10; k++) {
            for (let i = 0; i < 12; i++) bag.step(1 / 60, { fwd: k % 2 ? 160 : -160, up: 0 });
            for (let i = 0; i < 30; i++) bag.step(1 / 60);
        }
        return bag.quality;
    };
    const raw = run({}), soft = run({ suspension: .35, wrap: .35 });
    const snug = run({}, ['Cake box', 'Croissants', 'Burger box']); // fills the bag wall to wall
    console.log(`   quality after 10 hard stops: loose ${raw.toFixed(1)}%, loose + max upgrades ${soft.toFixed(1)}%, snug ${snug.toFixed(1)}%`);
    assert.ok(raw < 100, 'hard braking should cost something');
    assert.ok(soft > raw, 'upgrades should protect the food');
    assert.ok(snug > raw, 'a snug bag should protect the food');
});

test('worst case cost: 5 items + big bag, 600 ride steps', () => {
    const bag = new FoodBag(fx({ bagScale: 1.4 }));
    bag.load(makeOrder('PIZZA', 5));
    const b = bag.bag;
    bag.items.forEach((it, i) => place(bag, it, b.x0 + 30 + (i % 3) * 60, b.floor - 1 - Math.floor(i / 3) * 60));
    settle(bag);
    bag.zip();
    const t0 = performance.now();
    for (let i = 0; i < 600; i++) bag.step(1 / 60, { fwd: Math.sin(i / 7) * 120, up: Math.cos(i / 5) * 60 }, i % 120 === 0 ? 8 : 0);
    const per = (performance.now() - t0) / 600;
    console.log(`   ${per.toFixed(3)} ms per 60 Hz step`);
    assert.ok(per < 1, 'bag physics should stay well under 1 ms per frame');
});

// ---- special cargo ----
const sushiDef = () => defsByName(['Sushi tray'])[0];
test('live crab pinches food it can reach', () => {
    const bag = new FoodBag(fx());
    bag.load([SPECIALS.crab, sushiDef()]);
    const [crab, sushi] = bag.items, b = bag.bag;
    place(bag, sushi, (b.x0 + b.x1) / 2, b.floor - 1);
    place(bag, crab, (b.x0 + b.x1) / 2, b.floor - sushi.def.h - 2);
    settle(bag, .5); bag.zip();
    for (let i = 0; i < 6 * 60; i++) bag.step(1 / 60);
    assert.ok((sushi.why?.pinched || 0) > 0, 'sushi should be pinched');
});
test('a divider between them keeps the crab off the food', () => {
    const bag = new FoodBag(fx({ pockets: 1 }));
    bag.load([SPECIALS.crab, sushiDef()]);
    const [crab, sushi] = bag.items, b = bag.bag, mid = bag.dividers[0].position.x;
    place(bag, crab, (b.x0 + mid) / 2, b.floor - 1);
    place(bag, sushi, (mid + b.x1) / 2, b.floor - 1);
    settle(bag, .5); bag.zip();
    for (let i = 0; i < 6 * 60; i++) bag.step(1 / 60);
    assert.equal(sushi.why?.pinched || 0, 0);
});
test('goldfish bag leaks on hard braking, not on a calm ride', () => {
    const calm = new FoodBag(fx()); calm.load([SPECIALS.goldfish]);
    const b = calm.bag; place(calm, calm.items[0], (b.x0 + b.x1) / 2, b.floor - 1); settle(calm, .5); calm.zip();
    for (let i = 0; i < 180; i++) calm.step(1 / 60, { fwd: 10, up: 0 });
    assert.equal(calm.items[0].why?.sloshed || 0, 0);
    const hard = new FoodBag(fx()); hard.load([SPECIALS.goldfish]);
    place(hard, hard.items[0], (b.x0 + b.x1) / 2, b.floor - 1); settle(hard, .5); hard.zip();
    for (let i = 0; i < 60; i++) hard.step(1 / 60, { fwd: -60, up: 0 });
    assert.ok((hard.items[0].why?.sloshed || 0) > 0, 'hard braking should slosh');
});
test('durian shows up in Malaysian stall orders only', () => {
    let durian = 0;
    for (let i = 0; i < 300; i++) durian += makeOrder('NASI LEMAK', 3).some(d => d.special === 'durian') ? 1 : 0;
    assert.ok(durian > 40 && durian < 180, 'about a third of nasi lemak orders: ' + durian);
    for (let i = 0; i < 200; i++) assert.ok(!makeOrder('PIZZA', 3).some(d => d.special));
});

console.log(`\n${pass} passed`);
