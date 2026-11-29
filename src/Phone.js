// The frog's phone (GTA-style): M (or the 📱 button on touch screens) slides
// it up from the bottom-right. Apps: HopEats (delivery jobs), Home
// (teleport home / set home), Scooter (call one to you), Weather, Music,
// Bank, Settings. Arrow keys + Enter navigate, Backspace goes back, Esc or
// M closes. You can keep walking while it's open; the mouse is freed.
import { APP_NAME, money, orderLabel, NOTES } from './Deliveries.js';
import { WEATHER } from './EnvironmentCycle.js';
import { MapView } from './MapView.js';

const APPS = [
    { id: 'hopeats', name: APP_NAME, icon: '🛵', color: '#23b5a5' },
    { id: 'map', name: 'Map', icon: '🗺️', color: '#2ecc71' },
    { id: 'home', name: 'Home', icon: '🏠', color: '#ff7a6b' },
    { id: 'scooter', name: 'Scooter', icon: '🛴', color: '#3d9bf5' },
    { id: 'ranks', name: 'Leaders', icon: '🏆', color: '#ff8a3d' },
    { id: 'bank', name: 'Bank', icon: '💵', color: '#45c460' },
    { id: 'weather', name: 'Weather', icon: '⛅', color: '#7c5cd6' },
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
        deliveries.onChange(() => { if (this.open && ['hopeats', 'bank'].includes(this.screen)) this.render(true); });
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
            if (b && !b.disabled) { this.world.audio?.play?.('tap', { volume: .45 }); this.act(b.dataset.act, b.dataset.arg); }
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
        this.world.audio?.play?.(open ? 'phone_open' : 'phone_close', { volume: .55, randomizePitch: false });
        if (open) {
            this.relock = !!this.input?.pointerLocked;
            if (this.relock) this.input.releaseControls();
            this.go('home');
        } else {
            if (this.fullMap?.classList.contains('open')) this.closeFullMap();
            this.el.querySelector(':focus')?.blur();
            if (this.relock && this.input?.playing && !this.input.blocked) this.input.togglePlayMode();
            this.relock = false;
        }
    }

    onKey(e) {
        // Esc closes the full-screen map first (before the phone).
        if (e.code === 'Escape' && this.fullMap?.classList.contains('open')) { e.preventDefault(); e.stopImmediatePropagation(); this.closeFullMap(); return; }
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
        if (this.screen === 'map' && this.mapView?.view && e.code.startsWith('Arrow')) {
            const v = this.mapView.view, step = 60 / v.scale;
            v.x += { ArrowLeft: -step, ArrowRight: step }[e.code] || 0; v.z += { ArrowUp: -step, ArrowDown: step }[e.code] || 0;
            this.mapView.clamp(); this.mapView.draw(); return;
        }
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
        if (this.screen === 'map') { this.mapView?.draw(); const hint = this.screenEl.querySelector('.ph-maphint'); if (hint) hint.textContent = this.world.waypoint ? '📍 Tap the pin to clear it' : 'Tap the map to drop a waypoint'; }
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
        const mapBox = this.screenEl.querySelector('.ph-map');
        if (mapBox) (this.mapView ||= new MapView(this.world)).mount(mapBox, { aroundMe: true });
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
        const d = this.deliveries;
        let body = d.jobs.map((j, k) => {
            const stage = j.kind === 'ride' ? (j.stage === 'pickup' ? `Pick up <b>🧍 ${esc(j.customer)}</b><br><small>${esc(j.restaurant.address)}</small>` : `Drop ${esc(j.customer)} at <b>${esc(j.to)}</b>`) : j.stage === 'pickup' ? `Pick up at <b>${esc(j.restaurant.name)}</b><br><small>${esc(j.restaurant.address)}</small>` : `Deliver to <b>${esc(j.customer)}</b><br><small>${esc(j.house.address)}</small>`;
            const t = Math.ceil(j.timeLeft);
            return `<div class="ph-card current">
                <div class="ph-tag">${d.jobs.length > 1 ? `ORDER ${k + 1} · ` : ''}${j.stage === 'pickup' ? '1 · PICK UP' : '2 · DELIVER'}</div>
                <div class="ph-order">${esc(orderLabel(j))}</div>
                <div>${stage}</div>
                <div class="ph-row"><span>💵 ${money(j.pay)} + tip</span><span>${j.stage === 'dropoff' ? `⏱ ${t >= 0 ? t + 's' : 'LATE'}` : `⏱ ${j.timeLimit}s`}</span><span>🥡 ${Math.round(j.quality)}%</span></div>
                <button type="button" class="ph-btn ghost" data-act="cancel" data-arg="${k}">Cancel order</button></div>`;
        }).join('');
        if (d.foodJobs.length && !d.full) body += `<div class="ph-tag">📦 ROOM FOR ${d.capacity - d.foodJobs.length} MORE</div>`;
        if (d.rideFree) {
            const rides = d.getRideOffers();
            body += `<div class="ph-tag">🛺 HOPRIDE · PASSENGERS</div>` + (rides.length ? rides.map((o, i) => `<div class="ph-card ride">
                <div class="ph-row top"><b>🧍 ${esc(o.customer)}</b><span class="ph-pay">${money(o.pay)}</span></div>
                <div class="ph-order">To ${esc(o.to)}</div>
                <div class="ph-row"><span>📍 ${Math.round(o.toShop)} m away</span><span>🛺 ${Math.round(o.trip)} m ride</span><span>⏱ ${o.timeLimit}s</span></div>
                <button type="button" class="ph-btn" data-act="ride" data-arg="${i}">Pick up</button></div>`).join('') : '<p class="ph-empty">Nobody needs a ride nearby.</p>');
        }
        if (!d.full) {
            const offers = d.getOffers();
            body += offers.length ? offers.map((o, i) => `<div class="ph-card">
                <div class="ph-row top"><b>${esc(o.restaurant.name)}</b><span class="ph-pay">${money(o.pay)}</span></div>
                <div class="ph-order">${o.items ? o.items.map(i => i.emoji).join(' ') : esc(o.item)} <small>${o.qty} item${o.qty > 1 ? 's' : ''}</small></div>
                ${o.special ? `<div class="ph-note">${{ durian: '🍈 Durian: pays extra, people run from you', crab: '🦀 Live crab: it pinches, fence it in', goldfish: '🐠 Goldfish bag: brake gently' }[o.special]}</div>` : ''}${o.note ? `<div class="ph-note">${NOTES[o.note].icon} ${NOTES[o.note].text}</div>` : ''}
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

    // The whole world: drag, zoom, tap to drop a waypoint.
    view_map() {
        const f = (this.mapView ||= new MapView(this.world)).filters, wp = this.world.waypoint;
        const chip = (k, icon) => `<button type="button" class="ph-chip ${f[k] ? 'on' : ''}" data-act="mapfilter" data-arg="${k}">${icon}</button>`;
        return `<div class="ph-app ph-mapapp" style="--app:#2ecc71">
            <div class="ph-bar"><button type="button" class="ph-back" data-act="back" aria-label="Back">‹</button><span>🗺️ Map</span></div>
            <div class="ph-map"></div>
            <div class="ph-maptools">
                <button type="button" data-act="mapzoom" data-arg="out" aria-label="Zoom out">−</button>
                <button type="button" data-act="mapzoom" data-arg="in" aria-label="Zoom in">+</button>
                <button type="button" data-act="mapme" aria-label="Find me">◎</button>
                ${chip('food', '🍜')}${chip('places', '📍')}${chip('frogs', '🐸')}
                <button type="button" data-act="mapfull" aria-label="Full screen">⛶</button>
            </div>
            <div class="ph-maphint">${wp ? '📍 Tap the pin to clear it' : 'Tap the map to drop a waypoint'}</div>
        </div>`;
    }

    view_home_screen() {
        const h = this.homeHouse(), cd = this.cooldowns.home, wanted = (this.world.wanted?.level || 0) > 0;
        const here = this.nearestHouse();
        return this.page('🏠 Home', '#ff7a6b', `
            <div class="ph-card"><div class="ph-tag">YOUR PAD</div><div class="ph-order">${esc(h?.address || 'No home yet')}</div>
            <p class="ph-note">${wanted ? '🚨 Lose the cops first.' : cd ? `Ready in ${cd}s` : 'Hop straight into your garage: customise your scooter and buy upgrades.'}</p>
            <button type="button" class="ph-btn" data-act="tp-home" ${wanted || cd || !h ? 'disabled' : ''}>🏠 Go to my garage</button></div>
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


    // ---------------------------------------------------------------- actions
    act(action, arg) {
        if (action === 'back') return this.go('home');
        if (action === 'open') {
            if (arg === 'settings') { this.toggle(false); document.getElementById('settings-btn')?.click(); return; }
            if (arg === 'ranks') { this.board = null; this.deliveries.leaderboard().then(b => { this.board = b || { weekly: [], allTime: [], you: null }; if (this.screen === 'ranks') this.render(); }); }
            return this.go(arg === 'home' ? 'home_screen' : arg);
        }
        if (action === 'board-tab') { this.boardTab = arg === 'all' ? 'all' : 'weekly'; return this.render(); }
        if (action === 'accept') { const o = this.deliveries.getOffers()[+arg]; if (o) this.deliveries.accept(o); this.render(); return; }
        if (action === 'ride') { const o = this.deliveries.getRideOffers()[+arg]; if (o) this.deliveries.accept(o); this.render(); return; }
        if (action === 'cancel') { this.deliveries.cancel('cancelled', this.deliveries.jobs[+arg || 0]); this.render(); return; }
        if (action === 'refresh') { this.deliveries.offersAt = 0; this.render(); return; }
        if (action === 'tp-home') return this.teleportHome();
        if (action === 'set-home') {
            const h = this.nearestHouse();
            if (h) { try { localStorage.setItem('unfrog-home', String(h.id)); } catch { /* storage denied */ } this.world.showToast?.(`Home sweet home: ${h.address} 🏠`); }
            return this.render();
        }
        if (action === 'call-scooter') return this.callScooter();
        if (action === 'mapzoom') return this.mapView?.zoom(arg === 'in' ? 1.5 : 1 / 1.5);
        if (action === 'mapme') return this.mapView?.centerOnMe();
        if (action === 'mapfilter') { const f = this.mapView.filters; f[arg] = !f[arg]; return this.render(); }
        if (action === 'mapfull') return this.openFullMap();
    }

    teleportHome() {
        const frog = this.world.localFrog, h = this.homeHouse();
        if (this.world.jail?.inside) { this.world.showToast?.("You're in a cell. Nice try, frog."); return; }
        if (this.world.hospital?.inside) { this.world.showToast?.('Doctor says: stay in bed.'); return; }
        if (!frog?.body || !h || (this.world.wanted?.level || 0) > 0 || this.cooldowns.home) return;
        if (frog.isRidingScooter && frog.currentScooter) frog.currentScooter.dismount();
        frog.finishTongue?.(true);
        if (this.deliveries.jobs.length) this.deliveries.cancelAll(); // no teleporting with someone's food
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

    // Full screen: a big map over the game (Esc or ✕ to close).
    openFullMap() {
        if (!this.fullMap) {
            const el = this.fullMap = document.createElement('div');
            el.id = 'map-full';
            el.innerHTML = `<div class="mf-frame"><div class="mf-head"><b>🗺️ Unfrog City &amp; Kampung Hijau</b>
                <span class="mf-tools"><button type="button" data-mf="out">−</button><button type="button" data-mf="in">+</button><button type="button" data-mf="me">◎ Me</button><button type="button" data-mf="clear">Clear pin</button><button type="button" data-mf="close" aria-label="Close">✕</button></span></div>
                <div class="mf-map"></div>
                <div class="mf-legend">🟥 food · 🏠 home · 👕 UNIHOP · 🏮 pasar malam · 🪦 cemetery · 🟡 frogs · 🥡/📦 your job · 📍 waypoint · tap the map to drop a pin</div></div>`;
            document.body.appendChild(el);
            this.fullView = new MapView(this.world);
            el.addEventListener('click', (e) => {
                const b = e.target.closest('[data-mf]'); if (!b) return;
                const a = b.dataset.mf;
                if (a === 'close') return this.closeFullMap();
                if (a === 'in' || a === 'out') return this.fullView.zoom(a === 'in' ? 1.5 : 1 / 1.5);
                if (a === 'me') return this.fullView.centerOnMe();
                if (a === 'clear') { this.world.setWaypoint?.(null); this.fullView.draw(); }
            });
            window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.fullMap?.classList.contains('open')) { e.stopImmediatePropagation(); this.closeFullMap(); } }, true);
        }
        this.fullMap.classList.add('open');
        const box = this.fullMap.querySelector('.mf-map'); box.replaceChildren();
        this.fullView.mount(box);
        clearInterval(this.fullTimer); this.fullTimer = setInterval(() => this.fullView.draw(), 400);
    }
    closeFullMap() { this.fullMap?.classList.remove('open'); clearInterval(this.fullTimer); if (this.screen === 'map') this.render(); }

    callScooter() {
        const frog = this.world.localFrog, p = frog?.body?.position;
        if (!p || frog.isRidingScooter || this.cooldowns.scooter) return;
        if (this.world.inGarage) { this.world.showToast?.(this.world.jail?.inside ? 'No scooters in the cell.' : 'Step outside first.'); return; }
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
