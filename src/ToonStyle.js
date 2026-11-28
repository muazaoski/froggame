// Cel-shaded "street art" look: banded toon lighting, cool lavender shade,
// bold ink outlines (ModelOutline.js) and flat saturated colour.
import * as THREE from 'three/webgpu';

// Ink-and-paint palette shared by the city, HUD accents and sky.
export const PALETTE = {
    ink: 0x15131c,
    stucco: 0xf6f0e4,
    cream: 0xfbe9c8,
    sand: 0xf3d9a4,
    coral: 0xff7a6b,
    salmon: 0xf6a191,
    tomato: 0xf25a3c,
    terracotta: 0xd9653b,
    sun: 0xffd23f,
    mustard: 0xf2b441,
    mint: 0x9fe3c5,
    teal: 0x23b5a5,
    sea: 0x1fb8d6,
    sky: 0x3d9bf5,
    cobalt: 0x2f5fd0,
    navy: 0x22306b,
    lilac: 0xb7a6f2,
    grape: 0x7c5cd6,
    pink: 0xff8fc4,
    leaf: 0x58c25a,
    grass: 0x8fd16a,
    forest: 0x2f9a52,
    asphalt: 0x6c6a86,
    curb: 0xe9e2d6,
    pavement: 0xd9d2c7,
    glass: 0x2d4f8f,
    glassLight: 0x9ad7ff,
    wood: 0xb5763f,
    white: 0xffffff,
};

let gradient = null;
// Three hard bands (shade / mid / lit). Nearest filtering keeps the steps crisp.
export function toonGradient() {
    if (gradient) return gradient;
    const data = new Uint8Array([92, 92, 92, 255, 178, 178, 178, 255, 255, 255, 255, 255]);
    gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
    return gradient;
}

export function toonMaterial(params = {}) {
    const material = new THREE.MeshToonNodeMaterial({ color: 0xffffff, ...params });
    material.gradientMap = toonGradient();
    return material;
}

// Convert a loaded (GLB) standard material into the toon look, keeping its
// colour, texture, emissive and transparency settings.
export function toonFromStandard(source) {
    const material = toonMaterial();
    for (const key of ['map', 'alphaMap', 'alphaTest', 'opacity', 'transparent', 'side', 'depthWrite', 'vertexColors', 'emissiveMap', 'name']) {
        if (source[key] !== undefined) material[key] = source[key];
    }
    if (source.color) material.color.copy(source.color);
    if (source.emissive) material.emissive.copy(source.emissive);
    if (source.emissiveIntensity !== undefined) material.emissiveIntensity = source.emissiveIntensity;
    return material;
}

// Canvas texture helpers ----------------------------------------------------

