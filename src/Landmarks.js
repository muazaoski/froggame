// City redesign phase 4: landmarks that break up the grid.
//
//   Stadium Katak      two-by-two superblock, oval bowl, floodlights, and a
//                      curved one-way ring road with its own traffic
//   Katak City Mall    two blocks joined, a porte-cochère drop-off loop and
//                      a link block straight onto the LRT Pantai platform
//   Menara Berkembar   twin octagonal towers with a skybridge, lit at night
//   Pekan Lama         rows of two/three-storey shophouses with a kaki lima
//                      (five-foot way) and a back lane between the rows
//   PPR Katak Jaya     long low-cost flats: void deck, open corridors,
//                      laundry poles, a futsal court and a car park
//
// Everything is drawn into the city's instanced batches, so a landmark
// costs instances, not draw calls. Signs go into a second sign atlas.
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import { PALETTE as P, toonMaterial } from './ToonStyle.js';
import { landmarkRect } from './CityTerrain.js';

const TAU = Math.PI * 2;
const hash = (a, b, c = 0) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };

export function buildLandmark(city, land, ctx) {
    if (land.kind === 'stadium') return stadium(city, land);
    if (land.kind === 'mall') return mall(city, land);
    if (land.kind === 'towers') return towers(city, ctx);
    if (land.kind === 'shophouses') return shophouses(city, ctx);
    if (land.kind === 'flats') return flats(city, ctx);
}

// A static box tilted about its own x axis (after the yaw): seats, ramps.
function tiltBody(city, x, y, z, sx, sy, sz, rx, ry) {
    const b = new CANNON.Body({ mass: 0, material: city.physics.groundMaterial, collisionFilterGroup: city.physics.FILTER_TERRAIN });
    b.addShape(new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)));
    b.position.set(x, y, z); b.quaternion.setFromEuler(rx, ry, 0, 'YXZ');
    const key = city.cellKey(x, z);
    if (!city.cells.has(key)) city.cells.set(key, []);
    city.cells.get(key).push(b);
}

// Paving over a whole superblock, its old roads included, with a curb.
function paving(city, r) {
    const B = city.batches, w = r.x1 - r.x0, d = r.z1 - r.z0, mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
    B.flat.add(mx, .07, mz, w, .14, d, P.pavement);
    city.boxBody(mx, .07, mz, w, .14, d, 0, true);
    for (const [x, z, sx, sz] of [[mx, r.z0, w, .5], [mx, r.z1, w, .5], [r.x0, mz, .5, d], [r.x1, mz, .5, d]]) B.flat.add(x, .09, z, sx, .18, sz, P.curb);
}

function restaurant(city, name, x, z, address, ij) {
    city.restaurants.push({ id: city.restaurants.length + city.shops.length + 1, name, address, door: { x, y: 0, z }, block: ij });
}
function home(city, x, z, address, ij) {
    city.houses.push({ id: city.houses.length + 1, address, door: { x, y: 0, z }, block: ij });
}

