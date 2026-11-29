// UI for the HopEats bag: the packing screen at the restaurant and the live
// bag window on the HUD while delivering. Physics lives in FoodBag.js.
import { TRAIT_ICONS, TRAIT_TIPS } from './FoodBag.js';

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class PackingPanel {
    constructor() {
        this.el = document.createElement('div');
        this.el.id = 'pack-panel';
        this.el.hidden = true;
        this.el.setAttribute('role', 'dialog');
        this.el.setAttribute('aria-labelledby', 'pack-title');
        this.el.innerHTML = `
            <div class="pk-card">
                <div class="pk-head"><span class="pk-app">HopEats</span><h2 id="pk-title">Pack the order</h2><span class="pk-grade" aria-live="polite"></span></div>
                <p class="pk-sub"></p>
                <div class="pk-legend"></div>
                <canvas class="pk-canvas" aria-label="Drag the food into the bag"></canvas>
                <p class="pk-hint">Drag the food into the bag. Heavy at the bottom, drinks upright, hot and cold apart.</p>
                <div class="pk-actions">
                    <button type="button" class="pk-btn ghost" data-pk="cancel">Cancel order</button>
                    <button type="button" class="pk-btn" data-pk="zip" disabled>🤐 Zip &amp; Go</button>
                </div>
            </div>`;
        document.body.appendChild(this.el);
        this.canvas = this.el.querySelector('.pk-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.zipBtn = this.el.querySelector('[data-pk="zip"]');
        this.gradeEl = this.el.querySelector('.pk-grade');
        this.el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-pk]');
            if (!b || b.disabled) return;
            if (b.dataset.pk === 'zip') this.finish();
            else this.close(true);
        });
        const toWorld = (e) => {
            const r = this.canvas.getBoundingClientRect(), { W } = this.bag.size, s = W / r.width;
            // Touch: hold the item a little above the finger so it stays visible.
            return { x: (e.clientX - r.left) * s, y: (e.clientY - r.top) * s - (e.pointerType === 'touch' ? 22 : 0) };
        };
        this.canvas.addEventListener('pointerdown', (e) => { if (!this.bag) return; const p = toWorld(e); if (this.bag.grab(p.x, p.y)) { this.canvas.setPointerCapture(e.pointerId); this.canvas.classList.add('grabbing'); this.audio?.play?.('grab', { volume: .7 }); this.holding = true; } e.preventDefault(); });
        this.canvas.addEventListener('pointermove', (e) => {
            if (!this.bag) return;
            const p = toWorld(e);
            if (this.bag.drag || this.bag.dragDivider) this.bag.move(p.x, p.y);
            else if (e.pointerType === 'mouse') this.canvas.classList.toggle('slide', !!this.bag.dividerAt(p.x, p.y));
        });
        const up = () => { this.bag?.release(); this.canvas.classList.remove('grabbing'); if (this.holding) { this.holding = false; this.audio?.play?.('bag_drop', { volume: .8 }); } };
        this.canvas.addEventListener('pointerup', up);
        this.canvas.addEventListener('pointercancel', up);
        window.addEventListener('keydown', (e) => { if (!this.el.hidden && e.code === 'Escape') { e.stopImmediatePropagation(); this.close(true); } }, true);
    }

    open(bag, job, { onDone, onCancel }) {
        this.bag = bag; this.onDone = onDone; this.onCancel = onCancel;
        const { W, H } = bag.size;
        this.canvas.width = W * 2; this.canvas.height = H * 2;
        this.el.querySelector('.pk-sub').innerHTML = `<b>${esc(job.restaurant.name)}</b> for ${esc(job.customer)} · ${bag.items.map(i => i.def.emoji).join(' ')}`;
        const traits = Object.keys(TRAIT_ICONS).filter(k => bag.items.some(i => i.def[k]));
        this.el.querySelector('.pk-legend').innerHTML = traits.map(k => `<span title="${esc(TRAIT_TIPS[k])}">${TRAIT_ICONS[k]} ${esc(TRAIT_TIPS[k])}</span>`).join('')
            + (bag.dividers.length ? `<span>↔ Slide the dividers to make pockets${bag.effects.divider ? ' (they block heat)' : ''}</span>` : '');
        this.el.hidden = false;
        this.last = performance.now();
        const loop = (t) => {
            if (this.el.hidden) return;
            const dt = Math.min(.05, (t - this.last) / 1000); this.last = t;
            this.bag.step(dt);
            this.draw();
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }

    draw() {
        const b = this.bag, { W, H } = b.size;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        b.draw(this.ctx, { x: 0, y: 0, w: W, h: H }, { counter: true, traits: true });
        const ready = b.allPacked() && b.settled();
        this.zipBtn.disabled = !ready;
        const g = b.allPacked() ? b.grade() : null;
        const text = g ? `Packing: ${g.grade}` : `${b.items.filter(i => b.inBag(i)).length}/${b.items.length} in the bag`;
        if (this.gradeEl.textContent !== text) { this.gradeEl.textContent = text; this.gradeEl.dataset.grade = g?.grade || ''; }
    }

    finish() {
        const grade = this.bag.grade();
        this.bag.zip();
        this.el.hidden = true;
        this.onDone?.(grade);
    }

    close(cancel) {
        if (this.el.hidden) return;
        this.el.hidden = true;
        this.bag?.release();
        if (cancel) this.onCancel?.();
    }
}

// The bag window on the HUD while you ride.
export class BagHud {
    constructor() {
        this.el = document.createElement('div');
        this.el.id = 'bag-hud';
        this.el.hidden = true;
        this.el.innerHTML = `<div class="bh-head"><span class="bh-title">🥡 Order</span><span class="bh-pct">100%</span></div>
            <div class="bh-bar"><i></i></div><canvas class="bh-canvas" aria-hidden="true"></canvas><div class="bh-warn" aria-live="polite"></div>`;
        document.body.appendChild(this.el);
        this.canvas = this.el.querySelector('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.pct = this.el.querySelector('.bh-pct');
        this.bar = this.el.querySelector('.bh-bar i');
        this.warn = this.el.querySelector('.bh-warn');
    }

    show(bag) { this.bag = bag; this.el.hidden = false; }
    hide() { this.bag = null; this.el.hidden = true; }

    draw() {
        if (!this.bag || this.el.hidden) return;
        const v = this.bag.bagView, cw = this.canvas.clientWidth || 200;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const wpx = Math.round(cw * dpr), hpx = Math.round(wpx * v.h / v.w);
        if (this.canvas.width !== wpx || this.canvas.height !== hpx) { this.canvas.width = wpx; this.canvas.height = hpx; }
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, wpx, hpx);
        this.bag.draw(this.ctx, v, { lid: true });
        const q = Math.round(this.bag.quality);
        const t = `${q}%`;
        if (this.pct.textContent !== t) this.pct.textContent = t;
        this.bar.style.width = q + '%';
        this.el.dataset.level = q > 70 ? 'ok' : q > 40 ? 'mid' : 'low';
        const leaking = this.bag.items.some(i => i.leaking), melting = this.bag.items.some(i => i.melting);
        const w = leaking ? '💧 Spilling!' : melting ? '❄️ Melting…' : '';
        if (this.warn.textContent !== w) this.warn.textContent = w;
    }
}