function canvasTexture(width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

const css = hex => '#' + hex.toString(16).padStart(6, '0');

export function checkerTexture(a = PALETTE.coral, b = PALETTE.cream, cells = 8) {
    const texture = canvasTexture(256, 256, (ctx, w, h) => {
        const s = w / cells;
        for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
            ctx.fillStyle = css((x + y) % 2 ? a : b);
            ctx.fillRect(x * s, y * s, s, s);
        }
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.NearestFilter;
    return texture;
}

// Bold sticker-style shop sign drawn into any canvas region.
export function drawSign(ctx, x, y, w, h, text, bg = PALETTE.coral, fg = PALETTE.white, sub = '') {
    const k = h / 160;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = css(PALETTE.ink); ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = css(bg); ctx.fillRect(8 * k, 8 * k, w - 16 * k, h - 16 * k);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let size = (sub ? 70 : 84) * k;
    ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    while (ctx.measureText(text).width > w - 40 * k && size > 20) { size -= 4; ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`; }
    ctx.lineJoin = 'round'; ctx.lineWidth = 14 * k; ctx.strokeStyle = css(PALETTE.ink);
    const ty = sub ? 66 * k : h / 2 + 4 * k;
    ctx.strokeText(text, w / 2, ty); ctx.fillStyle = css(fg); ctx.fillText(text, w / 2, ty);
    if (sub) {
        ctx.font = `800 ${30 * k}px Arial, sans-serif`; ctx.fillStyle = css(PALETTE.ink);
        ctx.fillText(sub, w / 2, 126 * k);
    }
    ctx.restore();
}

export function signTexture(text, bg = PALETTE.coral, fg = PALETTE.white, sub = '') {
    return canvasTexture(512, 160, (ctx, w, h) => drawSign(ctx, 0, 0, w, h, text, bg, fg, sub));
}

// Spray-paint style tag drawn into any canvas region (transparent background).
export function drawGraffiti(ctx, x, y, w, h, text, colors = [PALETTE.pink, PALETTE.sun, PALETTE.teal]) {
    const k = h / 256;
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(-.08);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let size = 112 * k;
    ctx.font = `italic 900 ${size}px "Arial Black", Impact, sans-serif`;
    while (ctx.measureText(text).width > w - 50 * k && size > 20) { size -= 4; ctx.font = `italic 900 ${size}px "Arial Black", Impact, sans-serif`; }
    ctx.lineJoin = 'round';
    ctx.lineWidth = 34 * k; ctx.strokeStyle = css(PALETTE.ink); ctx.strokeText(text, 0, 0);
    ctx.lineWidth = 18 * k; ctx.strokeStyle = css(colors[1]); ctx.strokeText(text, 0, 0);
    const g = ctx.createLinearGradient(0, -50 * k, 0, 50 * k); g.addColorStop(0, css(colors[0])); g.addColorStop(1, css(colors[2]));
    ctx.fillStyle = g; ctx.fillText(text, 0, 0);
    ctx.restore();
}

// One canvas holding every sign/tag so the whole city's lettering is drawn
// by a couple of merged meshes instead of one mesh + texture per sign.
export class SignAtlas {
    constructor(width = 2048, height = 2048, cellW = 512, cellH = 128) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width; this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d');
        this.cellW = cellW; this.cellH = cellH;
        this.cols = Math.floor(width / cellW); this.rows = Math.floor(height / cellH);
        this.next = 0; this.cache = new Map();
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.texture.anisotropy = 8;
    }
    // Reserve `rows` stacked cells; returns UV rect {u0,v0,u1,v1}.
    region(key, rows, draw) {
        if (this.cache.has(key)) return this.cache.get(key);
        let col = this.next % this.cols, row = Math.floor(this.next / this.cols);
        if (row + rows > this.rows) return null;
        // Keep multi-row items in one column.
        this.next += 1;
        if (rows > 1) {
            // Claim the cells below in the same column by marking them used.
            this.used ||= new Set();
            for (let r = 1; r < rows; r++) this.used.add((row + r) * this.cols + col);
        }
        while (this.used?.has(this.next)) this.next++;
        const pad = 3, x = col * this.cellW, y = row * this.cellH, w = this.cellW, h = this.cellH * rows;
        draw(this.ctx, x + pad, y + pad, w - pad * 2, h - pad * 2);
        const W = this.canvas.width, H = this.canvas.height;
        const rect = { u0: (x + pad) / W, u1: (x + w - pad) / W, v0: 1 - (y + h - pad) / H, v1: 1 - (y + pad) / H };
        this.cache.set(key, rect);
        this.texture.needsUpdate = true;
        return rect;
    }
    sign(text, bg, fg = PALETTE.white, sub = '') {
        return this.region(`s|${text}|${bg}|${fg}|${sub}`, 1, (ctx, x, y, w, h) => drawSign(ctx, x, y, w, h, text, bg, fg, sub));
    }
    graffiti(text, colors) {
        return this.region(`g|${text}|${colors.join(',')}`, 2, (ctx, x, y, w, h) => drawGraffiti(ctx, x, y, w, h, text, colors));
    }
}

// Hand-drawn cloud: puffs with ink outline and a lavender belly.
export function cloudTexture(seed = 1) {
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    return canvasTexture(512, 256, (ctx, w, h) => {
        const puffs = [];
        const n = 5 + Math.floor(rnd() * 4);
        for (let i = 0; i < n; i++) {
            const t = i / (n - 1);
            puffs.push({ x: 70 + t * (w - 140) + (rnd() - .5) * 30, y: 150 - Math.sin(t * Math.PI) * (40 + rnd() * 40), r: 38 + Math.sin(t * Math.PI) * 40 + rnd() * 18 });
        }
        const shape = (grow) => { ctx.beginPath(); for (const p of puffs) { ctx.moveTo(p.x + p.r + grow, p.y); ctx.arc(p.x, p.y, p.r + grow, 0, Math.PI * 2); } ctx.rect(70 - grow, 150 - 10, w - 140 + grow * 2, 40 + grow); };
        ctx.fillStyle = css(PALETTE.ink); shape(6); ctx.fill();
        ctx.fillStyle = '#ffffff'; shape(0); ctx.fill();
        ctx.save(); shape(0); ctx.clip();
        ctx.fillStyle = '#c9c4f5'; ctx.fillRect(0, 165, w, h);
        ctx.restore();
    });
}

// Spray-paint style tag for walls and billboards.
export function graffitiTexture(text, colors = [PALETTE.pink, PALETTE.sun, PALETTE.teal]) {
    return canvasTexture(512, 256, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); drawGraffiti(ctx, 0, 0, w, h, text, colors); });
}
