import assert from 'node:assert/strict';
import {Config} from './src/Config.js';
import {SHADER_KEYS} from './src/ShaderSettings.js';
// Every dev-GUI shader control must map to a shipped Config default.
for(const key of SHADER_KEYS)assert.notEqual(Config[key],undefined,key+' has a default');
assert.ok(!SHADER_KEYS.some(k=>/cafe|gtao/i.test(k)),'no café/GTAO controls remain');
// City cel-shade preset: crisp, saturated, ink outlines, sunny sky light.
assert.equal(Config.renderExposure,1.0);
assert.ok(Config.shaderSaturation>1,'saturated toon colour');
assert.ok(Config.bloomIntensity<=.1,'bloom kept subtle so flat colours stay flat');
assert.equal(Config.outlineEnabled,true);
assert.equal(Config.outlineColor,'#15131c');
assert.equal(Config.outlineWidth,2.6);
assert.ok(Config.fogFar>=800,'fog does not hide the city');
console.log('PASS: shader controls have defaults; city toon preset applied');
