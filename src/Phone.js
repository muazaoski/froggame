// The frog's phone (GTA-style): M (or the 📱 button on touch screens) slides
// it up from the bottom-right. Apps: HopEats (delivery jobs), Home
// (teleport home / set home), Scooter (call one to you), Weather, Music,
// Bank, Settings. Arrow keys + Enter navigate, Backspace goes back, Esc or
// M closes. You can keep walking while it's open; the mouse is freed.
import { APP_NAME, money, orderLabel } from './Deliveries.js';
import { WEATHER } from './EnvironmentCycle.js';

const APPS = [
    { id: 'hopeats', name: APP_NAME, icon: '🛵', color: '#23b5a5' },
    { id: 'home', name: 'Home', icon: '🏠', color: '#ff7a6b' },
    { id: 'scooter', name: 'Scooter', icon: '🛴', color: '#3d9bf5' },
    { id: 'shop', name: 'Shop', icon: '🛍️', color: '#ffb02e' },
    { id: 'ranks', name: 'Leaders', icon: '🏆', color: '#ff8a3d' },
    { id: 'bank', name: 'Bank', icon: '💵', color: '#45c460' },
    { id: 'weather', name: 'Weather', icon: '⛅', color: '#7c5cd6' },
    { id: 'music', name: 'Music', icon: '🎵', color: '#ff8fc4' },
    { id: 'settings', name: 'Settings', icon: '⚙️', color: '#8a8698' },
];
const HOME_COOLDOWN = 20, SCOOTER_COOLDOWN = 15;
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Phone {
    constructor(world, input, deliveries, wallet) {
        this.world = world; this.input = input; this.deliveries = deliveries; this.wallet = wallet;
        this.open = false; this.screen = 'home'; this.focus = 0;
        this.cooldowns = { home: 0, scooter: 0 };
        this.build();
        deliveries.onChange(() => { if (this.open && ['hopeats', 'shop', 'bank'].includes(this.screen)) this.render(true); });
        this.boardTab = 'weekly';
        window.addEventListener('keydown', (e) => this.onKey(e), true);
        setInterval(() => { if (this.open) this.tick(); }, 1000);
    }

    // ---------------------------------------------------------------- shell
    build() {
        this.el = document.createElement('div');
        this.el.id = 'phone';
        this.el.setAttribute('role', 'dialog');
        this.el.setAttribute('aria-label', 'Phone');
        this.el.innerHTML = `
            <div class="ph-body">
                <div class="ph-status"><span class="ph-time"></span><span class="ph-notch"></span><span class="ph-icons">📶 🔋</span></div>
                <div class="ph-screen"></div>
                <button class="ph-homebar" type="button" aria-label="Home"></button>
            </div>`;
        document.body.appendChild(this.el);
        this.screenEl = this.el.querySelector('.ph-screen');
        this.timeEl = this.el.querySelector('.ph-time');
        this.el.querySelector('.ph-homebar').onclick = () => this.go('home');
        this.screenEl.addEventListener('click', (e) => {
            const b = e.target.closest('[data-act]');
            if (b && !b.disabled) this.act(b.dataset.act, b.dataset.arg);
        });
        // Touch screens: a phone button next to chat / players / settings.
        const utils = document.getElementById('mobile-utils');
        if (utils) {
            const b = document.createElement('button');
            b.className = 'm-util-btn'; b.id = 'm-btn-phone'; b.type = 'button'; b.textContent = '📱';
            b.setAttribute('aria-label', 'Phone');
            b.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
            utils.prepend(b);
        }
    }

    toggle(force) {
        const open = force ?? !this.open;
        if (open === this.open) return;
        if (open && !this.world.localFrog) return;
        this.open = open;
        this.el.classList.toggle('open', open);
        if (open) {
            this.relock = !!this.input?.pointerLocked;
            if (this.relock) this.input.releaseControls();
            this.go('home');
        } else {
            this.el.querySelector(':focus')?.blur();
            if (this.relock && this.input?.playing && !this.input.blocked) this.input.togglePlayMode();
            this.relock = false;
        }
    }

    onKey(e) {
        const typing = document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
        if (typing || this.input?.chatOpen) return;
        if (e.code === 'KeyM' && !e.repeat) {
            if (!this.open && (!this.world.localFrog || !this.input?.playing || this.input?.blocked)) return; // not in menus / login
            this.toggle(); e.preventDefault(); e.stopImmediatePropagation(); return;
        }
        if (!this.open) return;
        const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Backspace', 'Escape'];
        if (!keys.includes(e.code)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.code === 'Escape') { this.toggle(false); return; }
        if (e.code === 'Backspace') { if (this.screen === 'home') this.toggle(false); else this.go('home'); return; }
        const items = [...this.screenEl.querySelectorAll('[data-act]:not([disabled])')];
        if (!items.length) return;
        if (e.code === 'Enter') { items[this.focus]?.click(); return; }
        const cols = this.screen === 'home' ? 3 : 1;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.code];
        this.focus = Math.max(0, Math.min(items.length - 1, this.focus + step));
        this.highlight();
    }

    highlight() {
        const items = [...this.screenEl.querySelectorAll('[data-act]:not([disabled])')];
        items.forEach((b, i) => b.classList.toggle('kb-focus', i === this.focus));
    }

    go(screen) { this.screen = screen; this.focus = 0; this.render(); }

    tick() {
        for (const k in this.cooldowns) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - 1);
        this.renderStatus();
        if (['hopeats', 'weather', 'home', 'home_screen', 'scooter'].includes(this.screen)) this.render(true);
    }

    renderStatus() {
        const s = this.world.environment?.state;
        this.timeEl.textContent = s ? `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}` : '';
    }

    page(title, color, body) {
        return `<div class="ph-app" style="--app:${color}">
            <div class="ph-bar"><button type="button" class="ph-back" data-act="back" aria-label="Back">‹</button><span>${title}</span></div>
            <div class="ph-content">${body}</div></div>`;
    }

    render(soft = false) {
        this.renderStatus();
        const keepScroll = soft ? this.screenEl.querySelector('.ph-content')?.scrollTop : 0;
        const view = this['view_' + this.screen]?.() ?? '';
        this.screenEl.innerHTML = view;
        if (soft && keepScroll) { const c = this.screenEl.querySelector('.ph-content'); if (c) c.scrollTop = keepScroll; }
        this.highlight();
    }

    // ---------------------------------------------------------------- screens
    view_home() {
        const s = this.world.environment?.state;
        const big = s ? `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}` : '';
        return `<div class="ph-home">
            <div class="ph-clock">${big}<small>${esc(money(this.wallet.money))}</small></div>
            <div class="ph-grid">${APPS.map(a => `<button type="button" class="ph-icon" data-act="open" data-arg="${a.id}"><span style="background:${a.color}">${a.icon}</span>${esc(a.name)}</button>`).join('')}</div>
        </div>`;
    }

    view_hopeats() {
        const d = this.deliveries, j = d.job;
        let body = '';
        if (j) {
            const stage = j.stage === 'pickup' ? `Pick up at <b>${esc(j.restaurant.name)}</b><br><small>${esc(j.restaurant.address)}</small>` : `Deliver to <b>${esc(j.customer)}</b><br><small>${esc(j.house.address)}</small>`;
            const t = Math.ceil(j.timeLeft);
            body = `<div class="ph-card current">
                <div class="ph-tag">${j.stage === 'pickup' ? '1 · PICK UP' : '2 · DELIVER'}</div>
                <div class="ph-order">${esc(orderLabel(j))}</div>
                <div>${stage}</div>
                <div class="ph-row"><span>💵 ${money(j.pay)} + tip</span><span>${j.stage === 'dropoff' ? `⏱ ${t >= 0 ? t + 's' : 'LATE'}` : `⏱ ${j.timeLimit}s`}</span><span>🥡 ${Math.round(j.quality)}%</span></div>
                <button type="button" class="ph-btn ghost" data-act="cancel">Cancel order</button></div>`;
        } else {
            const offers = d.getOffers();
            body = offers.length ? offers.map((o, i) => `<div class="ph-card">
                <div class="ph-row top"><b>${esc(o.restaurant.name)}</b><span class="ph-pay">${money(o.pay)}</span></div>
                <div class="ph-order">${o.items ? o.items.map(i => i.emoji).join(' ') : esc(o.item)} <small>${o.qty} item${o.qty > 1 ? 's' : ''}</small></div>
                <div class="ph-row"><span>📍 ${Math.round(o.toShop)} m away</span><span>🛵 ${Math.round(o.trip)} m trip</span><span>⏱ ${o.timeLimit}s</span></div>
                <button type="button" class="ph-btn" data-act="accept" data-arg="${i}">Accept</button></div>`).join('')
                : '<p class="ph-empty">No orders nearby right now.</p>';
            body += `<button type="button" class="ph-btn ghost" data-act="refresh">↻ New orders</button>`;
        }
        const rating = d.rating;
        body += `<div class="ph-stats"><span>🧾 ${d.stats.done} deliveries</span><span>${rating ? `⭐ ${rating.toFixed(1)}` : '⭐ —'}</span><span>🔥 ${d.streak}/10</span></div>`;
        if (d.smooth) body += `<p class="ph-note center">🏅 Smooth Operator</p>`;
        if (d.reviews.length) body += `<div class="ph-tag">REVIEWS</div>` + d.reviews.slice(0, 5).map(r => `<div class="ph-card review"><div class="ph-row top"><b>${esc(r.customer)}</b><span>${'⭐'.repeat(r.stars)}</span></div><p class="ph-note">“${esc(r.text)}”</p></div>`).join('');
        return this.page(`🛵 ${APP_NAME}`, '#23b5a5', body);
    }

    homeHouse() {
        const houses = this.world.city?.houses || [];
        let id = null;
        try { id = +localStorage.getItem('unfrog-home'); } catch { /* storage denied */ }
        let h = houses.find(x => x.id === id);
        if (!h && houses.length) {
            h = houses[Math.floor(Math.random() * houses.length)];
            try { localStorage.setItem('unfrog-home', String(h.id)); } catch { /* storage denied */ }
        }
        return h;
    }

    nearestHouse(maxDist = 8) {
        const p = this.world.localFrog?.body?.position;
        if (!p) return null;
        let best = null, bd = maxDist;
        for (const h of this.world.city?.houses || []) {
            const d = Math.hypot(h.door.x - p.x, h.door.z - p.z);
            if (d < bd) { bd = d; best = h; }
        }
        return best;
    }

    view_home_screen() {
        const h = this.homeHouse(), cd = this.cooldowns.home, wanted = (this.world.wanted?.level || 0) > 0;
        const here = this.nearestHouse();
        return this.page('🏠 Home', '#ff7a6b', `
            <div class="ph-card"><div class="ph-tag">YOUR PAD</div><div class="ph-order">${esc(h?.address || 'No home yet')}</div>
            <p class="ph-note">${wanted ? '🚨 Lose the cops first.' : cd ? `Ready in ${cd}s` : 'Hop straight home.'}</p>
            <button type="button" class="ph-btn" data-act="tp-home" ${wanted || cd || !h ? 'disabled' : ''}>🏠 Teleport home</button></div>
            <div class="ph-card"><div class="ph-tag">MOVE HOUSE</div>
            <p class="ph-note">${here ? `You're at <b>${esc(here.address)}</b>.` : 'Stand at a house door to make it your home.'}</p>
            <button type="button" class="ph-btn ghost" data-act="set-home" ${here && here.id !== h?.id ? '' : 'disabled'}>Make this my home</button></div>`);
    }

    view_scooter() {
        const cd = this.cooldowns.scooter, riding = !!this.world.localFrog?.isRidingScooter;
        return this.page('🛴 Scooter', '#3d9bf5', `
            <div class="ph-card"><div class="ph-order">Need wheels?</div>
            <p class="ph-note">${riding ? 'You\'re already riding one.' : cd ? `Next scooter in ${cd}s` : 'The nearest free scooter rolls up next to you. Press <b>E</b> to hop on.'}</p>
            <button type="button" class="ph-btn" data-act="call-scooter" ${riding || cd ? 'disabled' : ''}>🛴 Call a scooter</button></div>`);
    }

    view_shop() {
        const shop = this.deliveries.shop || {}, up = this.deliveries.upgrades || {}, cash = this.wallet.money;
        const items = Object.entries(shop).filter(([, it]) => !it.part); // garage parts are fitted in the garage
        const body = items.length ? items.map(([id, it]) => {
            const lvl = up[id] || 0, max = it.prices.length, done = !it.consumable && lvl >= max;
            const price = it.prices[it.consumable ? 0 : Math.min(lvl, max - 1)];
            const dots = it.consumable ? '' : `<span class="ph-dots">${Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>`;
            return `<div class="ph-card shop">
                <div class="ph-row top"><b>${it.icon} ${esc(it.name)}</b>${dots}</div>
                <p class="ph-note">${esc(it.desc)}</p>
                <button type="button" class="ph-btn" data-act="buy" data-arg="${id}" ${done || cash < price ? 'disabled' : ''}>${done ? 'MAXED' : `Buy · ${money(price)}`}</button></div>`;
        }).join('') : '<p class="ph-empty">Shop is loading…</p>';
        return this.page('🛍️ Shop', '#ffb02e', `<div class="ph-balance small"><small>You have</small>${esc(money(cash))}</div>${body}`);
    }

    view_ranks() {
        const b = this.board;
        if (!b) return this.page('🏆 Leaders', '#ff8a3d', '<p class="ph-empty">Loading the leaderboard…</p>');
        const list = this.boardTab === 'weekly' ? b.weekly : b.allTime;
        const medal = (i) => ['🥇', '🥈', '🥉'][i] || `#${i + 1}`;
        const rows = list.length ? `<ol class="ph-board">${list.map((r, i) => `<li class="${b.you && r.name === b.you.name ? 'me' : ''}"><span class="rk">${medal(i)}</span><span class="nm">${esc(r.name)}${r.smooth ? ' 🏅' : ''}</span><b>${esc(money(r.earned))}</b></li>`).join('')}</ol>`
            : '<p class="ph-empty">No deliveries yet. Be the first! 🛵</p>';
        const you = b.you
            ? `<div class="ph-card current"><div class="ph-tag">YOU</div><div class="ph-row"><span>This week: <b>${b.you.rankWeek ? '#' + b.you.rankWeek : '—'}</b> · ${money(b.you.weekEarned)}</span><span>All time: <b>${b.you.rankAll ? '#' + b.you.rankAll : '—'}</b> · ${money(b.you.earned)}</span></div></div>`
            : `<div class="ph-card"><p class="ph-note">Guests aren't ranked. <b>Register an account</b> to get on the board (your cash is saved either way).</p></div>`;
        return this.page('🏆 Leaders', '#ff8a3d', `
            <div class="ph-seg"><button type="button" data-act="board-tab" data-arg="weekly" class="${this.boardTab === 'weekly' ? 'on' : ''}">This week</button><button type="button" data-act="board-tab" data-arg="all" class="${this.boardTab === 'all' ? 'on' : ''}">All time</button></div>
            ${you}${rows}<p class="ph-note center">Ranked by HopEats earnings · weeks start Monday (UTC)</p>`);
    }

    view_bank() {
        const h = this.wallet.history.slice(0, 10);
        return this.page('💵 Bank', '#45c460', `
            <div class="ph-balance"><small>Balance</small>${esc(money(this.wallet.money))}</div>
            <div class="ph-stats"><span>🧾 ${this.deliveries.stats.done} deliveries</span><span>💰 ${money(this.deliveries.stats.earned)} earned</span></div>
            <div class="ph-tag">RECENT</div>
            ${h.length ? `<ul class="ph-list">${h.map(t => `<li><span>${esc(t.label)}</span><b class="${t.amount > 0 ? 'in' : 'out'}">${t.amount > 0 ? '+' : '−'}${esc(money(Math.abs(t.amount)))}</b></li>`).join('')}</ul>` : '<p class="ph-empty">No transactions yet. Deliver some food!</p>'}`);
    }

    view_weather() {
        const s = this.world.environment?.state;
        if (!s) return this.page('⛅ Weather', '#7c5cd6', '');
        const w = WEATHER[s.weather] || WEATHER.clear, icon = s.daylight > .5 ? w.icon : w.nightIcon;
        const temp = Math.round(24 + s.daylight * 7 - s.rain * 4 - s.fog * 2);
        const next = s.next ? `${WEATHER[s.next].icon} ${WEATHER[s.next].label} in ~${Math.max(1, Math.ceil(s.inMs / 60000))} min` : 'Pinned in Settings';
        return this.page('⛅ Weather', '#7c5cd6', `
            <div class="ph-weather"><span class="ph-wicon">${icon}</span><b>${temp}°</b><span>${w.label}</span></div>
            <div class="ph-card"><div class="ph-tag">NEXT UP</div><div class="ph-order">${next}</div></div>
            <div class="ph-card"><div class="ph-tag">TODAY</div><p class="ph-note">${s.daylight > .5 ? 'Sunset at 18:00' : 'Sunrise at 06:00'} · Unfrog City</p></div>`);
    }

    view_music() {
        const btn = document.getElementById('music-btn'), muted = btn?.dataset.playing !== 'true';
        return this.page('🎵 Music', '#ff8fc4', `
            <div class="ph-card"><div class="ph-order">${muted ? '🔇 Music off' : '🎶 Now playing'}</div>
            <p class="ph-note">City radio · lo-fi croaks</p>
            <button type="button" class="ph-btn" data-act="music">${muted ? '▶ Play' : '⏸ Pause'}</button></div>`);
    }

    // ---------------------------------------------------------------- actions
    act(action, arg) {
        if (action === 'back') return this.go('home');
        if (action === 'open') {
            if (arg === 'settings') { this.toggle(false); document.getElementById('settings-btn')?.click(); return; }
            if (arg === 'ranks') { this.board = null; this.deliveries.leaderboard().then(b => { this.board = b || { weekly: [], allTime: [], you: null }; if (this.screen === 'ranks') this.render(); }); }
            return this.go(arg === 'home' ? 'home_screen' : arg);
        }
        if (action === 'board-tab') { this.boardTab = arg === 'all' ? 'all' : 'weekly'; return this.render(); }
        if (action === 'buy') {
            this.deliveries.buy(arg).then(r => {
                const it = this.deliveries.shop?.[arg];
                this.world.showToast?.(r.ok ? `${it?.icon || '🛍️'} ${it?.name || 'Item'}${r.level ? ` Lv.${r.level}` : ''} — bought!` : `Shop: ${r.error}`);
                this.render(true);
            });
            return;
        }
        if (action === 'accept') { const o = this.deliveries.getOffers()[+arg]; if (o) this.deliveries.accept(o); this.render(); return; }
        if (action === 'cancel') { this.deliveries.cancel(); this.render(); return; }
        if (action === 'refresh') { this.deliveries.offersAt = 0; this.render(); return; }
        if (action === 'tp-home') return this.teleportHome();
        if (action === 'set-home') {
            const h = this.nearestHouse();
            if (h) { try { localStorage.setItem('unfrog-home', String(h.id)); } catch { /* storage denied */ } this.world.showToast?.(`Home sweet home: ${h.address} 🏠`); }
            return this.render();
        }
        if (action === 'call-scooter') return this.callScooter();
        if (action === 'music') { document.getElementById('music-btn')?.click(); setTimeout(() => this.render(), 50); }
    }

    teleportHome() {
        const frog = this.world.localFrog, h = this.homeHouse();
        if (!frog?.body || !h || (this.world.wanted?.level || 0) > 0 || this.cooldowns.home) return;
        if (frog.isRidingScooter && frog.currentScooter) frog.currentScooter.dismount();
        frog.finishTongue?.(true);
        if (this.deliveries.job) this.deliveries.cancel(); // no teleporting with someone's food
        // Outside the front door is where you come back out.
        const [bi, bj] = h.block, cx = bi * 60, cz = bj * 60;
        const ox = h.door.x - cx, oz = h.door.z - cz, len = Math.hypot(ox, oz) || 1;
        const door = { x: h.door.x + ox / len * 1.6, z: h.door.z + oz / len * 1.6, a: Math.atan2(ox, oz) };
        this.cooldowns.home = HOME_COOLDOWN;
        this.toggle(false);
        // Inside: your garage.
        if (this.world.garage?.enter(door)) return;
        frog.body.position.set(door.x, 1.4, door.z);
        frog.body.velocity.set(0, 0, 0);
        if (this.world.traffic) this.world.traffic._prevFrog = null;
        this.cooldowns.home = HOME_COOLDOWN;
        flash();
        this.world.showToast?.(`Home! ${h.address} 🏠`);
        this.toggle(false);
    }

    callScooter() {
        const frog = this.world.localFrog, p = frog?.body?.position;
        if (!p || frog.isRidingScooter || this.cooldowns.scooter) return;
        const free = (this.world.scooters || []).filter(s => !s.rider && s.body);
        if (!free.length) { this.world.showToast?.('No scooters available right now.'); return; }
        free.sort((a, b) => a.body.position.distanceTo(p) - b.body.position.distanceTo(p));
        const s = free[0], a = frog.facingAngle || 0;
        s.wreck = null;
        s.body.position.set(p.x + Math.cos(a) * 1.8, p.y + .3, p.z - Math.sin(a) * 1.8);
        s.body.velocity.set(0, 0, 0);
        s.facingAngle = a;
        this.cooldowns.scooter = SCOOTER_COOLDOWN;
        this.world.showToast?.('Your scooter is here! Press E to ride 🛴');
        this.toggle(false);
    }
}

// Quick white flash for teleports.
function flash() {
    const f = document.createElement('div');
    f.id = 'teleport-flash';
    document.body.appendChild(f);
    f.addEventListener('animationend', () => f.remove());
}
