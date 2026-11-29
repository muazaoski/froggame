// GTA-style radar in the street-art skin: a round minimap in the bottom-left
// that turns with the camera (what's ahead of you is always up). The city is
// painted once into a big offscreen canvas; each frame we just copy the part
// around the player, rotated, and draw traffic, cops, other frogs and you on
// top. The rim flashes red/blue while you're wanted.
import { CITY } from './CityGenerator.js';
import STATIONS from '../server/stations.json';
import { blockLevel, LEMBAH, BUKIT, RIVER, inRiver, LANDMARKS, landmarkRect, landmarkAt } from './CityTerrain.js';

const PX = 1.5;                 // offscreen pixels per world unit
const X0 = -1020, X1 = 380;     // painted world bounds (city + countryside to the west)
const Z0 = -380, Z1 = 440;
export const MAP = { X0, X1, Z0, Z1, PX }; // the painted world, shared with the phone's Map app

const KIND = {
    plaza: '#ff9d8f', park: '#8fd16a', skate: '#ffd23f', seaside: '#fde3b5',
    downtown: '#c8bcf6', midtown: '#a8d4f8', houses: '#f8cdb6', cemetery: '#9fc98a',
    stadium: '#dfe9ff', mall: '#ffd0e2', towers: '#d6deea', shophouses: '#ffc49e', flats: '#eadfca',
};
const DISTRICT = {
    plaza: 'Hop Plaza', park: 'Lily Park', skate: 'Skate Park', seaside: 'Seafront',
    downtown: 'Downtown', midtown: 'Midtown', houses: 'Suburbs', cemetery: 'Tanah Perkuburan',
    stadium: 'Stadium Katak', mall: 'Katak City Mall', towers: 'Menara Berkembar', shophouses: 'Pekan Lama', flats: 'PPR Katak Jaya',
};
const ROAD = '#3b3548', INK = '#15131c', CREAM = '#fff3d6';

export class Minimap {
    constructor(world) {
        this.world = world;
        this.timer = 0;
        this.district = '';
        this.flash = 0;
        this.build();
    }

    build() {
        if (typeof document === 'undefined') return;
        const root = document.createElement('div');
        root.id = 'radar';
        root.innerHTML = `
            <div class="radar-dial">
                <canvas class="radar-map" aria-hidden="true"></canvas>
                <span class="radar-north">N</span>
            </div>
            <div class="radar-place"></div>`;
        root.setAttribute('role', 'img');
        root.setAttribute('aria-label', 'Minimap');
        document.body.appendChild(root);
        this.root = root;
        this.dial = root.querySelector('.radar-dial');
        this.canvas = root.querySelector('.radar-map');
        this.ctx = this.canvas.getContext('2d');
        this.north = root.querySelector('.radar-north');
        this.place = root.querySelector('.radar-place');
        this.base = this.paintCity();
        // The health bar (HealthHud) slots in under the dial.
        this.slot = root;
    }