// --------------------------------------------------------------- stadium
function stadium(city, land) {
    const B = city.batches, r = landmarkRect(land), C = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
    paving(city, r);
    // the ring road (one way, anticlockwise from above) and its spokes out to the streets
    const R = 44, N = 64, seg = TAU * R / N;
    for (let k = 0; k < N; k++) {
        const t = (k + .5) / N * TAU, x = C.x + Math.cos(t) * R, z = C.z + Math.sin(t) * R, ry = Math.atan2(-Math.sin(t), Math.cos(t));
        B.flat.add(x, .16, z, 7.2, .06, seg * 1.08, P.asphalt, ry);
        if (k % 2) B.flat.add(x, .2, z, .25, .02, seg * .55, P.white, ry);
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = R + 3, b = (r.x1 - r.x0) / 2, m = (a + b) / 2;
        B.flat.add(C.x + dx * m, .16, C.z + dz * m, dx ? b - a + 1 : 7, .06, dz ? b - a + 1 : 7, P.asphalt);
    }
    const loop = [];
    for (let k = 0; k <= 96; k++) { const t = -k / 96 * TAU; loop.push([C.x + Math.cos(t) * R, C.z + Math.sin(t) * R, .19]); }
    city.stadium = { loop, center: C, name: land.name };

    // the bowl: two tiers of seats, a facade with four gates, a roof ring
    const a1 = 29, b1 = 23, K = [1, 1.15, 1.31], Y = [.6, 5, 12.5], NS = 56, dt = TAU / NS;
    const GATES = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
    const SEATS = [P.sun, P.tomato, P.sky, P.teal];
    const pt = (t, k) => [C.x + Math.cos(t) * a1 * k, C.z + Math.sin(t) * b1 * k];
    for (let s = 0; s < NS; s++) {
        const tm = (s + .5) * dt;
        const gate = GATES.some(e => Math.abs(Math.atan2(Math.sin(tm - e), Math.cos(tm - e))) < dt * 1.2);
        const nl = Math.hypot(b1 * Math.cos(tm), a1 * Math.sin(tm)), nx = b1 * Math.cos(tm) / nl, nz = a1 * Math.sin(tm) / nl;
        const ry = Math.atan2(nx, nz), arc = Math.hypot(a1 * Math.sin(tm), b1 * Math.cos(tm)) * dt;
        for (let ti = 0; ti < 2; ti++) {
            if (gate && ti === 0) continue; // the tunnel under the upper tier
            const [xa, za] = pt(tm, K[ti]), [xb, zb] = pt(tm, K[ti + 1]);
            const d = Math.hypot(xb - xa, zb - za), rise = Y[ti + 1] - Y[ti], L = Math.hypot(d, rise), ang = Math.atan2(rise, d);
            const mx = (xa + xb) / 2, mz = (za + zb) / 2, my = (Y[ti] + Y[ti + 1]) / 2, w = arc * (K[ti] + K[ti + 1]) / 2 * 1.06;
            const color = SEATS[(Math.floor(s / 7) + ti) % SEATS.length];
            B.detail.add(mx, my, mz, w, .5, L, color, ry, -ang, 0, 'YXZ');
            tiltBody(city, mx, my, mz, w, .5, L, -ang, ry);
            // row lines across the seats
            for (let q = 1; q < 4; q++) {
                const f = q / 4, lx = xa + (xb - xa) * f, lz = za + (zb - za) * f, ly = Y[ti] + rise * f + .27;
                B.trim.add(lx, ly, lz, w, .05, .12, 0xf4f1ea, ry, -ang, 0, 'YXZ');
            }
        }
        // facade (a lintel over the gates) with coloured fins
        const [fx, fz] = pt(tm, K[2] + .02), fw = arc * K[2] * 1.06;
        if (gate) { B.solid.add(fx, 9.5, fz, fw, 9, 1.2, P.white, ry); city.boxBody(fx, 9.5, fz, fw, 9, 1.2, ry); }
        else { B.solid.add(fx, 7, fz, fw, 14, 1.2, s % 2 ? 0xf4f1ea : 0xe4ded2, ry); city.boxBody(fx, 7, fz, fw, 14, 1.2, ry); }
        if (s % 2 === 0) B.trim.add(fx + nx * .64, 7.5, fz + nz * .64, .55, 13, .08, SEATS[Math.floor(s / 7) % SEATS.length], ry);
        B.trim.add(fx, 14.2, fz, fw, .5, 1.6, P.navy, ry);
        // the roof ring, sloping in over the upper seats
        const [ra, rza] = pt(tm, K[2]), [rb, rzb] = pt(tm, 1.17), rd = Math.hypot(rb - ra, rzb - rza);
        B.detail.add((ra + rb) / 2, 14.6, (rza + rzb) / 2, fw, .3, rd, P.white, ry, .08, 0, 'YXZ');
    }
    // running track and pitch (smooth ovals: their own meshes)
    const disc = new THREE.CylinderGeometry(.5, .5, .06, 48);
    const track = new THREE.Mesh(disc, city.lit(toonMaterial({ color: 0xc8643c })));
    track.scale.set(a1 * 2, 1, b1 * 2); track.position.set(C.x, .17, C.z); track.receiveShadow = true;
    const field = new THREE.Mesh(disc, city.lit(toonMaterial({ color: 0x4caf50 })));
    field.scale.set(a1 * 2 - 7, 1, b1 * 2 - 7); field.position.set(C.x, .2, C.z); field.receiveShadow = true;
    city.group.add(track, field);
    for (let k = 0; k < 10; k++) B.flat.add(C.x - 22.5 + k * 5, .235, C.z, 5, .01, 32, k % 2 ? 0x55b85a : 0x4aa64e);
    const line = (x, z, sx, sz) => B.flat.add(C.x + x, .245, C.z + z, sx, .01, sz, P.white);
    line(0, -16, 50, .25); line(0, 16, 50, .25); line(-25, 0, .25, 32); line(25, 0, .25, 32); line(0, 0, .25, 32);
    for (const s of [-1, 1]) { line(s * 19, 0, .25, 20); line(s * 22, -10, 6, .25); line(s * 22, 10, 6, .25); }
    for (let k = 0; k < 20; k++) { const t = k / 20 * TAU; B.flat.add(C.x + Math.cos(t) * 4.5, .245, C.z + Math.sin(t) * 4.5, .25, .01, 1.5, P.white, -t); }
    for (const s of [-1, 1]) { // goals
        for (const z of [-3.6, 3.6]) { B.cyl.add(C.x + s * 25.3, 1.2, C.z + z, .15, 2.4, .15, P.white); city.boxBody(C.x + s * 25.3, 1.2, C.z + z, .2, 2.4, .2); }
        B.detail.add(C.x + s * 25.3, 2.4, C.z, .15, .15, 7.4, P.white);
        B.detail.add(C.x + s * 26.5, 1.2, C.z, .05, 2.4, 7.2, 0xe8e8e8);
    }
    // floodlights at the four corners, aimed at the pitch
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = C.x + sx * 41, z = C.z + sz * 37, yaw = Math.atan2(C.x - x, C.z - z);
        B.cyl.add(x, 17, z, .9, 34, .9, 0xd8dde6); city.boxBody(x, 17, z, .9, 34, .9);
        B.detail.add(x, 34.6, z, 6.5, 3.8, .8, 0x3a3f4a, yaw, -.3, 0, 'YXZ');
        B.glow.add(x + Math.sin(yaw) * .45, 34.6, z + Math.cos(yaw) * .45, 5.8, 3.2, .1, 0xfff6d8, yaw, -.3, 0, 'YXZ');
    }
    city.lightSpots.push([C.x, C.z, 34, '255,250,230', .9]);
    // lamps and palms around the ring
    for (let k = 0; k < 12; k++) { const t = (k + .5) / 12 * TAU; city.lamp(C.x + Math.cos(t) * 49.5, C.z + Math.sin(t) * 49.5); }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) city.palm(C.x + sx * 48, C.z + sz * 48, 1.1);
    // its name over the north and south gates
    const sign = city.atlas2.sign('STADIUM KATAK', 0x1f4fa0, P.white, 'RUMAH KATAK FC');
    const zs = b1 * (K[2] + .02) + .8; // just proud of the facade
    city.lquad(sign, C.x, 11.6, C.z + zs, 16, 4, 0);
    city.lquad(sign, C.x, 11.6, C.z - zs, 16, 4, Math.PI);
}

