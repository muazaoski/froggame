// Your health as a row of hearts above the hotbar (Minecraft-style), plus a
// pulsing red screen edge when you're low. Other frogs' health is never shown.
import { Config } from './Config.js';

const HEARTS = 10;

export class HealthHud {
    constructor() {
        this.last = -1;
        this.build();
    }

    build() {
        if (typeof document === 'undefined') return;
        this.el = document.createElement('div');
        this.el.id = 'health-hearts';
        this.el.setAttribute('role', 'meter');
        this.el.setAttribute('aria-label', 'Health');
        this.el.setAttribute('aria-valuemin', '0');
        this.el.innerHTML = Array.from({ length: HEARTS }, () => '<span class="heart"><span class="fill"></span></span>').join('');
        this.fills = [...this.el.querySelectorAll('.fill')];
        this.vignette = document.createElement('div');
        this.vignette.id = 'low-health';
        document.body.append(this.el, this.vignette);
    }

    update(frog) {
        if (!this.el) return;
        const max = Config.maxHealth;
        const hp = frog ? Math.max(0, frog.health) : max;
        if (Math.abs(hp - this.last) < .5) return;
        const dropped = hp < this.last;
        this.last = hp;
        const perHeart = max / HEARTS;
        this.fills.forEach((fill, i) => {
            const amount = Math.max(0, Math.min(1, (hp - i * perHeart) / perHeart));
            // Whole and half hearts, like Minecraft.
            fill.style.width = (amount >= .75 ? 100 : amount >= .25 ? 50 : 0) + '%';
        });
        this.el.setAttribute('aria-valuemax', String(max));
        this.el.setAttribute('aria-valuenow', String(Math.round(hp)));
        this.el.classList.toggle('low', hp > 0 && hp <= max * .25);
        this.vignette.classList.toggle('show', hp > 0 && hp <= max * .3);
        if (dropped) { this.el.classList.remove('hurt'); void this.el.offsetWidth; this.el.classList.add('hurt'); }
    }
}
