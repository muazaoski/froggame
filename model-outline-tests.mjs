import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PerspectiveCamera, Color } from 'three/webgpu';
import { float, texture, uniform, vec4 } from 'three/tsl';
import { DepthTexture } from 'three/webgpu';
import { modelOutline } from './src/ModelOutline.js';
import { Config } from './src/Config.js';

const source = fs.readFileSync('src/ModelOutline.js', 'utf8');
// Execute the actual edge-pair expression with scalar node arithmetic, so the
// slope rejection tests don't just repeat an unrelated reference algorithm.
class Scalar {
    constructor(value) { this.value = value; }
    sub(other) { return new Scalar(this.value - (other.value ?? other)); }
    max(other) { return new Scalar(Math.max(this.value, other.value ?? other)); }
    min(other) { return new Scalar(Math.min(this.value, other.value ?? other)); }
    abs() { return new Scalar(Math.abs(this.value)); }
    mul(other) { return new Scalar(this.value * (other.value ?? other)); }
}
const expression = source.slice(source.indexOf('const edgePair ='), source.indexOf('const jump ='));
const pair = (center, a, b, slopeRejection = 1) => new Function('center', 'settings', `${expression}; return edgePair;`)(new Scalar(center), { slopeRejection })(new Scalar(a), new Scalar(b)).value;
assert.equal(pair(10, 10, 10), 0, 'flat face has no stroke');
assert.equal(pair(10, 9.6, 10.4), 0, 'continuous slope has no stroke');
assert.equal(pair(10, 10.4, 9.6), 0, 'opposite slope has no stroke');
assert.equal(pair(10, 20, 10), 10, 'foreground silhouette has a stroke');
assert.equal(pair(20, 10, 20), 0, 'no halo on the background side');
assert.equal(pair(200, 200, 200), 0, 'sky stays clear');
assert.ok(pair(10, 9.6, 10.4, 0) > .39, 'slope rejection is adjustable');
assert.equal((source.match(/depth.sample\(/g) || []).length, 4, 'bounded four-tap filter');
assert.match(source, /vec4\(mix\(color.rgb, settings.color, mask\), color.a\)/, 'stroke color is adjustable and alpha is preserved');
assert.match(source, /screenSize/, 'width follows resolution');
assert.match(source, /smoothstep\(.99999, 1, depth.r\)/, 'skip clear depth');
assert.equal(Config.outlineEnabled, true);
assert.equal(Config.outlineWidth, 2.6, 'city ink stroke width');
assert.equal(Config.outlineDepthGap, .12);
assert.equal(Config.outlineDistanceScale, .0045);
assert.equal(Config.outlineSoftness, 3.34);
assert.equal(Config.sobelEnabled, false, 'color-edge filter stays off');
const node = modelOutline(vec4(1), texture(new DepthTexture(16,16)), new PerspectiveCamera(60,1,.1,200), {
    enabled: uniform(1), width: uniform(1.5), intensity: float(1), color: uniform(new Color('#000000')),
    depthGap: uniform(.06), distanceScale: uniform(.003), softness: uniform(1.8), slopeRejection: uniform(1)
});
assert.ok(node.isNode, 'valid TSL graph');
const world = fs.readFileSync('src/World.js', 'utf8');
assert.ok(world.indexOf('postFX = modelOutline(') < world.indexOf('const fxaaPass ='), 'FXAA smooths the outline');
assert.ok(world.indexOf('postFX = modelOutline(') < world.indexOf('const fxaaPass = fxaa(postFX)'), 'outline runs before FXAA');
assert.match(world, /outlineWidth: uniform\(Config.outlineWidth \* this.renderer.getPixelRatio\(\)\)/);
console.log('PASS: shared black depth silhouettes, flat/slope/background rejection, alpha, resolution, four taps and TSL graph');
