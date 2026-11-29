// Procedural frog city: a seeded grid of streets, districts and detailed
// buildings, drawn with a handful of instanced toon batches.
//
// Layout (top view, +z is south / the sea):
//   blocks i = -5..5 (x), j = -5..4 (z), 60 units apart, roads between them.
//   (0,0) is the spawn plaza. Downtown rings the plaza, then midtown, then
//   houses. Row j = 4 is the seaside quarter; south of it lie the promenade,
//   beach and open sea with wind turbines.
import * as THREE from 'three/webgpu';
import { texture, positionWorld, uniform, vec2, smoothstep, float } from 'three/tsl';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
    PALETTE as P, toonMaterial, checkerTexture, cloudTexture, SignAtlas
} from './ToonStyle.js';
import { buildCountryside, areaAt } from './Countryside.js';
import { buildElevated } from './Elevated.js';
import { blockLevel, nodeLevel, nodeX, nodeZ, roadY, groundY, LEMBAH, RIVER, inRiver, landmarkAt } from './CityTerrain.js';
import { buildLandmark } from './Landmarks.js';

export const CITY = {
    seed: 20261128,
    pitch: 60,
    block: 44,          // block incl. sidewalk ring
    sidewalk: 3,
    minI: -5, maxI: 5,
    minJ: -5, maxJ: 4,
    edge: 338,          // outer x / north edge of land
    shoreZ: 292,        // promenade ends, sand begins
    beachEndZ: 318,     // sand ends, slope into the sea
    waterY: -0.8,
    colliderCell: 30,
};

const AVENUES = ['Lily', 'Reed', 'Pond', 'Moss', 'Cattail', 'Fern', 'Willow', 'Puddle', 'Tadpole', 'Clover', 'Hopper', 'Dragonfly'];
const STREETS = ['Croak', 'Ribbit', 'Splash', 'Lotus', 'Marsh', 'Bayou', 'Drizzle', 'Mudlark', 'Pebble', 'Bubble', 'Canal'];
const RESTAURANTS = [
    ['PIZZA', P.tomato], ['RAMEN', P.coral], ['TACOS', P.sun], ['BURGER', P.mustard], ['SUSHI', P.teal],
    ['BAKERY', P.pink], ['BOBA', P.lilac], ['CURRY', P.terracotta], ['DONUTS', P.pink], ['NOODLES', P.cobalt],
    ['KEBAB', P.tomato], ['SALAD', P.leaf], ['WAFFLES', P.mustard], ['FLY FRY', P.grape], ['NASI LEMAK', P.teal],
    ['ROTI', P.sun], ['SATAY', P.coral], ['GELATO', P.mint], ['BBQ', P.terracotta], ['DIM SUM', P.cobalt],
];
const SHOPS = [['MART', P.sky], ['BOOKS', P.grape], ['FLOWERS', P.pink], ['SKATE', P.sun], ['RECORDS', P.navy], ['LAUNDRY', P.mint], ['ARCADE', P.lilac], ['GYM', P.tomato]];
const HOUSE_COLORS = [P.cream, P.salmon, P.mint, P.lilac, P.sun, 0xa9d8ff, 0xffc7a8, 0xd7f0a6, P.stucco, 0xffb3c9];
const ROOF_COLORS = [P.terracotta, P.cobalt, P.grape, P.teal, P.tomato, P.navy, 0x8a5a44];
const TOWER_COLORS = [P.stucco, P.cream, P.salmon, 0xa9d8ff, P.mint, P.lilac, 0xffd9a0, 0xe7e1ff, P.sun];
const CAR_COLORS = [P.tomato, P.sun, P.sky, P.teal, P.pink, P.white, P.grape, P.mint, P.mustard, P.cobalt];
const DOOR_COLORS = [P.tomato, P.cobalt, P.teal, P.sun, P.grape, P.forest, P.pink];