// --------------------------------------------------------------- mall
function mall(city, land) {
    const B = city.batches, r = landmarkRect(land), ij = [land.i0, land.j0];
    paving(city, r);
    const cx = (r.x0 + r.x1) / 2, bz0 = r.z0 + 4, bz1 = r.z1 - 14, W = r.x1 - r.x0 - 12, D = bz1 - bz0, H = 22, mz = (bz0 + bz1) / 2;
    B.solid.add(cx, H / 2, mz, W, H, D, 0xf3efe6); city.boxBody(cx, H / 2, mz, W, H, D);
    for (const y of [7.6, 15.2]) B.trim.add(cx, y, mz, W + .3, .6, D + .3, 0xff8a5c);
    B.trim.add(cx, H + .3, mz, W + .2, .6, D + .2, 0xe0457b);
    // glass: a tall atrium in the middle, shopfronts either side
    B.detail.add(cx, 9.6, bz1 + .06, 24, 17, .1, P.glass);
    for (const s of [-1, 1]) B.detail.add(cx + s * 30, 2.7, bz1 + .06, 30, 4.4, .1, P.glass);
    B.glow.add(cx, 9.6, bz1 + .13, 22.5, 15.5, .04, 0xfff0c8);
    for (const s of [-1, 1]) B.glow.add(cx + s * 30, 2.7, bz1 + .13, 29, 3.8, .04, 0xffe2a0);
    for (let k = -5; k <= 5; k++) B.trim.add(cx + k * 2.2, 9.6, bz1 + .14, .12, 17, .06, 0xb8c6d8); // mullions
    // porte-cochère: a canopy on columns over the drop-off
    B.solid.add(cx, 5.4, bz1 + 3.4, 26, .5, 6.8, P.white); city.boxBody(cx, 5.4, bz1 + 3.4, 26, .5, 6.8);
    for (const s of [-1, 1]) for (const z of [bz1 + 6.2]) B.cyl.add(cx + s * 12, 2.7, z, .5, 5.4, .5, P.white);
    // the drop-off: a U-shaped loop off the street (a curve, at last)
    const RR = 6.5, cz = bz1 + 9;
    for (let k = 0; k < 16; k++) {
        const t = Math.PI - (k + .5) / 16 * Math.PI, x = cx + Math.cos(t) * RR, z = cz - Math.sin(t) * RR;
        B.flat.add(x, .16, z, 5, .05, RR * Math.PI / 16 * 1.15, P.asphalt, Math.atan2(Math.sin(t), Math.cos(t)) + Math.PI / 2);
    }
    for (const s of [-1, 1]) B.flat.add(cx + s * RR, .16, (cz + r.z1) / 2, 5, .05, r.z1 - cz + .5, P.asphalt);
    city.car(cx, bz1 + 2.6, Math.PI / 2);
    // planters with palms, bike racks
    for (const x of [-38, -26, 22, 34]) { B.solid.add(cx + x, .5, r.z1 - 4, 3, 1, 3, 0xd9cfc0); city.palm(cx + x, r.z1 - 4, .95); }
    // signs
    city.lquad(city.atlas2.sign('KATAK CITY MALL', 0xe0457b, P.white, 'SHOPPING · CINEMA · FOOD COURT'), cx, 19.4, bz1 + .16, 22, 5.5, 0);
    city.lquad(city.atlas2.sign('MEGAMART', 0x2f9e5b, P.white, 'BARANG DAPUR · 24 JAM'), cx - 30, 11.4, bz1 + .16, 12, 3, 0);
    city.lquad(city.atlas2.sign('PAWAGAM', 0x3b2a7a, P.white, 'CINEMA · 12 SKRIN'), cx + 30, 11.4, bz1 + .16, 12, 3, 0);
    // roof clutter
    for (let k = 0; k < 8; k++) B.detail.add(cx - 36 + k * 10, H + 1, mz + (k % 2 ? 6 : -6), 3, 1.6, 2.4, 0xc9c6bf);
    // the link block to the LRT Pantai platform (walk the bridge at 15 m)
    const lx = r.x1 - 3;
    B.solid.add(lx, 8.5, bz1 + 5, 6, 17, 10, 0xe0457b); city.boxBody(lx, 8.5, bz1 + 5, 6, 17, 10);
    B.detail.add(lx - 3.05, 8.5, bz1 + 5, .1, 14, 8, P.glass);
    B.solid.add(lx + 3 + .9, 14.5, bz1 + 7, 2.2, .6, 3, 0xd8d3c8); city.boxBody(lx + 3 + .9, 14.5, bz1 + 7, 2.2, .6, 3);
    B.detail.add(lx + 3 + .9, 17.2, bz1 + 7, 2.4, .2, 3.4, 0xe0457b);
    city.lquad(city.atlas2.sign('LRT PANTAI', 0x2c4fa3, P.white, 'PINTU MASUK STESEN'), lx, 12.5, bz1 + 10.06, 5.6, 1.4, 0);
    // food court stalls you can pick up from at the entrance
    const addr = 'Lot G-0' ;
    restaurant(city, 'BOBA', cx - 8, bz1 + 1.6, addr + '3, Katak City Mall', ij);
    restaurant(city, 'SUSHI', cx + 8, bz1 + 1.6, addr + '7, Katak City Mall', ij);
    city.lightSpots.push([cx, bz1 + 5, 20, '255,235,200', .9]);
}

