// The speedometer: shows while you ride your scooter, bottom right. Its skin
// is part of your ride's look (fitted in the garage's Speedo tab; classic is
// free, the rest are bought there like horns). Speed is the scooter's own,
// in km/h; the needle eases, the trip meter counts what you've ridden.
export const SPEEDOS = {
    classic: { name: 'Classic',        icon: '⏱️', desc: 'White dial, red needle. Free.' },
    digital: { name: 'Kapchai Digital', icon: '📟', desc: 'Green LCD with a bar graph, like a kapchai dashboard.' },
    retro:   { name: 'Retro Chrome',   icon: '🪞', desc: 'Cream face, chrome bezel, thin black needle.' },
    neon:    { name: 'Neon Night',     icon: '🌃', desc: 'A glowing arc that fills as you go.' },
    racing:  { name: 'Racing Carbon',  icon: '🏁', desc: 'Carbon fibre, redline zone and a shift light.' },
    frog:    { name: 'Froggy',         icon: '🐸', desc: 'A frog face. The needle is its tongue.' },
    rempit:  { name: 'Rempit Turbo',   icon: '🔥', desc: 'Chrome and flames. The flames grow when you go fast.' },
};
const MAX_KMH = 100;
const START = Math.PI * .75, SWEEP = Math.PI * 1.5; // dial from bottom-left round to bottom-right
const INK = '#15131c';

const angle = k => START + SWEEP * Math.min(1, Math.max(0, k / MAX_KMH));
function ticks(g, r, color, major = 20, minor = 10, numR = r - 26, font = 'bold 15px Outfit, Arial', numColor = color) {
    for (let v = 0; v <= MAX_KMH; v += minor) {
        const a = angle(v), big = v % major === 0, r0 = r - (big ? 13 : 7);
        g.strokeStyle = color; g.lineWidth = big ? 3 : 1.5;
        g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke();
        if (big) { g.fillStyle = numColor; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(v, Math.cos(a) * numR, Math.sin(a) * numR); }
    }
}
function needle(g, kmh, len, color, width = 4, tail = 12) {
    const a = angle(kmh);
    g.save(); g.rotate(a);
    g.fillStyle = color; g.beginPath(); g.moveTo(-tail, -width / 2); g.lineTo(len, -1); g.lineTo(len, 1); g.lineTo(-tail, width / 2); g.closePath(); g.fill();
    g.restore();
}
function readout(g, kmh, y, color, size = 26, label = 'km/h', labelColor = color) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color; g.font = `900 ${size}px Outfit, Arial`; g.fillText(Math.round(kmh), 0, y);
    g.font = `700 ${Math.round(size * .42)}px Outfit, Arial`; g.fillStyle = labelColor; g.fillText(label, 0, y + size * .72);
}

