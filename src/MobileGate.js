// Phones and tablets play Unfrog City as an installed app (PWA), in
// landscape.
//
// - In a mobile browser tab: a full-screen card asks the player to install
//   the app first. Android/Chromium get a real "Install" button (the
//   beforeinstallprompt event); iPhone/iPad get Share > Add to Home Screen
//   steps (iOS has no install prompt); in-app browsers (Instagram, TikTok,
//   Facebook...) are told to open the page in their real browser first.
// - In the installed app: we ask for a landscape lock, and a "rotate your
//   phone" screen covers the game whenever it is held upright (iOS ignores
//   the manifest orientation and the lock API, so this is the fallback).
// - ?browser=1 skips the install card (testing).

const ua = navigator.userAgent || '';
const isTouch = () => (window.matchMedia?.('(pointer: coarse)').matches && navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|iPod/i.test(ua);
const isIOS = () => /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: fullscreen)').matches || navigator.standalone === true;
const inAppBrowser = () => /FBAN|FBAV|Instagram|BytedanceWebview|musical_ly|TikTok|Line\/|Twitter|Snapchat|Pinterest|; wv\)/i.test(ua);
const iosNonSafari = () => /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);

const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="mg-ico"><path d="M12 3v12M7 8l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const ADD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="mg-ico"><rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const DOTS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="mg-ico"><circle cx="12" cy="5" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="19" r="2.2"/></svg>';

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own install button
    deferredPrompt = e;
    gate?.refresh();
});
window.addEventListener('appinstalled', () => { deferredPrompt = null; gate?.installed(); });

let gate = null;

class InstallGate {
    constructor() {
        this.el = document.createElement('div');
        this.el.id = 'install-gate';
        this.el.setAttribute('role', 'dialog');
        this.el.setAttribute('aria-modal', 'true');
        this.el.setAttribute('aria-labelledby', 'mg-title');
        document.body.appendChild(this.el);
        document.body.classList.add('install-gate-open');
        this.refresh();
    }

    card(body) {
        this.el.innerHTML = `
            <div class="mg-card">
                <img class="mg-logo" src="/icons/icon-192.png" alt="" width="84" height="84">
                <h1 id="mg-title">Unfrog City</h1>
                <p class="mg-lead">Add the game to your home screen to play on your phone. It runs full screen, in landscape, and opens instantly.</p>
                ${body}
            </div>`;
    }

    refresh() {
        if (inAppBrowser()) {
            this.card(`
                <ol class="mg-steps">
                    <li>${DOTS_ICON}<span>Tap the menu in the corner</span></li>
                    <li><span>Choose <b>Open in browser</b> (${isIOS() ? 'Safari' : 'Chrome'})</span></li>
                    <li><span>Then add Unfrog City to your home screen</span></li>
                </ol>
                <button class="mg-btn mg-secondary" type="button" data-copy>Copy link</button>
                <p class="mg-note">In-app browsers (Instagram, TikTok, Facebook...) can't install games.</p>`);
            this.el.querySelector('[data-copy]').onclick = async (e) => {
                try { await navigator.clipboard.writeText(location.origin); e.target.textContent = 'Link copied!'; } catch { e.target.textContent = location.origin; }
            };
            return;
        }
        if (deferredPrompt) {
            this.card(`
                <button class="mg-btn" type="button" data-install>📲 Install Unfrog City</button>
                <p class="mg-note">Then open <b>Unfrog</b> from your home screen.</p>`);
            this.el.querySelector('[data-install]').onclick = async () => {
                const prompt = deferredPrompt;
                if (!prompt) return;
                deferredPrompt = null;
                prompt.prompt();
                const choice = await prompt.userChoice.catch(() => null);
                if (choice?.outcome === 'accepted') this.installed();
                else this.refresh();
            };
            return;
        }
        if (isIOS()) {
            this.card(`
                <ol class="mg-steps">
                    <li>${SHARE_ICON}<span>Tap <b>Share</b> ${iosNonSafari() ? 'in the address bar menu' : 'at the bottom of Safari'}</span></li>
                    <li>${ADD_ICON}<span>Tap <b>Add to Home Screen</b></span></li>
                    <li><img src="/icons/icon-192.png" alt="" class="mg-ico mg-app"><span>Open <b>Unfrog</b> from your home screen</span></li>
                </ol>`);
            return;
        }
        this.card(`
            <ol class="mg-steps">
                <li>${DOTS_ICON}<span>Tap your browser's <b>menu</b></span></li>
                <li>${ADD_ICON}<span>Tap <b>Install app</b> or <b>Add to Home screen</b></span></li>
                <li><img src="/icons/icon-192.png" alt="" class="mg-ico mg-app"><span>Open <b>Unfrog</b> from your home screen</span></li>
            </ol>`);
    }

    installed() {
        this.card(`
            <p class="mg-done">Installed! 🎉</p>
            <p class="mg-note">Close this tab and open <b>Unfrog</b> from your home screen.</p>`);
    }
}

// "Rotate your phone" screen for portrait, inside the installed app.
function setupLandscape() {
    const el = document.createElement('div');
    el.id = 'rotate-gate';
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
        <div class="rg-phone" aria-hidden="true"><span></span></div>
        <p>Turn your phone sideways to play</p>`;
    document.body.appendChild(el);
    document.body.classList.add('landscape-only');
    const lock = () => { screen.orientation?.lock?.('landscape').catch(() => {}); };
    lock();
    window.addEventListener('pointerdown', lock, { once: true });
}

// Phone vs desktop is decided once at load (controls, HUD, install card).
// If that changes while the page is open - a phone toggles "Desktop site",
// a browser leaves phone emulation, a tablet docks a mouse - reload so the
// game comes back in the right mode instead of keeping touch controls on a
// desktop (or the other way round).
function watchDeviceChanges() {
    const coarse = window.matchMedia?.('(pointer: coarse)');
    if (!coarse) return;
    const started = coarse.matches; // the user agent may lag; the pointer type doesn't
    let reloading = false;
    const check = () => {
        if (reloading || window.matchMedia('(pointer: coarse)').matches === started) return;
        reloading = true;
        setTimeout(() => location.reload(), 300);
    };
    // Not every switch fires a media-query change event, so also check on
    // resize, when the window comes back into focus, and every few seconds.
    coarse.addEventListener?.('change', check);
    window.addEventListener('resize', check);
    window.addEventListener('focus', check);
    setInterval(check, 3000);
}

export function setupMobileGate() {
    if (typeof document === 'undefined') return;
    const touch = isTouch();
    watchDeviceChanges();
    if (!touch) return;
    document.body.classList.add('touch-device');
    const bypass = new URLSearchParams(location.search).has('browser');
    if (!isStandalone() && !bypass) { gate = new InstallGate(); return; }
    setupLandscape();
}

// Service worker: production builds only (in Vite dev it would cache stale
// modules). Dev also removes any worker left over from earlier builds.
export function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (import.meta.env.PROD) {
        window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
    } else {
        navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    }
}
