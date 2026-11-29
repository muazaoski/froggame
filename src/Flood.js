// Floods (banjir): a long, heavy storm floods three low crossroads. Cars
// stall in the water and scooters crawl through it, but frogs swim, fast,
// so the flooded streets become your shortcut. Riding or swimming through
// flood water soaks the food in your bag unless you fitted the Dry Bag
// Liner (garage). The water drains slowly once the storm passes.
//
// Each zone is a cross of two road rectangles; the water is one flat
// translucent plane per rectangle with a scrolling ripple texture, so a
// flood costs six draw calls and a few point-in-box tests per frame.
import * as THREE from 'three/webgpu';
import { CITY } from './CityGenerator.js';

const CROSSINGS = [[-2, 1], [2, -2], [-3, -3]]; // (i, j) of the road crossing south-east of block (i, j)
const ARM = 54, HALF_ROAD = 9, MAX_LEVEL = .85;

export const FLOOD_RECTS = CROSSINGS.flatMap(([i, j]) => {
    const cx = i * CITY.pitch + CITY.pitch / 2, cz = j * CITY.pitch + CITY.pitch / 2;
    return [
        { x0: cx - ARM, x1: cx + ARM, z0: cz - HALF_ROAD, z1: cz + HALF_ROAD, cx, cz },
        { x0: cx - HALF_ROAD, x1: cx + HALF_ROAD, z0: cz - ARM, z1: cz + ARM, cx, cz },
    ];
});

export class Flood {
    constructor(world) {
        this.world = world;
        this.level = 0;
        this.storming = 0;   // seconds of heavy storm so far
        this.strokeIn = 0;
        const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('flood') : null;
        this.force = q !== null ? Number(q) || MAX_LEVEL : null; // ?flood=1 to test
    }

    inZone(x, z) {
        for (const r of FLOOD_RECTS) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return true;
        return false;
    }
    depthAt(x, z) { return this.level > .02 && this.inZone(x, z) ? this.level : 0; }

    build() {
        if (this.meshes) return;
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const g = c.getContext('2d');
        g.fillStyle = '#6f8f7a'; g.fillRect(0, 0, 128, 128);
        g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 2;
        for (let k = 0; k < 14; k++) { const x = Math.random() * 128, y = Math.random() * 128, r = 6 + Math.random() * 14; g.beginPath(); g.arc(x, y, r, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
        this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace;
        this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
        this.mat = new THREE.MeshBasicNodeMaterial({ map: this.tex, color: 0xbfd6c4, transparent: true, opacity: .78, depthWrite: false });
        this.meshes = FLOOD_RECTS.map(r => {
            const w = r.x1 - r.x0, d = r.z1 - r.z0;
            const tex = this.tex.clone(); tex.needsUpdate = true; tex.repeat.set(w / 10, d / 10);
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.mat);
            m.material = this.mat.clone(); m.material.map = tex;
            m.rotation.x = -Math.PI / 2; m.position.set((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
            m.renderOrder = 2; m.visible = false; m.name = 'Flood';
            m.raycast = () => {};
            this.world.scene.add(m);
            return m;
        });
    }

    update(dt) {
        const w = this.world, mix = w.environment?.mix || {};
        // A storm has to keep going for a while before the drains give up.
        const heavy = (mix.storm || 0) > .6 && (mix.rain || 0) > .8;
        this.storming = heavy ? this.storming + dt : Math.max(0, this.storming - dt * 2);
        const target = this.force ?? (this.storming > 20 ? MAX_LEVEL : 0);
        const rate = target > this.level ? .03 : .012; // rises in ~30 s, drains in ~70 s
        this.level += THREE.MathUtils.clamp(target - this.level, -rate * dt, rate * dt);

        if (this.level > .02 || this.meshes) {
            this.build();
            const show = this.level > .02;
            for (const m of this.meshes) {
                m.visible = show;
                m.position.y = this.level - .02;
                const t = m.material.map; t.offset.x += dt * .02; t.offset.y += dt * .013;
            }
        }
        this.updateFrog(dt);
    }

    // The local frog: swim in it, splash in and out, soak the bag.
    updateFrog(dt) {
        const w = this.world, frog = w.localFrog, p = frog?.body?.position;
        if (!p || frog.isDead || w.inGarage) { if (frog) frog.inFlood = false; return; }
        const riding = frog.isRidingScooter;
        const depth = this.depthAt(p.x, p.z);
        const wet = depth > .3;
        const swimming = wet && !riding;
        if (wet !== !!this.wasWet) {
            if (wet) w.audio?.playSpatial?.('splash', p, { volume: .8 });
            this.wasWet = wet;
        }
        frog.inFlood = swimming;
        // Swimming: World.js treats a frog in flood water as "underwater", so
        // Frog.js floats it at the surface and uses the swim controls.
        // Paddling / wading noises.
        if (wet) {
            const moving = Math.hypot(frog.body.velocity.x, frog.body.velocity.z) > 1.5;
            this.strokeIn -= dt;
            if (moving && this.strokeIn <= 0) { this.strokeIn = riding ? .35 : .55; w.audio?.playSpatial?.('splash_step', p, { volume: .55 }); }
            // Flood water gets into the bag unless it has the Dry Bag Liner.
            const d = w.deliveries;
            if (d?.jobs && !d.effects.drybag) for (const j of d.jobs) if (j.bag && j.stage !== 'pickup') j.bag.soak?.(dt);
        }
    }
}
