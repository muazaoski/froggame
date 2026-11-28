import * as THREE from 'three/webgpu';

// Project the game's own meshes into a static isometric thumbnail. No extra GPU
// renderer, assets or preview animation is needed for the inventory catalogue.
export function projectFurniture(group,excluded=[]) {
    group.updateWorldMatrix(true,true);
    const inverse=group.matrixWorld.clone().invert(),faces=[];
    group.traverse(mesh=>{
        if(!mesh.isMesh||!mesh.geometry?.attributes.position)return;
        for(let node=mesh;node&&node!==group;node=node.parent)if(!node.visible||excluded.includes(node))return;
        const position=mesh.geometry.attributes.position,index=mesh.geometry.index;
        const matrix=inverse.clone().multiply(mesh.matrixWorld),count=index?index.count:position.count;
        const color=mesh.material.color||new THREE.Color(0x568878);
        for(let i=0;i<count;i+=3){
            const points=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(position,index?index.getX(i+j):i+j).applyMatrix4(matrix));
            const normal=points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
            if(normal.x+normal.y+normal.z<=.001)continue;
            const shade=.72+.28*Math.max(0,normal.y);
            faces.push({points:points.map(p=>({x:(p.x-p.z)*.7071,y:(p.x+p.z)*.4082-p.y*.8165})),depth:points.reduce((n,p)=>n+p.x+p.y+p.z,0)/3,color:'#'+color.clone().multiplyScalar(shade).getHexString()});
        }
    });
    return faces.sort((a,b)=>a.depth-b.depth);
}

export function furnitureThumbnail(group,excluded=[]) {
    const faces=projectFurniture(group,excluded),canvas=document.createElement('canvas');canvas.width=240;canvas.height=170;
    const ctx=canvas.getContext('2d'),points=faces.flatMap(f=>f.points);
    if(!points.length)return '';
    const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));
    const scale=Math.min(204/(maxX-minX||1),132/(maxY-minY||1)),centerX=(minX+maxX)/2,centerY=(minY+maxY)/2;
    ctx.fillStyle='#17382e18';ctx.beginPath();ctx.ellipse(120,151,60,9,0,0,Math.PI*2);ctx.fill();
    for(const face of faces){ctx.fillStyle=ctx.strokeStyle=face.color;ctx.lineWidth=.55;ctx.beginPath();face.points.forEach((p,i)=>{const x=120+(p.x-centerX)*scale,y=80+(p.y-centerY)*scale;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();ctx.fill();ctx.stroke();}
    return canvas.toDataURL('image/png');
}
