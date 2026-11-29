// High and low ground in the city (phase 2 of the city redesign).
//
// The city is still a grid, but blocks can sit on raised ground: Bukit Katak
// in the north-west rises in two terraces (3 m, then 6 m). Each block has one
// level; each road crossing takes a block level only when every block around
// it shares that level (otherwise the lowest one); road segments between two
// crossings at different heights become ramps. This is the usual "heights on
// the road graph's nodes, ramps on its edges" approach, kept discrete so the
// raised blocks are simple boxes with retaining walls.
//
// One block in the north-east, Taman Lembah, is dug out instead: a sunken
// park with terraces and a detention pond.
//
// Everything that stands on the city ground asks groundY(x, z).
import { CITY } from './CityGenerator.js';

const P = 60, HALF = 22, ROAD = 8;          // pitch, half block, half road (P - block) / 2

export const BUKIT = { top: 6, mid: 3, name: 'Bukit Katak' };
const LEVELS = new Map();
for (let i = -5; i <= -3; i++) {
    for (let j = -5; j <= -3; j++) LEVELS.set(i + ',' + j, BUKIT.top);
    LEVELS.set(i + ',-2', BUKIT.mid);
}
// The sunken park: its sidewalk ring stays at street level, the inside is dug out.
export const LEMBAH = { i: 3, j: -3, depth: 4, half: 19, name: 'Taman Lembah' };

export function blockLevel(i, j) { return LEVELS.get(i + ',' + j) || 0; }

// Crossing (kx, kz): indices into the road lines x = (minI - .5 + kx) * P.
const nodeCache = new Map();
export function nodeLevel(kx, kz) {
    const key = kx + ',' + kz;
    let v = nodeCache.get(key);
    if (v !== undefined) return v;
    const levels = [];
    for (const i of [CITY.minI + kx - 1, CITY.minI + kx]) for (const j of [CITY.minJ + kz - 1, CITY.minJ + kz]) {
        if (i < CITY.minI || i > CITY.maxI || j < CITY.minJ || j > CITY.maxJ) continue;
        levels.push(blockLevel(i, j));
    }
    v = levels.length && levels.every(l => l === levels[0]) ? levels[0] : Math.min(...levels);
    nodeCache.set(key, v);
    return v;
}
export const nodeX = k => (CITY.minI - .5 + k) * P;
export const nodeZ = k => (CITY.minJ - .5 + k) * P;
const NKX = () => CITY.maxI - CITY.minI + 1, NKZ = () => CITY.maxJ - CITY.minJ + 1;
const clampK = (k, n) => Math.max(0, Math.min(n, k));

// Height of the road surface at (x, z) (crossings flat, segments ramp between).
export function roadY(x, z) {
    const kx = clampK(Math.round(x / P + .5 - CITY.minI), NKX()), kz = clampK(Math.round(z / P + .5 - CITY.minJ), NKZ());
    const onX = Math.abs(x - nodeX(kx)) <= ROAD, onZ = Math.abs(z - nodeZ(kz)) <= ROAD;
    if (onX && onZ) return nodeLevel(kx, kz);
    if (onX) { // a north-south segment
        const k0 = clampK(Math.floor(z / P + .5 - CITY.minJ), NKZ() - 1), za = nodeZ(k0);
        const a = nodeLevel(kx, k0), b = nodeLevel(kx, k0 + 1);
        if (a === b) return a;
        const t = Math.max(0, Math.min(1, (z - za - ROAD) / (P - 2 * ROAD)));
        return a + (b - a) * t;
    }
    if (onZ) {
        const k0 = clampK(Math.floor(x / P + .5 - CITY.minI), NKX() - 1), xa = nodeX(k0);
        const a = nodeLevel(k0, kz), b = nodeLevel(k0 + 1, kz);
        if (a === b) return a;
        const t = Math.max(0, Math.min(1, (x - xa - ROAD) / (P - 2 * ROAD)));
        return a + (b - a) * t;
    }
    return 0;
}

// Height of the city ground (sidewalk base / road surface) at (x, z).
export function groundY(x, z) {
    if (x < -CITY.edge || x > CITY.edge || z < -CITY.edge || z > CITY.shoreZ) return 0;
    const i = Math.round(x / P), j = Math.round(z / P);
    if (i >= CITY.minI && i <= CITY.maxI && j >= CITY.minJ && j <= CITY.maxJ
        && Math.abs(x - i * P) <= HALF && Math.abs(z - j * P) <= HALF) {
        if (i === LEMBAH.i && j === LEMBAH.j && Math.abs(x - i * P) < LEMBAH.half && Math.abs(z - j * P) < LEMBAH.half) return -LEMBAH.depth;
        return blockLevel(i, j);
    }
    if (inRiver(x, z)) return RIVER.bed;
    return roadY(x, z);
}

// The slope of the road along a direction (rise per metre), for pitching cars.
export function slopeAlong(x, z, fx, fz) {
    return (roadY(x + fx, z + fz) - roadY(x - fx, z - fz)) / 2;
}

// The ground level just inside the city's west edge, for blending the
// countryside hills up to meet Bukit Katak.
export function westEdgeY(z) { return groundY(-CITY.edge + .5, z); }

export function isHilly(x, z) { return groundY(x, z) !== 0; }

// Sungai Katak (phase 3): a concrete-banked river where the north-south road
// at x = 90 used to be. It comes out of a culvert in the north wall, runs
// under a bridge at every crossing, under the promenade and across the
// beach into the sea. Its level rises in a long storm (Flood.js).
export const RIVER = { x: 90, half: 8, z0: -338, z1: 342, bed: -3.5, base: -1.3, level: -1.3, name: 'Sungai Katak' };
// Bridges: every east-west road crossing, and the promenade (z 278..292).
export function onBridge(z) {
    if (z > 278 - .01 && z < CITY.shoreZ) return true;
    const k = Math.round(z / P + .5 - CITY.minJ), nz = nodeZ(k);
    return k >= 0 && k <= CITY.maxJ - CITY.minJ + 1 && Math.abs(z - nz) <= ROAD;
}
export function inRiver(x, z) {
    return Math.abs(x - RIVER.x) < RIVER.half && z > RIVER.z0 && z < RIVER.z1 && !onBridge(z);
}
// Where there is water you can swim in, its surface height (or null).
export function waterSurfaceAt(x, z) {
    if (Math.abs(x - RIVER.x) < RIVER.half && z > RIVER.z0 && z < RIVER.z1) return z > 282 ? Math.max(RIVER.level, CITY.waterY) : RIVER.level;
    if (z > CITY.beachEndZ) return CITY.waterY;
    return null;
}
