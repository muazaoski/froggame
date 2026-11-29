// Packaging art for HopEats food: each item is drawn as its real takeaway
// container (pizza box, clamshell, boba cup, bamboo steamer...) on a 2D
// canvas, in the game's thick-ink cel style. Everything is drawn centred at
// (0, 0) inside the item's physics shape, so the picture always matches what
// the bag simulation collides with.
//
// drawFood(ctx, def, opts): opts.flash (0..1 white hit flash), opts.soggy (0..1).

const INK = '#15131c';

// The physics outline for each shape (same numbers as FoodBag.makeBody).
export function shapePath(ctx, def) {
    const w = def.w, h = def.h;
    ctx.beginPath();
    if (def.shape === 'round') ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
    else if (def.shape === 'cup') { ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h / 2); ctx.lineTo(w * .39, h / 2); ctx.lineTo(-w * .39, h / 2); ctx.closePath(); }
    else if (def.shape === 'bowl') { ctx.moveTo(-w * .64, -h / 2); ctx.lineTo(w * .64, -h / 2); ctx.lineTo(w * .36, h / 2); ctx.lineTo(-w * .36, h / 2); ctx.closePath(); }
    else rr(ctx, -w / 2, -h / 2, w, h, Math.min(6, h / 3));
}

export function drawFood(ctx, def, opts = {}) {
    const art = ART[def.name] || ART.Takeaway;
    const w = def.w, h = def.h;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // 1. things that poke out behind the container (straws, fries, steam)
    art.behind?.(ctx, w, h, def);
    // 2. the container body, clipped to the physics shape
    ctx.save();
    shapePath(ctx, def);
    ctx.fillStyle = art.base || def.color; ctx.fill();
    ctx.clip();
    art.body?.(ctx, w, h, def);
    if (opts.soggy > .2) { ctx.globalAlpha = Math.min(.55, opts.soggy * .6); ctx.fillStyle = '#7d6a4b'; ctx.fillRect(-w, -h, w * 2, h * 2); ctx.globalAlpha = 1; }
    if (opts.flash > 0) { ctx.globalAlpha = Math.min(.85, opts.flash * 2.4); ctx.fillStyle = '#ffffff'; ctx.fillRect(-w, -h, w * 2, h * 2); ctx.globalAlpha = 1; }
    ctx.restore();
    // 3. outline + things on top (lids, bows, handles)
    shapePath(ctx, def);
    ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
    art.front?.(ctx, w, h, def);
}

