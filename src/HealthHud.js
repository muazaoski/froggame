// Your health: a chunky sticker bar tucked under the minimap. Segmented fill
// that turns from green to yellow to red, a pale "damage trail" that drains a
// moment after you get hit (so you can read how much a hit took), a stripe
// shimmer while you heal, and a pulsing red screen edge when you're low.
// Other frogs' health is never shown.
import { Config } from './Config.js';

const HEART = '<svg viewBox="0 0 20 18" aria-hidden="true"><path d="M10 17 1.6 8.8A5 5 0 0 1 10 3a5 5 0 0 1 8.4 5.8Z"/></svg>';

export class HealthHud {
    constructor(mount = null) {
        this.last = -1;
        this.build(mount);
    }

    build(mount) {
        if (typeof document === 'undefined') return;
        this.el = document.createElement('div');
        this.el.id = 'health-hud';
        this.el.setAttribute('role', 'meter');
        this.el.setAttribute('aria-label', 'Health');
        this.el.setAttribute('aria-valuemin', '0');
        this.el.innerHTML = `
            <span class="hp-badge">${HEART}</span>
            <div class="hp-track">
                <div class="hp-ghost"></div>
                <div class="hp-fill"></div>
                <div class="hp-ticks"></div>
            </div>
            <span class="hp-num">0</span>`;
        this.fill = this.el.querySelector('.hp-fill');
        this.ghost = this.el.querySelector('.hp-ghost');
        this.num = this.el.querySelector('.hp-num');
        this.vignette = document.createElement('div');
        this.vignette.id = 'low-health';
        (mount || document.body).appendChild(this.el);
        document.body.appendChild(this.vignette);
    }

    update(frog) {
        if (!this.el) return;
        const max = Config.maxHealth;
        const hp = frog ? Math.max(0, Math.min(max, frog.health)) : max;
        if (Math.abs(hp - this.last) < .25) {
            if (this.healing && hp >= max) this.setHealing(false);
            return;
        }
        const first = this.last < 0;
        const dropped = !first && hp < this.last - .5;
        const rose = !first && hp > this.last;
        this.last = hp;
        const pct = (hp / max) * 100;

        this.fill.style.width = pct + '%';
        if (dropped) {
            // Trail holds the old value, then drains after a beat.
            this.ghost.classList.remove('instant');
            this.ghost.style.width = pct + '%';
            this.el.classList.remove('hurt'); void this.el.offsetWidth; this.el.classList.add('hurt');
        } else {
            this.ghost.classList.add('instant');
            this.ghost.style.width = pct + '%';
        }
        this.setHealing(rose && hp < max);

        const level = pct > 50 ? 'high' : pct > 25 ? 'mid' : 'low';
        if (this.el.dataset.level !== level) this.el.dataset.level = level;
        const shown = String(Math.ceil(hp));
        if (this.num.textContent !== shown) this.num.textContent = shown;
        this.el.setAttribute('aria-valuemax', String(max));
        this.el.setAttribute('aria-valuenow', shown);
        this.el.classList.toggle('dead', hp <= 0);
        this.vignette.classList.toggle('show', hp > 0 && hp <= max * .3);
    }

    setHealing(on) {
        if (this.healing === on) return;
        this.healing = on;
        this.el.classList.toggle('healing', on);
    }
}
