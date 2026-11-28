import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three/webgpu';
import * as CANNON from 'cannon-es';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {CafeSystem} from './src/CafeSystem.js';
import {createCafeShell,prepareCafeShell,attachCafeShell} from './src/CafeShell.js';
const bytes=fs.readFileSync('public/models/cafe-shell-v2.glb');
const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
const template=prepareCafeShell(gltf.scene),system=Object.create(CafeSystem.prototype),factory=(...args)=>system.material(...args),signTexture=new THREE.Texture();
const a=createCafeShell(template,factory,signTexture,1),b=createCafeShell(template,factory,new THREE.Texture(),2);
assert.equal(a.parts.size,8);assert.equal(a.walls.length,4);
const am=[],bm=[];a.root.traverse(m=>{if(m.isMesh)am.push(m);});b.root.traverse(m=>{if(m.isMesh)bm.push(m);});
assert.equal(am.length,40);assert.equal(bm.length,40);
for(let i=0;i<40;i++){assert.equal(am[i].geometry,bm[i].geometry,'cached geometry shared');assert.notEqual(am[i].material,bm[i].material,'plot materials private');assert.ok(am[i].geometry.getAttribute('uv'));assert.equal(am[i].material.transparent,false);if(am[i]!==a.sign)assert.ok(am[i].material.isMeshStandardNodeMaterial&&am[i].material.outputNode);}
const tex=new THREE.Texture();a.decorate({wall:'#123456',floor:'#654321'},tex);
assert.ok(a.walls.every(m=>m.material.map===tex&&m.material.color.getHexString()==='ffffff'));
assert.ok(b.walls.every(m=>m.material.map===null));assert.ok(a.floors.every(m=>m.material.color.getHexString()==='654321'));
assert.equal(a.sign.material.map,signTexture,'wallpaper never overwrites the player sign');assert.equal(a.sign.material.color.getHexString(),'ffffff');assert.equal(a.sign.userData.cafeAction,'sign');assert.equal(a.sign.userData.plotId,1);
a.decorate({wall:'#aa1122',floor:'#123321'},null);assert.ok(a.walls.every(m=>m.material.color.getHexString()==='aa1122'));assert.equal(a.sign.material.map,signTexture);
for(const cx of [-10,10])for(const cz of [-10,10]){a.visibility(true,cx,cz);assert.equal(a.parts.get('Cafe_Roof_Cutaway').visible,false);assert.equal(a.parts.get('Cafe_Sign').visible,false);for(const [name,expected] of [['Back',cz>=0],['Front',cz<=0],['Left',cx>=0],['Right',cx<=0]])assert.equal(a.parts.get('Cafe_Wall_'+name).visible,expected);assert.equal(a.parts.get('Cafe_Door_Frame').visible,true);}
a.visibility(false,10,10);assert.ok([...a.parts.values()].every(p=>p.visible));assert.equal(a.root.position.y,-.0275);
const world={neighborhood:new THREE.Group(),mapId:'neighborhood',localFrog:{body:{position:new CANNON.Vec3(950,30.5,-25)}},physics:{world:new CANNON.World(),FILTER_TERRAIN:1,FILTER_FROG:2},terrainMeshes:[],wallMeshes:[]};
const cafe={ownerId:1,plotId:1,stock:{},tableMoney:0,furniture:[{id:'table',type:'table',x:2,z:1,rotation:0},{id:'stove',type:'stove',x:-4,z:-4,rotation:0}],decor:{wall:'#123456',floor:'#654321',wallpaper:'plain'}};
Object.assign(system,{world,state:{ownerId:1,cafes:[cafe]},interactMeshes:[],visuals:new Map()});
const visual=system.createCafe(cafe);visual.signTexture=signTexture;visual.inside=true;visual.cameraX=10;visual.cameraZ=10;
const saved=JSON.stringify(cafe),bodies=world.physics.world.bodies.length,parts=visual.furniture,oldSign=visual.signBoard,wallCount=world.wallMeshes.length;
assert.equal(await attachCafeShell(system,cafe,visual,async()=>template),true);
assert.equal(world.physics.world.bodies.length,bodies,'existing colliders unmodified');assert.equal(visual.furniture,parts);assert.equal(JSON.stringify(cafe),saved,'save schema/state untouched');
assert.equal(visual.exterior.visible,false);assert.equal(visual.floorSurface.visible,false);assert.equal(visual.signGroup.visible,false);assert.equal(visual.model.parts.get('Cafe_Roof_Cutaway').visible,false,'no roof flash');
assert.ok(visual.wallSurfaces.every(m=>!m.visible),'legacy lower walls cannot z-fight with new shell');assert.equal(visual.signTexture.flipY,false,'canvas follows glTF texture convention');
assert.ok(!system.interactMeshes.includes(oldSign)&&system.interactMeshes.includes(visual.model.sign));assert.equal(world.wallMeshes.length,wallCount,'no arena fade added');assert.ok(world.terrainMeshes.includes(visual.model.walls[0]),'opaque shell blocks clicks through walls');
assert.equal(await attachCafeShell(system,cafe,visual,async()=>template),false,'idempotent attachment');
const fallback=system.createCafe(cafe),before=world.physics.world.bodies.length;const warn=console.warn;console.warn=()=>{};
try{assert.equal(await attachCafeShell(system,cafe,fallback,async()=>{throw Error('asset offline');}),false);}finally{console.warn=warn;}
assert.equal(fallback.exterior.visible,true);assert.equal(fallback.floorSurface.visible,true);assert.equal(world.physics.world.bodies.length,before);
fallback.root.removeFromParent();assert.equal(await attachCafeShell(system,cafe,fallback,async()=>template),false,'late result cannot attach to removed plot');
console.log('PASS: actual 40-mesh GLB, cached geometry/private Node materials, sign/UV/color/wallpaper, all camera quadrants, collision/save/furniture preservation, ray blocking, no fading, async fallback/idempotence/stale-load safety');