// ---- little drawing helpers -------------------------------------------------
function rr(g, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const fillRR = (g, x, y, w, h, r, fill, stroke = INK, lw = 2) => { rr(g, x, y, w, h, r); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };
const dot = (g, x, y, r, fill, stroke) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); } };
const line = (g, pts, color = INK, lw = 2) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.strokeStyle = color; g.lineWidth = lw; g.stroke(); };
const band = (g, y, hh, w, color) => { g.fillStyle = color; g.fillRect(-w, y, w * 2, hh); };
const label = (g, text, x, y, size, color = INK, weight = 900) => { g.font = `${weight} ${size}px Outfit, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, x, y); };
const steam = (g, x, y, n = 2) => { for (let k = 0; k < n; k++) { const ox = x + (k - (n - 1) / 2) * 8; g.beginPath(); g.moveTo(ox, y); g.bezierCurveTo(ox - 5, y - 5, ox + 5, y - 9, ox, y - 14); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2.5; g.stroke(); } };
const lidDome = (g, w, h, color, top = -h / 2) => { g.beginPath(); g.moveTo(-w / 2 - 2, top); g.quadraticCurveTo(0, top - h * .28, w / 2 + 2, top); g.closePath(); g.fillStyle = color; g.fill(); g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke(); };
const straw = (g, x, top, color, lean = 6, len = 16, wd = 4) => { g.save(); g.lineCap = 'round'; line(g, [x, top + 6, x + lean, top - len], INK, wd + 3); line(g, [x, top + 6, x + lean, top - len], color, wd); g.restore(); };
const window_ = (g, x, y, w, h) => fillRR(g, x, y, w, h, 4, 'rgba(200,235,255,.9)', INK, 2);

// ---- the menu ---------------------------------------------------------------
const ART = {
    // ---- special cargo ----
    'Live crab': {
        base: '#e8402a',
        body(g, w, h) {
            g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(-w * .12, -h * .12, w * .22, h * .12, -.3, 0, 7); g.fill();
            for (const s of [-1, 1]) dot(g, s * w * .14, h * .12, 2, '#9c1f12');
            g.beginPath(); g.arc(0, h * .18, w * .12, .15 * Math.PI, .85 * Math.PI); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();
        },
        behind(g, w, h) { // legs + claws poking out
            for (const s of [-1, 1]) for (let k = 0; k < 3; k++) line(g, [s * w * .35, h * (.05 + k * .14), s * w * .62, h * (.22 + k * .16)], INK, 3.5);
            for (const s of [-1, 1]) { dot(g, s * w * .58, -h * .28, w * .14, '#e8402a', INK); line(g, [s * w * .5, -h * .28, s * w * .66, -h * .28], INK, 1.5); }
        },
        front(g, w, h) { for (const s of [-1, 1]) { line(g, [s * w * .1, -h * .3, s * w * .12, -h * .52], INK, 2); dot(g, s * w * .12, -h * .55, 3.4, '#fff', INK); dot(g, s * w * .12, -h * .55, 1.4, INK); } },
    },
    'Goldfish bag': {
        base: 'rgba(160,215,255,.85)',
        body(g, w, h) {
            g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(-w, -h, w * 2, h * .45); // air at the top
            g.save(); g.translate(w * .04, h * .12);
            g.beginPath(); g.ellipse(0, 0, w * .2, h * .12, 0, 0, 7); g.fillStyle = '#ff8a3d'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke();
            g.beginPath(); g.moveTo(w * .18, 0); g.lineTo(w * .32, -h * .1); g.lineTo(w * .32, h * .1); g.closePath(); g.fillStyle = '#ff8a3d'; g.fill(); g.stroke();
            dot(g, -w * .1, -h * .02, 1.6, INK); g.restore();
            for (const [x, y] of [[-w * .22, -h * .1], [-w * .26, -h * .22]]) { g.beginPath(); g.arc(x, y, 2, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke(); }
        },
        front(g, w, h) { fillRR(g, -w * .14, -h * .62, w * .28, h * .14, 3, '#ff5a8a', INK, 1.5); }, // the knot
    },
    'Durian': {
        base: '#a3b83a',
        body(g, w, h) {
            for (let k = 0; k < 9; k++) { const a = k * 2.4, r = w * (.12 + (k % 3) * .1); dot(g, Math.cos(a) * r, Math.sin(a) * r, 2.2, '#6f8524'); }
        },
        front(g, w, h) { // spikes all round
            const r = w / 2;
            for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a - .12) * r, Math.sin(a - .12) * r); g.lineTo(Math.cos(a) * (r + 6), Math.sin(a) * (r + 6)); g.lineTo(Math.cos(a + .12) * r, Math.sin(a + .12) * r); g.closePath(); g.fillStyle = '#c4d65a'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke(); }
            g.beginPath(); g.moveTo(0, -r); g.lineTo(2, -r - 8); g.strokeStyle = '#6b4a2a'; g.lineWidth = 3; g.stroke();
        },
    },
    'Pizza box': {
        base: '#fff8ea',
        body(g, w, h) {
            band(g, -h / 2, h * .28, w, '#e0283a');           // lid edge stripe
            line(g, [-w / 2, -h / 2 + h * .28, w / 2, -h / 2 + h * .28], INK, 1.5);
            // slice logo
            g.beginPath(); g.moveTo(-w * .32, -h * .05); g.lineTo(-w * .14, -h * .05); g.lineTo(-w * .23, h * .38); g.closePath();
            g.fillStyle = '#ffd23f'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke();
            dot(g, -w * .23, h * .08, 1.8, '#e0283a');
            label(g, 'PIZZA', w * .1, h * .18, Math.max(8, h * .5), '#e0283a');
            g.fillStyle = 'rgba(160,110,40,.25)'; g.beginPath(); g.ellipse(w * .33, h * .1, 5, 3, 0, 0, 7); g.fill(); // grease spot
        },
    },
    'Ramen bowl': {
        base: '#fffdf6',
        body(g, w, h) {
            band(g, -h / 2, h * .22, w, '#e0283a');
            for (let i = -2; i <= 2; i++) dot(g, i * w * .16, h * .14, 2, '#e0283a');
            line(g, [-w * .5, h * .02, w * .5, h * .02], INK, 1.2);
        },
        front(g, w, h) {
            lidDome(g, w * 1.28, h, 'rgba(220,240,255,.85)');
            line(g, [-w * .2, -h / 2 - h * .45, w * .55, -h / 2 + 2], '#c9893f', 3);  // chopsticks
            line(g, [-w * .1, -h / 2 - h * .5, w * .6, -h / 2 - 1], '#c9893f', 3);
            steam(g, -w * .2, -h / 2 - h * .25, 2);
        },
    },
    'Taco tray': {
        base: '#fff0d0',
        behind(g, w, h) {
            for (let i = 0; i < 3; i++) {
                const x = -w * .3 + i * w * .3;
                g.beginPath(); g.arc(x, -h / 2 + 2, w * .15, Math.PI, 0); g.fillStyle = '#ffd23f'; g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
                dot(g, x - 4, -h / 2 - 1, 3, '#58c25a'); dot(g, x + 3, -h / 2 - 2, 2.5, '#e0283a');
            }
        },
        body(g, w, h) { for (let x = -w / 2 + 6; x < w / 2; x += 10) line(g, [x, -h / 2, x - 3, h / 2], 'rgba(0,0,0,.12)', 3); },
    },
    'Burger box': {
        base: '#ffffff',
        body(g, w, h) {
            g.beginPath(); g.moveTo(-w / 2, -h * .02); g.quadraticCurveTo(0, -h * .2, w / 2, -h * .02); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke(); // clamshell seam
            // tiny burger logo
            g.save(); g.translate(0, h * .22);
            fillRR(g, -9, -6, 18, 5, 3, '#f2b441', INK, 1.2); fillRR(g, -10, -1, 20, 3, 1, '#58c25a', null); fillRR(g, -9, 2, 18, 3, 1, '#8a5a44', null); fillRR(g, -9, 5, 18, 3, 2, '#f2b441', INK, 1.2);
            g.restore();
            dot(g, 0, -h * .3, 2.2, '#ffd23f', INK);                // tab
        },
    },
    Fries: {
        base: '#e0283a',
        behind(g, w, h) {
            for (let i = -3; i <= 3; i++) {
                const x = i * w * .12, top = -h / 2 - 8 - (i % 2 ? 4 : 0) + Math.abs(i);
                fillRR(g, x - 2.5, top, 5, 16, 1.5, '#ffd23f', INK, 1.4);
            }
        },
        body(g, w, h) {
            g.beginPath(); g.moveTo(-w / 2, -h / 2); g.quadraticCurveTo(0, -h * .2, w / 2, -h / 2); g.lineTo(w / 2, -h / 2 - 4); g.lineTo(-w / 2, -h / 2 - 4); g.fillStyle = '#ffd23f'; g.fill();
            label(g, '★', 0, h * .12, Math.max(10, h * .38), '#ffd23f');
        },
    },
    'Sushi tray': {
        base: '#24212c',
        body(g, w, h) {
            const n = Math.max(3, Math.floor(w / 18));
            for (let i = 0; i < n; i++) {
                const x = -w / 2 + (i + .5) * (w / n);
                dot(g, x, h * .05, Math.min(h * .32, 7), '#ffffff', INK);
                dot(g, x, h * .05, Math.min(h * .16, 3.5), i % 2 ? '#ff8a5b' : '#ff6f91');
            }
            fillRR(g, -w / 2 + 3, -h / 2 + 1, w - 6, 4, 2, 'rgba(255,255,255,.55)', null); // clear lid shine
        },
    },
    Croissants: {
        base: '#f3d9a4',
        body(g, w) {
            g.save(); g.scale(w / 46, w / 46);
            g.beginPath(); g.moveTo(-17, 6); g.quadraticCurveTo(-14, -12, 0, -12); g.quadraticCurveTo(14, -12, 17, 6); g.quadraticCurveTo(8, 0, 0, 2); g.quadraticCurveTo(-8, 0, -17, 6);
            g.fillStyle = '#e8a33c'; g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
            for (const x of [-8, 0, 8]) line(g, [x, -11, x * .8, 1], '#a8621f', 1.6);
            g.restore();
            g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(-w, w * .2, w * 2, 3); // paper bag fold
        },
    },
    'Cake box': {
        base: '#ff8fc4',
        body(g, w, h) {
            window_(g, -w * .32, -h * .12, w * .64, h * .48);
            // slice inside the window
            g.beginPath(); g.moveTo(-w * .18, h * .3); g.lineTo(w * .2, h * .3); g.lineTo(w * .2, h * .02); g.closePath(); g.fillStyle = '#fff3d6'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke();
            line(g, [-w * .02, h * .17, w * .2, h * .17], '#e0283a', 2);
            dot(g, w * .15, -h * .02, 3, '#e0283a', INK);
            line(g, [-w / 2, -h * .3, w / 2, -h * .3], '#ffffff', 3);
        },
        front(g, w, h) {   // ribbon bow
            g.fillStyle = '#ffd23f'; g.strokeStyle = INK; g.lineWidth = 2;
            for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, -h / 2); g.quadraticCurveTo(s * 12, -h / 2 - 12, s * 12, -h / 2 - 2); g.closePath(); g.fill(); g.stroke(); }
            dot(g, 0, -h / 2 - 2, 3, '#ffd23f', INK);
        },
    },
    Boba: {
        base: 'rgba(230,240,255,.95)',
        behind(g, w, h) { straw(g, w * .06, -h / 2 - h * .1, '#ff5a8a', 5, 14, 6); },
        body(g, w, h) {
            band(g, -h * .28, h, w, '#c9a2e6');                      // milk tea
            for (let i = 0; i < 6; i++) dot(g, -w * .26 + (i % 3) * w * .26 + (i > 2 ? w * .12 : 0), h * .4 - (i > 2 ? 6 : 0), 3, '#2b2233');
            fillRR(g, -w / 2, -h * .02, w, h * .26, 0, '#ffffff', null);  // label band
            label(g, 'HOP', 0, h * .11, Math.max(7, w * .26), '#7c5cd6');
        },
        front(g, w, h) { lidDome(g, w, h * .5, 'rgba(235,245,255,.9)'); },
    },
    'Curry pot': {
        base: '#b5653c',
        body(g, w, h) {
            band(g, -h / 2, h * .2, w, '#8a4a2a');
            for (let i = -2; i <= 2; i++) line(g, [i * w * .14 - 3, h * .05, i * w * .14 + 3, h * .3], 'rgba(255,220,180,.4)', 2);
        },
        front(g, w, h) {
            fillRR(g, -w * .6, -h / 2 - 6, w * 1.2, 7, 3, '#8a4a2a', INK, 2.2);   // lid
            dot(g, 0, -h / 2 - 8, 3.2, '#8a4a2a', INK);
            for (const s of [-1, 1]) fillRR(g, s * w * .62 - 4, -h * .3, 8, 5, 2, '#8a4a2a', INK, 1.8);  // handles
            steam(g, -w * .25, -h / 2 - 10, 2);
        },
    },
    'Donut box': {
        base: '#ff8fc4',
        body(g, w, h) {
            window_(g, -w * .38, -h * .3, w * .76, h * .6);
            const n = Math.max(2, Math.floor(w * .76 / 20));
            for (let i = 0; i < n; i++) {
                const x = -w * .38 + (i + .5) * (w * .76 / n);
                dot(g, x, h * .02, Math.min(8, h * .26), ['#ff5a8a', '#8a5a44', '#ffd23f'][i % 3], INK); dot(g, x, h * .02, 2.5, '#fff3d6');
            }
        },
    },
    'Noodle box': {
        base: '#ffffff',
        body(g, w, h) {
            g.beginPath(); g.moveTo(-w / 2, -h * .2); g.lineTo(0, -h * .32); g.lineTo(w / 2, -h * .2); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();  // folded flaps
            // little red pagoda
            g.fillStyle = '#e0283a';
            g.beginPath(); g.moveTo(-9, h * .05); g.lineTo(9, h * .05); g.lineTo(5, -h * .02); g.lineTo(-5, -h * .02); g.closePath(); g.fill();
            g.fillRect(-5, h * .05, 10, h * .14); g.beginPath(); g.moveTo(-11, h * .2); g.lineTo(11, h * .2); g.lineTo(7, h * .14); g.lineTo(-7, h * .14); g.closePath(); g.fill();
            g.fillRect(-7, h * .2, 14, h * .14);
        },
        front(g, w, h) { g.beginPath(); g.moveTo(-w * .3, -h / 2); g.quadraticCurveTo(0, -h / 2 - 16, w * .3, -h / 2); g.strokeStyle = '#9aa0a6'; g.lineWidth = 2; g.stroke(); },
    },
    'Kebab wrap': {
        base: '#cfd6dd',
        body(g, w, h) {
            for (let x = -w / 2 + 5; x < w * .2; x += 7) line(g, [x, -h / 2, x + 3, h / 2], 'rgba(255,255,255,.65)', 2);   // foil crinkle
            g.fillStyle = '#f3d9a4'; g.fillRect(w * .22, -h / 2, w, h);                                                      // pita end
            line(g, [w * .22, -h / 2, w * .22, h / 2], INK, 1.6);
            dot(g, w * .36, -h * .12, 3, '#58c25a'); dot(g, w * .42, h * .12, 2.5, '#e0283a'); dot(g, w * .32, h * .15, 2.5, '#8a5a44');
        },
    },
    'Salad bowl': {
        base: 'rgba(225,245,235,.95)',
        body(g, w, h) {
            for (let i = 0; i < 7; i++) dot(g, -w * .4 + i * w * .13, -h * .25 + (i % 2) * 4, 6, i % 3 ? '#58c25a' : '#3c9a3e', INK);
            dot(g, -w * .12, -h * .05, 3, '#e0283a'); dot(g, w * .2, -h * .1, 3, '#e0283a'); dot(g, w * .05, h * .1, 2.5, '#ffd23f');
        },
        front(g, w, h) { lidDome(g, w * 1.28, h * .8, 'rgba(225,245,255,.75)'); },
    },
    'Waffle box': {
        base: '#fff0d0',
        body(g, w, h) {
            window_(g, -w * .3, -h * .3, w * .6, h * .6);
            g.save(); rr(g, -w * .3, -h * .3, w * .6, h * .6, 4); g.clip();
            g.fillStyle = '#f2b441'; g.fillRect(-w * .26, -h * .24, w * .52, h * .48);
            for (let x = -w * .26; x < w * .26; x += 6) line(g, [x, -h * .3, x, h * .3], '#c9893f', 1.4);
            for (let y = -h * .24; y < h * .24; y += 6) line(g, [-w * .3, y, w * .3, y], '#c9893f', 1.4);
            g.restore();
        },
    },
    'Fly bucket': {
        base: '#ffffff',
        body(g, w, h) {
            for (let i = -3; i <= 3; i += 2) { g.fillStyle = '#7c5cd6'; g.beginPath(); g.moveTo(i * w * .12 - w * .06, -h / 2); g.lineTo(i * w * .12 + w * .06, -h / 2); g.lineTo(i * w * .1 + w * .05, h / 2); g.lineTo(i * w * .1 - w * .05, h / 2); g.closePath(); g.fill(); }
            fillRR(g, -w * .3, -h * .1, w * .6, h * .3, 4, '#ffd23f', INK, 1.5);
            label(g, 'FLY', 0, h * .05, Math.max(7, w * .2), INK);
        },
        behind(g, w, h) {
            for (let i = -1; i <= 1; i++) { dot(g, i * w * .2, -h / 2 - 3, 5, '#c9893f', INK); }   // crispy flies
            for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 4, -h / 2 - 8, 3, 2, s * .5, 0, 7); g.fillStyle = 'rgba(220,240,255,.9)'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1; g.stroke(); }
        },
    },
    'Nasi lemak': {
        base: '#3c9a3e',
        body(g, w, h) {
            line(g, [-w / 2, -h / 2, 0, h * .1, w / 2, -h / 2], '#2a6e2c', 2.5);    // banana leaf folds
            line(g, [-w * .2, h / 2, 0, h * .1, w * .2, h / 2], '#2a6e2c', 2);
            band(g, -h * .08, h * .22, w, '#fff8ea');                               // paper band
            label(g, 'NASI', 0, h * .03, Math.max(7, h * .3), '#23b5a5');
        },
    },
    'Roti pack': {
        base: '#fff8ea',
        body(g, w, h) {
            g.beginPath(); g.ellipse(0, h * .05, w * .3, h * .35, 0, 0, 7); g.fillStyle = '#ffd23f'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke();
            dot(g, -w * .1, 0, 2, '#c9893f'); dot(g, w * .08, h * .12, 2, '#c9893f'); dot(g, w * .15, -h * .08, 1.6, '#c9893f');
            for (const s of [-1, 1]) line(g, [s * w * .42, -h / 2, s * w * .42, h / 2], 'rgba(0,0,0,.15)', 3);
        },
    },
    'Satay box': {
        base: '#fff0d0',
        body(g, w, h) {
            for (let i = 0; i < 3; i++) {
                const y = -h * .25 + i * h * .25;
                line(g, [-w * .45, y, w * .3, y], '#c9a77a', 2);
                for (let k = 0; k < 4; k++) dot(g, -w * .2 + k * w * .12, y, Math.min(4.5, h * .14), '#a14a28', INK);
            }
            dot(g, w * .4, 0, Math.min(8, h * .32), '#d9993f', INK);   // peanut sauce cup
        },
    },
    'Gelato tub': {
        base: '#ffffff',
        body(g, w, h) {
            band(g, -h * .1, h * .28, w, '#9fe3c5');
            label(g, 'GELATO', 0, h * .04, Math.max(6, w * .16), '#15131c');
            for (let i = -2; i <= 2; i++) dot(g, i * w * .18, h * .36, 2, '#ff8fc4');
        },
        front(g, w, h) {
            g.beginPath(); g.ellipse(0, -h / 2 - 2, w * .5 + 1, 5, 0, 0, 7); g.fillStyle = '#ff8fc4'; g.fill(); g.strokeStyle = INK; g.lineWidth = 2.2; g.stroke();
            dot(g, 0, -h / 2 - 7, 5, '#fff3d6', INK);
        },
    },
    'Ribs tray': {
        base: '#cfd6dd',
        body(g, w, h) {
            fillRR(g, -w * .4, -h * .32, w * .8, h * .62, 6, '#8a4a2a', INK, 1.6);
            for (let i = -2; i <= 2; i++) line(g, [i * w * .14, -h * .32, i * w * .14, h * .3], '#fff3d6', 2.5);
            g.fillStyle = 'rgba(200,60,30,.35)'; g.fillRect(-w * .4, -h * .32, w * .8, h * .2);
            for (let x = -w / 2 + 4; x < w / 2; x += 8) line(g, [x, h * .36, x + 3, h / 2], 'rgba(255,255,255,.6)', 1.5);
        },
    },
    'Dim sum': {
        base: '#d9b07a',
        body(g, w) {
            for (let y = -w / 2; y < w / 2; y += 6) line(g, [-w, y, w, y], 'rgba(120,80,30,.35)', 1.5);   // bamboo weave
            fillRR(g, -w / 2, -w * .08, w, w * .16, 0, '#c99b60', INK, 1.6);                              // steamer band
            for (const x of [-w * .18, w * .18]) { dot(g, x, -w * .22, w * .14, '#f6f0e4', INK); line(g, [x - 4, -w * .27, x, -w * .3, x + 4, -w * .27], INK, 1.2); }
        },
    },
    'Iced tea': {
        base: 'rgba(230,240,255,.95)',
        behind(g, w, h) { straw(g, w * .1, -h / 2 - h * .06, '#3d9bf5', 4, 12, 4); },
        body(g, w, h) {
            band(g, -h * .3, h, w, '#e6a04a');
            for (const [x, y] of [[-w * .15, -h * .15], [w * .12, -h * .05], [-w * .05, h * .1]]) fillRR(g, x - 4, y - 4, 8, 8, 2, 'rgba(255,255,255,.75)', 'rgba(21,19,28,.5)', 1);
            fillRR(g, -w / 2, h * .2, w, h * .16, 0, '#3d9bf5', null);
        },
        front(g, w, h) { fillRR(g, -w / 2 - 2, -h / 2 - 4, w + 4, 6, 3, '#ffffff', INK, 2); },
    },
    'Teh tarik': {
        base: '#ffffff',
        body(g, w, h) {
            fillRR(g, -w / 2, -h * .12, w, h * .4, 0, '#c9893f', null);   // cardboard sleeve
            line(g, [-w / 2, -h * .12, w / 2, -h * .12], INK, 1.4); line(g, [-w / 2, h * .28, w / 2, h * .28], INK, 1.4);
            label(g, 'TEH', 0, h * .08, Math.max(7, w * .26), '#fff8ea');
        },
        front(g, w, h) { fillRR(g, -w / 2 - 2, -h / 2 - 5, w + 4, 7, 3, '#ffffff', INK, 2); dot(g, w * .2, -h / 2 - 2, 1.6, INK); steam(g, -2, -h / 2 - 7, 2); },
    },
    'Onsen eggs': {
        base: '#c9a77a',
        body(g, w) {
            for (let y = -w; y < w; y += 5) line(g, [-w, y, w, y + 6], 'rgba(0,0,0,.1)', 2);     // egg-carton pulp
            g.beginPath(); g.ellipse(0, -w * .05, w * .28, w * .34, 0, 0, 7); g.fillStyle = '#fffdf6'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.8; g.stroke();
        },
    },
    'Sauce cup': {
        base: '#ffffff',
        body(g, w, h) { band(g, -h * .2, h, w, '#e0283a'); dot(g, -w * .1, h * .05, 2, 'rgba(255,255,255,.6)'); },
        front(g, w, h) { fillRR(g, -w / 2 - 2, -h / 2 - 4, w + 4, 6, 3, 'rgba(230,240,255,.95)', INK, 2); },
    },
    Takeaway: {
        base: '#ffffff',
        body(g, w, h) { line(g, [-w / 2, -h * .2, 0, -h * .35, w / 2, -h * .2], INK, 1.5); label(g, 'HOP', 0, h * .15, Math.max(8, h * .3), '#23b5a5'); },
    },
};