// --------------------------------------------------------------- twin towers
function towers(city, ctx) {
    const B = city.batches, { cx, cz } = ctx;
    // podium with a garden on top
    B.solid.add(cx, 3.6, cz, 34, 7.2, 34, 0xd9d4ca); city.boxBody(cx, 3.6, cz, 34, 7.2, 34);
    B.flat.add(cx, 7.28, cz, 33, .1, 33, 0x7cc35a);
    for (const [x, z, ry] of [[-17.06, 0, -Math.PI / 2], [17.06, 0, Math.PI / 2], [0, -17.06, Math.PI], [0, 17.06, 0]]) {
        B.detail.add(cx + x, 2.6, cz + z, Math.abs(x) ? .08 : 30, 3.8, Math.abs(z) ? .08 : 30, P.glass);
        B.glow.add(cx + x * 1.003, 2.6, cz + z * 1.003, Math.abs(x) ? .04 : 28, 3.2, Math.abs(z) ? .04 : 28, 0xffe9b8);
        void ry;
    }
    const TIERS = [[13, 7.2, 70], [11.6, 70, 85], [10, 85, 96], [8.2, 96, 104], [6.2, 104, 110]];
    const GLASS = 0xc9d3e1, STEEL = 0x8f9db2, rot = Math.PI / 8;
    for (const sz of [-11, 11]) {
        const x = cx, z = cz + sz;
        for (const [d, y0, y1] of TIERS) {
            const h = y1 - y0, my = (y0 + y1) / 2;
            B.lcyl.add(x, my, z, d, h, d, GLASS, rot);
            city.boxBody(x, my, z, d * .8, h, d * .8);
            for (let y = y0 + 1.75; y < y1; y += 3.5) B.lcyl.add(x, y, z, d + .3, .3, d + .3, STEEL, rot);
            for (let v = 0; v < 8; v++) { // LED strips up the corners, lit at night
                const a = v * Math.PI / 4 + rot, rr = d / 2 + .15;
                B.glow.add(x + Math.sin(a) * rr, my, z + Math.cos(a) * rr, .5, h, .5, 0xdfe9ff);
            }
            B.lcyl.add(x, y1 + .2, z, d + .6, .4, d + .6, STEEL, rot); // setback ledge
            for (let v = 0; v < 8; v++) { // a lit band under each ledge
                const a = (v + .5) * Math.PI / 4 + rot, rr = d / 2 * Math.cos(Math.PI / 8) + .1, side = d * Math.sin(Math.PI / 8);
                B.glow.add(x + Math.sin(a) * rr, y1 - .5, z + Math.cos(a) * rr, side, .5, .12, 0xeaf1ff, a);
            }
        }
        B.lcone.add(x, 117, z, 5, 14, 5, STEEL, rot);
        B.lcyl.add(x, 130, z, .5, 12, .5, STEEL);
        B.glow.add(x, 136.3, z, .6, .6, .6, 0xff5050);
    }
    // the skybridge (and its two legs)
    B.landmark.add(cx, 44, cz, 3, 3, 10, 0x9aa7bb); city.boxBody(cx, 44, cz, 3, 3, 10);
    B.landmark.add(cx, 44, cz, 3.1, 1.6, 9.6, P.glass);
    B.glow.add(cx, 44, cz, 3.15, 1.2, 9.4, 0xfff0c8);
    for (const s of [-1, 1]) B.landmark.add(cx, 37.5, cz + s * 3.6, .45, 13, .45, STEEL, 0, s * .32);
    city.lquad(city.atlas2.sign('MENARA BERKEMBAR', 0x23315e, P.white, 'KATAK TWIN TOWERS'), cx - 17.12, 5.6, cz, 12, 3, -Math.PI / 2);
    city.lightSpots.push([cx - 18, cz, 14, '230,240,255', .8]);
}

