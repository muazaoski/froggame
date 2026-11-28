import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import {CafeSystem} from './src/CafeSystem.js';
import {Config} from './src/Config.js';
const s=Object.create(CafeSystem.prototype);
for(const [finish,roughness,metalness] of [['paint',.78,0],['wood',.72,0],['ceramic',.42,0],['fabric',.98,0],['metal',.32,.65]]){
 const m=s.material('#568878',finish);assert.equal(m.roughness,roughness);assert.equal(m.metalness,metalness);assert.equal(m.color.getHexString(),'568878','retain user palette');assert.equal(m.transparent,false);assert.ok(m.colorNode&&m.outputNode);assert.equal(m.userData.finish,finish);
}
assert.equal(Config.ambientIntensity,.45);assert.equal(Config.hemiIntensity,1.43);assert.equal(Config.bloomIntensity,.16);
const world={mapId:'neighborhood',localFrog:{body:{position:new CANNON.Vec3(950,30.5,-25)}},neighborhood:new THREE.Group(),physics:{world:new CANNON.World(),FILTER_TERRAIN:1,FILTER_FROG:2},terrainMeshes:[],wallMeshes:[]};
const cafe={ownerId:1,plotId:1,stock:{},tableMoney:0,furniture:[{id:'table',type:'table',x:2,z:1,rotation:0},{id:'tile',type:'mintTile',x:0,z:0,rotation:0}]};
Object.assign(s,{world,state:{ownerId:1,cafes:[cafe]},interactMeshes:[],visuals:new Map()});const v=s.createCafe(cafe),shadow=v.furniture.get('table').shadow;
assert.ok(shadow?.material.opacityNode);assert.equal(shadow.material.depthWrite,false);assert.equal(v.furniture.get('tile').shadow,undefined);
assert.ok(!world.terrainMeshes.includes(shadow)&&!s.interactMeshes.includes(shadow),'contact shading cannot change collision or interaction');
cafe.furniture[0].x=3;cafe.furniture[0].rotation=1;s.applyLayout(cafe,v);assert.equal(shadow.position.x,3);assert.equal(shadow.rotation.z,-Math.PI/2);
cafe.furniture=cafe.furniture.filter(f=>f.id!=='table');s.applyLayout(cafe,v);assert.equal(shadow.parent,null,'stored furniture shadow removed');
console.log('PASS: material finishes/palette/opacity/glow protection, balanced global fill and cheap contact shading move/remove without physics effects');
