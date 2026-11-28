import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three/webgpu';
import { World } from './src/World.js';
import { EnvironmentCycle } from './src/EnvironmentCycle.js';
import { Config } from './src/Config.js';
import { SHADER_GROUPS, SHADER_KEYS, addShaderGUI } from './src/ShaderSettings.js';
const defaults=structuredClone(Config),messages=[];
const world={renderer:{getPixelRatio:()=>1.5},scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(60,1,.1,200),mapId:'neighborhood',dirLight:new THREE.DirectionalLight(),ambientLight:new THREE.AmbientLight(),hemiLight:new THREE.HemisphereLight(),showToast:text=>messages.push(text)};
world.scene.background=new THREE.Color();world.scene.fog=new THREE.Fog(0,35,105);
world.environment=new EnvironmentCycle(world);const environmentUpdate=world.environment.update.bind(world.environment);world.environment.update=()=>environmentUpdate(360000);
const colors=new Set(SHADER_GROUPS.flatMap(([,fields])=>fields.filter(f=>f.type==='color').map(f=>f.key)));
world.waterUniforms=Object.fromEntries(SHADER_KEYS.filter(k=>k.startsWith('water')).map(k=>[k[5].toLowerCase()+k.slice(6),{value:k==='waterColor'?new THREE.Color(Config[k]):Config[k]}]));
// Build the actual TSL graph, not a duplicated reference implementation.
World.prototype.setupPostProcessing.call(world);
const controls=[],groups=[];
const gui={addFolder(name){groups.push(name);return {add:controller,addColor:controller,addFolder:this.addFolder,open(){},close(){}};}};
function controller(object,property){const control={object,property,domElement:{},$name:{addEventListener(){}},name(){return this;},onChange(callback){this.change=callback;return this;},updateDisplay(){this.updated=true;}};controls.push(control);return control;}
let copied;const {actions}=addShaderGUI(gui,Config,defaults,world,{writeText:async text=>{copied=text;}});
assert.equal(new Set(SHADER_KEYS).size,SHADER_KEYS.length,'no duplicate rendering preferences');
assert.equal(controls.filter(c=>SHADER_KEYS.includes(c.property)).length,SHADER_KEYS.length);
const aliases={shaderSaturation:'saturationVal',shaderBrightness:'brightness',shaderContrast:'contrast',shaderGamma:'gamma',shaderSplitTone:'splitTone',shaderTemperature:'temperature',shaderTintR:'tintR',shaderTintG:'tintG',shaderTintB:'tintB',bloomIntensity:'bloomStrength',chromaticIntensity:'chromaStrength',chromaticEnabled:'chromaEnabled',chromaticRadial:'chromaRadial',grainIntensity:'grainStrength'};
const special=new Set(['renderExposure','sunIntensity','sunColor','ambientIntensity','ambientColor','hemiIntensity','hemiSkyColor','hemiGroundColor','skyTint','fogEnabled','fogNear','fogFar','shadowEnabled','shadowBias','shadowNormalBias','shadowCameraSize','cafeShadowBias','cafeShadowNormalBias','cafeShadowCameraSize','bloomRadius','gtaoRadius','gtaoThickness','gtaoSamples','rgbShiftAngle','dotScreenAngle']);
const source=fs.readFileSync('src/World.js','utf8');
const shadowCode=source.slice(source.indexOf("const cafeShadows = this.mapId === 'neighborhood'"),source.indexOf('const targetPos =',source.indexOf("const cafeShadows = this.mapId === 'neighborhood'")));
const applyShadow=new Function('Config',shadowCode);
for(const [,fields] of SHADER_GROUPS)for(const field of fields){
    assert.notEqual(defaults[field.key],undefined,'every control starts with a real config value');
    const control=controls.find(c=>c.property===field.key);assert.ok(control.domElement.title.length>20);
    Config[field.key]=field.type==='boolean'?!defaults[field.key]:field.type==='color'?'#224466':field.min;
    control.change();
    const uniform=world.ppUniforms[aliases[field.key]||field.key];
    if(uniform)assert.equal(uniform.value,field.type==='boolean'?(Config[field.key]?1:0):Config[field.key],field.key+' uniform updated');
    else if(field.key.startsWith('water')){
        const water=world.waterUniforms[field.key[5].toLowerCase()+field.key.slice(6)];
        assert.ok(water);if(field.type==='color')assert.equal(water.value.getHexString(),'224466');else assert.equal(water.value,Config[field.key]);
    }else assert.ok(special.has(field.key),'no unaccounted/dead controls: '+field.key);
    if(field.key==='renderExposure')assert.equal(world.renderer.toneMappingExposure,Config.renderExposure);
    if(field.key==='bloomRadius')assert.equal(world.bloomPass.radius.value,Config.bloomRadius);
    if(field.key==='gtaoRadius')assert.equal(world.cafeAO.radius.value,Config.gtaoRadius);
    if(field.key==='gtaoThickness')assert.equal(world.cafeAO.thickness.value,Config.gtaoThickness);
    if(field.key==='gtaoSamples')assert.equal(world.cafeAO.samples.value,Config.gtaoSamples);
    if(field.key==='rgbShiftAngle')assert.equal(world.rgbPass.angle.value,Config.rgbShiftAngle);
    if(field.key==='rgbShiftAmount')assert.equal(world.rgbPass.amount.value,Config.rgbShiftAmount);
    if(field.key==='dotScreenAngle')assert.equal(world.dotPass.angle.value,Config.dotScreenAngle);
    if(field.key==='dotScreenScale')assert.equal(world.dotPass.scale.value,Config.dotScreenScale);
    if(field.key==='sunIntensity')assert.equal(world.dirLight.intensity,0);
    if(field.key==='ambientIntensity')assert.equal(world.ambientLight.intensity,0);
    if(field.key==='hemiIntensity')assert.equal(world.hemiLight.intensity,0);
    if(field.key==='sunColor')assert.equal(world.dirLight.color.getHexString(),'224466');
    if(field.key==='ambientColor')assert.equal(world.ambientLight.color.getHexString(),'224466');
    if(field.key==='hemiSkyColor')assert.equal(world.hemiLight.color.getHexString(),'224466');
    if(field.key==='hemiGroundColor')assert.equal(world.hemiLight.groundColor.getHexString(),'224466');
    if(field.key==='skyTint')assert.ok(world.environment.skyTop.value.r<world.environment.skyTop.value.b);
    if(field.key==='fogEnabled')assert.equal(world.scene.fog.near,100000);
    if(field.key==='fogNear')assert.equal(world.scene.fog.near,0);
    if(field.key==='fogFar')assert.ok(world.scene.fog.far>world.scene.fog.near);
    if(field.key==='shadowEnabled')assert.equal(world.dirLight.castShadow,Config.shadowEnabled);
    if(field.key.includes('Shadow')||field.key.startsWith('shadow')){
        applyShadow.call(world,Config);assert.equal(world.dirLight.shadow.bias,Config.cafeShadowBias);assert.equal(world.dirLight.shadow.normalBias,Config.cafeShadowNormalBias);assert.equal(world.dirLight.shadow.camera.right,Config.cafeShadowCameraSize);
        world.mapId='arena';world.cafeShadowMode=undefined;applyShadow.call(world,Config);assert.equal(world.dirLight.shadow.bias,Config.shadowBias);assert.equal(world.dirLight.shadow.camera.right,Config.shadowCameraSize);world.mapId='neighborhood';
    }
    Config[field.key]=defaults[field.key];control.change();
}
await actions.copy();assert.deepEqual(Object.keys(JSON.parse(copied)).sort(),[...SHADER_KEYS].sort());
assert.ok(!SHADER_KEYS.some(k=>/^(gravity|camera|move|tongue|outline)/.test(k)),'export/reset cannot touch gameplay, camera or outline');
Config.shaderBrightness=.2;Config.gravity=-40;actions.reset();assert.equal(Config.shaderBrightness,defaults.shaderBrightness);assert.equal(Config.gravity,-40);assert.equal(Config.outlineWidth,3.15);Object.assign(Config,defaults);
assert.match(source,/chromaColor.rgb.sub\(scenePassColor.rgb\).mul\(u.chromaEnabled\)/);
assert.match(source,/noise.mul\(u.grainStrength\).mul\(u.grainEnabled\)/);
assert.match(source,/sepiaEnabled.mul\(u.sepiaIntensity\)/);
assert.match(source,/mix\(float\(1\), cleanAO.r, u.gtaoIntensity\)/);
assert.doesNotMatch(source.slice(source.indexOf('this.ppUniforms = {'),source.indexOf('const u = this.ppUniforms;')),/Config\.\w+ \|\|/,'zero values survive initialization');
console.log(`PASS: ${SHADER_KEYS.length} rendering controls with real TSL/pass nodes, cycle-safe lighting/fog, per-map shadows, water uniforms, effect wiring, scoped reset/export and approved stroke preserved`);