// Draw a skin into g, centred on 0,0, about 200 px across.
export function drawSpeedo(g, skin, kmh, o = {}) {
    const t = o.t || 0, trip = o.trip || 0, reverse = !!o.reverse, top = o.top || 70;
    const R = 92;
    switch (skin) {
        case 'digital': {
            // a rounded LCD panel: segment-style digits, a bar graph, trip
            g.fillStyle = '#1a1c1e'; roundRect(g, -98, -70, 196, 140, 18); g.fill();
            g.fillStyle = '#9ccf6c'; roundRect(g, -86, -58, 172, 116, 10); g.fill();
            g.fillStyle = 'rgba(0,0,0,.08)'; for (let x = -84; x < 86; x += 4) g.fillRect(x, -56, 1, 112);
            g.fillStyle = '#18240f'; g.font = '900 56px "Courier New", monospace'; g.textAlign = 'right'; g.textBaseline = 'middle';
            g.fillText(String(Math.round(kmh)).padStart(3, ' '), 40, -14);
            g.font = '700 14px Outfit, Arial'; g.textAlign = 'left'; g.fillText('km/h', 46, -2);
            const bars = 16, lit = Math.round(bars * Math.min(1, kmh / MAX_KMH));
            for (let i = 0; i < bars; i++) { g.fillStyle = i < lit ? (i > 12 ? '#b3261e' : '#18240f') : 'rgba(24,36,15,.15)'; g.fillRect(-78 + i * 10, 26 - i * .9, 7, 8 + i * .9); }
            g.fillStyle = '#18240f'; g.font = '700 11px "Courier New", monospace'; g.textAlign = 'left'; g.fillText(`TRIP ${trip.toFixed(1)}`, -78, 47);
            if (reverse) { g.textAlign = 'right'; g.fillText('R', 78, 47); }
            return;
        }
        case 'retro': {
            const chrome = g.createLinearGradient(-R, -R, R, R); chrome.addColorStop(0, '#f4f6f8'); chrome.addColorStop(.5, '#9aa3ad'); chrome.addColorStop(1, '#e8ecef');
            disc(g, R + 6, chrome); disc(g, R - 4, '#f3e9cf');
            ticks(g, R - 10, '#3a2f24', 20, 5, R - 36, 'italic 700 16px Georgia, serif');
            g.fillStyle = '#7a1f1a'; g.font = 'italic 700 12px Georgia, serif'; g.textAlign = 'center'; g.fillText('KATAK', 0, -28);
            needle(g, kmh, R - 18, '#1b1b1b', 3, 14); disc(g, 7, '#9aa3ad');
            g.fillStyle = '#3a2f24'; g.font = '700 14px Georgia, serif'; g.fillText(`${Math.round(kmh)} km/h`, 0, 24);
            break;
        }
        case 'neon': {
            disc(g, R + 4, '#0b0d1f');
            g.lineCap = 'round';
            g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 12; g.beginPath(); g.arc(0, 0, R - 14, START, START + SWEEP); g.stroke();
            const grad = g.createLinearGradient(-R, 0, R, 0); grad.addColorStop(0, '#ff3ad1'); grad.addColorStop(1, '#2ef2ff');
            g.shadowColor = '#ff3ad1'; g.shadowBlur = 16; g.strokeStyle = grad; g.lineWidth = 12;
            g.beginPath(); g.arc(0, 0, R - 14, START, angle(kmh)); g.stroke(); g.shadowBlur = 0;
            g.shadowColor = '#2ef2ff'; g.shadowBlur = 12; readout(g, kmh, -6, '#e9fbff', 40, 'KM/H', '#ff8ae6'); g.shadowBlur = 0;
            g.lineCap = 'butt';
            break;
        }
        case 'racing': {
            disc(g, R + 6, '#2b2b2f');
            g.save(); g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.clip();
            for (let i = -12; i < 12; i++) { g.fillStyle = (i % 2) ? '#1a1a1d' : '#26262b'; g.fillRect(i * 10, -R, 10, R * 2); } // carbon weave
            g.restore();
            g.strokeStyle = '#d4202a'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, R - 9, angle(MAX_KMH * .8), angle(MAX_KMH)); g.stroke();
            ticks(g, R - 4, '#f4f4f4', 20, 5, R - 30, '900 15px Outfit, Arial');
            needle(g, kmh, R - 12, '#ff7a1a', 5, 14); disc(g, 9, '#111'); disc(g, 4, '#ff7a1a');
            readout(g, kmh, 40, '#ffffff', 22, 'km/h', '#aaa');
            const shift = kmh > top * .92 && Math.floor(t * 10) % 2 === 0;
            disc(g, 7, shift ? '#ff2b2b' : '#3a1414', 0, -40);
            break;
        }
        case 'frog': {
            // a frog head: two eye bumps on top, a big smile; the needle is its tongue
            g.fillStyle = '#4caf50'; g.strokeStyle = INK; g.lineWidth = 5;
            for (const s of [-1, 1]) { g.beginPath(); g.arc(s * 46, -70, 30, 0, Math.PI * 2); g.fill(); g.stroke(); }
            g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill(); g.stroke();
            for (const s of [-1, 1]) { disc(g, 20, '#ffffff', s * 46, -72); const look = Math.min(1, kmh / MAX_KMH); disc(g, 9, INK, s * 46 + (look - .5) * 14, -70); }
            ticks(g, R - 8, '#1c4d1f', 20, 10, R - 28, '900 13px Outfit, Arial');
            const a = angle(kmh), len = R - 20;
            g.strokeStyle = '#ff5a8a'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len, Math.sin(a) * len); g.stroke();
            disc(g, 9, '#ff5a8a', Math.cos(a) * len, Math.sin(a) * len); g.lineCap = 'butt';
            g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.arc(0, 18, 34, .15 * Math.PI, .85 * Math.PI); g.stroke();
            readout(g, kmh, 50, '#ffffff', 18, 'km/h', '#dff5df');
            break;
        }
        case 'rempit': {
            const chrome = g.createRadialGradient(-30, -30, 10, 0, 0, R + 8); chrome.addColorStop(0, '#ffffff'); chrome.addColorStop(.6, '#8d96a0'); chrome.addColorStop(1, '#3a4048');
            disc(g, R + 8, chrome); disc(g, R - 2, '#101114');
            // flames licking up from the bottom, taller the faster you go, kept inside the face
            const heat = Math.min(1, kmh / (top || 60));
            g.save(); g.beginPath(); g.arc(0, 0, R - 3, 0, Math.PI * 2); g.clip();
            for (let i = 0; i < 7; i++) {
                const x = -60 + i * 20, base = Math.sqrt((R - 3) ** 2 - x * x) + 2;   // on the curve of the dial
                const h = 16 + heat * 40 * (.7 + .3 * Math.sin(t * 14 + i * 1.7));
                const f = g.createLinearGradient(0, base, 0, base - h); f.addColorStop(0, '#ffde3a'); f.addColorStop(.5, '#ff7a1a'); f.addColorStop(1, 'rgba(220,30,30,0)');
                g.fillStyle = f; g.beginPath(); g.moveTo(x - 10, base); g.quadraticCurveTo(x - 6, base - h * .6, x, base - h); g.quadraticCurveTo(x + 6, base - h * .6, x + 10, base); g.fill();
            }
            g.restore();
            ticks(g, R - 8, '#f2f2f2', 20, 10, R - 30, 'italic 900 15px Outfit, Arial');
            needle(g, kmh, R - 14, '#ff2b2b', 5, 14); disc(g, 8, chrome);
            g.fillStyle = '#ff7a1a'; g.font = 'italic 900 13px Outfit, Arial'; g.textAlign = 'center'; g.fillText('TURBO', 0, -34);
            readout(g, kmh, 30, '#ffffff', 22, 'km/h', '#ffb36a');
            break;
        }
        default: { // classic
            disc(g, R + 6, INK); disc(g, R, '#fbfaf6');
            ticks(g, R - 4, INK, 20, 5, R - 30, '900 15px Outfit, Arial');
            needle(g, kmh, R - 12, '#e8202a', 5, 14); disc(g, 9, INK);
            readout(g, kmh, 42, INK, 22, 'km/h', '#666');
        }
    }
    if (reverse && skin !== 'digital') { g.fillStyle = '#ff7a1a'; g.font = '900 14px Outfit, Arial'; g.textAlign = 'center'; g.fillText('R', 0, -56); }
    if (skin !== 'digital') { g.fillStyle = skin === 'retro' || skin === 'classic' ? '#555' : '#bbb'; g.font = '700 10px Outfit, Arial'; g.textAlign = 'center'; g.fillText(`${trip.toFixed(1)} km`, 0, 70); }
}
function bar(g, x, y, w, h, k, color, label) {
    g.fillStyle = 'rgba(21,19,28,.8)'; roundRect(g, x - 2, y - 2, w + 4, h + 4, (h + 4) / 2); g.fill();
    g.fillStyle = color; if (k > 0) { roundRect(g, x, y, Math.max(h, w * Math.min(1, k)), h, h / 2); g.fill(); }
    g.fillStyle = '#fff'; g.font = `800 ${h >= 16 ? 14 : 11}px Outfit, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x + w / 2, y + h / 2 + .5);
}
function disc(g, r, fill, x = 0, y = 0) { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export class Speedometer {
    constructor(world) {
        this.world = world;
        this.kmh = 0; this.trip = 0; this.t = 0; this.shown = false; this.drawIn = 0;
        if (typeof document === 'undefined') return;
        const c = this.canvas = document.createElement('canvas');
        c.id = 'speedo'; c.width = 220; c.height = 266; c.setAttribute('aria-hidden', 'true');
        document.body.appendChild(c);
        this.g = c.getContext('2d');
    }
    update(dt) {
        if (!this.canvas) return;
        const w = this.world, frog = w.localFrog, sc = frog?.isRidingScooter ? frog.currentScooter : null;
        const show = !!sc && !w.inGarage && !frog.isDead;
        if (show !== this.shown) { this.shown = show; this.canvas.classList.toggle('on', show); if (show) this.trip = 0; }
        if (!show) { this.kmh = 0; return; }
        this.t += dt;
        const v = sc.velocity || 0, kmh = Math.abs(v) * 3.6;
        this.kmh += (kmh - this.kmh) * Math.min(1, dt * 8);
        this.trip += Math.abs(v) * dt / 1000;
        this.drawIn -= dt;
        if (this.drawIn > 0) return;
        this.drawIn = 1 / 30; // 30 fps is plenty for a dial
        const top = (w.deliveries?.effects?.scooter || 1) * 18 * 3.6;
        const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 220, 266); g.translate(110, 114);
        drawSpeedo(g, sc.look?.speedo && SPEEDOS[sc.look.speedo] ? sc.look.speedo : 'classic', this.kmh, { t: this.t, trip: this.trip, reverse: v < -.3, top });
        // battery, and nitro if fitted
        const bat = w.battery?.pct ?? 100, nos = w.deliveries?.effects?.nitro ? sc.nos : null;
        bar(g, -92, 112, 184, 19, bat / 100, bat < 15 ? (Math.floor(this.t * 3) % 2 ? '#ff3b3b' : '#7a1a1a') : bat < 35 ? '#ffb020' : '#36d17a', `🔋 ${Math.round(bat)}%${w.battery?.charging ? ' ⚡' : ''}`);
        if (nos) bar(g, -92, 137, 184, 13, nos.charge, nos.burst > 0 ? '#9be8ff' : nos.charge >= 1 ? '#3aa8ff' : '#2b5a8a', nos.burst > 0 ? 'NOS!' : nos.charge >= 1 ? 'NOS · Shift' : 'NOS');
    }
}
