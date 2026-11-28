// Big centre-screen job popups for HopEats: "ORDER ACCEPTED", "PACKED",
// "DELIVERED +$33"... They pop in with a little overshoot, the money ticks
// up, then the card floats up and fades. Short on purpose (about 2 s) so the
// 30th delivery still feels good, and queued so two never overlap.
//
// Sound: a couple of synth blips routed through the game's audio listener,
// so the master volume and mute setting apply.

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const KINDS = {
    accept: { icon: '🛵', tone: [660, 880] },
    packed: { icon: '🛍️', tone: [523, 784] },
    done: { icon: '✅', tone: [784, 988, 1319] },
    badge: { icon: '🏅', tone: [988, 1319, 1568] },
    fail: { icon: '❌', tone: [330, 247] },
};

export class JobPopup {
    constructor(world) {
        this.world = world;
        this.queue = [];
        this.busy = false;
        this.el = document.createElement('div');
        this.el.id = 'job-pop';
        this.el.setAttribute('role', 'status');
        this.el.setAttribute('aria-live', 'polite');
        document.body.appendChild(this.el);
    }

    // { kind, title, sub, amount, detail }
    show(p) {
        // Keep it short: at most one waiting, newer news wins.
        if (this.queue.length > 1) this.queue.splice(1);
        this.queue.push(p);
        if (!this.busy) this.next();
    }

    next() {
        const p = this.queue.shift();
        if (!p) { this.busy = false; return; }
        this.busy = true;
        const k = KINDS[p.kind] || KINDS.accept;
        const hasMoney = typeof p.amount === 'number';
        this.el.className = `jp-${p.kind || 'accept'}`;
        this.el.innerHTML = `
            <div class="jp-card">
                <div class="jp-title"><span class="jp-icon">${k.icon}</span>${esc(p.title)}</div>
                ${hasMoney ? `<div class="jp-money">+$<b>0</b></div>` : ''}
                ${p.sub ? `<div class="jp-sub">${esc(p.sub)}</div>` : ''}
                ${p.detail ? `<div class="jp-detail">${esc(p.detail)}</div>` : ''}
            </div>`;
        // restart the CSS animation
        void this.el.offsetWidth;
        this.el.classList.add('on');
        this.blip(k.tone);
        const hold = hasMoney ? 2300 : 1500;
        if (hasMoney) this.countUp(this.el.querySelector('.jp-money b'), p.amount);
        clearTimeout(this.t1); clearTimeout(this.t2);
        this.t1 = setTimeout(() => { this.el.classList.add('out'); }, hold);
        this.t2 = setTimeout(() => { this.el.classList.remove('on', 'out'); this.next(); }, hold + 520);
    }

    countUp(el, amount) {
        const t0 = performance.now(), dur = Math.min(900, 300 + amount * 12);
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
            el.textContent = Math.round(amount * e);
            if (k < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        // The ticking itself makes a few soft coin ticks.
        const n = Math.min(6, 2 + Math.floor(amount / 15));
        for (let i = 1; i <= n; i++) setTimeout(() => this.blip([1568 + i * 40], .035, .05), (dur / n) * i);
    }

    blip(freqs, gain = .09, len = .11) {
        const listener = this.world.audio?.listener;
        const ctx = listener?.context;
        if (!ctx || ctx.state !== 'running') return;
        const out = listener.getInput?.() || ctx.destination;
        const t0 = ctx.currentTime;
        freqs.forEach((f, i) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'triangle'; o.frequency.value = f;
            const t = t0 + i * .085;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(gain, t + .01);
            g.gain.exponentialRampToValueAtTime(.0001, t + len);
            o.connect(g).connect(out);
            o.start(t); o.stop(t + len + .02);
        });
    }
}