// --------------------------------------------------------------- shophouses
const SH_COLORS = [0xf6d58e, 0xa8d8c8, 0xf4b6a6, 0xc7d9f0, 0xf1e6c8, 0xd8c3ef, 0xb9e3a8, 0xffcf9e];
const SH_TRIM = [0xffffff, 0xf1e6c8, 0x2f6b5a, 0x8c4a3a];
const SH_SHOPS = [
    ['KEDAI KOPI', 0x7a4a2a, 'SEJAK 1958'], ['KEDAI RUNCIT', 0x2f6b9e, 'BORONG & RUNCIT'], ['FARMASI', 0x2f9e5b, 'UBAT & KESIHATAN'],
    ['GUNTING RAMBUT', 0xd94848, 'LELAKI · KANAK-KANAK'], ['KEDAI EMAS', 0xc2952a, 'EMAS 916'], ['BASIKAL', 0x3b5bab, 'JUAL & BAIKI'],
    ['HARDWARE', 0x6b6b6b, 'PAKU · CAT · PAIP'], ['KLINIK', 0x1f8f8a, 'DOKTOR AM'], ['DOBI', 0x4d8fd6, 'CUCI · KERING · LIPAT'],
    ['KEDAI BUKU', 0x8b3a8b, 'BUKU SEKOLAH'], ['TUKANG JAHIT', 0xa8503a, 'BAJU KURUNG'], ['KEDAI TELEFON', 0x222b4a, 'TOP-UP · BAIKI'],
    ['KEDAI KAIN', 0xb5446b, 'KAIN PASANG'], ['OPTIK', 0x2a6f9e, 'CERMIN MATA'], ['KEDAI MAINAN', 0xe07a24, 'MAINAN BUDAK'],
];
const SH_FOOD = [['ROTI', 0xc98a1e], ['NASI LEMAK', 0x1f8f6a], ['DIM SUM', 0x2c4fa3], ['CURRY', 0xb0502a], ['NOODLES', 0xa33a3a], ['SATAY', 0xc0602a]];
const CLOTHES = [0xff6b6b, 0x4dabf7, 0xffd43b, 0x69db7c, 0xffffff, 0xda77f2, 0xff922b];

