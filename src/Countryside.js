// West of the city: the E99 expressway out to the kampung, and the
// countryside it leads to. Modelled on how it looks in Malaysia:
//   Lebuhraya Katak (E99): a dual carriageway with a median barrier, guard
//   rails, tall lamps, green overhead signs (green = toll expressway) and a
//   toll plaza ("Plaza Tol Katak", pay with Touch 'n Hop).
//   Kampung Hijau: narrow winding roads with no markings, wooden houses on
//   stilts with zinc roofs, a warung, a kedai runcit, a surau, bus stops,
//   an oil palm estate, paddy fields, a rubber plantation and lots of trees.
//
// Built at load time into the city's own instanced batches (so it gets the
// same render-distance culling and streamed colliders), from the city's
// seeded RNG, so it's identical for every player.
import * as THREE from 'three/webgpu';
import { westEdgeY } from './CityTerrain.js';
import * as CANNON from 'cannon-es';
import { toonMaterial, PALETTE as P } from './ToonStyle.js';

export const LAND = { x0: -1010, x1: -338, z0: -338, z1: 290 };
export const HIGHWAY = { z: -30, x0: -338, x1: -880, half: 11, toll: -430, ramp: -425 }; // east of `ramp` the E99 climbs onto the city flyover (Elevated.js)
// Kampung roads: winding polylines, 5 m wide.
export const ROADS = [
    { name: 'Jalan Kampung Hijau', pts: [[-880, -290], [-884, -200], [-878, -120], [-880, -40], [-882, 40], [-876, 130], [-881, 250]] },
    { name: 'Jalan Sawit', pts: [[-878, -160], [-800, -172], [-720, -158], [-640, -170], [-560, -188], [-500, -214], [-468, -262], [-452, -310]] },
    { name: 'Jalan Sawah', pts: [[-882, 40], [-800, 46], [-720, 40], [-640, 34], [-598, 36], [-540, 48], [-480, 56], [-420, 72], [-392, 112], [-400, 170]] },
    { name: 'Jalan Getah', pts: [[-480, 56], [-470, 120], [-482, 190], [-470, 260]] },
    { name: 'Jalan Susur', pts: [[-598, -19], [-598, 36]] }, // highway slip road
];
const ROAD_W = 5;
// Footpaths (red laterite, no traffic): the track through the jungle to the cemetery.
export const PATHS = [
    { name: 'Jalan Kubur', pts: [[-882, -200], [-896, -204], [-912, -212], [-928, -214], [-942, -217], [-950, -219]] },
];
// The tanah perkuburan, in a clearing in the jungle west of the main road.
export const CEMETERY = { x: -950, z: -240, clear: 30 };

// ---- terrain ------------------------------------------------------------------
// Rolling hills, highest in the jungle and along the edges; flattened to 0
// along every road and path, across the paddy, around the village sheds and
// in the cemetery clearing, so everything built there sits on level ground.
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hills(x, z) {
    const n = .5 * Math.sin(x * .021 + 1.3) * Math.cos(z * .017 + .7) + .3 * Math.sin(x * .047 + z * .031 + 2.1) + .2 * Math.cos(x * .083 - z * .061 + .4) + .12 * Math.sin(x * .13 + z * .11);
    return Math.max(0, (n + .55) / 1.6);
}
export function heightAt(x, z) {
    if (x > LAND.x1 || x < LAND.x0 || z < LAND.z0 || z > LAND.z1) return 0;
    // The land rises to meet Bukit Katak where the city's hill reaches its west edge.
    const shoulder = x > LAND.x1 - 110 ? westEdgeY(z) * smooth(100, 3, LAND.x1 - x) : 0;
    if (x > LAND.x1 - 2) return shoulder;
    // taller to the west (the jungle) and along the north and south edges
    const amp = 4 + 12 * smooth(-860, -960, x) + 8 * smooth(-280, -330, z) + 6 * smooth(240, 285, z);
    let flat = smooth(9, 30, roadDist(x, z, true));
    flat *= smooth(30, 60, LAND.x1 - x);                                        // meets the city level
    if (x > -866 && x < -614 && z > 50 && z < 258) flat = 0;                   // paddy
    flat *= smooth(CEMETERY.clear, CEMETERY.clear + 18, Math.hypot(x - CEMETERY.x, z - CEMETERY.z));
    for (const [sx, sz] of [[-530, 74], [-700, -148], [-610, 76]]) flat *= smooth(12, 26, Math.hypot(x - sx, z - sz)); // warung, kedai, surau
    return hills(x, z) * amp * flat + shoulder;
}

