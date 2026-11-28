const fs = require('fs');
const path = require('path');
const ITEMS = require('./cafe-layout.json');
const DISHES = require('./cafe-recipes.json');
const PROGRESSION = require('./cafe-progression.json');
function cafeProgress(cafe) {
    const level=cafe.level||1,looks=(cafe.furniture||defaultFurniture()).reduce((total,item)=>total+(ITEMS[item.type]?.looks||0),0);
    return {level,xp:cafe.xp||0,xpToNext:PROGRESSION.baseLevelXp+(level-1)*PROGRESSION.levelXpGrowth,looks,bonusTip:Math.min(PROGRESSION.maxBonusTip,Math.floor(looks/PROGRESSION.looksPerTip))};
}
function awardCafeXp(cafe,dish) {
    cafe.xp+=(DISHES[dish]?.xp??PROGRESSION.defaultRecipeXp);
    while(cafe.xp>=cafeProgress(cafe).xpToNext){cafe.xp-=cafeProgress(cafe).xpToNext;cafe.level++;}
}
const {customerPaths,route,sampleRoute,travelDuration,routeLength,stoveApproach}=require('./server-cafe-navigation.cjs');
function defaultFurniture() { return Object.entries(ITEMS).filter(([,item])=>item.core).map(([type,item])=>({id:type,type,x:item.x,z:item.z,rotation:0})); }
function furnitureSize(item) { const spec=ITEMS[item.type];return item.rotation%2?{w:spec.d,d:spec.w}:{w:spec.w,d:spec.d}; }
// A chair must face a nearby table edge. Reserve chairs, not whole tables.
function diningSeats(cafe) {
    const tables=cafe.furniture.filter(item=>(ITEMS[item.type]?.role||item.type)==='table'),seats=[],edges=new Set();
    for(const chair of cafe.furniture.filter(item=>(ITEMS[item.type]?.role||item.type)==='chair')) {
        const angle=chair.rotation*Math.PI/2,fx=-Math.sin(angle),fz=-Math.cos(angle);
        const candidates=tables.map(table=>{
            const dx=table.x-chair.x,dz=table.z-chair.z,size=furnitureSize(table);
            const forward=dx*fx+dz*fz,lateral=Math.abs(dx*fz-dz*fx);
            const reach=Math.abs(fx)*size.w/2+Math.abs(fz)*size.d/2;
            const side=Math.abs(fz)*size.w/2+Math.abs(fx)*size.d/2;
            return {table,distance:Math.hypot(dx,dz),valid:forward>=reach+.65&&forward<=reach+1.5&&lateral<=side-.25};
        }).filter(c=>c.valid).sort((a,b)=>a.distance-b.distance);
        const edge=chair.rotation%4;
        const match=candidates.find(c=>!edges.has(c.table.id+':'+edge));
        if(match){edges.add(match.table.id+':'+edge);seats.push({chairId:chair.id,tableId:match.table.id});}
    }
    return seats;
}
function normalizeCafe(cafe) {
    // Preserve levels earned under the former ten-meal rule, once per old save.
    cafe.level ??= 1+Math.floor(Math.max(0,cafe.served||0)/10);
    cafe.xp ??= (Math.max(0,cafe.served||0)%10)*PROGRESSION.defaultRecipeXp;
    cafe.stock ||= {};
    for(const dish of Object.keys(DISHES))cafe.stock[dish] ??= 0;
    cafe.furniture ||= defaultFurniture();
    // Existing placed items remain owned. Unplaced extras are purchased from now on.
    cafe.inventory ||= Object.fromEntries(Object.keys(ITEMS).map(type=>[type,0]));
    cafe.open ??= true;
    cafe.decor ||= {wall:'#568878',floor:'#dfd1ae',wallpaper:'plain'};
    cafe.customers ||= cafe.customer?[cafe.customer]:[];
    const seats=diningSeats(cafe),used=new Set();
    for(const customer of cafe.customers){
        // Older saves already deducted the dish when this customer spawned.
        if(customer.foodCollected===undefined)customer.foodCollected=true;
        const seat=seats.find(s=>s.chairId===customer.chairId)||seats.find(s=>!used.has(s.chairId));
        if(!customer.chairId&&seat)Object.assign(customer,seat);
        if(!customer.paths)customer.paths=customerPaths(cafe,customer);
        used.add(customer.chairId);
    }
    cafe.tableTips ||= {table:cafe.tableMoney||0};
    cafe.customer=cafe.customers[0]||null; // Legacy clients keep working during deployment.
}