function shophouses(city, ctx) {
    const { cx, cz, i, j } = ctx;
    // Rows face the street; next to the river they face the water.
    const ry = i === 1 ? Math.PI / 2 : 0;
    const foods = [...SH_FOOD].sort(() => city.rng() - .5), shops = [...SH_SHOPS].sort(() => city.rng() - .5);
    let nf = 0, ns = 0, no = 10 + city.ri(0, 40);
    for (const back of [0, 1]) {
        const rry = ry + back * Math.PI, f = city.frame(cx, cz, rry);
        const food = new Set([city.ri(0, 3), city.ri(4, 7)]);
        const homeAt = city.ri(0, 7);
        for (let k = 0; k < 8; k++) {
            const isFood = food.has(k);
            const [name, bg, sub] = isFood ? [...foods[nf++ % foods.length], 'RESTORAN · KEDAI MAKAN'] : shops[ns++ % shops.length];
            shophouse(city, f, rry, k, isFood, name, bg, sub);
            const num = no + back * 20 + k;
            const street = ry ? 'Lebuh Sungai' : 'Jalan Pasar Lama';
            if (isFood) { const [x, z] = f.to(-19 + 4.75 * (k + .5), 18.3); restaurant(city, name, x, z, `${num}, ${street}`, [i, j]); }
            if (k === homeAt && !isFood) { const [x, z] = f.to(-19 + 4.75 * (k + .5) + 1.6, 18.3); home(city, x, z, `${num}A (Tingkat 1), ${street}`, [i, j]); }
        }
    }
    backLane(city, city.frame(cx, cz, ry));
}

function shophouse(city, f, ry, k, isFood, name, bg, sub) {
    const W = 4.75, FH = 3.6, x = -19 + W * (k + .5);
    const F = city.chance(.55) ? 2 : 3, col = city.pick(SH_COLORS), trim = city.pick(SH_TRIM), top = F * FH;
    // the shop (behind the five-foot way) and the floors above (over it)
    f.solid(x, FH / 2, 10.5, W - .08, FH, 13, col);
    f.solid(x, FH + (top - FH) / 2, 11.5, W - .08, top - FH, 15, col);
    const front = isFood ? 'open' : city.pick(['open', 'open', 'glass', 'shutter']);
    f.put('detail', x, 1.5, 17.03, W - 1, 2.9, .08, front === 'open' ? 0x2b2632 : front === 'glass' ? P.glass : 0xb8bcc4);
    if (front === 'shutter') for (let s = 0; s < 6; s++) f.put('trim', x, .3 + s * .45, 17.09, W - 1, .05, .03, 0x8d939c);
    else f.glow(x, 1.5, 17.1, W - 1.2, 2.6, .04, 0, isFood ? 1 : .7);
    // kaki lima: pillars, tiles, the ceiling is the floor above
    f.solid(x - W / 2 + .25, FH / 2, 18.6, .5, FH, .5, trim);
    if (k === 7) f.solid(x + W / 2 - .25, FH / 2, 18.6, .5, FH, .5, trim);
    f.put('flat', x, .17, 18, W, .06, 2, k % 2 ? 0xd9805a : 0xf1e3c8);
    // signboard over the walkway
    const sw = W - .4, sh = sw / 4, [sx, sz] = f.to(x, 19.08);
    f.put('detail', x, FH + .62, 19.02, W - .25, sh + .14, .06, 0x2b2632);
    city.lquad(city.atlas2.sign(name, bg, P.white, sub), sx, FH + .62, sz, sw, sh, ry);
    // shuttered windows upstairs
    for (let fl = 1; fl < F; fl++) for (const s of [-1, 1]) {
        f.put('detail', x + s * W * .22, fl * FH + 1.7, 19.04, W * .3, 1.7, .06, trim);
        f.put('detail', x + s * W * .22, fl * FH + 1.7, 19.08, W * .22, 1.35, .04, 0x3b6b5a);
        f.glow(x + s * W * .22, fl * FH + 1.7, 19.11, W * .2, 1.2, .03);
    }
    // parapet, a little gable on some, water tanks, the back wall's air-cons and pipes
    f.put('detail', x, top + .5, 18.85, W, 1, .3, trim);
    if (city.chance(.35)) f.put('roof', x, top + 1, 18.85, W * .7, 1.1, .3, trim);
    if (city.chance(.4)) f.put('cyl', x, top + .9, 8, 1.4, 1.8, 1.4, 0x5b8fd1);
    f.put('detail', x + W * .2, 4.6, 3.75, 1, .7, .5, 0xe8e6e0);
    f.put('detail', x - W * .35, top / 2, 3.92, .12, top, .12, 0x8a8f96);
    if (isFood) { // plastic tables and stools out on the five-foot way
        for (const t of [-1, 1]) {
            f.put('detail', x + t * 1.1, .78, 18, .75, .06, .75, 0xe0453a);
            f.put('cyl', x + t * 1.1, .42, 18, .12, .75, .12, 0xe0453a);
            for (const u of [-.55, .55]) f.put('cyl', x + t * 1.1 + u, .28, 18 + (t > 0 ? .5 : -.5), .4, .45, .4, 0x3b7fd6);
        }
    }
}

