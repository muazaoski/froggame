// The phone's Map app (and its full-screen version): the whole world at a
// glance, city and countryside, drawn from the same painted map as the
// minimap. Drag to pan, scroll / pinch / +− to zoom, ◎ to find yourself.
// Tap anywhere to drop a waypoint: it shows on the minimap (an arrow on the
// rim when it's off the dial) and as a purple beam in the world, and clears
// itself when you get there. Markers are kept few and readable, with
// filters (as players ask of cluttered game maps).
import * as THREE from 'three/webgpu';
import { MAP } from './Minimap.js';
import { CITY } from './CityGenerator.js';

const INK = '#15131c';
const LABELS = [
    // [text, x, z, min zoom (px per m) to show, style]
    ['Hop Plaza', 0, -6, 0, 'district'], ['Downtown', 60, -60, 1.1, 'district'], ['Midtown', -120, 120, 1.1, 'district'],
    ['Seafront', 60, 250, 0, 'district'], ['Taman Lembah', 180, -180, 1.1, 'district'], ['Bukit Katak', -240, -228, 0, 'district'], ['Sungai Katak', 90, -205, .9, 'area'], ['Stadium Katak', 270, 90, .7, 'district'], ['Katak City Mall', -150, 172, .9, 'district'], ['Menara Berkembar', 60, -60, .9, 'district'], ['Pekan Lama', 40, 150, 1.1, 'district'], ['PPR Katak Jaya', 180, 150, 1.1, 'district'], ['Skate Park', -180, 0, 1.1, 'district'],
    ['Suburbs', 240, 60, 1.1, 'district'], ['Kampung Hijau', -650, -110, 0, 'region'], ['Lebuhraya E99', -600, -48, .6, 'road'],
    ['Ladang Sawit', -700, -250, .9, 'area'], ['Sawah Padi', -745, 150, .9, 'area'], ['Ladang Getah', -480, 180, .9, 'area'],
    ['Hutan', -960, 120, .6, 'area'], ['Plaza Tol', -430, -12, 1.2, 'road'],
];

export class MapView {
    constructor(world) {
        this.world = world;
        this.view = null;              // { x, z, scale } (scale = screen px per world metre)
        this.filters = { food: true, places: true, frogs: true };
        this.pointers = new Map();
        this.pinch = 0;
    }

    // Put the map into a container (the phone screen or the full-screen overlay).
    mount(container, { aroundMe = false } = {}) {
        this.container = container;
        const c = this.canvas = document.createElement('canvas');
        c.className = 'map-canvas';
        container.appendChild(c);
        this.bind(c);
        this.resize();
        if (!this.view || this.view.fitFor !== container.clientWidth) {
            this.fit(container.clientWidth);
            // the phone opens on where you are (about 350 m across); full screen shows it all
            const p = this.world.localFrog?.body?.position;
            if (aroundMe && p) { this.view.x = p.x; this.view.z = p.z; this.view.scale = Math.max(this.view.min, this.w / 350); this.clamp(); }
        }
        this.draw();
    }

    resize() {
        const c = this.canvas, r = this.container.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
        this.w = Math.max(10, r.width); this.h = Math.max(10, r.height); this.dpr = dpr;
        c.width = Math.round(this.w * dpr); c.height = Math.round(this.h * dpr);
        c.style.width = this.w + 'px'; c.style.height = this.h + 'px';
    }

    // Whole world in view.
    fit(tag) {
        const W = MAP.X1 - MAP.X0, H = MAP.Z1 - MAP.Z0;
        const scale = Math.min(this.w / W, this.h / H) * .98;
        this.view = { x: (MAP.X0 + MAP.X1) / 2, z: (MAP.Z0 + MAP.Z1) / 2, scale, fitFor: tag, min: scale };
    }
    zoom(f, sx = this.w / 2, sy = this.h / 2) {
        const v = this.view, [wx, wz] = this.toWorld(sx, sy);
        v.scale = Math.max(v.min, Math.min(7, v.scale * f));
        // keep the point under the finger/cursor where it was
        v.x = wx - (sx - this.w / 2) / v.scale; v.z = wz - (sy - this.h / 2) / v.scale;
        this.clamp(); this.draw();
    }
    centerOnMe() {
        const p = this.world.localFrog?.body?.position;
        if (!p) return;
        this.view.x = p.x; this.view.z = p.z; this.view.scale = Math.max(this.view.scale, 2.2);
        this.clamp(); this.draw();
    }
    clamp() {
        const v = this.view;
        v.x = Math.max(MAP.X0, Math.min(MAP.X1, v.x)); v.z = Math.max(MAP.Z0, Math.min(MAP.Z1, v.z));
    }
    toScreen(x, z) { const v = this.view; return [(x - v.x) * v.scale + this.w / 2, (z - v.z) * v.scale + this.h / 2]; }
    toWorld(sx, sy) { const v = this.view; return [(sx - this.w / 2) / v.scale + v.x, (sy - this.h / 2) / v.scale + v.z]; }

