import * as THREE from 'three/webgpu';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

let source;
export function prepareCafeShell(template){
    template.traverse(mesh=>{
        if(!mesh.isMesh||mesh.geometry.getAttribute('uv'))return;
        const p=mesh.geometry.getAttribute('position'),n=mesh.geometry.getAttribute('normal'),uv=[];
        for(let i=0;i<p.count;i++)uv.push(Math.abs(n.getX(i))>.5?(p.getZ(i)+8)/16:(p.getX(i)+7)/14,Math.abs(n.getY(i))>.5?(p.getZ(i)+8)/16:p.getY(i)/3.93);
        mesh.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    });
    return template;
}
export function loadCafeShell(){
    // One download/parse, shared geometry; instance materials remain private.
    return source??=(new GLTFLoader()).loadAsync('/models/cafe-shell-v2.glb').then(gltf=>{
        return prepareCafeShell(gltf.scene);
    });
}

export function createCafeShell(template,materialFactory,signTexture,plotId){
    const root=template.clone(true),parts=new Map(),walls=[],floors=[];
    root.position.y=-.0275; // Align exported .1625 floor with existing .135 collision top.
    let sign;
    root.traverse(obj=>{if(obj.userData.logical_part)parts.set(obj.userData.logical_part,obj);});
    for(const name of ['Cafe_Floor','Cafe_Wall_Back','Cafe_Wall_Left','Cafe_Wall_Right','Cafe_Wall_Front','Cafe_Door_Frame','Cafe_Roof_Cutaway','Cafe_Sign'])if(!parts.has(name))throw new Error('Missing café shell part: '+name);
    root.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const original=mesh.material,name=original.name;
        const finish=/Oak|Walnut/.test(name)?'wood':/Brass/.test(name)?'metal':/Window/.test(name)?'ceramic':'paint';
        mesh.material=materialFactory(original.color.clone(),finish);
        mesh.material.roughness=original.roughness;mesh.material.metalness=original.metalness;
        mesh.castShadow=mesh.receiveShadow=true;mesh.userData.cafeShell=true;
        let part=mesh.parent;while(part&&!part.userData.logical_part)part=part.parent;
        if(part?.userData.logical_part.startsWith('Cafe_Wall_')&&name==='UF_Wall_Cream')walls.push(mesh);
        for(let node=mesh.parent;node;node=node.parent)if(node===parts.get('Cafe_Floor')&&/Oak/.test(name)){floors.push(mesh);break;}
        if(mesh.userData.customizable_sign){
            mesh.material.dispose();mesh.material=new THREE.MeshBasicNodeMaterial({map:signTexture,color:0xffffff,side:THREE.DoubleSide});
            mesh.castShadow=false;mesh.userData.cafeAction='sign';mesh.userData.plotId=plotId;sign=mesh;
        }
    });
    if(!sign)throw new Error('Missing customizable café sign');
    return {root,parts,sign,walls,floors,
        decorate(decor,texture){
            for(const mesh of walls){mesh.material.map=texture;mesh.material.color.set(texture?'#ffffff':decor.wall);mesh.material.needsUpdate=true;}
            for(const mesh of floors)mesh.material.color.set(decor.floor);
        },
        visibility(inside,cx,cz){
            parts.get('Cafe_Roof_Cutaway').visible=parts.get('Cafe_Sign').visible=!inside;
            for(const [side,show] of [['Back',cz>=0],['Front',cz<=0],['Left',cx>=0],['Right',cx<=0]])parts.get('Cafe_Wall_'+side).visible=!inside||show;
        }
    };
}

export async function attachCafeShell(system,cafe,visual,load=loadCafeShell){
    try{
        const template=await load();
        if(!visual.root.parent||visual.model)return false;
        const model=createCafeShell(template,(...args)=>system.material(...args),visual.signTexture,cafe.plotId);
        const latest=system.state.cafes.find(c=>c.plotId===cafe.plotId)||cafe;
        model.decorate(latest.decor||{wall:'#568878',floor:'#dfd1ae',wallpaper:'plain'},visual.wallTexture);
        // Render swap only. Keep the procedural colliders, furniture and saves intact.
        visual.floorSurface.visible=false;visual.exterior.visible=false;visual.roof.visible=false;visual.doorFrame.visible=false;visual.signGroup.visible=false;
        for(const mesh of visual.wallSurfaces)mesh.visible=false; // Lower walls live outside exterior group.
        if(visual.signTexture){visual.signTexture.flipY=false;visual.signTexture.needsUpdate=true;} // glTF UV convention.
        system.interactMeshes=system.interactMeshes.filter(m=>m!==visual.signBoard);
        system.interactMeshes.push(model.sign);
        model.root.traverse(mesh=>{if(mesh.isMesh&&mesh!==model.sign)system.world.terrainMeshes.push(mesh);});
        visual.root.add(model.root);visual.model=model;system.world._raycastTargets=null;
        // Frame update will use the actual player/camera; avoid one-frame roof flash.
        model.visibility(visual.inside??false,visual.cameraX??0,visual.cameraZ??10);
        return true;
    }catch(error){console.warn('Café model unavailable; keeping procedural shell.',error);return false;}
}
