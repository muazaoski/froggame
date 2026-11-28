const ITEMS=require('./cafe-layout.json');
// Half-tile routes through the cafe and its entrance, expanded for a frog's body.
function route(cafe,start,end,chairId,clearance=.65) {
    const obstacles=cafe.furniture.filter(f=>f.id!==chairId&&!ITEMS[f.type]?.layer).map(f=>{
        const s=ITEMS[f.type];
        // Chef routes match physical solids, not decorative overhangs. NPC
        // routes retain their wider catalogue padding and existing behaviour.
        const [w,d]=clearance===.5?({stove:[2,2],cashier:[3,2],chair:[1.2,1.2],plant:[.65,.65],lamp:[.7,.7]}[f.type]||[s.w,s.d]):[s.w,s.d];
        return {x:f.x,z:f.z,w:(f.rotation%2?d:w)/2+clearance,d:(f.rotation%2?w:d)/2+clearance};
    });
    const free=(x,z)=>x>=-6.35&&x<=6.35&&z>=-7.35&&z<=18.1&&!(z>7.3&&z<8.7&&Math.abs(x)>1)&&!obstacles.some(o=>clearance===.5
        ?Math.hypot(Math.max(Math.abs(x-o.x)-(o.w-clearance),0),Math.max(Math.abs(z-o.z)-(o.d-clearance),0))<clearance-.02
        :Math.abs(x-o.x)<o.w&&Math.abs(z-o.z)<o.d);
    const line=(a,b)=>{const n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.1);for(let i=0;i<=n;i++){const t=n?i/n:0;if(!free(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))return false;}return true;};
    if(!free(start.x,start.z)||!free(end.x,end.z))return null;
    if(line(start,end))return [start,end];
    const origins=[];for(const dx of [-.5,0,.5])for(const dz of [-.5,0,.5]){const p={x:Math.round(start.x*2)/2+dx,z:Math.round(start.z*2)/2+dz};if(line(start,p))origins.push(p);}
    origins.sort((a,b)=>Math.hypot(a.x-start.x,a.z-start.z)-Math.hypot(b.x-start.x,b.z-start.z));if(!origins.length)return null;
    const key=(x,z)=>x+','+z,origin={...origins[0],g:0,parent:null};
    const open=[origin],best=new Map([[key(origin.x,origin.z),0]]);
    const heuristic=p=>Math.hypot(p.x-end.x,p.z-end.z);
    let finish=null;
    for(let attempts=0;open.length&&attempts<5000;attempts++){
        open.sort((a,b)=>a.g+heuristic(a)-b.g-heuristic(b));const current=open.shift();
        if(current.g>best.get(key(current.x,current.z)))continue;
        if(heuristic(current)<=.75&&line(current,end)){finish=current;break;}
        for(const dx of [-.5,0,.5])for(const dz of [-.5,0,.5]){
            if(!dx&&!dz)continue;
            const x=current.x+dx,z=current.z+dz,g=current.g+Math.hypot(dx,dz),k=key(x,z);
            if(g>=(best.get(k)??Infinity)||!line(current,{x,z}))continue;
            best.set(k,g);open.push({x,z,g,parent:current});
        }
    }
    if(!finish)return null;
    const path=[end];for(let node=finish;node;node=node.parent)path.unshift({x:node.x,z:node.z});if(path[0].x!==start.x||path[0].z!==start.z)path.unshift(start);
    // Keep only necessary corners; every shortcut is checked against furniture.
    const result=[path[0]];let i=0;
    while(i<path.length-1){let j=path.length-1;while(j>i+1&&!line(path[i],path[j]))j--;result.push(path[j]);i=j;}
    return result;
}
function customerPaths(cafe,seat) {
    const food=cafe.furniture.find(f=>f.id==='food'),chair=cafe.furniture.find(f=>f.id===seat.chairId);if(!chair)return null;
    const angle=food.rotation*Math.PI/2;
    const road={x:0,z:18},door={x:0,z:8},place={x:chair.x,z:chair.z};
    const arriving=route(cafe,road,door),exit=route(cafe,place,door,chair.id);if(!arriving||!exit)return null;
    // A rotated serving table may face a wall: try another accessible pickup edge.
    for(const [offset,distance] of [[0,1.7],[Math.PI/2,2.25],[-Math.PI/2,2.25],[Math.PI,1.7]]){
        const pickup={x:food.x+Math.sin(angle+offset)*distance,z:food.z+Math.cos(angle+offset)*distance};
        const collecting=route(cafe,door,pickup),seating=route(cafe,pickup,place,chair.id);
        if(collecting&&seating)return {arriving,collecting,waiting:[pickup,pickup],seating,eating:[place,place],leaving:[...exit,...arriving.slice().reverse().slice(1)]};
    }
    return null;
}
function routeLength(points) {return (points||[]).slice(1).reduce((total,p,i)=>total+Math.hypot(p.x-points[i].x,p.z-points[i].z),0);}
function sampleRoute(points,t) {
    let remaining=Math.max(0,Math.min(1,t))*routeLength(points);
    for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],length=Math.hypot(b.x-a.x,b.z-a.z);if(remaining<=length||i===points.length-1){const f=length?remaining/length:0;return {x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f};}remaining-=length;}
    return points[0];
}
function travelDuration(points) {return Math.max(500,Math.ceil(routeLength(points)/2.5*1000));}
function stoveApproach(cafe,start) {
    const stove=cafe.furniture.find(f=>f.id==='stove'),angle=stove.rotation*Math.PI/2,candidates=[];
    for(const offset of [0,Math.PI/2,-Math.PI/2,Math.PI]){
        const end={x:stove.x+Math.sin(angle+offset)*1.9,z:stove.z+Math.cos(angle+offset)*1.9};
        // Players can stand at their physical 0.5-radius collision boundary.
        // NPC padding rejects that valid start; use body clearance for chef routes.
        const path=route(cafe,start,end,undefined,.5);if(path)candidates.push(path);
    }
    return candidates.sort((a,b)=>routeLength(a)-routeLength(b))[0]||null;
}
module.exports={route,customerPaths,routeLength,sampleRoute,travelDuration,stoveApproach};