    // ---- input ------------------------------------------------------------------------
    bind(c) {
        const local = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
        c.addEventListener('pointerdown', (e) => {
            e.preventDefault(); e.stopPropagation();
            c.setPointerCapture(e.pointerId);
            this.pointers.set(e.pointerId, local(e));
            this.moved = 0;
            if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
        });
        c.addEventListener('pointermove', (e) => {
            if (!this.pointers.has(e.pointerId)) return;
            const prev = this.pointers.get(e.pointerId), cur = local(e);
            this.pointers.set(e.pointerId, cur);
            if (this.pointers.size === 2) {
                const [a, b] = [...this.pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
                if (this.pinch) this.zoom(d / this.pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
                this.pinch = d; this.moved = 99;
                return;
            }
            const dx = cur[0] - prev[0], dy = cur[1] - prev[1];
            this.moved += Math.abs(dx) + Math.abs(dy);
            this.view.x -= dx / this.view.scale; this.view.z -= dy / this.view.scale;
            this.clamp(); this.draw();
        });
        const up = (e) => {
            if (!this.pointers.has(e.pointerId)) return;
            const p = this.pointers.get(e.pointerId);
            this.pointers.delete(e.pointerId);
            if (this.pointers.size < 2) this.pinch = 0;
            // A tap (no drag): drop a waypoint there, or clear it if you tapped it.
            if (this.moved < 6 && this.pointers.size === 0) this.tap(p[0], p[1]);
        };
        c.addEventListener('pointerup', up);
        c.addEventListener('pointercancel', (e) => { this.pointers.delete(e.pointerId); this.pinch = 0; });
        c.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); const [x, y] = local(e); this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, x, y); }, { passive: false });
    }

    tap(sx, sy) {
        const wp = this.world.waypoint;
        if (wp) { const [px, py] = this.toScreen(wp.x, wp.z); if (Math.hypot(px - sx, py - sy) < 16) { this.world.setWaypoint?.(null); this.draw(); return; } }
        const [x, z] = this.toWorld(sx, sy);
        if (x < MAP.X0 + 8 || x > CITY.edge || z < MAP.Z0 + 8 || z > CITY.beachEndZ + 40) return;
        this.world.setWaypoint?.({ x, z });
        this.world.audio?.play?.('tap', { volume: .5 });
        this.draw();
    }

    // ---- drawing ------------------------------------------------------------------------
    draw() {
        const g = this.canvas?.getContext('2d'), base = this.world.minimap?.base;
        if (!g || !base) return;
        const { dpr, view: v } = this;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = '#1fb8d6'; g.fillRect(0, 0, this.w, this.h);
        // the painted world (base canvas covers MAP.X0..X1, MAP.Z0..Z1 at MAP.PX px per metre)
        const [x0, y0] = this.toScreen(MAP.X0, MAP.Z0);
        g.imageSmoothingEnabled = v.scale < MAP.PX * 1.5;
        g.drawImage(base, x0, y0, (MAP.X1 - MAP.X0) * v.scale, (MAP.Z1 - MAP.Z0) * v.scale);

        // area names
        g.textAlign = 'center'; g.textBaseline = 'middle';
        for (const [text, x, z, minZoom, style] of LABELS) {
            if (v.scale < minZoom) continue;
            const [sx, sy] = this.toScreen(x, z);
            const size = style === 'region' ? 14 : style === 'district' ? 11 : 10;
            g.font = `${style === 'area' ? 700 : 900} ${size}px Outfit, Arial, sans-serif`;
            g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(text, sx, sy);
            g.fillStyle = style === 'road' ? '#1e7a3c' : style === 'area' ? '#2f5e2a' : INK; g.fillText(text, sx, sy);
        }

        const w = this.world, city = w.city, pin = (x, z, color, icon, label) => {
            const [sx, sy] = this.toScreen(x, z);
            if (sx < -20 || sy < -20 || sx > this.w + 20 || sy > this.h + 20) return;
            g.beginPath(); g.arc(sx, sy, 9, 0, Math.PI * 2); g.fillStyle = color; g.fill(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke();
            g.font = '11px sans-serif'; g.fillStyle = '#fff'; g.fillText(icon, sx, sy + .5);
            if (label && v.scale > 1.6) { g.font = '800 10px Outfit, Arial'; g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(label, sx, sy + 16); g.fillStyle = INK; g.fillText(label, sx, sy + 16); }
        };
        // food spots, with names when you zoom in
        if (this.filters.food && v.scale > 2.4) for (const r of city?.restaurants || []) {
            const [sx, sy] = this.toScreen(r.door.x, r.door.z);
            if (sx < 0 || sy < 0 || sx > this.w || sy > this.h) continue;
            const name = r.name[0] + r.name.slice(1).toLowerCase();
            g.font = '700 9px Outfit, Arial'; g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(name, sx, sy - 10); g.fillStyle = '#c0392b'; g.fillText(name, sx, sy - 10);
        }
        // places
        if (this.filters.places) {
            const uh = city?.unihop?.door; if (uh) pin(uh.x, uh.z, '#e8202a', '👕', 'UNIHOP');
            const home = w.phone?.homeHouse?.(); if (home) pin(home.door.x, home.door.z, '#ff7a6b', '🏠', 'Home · garage');
            if (city?.cemetery) pin(city.cemetery.cx, city.cemetery.cz, '#5a6b52', '🪦', 'Tanah Perkuburan');
            pin(30, 60, w.market?.open ? '#ff8a3d' : '#9a8f80', '🏮', w.market?.open ? 'Pasar Malam (open!)' : 'Pasar Malam (nights)');
            for (const r of (city?.restaurants || []).filter(r => r.kampung)) pin(r.door.x, r.door.z, '#23b5a5', '🍛', r.address.split(',')[0]);
            for (const s of w.battery?.stations || []) pin(s.x, s.z, '#1f9e5b', '⚡', 'Stesen Cas');
        }
        // other frogs, and cops if you're wanted
        if (this.filters.frogs) {
            for (const f of Object.values(w.frogs || {})) {
                if (f === w.localFrog || !f?.mesh || f.awayInGarage) continue;
                const [sx, sy] = this.toScreen(f.mesh.position.x, f.mesh.position.z);
                g.beginPath(); g.arc(sx, sy, 4.5, 0, Math.PI * 2); g.fillStyle = '#ffd23f'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = INK; g.stroke();
            }
        }
        if ((w.wanted?.level || 0) > 0) for (const cop of w.npcs?.cops || []) if (cop.active && !cop.down) {
            const [sx, sy] = this.toScreen(cop.body.position.x, cop.body.position.z);
            g.beginPath(); g.arc(sx, sy, 4, 0, Math.PI * 2); g.fillStyle = '#3b6bff'; g.fill(); g.strokeStyle = INK; g.stroke();
        }

        const me = w.localFrog?.body?.position;
        // your job: pickup / drop-off, with a dashed line from you
        const t = w.deliveries?.target;
        if (t && me) this.dash(me, t, t.kind === 'pickup' ? '#ff7a6b' : '#23b5a5'), pin(t.x, t.z, t.kind === 'pickup' ? '#ff7a6b' : '#23b5a5', t.kind === 'pickup' ? '🥡' : '📦', t.kind === 'pickup' ? 'Pick up' : 'Deliver');
        // your waypoint
        const wp = w.waypoint;
        if (wp && me) { this.dash(me, wp, '#8e44ff'); pin(wp.x, wp.z, '#8e44ff', '📍', `${Math.round(Math.hypot(wp.x - me.x, wp.z - me.z))} m`); }
        // you: an arrow pointing the way the frog faces
        if (me) {
            const [sx, sy] = this.toScreen(me.x, me.z), a = w.localFrog.isRidingScooter ? w.localFrog.currentScooter.facingAngle : w.localFrog.facingAngle || 0;
            g.save(); g.translate(sx, sy); g.rotate(-a);
            g.beginPath(); g.moveTo(0, 11); g.lineTo(-7.5, -7); g.lineTo(0, -3.5); g.lineTo(7.5, -7); g.closePath();
            g.fillStyle = '#ff5a4a'; g.fill(); g.lineWidth = 2.2; g.strokeStyle = '#fff'; g.stroke();
            g.restore();
        }
        // scale bar
        const metres = [10, 25, 50, 100, 250, 500].find(m => m * v.scale > 50) || 500;
        g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(8, this.h - 22, metres * v.scale + 8, 16);
        g.fillStyle = INK; g.fillRect(12, this.h - 12, metres * v.scale, 3);
        g.font = '800 9px Outfit, Arial'; g.textAlign = 'left'; g.fillText(`${metres} m`, 12, this.h - 17);
    }

    dash(from, to, color) {
        const g = this.canvas.getContext('2d'), [ax, ay] = this.toScreen(from.x, from.z), [bx, by] = this.toScreen(to.x, to.z);
        g.save(); g.setLineDash([5, 5]); g.lineWidth = 2.5; g.strokeStyle = color; g.globalAlpha = .85;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.restore();
    }
}