const PHASES = { arriving: ['collecting', 4000], collecting: ['seating', 4000], seating: ['eating', 8000], eating: ['leaving', 6000] };
function plotPosition(id) {
    const index = id - 1;
    return { x: 950 + (index % 6) * 20, z: index < 6 ? -25 : 25 };
}
function cafePoint(id, x, z) {
    const plot = plotPosition(id), direction = plot.z < 0 ? 1 : -1;
    return { x: plot.x + x * direction, y: 30.5, z: plot.z + z * direction };
}

class CafeService {
    constructor({ file, io, getUserId, getPlayers, onTravel = () => {}, now = Date.now, random = Math.random }) {
        Object.assign(this, { file, io, getUserId, getPlayers, onTravel, now, random });
        this.state = { version: 1, cafes: [] };
        if (fs.existsSync(file)) {
            this.state = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (this.state.version !== 1 || !Array.isArray(this.state.cafes)) throw new Error('Invalid cafe save; refusing to overwrite it');
        }
        this.timer = null;
        this.builders = new Map();
        for(const cafe of this.state.cafes) normalizeCafe(cafe);
    }
    commit(next) {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        // Write the complete save before publishing changes. The old file survives failed writes.
        const temporary = this.file + '.tmp';
        fs.writeFileSync(temporary, JSON.stringify(next));
        fs.renameSync(temporary, this.file);
        this.state = next;
    }
    snapshot(socketId) {
        const ownerId = this.getUserId(socketId) || null;
        const own = this.state.cafes.find(c => c.ownerId === ownerId);
        return { serverTime: this.now(), ownerId, wallet: own?.wallet || 0, cafes: this.state.cafes.map(({ wallet, inventory, purchases, cookReceipts, ...cafe }) => ({...cafe,...(cafe.ownerId===ownerId?{inventory}:{}),...cafeProgress(cafe),seats:diningSeats(cafe),building:[...this.builders.values()].includes(cafe.ownerId)})) };
    }
    broadcast() {
        for (const socket of this.io.sockets.sockets.values()) socket.emit('cafeState', this.snapshot(socket.id));
    }
    actor(socketId) {
        const player = this.getPlayers()[socketId];
        if (!player || player.isDead || player.mapId !== 'neighborhood') throw new Error('Teleport to Frogstead first');
        const ownerId = this.getUserId(socketId);
        if (!ownerId) throw new Error('Log in to claim a cafe and save your progress');
        return { player, ownerId };
    }
    action(socketId, request, preview=false) {
        const { player, ownerId } = this.actor(socketId);
        if (!request || typeof request !== 'object') throw new Error('Invalid cafe action');
        if(preview&&request.action!=='place')throw new Error('Only placement can be previewed');
        const next = structuredClone(this.state), now = this.now();
        let cafe = next.cafes.find(c => c.ownerId === ownerId),collected=0;
        if (request.action === 'claim') {
            if (cafe) throw new Error('You already own a cafe');
            const plotId = request.plotId;
            if (!Number.isInteger(plotId) || plotId < 1 || plotId > 12) throw new Error('Choose a valid plot');
            if (next.cafes.some(c => c.plotId === plotId)) throw new Error('That plot is already claimed');
            cafe = { ownerId, ownerName: String(player.name || 'Frog').slice(0, 20), plotId, stock: {}, cooking: null, customer: null, wallet: 0, tableMoney: 0, served: 0, visits: 0, nextCustomerAt: now };
            next.cafes.push(cafe);
            cafe.furniture = defaultFurniture();
            normalizeCafe(cafe);
            cafe.nextCustomerAt=now+2000+Math.floor(this.random()*8000);
        } else {
            if (!cafe) throw new Error('Claim a cafe first');
            if(request.action==='open'||request.action==='decor'){
                const center=cafePoint(cafe.plotId,0,0);
                if(![player.x,player.y,player.z].every(Number.isFinite)||Math.hypot(player.x-center.x,player.y-center.y,player.z-center.z)>22)throw new Error('Visit your café first');
                if(request.action==='open'){
                    if(typeof request.open!=='boolean')throw new Error('Invalid café opening state');
                    cafe.open=request.open;
                    if(cafe.open)cafe.nextCustomerAt=now+2000+Math.floor(this.random()*8000);
                }else{
                    if(this.builders.get(socketId)!==ownerId)throw new Error('Enter build mode first');
                    const d=request.decor,hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
                    if(!d||!hex(d.wall)||!hex(d.floor)||!['plain','stripes','panels'].includes(d.wallpaper))throw new Error('Choose valid wall and floor colours');
                    cafe.decor={wall:d.wall,floor:d.floor,wallpaper:d.wallpaper};
                }
                this.commit(next);this.broadcast();return {ok:true,state:this.snapshot(socketId)};
            }
            if(request.action==='buy'){
                const item=Object.hasOwn(ITEMS,request.type)&&ITEMS[request.type],receipt=request.purchaseId;
                if(!item?.price)throw new Error('Choose a shop item');
                if(typeof receipt!=='string'||! /^[a-zA-Z0-9_-]{8,80}$/.test(receipt))throw new Error('Invalid purchase request');
                const center=cafePoint(cafe.plotId,0,0);
                if(![player.x,player.y,player.z].every(Number.isFinite)||Math.hypot(player.x-center.x,player.y-center.y,player.z-center.z)>22)throw new Error('Visit your café to shop');
                const previous=cafe.purchases?.find(p=>p.id===receipt);
                if(previous){if(previous.type!==request.type)throw new Error('Purchase request already used');return {ok:true,state:this.snapshot(socketId)};}
                const owned=cafe.furniture.filter(f=>f.type===request.type).length+(cafe.inventory[request.type]||0);
                if(owned>=item.limit)throw new Error(`You already own the maximum ${item.limit} ${item.name.toLowerCase()} items`);
                if(cafe.wallet<item.price)throw new Error(`You need ${item.price-cafe.wallet} more coins`);
                cafe.wallet-=item.price;cafe.inventory[request.type]=(cafe.inventory[request.type]||0)+1;
                cafe.purchases=[...(cafe.purchases||[]),{id:receipt,type:request.type}].slice(-32);
                this.commit(next);this.broadcast();return {ok:true,state:this.snapshot(socketId)};
            }
            if(request.action==='sign'){
                const sign=request.sign,hex=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
                if(!sign||typeof sign.text!=='string'||sign.text.length>40||/[\x00-\x1f]/.test(sign.text)||!hex(sign.background)||!hex(sign.ink)||!Array.isArray(sign.strokes)||sign.strokes.length>80)throw new Error('Invalid sign design');
                let points=0;
                for(const stroke of sign.strokes){
                    if(!stroke||!hex(stroke.color)||!Number.isFinite(stroke.width)||stroke.width<.005||stroke.width>.1||typeof stroke.erase!=='boolean'||!Array.isArray(stroke.points)||!stroke.points.length)throw new Error('Invalid brush stroke');
                    points+=stroke.points.length;if(points>4000)throw new Error('Too much paint · clear some strokes');
                    for(const p of stroke.points)if(!Array.isArray(p)||p.length!==2||!p.every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw new Error('Invalid paint position');
                }
                // Store only the validated design, never arbitrary client fields or markup.
                cafe.sign={text:sign.text.trim(),background:sign.background,ink:sign.ink,strokes:sign.strokes.map(s=>({color:s.color,width:s.width,erase:s.erase,points:s.points}))};
                this.commit(next);this.broadcast();return {ok:true,state:this.snapshot(socketId)};
            }
            const tableId=request.tableId||'table';
            const station=cafe.furniture.find(item=>item.id===(request.action==='cook'?'stove':tableId));
            if(request.action==='collect'&&(ITEMS[station?.type]?.role||station?.type)!=='table')throw new Error('Choose a dining table');
            if(!station)throw new Error('Station not found');
            const point = cafePoint(cafe.plotId, station.x, station.z);
            if (!['visit', 'cook', 'collect', 'build', 'place', 'remove'].includes(request.action)) throw new Error('Unknown cafe action');
            if (['cook','collect'].includes(request.action) && (!Number.isFinite(player.x) || !Number.isFinite(player.y) || !Number.isFinite(player.z) || Math.hypot(player.x-point.x,player.y-point.y,player.z-point.z)>4.5)) throw new Error(request.action === 'cook' ? 'Walk up to your stove first' : 'Walk up to your table first');
            if (['build','place','remove'].includes(request.action)) {
                const center=cafePoint(cafe.plotId,0,0);
                if(![player.x,player.y,player.z].every(Number.isFinite)||Math.hypot(player.x-center.x,player.y-center.y,player.z-center.z)>22)throw new Error('Walk to your cafe to build');
                if(request.action==='build') {
                    if(typeof request.enabled!=='boolean')throw new Error('Invalid build mode');
                    if(request.enabled)this.builders.set(socketId,ownerId);else this.builders.delete(socketId);
                    this.broadcast();return {ok:true,state:this.snapshot(socketId)};
                }
                if(this.builders.get(socketId)!==ownerId)throw new Error('Enter build mode first');
                if(cafe.cooking&&now<cafe.cooking.cookStartsAt)throw new Error('Let stove preparation finish before rearranging the café');
                const existing=cafe.furniture.find(item=>item.id===request.id);
                if(existing?.id==='food'&&cafe.customers.some(c=>c.phase==='waiting'))throw new Error('Let waiting customers finish before moving the serving table');
                if(existing&&cafe.customers.some(c=>c.chairId===existing.id||c.tableId===existing.id))throw new Error('Let seated customers finish before moving their chair or table');
                if(request.action==='remove') {
                    if(!existing||ITEMS[existing.type].core&&existing.id===existing.type)throw new Error('Keep your starter furniture');
                    if(cafe.customers.some(c=>c.chairId===existing.id||c.tableId===existing.id)||cafe.tableTips[existing.id])throw new Error('Let customers finish and collect this table’s coins first');
                    cafe.furniture=cafe.furniture.filter(item=>item.id!==existing.id);
                    cafe.inventory[existing.type]=(cafe.inventory[existing.type]||0)+1;
                }else{
                    const type=existing?.type||request.type;
                    if(!Object.hasOwn(ITEMS,type))throw new Error('Choose an inventory item');
                    // Food, cooking timers and table coins belong to the cafe, not its
                    // transforms. Moving a station must not lock or reset that progress.
                    if(!existing&&!(cafe.inventory[type]>0))throw new Error('No owned item in inventory · buy one in the shop');
                    const {x,z,rotation}=request;
                    if(![x,z].every(Number.isFinite)||!Number.isInteger(rotation)||rotation<0||rotation>3||!Number.isInteger(x*2)||!Number.isInteger(z*2))throw new Error('Invalid furniture position');
                    const placement={id:existing?.id||type+'-'+Date.now()+'-'+cafe.furniture.length,type,x,z,rotation},size=furnitureSize(placement);
                    const layer=ITEMS[type].layer||'furniture';
                    if(layer==='wall'){
                        const mounted=rotation===0&&z===-7.5&&Math.abs(x)+size.w/2<=6.5||rotation===2&&z===7.5&&Math.abs(x)+size.w/2<=6.5&&Math.abs(x)>=2.2+size.w/2||rotation===1&&x===-6.5&&Math.abs(z)+size.d/2<=7.5||rotation===3&&x===6.5&&Math.abs(z)+size.d/2<=7.5;
                        if(!mounted)throw new Error('Wall decor must face inward on a wall, away from the doorway');
                    }else if(Math.abs(x)+size.w/2>6.6||Math.abs(z)+size.d/2>7.5||layer!=='floor'&&Math.abs(x)<1.6+size.w/2&&z+size.d/2>5.5)throw new Error('Keep furniture inside, and leave the doorway clear');
                    if(cafe.furniture.some(other=>{if(other.id===existing?.id||(ITEMS[other.type].layer||'furniture')!==layer)return false;const s=furnitureSize(other),gap=layer==='floor'?0:.1;return Math.abs(x-other.x)<(size.w+s.w)/2+gap&&Math.abs(z-other.z)<(size.d+s.d)/2+gap;}))throw new Error('That spot overlaps another item');
                    if(existing)Object.assign(existing,placement);else {cafe.furniture.push(placement);cafe.inventory[type]--;}
                }
                for(const customer of cafe.customers){
                    const paths=customerPaths(cafe,customer);if(!paths)throw new Error('That layout blocks a customer route');
                    if(customer.phase==='waiting'){
                        paths.waiting=customer.paths.waiting;
                        if(!route(cafe,paths.waiting[0],paths.waiting[0]))throw new Error('That furniture blocks a waiting customer');
                        customer.paths=paths;continue;
                    }
                    if(customer.phase!=='eating'){
                        const old=customer.paths?.[customer.phase],t=(now-customer.phaseStarted)/(customer.phaseEnds-customer.phaseStarted);
                        const start=old?sampleRoute(old,t):paths[customer.phase][0];
                        const destination=paths[customer.phase].at(-1);
                        // Exiting customers must still pass through the doorway.
                        const current=customer.phase==='leaving'&&start.z<8?route(cafe,start,{x:0,z:8},customer.chairId):route(cafe,start,destination,customer.phase==='seating'||customer.phase==='leaving'?customer.chairId:undefined);
                        if(!current)throw new Error('That furniture blocks a customer in motion');
                        paths[customer.phase]=customer.phase==='leaving'&&start.z<8?[...current,{x:0,z:18}]:current;
                        customer.phaseStarted=now;customer.phaseEnds=now+travelDuration(paths[customer.phase]);
                    }
                    customer.paths=paths;
                }
            }
            if (request.action === 'cook') {
                if (!Object.hasOwn(DISHES, request.dish)) throw new Error('Choose a dish');
                const receipt=request.cookId;
                if(receipt!==undefined){
                    if(typeof receipt!=='string'||! /^[a-zA-Z0-9_-]{8,80}$/.test(receipt))throw new Error('Invalid cooking request');
                    const previous=cafe.cookReceipts?.find(r=>r.id===receipt);
                    if(previous){if(previous.dish!==request.dish)throw new Error('Cooking request already used');return {ok:true,duplicate:true,state:this.snapshot(socketId)};}
                }
                if (cafe.cooking) throw new Error('The stove is already cooking');
                if(cafeProgress(cafe).level<(DISHES[request.dish].unlockLevel||1))throw new Error(`${DISHES[request.dish].name} unlocks at café level ${DISHES[request.dish].unlockLevel}`);
                const servings=DISHES[request.dish].servings||3;
                const free=Math.max(0,PROGRESSION.storageCapacity-Object.values(cafe.stock).reduce((sum,count)=>sum+count,0));
                if (servings>free) throw new Error(`Serving trays are full; need ${servings-free} more spaces (${free} free / ${servings} needed)`);
                const plot=plotPosition(cafe.plotId),direction=plot.z<0?1:-1;
                const approach=stoveApproach(cafe,{x:(player.x-plot.x)*direction,z:(player.z-plot.z)*direction});
                if(!approach)throw new Error('Clear a working spot beside your stove');
                const cookCost=DISHES[request.dish].cookCost||0;
                if(cafe.wallet<cookCost)throw new Error(`Need ${cookCost-cafe.wallet} more gold · batch costs ${cookCost}`);
                cafe.wallet-=cookCost;
                if(receipt)cafe.cookReceipts=[...(cafe.cookReceipts||[]),{id:receipt,dish:request.dish}].slice(-32);
                const prepStartedAt=now+(routeLength(approach)<.1?0:Math.ceil(routeLength(approach)/2.5*1000)),cookStartsAt=prepStartedAt+PROGRESSION.prepSeconds*1000;
                cafe.cooking = { dish: request.dish, servings, cookCost, chefId:socketId, approach, approachStartedAt:now, prepStartedAt, cookStartsAt, readyAt: cookStartsAt + (DISHES[request.dish].cookSeconds||30)*1000 };
            }
            if (request.action === 'collect') {
                const money=cafe.tableTips[tableId]||0;
                if (!money) throw new Error('No money on the table yet');
                cafe.wallet += money;cafe.tableMoney -= money;cafe.tableTips[tableId]=0;
                collected=money;
            }
        }
        // A dry run validates the cloned layout/routes only; never save or broadcast it.
        if(preview)return {ok:true};
        if (request.action !== 'visit') { this.commit(next); this.broadcast(); }
        const position = ['claim', 'visit'].includes(request.action) ? cafePoint(cafe.plotId, 0, 8) : null;
        return { ok: true, collected, tableId:request.tableId||'table', position: position && { ...position, y: 33, mapId: 'neighborhood' }, state: this.snapshot(socketId) };
    }
    tick() {
        const now = this.now(), next = structuredClone(this.state);
        const completed=[];
        let changed = false;
        for(const [id] of this.builders)if(!this.getPlayers()[id]||this.getPlayers()[id].mapId!=='neighborhood'||this.getPlayers()[id].isDead){this.builders.delete(id);changed=true;}
        for (const cafe of next.cafes) {
            if (cafe.cooking && now >= cafe.cooking.readyAt && Object.values(cafe.stock).reduce((sum,count)=>sum+count,0)+(cafe.cooking.servings||3)<=PROGRESSION.storageCapacity) {
                completed.push({ownerId:cafe.ownerId,plotId:cafe.plotId,dish:cafe.cooking.dish,servings:cafe.cooking.servings||3});
                cafe.stock[cafe.cooking.dish] = (cafe.stock[cafe.cooking.dish]||0) + (cafe.cooking.servings||3);
                cafe.cooking = null; changed = true;
            }
            for(const customer of cafe.customers) {
                const dishes=()=>Object.keys(DISHES).filter(d=>cafe.stock[d]>cafe.customers.filter(c=>c!==customer&&c.dish===d&&!c.foodCollected).length);
                if(customer.phase==='waiting'){
                    const available=dishes();
                    if(cafe.open&&now<customer.phaseEnds&&available.length){
                        customer.dish=available[Math.floor(this.random()*available.length)];
                        const pickup=customer.paths.waiting[0];customer.paths.collecting=[pickup,pickup];
                        Object.assign(customer,{phase:'collecting',phaseStarted:now,phaseEnds:now+1000});changed=true;
                    }else if(!cafe.open||now>=customer.phaseEnds){
                        const start=customer.paths.waiting[0],exit=route(cafe,start,{x:0,z:8});
                        if(exit){customer.paths.leaving=[...exit,{x:0,z:18}];Object.assign(customer,{phase:'leaving',phaseStarted:now,phaseEnds:now+travelDuration(customer.paths.leaving),unserved:true});}
                        else customer.finished=true;
                        changed=true;
                    }
                }
                while (!customer.finished && now >= customer.phaseEnds) {
                    const start=customer.phaseEnds;
                    if(customer.phase==='collecting'&&!customer.foodCollected){
                        if(!(cafe.stock[customer.dish]>0)){
                            const available=dishes();
                            if(available.length)customer.dish=available[Math.floor(this.random()*available.length)];
                            else {const pickup=customer.paths.collecting.at(-1);customer.paths.waiting=[pickup,pickup];Object.assign(customer,{dish:null,phase:'waiting',phaseStarted:now,phaseEnds:now+(customer.patienceMs||18000)});changed=true;break;}
                        }
                        cafe.stock[customer.dish]--;customer.foodCollected=true;
                        awardCafeXp(cafe,customer.dish);
                    }
                    if (customer.phase === 'eating') {
                        const tableId=customer.tableId||'table',money=DISHES[customer.dish].price+cafeProgress(cafe).bonusTip;
                        cafe.tableMoney+=money;cafe.tableTips[tableId]=(cafe.tableTips[tableId]||0)+money;cafe.served++;
                    }
                    const phase=PHASES[customer.phase];
                    if(!phase){customer.finished=true;cafe.nextCustomerAt=Math.max(cafe.nextCustomerAt,now+2000+Math.floor(this.random()**2*16000));}
                    else Object.assign(customer,{phase:phase[0],phaseStarted:start,phaseEnds:start+(phase[0]==='eating'?phase[1]:customer.paths?travelDuration(customer.paths[phase[0]]):phase[1])});
                    changed=true;
                }
            }
            cafe.customers=cafe.customers.filter(c=>!c.finished);
            const ownerHere = Object.entries(this.getPlayers()).some(([id,p]) => this.getUserId(id) === cafe.ownerId && p.mapId === 'neighborhood' && !p.isDead);
            if (ownerHere && cafe.open && ![...this.builders.values()].includes(cafe.ownerId) && now >= cafe.nextCustomerAt) {
                const dishes = Object.keys(DISHES).filter(d => cafe.stock[d] > cafe.customers.filter(c=>c.dish===d&&!c.foodCollected).length);
                const seats=diningSeats(cafe).filter(s=>!cafe.customers.some(c=>c.chairId===s.chairId)).map(seat=>({seat,paths:customerPaths(cafe,seat)})).filter(s=>s.paths);
                const available=seats[Math.floor(this.random()*seats.length)];
                if (available) {
                    const {seat,paths}=available;
                    const dish = dishes.length?dishes[Math.floor(this.random()*dishes.length)]:null;
                    cafe.visits++;
                    cafe.customers.push({ id: cafe.ownerId + ':' + cafe.visits,...seat,paths,dish,patienceMs:12000+Math.floor(this.random()*18000),reaction:Math.floor(this.random()*3),foodCollected:false,phase:'arriving',phaseStarted:now,phaseEnds:now+travelDuration(paths.arriving) });
                    cafe.nextCustomerAt=now+2000+Math.floor(this.random()**2*16000);
                    changed = true;
                }
            }
            cafe.customer=cafe.customers[0]||null;
        }
        if (changed) {
            this.commit(next); this.broadcast();
            for(const batch of completed)for(const socket of this.io.sockets.sockets.values())if(this.getUserId(socket.id)===batch.ownerId){const {ownerId,...event}=batch;socket.emit('cafeBatchReady',event);}
        }
    }
    attach(socket) {
        let previewAt=-Infinity;
        socket.on('cafePlacementPreview',(request,callback)=>{
            if(typeof callback!=='function')return;
            if(Date.now()-previewAt<200){callback({ok:false,error:'Preview updating · try again'});return;}
            previewAt=Date.now();
            try{callback(this.action(socket.id,{...request,action:'place'},true));}
            catch(error){callback({ok:false,error:error.code?'Preview unavailable · try again':error.message});}
        });
        socket.on('disconnect',()=>{if(this.builders.delete(socket.id))this.broadcast();});
        socket.on('getCafeState', () => socket.emit('cafeState', this.snapshot(socket.id)));
        socket.on('cafeAction', (request, callback) => {
            if (typeof callback !== 'function') return;
            try { const result = this.action(socket.id, request); if (result.position) this.onTravel(socket.id, result.position); callback(result); }
            catch (error) { callback({ ok: false, error: error.code ? 'Cafe save unavailable; try again' : error.message }); }
        });
    }
    start() {
        this.timer = setInterval(() => { try { this.tick(); } catch (error) { console.error('Cafe save failed:', error.message); } }, 1000);
    }
}
module.exports = { CafeService, cafePoint, DISHES, diningSeats, cafeProgress };
