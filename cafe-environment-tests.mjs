import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {environmentAt,rainUnderRoof,rainDropPosition,EnvironmentCycle} from './src/EnvironmentCycle.js';
import {Config} from './src/Config.js';
import {CafeSystem} from './src/CafeSystem.js';
assert.equal(environmentAt(0).hour,0);assert.equal(environmentAt(360000).hour,12);
assert.equal(environmentAt(0).daylight,0);assert.equal(environmentAt(360000).daylight,1);
for(let now=-1000;now<7200000;now+=7301){const s=environmentAt(now);assert.ok(s.rain>=0&&s.rain<=1&&s.cloud>=0&&s.cloud<=1&&s.daylight>=0&&s.daylight<=1);}
const weather=new Set();for(let i=0;i<11;i++)weather.add(environmentAt(i*180000+30000).weather);assert.equal(weather.size,3);
assert.ok(Math.abs(environmentAt(540000-1).rain-environmentAt(540000).rain)<.001,'weather starts smoothly at slot boundary');
assert.ok(Math.abs(environmentAt(720000-1).daylight-environmentAt(720000).daylight)<.001,'day wrap is continuous');
assert.equal(rainUnderRoof(950,-25,33,[{plotId:1}]),true);assert.equal(rainUnderRoof(950,-25,40,[{plotId:1}]),false);assert.equal(rainUnderRoof(950,-25,33,[]),false);
assert.equal(rainUnderRoof(990,25,33,[{plotId:9}]),true);
const w={scene:new THREE.Scene(),ambientLight:new THREE.AmbientLight(),hemiLight:new THREE.HemisphereLight(),dirLight:new THREE.DirectionalLight(),mapId:'neighborhood',localFrog:{mesh:{position:new THREE.Vector3(950,31,-25)}},cafeSystem:{state:{cafes:[{plotId:1}]}}};w.scene.background=new THREE.Color();w.scene.fog=new THREE.Fog(0,35,105);
const cycle=new EnvironmentCycle(w);cycle.update(360000);const noon=w.dirLight.intensity;cycle.update(0);assert.ok(w.dirLight.intensity>0&&w.dirLight.intensity<noon);assert.ok(w.ambientLight.intensity>Config.ambientIntensity*.3);
cycle.update(6*180000+30000);assert.equal(cycle.rainMesh.visible,true);assert.equal(cycle.rainMesh.count,160);assert.equal(cycle.rainMesh.renderOrder,10,'rain draws after transparent neighborhood ground');const matrix=new THREE.Matrix4();
for(let i=0;i<160;i++){cycle.rainMesh.getMatrixAt(i,matrix);const p=new THREE.Vector3().setFromMatrixPosition(matrix);assert.equal(rainUnderRoof(p.x,p.z,p.y,[{plotId:1}])&&p.y>-100,false,'no drops beneath cafe roof');}
w.localFrog.isUnderwater=true;cycle.update(6*180000+30000);assert.equal(cycle.rainMesh.visible,false);
let stable=0;
for(let i=0;i<160;i++){
 const a=rainDropPosition(i,1110000,{x:990,z:-25},30),b=rainDropPosition(i,1110000,{x:992,z:-23},30);
 assert.equal(a.y,b.y,'movement does not change rain fall time');
 assert.ok([0,36].includes(Math.abs(a.x-b.x))&&[0,36].includes(Math.abs(a.z-b.z)),'drops only wrap at the volume boundary, not slide');
 if(a.x===b.x&&a.z===b.z)stable++;
 assert.ok(Math.abs(b.x-992)<=18&&Math.abs(b.z+23)<=18,'bounded storm coverage');
}
assert.ok(stable>135,'most droplets stay world-anchored while walking');
const saved={fogEnabled:Config.fogEnabled,fogNear:Config.fogNear,fogFar:Config.fogFar,skyTint:Config.skyTint,sunIntensity:Config.sunIntensity};
Config.fogNear=70;Config.fogFar=20;Config.skyTint='#ff0000';Config.sunIntensity=0;cycle.update(360000);
assert.ok(w.scene.fog.far>w.scene.fog.near,'fog ranges never invert');assert.equal(cycle.skyTop.value.g,0,'sky tint is not overwritten by cycle');assert.equal(w.dirLight.intensity,0);
Config.fogEnabled=false;cycle.update(360000);assert.ok(w.scene.fog.near>=100000,'fog disabled safely');Object.assign(Config,saved);
const popup={classList:{toggle(){}},setAttribute(){},scrollTop:0,querySelector:()=>({scrollTop:0}),innerHTML:''},cafe={level:5,plotId:1,stock:{}};
const system=Object.assign(Object.create(CafeSystem.prototype),{menu:'recipes',popup,own:()=>cafe,recipeThumbnail:()=>'',refreshButtons(){}});
system.renderPopup();const locked=popup.innerHTML.match(/<button class="recipe-card recipe-locked"[^>]*data-dish="pondDumplings"[\s\S]*?<\/button>/)?.[0];assert.ok(locked);assert.match(locked,/Locked · Café Lv.6/);assert.match(locked,/aria-hidden="true"/);assert.doesNotMatch(locked,/gold|XP|recipe-copy|cook-label|Pond Pocket Dumplings/);
console.log('PASS: locked cards expose only level, continuous clock/weather, readable bounded night lights, fixed rain pool, roof/underwater shelter and shared deterministic cycle');