// The waypoint in the world: a tall purple beam you can see from afar.
export class Waypoint {
    constructor(world) {
        this.world = world;
        const geo = new THREE.CylinderGeometry(.9, .9, 60, 12, 1, true);
        this.beam = new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial({ color: 0xa66bff, transparent: true, opacity: .32, depthWrite: false, side: THREE.DoubleSide }));
        this.beam.position.y = 30; this.beam.visible = false; this.beam.raycast = () => {};
        world.scene.add(this.beam);
        world.setWaypoint = (p) => this.set(p);
    }
    set(p) {
        this.world.waypoint = p ? { x: p.x, z: p.z } : null;
        this.beam.visible = !!p;
        if (p) this.beam.position.set(p.x, 30, p.z);
    }
    update() {
        const wp = this.world.waypoint, me = this.world.localFrog?.body?.position;
        if (!wp || !me) return;
        this.beam.visible = !this.world.inGarage;
        this.beam.material.opacity = .22 + Math.sin(performance.now() / 300) * .08;
        if (Math.hypot(wp.x - me.x, wp.z - me.z) < 6) {
            this.set(null);
            this.world.showToast?.('📍 You\'ve arrived.');
            this.world.audio?.play?.('notify', { volume: .5, randomizePitch: false });
        }
    }
}
