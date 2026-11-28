import * as THREE from 'three/webgpu';

export function clearCafePreparation(frog) {
    const saved=frog.cafePrepPose;if(!saved)return;
    frog.bodyMesh.position.copy(saved.position);frog.bodyMesh.quaternion.copy(saved.quaternion);frog.bodyMesh.scale.copy(saved.scale);
    for(const {leg,position,quaternion} of saved.legs){leg.position.copy(position);leg.quaternion.copy(quaternion);}
    saved.tool.removeFromParent();saved.tool.traverse(mesh=>{mesh.geometry?.dispose();mesh.material?.dispose();});
    frog.cafePrepPose=null;
}

export function animateCafePreparation(frog,dt) {
    const prep=frog.cafePreparation;if(!prep||frog.isDead||!frog.bodyMesh||!frog.body){clearCafePreparation(frog);return false;}
    let saved=frog.cafePrepPose;
    if(!saved){
        const tool=new THREE.Group();
        const wood=new THREE.MeshBasicNodeMaterial({color:0x9a693c}),metal=new THREE.MeshBasicNodeMaterial({color:0xdbddd0});
        const handle=new THREE.Mesh(new THREE.BoxGeometry(.055,.48,.055),wood);tool.add(handle);
        const spoon=new THREE.Mesh(new THREE.SphereGeometry(.10,8,5),metal);spoon.scale.set(.7,.25,1);spoon.position.y=-.25;tool.add(spoon);
        for(let i=0;i<4;i++){const ingredient=new THREE.Mesh(new THREE.BoxGeometry(.10,.10,.10),new THREE.MeshBasicNodeMaterial({color:i%2?0xe6bd58:0x75ad55}));ingredient.name='ingredient';tool.add(ingredient);}
        tool.name='cafe-prep-spoon';frog.mesh.add(tool);
        saved=frog.cafePrepPose={position:frog.bodyMesh.position.clone(),quaternion:frog.bodyMesh.quaternion.clone(),scale:frog.bodyMesh.scale.clone(),legs:[frog.leftLeg,frog.rightLeg].filter(Boolean).map(leg=>({leg,position:leg.position.clone(),quaternion:leg.quaternion.clone()})),tool};
    }
    const t=Math.max(0,Math.min(1,prep.progress)),fade=Math.sin(t*Math.PI),stir=Math.sin(t*Math.PI*12),reach=Math.sin(t*Math.PI*6);
    const target=prep.walkTarget||prep.target,targetAngle=Math.atan2(target.x-frog.body.position.x,target.z-frog.body.position.z);
    const difference=Math.atan2(Math.sin(targetAngle-frog.facingAngle),Math.cos(targetAngle-frog.facingAngle));
    frog.facingAngle+=difference*Math.min(1,dt*12);frog.mesh.rotation.set(0,frog.facingAngle,0);
    if(frog.isLocal){frog.body.velocity.x=0;frog.body.velocity.z=0;frog.jumpBufferedUntil=-Infinity;frog.jumpKickAmount=0;}
    frog.mesh.position.copy(frog.body.position);
    if(prep.walkTarget){
        const dx=target.x-frog.body.position.x,dz=target.z-frog.body.position.z,distance=Math.hypot(dx,dz),speed=Math.min(2.5,distance/Math.max(dt,.001));
        if(frog.isLocal){frog.body.velocity.x=distance?dx/distance*speed:0;frog.body.velocity.z=distance?dz/distance*speed:0;}
        frog.bodyMesh.position.copy(saved.position);frog.bodyMesh.position.y+=Math.sin(performance.now()/100)*.04;frog.bodyMesh.quaternion.copy(saved.quaternion);saved.tool.visible=false;
        return true;
    }
    frog.bodyMesh.position.copy(saved.position);frog.bodyMesh.position.y-=fade*.06;
    frog.bodyMesh.quaternion.copy(saved.quaternion);frog.bodyMesh.rotateX(fade*.13+stir*.025*fade);frog.bodyMesh.rotateZ(stir*.035*fade);
    frog.bodyMesh.scale.copy(saved.scale);frog.bodyMesh.scale.y*=1-fade*.025;
    saved.legs.forEach(({leg,position,quaternion},i)=>{leg.position.copy(position);leg.position.z-=fade*(.10+reach*.035*(i?1:-1));leg.position.y+=fade*.06;leg.quaternion.copy(quaternion);leg.rotateX(fade*.15);});
    saved.tool.visible=t>.12&&t<.92;saved.tool.position.set(.46+stir*.08*fade,1.05+reach*.045,.80+Math.cos(t*Math.PI*12)*.06*fade);saved.tool.rotation.set(-.6+stir*.10,0,-.30);
    saved.tool.children.filter(mesh=>mesh.name==='ingredient').forEach((mesh,i)=>{const age=(t*3+i*.2)%1;mesh.visible=t<.55;mesh.position.set((i-1.5)*.12,.35-age*.55,.08+age*.22);mesh.rotation.set(age*5,i,age*3);});
    return true;
}