function mulberry32(seed) {
    return () => {
        seed |= 0; seed = seed + 0x6D2B79F5 | 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

function prismGeometry() {
    // Unit gable: base 1x1 at y=0, ridge along x at y=1.
    const v = [[-.5, 0, -.5], [.5, 0, -.5], [.5, 0, .5], [-.5, 0, .5], [-.5, 1, 0], [.5, 1, 0]];
    const faces = [[0, 2, 1], [0, 3, 2], [0, 4, 5], [0, 5, 1], [3, 2, 5], [3, 5, 4], [0, 3, 4], [1, 5, 2]];
    const pos = [];
    for (const f of faces) for (const i of f) pos.push(...v[i]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
}

function prismShape(w, h, d) {
    const verts = [[-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, 0, d / 2], [-w / 2, 0, d / 2], [-w / 2, h, 0], [w / 2, h, 0]]
        .map(([x, y, z]) => new CANNON.Vec3(x, y, z));
    return new CANNON.ConvexPolyhedron({ vertices: verts, faces: [[0, 1, 2, 3], [0, 4, 5, 1], [3, 2, 5, 4], [0, 3, 4], [1, 5, 2]] });
}

const _o = new THREE.Object3D();
_o.rotation.order = 'YXZ';
const _c = new THREE.Color();

// Instances are bucketed into square chunks so frustum and shadow-camera
// culling skip most of the city each frame.
// Bigger chunks = fewer draw calls (WebGPU's per-draw CPU cost is the
// bottleneck here, not triangles).
export const CHUNK = 96; // culling cell: small enough that what's drawn ends near the fog
// Cheap position hash in [0, 1) (keeps the seeded RNG sequence untouched).
function cityHash(x, y, z) {
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    return h - Math.floor(h);
}

// World area covered by the baked night light map.
const LIGHT_X0 = -360, LIGHT_X1 = 360, LIGHT_Z0 = -360, LIGHT_Z1 = 320;

class Batch {
    constructor(name, geometry, { castShadow = true, solid = false, single = false } = {}) {
        this.name = name; this.geometry = geometry; this.castShadow = castShadow; this.solid = solid; this.single = single;
        this.chunks = new Map();
    }
    add(x, y, z, sx, sy, sz, color, ry = 0, rx = 0, rz = 0, order = 'XYZ') {
        _o.position.set(x, y + Batch.yOff, z); _o.rotation.set(rx, ry, rz, order); _o.scale.set(sx, sy, sz); _o.updateMatrix();
        // Very long pieces (sea walls, promenade, rails) span many chunks:
        // keep them in an always-drawn bucket so distance culling can't drop them.
        const key = this.single || Math.max(sx, sz) > CHUNK * .9 ? 'big' : Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);
        let chunk = this.chunks.get(key);
        if (!chunk) this.chunks.set(key, chunk = { matrices: [], colors: [] });
        chunk.matrices.push(_o.matrix.clone()); chunk.colors.push(color);
    }
    get count() { let n = 0; for (const c of this.chunks.values()) n += c.matrices.length; return n; }
    build(material) {
        const meshes = [];
        for (const [key, chunk] of this.chunks) {
            const mesh = new THREE.InstancedMesh(this.geometry, material, chunk.matrices.length);
            mesh.name = `City ${this.name} ${key}`;
            for (let i = 0; i < chunk.matrices.length; i++) {
                mesh.setMatrixAt(i, chunk.matrices[i]);
                mesh.setColorAt(i, _c.setHex(chunk.colors[i]));
            }
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            mesh.castShadow = this.castShadow; mesh.receiveShadow = true;
            mesh.computeBoundingSphere(); mesh.computeBoundingBox?.();
            mesh.userData.citySolid = this.solid;
            mesh.userData.batch = this.name;
            if (key === 'big') mesh.userData.chunk = null;
            else {
                const [kx, kz] = key.split(',').map(Number);
                mesh.userData.chunk = { x: (kx + .5) * CHUNK, z: (kz + .5) * CHUNK };
            }
            meshes.push(mesh);
        }
        this.chunks.clear();
        return meshes;
    }
}
Batch.yOff = 0; // ground level of the block being built (CityTerrain.js)

// A ramp: a wedge rising from y 0 at local z -.5 to y 1 at z +.5.
function wedgeGeometry() {
    const A = [-.5, 0, -.5], B = [.5, 0, -.5], C = [.5, 0, .5], D = [-.5, 0, .5], E = [-.5, 1, .5], F = [.5, 1, .5];
    const tris = [A, F, B, A, E, F, D, C, F, D, F, E, A, B, C, A, C, D, A, D, E, B, F, C];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
    g.computeVertexNormals();
    return g;
}
const HILL_WALL = 0xcfc6b2, HILL_COPING = 0xe9e2d0, HILL_RAIL = 0xf2efe6, MOSS = 0x6f9a4a;

export class CityGenerator {
    constructor(world) {
        this.world = world;
        this.physics = world.physics;
        this.rng = mulberry32(CITY.seed);
        this.group = new THREE.Group();
        this.group.name = 'Frog City';
        this.batches = {
            solid: new Batch('solid', new THREE.BoxGeometry(1, 1, 1), { solid: true }),
            roof: new Batch('roof', prismGeometry(), { solid: true }),
            wedge: new Batch('wedge', wedgeGeometry(), { solid: true }),
            // Landmarks tall enough to be skyline: drawn at any distance (not chunk-culled).
            landmark: new Batch('landmark', new THREE.BoxGeometry(1, 1, 1), { solid: true, single: true }),
            lcyl: new Batch('lcyl', new THREE.CylinderGeometry(.5, .5, 1, 8), { solid: true, single: true }),
            lcone: new Batch('lcone', new THREE.ConeGeometry(.5, 1, 8), { single: true }),
            detail: new Batch('detail', new THREE.BoxGeometry(1, 1, 1)),
            trim: new Batch('trim', new THREE.BoxGeometry(1, 1, 1), { castShadow: false }),
            flat: new Batch('flat', new THREE.BoxGeometry(1, 1, 1), { castShadow: false }),
            cyl: new Batch('cyl', new THREE.CylinderGeometry(.5, .5, 1, 8)),
            ball: new Batch('ball', new THREE.IcosahedronGeometry(.5, 0)),
            cone: new Batch('cone', new THREE.ConeGeometry(.5, 1, 7)),
            // Lit windows at night (unlit material, faded in by EnvironmentCycle).
            // One opaque mesh = one draw call (no blending, no sorting).
            glow: new Batch('glow', new THREE.BoxGeometry(1, 1, 1), { castShadow: false, single: true }),
            // Distant skyline/hills: always drawn, never fogged, no collision.
            farBox: new Batch('farBox', new THREE.BoxGeometry(1, 1, 1), { castShadow: false, single: true }),
            farBall: new Batch('farBall', new THREE.IcosahedronGeometry(.5, 1), { castShadow: false, single: true }),
        };
        this.chunkMeshes = [];
        this.canopyMeshes = [];
        this.parkedCars = [];
        this.colliders = [];        // streamed static bodies {body, cell}
        this.alwaysBodies = [];
        this.cells = new Map();
        this.activeCells = new Set();
        this.atlas = new SignAtlas();
        this.atlas2 = new SignAtlas();   // landmarks and the river (the first one is full)
        this.landQuads = [];
        this.signQuads = [];
        this.decalQuads = [];
        this.animated = [];
        this.houses = [];
        this.frangipanis = [];
        this.restaurants = [];
        this.shops = [];
        this.scooterSpawns = [];
        this.lampSpots = [];          // [x, z] of every street lamp
        this.lightSpots = [];         // [x, z, radius, css colour, strength] baked into the night light map
        this.litMaterials = [];       // materials that receive the baked night light
        this.nightLight = uniform(0); // 0 day .. 1 night (EnvironmentCycle)
        this.cloudSprites = [];
        this.cloudMaterials = [];
        this.glowMaterial = null;     // lit windows
        this.lampBulbMaterial = null;
        this.solidMeshes = [];
        this.groundMeshes = [];
        this.restaurantIndex = 0;
        this.shopIndex = 0;
        this.yOff = 0;               // ground level of the block being built
    }

    r(min = 0, max = 1) { return min + (max - min) * this.rng(); }
    ri(min, max) { return Math.floor(this.r(min, max + 1)); }
    pick(list) { return list[Math.floor(this.rng() * list.length)]; }
    chance(p) { return this.rng() < p; }

    // --- colliders -------------------------------------------------------
    body(shape, x, y, z, ry = 0, always = false) {
        const body = new CANNON.Body({ mass: 0, material: this.physics.groundMaterial, collisionFilterGroup: this.physics.FILTER_TERRAIN });
        body.addShape(shape);
        body.position.set(x, y + this.yOff, z);
        if (ry) body.quaternion.setFromEuler(0, ry, 0);
        this.stream(body);
        return body;
    }
    // Register a static body with the collider streaming: in every cell its
    // bounding box overlaps, so it's in the solver whenever anything that moves
    // is near any part of it. Only the huge pieces (ground slabs, the river bed,
    // the boundary walls, the hills) stay in the world all the time.
    // (`always` used to mean "never stream": 1100 bodies, half of them far
    // away, cost ~4 ms a frame in cannon's per-body bookkeeping.)
    stream(body) {
        body.aabbNeedsUpdate = true; body.updateAABB();
        const lo = body.aabb.lowerBound, hi = body.aabb.upperBound, C = CITY.colliderCell;
        if (hi.x - lo.x > 240 || hi.z - lo.z > 240 || body.shapes.some(s => s.type === CANNON.Shape.types.HEIGHTFIELD)) {
            this.physics.world.addBody(body); this.alwaysBodies.push(body); return;
        }
        for (let cx = Math.floor(lo.x / C); cx <= Math.floor(hi.x / C); cx++) for (let cz = Math.floor(lo.z / C); cz <= Math.floor(hi.z / C); cz++) {
            const key = cx + ',' + cz;
            if (!this.cells.has(key)) this.cells.set(key, []);
            this.cells.get(key).push(body);
        }
    }
    boxBody(x, y, z, sx, sy, sz, ry = 0, always = false) {
        return this.body(new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)), x, y, z, ry, always);
    }
    cellKey(x, z) { return Math.floor(x / CITY.colliderCell) + ',' + Math.floor(z / CITY.colliderCell); }

    // Keep only static bodies near the frog / ball / scooters in the solver.
    updateStreaming(points) {
        const need = new Set();
        for (const p of points) {
            if (!p) continue;
            const cx = Math.floor(p.x / CITY.colliderCell), cz = Math.floor(p.z / CITY.colliderCell);
            for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) need.add((cx + dx) + ',' + (cz + dz));
        }
        // A body can sit in several cells: count how many active cells hold it.
        const refs = this.bodyRefs ||= new Map(), world = this.physics.world;
        for (const key of this.activeCells) if (!need.has(key)) {
            for (const b of this.cells.get(key) || []) {
                const n = (refs.get(b) || 1) - 1;
                if (n > 0) refs.set(b, n); else { refs.delete(b); world.removeBody(b); }
            }
            this.activeCells.delete(key);
        }
        for (const key of need) if (!this.activeCells.has(key)) {
            for (const b of this.cells.get(key) || []) {
                const n = (refs.get(b) || 0) + 1;
                refs.set(b, n);
                if (n === 1) world.addBody(b);
            }
            this.activeCells.add(key);
        }
    }

    // --- local frames ----------------------------------------------------
    // A frame places parts relative to a building whose front faces local +z.
    frame(cx, cz, ry) {
        const c = Math.cos(ry), s = Math.sin(ry), self = this;
        const to = (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c];
        return {
            to,
            put(batch, lx, ly, lz, sx, sy, sz, color, lry = 0, lrx = 0) {
                const [x, z] = to(lx, lz); self.batches[batch].add(x, ly, z, sx, sy, sz, color, ry + lry, lrx);
            },
            solid(lx, ly, lz, sx, sy, sz, color) {
                const [x, z] = to(lx, lz); self.batches.solid.add(x, ly, z, sx, sy, sz, color, ry);
                self.boxBody(x, ly, z, sx, sy, sz, ry);
            },
            roof(lx, ly, lz, sx, sy, sz, color) {
                const [x, z] = to(lx, lz); self.batches.roof.add(x, ly, z, sx, sy, sz, color, ry);
                self.body(prismShape(sx, sy, sz), x, ly, z, ry);
            },
            // A lit pane in front of a window; only some windows are lit
            // (chosen by position, so the city's random layout is untouched).
            glow(lx, ly, lz, sx, sy, sz, lry = 0, chance = .55) {
                const [x, z] = to(lx, lz);
                const h = cityHash(x, ly, z);
                if (h > chance) return;
                const k = cityHash(z, x, ly);
                self.batches.glow.add(x, ly, z, sx, sy, sz, chance >= 1 ? 0xffe2a0 : k < .6 ? 0xffd27a : k < .85 ? 0xfff0c8 : 0x8fd0ff, ry + lry);
            },
            plane(rect, lx, ly, lz, w, h, lry = 0, decal = false) {
                const [x, z] = to(lx, lz);
                self.quad(rect, x, ly, z, w, h, ry + lry, decal);
            },
        };
    }

    // A sign from the second atlas (atlas2).
    lquad(rect, x, y, z, w, h, ry = 0) { this.quad(rect, x, y, z, w, h, ry, false, this.landQuads); }

    // Queue a vertical textured quad (facing local +z after rotating by ry).
    quad(rect, x, y, z, w, h, ry = 0, decal = false, into = null) {
        if (!rect) return;
        const list = into || (decal ? this.decalQuads : this.signQuads);
        const c = Math.cos(ry), s = Math.sin(ry);
        const corner = (u, v) => [x + u * c, y + v + this.yOff, z - u * s];
        list.push({ p: [corner(-w / 2, -h / 2), corner(w / 2, -h / 2), corner(w / 2, h / 2), corner(-w / 2, h / 2)], n: [s, 0, c], rect });
    }

    buildQuads(list, material, name) {
        if (!list.length) return;
        const pos = [], nor = [], uv = [], idx = [];
        list.forEach((q, i) => {
            for (const p of q.p) pos.push(...p);
            for (let k = 0; k < 4; k++) nor.push(...q.n);
            const { u0, u1, v0, v1 } = q.rect;
            uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
            const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, material);
        mesh.name = name; mesh.receiveShadow = true;
        this.group.add(mesh);
    }

    graffitiColors(text) {
        let h = 0; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        const a = [P.pink, P.sun, P.mint, P.lilac], b = [P.sky, P.coral, P.grape, P.teal];
        return [a[h % a.length], P.white, b[(h >>> 3) % b.length]];
    }

    // --- whole city ------------------------------------------------------
    build() {
        this.buildGround();
        for (let i = CITY.minI; i <= CITY.maxI; i++) {
            for (let j = CITY.minJ; j <= CITY.maxJ; j++) this.buildBlock(i, j);
        }
        this.buildRoads();
        this.buildSeaside();
        this.buildRiver();
        this.buildBackdrop();
        // West of the wall: the E99 expressway and Kampung Hijau (Countryside.js).
        this.countryside = buildCountryside(this);
        this.areaAt = areaAt;
        // Up in the air: the elevated E99 through town and the LRT (Elevated.js).
        buildElevated(this);
        this.buildSky();

        this.buildQuads(this.signQuads, toonMaterial({ map: this.atlas.texture }), 'City signs');
        this.buildQuads(this.landQuads, toonMaterial({ map: this.atlas2.texture }), 'Landmark signs');
        this.buildQuads(this.decalQuads, toonMaterial({ map: this.atlas.texture, transparent: true, alphaTest: .4, depthWrite: true }), 'City graffiti');
        const material = this.lit(toonMaterial());
        const farMaterial = toonMaterial(); farMaterial.fog = false;
        this.stats = {};
        // Lit windows: opaque and unlit; EnvironmentCycle fades its colour in.
        this.glowMaterial = new THREE.MeshBasicNodeMaterial({ color: 0x000000 });
        this.glowMaterial.visible = false;
        this.buildLampLights();
        this.applyNightLight();
        for (const [name, batch] of Object.entries(this.batches)) {
            this.stats[name] = batch.count;
            const far = name.startsWith('far');
            for (const mesh of batch.build(name === 'glow' ? this.glowMaterial : far ? farMaterial : material)) {
                this.group.add(mesh);
                if (name === 'glow') mesh.raycast = () => {}; // never a camera/tongue target
                if (batch.solid) this.solidMeshes.push(mesh);
                if (name === 'ball') this.canopyMeshes.push(mesh); // tree tops: swing anchors
                if (!far) this.chunkMeshes.push(mesh);
            }
        }
        this.world.scene.add(this.group);
        return this;
    }

    // Night lighting for street lamps: a warm pool on the ground and a lit
    // bulb, both faded in by EnvironmentCycle.
    buildLampLights() {
        const n = this.lampSpots.length;
        if (!n) return;
        this.lampBulbMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xfff6d0 });
        this.lampBulbMaterial.visible = false;
        const bulbs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.5, 1), this.lampBulbMaterial, n);
        this.lampSpots.forEach(([x, z, y = 0], i) => {
            _o.position.set(x, 5.05 + y, z); _o.rotation.set(0, 0, 0); _o.scale.set(.76, .6, .76); _o.updateMatrix();
            bulbs.setMatrixAt(i, _o.matrix);
        });
        bulbs.instanceMatrix.needsUpdate = true; bulbs.castShadow = false; bulbs.receiveShadow = false;
        bulbs.raycast = () => {}; bulbs.computeBoundingSphere(); bulbs.name = 'Lamp bulbs';
        this.group.add(bulbs);
    }

    // Mark a material as receiving the baked night light (see applyNightLight).
    lit(material) { this.litMaterials.push(material); return material; }

    // Baked night lighting (the cheap way games light cities): every street
    // lamp and shopfront is painted once into a top-down light map. City
    // materials add it as emissive, by world XZ, fading out with height.
    // One texture lookup per pixel: no light loops, no transparent pools.
    applyNightLight() {
        if (typeof document === 'undefined') return;
        const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
        const g = c.getContext('2d');
        g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
        g.globalCompositeOperation = 'lighter';
        const sx = S / (LIGHT_X1 - LIGHT_X0), sz = S / (LIGHT_Z1 - LIGHT_Z0);
        for (const [x, z, r, rgb, k] of this.lightSpots) {
            const px = (x - LIGHT_X0) * sx, pz = (z - LIGHT_Z0) * sz, pr = r * sx;
            const grad = g.createRadialGradient(px, pz, 0, px, pz, pr);
            grad.addColorStop(0, `rgba(${rgb},${.85 * k})`); grad.addColorStop(.45, `rgba(${rgb},${.4 * k})`); grad.addColorStop(1, `rgba(${rgb},0)`);
            g.fillStyle = grad; g.fillRect(px - pr, pz - pr, pr * 2, pr * 2);
        }
        // A tiny CPU copy (128x128 brightness) so gameplay can ask "how lit is
        // this spot of road?" (drivers see you better under a streetlamp).
        const L = 128, small = document.createElement('canvas'); small.width = small.height = L;
        const sg = small.getContext('2d', { willReadFrequently: true });
        sg.drawImage(c, 0, 0, L, L);
        const px = sg.getImageData(0, 0, L, L).data;
        this.lightLum = new Float32Array(L * L);
        for (let i = 0; i < L * L; i++) this.lightLum[i] = Math.min(1, (px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11) / 170);
        const map = new THREE.CanvasTexture(c);
        map.flipY = false; map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
        this.lightMap = map;
        const uv = vec2(positionWorld.x.sub(LIGHT_X0).div(LIGHT_X1 - LIGHT_X0), positionWorld.z.sub(LIGHT_Z0).div(LIGHT_Z1 - LIGHT_Z0));
        // Ground height under each point (Bukit Katak, Taman Lembah), baked the same way.
        const HS = 256, hc = document.createElement('canvas'); hc.width = hc.height = HS;
        const hg = hc.getContext('2d'), img = hg.createImageData(HS, HS);
        for (let v = 0; v < HS; v++) for (let u = 0; u < HS; u++) {
            const gx = LIGHT_X0 + (u + .5) / HS * (LIGHT_X1 - LIGHT_X0), gz = LIGHT_Z0 + (v + .5) / HS * (LIGHT_Z1 - LIGHT_Z0);
            const val = Math.max(0, Math.min(255, Math.round((groundY(gx, gz) + 8) / 16 * 255))), k = (v * HS + u) * 4;
            img.data[k] = img.data[k + 1] = img.data[k + 2] = val; img.data[k + 3] = 255;
        }
        hg.putImageData(img, 0, 0);
        const hmap = new THREE.CanvasTexture(hc); hmap.flipY = false; hmap.wrapS = hmap.wrapT = THREE.ClampToEdgeWrapping;
        const base = texture(hmap, uv).r.mul(16).sub(8);
        const height = float(1).sub(smoothstep(.4, 5.5, positionWorld.y.sub(base))); // ground and the bottom of walls
        const glow = texture(map, uv).rgb.mul(height).mul(this.nightLight).mul(1.35);
        for (const m of this.litMaterials) m.emissiveNode = glow;
    }

    // Street lighting at a world XZ point, 0 (dark) .. 1 (right under a lamp).
    lightAt(x, z) {
        if (!this.lightLum) return 0;
        const L = 128, u = (x - LIGHT_X0) / (LIGHT_X1 - LIGHT_X0), v = (z - LIGHT_Z0) / (LIGHT_Z1 - LIGHT_Z0);
        if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
        return this.lightLum[Math.floor(v * L) * L + Math.floor(u * L)];
    }

    buildGround() {
        const land = this.lit(toonMaterial({ color: P.asphalt }));
        const w = CITY.edge * 2, d = CITY.shoreZ + CITY.edge;
        // The ground slab, cut around the sunken park (Taman Lembah).
        const hx = LEMBAH.i * CITY.pitch, hz = LEMBAH.j * CITY.pitch, LH = LEMBAH.half;
        const X0 = -CITY.edge, X1 = CITY.edge, Z0 = -CITY.edge, Z1 = CITY.shoreZ;
        // ... and along Sungai Katak.
        const RX0 = RIVER.x - RIVER.half, RX1 = RIVER.x + RIVER.half;
        const cut = (r, a0, a1, b0, b1) => {
            const [x0, x1, z0, z1] = r;
            if (a1 <= x0 || a0 >= x1 || b1 <= z0 || b0 >= z1) return [r];
            const out = [], cx0 = Math.max(x0, a0), cx1 = Math.min(x1, a1);
            if (a0 > x0) out.push([x0, a0, z0, z1]);
            if (a1 < x1) out.push([a1, x1, z0, z1]);
            if (b0 > z0) out.push([cx0, cx1, z0, b0]);
            if (b1 < z1) out.push([cx0, cx1, b1, z1]);
            return out;
        };
        let pieces = [[X0, X1, Z0, Z1]];
        for (const h of [[hx - LH, hx + LH, hz - LH, hz + LH], [RX0, RX1, Z0, Z1]]) pieces = pieces.flatMap(r => cut(r, ...h));
        for (const [x0, x1, z0, z1, y = -1, name = 'City ground'] of [
            ...pieces,
            [hx - LH, hx + LH, hz - LH, hz + LH, -LEMBAH.depth - 1, 'Taman Lembah floor'],
        ]) {
            const gw = x1 - x0, gd = z1 - z0;
            const ground = new THREE.Mesh(new THREE.BoxGeometry(gw, 2, gd), land);
            ground.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
            ground.receiveShadow = true; ground.name = name;
            this.group.add(ground); this.groundMeshes.push(ground);
            this.boxBody(ground.position.x, y, ground.position.z, gw, 2, gd, 0, true);
        }

        // Beach and the slope down to the sea floor.
        // (both cut where the river runs out to sea)
        const sandMat = toonMaterial({ color: P.sand }), slopeMat = toonMaterial({ color: 0xe9c98a });
        const slopeLen = 24, drop = 6, angle = Math.atan2(drop, slopeLen), len = Math.hypot(drop, slopeLen);
        for (const [x0, x1] of [[X0, RX0], [RX1, X1]]) {
            const sw = x1 - x0, mx = (x0 + x1) / 2;
            const sand = new THREE.Mesh(new THREE.BoxGeometry(sw, 2, CITY.beachEndZ - CITY.shoreZ), sandMat);
            sand.position.set(mx, -1, (CITY.shoreZ + CITY.beachEndZ) / 2); sand.receiveShadow = true; sand.name = 'Beach';
            this.group.add(sand); this.groundMeshes.push(sand);
            this.boxBody(mx, -1, sand.position.z, sw, 2, CITY.beachEndZ - CITY.shoreZ, 0, true);
            const slope = new THREE.Mesh(new THREE.BoxGeometry(sw, 2, len), slopeMat);
            slope.position.set(mx, -drop / 2 - Math.cos(angle), CITY.beachEndZ + slopeLen / 2 - Math.sin(angle));
            slope.rotation.x = angle; slope.receiveShadow = true;
            this.group.add(slope); this.groundMeshes.push(slope);
            const slopeBody = new CANNON.Body({ mass: 0, material: this.physics.groundMaterial, collisionFilterGroup: this.physics.FILTER_TERRAIN });
            slopeBody.addShape(new CANNON.Box(new CANNON.Vec3(sw / 2, 1, len / 2)));
            slopeBody.position.copy(slope.position); slopeBody.quaternion.setFromEuler(angle, 0, 0);
            this.physics.world.addBody(slopeBody); this.alwaysBodies.push(slopeBody);
        }
        const floorZ = CITY.beachEndZ + slopeLen;
        const seabed = new THREE.Mesh(new THREE.BoxGeometry(1800, 2, 700), toonMaterial({ color: 0x3fa7b8 }));
        seabed.position.set(0, -drop - 1, floorZ + 350); this.group.add(seabed);
        this.boxBody(0, -drop - 1, floorZ + 350, 1800, 2, 700, 0, true);

        // Invisible boundary walls.
        const H = 80;
        // (no west wall: the countryside carries on past it)
        this.boxBody(CITY.edge + 2, H / 2 - 7, 200, 4, H, 1100, 0, true);
        this.boxBody(0, H / 2 - 7, -CITY.edge - 2, w + 8, H, 4, 0, true);
        this.boxBody(0, H / 2 - 7, 720, w + 8, H, 4, 0, true);
        // Low sea walls along the city edges so you can see out.
        // East side only: the west side opens onto the countryside.
        this.batches.solid.add(CITY.edge - .6, 1.2, (CITY.shoreZ - CITY.edge) / 2, 1.2, 2.4, CITY.shoreZ + CITY.edge, P.stucco);
        this.batches.solid.add(0, 1.2, -CITY.edge + .6, w, 2.4, 1.2, P.stucco);
    }

    blockKind(i, j) { return landmarkAt(i, j)?.kind || this.baseKind(i, j); }

    baseKind(i, j) {
        const d = Math.max(Math.abs(i), Math.abs(j));
        if (i === 0 && j === 0) return 'plaza';
        if ((i === 3 && j === -3) || (i === -4 && j === 2) || (i === 2 && j === 3) || (i === -2 && j === -4)) return 'park';
        if ((i === -3 && j === 0) || (i === 4 && j === -1)) return 'skate';
        if (j === 4) return 'seaside';
        if (d === 1) return 'downtown';
        if (d === 2) return 'midtown';
        return 'houses';
    }

    buildBlock(i, j) {
        const cx = i * CITY.pitch, cz = j * CITY.pitch, B = CITY.block, half = B / 2;
        const land = landmarkAt(i, j);
        if (land) return this.buildLandmarkBlock(i, j, land);
        const kind = this.blockKind(i, j);
        const level = blockLevel(i, j), lembah = i === LEMBAH.i && j === LEMBAH.j;
        if (level > 0) this.buildRaisedBase(cx, cz, level);
        this.yOff = Batch.yOff = level;
        // Sidewalk slab and curbs. The slab is solid (frogs stand ON it, not
        // in it); 0.14 is a small step up from the street.
        if (lembah) { // only the ring: the middle is the sunken park
            const w = (B - (B - CITY.sidewalk * 2)) / 2, o = half - w / 2;
            for (const [x, z, sx, sz] of [[0, -o, B, w], [0, o, B, w], [-o, 0, w, B - 2 * w], [o, 0, w, B - 2 * w]]) {
                this.batches.flat.add(cx + x, .06, cz + z, sx, .12, sz, P.pavement);
                this.boxBody(cx + x, .07, cz + z, sx, .14, sz);
            }
        } else {
            this.batches.flat.add(cx, .06, cz, B, .12, B, P.pavement);
            this.boxBody(cx, .07, cz, B, .14, B);
        }
        for (const [x, z, w, d] of [[0, -half, B, .5], [0, half, B, .5], [-half, 0, .5, B], [half, 0, .5, B]]) {
            this.batches.flat.add(cx + x, .09, cz + z, w, .18, d, P.curb);
        }
        const ctx = { i, j, cx, cz, kind, inner: B - CITY.sidewalk * 2 };
        if (kind === 'plaza') this.buildPlaza(ctx);
        else if (lembah) this.buildLembah(ctx);
        else if (kind === 'park') this.buildPark(ctx);
        else if (kind === 'skate') this.buildSkatePark(ctx);
        else if (kind === 'houses') this.buildHouseBlock(ctx);
        else if (kind === 'cemetery') this.buildCemetery(ctx);
        else this.buildTowerBlock(ctx);
        if (kind !== 'plaza') this.buildStreetFurniture(ctx);
        this.yOff = Batch.yOff = 0;
    }

    // A block on raised ground: a solid slab with retaining walls on every
    // side that drops to a lower road, a coping, weep holes, moss and a rail.
    buildRaisedBase(cx, cz, level) {
        const B = CITY.block, half = B / 2;
        this.batches.solid.add(cx, level / 2, cz, B, level, B, HILL_WALL);
        this.boxBody(cx, level / 2, cz, B, level, B);
        for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const ex = cx + nx * (half + 3), ez = cz + nz * (half + 3); // the road beside this side
            let low = Infinity;
            for (const t of [-.4, 0, .4]) low = Math.min(low, roadY(ex + nz * t * B, ez + nx * t * B));
            if (level - low < .5) continue;
            const along = nx === 0, wx = cx + nx * (half + .02), wz = cz + nz * (half + .02);
            // coping along the top edge
            this.batches.trim.add(cx + nx * (half - .1), level - .12, cz + nz * (half - .1), along ? B + .3 : .5, .3, along ? .5 : B + .3, HILL_COPING);
            for (let u = -half + 2; u <= half - 2; u += 3.6) {
                const px = along ? cx + u : wx, pz = along ? wz : cz + u;
                const floor = roadY(px + nx * 3, pz + nz * 3);
                if (level - floor < .8) continue;
                // weep holes, a band where the wall was poured in lifts, moss under the holes
                this.batches.detail.add(px, floor + 1.1, pz, along ? .3 : .08, .3, along ? .08 : .3, 0x3c3a36);
                const h = cityHash(px, level, pz);
                if (h < .45) this.batches.detail.add(px, floor + .62, pz, along ? .3 : .05, .9, along ? .05 : .3, 0xa89f88); // wet stain under the hole
                if (h > .62) this.batches.ball.add(along ? px : wx + nx * .1, level - .25, along ? wz + nz * .1 : pz, along ? 1.6 : .7, 1.1, along ? .7 : 1.6, MOSS); // ferns spilling over the top
                if (level - floor > 3) this.batches.trim.add(along ? px : wx, floor + (level - floor) * .55, along ? wz : pz, along ? 3.6 : .06, .14, along ? .06 : 3.6, 0xbab19c);
            }
            // rail on top so nobody strolls off the edge (hop over it if you mean it)
            const rx = cx + nx * (half - .35), rz = cz + nz * (half - .35);
            for (let u = -half + .6; u <= half - .5; u += 2.2) this.batches.detail.add(along ? cx + u : rx, level + .65, along ? rz : cz + u, .1, 1, .1, HILL_RAIL);
            for (const h of [.55, 1.08]) this.batches.detail.add(rx, level + h, rz, along ? B - 1 : .08, .08, along ? .08 : B - 1, HILL_RAIL);
            this.yOff = level; this.boxBody(rx, .55, rz, along ? B - 1 : .2, .9, along ? .2 : B - 1); this.yOff = 0;
        }
    }

    // Sungai Katak: a concrete channel (like the Klang through KL) from a
    // culvert in the north wall to the sea, bridged at every crossing and
    // by the promenade. Brown, slow, rising in a long storm (see update).
    buildRiver() {
        const R = RIVER, X0 = R.x - R.half, X1 = R.x + R.half, Z0 = R.z0, Z1 = R.z1, bed = R.bed;
        const CONCRETE = 0xc2bcae, STAIN = 0x8f8877;
        const len = Z1 - Z0, mz = (Z0 + Z1) / 2;
        // bed
        this.batches.solid.add(R.x, bed - 1, mz, X1 - X0, 2, len, 0x6e5f43);
        this.boxBody(R.x, bed - 1, mz, X1 - X0, 2, len, 0, true);
        // walls, from the bed up to street level, as far as the end of the beach
        const wallEnd = CITY.beachEndZ, wl = wallEnd - Z0, wz = (Z0 + wallEnd) / 2;
        for (const s of [-1, 1]) {
            const x = R.x + s * (R.half - .3);
            this.batches.solid.add(x, bed / 2, wz, .6, -bed, wl, CONCRETE);
            this.boxBody(x, bed / 2, wz, .6, -bed, wl, 0, true);
            this.batches.trim.add(x - s * .31, -1.05, wz, .03, .5, wl, STAIN);               // tide line
            for (let z = Z0 + 3; z < wallEnd - 2; z += 4.5) this.batches.detail.add(x - s * .31, -.55, z, .04, .28, .28, 0x34322e); // weep holes
        }
        // the culvert it comes out of, in the north wall
        this.batches.detail.add(R.x, bed / 2, Z0 + .15, X1 - X0, -bed, .3, 0x1b1e24);
        // bridges: a deck at every east-west crossing, with fascia beams and rails
        const NZ = CITY.maxJ - CITY.minJ + 1;
        for (let k = 0; k <= NZ; k++) {
            const z = nodeZ(k);
            this.batches.solid.add(R.x, -.25, z, X1 - X0, .5, 16, P.asphalt);
            this.boxBody(R.x, -.25, z, X1 - X0, .5, 16);
            for (const s of [-1, 1]) {
                if (k === NZ && s > 0) continue; // runs straight on into the promenade
                const ez = z + s * 8;
                this.batches.trim.add(R.x, -.5, ez, X1 - X0 + .4, .9, .35, 0xd8d2c4);
                this.rail(X0 + .3, ez - s * .25, X1 - .3, ez - s * .25);
            }
            this.batches.trim.add(R.x, .04, z, .3, .02, 14, P.white); // a centre line across
        }
        // the promenade bridge (the paving itself is already drawn over it)
        this.batches.solid.add(R.x, -.25, (278 + CITY.shoreZ) / 2, X1 - X0, .5, CITY.shoreZ - 278, 0xd8d2c4);
        this.boxBody(R.x, -.25, (278 + CITY.shoreZ) / 2, X1 - X0, .5, CITY.shoreZ - 278);
        // riverside rails along the sidewalks of the blocks either side
        // and a flight of steps down each bank (west at the north end of each
        // stretch, east at the south end) so a swimming frog can climb out.
        for (let j = CITY.minJ; j <= CITY.maxJ; j++) {
            const z0 = j * CITY.pitch - CITY.block / 2 + .4, z1 = j * CITY.pitch + CITY.block / 2 - .4;
            for (const s of [-1, 1]) {
                const dir = s < 0 ? 1 : -1, zs = s < 0 ? z0 + .1 : z1 - .1;    // landing end, steps run away from it
                const sx = R.x + s * (R.half - .6 - 1.1);
                for (let k = 0; k < 6; k++) {
                    const top = -k * (-bed / 6), zc = zs + dir * (k + .5) * 1.1;
                    this.batches.solid.add(sx, (top + bed) / 2, zc, 2.2, top - bed, 1.1, k % 2 ? 0xb3ad9f : CONCRETE);
                    this.boxBody(sx, (top + bed) / 2, zc, 2.2, top - bed, 1.1);
                }
                const x = s < 0 ? X0 - .3 : X1 + .3;
                if (s < 0) this.rail(x, z0 + 1.6, x, z1); else this.rail(x, z0, x, z1 - 1.6);
            }
        }
        // a sign on each bank at the first bridge south of the flyover
        { const sign = this.atlas2.sign('SUNGAI KATAK', 0x2c6e9e, P.white, 'JANGAN BUANG SAMPAH');
          for (const s of [-1, 1]) {
              const x = R.x + s * (R.half + 1.6), z = 54, face = s < 0 ? Math.PI / 2 : -Math.PI / 2;
              this.lquad(sign, x - s * .07, 2.2, z, 4.4, 1.1, face); this.lquad(sign, x + s * .07, 2.2, z, 4.4, 1.1, face + Math.PI);
              this.batches.detail.add(x, 2.2, z, .1, 1.2, 4.5, 0x2c6e9e);
              for (const t of [-1.8, 1.8]) this.batches.cyl.add(x, .8, z + t, .12, 1.6, .12, P.ink);
          } }

        // The water: one long plane with a scrolling streak texture (it flows
        // south), two moored sampans and a drifting log that ride on it.
        const c = document.createElement('canvas'); c.width = 64; c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#8c7f57'; g.fillRect(0, 0, 64, 256);
        for (let k = 0; k < 26; k++) {
            g.fillStyle = k % 3 ? 'rgba(255,240,200,.16)' : 'rgba(60,50,30,.18)';
            const x = (k * 37) % 60, y = (k * 71) % 250;
            g.fillRect(x, y, 2 + (k % 3), 14 + (k * 13) % 30);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, len / 22); tex.colorSpace = THREE.SRGBColorSpace;
        const waterMat = toonMaterial({ map: tex, transparent: true, opacity: .93 });
        const water = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0 - 1.2, len), waterMat);
        water.rotation.x = -Math.PI / 2; water.name = 'Sungai Katak';
        const float = new THREE.Group(); float.position.set(0, R.level, 0);
        water.position.set(R.x, 0, mz); float.add(water);
        const wood = toonMaterial({ color: 0x7a5233 }), blue = toonMaterial({ color: 0x2f6fb0 });
        for (const [x, z, ry, mat] of [[R.x - 4.6, 125, .04, wood], [R.x + 4.4, -182, -.05, blue]]) {
            const boat = new THREE.Group();
            const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5, .45, 4.6), mat); hull.position.y = .05; boat.add(hull);
            for (const s of [-1, 1]) { const end = new THREE.Mesh(new THREE.BoxGeometry(1.1, .4, .9), mat); end.position.set(0, .22, s * 2.5); end.rotation.x = s * .35; boat.add(end); }
            const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, .08, .4), wood); seat.position.y = .3; boat.add(seat);
            boat.position.set(x, 0, z); boat.rotation.y = ry; boat.traverse(o => { if (o.isMesh) o.castShadow = true; });
            float.add(boat);
        }
        const log = new THREE.Mesh(new THREE.CylinderGeometry(.22, .26, 3.2, 7), wood);
        log.rotation.z = Math.PI / 2; log.position.set(R.x, .05, 0); float.add(log);
        this.group.add(float);
        this.river = { float, tex, log, logZ: -300 };
    }

    // A railing from (x0, z0) to (x1, z1) on street level, with a low collider.
    rail(x0, z0, x1, z1) {
        const len = Math.hypot(x1 - x0, z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ry = Math.atan2(x1 - x0, z1 - z0);
        for (let u = 0; u <= len + .01; u += 2.2) this.batches.detail.add(x0 + (x1 - x0) * u / len, .7, z0 + (z1 - z0) * u / len, .1, 1, .1, HILL_RAIL);
        for (const h of [.6, 1.12]) this.batches.detail.add(mx, h, mz, .08, .08, len, HILL_RAIL, ry);
        this.boxBody(mx, .6, mz, .2, .9, len, ry, len > CITY.colliderCell);
    }

    // Run a builder only for its random numbers: nothing is drawn, collides
    // or gets registered (houses, restaurants, lamps ...).
    dryRun(fn) {
        const batches = this.batches, sink = { add() {} };
        const lists = ['houses', 'restaurants', 'shops', 'scooterSpawns', 'lampSpots', 'lightSpots', 'parkedCars', 'frangipanis', 'animated', 'benchSpots'];
        const lens = lists.map(k => this[k]?.length ?? 0);
        this.batches = new Proxy({}, { get: () => sink });
        this.body = () => null; this.bench = () => {}; this.quad = () => {};
        try { fn(); } finally {
            this.batches = batches; delete this.body; delete this.bench; delete this.quad;
            lists.forEach((k, n) => { if (this[k]) this[k].length = lens[n]; });
        }
    }

    // The block's old contents, by its original kind (for dryRun).
    buildBaseBlock(ctx) {
        if (ctx.kind === 'plaza') this.buildPlaza(ctx);
        else if (ctx.kind === 'park') this.buildPark(ctx);
        else if (ctx.kind === 'skate') this.buildSkatePark(ctx);
        else if (ctx.kind === 'houses') this.buildHouseBlock(ctx);
        else this.buildTowerBlock(ctx);
        if (ctx.kind !== 'plaza') this.buildStreetFurniture(ctx);
    }

    // A landmark block (Landmarks.js). The old block still draws its random
    // numbers so every other block keeps its layout; the landmark uses its own.
    buildLandmarkBlock(i, j, land) {
        const cx = i * CITY.pitch, cz = j * CITY.pitch, B = CITY.block, half = B / 2;
        const ctx = { i, j, cx, cz, kind: this.baseKind(i, j), inner: B - CITY.sidewalk * 2 };
        this.dryRun(() => this.buildBaseBlock(ctx));
        const keep = this.rng; this.rng = mulberry32((CITY.seed ^ (i * 7919 + j * 104729 + 0x51ed)) >>> 0);
        try {
            if (land.merge) { if (i === land.i0 && j === land.j0) buildLandmark(this, land, ctx); return; }
            this.batches.flat.add(cx, .06, cz, B, .12, B, P.pavement);
            this.boxBody(cx, .07, cz, B, .14, B);
            for (const [x, z, w, d] of [[0, -half, B, .5], [0, half, B, .5], [-half, 0, .5, B], [half, 0, .5, B]]) this.batches.flat.add(cx + x, .09, cz + z, w, .18, d, P.curb);
            const lctx = { ...ctx, kind: land.kind };
            buildLandmark(this, land, lctx);
            this.buildStreetFurniture(lctx);
        } finally { this.rng = keep; }
    }

    // Taman Lembah: the inside of the block is dug out 4 m. Terraced seats
    // on the north side, a ramp down the south wall, a detention pond, a
    // wakaf (Malay pavilion), rain trees. In a heavy storm the pond rises.
    buildLembah(ctx) {
        // Its own random stream, so the rest of the city keeps its layout:
        // the park that used to stand here still draws its numbers (into nothing).
        this.dryRun(() => this.buildPark(ctx));
        const keep = this.rng; this.rng = mulberry32(CITY.seed ^ 0x1e3ba);
        const { cx, cz } = ctx, H = LEMBAH.half, D = LEMBAH.depth;
        const wall = HILL_WALL;
        // pit walls (from the floor up to street level)
        for (const [x, z, sx, sz] of [[0, -H + .3, 2 * H, .6], [0, H - .3, 2 * H, .6], [-H + .3, 0, .6, 2 * H], [H - .3, 0, .6, 2 * H]]) {
            this.batches.solid.add(cx + x, -D / 2, cz + z, sx, D, sz, wall);
            this.boxBody(cx + x, -D / 2, cz + z, sx, D, sz);
        }
        // the floor: grass with a laterite path
        this.batches.flat.add(cx, -D + .04, cz, 2 * H - 1.2, .08, 2 * H - 1.2, P.grass);
        this.batches.flat.add(cx - 4, -D + .1, cz + 3, 3, .04, 22, 0xc97a4a);
        // terraced seats down the north side: 6 steps of 2/3 m (a frog hops ~1.1 m)
        const steps = 6, rise = D / steps;
        for (let k = 1; k < steps; k++) {
            const top = -rise * k, z0 = -H + .6 + 2 * (k - 1);
            this.batches.solid.add(cx, (top - D) / 2, cz + z0 + 1, 2 * H - 1.2, D + top, 2, k % 2 ? 0xd9d2bf : P.grass);
            this.boxBody(cx, (top - D) / 2, cz + z0 + 1, 2 * H - 1.2, D + top, 2);
        }
        // ramp down the south wall (scooters, trolleys, lazy frogs), entered from the south-west corner
        const rampL = 22, rampW = 4, rz = cz + H - .6 - rampW / 2, rx = cx - H + .6 + rampL / 2;
        this.batches.wedge.add(rx, -D, rz, rampW, D, rampL, 0xb7ae99, -Math.PI / 2);
        { const len = Math.hypot(rampL, D), b = new CANNON.Body({ mass: 0, material: this.physics.groundMaterial, collisionFilterGroup: this.physics.FILTER_TERRAIN });
          b.addShape(new CANNON.Box(new CANNON.Vec3(rampW / 2, .3, len / 2)));
          b.position.set(rx, -D / 2 - .3, rz); b.quaternion.setFromEuler(-Math.atan2(D, rampL), -Math.PI / 2, 0, 'YXZ');
          this.stream(b); }
        // rail along the top of the pit, open where the steps and the ramp come up
        const rail = (x0, z0, x1, z1) => {
            const len = Math.hypot(x1 - x0, z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ry = Math.atan2(x1 - x0, z1 - z0);
            for (let u = 0; u <= len; u += 2.2) this.batches.detail.add(x0 + (x1 - x0) * u / len, .7, z0 + (z1 - z0) * u / len, .1, 1, .1, HILL_RAIL);
            for (const h of [.6, 1.12]) this.batches.detail.add(mx, h, mz, .08, .08, len, HILL_RAIL, ry);
            this.boxBody(mx, .6, mz, .2, .9, len, ry);
        };
        rail(cx - H + 6, cz + H - .2, cx + H - .2, cz + H - .2);          // south (ramp entry at the west end)
        rail(cx + H - .2, cz - H + 14, cx + H - .2, cz + H - .2);         // east
        rail(cx - H + .2, cz - H + 14, cx - H + .2, cz + H - 6);          // west
        // the detention pond (kolam takungan) with a stone edge and lily pads
        const px = cx + 5, pz = cz + 3;
        this.batches.cyl.add(px, -D + .12, pz, 15, .24, 13, 0x9a9384);
        this.batches.cyl.add(px, -D + .22, pz, 13.4, .1, 11.4, 0x4aa9c4);
        this.lembahPond = { x: px, z: pz, y: -D + .26, rx: 6.7, rz: 5.7 };
        for (let k = 0; k < 7; k++) { const a = this.r(0, 6.28), r = this.r(1, 5); this.batches.cyl.add(px + Math.cos(a) * r, -D + .34, pz + Math.sin(a) * r * .8, .9, .04, .9, 0x4f9a3a); }
        // wakaf: raised floor, four posts, a steep pyramid roof
        const wx = cx - 9, wz = cz + 3;
        this.batches.solid.add(wx, -D + .5, wz, 5, .3, 5, 0x9b6a3f); this.boxBody(wx, -D + .5, wz, 5, .3, 5);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.batches.cyl.add(wx + sx * 2.2, -D + 1.9, wz + sz * 2.2, .26, 2.8, .26, 0x6b4426);
        this.batches.cone.add(wx, -D + 4.3, wz, 7.4, 2.4, 7.4, P.terracotta);
        // rain trees, benches, lamps on the floor
        this.yOff = Batch.yOff = -D;
        const f = this.frame(cx, cz, 0);
        for (const [x, z, s] of [[-14, 8, 1.3], [14, -6, 1.2], [14, 12, 1.1], [-14, -4, 1], [7, 12.5, 1]]) this.tree(f, x, z, s);
        this.frangipani(f, -6, 12, .9);
        for (const [x, z, r] of [[0, -6, 0], [10, -6, 0], [-3, 9, Math.PI / 2]]) this.bench(cx + x, cz + z, r, P.wood);
        for (const [x, z] of [[-15, 0], [15, 3], [9.5, 15.5]]) this.lamp(cx + x, cz + z);
        this.yOff = Batch.yOff = 0;
        // a sign on the north rim
        { const sign = this.atlas.sign('TAMAN LEMBAH', 0x2f7d4f, P.white, 'KOLAM TAKUNGAN');
          this.quad(sign, cx, 1.4, cz - H - 1.16, 7, 1.75, 0); this.quad(sign, cx, 1.4, cz - H - 1.34, 7, 1.75, Math.PI);
          this.batches.detail.add(cx, 1.4, cz - H - 1.25, 7.2, 1.85, .14, 0x2f7d4f); }
        this.batches.detail.add(cx - 3.2, .7, cz - H - 1.25, .14, 1.4, .14, P.ink);
        this.batches.detail.add(cx + 3.2, .7, cz - H - 1.25, .14, 1.4, .14, P.ink);
        this.rng = keep;
    }

    address(ctx, ry, lotIndex) {
        // Front facing -z => north street; +z => south; ±x => avenues.
        const facing = Math.round(((ry % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 2)) % 4;
        let street, number;
        if (facing === 0 || facing === 2) {
            const roadJ = facing === 0 ? ctx.j : ctx.j - 1;
            street = STREETS[(roadJ + 6 + STREETS.length) % STREETS.length] + ' St';
            number = (ctx.i + 6) * 20 + lotIndex * 2 + (facing === 0 ? 1 : 2);
        } else {
            const roadI = facing === 1 ? ctx.i : ctx.i - 1;
            street = AVENUES[(roadI + 6 + AVENUES.length) % AVENUES.length] + ' Ave';
            number = (ctx.j + 6) * 20 + lotIndex * 2 + (facing === 1 ? 1 : 2);
        }
        return `${number} ${street}`;
    }

    // --- residential -----------------------------------------------------
    buildHouseBlock(ctx) {
        const inner = ctx.inner, half = inner / 2;
        this.batches.flat.add(ctx.cx, .08, ctx.cz, inner, .16, inner, P.grass);
        const lots = 3, lotW = inner / lots, lotD = inner / 2;
        let index = 0;
        for (const side of [-1, 1]) {
            for (let k = 0; k < lots; k++) {
                const lx = -half + lotW * (k + .5);
                const lz = side * lotD / 2;
                const ry = side > 0 ? 0 : Math.PI;
                // Rotate lot centre into world space (block frame has no rotation).
                const f = this.frame(ctx.cx + lx, ctx.cz + lz, ry);
                this.buildHouse(f, lotW, lotD, ctx, index++, ry);
            }
        }
        // Backyard divider hedge.
        this.batches.ball.add(ctx.cx, .9, ctx.cz, inner - 4, 1.8, 1.4, P.forest);
    }

    buildHouse(f, lotW, lotD, ctx, index, ry) {
        const W = Math.min(lotW - 2.4, this.r(7.5, 10.5)), D = this.r(7, 9.5);
        const floors = this.chance(.55) ? 2 : 1, H = floors * 3.1 + .4;
        const frontZ = lotD / 2 - this.r(4.5, 6), hz = frontZ - D / 2;
        const wall = this.pick(HOUSE_COLORS), roofColor = this.pick(ROOF_COLORS), trim = this.chance(.7) ? P.white : P.stucco;
        const doorColor = this.pick(DOOR_COLORS);
        f.solid(0, H / 2, hz, W, H, D, wall);
        f.put('trim', 0, .25, hz, W + .2, .5, D + .2, trim);
        const roofH = this.r(2.2, 3.6);
        f.roof(0, H, hz, W + 1.2, roofH, D + 1.4, roofColor);
        f.put('detail', 0, H - .1, hz, W + 1.3, .25, D + 1.5, trim); // eave band
        if (this.chance(.8)) f.put('detail', W * this.r(-.3, .3), H + roofH * .55, hz - D * .18, .9, roofH + .6, .9, this.chance(.5) ? 0xb4553a : P.stucco);

        // Door, frame, step.
        const doorX = this.chance(.5) ? 0 : W * (this.chance(.5) ? -.24 : .24);
        f.put('trim', doorX, 1.25, frontZ + .03, 1.6, 2.6, .12, trim);
        f.put('trim', doorX, 1.15, frontZ + .09, 1.1, 2.3, .1, doorColor);
        f.put('trim', doorX + .35, 1.15, frontZ + .17, .12, .12, .08, P.sun); // knob
        f.put('detail', doorX, .15, frontZ + .7, 2.2, .3, 1.3, P.pavement);
        // Porch roof on some houses.
        if (this.chance(.45)) {
            f.put('detail', doorX, 2.85, frontZ + 1.1, 3, .22, 2.2, roofColor);
            for (const s of [-1, 1]) f.put('cyl', doorX + s * 1.3, 1.4, frontZ + 2, .18, 2.8, .18, trim);
        }
        const shutters = this.chance(.4) ? this.pick([P.forest, P.cobalt, P.teal, P.tomato]) : null;
        const windowAt = (face, x, y) => this.houseWindow(f, face, x, y, W, D, hz, trim, shutters);
        for (let fl = 0; fl < floors; fl++) {
            const y = 1.75 + fl * 3.1;
            for (const x of [-W * .33, 0, W * .33]) {
                if (fl === 0 && Math.abs(x - doorX) < 1.6) continue;
                if (x === 0 && W < 9 && fl === 0) continue;
                windowAt('front', x, y);
            }
            windowAt('back', -W * .25, y); windowAt('back', W * .25, y);
            windowAt('left', 0, y); windowAt('right', 0, y);
        }
        // Garage on wide lots.
        if (this.chance(.3)) {
            const gx = (W / 2 + 2.2) * (doorX > 0 ? -1 : 1);
            if (Math.abs(gx) + 2.2 < lotW / 2) {
                f.solid(gx, 1.5, frontZ - 2.6, 4.2, 3, 5.2, wall);
                f.put('detail', gx, 2.85, frontZ - 2.6, 4.6, .3, 5.6, roofColor);
                f.put('trim', gx, 1.25, frontZ + .02, 3.2, 2.5, .1, P.stucco);
                for (let s = 0; s < 4; s++) f.put('trim', gx, .5 + s * .6, frontZ + .09, 3.2, .06, .05, 0xc9c1b4);
                f.put('flat', gx, .02, frontZ + (lotD / 2 - frontZ) / 2, 3.4, .04, lotD / 2 - frontZ, 0xbcb5aa);
            }
        }
        // Path, fence, mailbox, garden.
        const pathLen = lotD / 2 - frontZ - .7;
        f.put('flat', doorX, .18, frontZ + .7 + pathLen / 2, 1.6, .04, pathLen, P.pavement);
        const fenceZ = lotD / 2 - .3, fenceColor = this.chance(.6) ? P.white : P.wood;
        for (const s of [-1, 1]) {
            const from = s < 0 ? -lotW / 2 + .3 : doorX + 1.2, to = s < 0 ? doorX - 1.2 : lotW / 2 - .3;
            const len = to - from;
            if (len <= .5) continue;
            const mid = (from + to) / 2;
            f.put('trim', mid, .55, fenceZ, len, .12, .1, fenceColor);
            f.put('trim', mid, .95, fenceZ, len, .12, .1, fenceColor);
            for (let x = from; x <= to + .01; x += .55) f.put('trim', x, .65, fenceZ, .14, 1.3, .12, fenceColor);
        }
        const mbx = doorX + 1.7;
        f.put('cyl', mbx, .6, fenceZ - .4, .12, 1.2, .12, P.wood);
        f.put('detail', mbx, 1.3, fenceZ - .4, .5, .45, .8, this.pick([P.cobalt, P.tomato, P.teal]));
        for (let b = 0; b < 3; b++) f.put('ball', this.r(-W / 2, W / 2), .55, frontZ + .9, 1.2, 1.1, 1.2, this.pick([P.forest, P.leaf]));
        if (this.chance(.5)) f.put('ball', this.r(-W / 2, W / 2), .45, frontZ + 2.4, .9, .5, .9, this.pick([P.pink, P.sun, P.coral]));
        // Bougainvillea spilling over the fence, a banana plant in the corner.
        if (this.chance(.45)) f.put('ball', this.r(-lotW * .4, lotW * .4), 1.3, lotD / 2 - .6, 2.2, 1.1, .9, this.pick([0xd6337f, 0xe0559a, 0xff7ab8]));
        if (this.chance(.35)) this.banana(f, (this.chance(.5) ? -1 : 1) * (lotW / 2 - 1.4), frontZ + this.r(2, 3.5), this.r(.9, 1.2));
        this.tree(f, (this.chance(.5) ? -1 : 1) * this.r(lotW * .25, lotW * .4), frontZ + this.r(1.8, 3), this.r(.8, 1.15));
        if (this.chance(.6)) this.tree(f, this.r(-lotW * .35, lotW * .35), hz - D / 2 - this.r(2, 4), this.r(.9, 1.3));

        const [dx, dz] = f.to(doorX, frontZ + 1.4);
        this.houses.push({ id: this.houses.length + 1, address: this.address(ctx, ry, index), door: { x: dx, y: this.yOff, z: dz }, block: [ctx.i, ctx.j] });
    }

    houseWindow(f, face, x, y, W, D, hz, trim, shutters) {
        let lx, lz, rot, half;
        if (face === 'front') { lx = x; lz = hz + D / 2; rot = 0; half = W / 2; }
        else if (face === 'back') { lx = -x; lz = hz - D / 2; rot = Math.PI; half = W / 2; }
        else if (face === 'left') { lx = -W / 2; lz = hz + x; rot = -Math.PI / 2; half = D / 2; }
        else { lx = W / 2; lz = hz - x; rot = Math.PI / 2; half = D / 2; }
        const out = (d) => face === 'front' ? [lx, lz + d] : face === 'back' ? [lx, lz - d] : face === 'left' ? [lx - d, lz] : [lx + d, lz];
        let [ax, az] = out(.04); f.put('trim', ax, y, az, 1.7, 1.9, .1, trim, rot);
        [ax, az] = out(.08); f.put('trim', ax, y + .05, az, 1.25, 1.45, .08, P.glass, rot);
        [ax, az] = out(.1225); f.glow(ax, y + .05, az, 1.21, 1.41, .008, rot, .5); // behind the mullion's face
        [ax, az] = out(.1); f.put('trim', ax, y + .05, az, .1, 1.45, .06, trim, rot);
        [ax, az] = out(.16); f.put('trim', ax, y - 1.02, az, 2, .16, .35, trim, rot);
        if (shutters && face === 'front') {
            for (const s of [-1, 1]) { [ax, az] = out(.07); f.put('trim', ax + (s * 1.15), y, az, .5, 1.8, .08, shutters, rot); }
        }
    }

    tree(f, lx, lz, s = 1, kind = 'round') {
        const trunkH = 2.4 * s;
        f.put('cyl', lx, trunkH / 2, lz, .45 * s, trunkH, .45 * s, P.wood);
        if (kind === 'pine') {
            f.put('cone', lx, trunkH + 1.6 * s, lz, 3 * s, 3.4 * s, 3 * s, P.forest);
            f.put('cone', lx, trunkH + 3 * s, lz, 2.2 * s, 2.6 * s, 2.2 * s, P.forest);
            return;
        }
        const green = this.pick([P.leaf, P.forest, 0x7ccf4e]);
        f.put('ball', lx, trunkH + 1.5 * s, lz, 3.6 * s, 3.2 * s, 3.6 * s, green);
        f.put('ball', lx + .9 * s, trunkH + 2.5 * s, lz - .4 * s, 2.4 * s, 2.2 * s, 2.4 * s, green);
    }

    // Kemboja (frangipani): a short, forked grey trunk, leaf clusters at the
    // branch tips and white-and-yellow flowers, with fallen flowers below.
    // The cemetery tree of Malaysia (also called bunga kubur).
    frangipani(f, lx, lz, s = 1) {
        f.put('cyl', lx, .9 * s, lz, .32 * s, 1.8 * s, .32 * s, 0x9a8f86);
        const n = 4;
        for (let k = 0; k < n; k++) {
            const a = k / n * Math.PI * 2 + this.r(0, .6), lean = .55;
            const bx = lx + Math.cos(a) * .65 * s, bz = lz + Math.sin(a) * .65 * s;
            f.put('cyl', (lx + bx) / 2, 2.1 * s, (lz + bz) / 2, .2 * s, 1.5 * s, .2 * s, 0x9a8f86, -a + Math.PI / 2, lean);
            f.put('ball', bx, 2.95 * s, bz, 1.5 * s, .9 * s, 1.5 * s, 0x3f7f3a);
            for (let m = 0; m < 3; m++) f.put('ball', bx + this.r(-.5, .5) * s, 3.25 * s + this.r(0, .15), bz + this.r(-.5, .5) * s, .32 * s, .22 * s, .32 * s, m === 1 ? 0xfff2a8 : 0xfffdf6);
        }
        for (let m = 0; m < 6; m++) f.put('flat', lx + this.r(-1.8, 1.8) * s, .19, lz + this.r(-1.8, 1.8) * s, .22, .02, .22, 0xfffdf6);
        this.frangipanis.push(f.to(lx, lz).concat(s));
    }

    // Banana plant: a few big paddle leaves on a short green stem.
    banana(f, lx, lz, s = 1) {
        f.put('cyl', lx, .8 * s, lz, .26 * s, 1.6 * s, .26 * s, 0x7a9a3a);
        for (let k = 0; k < 5; k++) {
            const a = k / 5 * Math.PI * 2 + this.r(0, .5);
            f.put('detail', lx + Math.cos(a) * .7 * s, 1.75 * s, lz + Math.sin(a) * .7 * s, .55 * s, .06, 2 * s, k % 2 ? 0x5fae3e : 0x7cc24e, -a + Math.PI / 2, .45);
        }
    }

    // Tanah perkuburan: a walled burial ground with plain headstones (as
    // custom asks), sand paths, a wakaf shelter and frangipani trees.
    buildCemetery(ctx) {
        const { cx, cz, inner } = ctx, half = inner / 2;
        this.batches.flat.add(cx, .08, cz, inner, .16, inner, 0x8fbf6a);
        const f = this.frame(cx, cz, 0);
        // Sand paths in a cross, the gate on the south side.
        f.put('flat', 0, .17, 0, 2.6, .04, inner - 1, P.sand);
        f.put('flat', 0, .17, 0, inner - 1, .04, 2.6, P.sand);
        // Low white wall with a green cap, open at the gate.
        const wall = 0xf2efe6, cap = 0x2e8b57, H = 1.1, gate = 2.2;
        for (const [x, z, w, d] of [[0, -half + .2, inner, .3], [-half + .2, 0, .3, inner], [half - .2, 0, .3, inner],
            [-(half + gate) / 2, half - .2, half - gate, .3], [(half + gate) / 2, half - .2, half - gate, .3]]) {
            f.solid(x, H / 2 + .16, z, w, H, d, wall);
            f.put('detail', x, H + .2, z, w + .06, .1, d + .12, cap);
        }
        for (const sx of [-1, 1]) { f.solid(sx * (gate + .2), 1.4, half - .2, .6, 2.8, .6, wall); f.put('detail', sx * (gate + .2), 2.85, half - .2, .75, .14, .75, cap); }
        f.plane(this.atlas.sign('TANAH PERKUBURAN', cap, P.white, 'Kawasan Tenang'), 0, 3.15, half - .05, 4.8, 1.2);
        f.put('detail', 0, 2.6, half - .2, 4.9, .14, .3, cap);
        // Graves in the four quarters: a kerb, pebbles, and plain headstones
        // (a pair, head and foot, or a single rounded stone). The older ones
        // lean, are dark with moss, a few have broken, and the grass has grown
        // up round them; some stones still have a strip of white cloth tied on.
        const stones = [0xf6f4ee, 0xe4e2da, 0xcfd2d6, 0x5a5e66], mossy = [0x6f7a62, 0x5c664f, 0x7d8470, 0x4a5246];
        const B = this.batches, tilt = (x, y, z, sx, sy, sz, color, rx, rz, kind = 'detail') => { const [wx, wz] = f.to(x, z); B[kind].add(wx, y, wz, sx, sy, sz, color, 0, rx, rz); };
        this.openGrave = null;
        for (const qx of [-1, 1]) for (const qz of [-1, 1]) {
            for (let gx = 2.6; gx < half - 1.6; gx += 2.3) for (let gz = 2.8; gz < half - 1.8; gz += 3.3) {
                if (!this.chance(.82)) continue;
                const x = qx * gx + this.r(-.12, .12), z = qz * gz + this.r(-.15, .15);
                const old = this.chance(.4), stone = old ? this.pick(mossy) : this.pick(stones);
                // One freshly dug grave, open, with the soil heaped beside it.
                if (!this.openGrave && qx < 0 && qz < 0 && gx > 7 && gz > 6) {
                    f.put('flat', x, .17, z, 1, .02, 2.1, 0x2a2018);
                    f.put('ball', x + 1.2, .35, z, 1, .6, 2, 0x6b4a30);
                    tilt(x + 1.1, .9, z + .9, .06, 1.4, .06, P.wood, .3, -.3);          // spade handle
                    tilt(x + 1.1, .25, z + 1.15, .28, .3, .04, 0x8a9199, .3, -.3);
                    const [wx, wz] = f.to(x, z); this.openGrave = { x: wx, z: wz };
                    continue;
                }
                f.put('detail', x, .24, z, 1, .16, 2, old ? 0xb9b5aa : this.chance(.5) ? P.white : 0xd9d5cc);
                f.put('flat', x, .3, z, .8, .05, 1.8, old ? 0x5f7048 : this.chance(.5) ? 0xe9e4d6 : 0x9c8b72);
                const lean = old ? this.r(-.28, .28) : 0, lean2 = old ? this.r(-.18, .18) : 0;
                if (this.chance(.6)) {
                    for (const end of [-.82, .82]) {
                        if (old && this.chance(.25)) { tilt(x, .4, z + end, .3, .3, .12, stone, lean * 2, lean2); continue; } // snapped off
                        tilt(x, .62, z + end, .3, .62, .12, stone, lean, lean2);
                        tilt(x, .95, z + end, .3, .16, .12, stone, lean, lean2, 'ball');
                        if (!old && this.chance(.3)) tilt(x, .78, z + end, .32, .07, .14, 0xfbfaf6, 0, 0); // kain putih
                    }
                } else {
                    tilt(x, .72, z - .82, .62, .8, .14, stone, lean, lean2);
                    tilt(x, 1.12, z - .82, .62, .3, .14, stone, lean, lean2, 'ball');
                }
                // long grass round the neglected ones
                if (old) for (let k = 0; k < 3; k++) f.put('cone', x + this.r(-.6, .6), .45, z + this.r(-1, 1), .25, .7, .25, this.pick([0x3f6b33, 0x4d7a3a]));
            }
        }
        // A dead tree in the far corner: bare grey branches, nothing growing.
        {
            const tx = half - 3.5, tz = -half + 7;
            f.put('cyl', tx, 2, tz, .5, 4, .5, 0x5b5652);
            for (const [a, l, h] of [[.6, 2.6, 3.4], [2.4, 2.2, 3.8], [3.9, 2.8, 3.1], [5.2, 1.8, 4.2]]) tilt(tx + Math.cos(a) * l * .45, h, tz + Math.sin(a) * l * .45, .16, l, .16, 0x5b5652, Math.sin(a) * .9, -Math.cos(a) * .9, 'cyl');
        }
        // Frangipani along the paths and in the corners.
        for (const [x, z] of [[-3.2, -6], [3.2, 6], [-3.2, 9], [3.2, -9], [-half + 2.5, -half + 2.5], [half - 2.5, -half + 2.5], [-half + 2.5, half - 3], [half - 2.5, half - 3], [-9, 3.2], [9, -3.2]]) this.frangipani(f, x, z, this.r(.9, 1.2));
        // A wakaf (small open shelter) near the gate, with a bench.
        const wx = -6.5, wz = half - 5;
        for (const [px, pz] of [[-1.4, -1.1], [1.4, -1.1], [-1.4, 1.1], [1.4, 1.1]]) f.put('cyl', wx + px, 1.2, wz + pz, .14, 2.4, .14, P.wood);
        f.put('cone', wx, 2.85, wz, 4.6, 1.2, 3.8, 0x9c4a2f, Math.PI / 4);
        f.put('detail', wx, .55, wz, 2.4, .12, .7, P.wood);
        this.lamp(cx + 4, cz + half - 2.5);
        this.cemetery = { cx, cz, half, gate: { x: cx, z: cz + half - .2, w: gate * 2 }, lamp: { x: cx + 4, z: cz + half - 2.5 }, openGrave: this.openGrave };
    }

    palm(x, z, s = 1) {
        const H = 7 * s, lean = this.r(-.25, .25), dir = this.r(0, Math.PI * 2);
        const segs = 5;
        for (let k = 0; k < segs; k++) {
            const t = (k + .5) / segs;
            const bend = Math.sin(t * Math.PI / 2) * lean * H;
            this.batches.cyl.add(x + Math.cos(dir) * bend, t * H, z + Math.sin(dir) * bend, .55 * s * (1 - t * .35), H / segs + .1, .55 * s * (1 - t * .35), k % 2 ? 0xc9905a : 0xb07a48, 0, Math.sin(dir) * lean * .8, -Math.cos(dir) * lean * .8);
        }
        const topX = x + Math.cos(dir) * lean * H, topZ = z + Math.sin(dir) * lean * H;
        this.batches.ball.add(topX, H, topZ, .9 * s, .9 * s, .9 * s, 0x8b5a2b);
        const fronds = 8;
        for (let k = 0; k < fronds; k++) {
            const a = k / fronds * Math.PI * 2 + this.r(0, .3);
            this.batches.detail.add(topX + Math.cos(a) * 1.7 * s, H - .45 * s, topZ - Math.sin(a) * 1.7 * s, .75 * s, .14, 3.9 * s, k % 2 ? P.leaf : P.forest, a + Math.PI / 2, .5);
        }
    }

    // --- towers ----------------------------------------------------------
    buildTowerBlock(ctx) {
        const inner = ctx.inner, half = inner / 2;
        this.batches.flat.add(ctx.cx, .08, ctx.cz, inner, .16, inner, ctx.kind === 'seaside' ? 0xf2e6cf : P.pavement);
        const n = 2;
        const lot = inner / n;
        let index = 0;
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
            const lx = -half + lot * (a + .5), lz = -half + lot * (b + .5);
            // Face the nearest street: north/south rows face their street side.
            const ry = b === 0 ? Math.PI : 0;
            const f = this.frame(ctx.cx + lx, ctx.cz + lz, ry);
            if (ctx.kind === 'seaside') this.buildSeasideHouse(f, lot, ctx, index++, ry);
            else this.buildTower(f, lot, ctx, index++, ry);
        }
    }

    // Band hugging the outside of a W x D footprint: `out` thick, `h` tall,
    // centred at height y. Leaves the top face of the block itself alone.
    edgeRing(f, y, z0, W, D, out, h, color) {
        const o = out / 2;
        f.put('detail', 0, y, z0 - D / 2 - o, W + out * 2, h, out, color);
        f.put('detail', 0, y, z0 + D / 2 + o, W + out * 2, h, out, color);
        f.put('detail', -W / 2 - o, y, z0, out, h, D, color);
        f.put('detail', W / 2 + o, y, z0, out, h, D, color);
    }

    buildTower(f, lot, ctx, index, ry) {
        const downtown = ctx.kind === 'downtown';
        const W = lot - this.r(1.5, 3), D = lot - this.r(1.5, 3.5);
        const floors = downtown ? this.ri(5, 10) : this.ri(3, 5), fh = 3.3;
        const H = floors * fh + 1, z0 = (lot - D) / 2 - .6;
        const color = this.pick(TOWER_COLORS), trim = this.chance(.5) ? P.white : this.pick([P.coral, P.teal, P.navy, P.sun]);
        f.solid(0, H / 2, z0, W, H, D, color);
        // Floor bands and cornice.
        for (let k = 1; k < floors; k++) f.put('trim', 0, k * fh + .9, z0, W + .25, .3, D + .25, trim);
        // Cornice: a ring around the roof edge, top flush with the walkable
        // roof. (A full slab here would share the roof's plane and z-fight.)
        this.edgeRing(f, H - .3, z0, W, D, .3, .6, trim);
        // Parapet.
        for (const [x, z, w, d] of [[0, -D / 2, W, .4], [0, D / 2, W, .4], [-W / 2, 0, .4, D], [W / 2, 0, .4, D]]) f.put('detail', x, H + .4, z0 + z, w, .8, d, color);
        // Shopfront.
        const front = z0 + D / 2;
        // The UNIHOP flagship: the tower on the plaza's north side, facing it.
        const flagship = !this.unihop && ctx.i === 0 && ctx.j === -1 && ry === 0;
        if (flagship) return this.buildUnihopFront(f, ctx, index, ry, W, H, front, z0, D, floors, fh);
        const isFood = this.chance(downtown ? .7 : .5);
        const [name, signColor] = isFood ? RESTAURANTS[this.restaurantIndex++ % RESTAURANTS.length] : SHOPS[this.shopIndex++ % SHOPS.length];
        f.put('trim', 0, 1.6, front + .05, W - 1.5, 2.8, .12, P.glassLight);
        f.glow(0, 1.6, front + .115, W - 1.6, 2.7, .008, 0, 1); // shops keep the lights on
        { const [sx, sz] = f.to(0, front + 2.5); this.lightSpots.push([sx, sz, W * .6, '255,214,150', .8]); } // light spilling onto the sidewalk
        for (let x = -W / 2 + 1.5; x < W / 2 - 1; x += 2.6) f.put('trim', x, 1.6, front + .12, .2, 2.8, .1, P.white);
        f.put('trim', W * .3, 1.35, front + .14, 1.4, 2.5, .1, this.pick(DOOR_COLORS));
        // Striped awning.
        const awnW = W - 1.2, stripes = Math.max(4, Math.round(awnW / 1.2));
        for (let k = 0; k < stripes; k++) {
            f.put('detail', -awnW / 2 + awnW * (k + .5) / stripes, 3.55, front + 1, awnW / stripes, .14, 2.2, k % 2 ? P.white : signColor, 0, -.35);
        }
        const signW = Math.min(7, W - 2);
        f.plane(this.atlas.sign(name, signColor, P.white, isFood ? 'EAT · DELIVERY' : ''), 0, 4.45, front + .12, signW, signW / 4);
        // Window grid on upper floors, all faces.
        const glass = this.chance(.5) ? P.glass : P.navy;
        for (let k = 1; k < floors; k++) {
            const y = k * fh + 3; // clears the shop sign on the first floor
            this.facadeWindows(f, 0, z0, W, D, y, glass, trim, k);
        }
        // Balconies.
        if (this.chance(.5)) {
            for (let k = 2; k < floors; k += 2) {
                for (const x of [-W / 4, W / 4]) {
                    f.put('detail', x, k * fh + 1.95, front + .8, 3.2, .25, 1.6, trim);
                    f.put('detail', x, k * fh + 2.55, front + 1.55, 3.2, .9, .1, P.ink);
                }
            }
        }
        // Roof clutter: water tank, AC units, antennas, billboards.
        if (this.chance(.6)) {
            const tx = this.r(-W / 4, W / 4), tz = z0 + this.r(-D / 4, D / 4);
            for (const [a, b] of [[-.8, -.8], [.8, -.8], [-.8, .8], [.8, .8]]) f.put('cyl', tx + a, H + 1.2, tz + b, .15, 2.4, .15, P.ink);
            f.put('cyl', tx, H + 3.2, tz, 2.6, 2.4, 2.6, this.pick([P.wood, P.coral, P.teal]));
            { const [wx, wz] = f.to(tx, tz); this.boxBody(wx, H + 2.2, wz, 2.4, 4.4, 2.4); } // tank you can stand on
            f.put('cone', tx, H + 4.9, tz, 2.8, 1, 2.8, P.ink);
        }
        for (let k = this.ri(1, 3); k > 0; k--) f.solid(this.r(-W / 3, W / 3), H + .6, z0 + this.r(-D / 3, D / 3), 1.6, 1.2, 1.2, 0xbfc2cc); // AC units sit on the roof
        if (downtown && this.chance(.35)) {
            const tags = ['UNFROG EATS', 'HOP IN!', 'RIBBIT', 'FAST FROG', 'CROAK'];
            const bw = Math.min(W - 2, 12);
            for (const x of [-bw / 2 + .5, bw / 2 - .5]) f.put('cyl', x, H + 2.2, z0, .25, 4.4, .25, P.ink);
            f.put('detail', 0, H + 5, z0 - .1, bw + .4, 4.4, .2, P.ink);
            const tag = this.pick(tags);
            f.plane(this.atlas.graffiti(tag, this.graffitiColors(tag)), 0, H + 5, z0 + .06, bw, 4, 0, true); // in front of the board face (z0 + .02)
            f.put('detail', 0, H + 5, z0 + .01, bw, 4, .02, this.pick([P.sky, P.sun, P.coral]));
        }
        const [dx, dz] = f.to(W * .3, front + 1.4);
        const entry = { id: this.restaurants.length + this.shops.length + 1, name, address: this.address(ctx, ry, index), door: { x: dx, y: this.yOff, z: dz }, block: [ctx.i, ctx.j] };
        (isFood ? this.restaurants : this.shops).push(entry);
    }

    // UNIHOP (clothes): a tall glass front lit up like a lantern, a long red
    // sign, the square red logo up the corner and a logo box on the roof.
    buildUnihopFront(f, ctx, index, ry, W, H, front, z0, D, floors, fh) {
        const RED = 0xe8202a;
        const logo = this.atlas.region('unihop-logo', 4, (g, x, y, w, h) => drawUnihopLogo(g, x, y, w, h));
        // two-storey glass front with white mullions
        f.put('trim', 0, 3.2, front + .05, W - .8, 6, .12, P.glassLight);
        f.glow(0, 3.2, front + .115, W - 1, 5.8, .008, 0, 1);
        for (let x = -W / 2 + .6; x < W / 2; x += 2.2) f.put('trim', x, 3.2, front + .12, .18, 6, .1, P.white);
        f.put('trim', 0, 3.3, front + .12, W - .8, .2, .1, P.white);
        f.put('trim', 0, 1.35, front + .14, 2.4, 2.6, .1, RED);                       // big red doors
        f.put('trim', 0, 6.6, front + .2, W - .6, 1.2, .3, RED);                       // sign band
        f.plane(this.atlas.sign('UNIHOP', RED, P.white, 'LIFEHOP · CLOTHES FOR FROGS'), 0, 6.6, front + .37, Math.min(10, W - 2), Math.min(10, W - 2) / 4);
        f.plane(logo, W / 2 - 2.4, 10.2, front + .14, 3.6, 3.6);                       // square logo up the corner
        { const [sx, sz] = f.to(0, front + 3); this.lightSpots.push([sx, sz, W * .8, '255,235,225', 1]); }
        // rooftop logo cube
        f.put('detail', 0, H + 2.4, z0, 4.4, 4.4, 4.4, RED);
        f.plane(logo, 0, H + 2.4, z0 + 2.22, 4.2, 4.2);
        for (const x of [-1.6, 1.6]) f.put('cyl', x, H + .1, z0, .3, .4, .3, P.ink);
        // windows above the shop
        for (let k = 3; k < floors; k++) this.facadeWindows(f, 0, z0, W, D, k * fh + 3, P.glass, P.white, k);
        const [dx, dz] = f.to(0, front + 1.4);
        this.unihop = { id: 9001, name: 'UNIHOP', address: this.address(ctx, ry, index), door: { x: dx, y: this.yOff, z: dz }, block: [ctx.i, ctx.j], facing: ry };
        this.shops.push(this.unihop);
    }

    facadeWindows(f, x0, z0, W, D, y, glass, trim, floor) {
        const spacing = 2.8;
        const faces = [
            [W, (u) => [x0 + u, z0 + D / 2], 0],
            [W, (u) => [x0 - u, z0 - D / 2], Math.PI],
            [D, (u) => [x0 - W / 2, z0 + u], -Math.PI / 2],
            [D, (u) => [x0 + W / 2, z0 - u], Math.PI / 2],
        ];
        for (const [len, at, rot] of faces) {
            const n = Math.max(1, Math.floor((len - 1.5) / spacing));
            for (let k = 0; k < n; k++) {
                const u = -((n - 1) * spacing) / 2 + k * spacing;
                const [lx, lz] = at(u);
                const nx = Math.round(Math.sin(rot)), nz = Math.round(Math.cos(rot));
                f.put('trim', lx + nx * .05, y, lz + nz * .05, 1.7, 1.9, .1, trim, rot);
                f.put('trim', lx + nx * .1, y, lz + nz * .1, 1.3, 1.5, .08, (k + floor) % 5 === 0 ? P.glassLight : glass, rot);
                f.glow(lx + nx * .155, y, lz + nz * .155, 1.26, 1.46, .02, rot, .5);
            }
        }
    }

    buildSeasideHouse(f, lot, ctx, index, ry) {
        const W = lot - this.r(3, 6), D = lot - this.r(4, 7);
        const floors = this.ri(2, 3), fh = 3.2, H = floors * fh + .6, z0 = (lot - D) / 2 - 1.5;
        const accent = this.pick([P.cobalt, P.teal, P.sky, P.coral, P.sun]);
        f.solid(0, H / 2, z0, W, H, D, P.stucco);
        for (const [x, z, w, d] of [[0, -D / 2, W, .3], [0, D / 2, W, .3], [-W / 2, 0, .3, D], [W / 2, 0, .3, D]]) f.put('detail', x, H + .45, z0 + z, w, .9, d, P.stucco);
        this.edgeRing(f, H - .08, z0, W, D, .15, .16, accent);
        // Upper terrace on top of a smaller second volume.
        if (this.chance(.6)) {
            f.solid(-W / 4, H + 1.6, z0 - D / 6, W / 2, 3.2, D / 2, P.stucco);
            f.put('detail', -W / 4, H + 3.075, z0 - D / 6, W / 2 + .4, .25, D / 2 + .4, accent);
        }
        const front = z0 + D / 2;
        f.put('trim', 0, 1.3, front + .06, 1.4, 2.6, .12, accent);
        f.put('trim', 0, 2.75, front + .08, 1.9, .35, .12, P.white);
        for (let k = 0; k < floors; k++) {
            const y = 1.8 + k * fh;
            for (const x of [-W / 3, W / 3]) {
                f.put('trim', x, y, front + .05, 1.4, 1.7, .1, P.glass);
                f.glow(x, y, front + .105, 1.36, 1.66, .008, 0, .5);
                for (const s of [-1, 1]) f.put('trim', x + s * 1, y, front + .09, .55, 1.8, .08, accent);
            }
        }
        this.facadeWindows(f, 0, z0, W, D, 1.8 + (floors - 1) * fh, P.glass, P.white, 1);
        // Bougainvillea over the door.
        for (let k = 0; k < 4; k++) f.put('ball', this.r(-1.5, 1.5), 3 + this.r(0, 1.2), front + .5, 1.2, .9, .8, k % 2 ? P.pink : 0xd94fa0);
        const [px, pz] = f.to(W / 2 + 1.2, front + 1.4);
        this.palm(px, pz, this.r(.85, 1.1));
        const [dx, dz] = f.to(0, front + 1.4);
        this.houses.push({ id: this.houses.length + 1, address: this.address(ctx, ry, index), door: { x: dx, y: this.yOff, z: dz }, block: [ctx.i, ctx.j] });
    }

    // --- special blocks --------------------------------------------------
    buildPlaza(ctx) {
        const S = ctx.inner + CITY.sidewalk * 2 - 1;
        const tex = checkerTexture(P.coral, P.cream, 2); tex.repeat.set(11, 11);
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(S, S), this.lit(toonMaterial({ map: tex })));
        floor.rotation.x = -Math.PI / 2; floor.position.set(ctx.cx, .13, ctx.cz); floor.receiveShadow = true;
        this.group.add(floor);
        // Fountain with a giant delivery-frog statue.
        const { cx, cz } = ctx;
        this.batches.cyl.add(cx, .45, cz, 14, .9, 14, P.stucco);
        this.batches.cyl.add(cx, .72, cz, 12.6, .4, 12.6, P.sea);
        this.boxBody(cx, .45, cz, 12, .9, 12, 0);
        this.batches.cyl.add(cx, 1.6, cz, 3, 2.4, 3, P.stucco);
        this.boxBody(cx, 1.4, cz, 2.6, 2.8, 2.6, 0);
        const sy = 2.8;
        this.batches.ball.add(cx, sy + 2.2, cz, 5.2, 4.2, 4.6, P.leaf);           // body
        this.batches.ball.add(cx, sy + 1.2, cz + .9, 3.8, 2, 2.8, 0xd7f5a0);         // belly
        for (const s of [-1, 1]) {
            this.batches.ball.add(cx + s * 1.3, sy + 4.4, cz + .6, 1.7, 1.7, 1.7, P.leaf);
            this.batches.ball.add(cx + s * 1.3, sy + 4.5, cz + 1.2, 1.1, 1.1, .6, P.white);
            this.batches.ball.add(cx + s * 1.3, sy + 4.5, cz + 1.45, .5, .5, .3, P.ink);
            this.batches.ball.add(cx + s * 2.3, sy + .5, cz + .8, 1.6, .8, 2.2, P.leaf);  // feet
        }
        this.batches.detail.add(cx, sy + 2.9, cz - 2.1, 2.8, 2.8, 1.4, P.tomato);   // delivery backpack
        this.batches.detail.add(cx, sy + 2.9, cz - 2.83, 1.8, .9, .06, P.white);
        this.batches.detail.add(cx, sy + 3.3, cz + 2.1, 1.8, .3, .4, P.tomato);      // mouth band
        this.boxBody(cx, sy + 2.3, cz, 5, 4.6, 5, 0);
        // Benches, palms, planters, lamps and the scooter rank.
        for (let k = 0; k < 8; k++) {
            const a = k / 8 * Math.PI * 2 + Math.PI / 8, r = 11.5;
            const bx = cx + Math.cos(a) * r, bz = cz + Math.sin(a) * r, rot = -a + Math.PI / 2;
            this.bench(bx, bz, rot, P.teal);
        }
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const px = cx + sx * 17, pz = cz + sz * 17;
            this.batches.cyl.add(px, .6, pz, 4, 1.2, 4, P.stucco);
            this.batches.cyl.add(px, 1.25, pz, 3.6, .1, 3.6, 0x7a5233);
            this.boxBody(px, .6, pz, 3.6, 1.2, 3.6, 0);
            this.palm(px, pz, 1.15);
        }
        for (const [sx, sz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) this.lamp(cx + sx * 19.5, cz + sz * 19.5);
        // Welcome arch billboard on the north edge.
        const arch = this.frame(cx, cz - 20.5, Math.PI);
        for (const s of [-1, 1]) arch.put('cyl', s * 7, 3.5, 0, .5, 7, .5, P.ink);
        arch.put('detail', 0, 7.6, 0, 15, 3, .4, P.ink);
        arch.plane(this.atlas.sign('UNFROG CITY', P.sky, P.white, 'FROG FOOD DELIVERY'), 0, 7.6, .22, 14.4, 2.6);
        const back = this.frame(cx, cz - 20.5, 0);
        back.plane(this.atlas.sign('UNFROG CITY', P.coral, P.white, 'HOP · DELIVER · REPEAT'), 0, 7.6, .22, 14.4, 2.6);
        for (const s of [-1, 1]) for (const t of [-1, 1]) this.scooterSpawns.push(new THREE.Vector3(cx + s * 6 + t * 1.5, .6, cz + 16));
        this.scooterSpawns.push(new THREE.Vector3(cx - 16, .6, cz), new THREE.Vector3(cx + 16, .6, cz));
    }

    bench(x, z, rot, color = P.wood) {
        const c = Math.cos(rot), s = Math.sin(rot);
        (this.benchSpots ||= []).push({ x, y: this.yOff, z, rot, taken: null });
        this.batches.detail.add(x, .55, z, 2.4, .16, .8, color, rot);
        this.batches.detail.add(x - s * .38, 1, z - c * .38, 2.4, .7, .12, color, rot);
        for (const k of [-1, 1]) this.batches.detail.add(x + c * k * 1, .28, z - s * k * 1, .12, .55, .7, P.ink, rot);
    }

    lamp(x, z) {
        this.batches.cyl.add(x, 2.6, z, .22, 5.2, .22, P.navy);
        this.batches.detail.add(x, 5.3, z, .9, .28, .9, P.navy);
        this.batches.ball.add(x, 5.05, z, .7, .55, .7, 0xfff3b0);
        this.lampSpots.push([x, z, this.yOff]);
        this.lightSpots.push([x, z, 9, '255,200,120', 1]);
    }

    buildPark(ctx) {
        const { cx, cz, inner } = ctx, half = inner / 2;
        this.batches.flat.add(cx, .08, cz, inner, .16, inner, P.grass);
        this.batches.flat.add(cx, .17, cz, 3, .04, inner, P.sand);
        this.batches.flat.add(cx, .17, cz, inner, .04, 3, P.sand);
        this.batches.cyl.add(cx, .18, cz, 9, .06, 9, P.sand);
        // Gazebo.
        this.batches.cyl.add(cx, .4, cz, 7, .5, 7, P.stucco);
        for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; this.batches.cyl.add(cx + Math.cos(a) * 3, 2, cz + Math.sin(a) * 3, .25, 3.2, .25, P.white); }
        this.batches.cone.add(cx, 4.3, cz, 8.4, 2.2, 8.4, P.coral);
        this.boxBody(cx, .4, cz, 6.5, .5, 6.5);
        const f = this.frame(cx, cz, 0);
        for (let k = 0; k < 14; k++) {
            const x = this.r(-half + 2, half - 2), z = this.r(-half + 2, half - 2);
            if (Math.abs(x) < 3.5 || Math.abs(z) < 3.5) continue;
            this.tree(f, x, z, this.r(.9, 1.4), this.chance(.3) ? 'pine' : 'round');
        }
        for (const [x, z, r] of [[-7, -2.5, 0], [7, 2.5, Math.PI], [2.5, -7, Math.PI / 2], [-2.5, 7, -Math.PI / 2]]) this.bench(cx + x, cz + z, r, P.wood);
        for (let k = 0; k < 10; k++) this.batches.ball.add(cx + this.r(-half + 1, half - 1), .4, cz + this.r(-half + 1, half - 1), 1.2, .6, 1.2, this.pick([P.pink, P.sun, P.coral, P.lilac]));
    }

    buildSkatePark(ctx) {
        const { cx, cz, inner } = ctx, half = inner / 2;
        const tex = checkerTexture(0xc7c0e8, 0xe6e1f7, 2); tex.repeat.set(10, 10);
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(inner, inner), this.lit(toonMaterial({ map: tex })));
        floor.rotation.x = -Math.PI / 2; floor.position.set(cx, .17, cz); floor.receiveShadow = true;
        this.group.add(floor);
        // Ramps: tilted solid slabs with colliders.
        const ramp = (x, z, ry, len, rise, width, color) => {
            const angle = Math.atan2(rise, len), l = Math.hypot(rise, len);
            const c = Math.cos(ry), s = Math.sin(ry);
            const y = rise / 2;
            this.batches.solid.add(cx + x, y, cz + z, width, .5, l, color, ry, -angle);
            const body = new CANNON.Body({ mass: 0, material: this.physics.groundMaterial, collisionFilterGroup: this.physics.FILTER_TERRAIN });
            body.addShape(new CANNON.Box(new CANNON.Vec3(width / 2, .25, l / 2)));
            body.position.set(cx + x, y, cz + z);
            body.quaternion.setFromEuler(-angle, ry, 0, 'YXZ');
            this.stream(body);
            // Deck behind the ramp top.
            const bx = cx + x - s * (len / 2 + 2) * -1, bz = cz + z - c * (len / 2 + 2) * -1;
            this.batches.solid.add(bx, rise / 2, bz, width, rise, 4, P.stucco, ry);
            this.boxBody(bx, rise / 2, bz, width, rise, 4, ry);
        };
        ramp(-half + 6, 0, -Math.PI / 2, 6, 2.6, 14, P.coral);
        ramp(half - 6, 0, Math.PI / 2, 6, 2.6, 14, P.coral);
        ramp(0, -half + 6, Math.PI, 7, 3.2, 12, P.teal);
        // Grind rails and a funbox.
        for (const z of [-4, 4]) {
            this.batches.detail.add(cx, 1, cz + z, 10, .14, .14, P.sun);
            for (const x of [-4.5, 4.5]) this.batches.cyl.add(cx + x, .5, cz + z, .12, 1, .12, P.ink);
        }
        this.batches.solid.add(cx, .6, cz + 10, 8, 1.2, 4, P.grape);
        this.boxBody(cx, .6, cz + 10, 8, 1.2, 4);
        // Graffiti walls.
        const tags = ['SKATE OR CROAK', 'FROG GANG', 'HOP CITY', 'RIBBIT'];
        for (const [x, z, ry] of [[0, half - .6, Math.PI], [-half + .6, -half / 2, Math.PI / 2]]) {
            const f = this.frame(cx + x, cz + z, ry);
            f.solid(0, 2, 0, 16, 4, .8, P.stucco);
            const tag = this.pick(tags);
            f.plane(this.atlas.graffiti(tag, this.graffitiColors(tag)), 0, 2.1, .45, 15, 3.6, 0, true);
        }
    }

    buildStreetFurniture(ctx) {
        const { cx, cz } = ctx, half = CITY.block / 2;
        const residential = ctx.kind === 'houses';
        // Lamps at corners, trees along the sidewalk, hydrants, bins.
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.lamp(cx + sx * (half - 1.2), cz + sz * (half - 1.2));
        if (residential || ctx.kind === 'seaside') {
            for (let k = -1; k <= 1; k += 2) {
                for (const side of [-1, 1]) {
                    const x = cx + k * 11, z = cz + side * (half - 1.4);
                    if (ctx.kind === 'seaside') this.palm(x, z, .9);
                    else { const r = this.r(0, 1); if (r < .3) this.palm(x, z, .75); else if (r < .45) this.frangipani(this.frame(x, z, 0), 0, 0, .85); else this.tree(this.frame(x, z, 0), 0, 0, .85); }
                }
            }
        }
        if (this.chance(.6)) {
            const x = cx + this.r(-half + 3, half - 3), z = cz + (this.chance(.5) ? -1 : 1) * (half - 1.1);
            this.batches.cyl.add(x, .45, z, .5, .9, .5, P.tomato);
            this.batches.ball.add(x, .95, z, .5, .4, .5, P.tomato);
        }
        if (this.chance(.5)) {
            const x = cx + (this.chance(.5) ? -1 : 1) * (half - 1.1), z = cz + this.r(-half + 3, half - 3);
            this.batches.cyl.add(x, .6, z, .9, 1.2, .9, P.teal);
        }
        // Parked cars along the curb on random sides.
        for (const side of ['n', 's', 'e', 'w']) {
            if (!this.chance(.45)) continue;
            const count = this.ri(1, 3);
            for (let k = 0; k < count; k++) {
                const u = this.r(-half + 5, half - 5);
                // Tight to the curb: clear of the driving lane.
                if (side === 'n') this.car(cx + u, cz - half - 1.35, Math.PI / 2);
                else if (side === 's') this.car(cx + u, cz + half + 1.35, -Math.PI / 2);
                else if (side === 'e') this.car(cx + half + 1.35, cz + u, 0);
                else this.car(cx - half - 1.35, cz + u, Math.PI);
            }
        }
    }

    car(x, z, ry) {
        const color = this.pick(CAR_COLORS), van = this.chance(.25);
        if (inRiver(x, z) || inRiver(x, z + 2.4) || inRiver(x, z - 2.4)) return;
        const ys = [roadY(x - 2.6, z - 2.6), roadY(x + 2.6, z - 2.6), roadY(x - 2.6, z + 2.6), roadY(x + 2.6, z + 2.6)];
        if (Math.max(...ys) - Math.min(...ys) > .05) return; // on a hill road: no parking
        const keepY = this.yOff; this.yOff = Batch.yOff = ys[0];
        this.parkedCars.push({ x, z });
        const f = this.frame(x, z, ry);
        if (van) {
            f.solid(0, 1.5, 0, 2.3, 2.4, 4.8, color);
            f.put('detail', 0, 2.1, 2.42, 2, .9, .06, P.glass);
            f.put('detail', 1.16, 1.6, -.6, .06, 1.2, 2.6, P.white);
        } else {
            f.solid(0, .85, 0, 2.2, 1, 4.4, color);
            f.put('detail', 0, 1.65, -.2, 1.9, .8, 2.3, color);
            f.put('detail', 0, 1.65, .97, 1.7, .62, .06, P.glass);
            f.put('detail', 0, 1.65, -1.37, 1.7, .62, .06, P.glass);
            for (const s of [-1, 1]) f.put('detail', s * .96, 1.65, -.2, .06, .6, 2, P.glass);
        }
        for (const s of [-1, 1]) for (const t of [-1, 1]) f.put('cyl', s * 1.05, .42, t * (van ? 1.6 : 1.35), .84, .36, .84, P.ink, 0, Math.PI / 2);
        for (const s of [-1, 1]) f.put('detail', s * .7, .9, van ? 2.42 : 2.21, .4, .25, .06, 0xfff3b0);
        this.yOff = Batch.yOff = keepY;
    }

    // --- roads -----------------------------------------------------------
    buildRoads() {
        const P2 = CITY.pitch, half = CITY.block / 2, roadHalf = (P2 - CITY.block) / 2;
        const xs = [], zs = [];
        for (let i = CITY.minI; i <= CITY.maxI + 1; i++) xs.push((i - .5) * P2);
        for (let j = CITY.minJ; j <= CITY.maxJ + 1; j++) zs.push((j - .5) * P2);
        const z0 = (CITY.minJ - .5) * P2 - roadHalf, z1 = (CITY.maxJ + .5) * P2 + roadHalf;
        const x0 = (CITY.minI - .5) * P2 - roadHalf, x1 = (CITY.maxI + .5) * P2 + roadHalf;
        // Road markings lie on the road surface (tilted on the hill roads).
        const mark = (x, y, z, sx, sy, sz, color) => {
            if (inRiver(x, z)) return;
            const gy = roadY(x, z);
            const tx = Math.atan((roadY(x + 1, z) - roadY(x - 1, z)) / 2), tz = Math.atan((roadY(x, z + 1) - roadY(x, z - 1)) / 2);
            this.batches.flat.add(x, y + gy, z, sx, sy, sz, color, 0, -tz, tx);
        };
        // Centre dashes along each road segment between intersections.
        for (const x of xs) for (let j = CITY.minJ; j <= CITY.maxJ; j++) {
            for (let d = -half + 3; d < half - 2; d += 6) mark(x, .02, j * P2 + d, .35, .04, 3, P.white);
        }
        for (const z of zs) for (let i = CITY.minI; i <= CITY.maxI; i++) {
            for (let d = -half + 3; d < half - 2; d += 6) mark(i * P2 + d, .02, z, 3, .04, .35, P.white);
        }
        this.buildHillRoads();
        // Crosswalks on each side of every intersection.
        for (const x of xs) for (const z of zs) {
            for (const [ox, oz, along] of [[0, -roadHalf - 1.5, 'x'], [0, roadHalf + 1.5, 'x'], [-roadHalf - 1.5, 0, 'z'], [roadHalf + 1.5, 0, 'z']]) {
                const cxw = x + ox, czw = z + oz;
                if (czw < z0 || czw > z1 + 8 || cxw < x0 || cxw > x1) continue;
                for (let k = -3; k <= 3; k++) {
                    if (along === 'x') mark(cxw + k * 2, .025, czw, 1.1, .04, 3, P.white);
                    else mark(cxw, .025, czw + k * 2, 3, .04, 1.1, P.white);
                }
            }
        }
        // (Working traffic lights are built and run by TrafficSystem.)
    }

    // Roads on raised ground: crossings and level segments are filled up to
    // their height; a segment between two heights is a ramp (a wedge on top
    // of any fill), with a tilted slab to drive on.
    buildHillRoads() {
        const NX = CITY.maxI - CITY.minI + 1, NZ = CITY.maxJ - CITY.minJ + 1;
        const R = CITY.pitch - CITY.block, L = CITY.block, asphalt = P.asphalt;
        const fill = (x, z, sx, sz, h) => { if (h <= 0) return; this.batches.solid.add(x, h / 2, z, sx, h, sz, asphalt); this.boxBody(x, h / 2, z, sx, h, sz); };
        const ramp = (x, z, a, b, yaw, sx) => { // rising from a to b along yaw
            const lo = Math.min(a, b), hi = Math.max(a, b), up = b > a ? yaw : yaw + Math.PI;
            fill(x, z, Math.abs(Math.sin(yaw)) > .5 ? L : R, Math.abs(Math.sin(yaw)) > .5 ? R : L, lo);
            this.batches.wedge.add(x, lo, z, sx, hi - lo, L, asphalt, up);
            const len = Math.hypot(L, hi - lo), body = new CANNON.Body({ mass: 0, material: this.physics.groundMaterial, collisionFilterGroup: this.physics.FILTER_TERRAIN });
            body.addShape(new CANNON.Box(new CANNON.Vec3(sx / 2, .3, len / 2)));
            const n = Math.cos(Math.atan2(hi - lo, L)) * .3;
            body.position.set(x, (lo + hi) / 2 - n, z); body.quaternion.setFromEuler(-Math.atan2(hi - lo, L), up, 0, 'YXZ');
            this.stream(body);
        };
        for (let kx = 0; kx <= NX; kx++) for (let kz = 0; kz <= NZ; kz++) {
            const x = nodeX(kx), z = nodeZ(kz), h = nodeLevel(kx, kz);
            fill(x, z, R, R, h);
            if (kz < NZ) { // north-south segment to the next crossing
                const a = h, b = nodeLevel(kx, kz + 1), mz = z + CITY.pitch / 2;
                if (a === b) fill(x, mz, R, L, a); else ramp(x, mz, a, b, 0, R);
            }
            if (kx < NX) { // east-west
                const a = h, b = nodeLevel(kx + 1, kz), mx = x + CITY.pitch / 2;
                if (a === b) fill(mx, z, L, R, a); else ramp(mx, z, a, b, Math.PI / 2, R);
            }
        }
    }

    buildSeaside() {
        const P2 = CITY.pitch, w = CITY.edge * 2;
        const promZ0 = (CITY.maxJ + .5) * P2 + (P2 - CITY.block) / 2; // after last road
        // Promenade paving with a checker band and railing.
        this.batches.flat.add(0, .07, (promZ0 + CITY.shoreZ) / 2, w, .14, CITY.shoreZ - promZ0, P.cream);
        for (let x = -CITY.edge + 1; x < CITY.edge; x += 2) {
            this.batches.flat.add(x, .16, promZ0 + 1.5, 1, .04, 1, (Math.round(x / 2) % 2) ? P.coral : P.white);
        }
        for (let x = -CITY.edge + 2; x < CITY.edge - 1; x += 3) this.batches.cyl.add(x, .6, CITY.shoreZ - .4, .14, 1.2, .14, P.white);
        this.batches.detail.add(0, 1.2, CITY.shoreZ - .4, w - 4, .14, .14, P.white);
        this.batches.detail.add(0, .7, CITY.shoreZ - .4, w - 4, .1, .1, P.white);
        // Gap in the railing for steps down to the beach every 60 units.
        for (let x = -CITY.edge + 30; x < CITY.edge; x += 60) {
            this.batches.detail.add(x, .3, CITY.shoreZ + .8, 4, .3, 1.6, P.cream);
        }
        for (let x = -CITY.edge + 10; x < CITY.edge - 5; x += 16) {
            const plant = () => this.palm(x + this.r(-2, 2), promZ0 + 6 + this.r(-1, 1), this.r(.9, 1.2));
            if (Math.abs(x - RIVER.x) < RIVER.half + 4) this.dryRun(plant); else plant();
        }
        // Beach umbrellas, towels and a lifeguard tower.
        for (let k = 0; k < 26; k++) {
            const x = this.r(-CITY.edge + 8, CITY.edge - 8), z = this.r(CITY.shoreZ + 5, CITY.beachEndZ - 4);
            const c = this.pick([P.coral, P.sky, P.sun, P.teal, P.pink]);
            const towel = this.pick([P.white, P.sun, P.mint]), turn = this.r(-.4, .4);
            if (Math.abs(x - RIVER.x) < RIVER.half + 3) continue;
            this.batches.cyl.add(x, 1.4, z, .12, 2.8, .12, P.white);
            this.batches.cone.add(x, 2.9, z, 4, .9, 4, c);
            this.batches.flat.add(x + 1.6, .03, z + .5, 1.4, .05, 2.6, towel, turn);
        }
        const lx = 40, lz = CITY.shoreZ + 14;
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.batches.cyl.add(lx + a, 2, lz + b, .2, 4, .2, P.white);
        this.batches.solid.add(lx, 4.6, lz, 3, 1.6, 3, P.tomato);
        this.batches.cone.add(lx, 6.2, lz, 4, 1.4, 4, P.white);
        this.boxBody(lx, 4.6, lz, 3, 1.6, 3);
        // A long pier into the sea.
        const pierX = -120, pierLen = 80;
        this.batches.solid.add(pierX, -.2, CITY.beachEndZ + pierLen / 2 - 4, 6, .4, pierLen, P.wood);
        this.boxBody(pierX, -.2, CITY.beachEndZ + pierLen / 2 - 4, 6, .4, pierLen, 0, true);
        for (let z = CITY.beachEndZ; z < CITY.beachEndZ + pierLen - 4; z += 6) for (const s of [-1, 1]) this.batches.cyl.add(pierX + s * 2.7, -3, z, .4, 6, .4, 0x7a5233);
        for (const s of [-1, 1]) this.batches.detail.add(pierX + s * 2.85, .7, CITY.beachEndZ + pierLen / 2 - 4, .14, .14, pierLen, P.white);

        // Sea.
        const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1100, 1, 1), null);
        water.rotation.x = -Math.PI / 2;
        water.position.set(0, CITY.waterY, CITY.shoreZ + 540);
        water.name = 'City water';
        this.water = water;
        this.group.add(water);

        // Wind turbines out at sea, like a postcard horizon.
        for (let k = 0; k < 9; k++) {
            const x = -380 + k * 95 + this.r(-20, 20), z = 560 + this.r(-40, 60), s = this.r(.9, 1.2);
            this.batches.farBox.add(x, 22 * s - 3, z, 1.4 * s, 50 * s, 1.4 * s, P.white);
            // Rotor = 3 blades + nose merged into one mesh (one draw call).
            const parts = [];
            for (let b = 0; b < 3; b++) {
                const blade = new THREE.BoxGeometry(1.4 * s, 18 * s, .4);
                blade.translate(0, 9 * s, 0); blade.rotateZ(b * Math.PI * 2 / 3);
                parts.push(blade.toNonIndexed());
            }
            parts.push(new THREE.SphereGeometry(1.3 * s, 10, 8).toNonIndexed());
            for (const part of parts) part.deleteAttribute('uv');
            const hub = new THREE.Mesh(mergeGeometries(parts), this.turbineMaterial ||= Object.assign(toonMaterial({ color: P.white }), { fog: false }));
            hub.position.set(x, 47 * s - 3, z + 1.2);
            this.group.add(hub);
            this.animated.push({ object: hub, speed: this.r(.5, .9) });
        }
        // Sailboats.
        for (let k = 0; k < 6; k++) {
            const x = this.r(-300, 300), z = this.r(380, 520);
            this.batches.detail.add(x, CITY.waterY + .4, z, 2.4, 1, 6, P.white);
            this.batches.cyl.add(x, CITY.waterY + 5, z, .2, 9, .2, P.ink);
            this.batches.cone.add(x, CITY.waterY + 5, z - 1, .3, 7, 4, this.pick([P.coral, P.white, P.sun]), Math.PI / 2);
        }
    }

    buildBackdrop() {
        // Distant skyline beyond the north wall (no colliders).
        for (let k = 0; k < 40; k++) {
            const x = -560 + k * 28 + this.r(-6, 6), z = -CITY.edge - 50 - this.r(0, 140);
            const h = this.r(30, 110), w = this.r(14, 26);
            const color = this.pick([0xa9c7f2, 0xc4d6f5, 0xd9e4fb, 0xb8b2ee, 0xe6dcff]);
            this.batches.farBox.add(x, h / 2, z, w, h, w, color);
            for (let y = 6; y < h - 4; y += 7) this.batches.farBox.add(x, y, z + w / 2 + .05, w * .7, 1.4, .1, 0x8fb0e6);
        }
        // Green hills on the far sides.
        for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) {
            if (sx < 0) { this.r(); this.r(); this.r(); this.r(); this.rng(); continue; } // west: countryside now (keeps the RNG in step)
            this.batches.farBall.add(sx * (CITY.edge + 90 + this.r(0, 120)), -10, -260 + k * 100, this.r(160, 240), this.r(60, 100), this.r(120, 180), this.pick([0x9ed98a, 0x86cf78, 0xa9e095]));
        }
    }

    buildSky() {
        const cloudMaterials = this.cloudMaterials = [1, 2, 3, 4].map(seed => new THREE.SpriteNodeMaterial({ map: cloudTexture(seed), transparent: true, alphaTest: .5, fog: false, depthWrite: false }));
        for (let k = 0; k < 22; k++) {
            const a = this.r(0, Math.PI * 2), r = this.r(650, 950);
            const material = cloudMaterials[k % cloudMaterials.length];
            const sprite = new THREE.Sprite(material);
            const s = this.r(120, 220);
            sprite.scale.set(s, s / 2, 1);
            sprite.position.set(Math.cos(a) * r, this.r(110, 260), Math.sin(a) * r);
            sprite.renderOrder = -1;
            this.group.add(sprite);
            this.cloudSprites.push(sprite);
            this.animated.push({ cloud: sprite, angle: a, radius: r, speed: this.r(.002, .006) });
        }
    }

    update(dt) {
        if (this.river) {
            const r = this.river, f = this.world.flood;
            RIVER.level = RIVER.base + Math.min(1, (f?.level || 0) / .85) * 1.1;
            r.float.position.y += (RIVER.level - r.float.position.y) * Math.min(1, dt * 2);
            const storm = this.world.environment?.state?.rain || 0;
            r.tex.offset.y += dt * (.05 + storm * .12);
            r.logZ += dt * (1.1 + storm * 2.2);
            if (r.logZ > RIVER.z1 - 30) r.logZ = RIVER.z0 + 10;
            r.log.position.z = r.logZ; r.log.position.y = .05 + Math.sin(performance.now() * .0015) * .04;
            r.log.rotation.x = Math.sin(r.logZ * .05) * .3;
        }
        for (const a of this.animated) {
            if (a.object) a.object.rotation.z -= a.speed * dt;
            else if (a.cloud) {
                a.angle += a.speed * dt;
                a.cloud.position.x = Math.cos(a.angle) * a.radius;
                a.cloud.position.z = Math.sin(a.angle) * a.radius;
            }
        }
    }
}

// The UNIHOP logo: a red square with the name stacked in white (and two
// little frog eyes peeking over the top edge, because it's a frog shop).
export function drawUnihopLogo(g, x, y, w, h) {
    const s = Math.min(w, h), ox = x + (w - s) / 2, oy = y + (h - s) / 2;
    g.fillStyle = '#e8202a';
    g.beginPath(); g.roundRect(ox + s * .04, oy + s * .14, s * .92, s * .84, s * .06); g.fill();
    for (const ex of [.32, .68]) {
        g.fillStyle = '#e8202a'; g.beginPath(); g.arc(ox + s * ex, oy + s * .16, s * .12, Math.PI, 0); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ox + s * ex, oy + s * .15, s * .07, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#15131c'; g.beginPath(); g.arc(ox + s * ex, oy + s * .15, s * .035, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${s * .3}px "Arial Black", Outfit, Arial, sans-serif`;
    g.fillText('UNI', ox + s / 2, oy + s * .4);
    g.fillText('HOP', ox + s / 2, oy + s * .74);
}