// The back lane between the two rows: drains, bins, laundry over the lane.
function backLane(city, f) {
    f.put('flat', 0, .15, 0, 38, .04, 8, 0x8d8b86);
    for (const s of [-1, 1]) f.put('flat', 0, .17, s * 3.5, 38, .03, .5, 0x3c3a36);
    for (let k = 0; k < 6; k++) {
        const x = -16 + k * 6.4 + city.r(-1, 1), s = city.chance(.5) ? 1 : -1;
        f.put('detail', x, .62, s * 2.9, .7, 1.1, .75, 0x2e7d4a);
        f.put('detail', x, 1.2, s * 2.9, .75, .08, .8, 0x245f39);
    }
    for (let k = 0; k < 5; k++) {
        const x = -15 + k * 7.5 + city.r(-1, 1);
        f.put('detail', x, 5.6, 0, .03, .03, 8, 0xdddddd);
        for (let c = 0; c < 4; c++) if (city.chance(.75)) f.put('detail', x, 5.2, -2.6 + c * 1.6 + city.r(-.2, .2), .04, .7, .55, city.pick(CLOTHES));
    }
    for (let k = 0; k < 3; k++) city.lamp(...f.to(-12 + k * 12, 0));
}

// --------------------------------------------------------------- PPR flats
const DOORS = [0x2f6b9e, 0xb0502a, 0x2f9e5b, 0xc98a1e, 0x8b3a8b];