export function areaAt(x, z) {
    if (x > LAND.x1) return null;
    if (Math.abs(x - CEMETERY.x) < 22 && Math.abs(z - CEMETERY.z) < 22) return 'cemetery';
    if (Math.abs(z - HIGHWAY.z) < HIGHWAY.half + 4 && x > HIGHWAY.x1 - 6) return 'highway';
    return 'kampung';
}

// Distance from (x, z) to the nearest kampung road (and the highway band).
function roadDist(x, z, withPaths = false) {
    let best = Infinity;
    for (const r of withPaths ? [...ROADS, ...PATHS] : ROADS) for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    if (x > HIGHWAY.x1 - 10) best = Math.min(best, Math.abs(z - HIGHWAY.z) - HIGHWAY.half);
    return best;
}

function roadDistTo(list, x, z) {
    let best = Infinity;
    for (const r of list) for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
}
const col2 = new THREE.Color();
const CITY_BLOCK_INNER = 38; // same as a city block: 44 minus the sidewalk ring

export function buildCountryside(city) {
    const B = city.batches, r = (a, b) => city.r(a, b), chance = (p) => city.chance(p), pick = (l) => city.pick(l);
    const used = []; // footprints already taken: [x, z, radius]
    const free = (x, z, rad) => roadDist(x, z) > rad + ROAD_W / 2 + 1 && used.every(([ux, uz, ur]) => Math.hypot(x - ux, z - uz) > rad + ur);
    city.kampungRoads = ROADS;

    // ---- ground and edges ------------------------------------------------------------
    const W = LAND.x1 - LAND.x0, D = LAND.z1 - LAND.z0, cx = (LAND.x0 + LAND.x1) / 2, cz = (LAND.z0 + LAND.z1) / 2;
    // Hills: one displaced grid for the eye, one cannon Heightfield for the feet
    // (same 4 m grid, so what you see is what you stand on).
    const ES = 4, NX = Math.round(W / ES), NZ = Math.round(D / ES);
    const geo = new THREE.PlaneGeometry(W, D, NX, NZ); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3), col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + cx, z = pos.getZ(i) + cz, h = heightAt(x, z);
        pos.setY(i, h);
        // greener and darker up the slopes; red earth along the footpath
        const path = roadDistTo(PATHS, x, z);
        col.setHex(0x7fbf5a).lerp(col2.setHex(0x4f8f3a), Math.min(1, h / 14));
        if (x < -905) col.lerp(col2.setHex(0x3f7a30), .5);
        if (path < 2.2) col.setHex(0xb5582e); else if (path < 3.4) col.lerp(col2.setHex(0x9a6a3a), .6);
        colors.set([col.r, col.g, col.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, toonMaterial({ vertexColors: true }));
    ground.position.set(cx, 0, cz); ground.receiveShadow = true; ground.name = 'Countryside hills';
    city.group.add(ground); city.groundMeshes.push(ground);
    const data = [];
    for (let i = 0; i <= NX; i++) { const row = []; for (let j = 0; j <= NZ; j++) row.push(heightAt(LAND.x0 + i * ES, LAND.z1 - j * ES)); data.push(row); }
    // Raycasts (the tongue, the camera, the cursor) march along the ray over
    // this height grid instead of testing all ~53,000 triangles: three.js's
    // default took ~10 ms per ray here, several rays a frame in the kampung.
    const gridH = (x, z) => {
        const fi = (x - LAND.x0) / ES, fj = (LAND.z1 - z) / ES;
        const i = Math.max(0, Math.min(NX - 1, Math.floor(fi))), j = Math.max(0, Math.min(NZ - 1, Math.floor(fj)));
        const u = Math.min(1, Math.max(0, fi - i)), v = Math.min(1, Math.max(0, fj - j));
        return (data[i][j] * (1 - u) + data[i + 1][j] * u) * (1 - v) + (data[i][j + 1] * (1 - u) + data[i + 1][j + 1] * u) * v;
    };
    let maxH = 0; for (const row of data) for (const h of row) maxH = Math.max(maxH, h);
    ground.raycast = function (raycaster, intersects) {
        const o = raycaster.ray.origin, d = raycaster.ray.direction;
        let t0 = raycaster.near, t1 = Math.min(raycaster.far, 3000);
        for (const [oa, da, lo, hi] of [[o.x, d.x, LAND.x0, LAND.x1], [o.z, d.z, LAND.z0, LAND.z1], [o.y, d.y, -60, maxH + .5]]) {
            if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) return; continue; }
            let a = (lo - oa) / da, b = (hi - oa) / da; if (a > b) [a, b] = [b, a];
            t0 = Math.max(t0, a); t1 = Math.min(t1, b);
            if (t0 > t1) return;
        }
        const above = t => o.y + d.y * t - gridH(o.x + d.x * t, o.z + d.z * t);
        let ta = t0;
        if (above(ta) < 0) return; // starting underground
        for (let t = t0 + 1; ; t += 1) {
            const tb = Math.min(t, t1);
            if (above(tb) <= 0) {
                let lo = ta, hi = tb;
                for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (above(m) > 0) lo = m; else hi = m; }
                const point = new THREE.Vector3().copy(d).multiplyScalar(hi).add(o), e = .5;
                const normal = new THREE.Vector3(gridH(point.x - e, point.z) - gridH(point.x + e, point.z), 2 * e, gridH(point.x, point.z - e) - gridH(point.x, point.z + e)).normalize();
                intersects.push({ distance: hi, point, object: this, face: { a: 0, b: 0, c: 0, normal, materialIndex: 0 }, faceIndex: 0 });
                return;
            }
            if (tb >= t1) return;
            ta = tb;
        }
    };
    const field = new CANNON.Body({ mass: 0, material: city.physics.groundMaterial, collisionFilterGroup: city.physics.FILTER_TERRAIN });
    field.addShape(new CANNON.Heightfield(data, { elementSize: ES }));
    field.quaternion.setFromEuler(-Math.PI / 2, 0, 0);   // cannon's heights point along local z
    field.position.set(LAND.x0, 0, LAND.z1);
    city.physics.world.addBody(field); city.alwaysBodies.push(field);
    city.boxBody(cx, -1.2, cz, W, 2, D, 0, true);        // a floor under it all, just in case
    const H = 80;
    city.boxBody(LAND.x0 - 2, H / 2 - 7, cz, 4, H, D + 8, 0, true);
    city.boxBody(cx, H / 2 - 7, LAND.z0 - 2, W + 8, H, 4, 0, true);
    city.boxBody(cx, H / 2 - 7, LAND.z1 + 2, W + 8, H, 4, 0, true);

    // ---- the expressway ------------------------------------------------------------------
    const Z = HIGHWAY.z, half = HIGHWAY.half, x1 = HIGHWAY.x1;
    const ASPHALT = 0x3b3d46, LINE = P.white, YELLOW = 0xffc83a, CONCRETE = 0xd7d3c8, STEEL = 0xa9b0b8;
    for (let x = HIGHWAY.ramp; x > x1; x -= 40) {
        const len = Math.min(40, x - x1), mx = x - len / 2;
        B.flat.add(mx, .03, Z, len + .2, .06, half * 2, ASPHALT);
        // lane dashes, yellow lines beside the median, white edge lines
        for (const s of [-1, 1]) {
            for (let d = 0; d < len - 2; d += 8) B.flat.add(x - d - 2.5, .07, Z + s * 3.8, 3.5, .02, .22, LINE);
            B.flat.add(mx, .07, Z + s * 1.6, len, .02, .2, YELLOW);
            B.flat.add(mx, .07, Z + s * (half - .7), len, .02, .25, LINE);
            // guard rail (posts + W-beam) with a gap for the slip road on the south side
            const gap = s > 0 && mx < -585 && mx > -611;
            if (!gap) {
                B.solid.add(mx, .62, Z + s * (half + .4), len, .32, .14, STEEL);
                city.boxBody(mx, .55, Z + s * (half + .4), len, 1.1, .3);
                for (let d = 0; d < len; d += 4) B.detail.add(x - d, .35, Z + s * (half + .5), .12, .7, .12, 0x80868e);
            }
        }
        // median: a concrete New Jersey barrier
        B.solid.add(mx, .5, Z, len, 1, .6, CONCRETE);
        B.detail.add(mx, 1.02, Z, len, .06, .3, 0xe8e4da);
        city.boxBody(mx, .5, Z, len, 1, .6);
    }
    // tall twin-arm lamps on the median
    for (let x = HIGHWAY.ramp - 45; x > x1 + 10; x -= 45) {
        B.cyl.add(x, 5, Z, .25, 10, .25, 0x80868e);
        for (const s of [-1, 1]) { B.detail.add(x, 10, Z + s * 1.6, .16, .16, 3.2, 0x80868e); B.ball.add(x, 9.85, Z + s * 3.1, .7, .28, .9, 0xfff3b0); }
    }
    // taper into the kampung road at the far end
    B.flat.add(x1 - 6, .03, Z, 14, .06, 10, ASPHALT);

    // Green overhead gantries (westbound sign faces the city, eastbound faces the kampung).
    const gantry = (x, side, text, sub) => {
        const zc = Z + side * (half / 2 + .2);
        for (const s of [-1, 1]) B.cyl.add(x, 3.6, zc + s * 6.2, .3, 7.2, .3, STEEL);
        B.detail.add(x, 7.1, zc, .4, .4, 12.8, STEEL);
        const f = city.frame(x, zc, side < 0 ? Math.PI / 2 : -Math.PI / 2);
        f.plane(city.atlas.sign(text, 0x1e7a3c, P.white, sub), 0, 6, .3, 8, 2);
        f.put('detail', 0, 6, 0, 8.3, 2.2, .2, 0x166030);
    };
    gantry(-470, 1, 'PUSAT BANDAR', 'Tol ahead · E99 naik ke bandar');
    gantry(-560, -1, 'KELUAR · KG HIJAU', 'Exit 9 · Jalan Sawah ↘');
    gantry(-850, 1, 'PUSAT BANDAR', 'Unfrog City · E99 →');

    // Toll plaza: a canopy over every lane, booths on islands, boom gates.
    const T = HIGHWAY.toll;
    B.solid.add(T, 6.4, Z, 12, .7, half * 2 + 6, P.white);
    B.detail.add(T, 6.05, Z, 12.2, .25, half * 2 + 6.2, 0xe8202a);
    for (const s of [-1, 1]) {
        const f = city.frame(T + s * 6.15, Z, s > 0 ? Math.PI / 2 : -Math.PI / 2);
        f.plane(city.atlas.sign('PLAZA TOL KATAK', 0x1e7a3c, P.white, "Touch 'n Hop · SmartTAG"), 0, 6.4, .05, 10, 2.4);
    }
    for (const zi of [-9.5, -5.6, -1.8, 1.8, 5.6, 9.5]) {
        city.boxBody(T, .35, Z + zi, 10, .7, 1.2);
        B.solid.add(T, .35, Z + zi, 10, .7, 1.2, 0xffd23f);        // island kerb
        B.solid.add(T + 1, 1.7, Z + zi, 2.4, 2.4, 1.1, 0xf6f0e4);  // booth
        B.detail.add(T + 1, 2.1, Z + zi + (zi > 0 ? -.56 : .56), 1.6, .8, .05, P.glass);
        for (const lx of [-4, 4]) B.cyl.add(T + lx, 3.2, Z + zi, .3, 6.4, .3, P.white);
        // boom gate arm (striped), angled up
        B.detail.add(T - 2.4, 1.6, Z + zi + (zi > 0 ? -1.9 : 1.9), .14, .14, 3.4, 0xe8202a, 0, .9);
    }

    // Jalan Lama: the old road into town at ground level, under the flyover ramp.
    {
        const pts = [[-424, -12], [-396, -11], [-370, -14], [-350, -24], [-336, -30]];
        for (let i = 1; i < pts.length; i++) {
            const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az);
            B.flat.add((ax + bx) / 2, .04, (az + bz) / 2, 8, .06, len + 3, 0x4a4b52, Math.atan2(bx - ax, bz - az));
        }
        const f = city.frame(-410, -4, -Math.PI / 2);
        f.put('cyl', 0, 1.2, 0, .12, 2.4, .12, 0x9aa1a9);
        f.plane(city.atlas.sign('JALAN LAMA', 0x2c4fa3, P.white, 'Bandar · bawah jejantas'), 0, 2.6, .1, 2.6, .65);
    }

    // ---- kampung roads -------------------------------------------------------------------
    for (const road of ROADS) {
        const pts = road.pts;
        for (let i = 1; i < pts.length; i++) {
            const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
            const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bx - ax, bz - az);
            B.flat.add((ax + bx) / 2, .04, (az + bz) / 2, ROAD_W, .06, len + ROAD_W * .6, 0x4a4b52, ry);
            // tar patches and the odd pothole
            for (let k = 0; k < len / 25; k++) {
                const t = r(.1, .9), px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
                B.flat.add(px + r(-1, 1), .08, pz + r(-1, 1), r(.8, 2), .02, r(.8, 2.2), chance(.3) ? 0x2a2b30 : 0x575862, ry);
            }
        }
        for (const [px, pz] of pts) B.flat.add(px, .045, pz, ROAD_W + 1, .06, ROAD_W + 1, 0x4a4b52); // smooth joints
    }

    // The red laterite track to the cemetery (no tar, no traffic).
    for (const path of PATHS) for (let i = 1; i < path.pts.length; i++) {
        const [ax, az] = path.pts[i - 1], [bx, bz] = path.pts[i], len = Math.hypot(bx - ax, bz - az);
        B.flat.add((ax + bx) / 2, .04, (az + bz) / 2, 2.8, .05, len + 1.5, 0xb5582e, Math.atan2(bx - ax, bz - az));
    }

    // ---- fields and plantations --------------------------------------------------------------
    // Paddy: flooded squares in rows, separated by earth bunds.
    for (let x = -856; x < -628; x += 14) for (let z = 62; z < 246; z += 12) {
        if (!free(x, z, 6)) continue;
        B.flat.add(x, .05, z, 13, .05, 11, chance(.3) ? 0x8fd16a : 0x7cc86a);
        for (let k = 0; k < 4; k++) B.flat.add(x, .09, z - 4 + k * 2.6, 12, .02, .5, 0x5fae3e); // rice rows
        B.flat.add(x, .1, z + 5.8, 13.5, .14, .6, 0x9c7b52);
        B.flat.add(x + 6.8, .1, z, .6, .14, 12, 0x9c7b52);
        used.push([x, z, 7]);
    }
    // A scarecrow and a dangau (paddy-field hut).
    B.cyl.add(-760, 1, 150, .12, 2, .12, P.wood); B.detail.add(-760, 1.7, 150, 1.6, .12, .12, P.wood); B.ball.add(-760, 2.2, 150, .5, .5, .5, 0xf3d9a4); B.cone.add(-760, 2.55, 150, 1, .35, 1, 0xd9a25f);
    const hut = city.frame(-700, 210, 0);
    for (const [px, pz] of [[-1.2, -1], [1.2, -1], [-1.2, 1], [1.2, 1]]) hut.put('cyl', px, 1.1, pz, .14, 2.2, .14, P.wood);
    hut.put('detail', 0, 1, 0, 2.8, .14, 2.4, P.wood);
    hut.put('cone', 0, 2.8, 0, 4, 1.4, 3.6, 0xa88c5a, Math.PI / 4);

    // Oil palm estate: neat rows of squat palms with heavy crowns.
    const oilPalm = (x, z, s) => {
        const y = heightAt(x, z);
        B.cyl.add(x, y + 1.6 * s, z, .8 * s, 3.2 * s, .8 * s, 0x7d6a4d);
        for (let k = 0; k < 9; k++) {
            const a = k / 9 * Math.PI * 2 + r(0, .3);
            B.detail.add(x + Math.cos(a) * 1.6 * s, y + 3.4 * s, z - Math.sin(a) * 1.6 * s, .7 * s, .14, 3.6 * s, k % 2 ? 0x3c8a35 : 0x2f7a2c, a + Math.PI / 2, -.45);
        }
        B.ball.add(x, y + 3.3 * s, z, 1.1 * s, .7 * s, 1.1 * s, 0xd2691e); // fruit bunches
    };
    for (let x = -836; x < -560; x += 9) for (let z = -300; z < -52; z += 9) {
        const px = x + ((z / 9) % 2 ? 4.5 : 0);
        if (!free(px, z, 3)) continue;
        oilPalm(px, z, r(.85, 1.05)); used.push([px, z, 3]);
    }
    // Rubber plantation: tall slim trunks in rows, each with a tapping cup.
    for (let x = -548; x < -406; x += 7) for (let z = 96; z < 272; z += 7) {
        if (!free(x, z, 2.5)) continue;
        const h = r(6, 8), y = heightAt(x, z);
        B.cyl.add(x, y + h / 2, z, .4, h, .4, 0x8b7d6b);
        B.ball.add(x, y + h + 1, z, r(3, 4), r(2.4, 3), r(3, 4), pick([0x4f9a3f, 0x5aa846, 0x468c38]));
        B.detail.add(x, y + 1.1, z + .24, .14, .1, .1, 0xffffff);
        used.push([x, z, 2.5]);
    }

    // ---- the cemetery, deep in the trees -------------------------------------------------------
    city.buildCemetery({ cx: CEMETERY.x, cz: CEMETERY.z, inner: CITY_BLOCK_INNER });
    used.push([CEMETERY.x, CEMETERY.z, 27]);
    // a weathered sign where the track leaves the road
    { const f = city.frame(-890, -197, Math.PI / 2); f.put('cyl', 0, 1, 0, .12, 2, .12, P.wood); f.plane(city.atlas.sign('TANAH PERKUBURAN', 0x2e5a3a, P.white, '← 200 m'), 0, 2.1, .08, 2.4, .6); }

    // ---- buildings --------------------------------------------------------------------------
    const houseColors = [0xb07a4f, 0x9c6a43, 0x8fd3c4, 0x9fc6ea, 0xf3e2a0, 0xe7c2a8, 0xc8e6b5];
    const zinc = [0x9aa3ab, 0x8a9199, 0xa86a3c, 0x7e4a2f, 0x5a7e9a];
    // A Malay house on stilts: raised body, zinc roof, front verandah and stairs.
    const kampungHouse = (x, z, ry, i) => {
        const f = city.frame(x, z, ry), wall = pick(houseColors), roof = pick(zinc), Wd = r(6.5, 8), Dp = r(5.5, 6.5), lift = 1.7;
        for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) f.put('cyl', sx * (Wd / 2 - .4), lift / 2, sz * (Dp / 2 - .4), .26, lift, .26, 0x6b4f35);
        f.solid(0, lift + 1.4, 0, Wd, 2.8, Dp, wall);
        f.roof(0, lift + 2.8, 0, Wd + 1.4, 2, Dp + 1.2, roof); // prism base sits on the walls
        f.put('detail', 0, lift + 1.5, Dp / 2 + .03, 1.1, 2, .06, 0x5a3d26);              // door
        for (const sx of [-1, 1]) f.put('detail', sx * Wd * .3, lift + 1.7, Dp / 2 + .03, 1.2, 1, .06, 0x2f2a2a); // windows
        f.solid(0, lift, Dp / 2 + 1.2, Wd * .8, .2, 2.4, 0x8b6a47);                         // verandah
        for (const sx of [-1, 1]) f.put('trim', sx * Wd * .4, lift + .5, Dp / 2 + 2.3, .1, .8, .1, P.white);
        f.put('trim', 0, lift + .9, Dp / 2 + 2.35, Wd * .8, .1, .08, P.white);
        // stairs down to the yard (concrete, often tiled)
        for (let s = 0; s < 4; s++) f.solid(-Wd * .25, .2 + s * .4, Dp / 2 + 2.6 + (3 - s) * .5, 1.4, .4, .5, 0xd9d0c3);
        // yard: a coconut palm, a banana plant, a parked kapchai
        if (chance(.7)) { const [px, pz] = f.to((chance(.5) ? -1 : 1) * (Wd / 2 + 3), r(-2, 3)); city.palm(px, pz, r(.75, 1)); }
        if (chance(.5)) city.banana(f, (chance(.5) ? -1 : 1) * (Wd / 2 + 2), Dp / 2 + 3, r(.9, 1.1));
        if (chance(.45)) { f.put('detail', Wd / 2 - .5, .55, Dp / 2 + 4.5, .35, .5, 1.5, pick([0xe8202a, 0x3d9bf5, 0x15131c])); f.put('detail', Wd / 2 - .5, .95, Dp / 2 + 4.3, .36, .14, .7, P.ink); }
        const [dx, dz] = f.to(-Wd * .25, Dp / 2 + 5);
        city.houses.push({ id: city.houses.length + 1, address: `No. ${i + 1}, Kampung Hijau`, door: { x: dx, z: dz }, block: [Math.round(x / 60), Math.round(z / 60)], kampung: true });
        used.push([x, z, Math.max(Wd, Dp) / 2 + 2.5]);
    };
    // Place houses along the village roads, facing the road.
    let n = 0;
    for (const road of ROADS.slice(1, 4)) {
        const pts = road.pts;
        for (let i = 1; i < pts.length; i++) {
            const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
            const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
            for (let d = 12; d < len - 8; d += r(18, 30)) {
                const side = chance(.5) ? 1 : -1, nx = -uz * side, nz = ux * side, off = ROAD_W / 2 + 10;
                const x = ax + ux * d + nx * off, z = az + uz * d + nz * off;
                if (x > LAND.x1 - 12 || x < LAND.x0 + 120 || z < LAND.z0 + 10 || z > LAND.z1 - 10) continue;
                if (!free(x, z, 7)) continue;
                kampungHouse(x, z, Math.atan2(-nx, -nz), n++);
            }
        }
    }

    // Warung Mak Jah (nasi lemak) and Kedai Runcit Ah Seng (bread, snacks): order pickups.
    const shed = (x, z, ry, name, sign, color, cuisine) => {
        const f = city.frame(x, z, ry);
        for (const [px, pz] of [[-4, -3], [4, -3], [-4, 3], [4, 3]]) f.put('cyl', px, 1.5, pz, .2, 3, .2, P.wood);
        f.roof(0, 3, 0, 10, 1.4, 8, pick(zinc)); // on top of the 3 m posts
        f.solid(0, 1.4, -2.6, 8, 2.8, 2, P.stucco);
        f.plane(city.atlas.sign(name, color, P.white, sign), 0, 2.2, -1.55, 6, 1.5);
        for (let k = 0; k < 4; k++) {
            const tx = -3 + (k % 2) * 6, tz = 1 + Math.floor(k / 2) * 2.4;
            f.put('cyl', tx, .4, tz, 1.1, .08, 1.1, pick([0xe8202a, 0x3d9bf5]));
            f.put('cyl', tx, .2, tz, .12, .4, .12, P.ink);
            for (const s of [-1, 1]) f.put('cyl', tx + s * .9, .22, tz, .4, .44, .4, pick([0xe8202a, 0x3d9bf5, 0x2ecc71]));
        }
        const [dx, dz] = f.to(0, 4.5);
        city.restaurants.push({ id: 9500 + city.restaurants.length, name: cuisine, address: `${name}, Kampung Hijau`, door: { x: dx, z: dz }, block: [Math.round(x / 60), Math.round(z / 60)], kampung: true });
        used.push([x, z, 7]);
    };
    shed(-530, 74, Math.PI, 'WARUNG MAK JAH', 'Nasi lemak · Teh tarik', 0x23b5a5, 'NASI LEMAK');
    shed(-700, -148, Math.PI, 'KEDAI RUNCIT AH SENG', 'Roti · Air · Barang runcit', 0xe8202a, 'ROTI');
    // Surau: white walls, a tiered green roof.
    {
        const f = city.frame(-610, 76, Math.PI);
        f.solid(0, 1.8, 0, 9, 3.6, 8, P.white);
        f.put('cone', 0, 4.6, 0, 12.6, 2, 11.4, 0x1f8a4c, Math.PI / 4);
        f.put('cone', 0, 6.2, 0, 7, 1.6, 7, 0x1f8a4c, Math.PI / 4);
        f.put('detail', 0, 1.3, 4.03, 1.6, 2.4, .06, 0x5a3d26);
        f.plane(city.atlas.sign('SURAU', 0x1f8a4c, P.white, 'Kampung Hijau'), 0, 3.15, 4.05, 3.2, .8);
        used.push([-610, 76, 8]);
    }
    // Bus stops (perhentian bas) on the main road.
    for (const [x, z] of [[-873, -100], [-873, 90]]) {
        const f = city.frame(x, z, -Math.PI / 2);
        for (const px of [-1.5, 1.5]) f.put('cyl', px, 1.2, -.6, .1, 2.4, .1, STEEL);
        f.put('detail', 0, 2.45, 0, 3.6, .1, 1.8, 0x3d9bf5);
        f.put('detail', 0, .5, -.5, 3, .1, .5, P.wood);
        f.plane(city.atlas.sign('BAS', 0x3d9bf5, P.white, 'Perhentian'), 1.6, 2.9, .3, 1.2, .5);
        used.push([x, z, 3]);
    }

    // ---- lots of trees ---------------------------------------------------------------------
    const jungle = [0x2f7a2c, 0x3c8a35, 0x4f9a3f, 0x26662a, 0x5aa846];
    const tree = (x, z, s) => {
        const h = 3 * s, y = heightAt(x, z) - .2;
        B.cyl.add(x, y + h / 2, z, .5 * s, h, .5 * s, 0x6b5640);
        B.ball.add(x, y + h + 1.6 * s, z, 4.2 * s, 3.4 * s, 4.2 * s, pick(jungle));
        if (chance(.5)) B.ball.add(x + .9 * s, y + h + 2.6 * s, z - .5 * s, 2.8 * s, 2.4 * s, 2.8 * s, pick(jungle));
    };
    const tualang = (x, z) => { // the odd emergent giant over the canopy
        const y = heightAt(x, z) - .2;
        B.cyl.add(x, y + 7, z, 1.2, 14, 1.2, 0xcfc6b8);
        B.ball.add(x, y + 15, z, 9, 4, 9, pick(jungle));
    };
    let trees = 0;
    for (let k = 0; k < 3400 && trees < 1050; k++) {
        const x = r(LAND.x0 + 4, LAND.x1 - 4), z = r(LAND.z0 + 4, LAND.z1 - 4);
        // dense jungle west of the main road and along the edges, scattered elsewhere
        const edge = x < -905 || z < LAND.z0 + 30 || z > LAND.z1 - 24 || (x > -420 && z < -60) || Math.hypot(x - CEMETERY.x, z - CEMETERY.z) < 70;
        if (!edge && !chance(.18)) continue;
        if (!free(x, z, 2.4)) continue;
        if (chance(.015)) tualang(x, z); else tree(x, z, r(.8, 1.4));
        used.push([x, z, 2]);
        trees++;
    }
    // A dense ring of jungle closing in round the cemetery clearing.
    for (let k = 0, placed = 0; k < 900 && placed < 170; k++) {
        const a = r(0, Math.PI * 2), d = r(27, 62), x = CEMETERY.x + Math.cos(a) * d, z = CEMETERY.z + Math.sin(a) * d;
        if (x < LAND.x0 + 3 || !free(x, z, 1.8)) continue;
        if (chance(.05)) tualang(x, z); else tree(x, z, r(.9, 1.5));
        used.push([x, z, 1.7]); placed++;
    }
    // Far hills behind the jungle.
    for (let k = 0; k < 7; k++) B.farBall.add(LAND.x0 - 90 - r(0, 120), -10, LAND.z0 + 40 + k * 95, r(180, 260), r(70, 120), r(130, 190), pick([0x6fbf5a, 0x5fae4a, 0x7cc86a]));

    return { houses: n };
}