    // ---- the static city, painted once -----------------------------------
    paintCity() {
        const city = this.world.city;
        const c = document.createElement('canvas');
        c.width = Math.ceil((X1 - X0) * PX);
        c.height = Math.ceil((Z1 - Z0) * PX);
        const g = c.getContext('2d');
        g.scale(PX, PX);
        g.translate(-X0, -Z0);
        const E = CITY.edge;

        // Outside the city wall, then the sea.
        g.fillStyle = '#2b5f46'; g.fillRect(X0, Z0, X1 - X0, Z1 - Z0);
        g.fillStyle = '#1fb8d6'; g.fillRect(X0, CITY.beachEndZ, X1 - X0, Z1 - CITY.beachEndZ);
        g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1.4;
        for (let z = CITY.beachEndZ + 14; z < Z1; z += 18) {
            g.beginPath();
            for (let x = X0; x <= X1; x += 6) g.lineTo(x, z + Math.sin(x * .09 + z) * 1.6);
            g.stroke();
        }
        // Sand and promenade.
        g.fillStyle = '#f3d9a4'; g.fillRect(-E, CITY.shoreZ, E * 2, CITY.beachEndZ - CITY.shoreZ);
        // Land under everything is road.
        g.fillStyle = ROAD; g.fillRect(-E, -E, E * 2, CITY.shoreZ + E);

        // Lane centre lines.
        const xs = [], zs = [];
        for (let i = CITY.minI; i <= CITY.maxI + 1; i++) xs.push((i - .5) * CITY.pitch);
        for (let j = CITY.minJ; j <= CITY.maxJ + 1; j++) zs.push((j - .5) * CITY.pitch);
        g.strokeStyle = 'rgba(255,210,63,.55)'; g.lineWidth = .9; g.setLineDash([5, 5]);
        for (const x of xs) { g.beginPath(); g.moveTo(x, zs[0]); g.lineTo(x, zs[zs.length - 1]); g.stroke(); }
        for (const z of zs) { g.beginPath(); g.moveTo(xs[0], z); g.lineTo(xs[xs.length - 1], z); g.stroke(); }
        g.setLineDash([]);

        // Blocks: sidewalk ring, then the lot coloured by district.
        const B = CITY.block, half = B / 2, sw = CITY.sidewalk;
        for (let i = CITY.minI; i <= CITY.maxI; i++) for (let j = CITY.minJ; j <= CITY.maxJ; j++) {
            const cx = i * CITY.pitch, cz = j * CITY.pitch;
            const kind = city?.blockKind ? city.blockKind(i, j) : 'houses';
            const level = blockLevel(i, j), lembah = i === LEMBAH.i && j === LEMBAH.j;
            if (level > 0) { // raised ground (Bukit Katak): a drop shadow shows the height
                const o = level * .7;
                roundRect(g, cx - half + o, cz - half + o, B, B, 3); g.fillStyle = 'rgba(21,19,28,.32)'; g.fill();
            }
            roundRect(g, cx - half, cz - half, B, B, 3); g.fillStyle = level >= BUKIT.top ? '#fff6de' : CREAM; g.fill();
            roundRect(g, cx - half + sw, cz - half + sw, B - sw * 2, B - sw * 2, 2); g.fillStyle = KIND[kind] || KIND.houses; g.fill();
            g.lineWidth = 1.2; g.strokeStyle = INK; g.stroke();
            if (lembah) { // sunken park: shadow inside the rim, terraces, the pond
                g.fillStyle = 'rgba(21,19,28,.28)'; g.fillRect(cx - half + sw, cz - half + sw, B - sw * 2, 4);
                g.fillRect(cx - half + sw, cz - half + sw, 4, B - sw * 2);
                g.fillStyle = 'rgba(255,255,255,.35)'; for (let k = 0; k < 4; k++) g.fillRect(cx - half + sw + 1, cz - half + sw + 4 + k * 2.5, B - sw * 2 - 2, 1);
                g.beginPath(); g.ellipse(cx + 5, cz + 3, 7, 6, 0, 0, Math.PI * 2); g.fillStyle = '#1fb8d6'; g.fill(); g.stroke();
            } else if (kind === 'park') {
                g.fillStyle = '#58c25a';
                for (let k = 0; k < 9; k++) { g.beginPath(); g.arc(cx - 12 + (k % 3) * 12, cz - 12 + Math.floor(k / 3) * 12, 3.2, 0, Math.PI * 2); g.fill(); }
            } else if (kind === 'plaza') {
                g.beginPath(); g.arc(cx, cz, 9, 0, Math.PI * 2); g.fillStyle = '#1fb8d6'; g.fill(); g.stroke();
            } else if (kind === 'skate') {
                g.beginPath(); g.ellipse(cx, cz, 13, 8, 0, 0, Math.PI * 2); g.fillStyle = '#f6f0e4'; g.fill(); g.stroke();
            }
        }
        // Landmarks: the merged ones cover their old roads; each gets its shape.
        for (const l of LANDMARKS) {
            const r = landmarkRect(l), mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
            g.lineWidth = 1.2; g.strokeStyle = INK;
            if (l.merge) { roundRect(g, r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0, 3); g.fillStyle = CREAM; g.fill(); g.stroke(); }
            if (l.kind === 'stadium') {
                g.beginPath(); g.arc(mx, mz, 44, 0, Math.PI * 2); g.lineWidth = 7; g.strokeStyle = ROAD; g.stroke();
                g.beginPath(); g.ellipse(mx, mz, 38, 30, 0, 0, Math.PI * 2); g.fillStyle = '#9fb4e8'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = INK; g.stroke();
                g.beginPath(); g.ellipse(mx, mz, 29, 23, 0, 0, Math.PI * 2); g.fillStyle = '#c8643c'; g.fill();
                g.beginPath(); g.ellipse(mx, mz, 25.5, 19.5, 0, 0, Math.PI * 2); g.fillStyle = '#4caf50'; g.fill();
            } else if (l.kind === 'mall') {
                roundRect(g, r.x0 + 6, r.z0 + 4, r.x1 - r.x0 - 12, 26, 2); g.fillStyle = '#ff9cc4'; g.fill(); g.stroke();
                g.beginPath(); g.arc(mx, r.z1 - 5, 6.5, Math.PI, 0); g.lineWidth = 4; g.strokeStyle = ROAD; g.stroke();
            } else if (l.kind === 'towers') {
                for (const s of [-11, 11]) { g.beginPath(); g.arc(mx, mz + s, 6.5, 0, Math.PI * 2); g.fillStyle = '#b8c4d8'; g.fill(); g.stroke(); }
            } else if (l.kind === 'flats') {
                for (let j = l.j0; j <= l.j1; j++) { roundRect(g, mx - 19, j * CITY.pitch - 16, 36, 11, 1.5); g.fillStyle = '#d9cbb0'; g.fill(); g.stroke(); }
            } else if (l.kind === 'shophouses') {
                for (let i = l.i0; i <= l.i1; i++) for (let j = l.j0; j <= l.j1; j++) {
                    const cx = i * CITY.pitch, cz = j * CITY.pitch, along = i === 1;
                    g.fillStyle = '#e99a6c';
                    for (const s of [-1, 1]) along ? g.fillRect(cx + s * 11.5 - 7.5, cz - 19, 15, 38) : g.fillRect(cx - 19, cz + s * 11.5 - 7.5, 38, 15);
                }
            }
        }
        // Sungai Katak and its bridges.
        {
            const x0 = RIVER.x - RIVER.half, w = RIVER.half * 2;
            g.fillStyle = '#5aa7c2'; g.fillRect(x0, RIVER.z0, w, CITY.beachEndZ + 2 - RIVER.z0);
            g.strokeStyle = INK; g.lineWidth = 1;
            g.beginPath(); g.moveTo(x0, RIVER.z0); g.lineTo(x0, CITY.beachEndZ); g.moveTo(x0 + w, RIVER.z0); g.lineTo(x0 + w, CITY.beachEndZ); g.stroke();
            for (let j = CITY.minJ; j <= CITY.maxJ + 1; j++) {
                const z = (j - .5) * CITY.pitch;
                g.fillStyle = ROAD; g.fillRect(x0 - 1, z - 8, w + 2, 16);
                g.beginPath(); g.moveTo(x0 - 1, z - 8); g.lineTo(x0 + w + 1, z - 8); g.moveTo(x0 - 1, z + 8); g.lineTo(x0 + w + 1, z + 8); g.stroke();
            }
            g.fillStyle = '#f6ead0'; g.fillRect(x0 - 1, 278, w + 2, CITY.shoreZ - 278);
        }
        // Houses: a small roof square at each door, nudged into the lot.
        for (const h of city?.houses || []) {
            const [bi, bj] = h.block, cx = bi * CITY.pitch, cz = bj * CITY.pitch;
            const dx = cx - h.door.x, dz = cz - h.door.z, d = Math.hypot(dx, dz) || 1;
            const x = h.door.x + dx / d * 4.5, z = h.door.z + dz / d * 4.5;
            g.fillStyle = 'rgba(21,19,28,.16)'; g.fillRect(x - 3, z - 3, 6, 6);
        }
        // Food spots (future delivery pickups): coral dots with a white core.
        for (const r of city?.restaurants || []) {
            g.beginPath(); g.arc(r.door.x, r.door.z, 3.4, 0, Math.PI * 2);
            g.fillStyle = '#ff5a4a'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = INK; g.stroke();
            g.beginPath(); g.arc(r.door.x, r.door.z, 1.2, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
        }
        // City wall (open to the west).
        g.lineWidth = 2.5; g.strokeStyle = INK;
        g.beginPath(); g.moveTo(-E, -E); g.lineTo(E, -E); g.lineTo(E, CITY.shoreZ); g.lineTo(-E, CITY.shoreZ); g.stroke();
        this.paintCountryside(g);
        // Up in the air: the elevated E99 (grey band, yellow edges) and the LRT (blue).
        const fly = this.world.city?.flyover;
        if (fly) {
            g.lineCap = 'round'; g.lineJoin = 'round';
            const line = (w, col) => { g.beginPath(); fly.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
            line(19, INK); line(16, '#7b7f8a'); line(1.4, '#ffc83a');
        }
        const lrt = this.world.city?.lrt;
        if (lrt) {
            g.beginPath(); g.moveTo(lrt.x, lrt.z0); g.lineTo(lrt.x, lrt.z1); g.strokeStyle = INK; g.lineWidth = 7; g.stroke(); g.strokeStyle = '#2c4fa3'; g.lineWidth = 4.5; g.stroke();
            for (const s of lrt.stations) { g.fillStyle = '#fff'; g.fillRect(lrt.x - 6, s.z - 9, 12, 18); g.strokeStyle = '#2c4fa3'; g.lineWidth = 2; g.strokeRect(lrt.x - 6, s.z - 9, 12, 18); }
        }
        // Stesen Cas (Battery.js): green squares with a yellow bolt.
        for (const s of STATIONS.stations) {
            g.fillStyle = '#1f9e5b'; g.fillRect(s.x - 5, s.z - 5, 10, 10); g.lineWidth = 1.4; g.strokeStyle = INK; g.strokeRect(s.x - 5, s.z - 5, 10, 10);
            g.beginPath(); g.moveTo(s.x + 1.2, s.z - 3.8); g.lineTo(s.x - 2.2, s.z + .6); g.lineTo(s.x + .2, s.z + .6); g.lineTo(s.x - 1.2, s.z + 3.8); g.lineTo(s.x + 2.2, s.z - .6); g.lineTo(s.x - .2, s.z - .6); g.closePath();
            g.fillStyle = '#ffd23a'; g.fill();
        }
        return c;
    }

    // West of the city: fields, the E99 expressway and the kampung roads.
    paintCountryside(g) {
        const L = { x0: -1010, x1: -338, z0: -338, z1: 290 };
        g.fillStyle = '#7fbf5a'; g.fillRect(L.x0, L.z0, L.x1 - L.x0, L.z1 - L.z0);
        g.fillStyle = '#4f9a3f'; g.fillRect(L.x0, L.z0, 105, L.z1 - L.z0);                 // jungle
        g.fillStyle = '#5fae4a'; g.fillRect(-836, -300, 276, 245);                           // oil palm
        g.fillStyle = '#9fe08a'; g.fillRect(-860, 56, 240, 196);                             // paddy
        g.fillStyle = '#5aa846'; g.fillRect(-550, 92, 146, 182);                             // rubber
        const roads = this.world.city?.kampungRoads || [];
        g.lineCap = 'round'; g.lineJoin = 'round';
        for (const r of roads) { g.beginPath(); r.pts.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.strokeStyle = INK; g.lineWidth = 8; g.stroke(); g.strokeStyle = '#8a8c96'; g.lineWidth = 5; g.stroke(); }
        // The expressway: wide, with a yellow centre.
        g.fillStyle = INK; g.fillRect(-884, -43, 546, 26);
        g.fillStyle = '#5a5d68'; g.fillRect(-882, -41, 544, 22);
        g.fillStyle = '#ffc83a'; g.fillRect(-882, -30.6, 544, 1.2);
        g.fillStyle = '#e8202a'; g.fillRect(-436, -42, 12, 24); // toll plaza
        // the jungle cemetery and its track
        g.beginPath(); [[-882, -200], [-912, -212], [-950, -219]].forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.strokeStyle = '#b5582e'; g.lineWidth = 3; g.stroke();
        g.fillStyle = '#9fc98a'; g.fillRect(-969, -259, 38, 38); g.strokeStyle = INK; g.lineWidth = 1.2; g.strokeRect(-969, -259, 38, 38);
        for (const h of (this.world.city?.houses || []).filter(h => h.kampung)) { g.fillStyle = 'rgba(21,19,28,.35)'; g.fillRect(h.door.x - 3, h.door.z - 3, 6, 6); }
    }

    // ---- per frame ----------------------------------------------------------
    update(dt) {
        if (!this.ctx) return;
        const frog = this.world.localFrog;
        if (!frog?.body) return;
        this.timer -= dt;
        if (this.timer > 0) return;
        this.timer = 1 / 30;

        const size = this.canvas.clientWidth || 160;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const W = Math.round(size * dpr);
        if (this.canvas.width !== W) { this.canvas.width = W; this.canvas.height = W; }
        const g = this.ctx;
        const pp = frog.body.position;
        const a = this.world.cameraControlAngle ?? this.world.cameraOrbitAngle ?? 0;

        // Zoom out with speed (scooter, swinging, falling cars...).
        const v = frog.body.velocity;
        const speed = frog.isRidingScooter && frog.currentScooter ? Math.abs(frog.currentScooter.velocity || 0) : Math.hypot(v.x, v.z);
        const want = 70 + Math.min(1, speed / 30) * 55 + (frog.isRidingScooter ? 15 : 0);
        this.radius = this.radius ? this.radius + (want - this.radius) * Math.min(1, dt * 3 + .05) : want;
        const R = this.radius, s = (W / 2) / R; // device px per world unit

        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = '#2b5f46';
        g.fillRect(0, 0, W, W);
        // World -> screen: rotate so the camera's forward points up.
        g.setTransform(1, 0, 0, 1, W / 2, W / 2);
        g.rotate(a);
        g.scale(s, s);
        g.translate(-pp.x, -pp.z);
        g.imageSmoothingEnabled = true;
        g.drawImage(this.base, X0, Z0, X1 - X0, Z1 - Z0);

        // GPS route to the delivery target, along the street grid (GTA-style).
        const route = this.routeTo(this.world.deliveries?.target, pp);
        if (route) {
            g.lineJoin = 'round'; g.lineCap = 'round';
            g.beginPath(); route.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
            g.lineWidth = 7.5 / s * dpr; g.strokeStyle = INK; g.stroke();
            g.lineWidth = 4.2 / s * dpr; g.strokeStyle = this.world.deliveries.target.kind === 'pickup' ? '#ff7a6b' : '#23b5a5'; g.stroke();
        }

        // Vehicles: little cars pointing their way; police flash.
        const blink = Math.floor(performance.now() / 180) % 2;
        for (const car of this.world.traffic?.vehicles || []) {
            if (!car.active) continue;
            const dx = car.pos.x - pp.x, dz = car.pos.z - pp.z;
            if (dx * dx + dz * dz > R * R * 2.2) continue;
            const l = car.spec.l, w = car.spec.w;
            g.save();
            g.translate(car.pos.x, car.pos.z);
            g.rotate(Math.atan2(car.fwd.x, car.fwd.z) * -1);
            roundRect(g, -w / 2 - .4, -l / 2 - .4, w + .8, l + .8, 1);
            g.fillStyle = INK; g.fill();
            roundRect(g, -w / 2 + .4, -l / 2 + .4, w - .8, l - .8, .6);
            g.fillStyle = car.police ? (blink ? '#ff3b3b' : '#3b6bff') : '#ffffff';
            g.fill();
            g.restore();
        }

        // Dots (in screen space so they keep their size): cops, other frogs.
        const dot = (x, z, r, fill) => {
            const dx = x - pp.x, dz = z - pp.z;
            const sx = (dx * Math.cos(a) - dz * Math.sin(a)) * s + W / 2;
            const sy = (dx * Math.sin(a) + dz * Math.cos(a)) * s + W / 2;
            if (Math.hypot(sx - W / 2, sy - W / 2) > W / 2 - r * dpr) return;
            g.beginPath(); g.arc(sx, sy, r * dpr, 0, Math.PI * 2);
            g.fillStyle = fill; g.fill(); g.lineWidth = 1.5 * dpr; g.strokeStyle = INK; g.stroke();
        };
        g.setTransform(1, 0, 0, 1, 0, 0);
        for (const cop of this.world.npcs?.cops || []) if (cop.active && !cop.down) dot(cop.body.position.x, cop.body.position.z, 3, blink ? '#3b6bff' : '#ff3b3b');
        // UNIHOP: a little red square on the plaza's north side.
        const uh = this.world.city?.unihop?.door;
        if (uh) dot(uh.x, uh.z, 4.2, '#e8202a');
        // Pasar malam (when it's on): a string of warm dots down the closed street.
        if (this.world.market?.open) for (let z = 40; z <= 80; z += 8) dot(30, z, 2.6, blink ? '#ffd23f' : '#ff8a3d');
        const rb = this.world.nightRoads?.roadblock;
        if (rb) dot(rb.x, rb.z, 5, blink ? '#2b5bff' : '#ff2b2b');
        for (const other of Object.values(this.world.frogs || {})) {
            if (other === frog || !other?.mesh || other.awayInGarage) continue;
            dot(other.mesh.position.x, other.mesh.position.z, 3.4, '#ffd23f');
        }

        // Delivery target: a pin on the map, or an arrow on the rim when it's
        // off the map (pointing the way to go).
        const jobTarget = this.world.deliveries?.target, wp = this.world.waypoint;
        for (const target of [wp && { ...wp, kind: 'waypoint' }, jobTarget]) {
            if (!target) continue;
            const dx = target.x - pp.x, dz = target.z - pp.z;
            let sx = (dx * Math.cos(a) - dz * Math.sin(a)) * s, sy = (dx * Math.sin(a) + dz * Math.cos(a)) * s;
            const rim = W / 2 - 11 * dpr, len = Math.hypot(sx, sy);
            const color = target.kind === 'waypoint' ? '#8e44ff' : target.kind === 'pickup' ? '#ff7a6b' : '#23b5a5';
            g.save();
            g.translate(W / 2, W / 2);
            if (len > rim) {
                sx *= rim / len; sy *= rim / len;
                g.translate(sx, sy);
                g.rotate(Math.atan2(sy, sx));
                g.beginPath(); g.moveTo(9 * dpr, 0); g.lineTo(-6 * dpr, -7 * dpr); g.lineTo(-6 * dpr, 7 * dpr); g.closePath();
            } else {
                g.translate(sx, sy);
                g.beginPath(); g.arc(0, 0, 7 * dpr, 0, Math.PI * 2);
            }
            g.fillStyle = color; g.fill(); g.lineWidth = 2.5 * dpr; g.strokeStyle = INK; g.stroke();
            if (len <= rim) { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 2.4 * dpr, 0, Math.PI * 2); g.fill(); }
            g.restore();
        }

        // You: a chunky coral arrow pointing where the frog faces.
        // On a scooter the scooter steers; the frog's own facing is frozen while seated.
        const ride = frog.isRidingScooter && frog.currentScooter;
        const face = (ride ? ride.facingAngle : frog.facingAngle) ?? 0;
        g.save();
        g.translate(W / 2, W / 2);
        g.rotate(Math.PI - face + a);
        g.scale(dpr, dpr);
        g.beginPath();
        g.moveTo(0, -9); g.lineTo(7, 7); g.lineTo(0, 3.5); g.lineTo(-7, 7); g.closePath();
        g.lineJoin = 'round';
        g.lineWidth = 5; g.strokeStyle = INK; g.stroke();
        g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
        g.fillStyle = '#ff7a6b'; g.fill();
        g.restore();

        // North marker rides the rim.
        if (this.north) {
            const r = size / 2;
            this.north.style.transform = `translate(${Math.sin(a) * r}px, ${-Math.cos(a) * r}px) translate(-50%, -50%)`;
        }

        // District name + wanted flashing rim.
        const i = Math.round(pp.x / CITY.pitch), j = Math.round(pp.z / CITY.pitch);
        const area = this.world.city?.areaAt?.(pp.x, pp.z);
        const lvl = blockLevel(i, j);
        let name = inRiver(pp.x, pp.z) ? RIVER.name : i === LEMBAH.i && j === LEMBAH.j && Math.abs(pp.x - i * CITY.pitch) < 26 && Math.abs(pp.z - j * CITY.pitch) < 26 ? LEMBAH.name
            : lvl > 0 && !area && Math.abs(pp.x - i * CITY.pitch) < 30 && Math.abs(pp.z - j * CITY.pitch) < 30 ? BUKIT.name
            : area === 'cemetery' ? 'Tanah Perkuburan' : area === 'highway' ? 'Lebuhraya E99' : area === 'kampung' ? 'Kampung Hijau' : pp.z > CITY.shoreZ ? 'Beach' : DISTRICT[this.world.city?.blockKind?.(i, j)] || '';
        if (pp.z > CITY.beachEndZ + 6) name = 'Open Water';
        if (name !== this.district) { this.district = name; this.place.textContent = name; }
        const wanted = Math.ceil(this.world.wanted?.level || 0) > 0;
        this.root.classList.toggle('wanted', wanted);
        this.root.classList.toggle('blink', wanted && !!blink);
    }
}

// Street centre lines (same grid the traffic drives on).
const ROAD_X = [], ROAD_Z = [];
for (let i = CITY.minI; i <= CITY.maxI + 1; i++) ROAD_X.push((i - .5) * CITY.pitch);
for (let j = CITY.minJ; j <= CITY.maxJ + 1; j++) ROAD_Z.push((j - .5) * CITY.pitch);
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
// Closest point on any street to (x, z), and whether that street runs along x or z.
function onRoad(x, z) {
    const rx = nearest(ROAD_X, x), rz = nearest(ROAD_Z, z);
    return Math.abs(rx - x) < Math.abs(rz - z) ? { x: rx, z, along: 'z' } : { x, z: rz, along: 'x' };
}

Minimap.prototype.routeTo = function (target, from) {
    if (!target || !from) { this._route = null; return null; }
    const now = performance.now();
    if (this._route && now - this._routeAt < 400) return this._route;
    this._routeAt = now;
    // You -> your street -> along the grid -> the target's street -> the door.
    const a = onRoad(from.x, from.z), b = onRoad(target.x, target.z);
    const pts = [[from.x, from.z], [a.x, a.z]];
    // Leave along the street we're on, turn once or twice at crossings.
    const ax = a.along === 'z' ? a.x : nearest(ROAD_X, a.x), az = a.along === 'x' ? a.z : nearest(ROAD_Z, a.z);
    const bx = b.along === 'z' ? b.x : nearest(ROAD_X, b.x), bz = b.along === 'x' ? b.z : nearest(ROAD_Z, b.z);
    if (a.along === 'z') pts.push([ax, bz], [bx, bz]); else pts.push([bx, az], [bx, bz]);
    pts.push([b.x, b.z], [target.x, target.z]);
    this._route = pts;
    return pts;
};

function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
}