function flats(city, ctx) {
    const B = city.batches, { cx, cz, i, j } = ctx, f = city.frame(cx, cz, 0);
    const blok = j === 2 ? 'A' : 'B', accent = j === 2 ? 0x2fa39a : 0xe07a5f, wall = 0xf2ead8;
    const FL = 14, FH = 2.9, VOID = 3.2, top = VOID + FL * FH;
    const x0 = -15, x1 = 17, z0 = -16, z1 = -5, L = x1 - x0, D = z1 - z0, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    // void deck: open underneath, on pillars
    for (let x = x0 + .6; x <= x1 - .5; x += 5.3) for (const z of [z0 + .6, z1 - .6]) f.solid(x, VOID / 2, z, .7, VOID, .7, 0xcfc8b8);
    f.put('flat', mx, .16, mz, L, .04, D, 0xbdb6a8);
    f.solid(mx, VOID + (top - VOID) / 2, mz, L, top - VOID, D, wall);
    f.solid(x0 - 2, (top + 3) / 2, mz, 4, top + 3, 7, accent);   // lift and stair core
    f.put('detail', x0 - 2, top + 1.5, z1 + .55, 3, 1.4, .1, P.white);
    for (let fl = 0; fl < FL; fl++) {
        const y = VOID + fl * FH;
        // open corridor on the south side: a parapet band, doors, a light each
        f.put('detail', mx, y + .55, z1 + .75, L, 1.1, .2, fl % 2 ? accent : P.white);
        f.put('trim', mx, y + .02, z1 + .4, L, .12, .9, 0xbdb5a3);
        for (let k = 0; k < 10; k++) {
            const x = x0 + 1.6 + k * 3.1;
            f.put('detail', x, y + 1.05, z1 + .02, .9, 2, .05, DOORS[(k + fl) % DOORS.length]);
            f.glow(x + 1.1, y + 1.5, z1 + .05, .8, .7, .03, 0, .45);
        }
        // the back: windows and laundry poles with washing
        for (let k = 0; k < 8; k++) {
            const x = x0 + 2 + k * 3.9;
            f.put('detail', x, y + 1.6, z0 - .03, 1.6, 1.1, .05, 0x5f87a6);
            f.glow(x, y + 1.6, z0 - .07, 1.4, .9, .03);
            if (hash(i * 31 + j, fl, k) < .55) {
                f.put('detail', x, y + 2.3, z0 - .85, .05, .05, 1.7, 0xb0b0b0);
                for (let c = 0; c < 3; c++) if (hash(fl, k, c + j) < .8) f.put('detail', x + (c - 1) * .06, y + 1.9, z0 - .35 - c * .5, .04, .65, .45, CLOTHES[Math.floor(hash(k, c, fl) * CLOTHES.length)]);
            }
        }
    }
    // roof: parapet and water tanks
    f.put('detail', mx, top + .5, mz, L + .2, 1, D + .2, accent);
    for (const x of [x0 + 5, mx, x1 - 5]) f.put('cyl', x, top + 2, mz, 2.6, 2.2, 2.6, 0x7a8ea8);
    // names on the end wall
    const [ex, ez] = f.to(x1 + .06, mz);
    city.lquad(city.atlas2.sign('PPR KATAK JAYA', accent, P.white, 'PROGRAM PERUMAHAN RAKYAT'), ex, top - 5, ez, 10, 2.5, Math.PI / 2);
    city.lquad(city.atlas2.sign('BLOK ' + blok, 0x23315e, P.white, ''), ex, top - 9, ez, 6, 1.5, Math.PI / 2);
    // the south half: a car park and playground (Blok A), a futsal court (Blok B)
    if (blok === 'A') {
        f.put('flat', 4, .16, 10, 26, .04, 14, P.asphalt);
        for (let k = 0; k <= 8; k++) f.put('flat', -9 + k * 3.2, .19, 7, .12, .02, 4.6, P.white);
        for (let k = 0; k < 8; k++) if (city.chance(.6)) city.car(...f.to(-7.4 + k * 3.2, 7), Math.PI);
        // playground: a slide and swings
        f.put('flat', -14, .17, 10, 8, .04, 12, 0xe8a25a);
        city.batches.wedge.add(...(([x, z]) => [x, 0, z])(f.to(-14, 12)), 1.2, 2.2, 4, 0xff6b6b, Math.PI);
        f.put('detail', -14, 2.3, 9.9, 1.4, .2, 1.4, 0xffd43b);
        for (const s of [-1, 1]) f.put('cyl', -15.8 + s * 1.2, 1.3, 6, .12, 2.6, .12, 0x3b7fd6);
        f.put('detail', -15.8, 2.6, 6, 2.8, .12, .12, 0x3b7fd6);
    } else {
        f.put('flat', 0, .17, 10, 28, .04, 15, 0x3f9a56);
        const ln = (x, z, sx, sz) => f.put('flat', x, .2, 10 + z, sx, .02, sz, P.white);
        ln(0, -7.3, 27, .15); ln(0, 7.3, 27, .15); ln(-13.4, 0, .15, 14.6); ln(13.4, 0, .15, 14.6); ln(0, 0, .15, 14.6);
        for (const s of [-1, 1]) {
            f.put('detail', s * 13.7, 1, 10, .1, 2, 3.2, 0xeeeeee);
            for (const z of [-1.6, 1.6]) f.put('cyl', s * 13.7, 1, 10 + z, .1, 2, .1, P.white);
        }
        for (const [x, z, sx, sz] of [[0, 2.3, 29, .08], [0, 17.7, 29, .08], [-14.5, 10, .08, 15.4], [14.5, 10, .08, 15.4]]) f.put('detail', x, 1.6, z, sx, .08, sz, 0x8a8f96);
        for (let k = 0; k < 4; k++) if (city.chance(.7)) city.car(...f.to(-12 + k * 8, 1.2), Math.PI / 2);
    }
    // the lift lobby: everyone's deliveries go to the ground floor
    const [lx, lz] = f.to(x0 - 2, z1 + 1.4);
    for (let n = 0; n < 6; n++) {
        const fl = 2 + Math.floor(hash(i, j, n) * 12), unit = 1 + Math.floor(hash(j, n, i) * 20);
        home(city, lx + (n % 3 - 1) * .6, lz, `Unit ${fl}-${String(unit).padStart(2, '0')}, Blok ${blok}, PPR Katak Jaya`, [i, j]);
    }
    city.lightSpots.push([lx, lz, 10, '255,240,210', .8]);
    void B;
}
