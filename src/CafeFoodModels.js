import * as THREE from 'three/webgpu';

// One small serving, grounded at y=0; shared by trays, diner plates and menu art.
export function createRecipeModel(recipe,makeMaterial=color=>new THREE.MeshBasicNodeMaterial({color})) {
    const group=new THREE.Group(),materials=new Map();group.name=recipe.model||'serving';
    const material=color=>{if(!materials.has(color)){const solid=makeMaterial(color);solid.transparent=false;materials.set(color,solid);}return materials.get(color);};
    const add=(geometry,color,x=0,y=0,z=0)=>{const mesh=new THREE.Mesh(geometry,material(color));mesh.position.set(x,y,z);group.add(mesh);return mesh;};
    const box=(w,h,d,color,x=0,y=h/2,z=0)=>add(new THREE.BoxGeometry(w,h,d),color,x,y,z);
    const round=(radius,color,x=0,y=radius,z=0,squash=1)=>{const mesh=add(new THREE.SphereGeometry(radius,8,6),color,x,y,z);mesh.scale.y=squash;return mesh;};
    const disk=(r,h,color,x=0,y=h/2,z=0,top=r)=>add(new THREE.CylinderGeometry(top,r,h,12),color,x,y,z);
    const leaf=(x,y,z,angle=0)=>{const mesh=round(.12,'#75a957',x,y,z,.22);mesh.scale.x=.55;mesh.rotation.y=angle;return mesh;};
    const bowl=(filling=recipe.color||'#96b864')=>{disk(.19,.14,'#72a89b',0,.07,0,.24);disk(.215,.02,filling,0,.145);};
    switch(recipe.model){
        case 'toast':
            box(.42,.10,.40,'#ac7142');box(.35,.04,.33,recipe.color||'#e5b944',0,.12);box(.12,.025,.10,'#f7df8a',.05,.15,-.04);break;
        case 'bowl':
            bowl();leaf(.07,.17,.02,.6);box(.06,.025,.06,'#f2d290',-.08,.17,-.05);break;
        case 'salad':
            disk(.22,.07,'#edf0cf');for(const [x,z,a] of [[-.10,-.03,0],[.09,-.05,1],[0,.10,2],[0,-.11,1]])leaf(x,.10,z,a);
            round(.045,'#d96c50',-.09,.13,.08);round(.05,'#d96c50',.08,.14,-.05);box(.045,.035,.05,'#efcb70',.03,.13,.09);break;
        case 'skewers':
            for(const z of [-.09,.09]){const stick=add(new THREE.CylinderGeometry(.012,.012,.53,5),'#c89b64',0,.07,z);stick.rotation.z=Math.PI/2;
                for(const x of [-.14,0,.14]){const bite=box(.105,.09,.11,'#ad673c',x,.095,z);bite.rotation.y=.2;box(.07,.02,.035,'#e6b064',x,.15,z);}}
            break;
        case 'mushrooms':
            for(const [x,z] of [[-.12,.05],[.11,.07],[0,-.12]]){disk(.04,.14,'#ead8b0',x,.07,z);round(.11,'#cb8050',x,.16,z,.55);round(.025,'#f4d996',x-.035,.21,z);}
            break;
        case 'bao':
            round(.22,'#efe0b8',0,.15,0,.7);for(let i=0;i<5;i++){const pleat=box(.014,.018,.14,'#d8c494',0,.285,-.04);pleat.rotation.y=i*Math.PI*2/5;}
            leaf(.09,.29,.04,.8);break;
        case 'noodles':
            bowl('#916d43');for(let i=0;i<4;i++){const ring=add(new THREE.TorusGeometry(.07+i*.018,.015,4,12),'#e7ba57',0,.17+i*.013);ring.rotation.x=Math.PI/2;}
            leaf(-.11,.22,.05,.3);box(.07,.055,.06,'#a7673e',.10,.23,.02);box(.06,.05,.06,'#a7673e',.02,.22,-.12);break;
        case 'dumplings':
            for(const [x,z,a] of [[-.12,.07,-.2],[.12,.07,.2],[0,-.12,Math.PI]]){const pocket=round(.105,'#eddbab',x,.08,z,.7);pocket.scale.z=.65;pocket.rotation.y=a;
                for(let i=-1;i<=1;i++)box(.025,.035,.035,'#d2bd85',x+i*.04,.15,z);}
            disk(.055,.02,'#754737',.19,.015,-.16);break;
        case 'riceRolls':
            for(const [x,z] of [[-.12,.08],[.12,.08],[0,-.13]]){disk(.10,.13,'#355e46',x,.065,z);disk(.082,.012,'#f3e7c8',x,.138,z);disk(.033,.018,'#e89558',x,.15,z);}
            break;
        case 'curry':
            disk(.24,.035,'#efe4ca');disk(.21,.025,'#e7a23c',0,.035);const rice=round(.14,'#faf0d0',-.06,.09,-.035,.5);rice.scale.z=.85;
            for(const [x,z] of [[.12,.05],[.06,.14],[.13,-.07]])box(.07,.055,.065,'#9b643d',x,.075,z);leaf(-.10,.16,-.03,.4);break;
        case 'tart':
            disk(.22,.07,'#be8546');disk(.18,.03,'#e8c58a',0,.085);for(let i=0;i<7;i++){const angle=i*Math.PI*2/7;round(.052,'#8265a5',Math.cos(angle)*.12,.14,Math.sin(angle)*.12);}
            round(.055,'#645281',0,.15);leaf(.05,.20,-.04,1.2);break;
        case 'burger':
            disk(.21,.07,'#dbad58');disk(.20,.06,'#724532',0,.09);box(.36,.025,.34,'#e4c653',0,.135);
            for(const x of [-.10,.10])leaf(x,.17,.04,x);disk(.19,.035,'#d65e47',0,.19);
            round(.22,'#dbad58',0,.22,0,.55);for(const [x,z] of [[-.08,-.06],[.07,.05],[.06,-.06]])box(.035,.012,.015,'#f5df9a',x,.338,z);break;
        default:
            box(.4,.14,.4,recipe.color||'#e5b944');
    }
    return group;
}
