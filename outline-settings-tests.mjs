import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Config } from './src/Config.js';
import { OUTLINE_STORAGE_KEY, OUTLINE_KEYS, OUTLINE_CONTROLS, validOutlineSettings, loadOutlineSettings, applyOutlineUniforms, addOutlineGUI } from './src/OutlineSettings.js';

const defaults = structuredClone(Config), config = structuredClone(Config);
const memory = new Map();
const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
assert.deepEqual(validOutlineSettings({ gravity: 0, outlineColor: 'red', outlineEnabled: 'true', outlineWidth: NaN }), {});
assert.deepEqual(validOutlineSettings({ outlineWidth: 99, outlineSoftness: 0, outlineIntensity: 0 }), { outlineWidth: 5, outlineIntensity: 0, outlineSoftness: 1.01 });
storage.setItem(OUTLINE_STORAGE_KEY, '{broken');
loadOutlineSettings(config, storage);
assert.deepEqual(config, defaults, 'malformed settings leave shipped defaults unchanged');
loadOutlineSettings(config, undefined);
storage.setItem(OUTLINE_STORAGE_KEY, JSON.stringify({ outlineEnabled: false, outlineIntensity: 0, outlineDistanceScale: 0, outlineColor: '#ff3366', gravity: 0 }));
loadOutlineSettings(config, storage);
assert.equal(config.outlineIntensity, 0);
assert.equal(config.outlineDistanceScale, 0);
assert.equal(config.outlineEnabled, false);
assert.equal(config.gravity, defaults.gravity, 'no gameplay preferences are loaded');

const uniforms = Object.fromEntries(OUTLINE_KEYS.map(key => [key, { value: 0 }]));
uniforms.outlineColor.value = { set(value) { this.color = value; } };
const messages = [];
const world = { ppUniforms: uniforms, renderer: { getPixelRatio: () => 1.5 }, showToast: text => messages.push(text) };
applyOutlineUniforms(config, world);
assert.equal(uniforms.outlineWidth.value, config.outlineWidth * 1.5);
assert.equal(uniforms.outlineIntensity.value, 0);
assert.equal(uniforms.outlineDistanceScale.value, 0);
assert.equal(uniforms.outlineEnabled.value, 0);
assert.equal(uniforms.outlineColor.value.color, '#ff3366');
applyOutlineUniforms(config, {});

const controls = [];
const folder = {
    add(object, property) {
        const controller = { object, property, domElement: {}, name() { return this; }, onChange(callback) { this.change = callback; return this; }, updateDisplay() { this.updated = true; } };
        controls.push(controller); return controller;
    },
    addColor(object, property) { return this.add(object, property); },
    open() { this.opened = true; }
};
let copied;
const { actions } = addOutlineGUI({ addFolder: () => folder }, config, defaults, world, storage, { writeText: async text => { copied = text; } });
for (const [key] of OUTLINE_CONTROLS) {
    const control = controls.find(c => c.property === key);
    assert.ok(control.domElement.title.length > 20, 'each setting explains its effect');
    config[key] = key === 'outlineWidth' ? 3 : defaults[key];
    control.change();
    assert.equal(uniforms[key].value, config[key] * (key === 'outlineWidth' ? 1.5 : 1));
}
actions.save();
assert.deepEqual(Object.keys(JSON.parse(storage.getItem(OUTLINE_STORAGE_KEY))).sort(), [...OUTLINE_KEYS].sort());
await actions.copy();
assert.deepEqual(JSON.parse(copied), validOutlineSettings(config));
actions.reset();
assert.equal(storage.getItem(OUTLINE_STORAGE_KEY), null);
assert.deepEqual(config, defaults);
assert.equal(uniforms.outlineWidth.value, defaults.outlineWidth * 1.5);
assert.equal(uniforms.outlineColor.value.color, '#15131c');
assert.ok(controls.filter(c => OUTLINE_KEYS.includes(c.property)).every(c => c.updated));
const unavailable = addOutlineGUI({ addFolder: () => folder }, config, defaults, world, undefined, undefined);
unavailable.actions.save(); await unavailable.actions.copy(); unavailable.actions.reset();
assert.ok(messages.includes('Browser storage unavailable · tuning is still live'));
assert.ok(messages.includes('Clipboard unavailable · use Log Changed Settings below'));
const main = fs.readFileSync('src/main.js', 'utf8'), html = fs.readFileSync('index.html', 'utf8');
assert.ok(main.indexOf('loadOutlineSettings(Config') < main.indexOf('new World('), 'saved settings are loaded before shader creation');
assert.match(main, /gui && !e.repeat && e.altKey/, 'safe shortcut before GUI init and for held key');
assert.match(main, /input\?\.releaseControls\(\)/, 'panel stops held game input');
assert.match(html, /id="btn-dev-config"/);
assert.match(main, /getElementById\('btn-dev-config'\).*setDevGUIVisible\(true\)/);
console.log('PASS: outline live controls, DPR/color/zero values, browser-only validated persistence, reset/copy, storage failure, safe dev access');
