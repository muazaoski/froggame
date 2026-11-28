import * as THREE from 'three/webgpu';
import {materialColor,output,vec4,vec3,float,mix,color as shaderColor,normalWorld,positionLocal,sin,smoothstep,uv,length} from 'three/tsl';
import * as CANNON from 'cannon-es';
import { Frog } from './Frog.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import {CafeSignEditor,paintCafeSign} from './CafeSign.js';
import {furnitureThumbnail} from './CafeBuildPreview.js';
import {createRecipeModel} from './CafeFoodModels.js';
import {createFrogIcon} from './FrogIcon.js';
import {attachCafeShell} from './CafeShell.js';
import {installCafeUI,arrangeCafeHUD,compactProgress,imageIcon,recipeCardCopy,recipeCookingProgress} from './CafeUI.js';
import ITEMS from '../cafe-layout.json' with { type: 'json' };
import RECIPES from '../cafe-recipes.json' with { type: 'json' };
import PROGRESSION from '../cafe-progression.json' with { type: 'json' };

function furniture(cafe) {return cafe.furniture||Object.entries(ITEMS).filter(([,item])=>item.core).map(([type,item])=>({id:type,type,x:item.x,z:item.z,rotation:0}));}
function station(cafe,id) {return furniture(cafe).find(item=>item.id===id);}
function beside(item,distance) {const angle=item.rotation*Math.PI/2;return {x:item.x+Math.sin(angle)*distance,z:item.z+Math.cos(angle)*distance};}
function customers(cafe) {return cafe.customers||(cafe.customer?[cafe.customer]:[]);}

const dishNames = Object.fromEntries(Object.entries(RECIPES).map(([id,recipe])=>[id,recipe.name]));
export const recipeStars=recipe=>Math.round(Math.min(5,Math.max(0,recipe.stars??.5))*2)/2;
const stockCount = cafe => Object.values(cafe.stock||{}).reduce((sum,count)=>sum+count,0);
export function storageSummary(cafe) {
    const used=stockCount(cafe),capacity=PROGRESSION.storageCapacity;
    return {used,capacity,free:Math.max(0,capacity-used),rows:Object.entries(RECIPES).filter(([dish])=>cafe.stock?.[dish]>0).map(([dish,recipe])=>({dish,name:recipe.name,count:cafe.stock[dish],batch:recipe.servings||3}))};
}
export function batchReadyText(cafe,event) {
    return cafe&&event?.plotId===cafe.plotId&&RECIPES[event.dish]&&Number.isInteger(event.servings)&&event.servings>0&&event.servings<=PROGRESSION.storageCapacity?`+${event.servings} ${dishNames[event.dish]} added to serving table`:'';
}
function cookingStatus(cafe,now) {
    const job=cafe.cooking;if(!job)return '';
    if(now>=job.readyAt)return `${dishNames[job.dish]} ready · need ${Math.max(0,(job.servings||3)-storageSummary(cafe).free)} more tray spaces`;
    const approaching=now<job.prepStartedAt,preparing=now<job.cookStartsAt;
    return (approaching?'Walking to stove':preparing?'Preparing stove':'Cooking '+dishNames[job.dish])+' · '+Math.max(0,Math.ceil(((approaching?job.prepStartedAt:preparing?job.cookStartsAt:job.readyAt)-now)/1000))+'s';
}
function cafeStats(cafe) {
    const level=cafe.level||1,looks=furniture(cafe).reduce((sum,item)=>sum+(ITEMS[item.type]?.looks||0),0);
    return {level,xp:cafe.xp||0,xpToNext:cafe.xpToNext||PROGRESSION.baseLevelXp+(level-1)*PROGRESSION.levelXpGrowth,looks,bonusTip:Math.min(PROGRESSION.maxBonusTip,Math.floor(looks/PROGRESSION.looksPerTip))};
}
export function recipeGoal(cafe) {
    const stats=cafeStats(cafe),locked=Object.values(RECIPES).filter(r=>(r.unlockLevel||1)>stats.level);
    if(!locked.length)return 'All recipes unlocked · keep earning XP';
    const target=Math.min(...locked.map(r=>r.unlockLevel));
    let remaining=stats.xpToNext-stats.xp;
    for(let level=stats.level+1;level<target;level++)remaining+=PROGRESSION.baseLevelXp+(level-1)*PROGRESSION.levelXpGrowth;
    return `Next: ${locked.filter(r=>r.unlockLevel===target).map(r=>r.name).join(' + ')} · Lv.${target} · ${remaining.toLocaleString()} XP away`;
}
export function looksBreakdown(cafe) {
    const stats=cafeStats(cafe),rows=Object.entries(ITEMS).map(([type,item])=>{const count=furniture(cafe).filter(f=>f.type===type).length;return count?`${item.name} × ${count}: ${count*(item.looks||0)} looks`:null;}).filter(Boolean);
    const next=stats.bonusTip>=PROGRESSION.maxBonusTip?'Maximum bonus reached':`${(stats.bonusTip+1)*PROGRESSION.looksPerTip-stats.looks} more looks for +${stats.bonusTip+1} tips`;
    return {rows,total:stats.looks,bonus:stats.bonusTip,next};
}
export function progressionNotice(previous,state) {
    const cafe=state.cafes.find(c=>state.ownerId!=null&&c.ownerId===state.ownerId);
    if(!cafe)return {baseline:null,text:''};
    const level=cafe.level||1,baseline={ownerId:state.ownerId,level:Math.max(level,previous?.ownerId===state.ownerId?previous.level:level)};
    if(!previous||previous.ownerId!==state.ownerId||level<=previous.level)return {baseline,text:''};
    const unlocked=Object.values(RECIPES).filter(r=>(r.unlockLevel||1)>previous.level&&(r.unlockLevel||1)<=level).map(r=>r.name);
    return {baseline,text:`Café level ${level}!${unlocked.length?' Unlocked: '+unlocked.join(' · '):''}`};
}
export function cookingBlockReason({cafe,pending,connected,dead,nearStove,buildMode,dish,wallet=cafe.wallet||0}) {
    if(!connected)return 'Reconnecting · wait to cook';
    if(dead)return 'Respawn before cooking';
    if(pending)return 'Saving · please wait';
    if(buildMode)return 'Finish building before cooking';
    if(cafeStats(cafe).level<(RECIPES[dish]?.unlockLevel||1))return `🔒 Café Lv.${RECIPES[dish].unlockLevel}`;
    if(cafe.cooking)return cookingStatus(cafe,Date.now());
    const free=storageSummary(cafe).free,needed=RECIPES[dish]?.servings||3;
    if(needed>free)return `Serving trays full · need ${needed-free} more spaces (${free} free / ${needed} needed)`;
    if(!nearStove)return 'Walk closer to your stove';
    const cost=RECIPES[dish]?.cookCost||0;if(wallet<cost)return `Need ${cost-wallet} more gold · batch costs ${cost}`;
    return '';
}
const customerColors=['#79b682','#66a9db','#dd8b78','#dfbd64','#ac8ed2','#64b6ad'];
export function buildItemBlockReason(cafe,item,now,storing=false) {
    if(cafe.cooking&&now<cafe.cooking.cookStartsAt)return 'Wait for stove preparation to finish';
    if(item?.id==='food'&&customers(cafe).some(c=>c.phase==='waiting'))return 'Serving table has waiting customers';
    if(item?.id&&customers(cafe).some(c=>c.chairId===item.id||c.tableId===item.id))return 'Reserved for a customer · wait until they leave';
    if(storing&&cafe.tableTips?.[item?.id])return 'Collect this table’s coins before storing';
    return '';
}
export function placementBlockReason(cafe,item,now) {
    const blocked=buildItemBlockReason(cafe,item,now);if(blocked)return blocked;
    const spec=ITEMS[item.type];if(!spec)return 'Choose a furniture item';
    const {x,z,rotation}=item,w=rotation%2?spec.d:spec.w,d=rotation%2?spec.w:spec.d;
    const layer=spec.layer||'furniture';
    if(layer==='wall'){
        const mounted=rotation===0&&z===-7.5&&Math.abs(x)+w/2<=6.5||rotation===2&&z===7.5&&Math.abs(x)+w/2<=6.5&&Math.abs(x)>=2.2+w/2||rotation===1&&x===-6.5&&Math.abs(z)+d/2<=7.5||rotation===3&&x===6.5&&Math.abs(z)+d/2<=7.5;
        if(!mounted)return 'Place on a wall · keep the doorway clear';
    }else{
        if(Math.abs(x)+w/2>6.6||Math.abs(z)+d/2>7.5)return 'Outside the café floor';
        if(layer!=='floor'&&Math.abs(x)<1.6+w/2&&z+d/2>5.5)return 'Blocks the doorway · keep the entrance clear';
    }
    const overlap=furniture(cafe).find(other=>{if(other.id===item.id||(ITEMS[other.type].layer||'furniture')!==layer)return false;const s=ITEMS[other.type],ow=other.rotation%2?s.d:s.w,od=other.rotation%2?s.w:s.d,gap=layer==='floor'?0:.1;return Math.abs(x-other.x)<(w+ow)/2+gap&&Math.abs(z-other.z)<(d+od)/2+gap;});
    return overlap?`Overlaps ${ITEMS[overlap.type].name}`:'';
}
export function customerReaction(cafe,customer,age,ordinal=1) {
    const index=((customer.reaction??ordinal-1)%3+3)%3,name=dishNames[customer.dish]||'my food';
    if(customer.phase==='waiting')return age<7000?['Anything cooking?','I can wait a little!','The shelves are empty…'][index]:cafe.cooking?['Smells good… nearly ready?','Hope it’s ready soon!','I hear the stove!'][index]:['Still waiting…','Getting hungry!','Anything on the menu soon?'][index];
    if(customer.unserved&&customer.phase==='leaving')return ['Maybe next time.','No food today? Aw.','I’ll try again later.'][index];
    if(customer.phase==='collecting')return customer.dish?`${name}, please!`:'Let’s see the menu…';
    if(customer.phase==='seating')return customer.foodCollected!==false?`Got my ${name}!`:'Looking for a seat…';
    if(customer.phase==='eating')return age>=(customer.phaseEnds-customer.phaseStarted)*.78?'One last bite…':[`Mmm… ${name}!`,'So tasty!','Fresh food, happy frog!'][index];
    return {arriving:['Something smells good!','Snack time!','Cute little café!'],leaving:['Thanks! Coins on the table.','Lovely meal. See you!','I’ll be back!']}[customer.phase]?.[index]||'';
}
const outlinedText='color:#fff;-webkit-text-stroke:3px #111;paint-order:stroke fill;text-shadow:1px 1px 0 #111,-1px -1px 0 #111;';
function hudIcon(name) {
    return imageIcon(name);
}
function sampleRoute(points,t) {
    const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.z-points[i].z)),total=lengths.reduce((a,b)=>a+b,0);
    let distance=Math.max(0,Math.min(1,t))*total;
    for(let i=0;i<lengths.length;i++){if(distance<=lengths[i]||i===lengths.length-1){const a=points[i],b=points[i+1],f=lengths[i]?distance/lengths[i]:0;return {x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f,dx:b.x-a.x,dz:b.z-a.z};}distance-=lengths[i];}
    return {...points[0],dx:0,dz:0};
}
function plotPosition(id) { const i=id-1; return {x:950+(i%6)*20,z:i<6?-25:25}; }
function point(id,x,z) { const p=plotPosition(id),d=p.z<0?1:-1;return new THREE.Vector3(p.x+x*d,30.5,p.z+z*d); }

export class CafeSystem {
    constructor(world, network, input) {
        Object.assign(this,{world,network,input});
        this.state={cafes:[],ownerId:null,wallet:0};this.visuals=new Map();this.offset=0;this.pending=false;this.selectedPlot=1;
        this.panel=document.createElement('section');this.panel.id='cafe-hud';this.panel.hidden=true;this.panel.setAttribute('aria-label','Frogstead cafe');
        document.body.appendChild(this.panel);
        this.buildPanel=document.createElement('section');this.buildPanel.id='cafe-build';this.buildPanel.hidden=true;this.buildPanel.setAttribute('aria-label','Cafe build inventory');document.body.appendChild(this.buildPanel);
        this.buildMode=false;this.selection=null;this.rotation=0;
        this.network.socket.on('disconnect',()=>{this.progressBaseline=null;});
        this.popup=document.createElement('section');this.popup.id='cafe-popup';this.popup.hidden=true;this.popup.setAttribute('role','dialog');this.popup.setAttribute('aria-modal','true');document.body.appendChild(this.popup);
        this.input.panelSelector+=', #cafe-popup';
        this.interactMeshes=[];this.clickRay=new THREE.Raycaster();
        const style=document.createElement('style');
        style.textContent=`#cafe-hud{position:fixed;left:20px;top:118px;z-index:1250;display:flex;align-items:center;gap:8px;color:#f4ecd8;font:600 13px Outfit,Arial}#cafe-hud[hidden],#cafe-popup[hidden]{display:none}#cafe-hud button,#cafe-hud .cafe-money{border:1px solid #ffffff30;border-radius:22px;padding:10px 14px;background:#17382ee8;color:#f4ecd8;font:600 13px Outfit,Arial}#cafe-hud .cafe-money{color:#f3cf69}#cafe-hud button,#cafe-popup button{cursor:pointer}#cafe-popup{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9000;width:min(340px,calc(100vw - 40px));box-sizing:border-box;padding:22px;border:1px solid #ffffff30;border-radius:20px;background:#17382ef5;box-shadow:0 18px 70px #0006;color:#f4ecd8;font:14px/1.5 Outfit,Arial}#cafe-popup h2{margin:0 0 12px;font-size:22px}#cafe-popup button,#cafe-popup select{width:100%;margin:5px 0;padding:12px;border:1px solid #ffffff30;border-radius:12px;background:#2b5044;color:white;font:600 14px Outfit,Arial}#cafe-popup p{margin:10px 0;color:#c4d7b7}#cafe-popup small{display:block;color:#c4d7b7;font-weight:400}#cafe-popup button:disabled,#cafe-hud button:disabled{opacity:.45;cursor:default}@media(max-width:700px){#cafe-hud{left:10px;top:110px;gap:5px}#cafe-hud button,#cafe-hud .cafe-money{padding:8px 10px;font-size:12px}}`;
        style.textContent+='.name-tag{font-family:Outfit,Arial;font-weight:800;color:#fff;-webkit-text-stroke:2px #111;paint-order:stroke fill}';
        document.head.appendChild(style);
        const signStyle=document.createElement('style');signStyle.textContent=`#cafe-popup.sign-menu{width:min(650px,calc(100vw - 24px));max-height:calc(100dvh - 32px);overflow:auto;background:#f4efdf;color:#17382e;padding:22px}#cafe-popup.sign-menu h2{margin:4px 0 14px}#cafe-popup.sign-menu .eyebrow{font-size:10px;letter-spacing:2px;color:#64816d}#cafe-popup.sign-menu label{display:flex;flex-direction:column;gap:5px;font-size:11px;font-weight:700}#sign-text{padding:10px;margin:4px 0 12px;width:100%;box-sizing:border-box;border:1px solid #c6cdbd;border-radius:9px;font:600 16px Arial;color:#17382e;background:#fffdf4}#sign-canvas{display:block;width:100%;height:auto;aspect-ratio:4/1;border:5px solid #604c3c;border-radius:5px;box-sizing:border-box;touch-action:none;cursor:crosshair}#cafe-popup .sign-tools{display:flex;align-items:center;gap:12px;margin-top:13px}#cafe-popup .sign-tools label{flex:1}#cafe-popup .sign-tools input[type=color]{width:100%;height:30px;padding:0;border:0;background:transparent}#cafe-popup.sign-menu button{background:#e2e5d7;color:#17382e;border-color:#c6cdbd}#cafe-popup.sign-menu button[aria-pressed=true]{background:#17382e;color:#fff}#cafe-popup.sign-menu p{color:#64816d;font-size:12px}#cafe-popup .sign-actions{display:flex;gap:12px}#cafe-popup.sign-menu #sign-save{background:#17382e;color:#fff}#sign-size{width:100%;accent-color:#17382e}`;document.head.appendChild(signStyle);
        const hudStyle=document.createElement('style');hudStyle.textContent=`#cafe-hud{gap:4px;padding:7px;border:1px solid #ffffff30;border-radius:20px;background:#17382ef0;box-shadow:0 8px 24px #0002;backdrop-filter:blur(12px);max-width:calc(100vw - 40px);box-sizing:border-box}#cafe-hud button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-width:60px;min-height:57px;padding:8px;border:0;border-radius:13px;background:transparent;color:#dce9ce;font:600 10px Outfit,Arial;transition:background .15s,color .15s}#cafe-hud svg{width:24px;height:24px;flex-shrink:0}#cafe-hud button:hover:not(:disabled){background:#ffffff12}#cafe-hud button:focus-visible{outline:2px solid #f3cf69;outline-offset:2px}#cafe-hud button[aria-pressed=true]{background:#f3cf69;color:#17382e}#cafe-hud .cafe-money{display:flex;align-items:center;gap:9px;border:0;border-right:1px solid #ffffff25;border-radius:0;background:transparent;padding:4px 14px 4px 7px;margin-right:3px}#cafe-hud .cafe-money strong{display:block;font-size:21px;line-height:1.1}#cafe-hud .cafe-money small{display:block;color:#adc3a5;font-size:9px;letter-spacing:1px;text-transform:uppercase;margin-top:3px}#cafe-hud .cafe-zoom{display:flex;gap:2px;border-left:1px solid #ffffff25;padding-left:7px;margin-left:3px}#cafe-hud .cafe-zoom button{min-width:34px;min-height:42px;padding:6px}#cafe-hud .cafe-zoom svg{width:19px;height:19px}#cafe-hud button[data-action=collect]{color:#f3cf69}#cafe-hud button[hidden]{display:none}@media(max-width:700px){#cafe-hud{left:10px;top:110px;padding:5px;gap:2px;max-width:calc(100vw - 20px);border-radius:16px}#cafe-hud button{min-width:46px;min-height:52px;padding:6px;font-size:9px}#cafe-hud .cafe-money{padding:4px 8px 4px 4px;gap:5px}#cafe-hud .cafe-money strong{font-size:18px}#cafe-hud .cafe-money svg{width:20px}#cafe-hud .cafe-zoom{padding-left:4px;margin-left:1px}#cafe-hud .cafe-zoom button{min-width:29px}}`;document.head.appendChild(hudStyle);
        const compactStyle=document.createElement('style');compactStyle.textContent='#cafe-build{max-height:calc(100dvh - 290px);overflow:auto}';document.head.appendChild(compactStyle);
        compactStyle.textContent+='#cafe-build .catalog-mode{display:flex;gap:6px;padding:0 10px 10px}#cafe-build .catalog-mode button{flex:1;padding:9px 6px;background:#1c536a;color:#d9e9df;border-color:#72a4ac;font-size:11px}#cafe-build .catalog-mode button[aria-pressed=true]{background:#f3cf69;color:#17382e;border-color:#f3cf69}';
        compactStyle.textContent+='@media(max-width:420px){#cafe-hud{flex-wrap:wrap}#cafe-hud button{min-width:42px}#cafe-hud .cafe-zoom{margin-left:0;border-left:0}}';
        compactStyle.textContent+='#cafe-hud [data-progress] small{display:block}#cafe-hud details>div{position:absolute;top:calc(100% + 8px);left:12px;min-width:200px;max-width:calc(100vw - 60px);padding:14px;border:1px solid #ffffff30;border-radius:12px;background:#17382ef5;box-shadow:0 8px 25px #0004;z-index:1400}';
        compactStyle.textContent+='#cafe-popup.recipe-menu{max-height:calc(100dvh - 24px);overflow:auto}#cafe-popup [data-stars][aria-pressed=true]{background:#f3cf69;color:#17382e}#cafe-popup label{display:block;margin:10px 0}#cafe-popup input[type=color]{display:block;width:100%;height:36px;border:0;border-radius:8px}';
        const buildStyle=document.createElement('style');buildStyle.textContent=`#cafe-build[hidden]{display:none}#cafe-build{position:fixed;left:20px;bottom:85px;z-index:1300;width:min(330px,calc(100vw - 40px));padding:16px;border:1px solid #ffffff28;border-radius:18px;background:#17382ef2;color:#f4ecd8;font:13px/1.5 Outfit,Arial;box-sizing:border-box}#cafe-build header{display:flex;justify-content:space-between;align-items:center}#cafe-build h3{margin:0;font-size:18px}#cafe-build p{margin:9px 0;color:#c4d7b7}#cafe-build .inventory{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}#cafe-build button{padding:9px 6px;border:1px solid #ffffff28;border-radius:10px;background:#2b5044;color:#f4ecd8;cursor:pointer;font:600 12px Outfit,Arial}#cafe-build button:disabled{opacity:.4;cursor:default}#cafe-build button[aria-pressed=true]{border-color:#f3cf69;background:#556143}#cafe-build .build-actions{display:flex;gap:6px;margin-top:12px}#cafe-popup.recipe-menu{width:min(460px,calc(100vw - 32px));padding:24px;background:#f4efdf;color:#233b32;border:0}#cafe-popup.recipe-menu h2{font-size:28px;margin:4px 0 18px}#cafe-popup.recipe-menu .eyebrow{font-size:10px;letter-spacing:2px;color:#64816d}#cafe-popup .recipe-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;max-height:55vh;overflow-y:auto}#cafe-popup.recipe-menu .recipe-card{padding:0;text-align:left;overflow:hidden;background:#fffdf4;border-color:#ddd8c6;color:#233b32}#cafe-popup .dish-art{height:100px;display:grid;place-items:center;background:#e7dcc0;font-size:52px}#cafe-popup .dish-art.soup{background:#d7e1cb}#cafe-popup .recipe-copy{display:block;padding:13px}#cafe-popup.recipe-menu small{color:#748071;margin-top:5px;font-size:11px}#cafe-popup .recipe-price{display:block;color:#9b7426;font-size:11px;margin-bottom:4px}#cafe-popup.recipe-menu .recipe-card:disabled{opacity:1;cursor:not-allowed;background:#eae9dc;color:#68715e}#cafe-popup .cook-label{display:block;margin-top:12px;padding-top:10px;border-top:1px solid #dedfce;color:#426746;font-size:12px}#cafe-popup.recipe-menu p{color:#64816d;font-size:12px}#cafe-popup.recipe-menu .close-recipes{background:transparent;color:#233b32;border-color:#ddd8c6;margin-top:12px}`;document.head.appendChild(buildStyle);
        const click=event=>{const button=event.target.closest('button');if(!button)return;if(button.dataset.opening)this.action('open',undefined,{open:this.own()?.open===false});else if(button.dataset.saveDecor)this.action('decor',undefined,{decor:{wall:this.popup.querySelector('#decor-wall').value,floor:this.popup.querySelector('#decor-floor').value,wallpaper:this.popup.querySelector('#decor-pattern').value}});else if(button.dataset.stars!==undefined){this.recipeStarsFilter=Number(button.dataset.stars);this.recipePage=0;this.renderPopup();}else if(button.dataset.recipePage!==undefined){this.recipePage=Number(button.dataset.recipePage);this.renderPopup();this.popup.querySelector('.recipe-grid').scrollTop=0;}else if(button.dataset.shop)this.openShop();else if(button.dataset.buy)this.action('buy',undefined,{type:button.dataset.buy,purchaseId:crypto.randomUUID()});else if(button.dataset.collapseBuild)this.toggleBuildCollapsed();else if(button.dataset.build)this.toggleBuild();else if(button.dataset.item)this.selectItem({type:button.dataset.item});else if(button.dataset.rotate)this.rotateSelection();else if(button.dataset.cancel)this.selectItem(null);else if(button.dataset.remove)this.action('remove',undefined,{id:this.selection?.id});else if(button.dataset.menu)this.openPopup(button.dataset.menu);else if(button.dataset.close)this.closePopup();else if(button.dataset.action)this.action(button.dataset.action,button.dataset.dish,button.dataset.tableId?{tableId:button.dataset.tableId}:{});};
        buildStyle.textContent+='#cafe-popup .recipe-locked{position:relative;min-height:285px}#cafe-popup .recipe-locked .locked-preview{display:block;filter:blur(8px);opacity:.38;pointer-events:none;user-select:none}#cafe-popup .recipe-locked .locked-lines{display:block;height:130px;margin:18px;background:repeating-linear-gradient(0deg,#a7ae9520 0 12px,transparent 12px 28px);border-radius:8px}#cafe-popup .recipe-locked .locked-label{position:absolute;inset:0;display:grid;place-items:center;padding:15px;background:#eae9dc55;color:#3b5141;font:800 15px Outfit,Arial;text-align:center}';
        this.panel.addEventListener('click',click);this.popup.addEventListener('click',click);
        this.buildPanel.addEventListener('click',click);
        this.buildPanel.addEventListener('click',event=>{const tab=event.target.closest('[data-category]');if(tab){this.buildCategory=tab.dataset.category;this.renderBuild();}const mode=event.target.closest('[data-catalog-mode]');if(mode){this.catalogMode=mode.dataset.catalogMode;this.selectItem(null);}});
        const catalogStyle=document.createElement('style');catalogStyle.textContent=`#cafe-build{left:20px;top:210px;bottom:85px;width:310px;max-height:none;padding:0;border:3px solid #397f97;border-radius:22px;background:#246780;box-shadow:0 12px 35px #0003;display:flex;flex-direction:column;overflow:visible;color:#fff}#cafe-build header{padding:14px 15px 12px;flex-shrink:0;gap:10px}#cafe-build .catalog-title small{display:block;font-size:9px;letter-spacing:2px;color:#b9dfe8}#cafe-build h3{font-size:23px;line-height:1.1;margin-top:4px;text-shadow:0 2px 0 #153d50}#cafe-build .catalog-close{width:34px;height:34px;padding:0;border-radius:10px;border-color:#ffb39b;background:#d56855;color:white;font-size:25px;box-shadow:0 3px 0 #984a3b}#cafe-build .catalog-body{display:flex;flex:1;min-height:0;gap:5px;padding-left:9px}#cafe-build .inventory-scroll{flex:1;min-width:0;overflow:auto;padding:0 5px 10px 0;scrollbar-width:thin;scrollbar-color:#a0c8d6 #1c536a}#cafe-build .inventory{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}#cafe-build .inventory button{position:relative;display:flex;flex-direction:column;min-height:158px;overflow:hidden;padding:8px 5px 7px;background:#fffdf3;color:#244651;border:2px solid #bfd8da;border-radius:13px;box-shadow:0 4px 0 #173e50;text-align:left;transition:transform .12s,border-color .12s;opacity:1}#cafe-build .inventory button:not(:disabled):hover{transform:translateY(-2px);border-color:#f3cf69}#cafe-build .inventory button:focus-visible{outline:3px solid #f3cf69;outline-offset:2px}#cafe-build .inventory button[aria-pressed=true]{background:#fff7d3;border-color:#f3cf69;box-shadow:0 4px 0 #b28d33}#cafe-build .inventory button:disabled{background:#e7e9dd;color:#667a7e;cursor:default}#cafe-build .item-name{font-size:12px;font-weight:800;line-height:1.2;min-height:28px;padding:0 2px}#cafe-build .item-preview{width:100%;height:88px;object-fit:contain;pointer-events:none;margin:auto 0}#cafe-build .item-stock{display:flex;align-items:center;justify-content:space-between;padding:5px 3px 0;font-size:10px;font-weight:800;border-top:1px solid #dde4d4}#cafe-build .item-stock b{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:50%;background:#e7bd59;color:#17382e}#cafe-build .inventory button:disabled .item-stock b{background:#bdcbc3}#cafe-build .catalog-tabs{display:flex;flex-direction:column;gap:6px;width:42px;flex-shrink:0;padding-top:2px}#cafe-build .catalog-tabs button{border:0;border-radius:11px 0 0 11px;background:#1c536a;color:#b9dfe8;font-size:21px;padding:8px 3px;min-height:47px}#cafe-build .catalog-tabs button[aria-pressed=true]{background:#94c7d7;color:#17382e;box-shadow:inset 3px 0 #f3cf69}#cafe-build .catalog-tabs small{display:block;font-size:8px;margin-top:3px}#cafe-build footer{flex-shrink:0;padding:11px 12px 10px;background:#1c536a;border-radius:0 0 18px 18px;border-top:1px solid #ffffff20}#cafe-build footer p{margin:0 0 7px;color:#e0eeda;font-size:11px;line-height:1.4}#cafe-build footer small{font-size:9px;color:#a6c5ca}#cafe-build .build-actions{margin:0 0 7px;flex-wrap:wrap;gap:5px}#cafe-build .build-actions button{flex:1;border-color:#72a4ac;background:#e5eee1;color:#244651;font-size:10px;padding:8px 5px}#cafe-build .build-actions button:disabled{opacity:.35}#cafe-build .catalog-empty{padding:20px;color:#d9e9df}@media(max-width:700px){#cafe-build{left:10px;top:200px;bottom:85px;width:min(285px,74vw)}#cafe-build header{padding:10px}#cafe-build h3{font-size:20px}#cafe-build .catalog-tabs{width:35px}#cafe-build .inventory{gap:7px}#cafe-build .inventory button{min-height:138px}#cafe-build .item-preview{height:72px}#cafe-build .item-name{font-size:10px}#cafe-build footer{padding:8px}#cafe-build .item-stock{font-size:9px}}@media(max-height:600px){#cafe-build{top:150px;bottom:65px}#cafe-build footer small{display:none}#cafe-build header{padding:7px 12px}#cafe-hud{top:80px}}`;document.head.appendChild(catalogStyle);
        catalogStyle.textContent+='@media(max-width:700px){#cafe-hud{flex-wrap:wrap}#cafe-build{top:280px;max-height:calc(100dvh - 310px)}}';
        catalogStyle.textContent+='#cafe-build .catalog-controls{display:flex;gap:6px}#cafe-build .catalog-collapse{width:34px;height:34px;padding:0;font-size:23px}#cafe-build .build-restore{display:none}#cafe-build.is-collapsed{left:10px;top:210px;bottom:85px;width:36px;max-height:none;padding:0;border-width:1px;border-radius:12px;overflow:hidden}#cafe-build.is-collapsed>header,#cafe-build.is-collapsed>.catalog-mode,#cafe-build.is-collapsed>.catalog-body,#cafe-build.is-collapsed>footer{display:none}#cafe-build.is-collapsed>.build-restore{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;height:100%;padding:12px 0;border:0;border-radius:11px;writing-mode:vertical-rl;white-space:nowrap;background:#1c536a;color:#fff;font-size:12px;letter-spacing:1px}#cafe-build .build-restore:focus-visible,#cafe-build .catalog-collapse:focus-visible{outline:2px solid #f3cf69;outline-offset:-3px}@media(max-width:700px){#cafe-build.is-collapsed{top:280px;width:32px}}@media(max-height:600px){#cafe-build.is-collapsed{top:150px;bottom:65px}}';
        this.popup.addEventListener('change',event=>{if(event.target.matches('select'))this.selectedPlot=Number(event.target.value);});
        catalogStyle.textContent+='#cafe-hud button[aria-pressed=true]:hover:not(:disabled){background:#f3cf69}';
        document.addEventListener('keydown',event=>{if(event.code==='Escape'){this.closePopup();if(this.buildMode){if(this.selection)this.selectItem(null);else this.toggleBuild();}}if(event.code==='KeyR'&&this.buildMode&&!event.repeat&&!this.input.blocked){event.preventDefault();this.rotateSelection();}});
        network.socket.on('cafeState',state=>this.receive(state));
        network.socket.on('cafeBatchReady',event=>{const text=batchReadyText(this.own(),event);if(text)this.world.showToast(text);});
        network.socket.on('selfJoined',()=>network.socket.emit('getCafeState'));
        network.socket.on('disconnect',()=>{this.buildMode=false;this.selectItem(null);this.buildPanel.hidden=true;});
        network.socket.emit('getCafeState');
        this.renderPanel();
    }
    own() { return this.state.cafes.find(c=>c.ownerId===this.state.ownerId); }
    cameraCafe() {
        const frog=this.world.localFrog;
        if(this.world.mapId!=='neighborhood'||!frog||frog.isDead){this.cameraPlotId=null;return null;}
        if(this.buildMode&&this.own()){this.cameraPlotId=this.own().plotId;return this.own();}
        const position=frog.body.position;
        const cafe=this.state.cafes.find(c=>{const plot=plotPosition(c.plotId),active=c.plotId===this.cameraPlotId;return Math.abs(position.x-plot.x)<(active?7.5:6.85)&&Math.abs(position.z-plot.z)<(active?8.6:7.95);});
        this.cameraPlotId=cafe?.plotId||null;return cafe||null;
    }
    receive(state) {
        const notice=progressionNotice(this.progressBaseline,state);this.progressBaseline=notice.baseline;
        if(notice.text&&typeof document!=='undefined'){
            this.levelNotice?.remove();clearTimeout(this.levelNoticeTimer);
            const element=document.createElement('div');element.setAttribute('role','status');element.textContent=notice.text;
            element.style.cssText='position:fixed;top:22px;left:50%;transform:translateX(-50%);z-index:9100;width:max-content;max-width:calc(100vw - 40px);box-sizing:border-box;padding:14px 22px;border-radius:16px;background:#f3cf69;color:#17382e;font:800 16px Outfit,Arial;box-shadow:0 8px 30px #0003;pointer-events:none';
            document.body.appendChild(element);element.animate([{opacity:0,scale:'.8'},{opacity:1,scale:'1.08'},{opacity:1,scale:'1'}],{duration:450});
            this.levelNotice=element;this.levelNoticeTimer=setTimeout(()=>element.remove(),5500);
        }
        if(this.signEditor&&state.ownerId!==this.state.ownerId)this.closePopup();
        if(this.selection?.id&&!state.cafes.some(c=>c.ownerId===state.ownerId&&furniture(c).some(item=>item.id===this.selection.id)))this.selectItem(null);
        this.state=state;this.offset=state.serverTime-Date.now();
        this.renderPanel();
        if(this.world.neighborhood)this.syncVisuals();
    }
    renderPanel() {
        installCafeUI();
        const cafe=this.own();
        this.panel.innerHTML=(cafe?`<span class="cafe-money" aria-label="${this.state.wallet} coins">${hudIcon('coin')}<span><strong>${this.state.wallet}</strong><small>Coins</small></span></span><span data-progress style="padding:4px 10px;display:grid;font-size:11px;line-height:1.5"></span><button data-action="visit" title="Go to my café" aria-label="My café">${hudIcon('cafe')}<span>My café</span></button><button data-build="true" aria-pressed="${this.buildMode}" title="${this.buildMode?'Finish building':'Arrange your café'}" aria-label="${this.buildMode?'Done building':'Build'}">${hudIcon('build')}<span>${this.buildMode?'Done':'Build'}</span></button><button data-action="collect" hidden>${hudIcon('collect')}<span>Collect coins</span></button>`:`<button data-menu="claim" title="Claim a café">${hudIcon('cafe')}<span>Claim a café</span></button>`)+`<div class="cafe-zoom" role="group" aria-label="Café zoom"><button data-zoom="-120" title="Zoom in · scroll up" aria-label="Zoom in">${hudIcon('plus')}</button><button data-zoom="120" title="Zoom out · scroll down" aria-label="Zoom out">${hudIcon('minus')}</button></div>`;
        this.panel.querySelectorAll('[data-zoom]').forEach(button=>button.onclick=()=>this.world.adjustCafeZoom(Number(button.dataset.zoom)));
        if(cafe)this.panel.querySelector('.cafe-zoom').insertAdjacentHTML('beforebegin',`<button data-menu="sign" title="Customize your café sign" aria-label="Edit café sign">${hudIcon('sign')}<span>Sign</span></button>`);
        if(cafe)this.panel.querySelector('.cafe-zoom').insertAdjacentHTML('beforebegin',`<button data-shop="true" title="Buy furniture with café coins" aria-label="Furniture shop">${hudIcon('shop')}<span>Shop</span></button>`);
        if(cafe)this.panel.querySelector('.cafe-zoom').insertAdjacentHTML('beforebegin',`<button data-opening="true" aria-pressed="${cafe.open!==false}" aria-label="${cafe.open===false?'Open café':'Close café'}" title="${cafe.open===false?'Open to welcome customers':'Close to stop new arrivals'}">${hudIcon('open')}<span>${cafe.open===false?'Closed':'Open'}</span></button>`);
        arrangeCafeHUD(this.panel);
        this.renderBuild();
        if(!this.popup.hidden)this.renderPopup();
        this.refreshButtons();
    }
    openPopup(menu) {if(menu==='recipes'&&this.buildMode){this.world.showToast('Finish building before cooking');return;}this.input.releaseControls();this.menu=menu;this.popup.hidden=false;this.renderPopup();this.input.syncUIState();this.popup.querySelector('button')?.focus();}
    closePopup() {this.signEditor?.dispose();this.signEditor=null;this.popup.hidden=true;if(this.menu==='decor')this.popup.innerHTML='';this.input.syncUIState();}
    recipeThumbnail(dish) {
        if(typeof document==='undefined')return '';
        this.recipeThumbs ||= new Map();
        if(!this.recipeThumbs.has(dish)){
            const model=createRecipeModel(RECIPES[dish],color=>this.material(color));
            this.recipeThumbs.set(dish,furnitureThumbnail(model));
            model.traverse(mesh=>{mesh.geometry?.dispose();mesh.material?.dispose();});
        }
        return this.recipeThumbs.get(dish);
    }
    renderPopup() {
        const cafe=this.own();
        if(this.menu==='stock'&&cafe){
            this.popup.classList.add('recipe-menu');this.popup.setAttribute('aria-label','Serving table stock');
            const summary=storageSummary(cafe),key=JSON.stringify([cafe.plotId,cafe.stock]);
            if(this.stockMenuKey===key&&this.popup.querySelector('[data-stock-summary]')){this.refreshButtons();return;}
            const scroll=this.popup.scrollTop;this.stockMenuKey=key;
            this.popup.innerHTML=`<span class="eyebrow">THE SERVING TABLE</span><h2>Ready for hungry frogs.</h2><div data-stock-summary><strong>${summary.used} / ${summary.capacity} servings</strong><p>${summary.free} spaces free · same dishes stack automatically</p><progress max="${summary.capacity}" value="${summary.used}" style="width:100%" aria-label="Storage used"></progress>${summary.rows.map(row=>`<div style="display:flex;align-items:center;gap:14px;padding:14px 0;border-bottom:1px solid #23463820"><span aria-hidden="true" style="font-size:28px">${RECIPES[row.dish].icon||'🍽️'}</span><div style="flex:1"><strong>${row.name}</strong><small style="display:block">${row.batch} servings per batch</small></div><strong>${row.count} left</strong></div>`).join('')||'<p>No food ready yet. Cook a batch at your stove.</p>'}</div><p id="cafe-cooking" role="status"></p><button data-menu="recipes">Browse recipes</button><button data-close="true">Back to café</button>`;
            this.popup.scrollTop=scroll;this.refreshButtons();return;
        }
        if(this.menu==='decor'&&cafe){
            this.popup.classList.remove('recipe-menu');this.popup.setAttribute('aria-label','Wall and floor style');
            if(this.popup.querySelector('#decor-wall'))return;
            const d=cafe.decor||{wall:'#568878',floor:'#dfd1ae',wallpaper:'plain'};
            this.popup.innerHTML=`<h2>Make it yours.</h2><label>Wall colour <input id="decor-wall" type="color" value="${d.wall}"></label><label>Wallpaper <select id="decor-pattern">${['plain','stripes','panels'].map(p=>`<option ${d.wallpaper===p?'selected':''}>${p}</option>`).join('')}</select></label><label>Floor colour <input id="decor-floor" type="color" value="${d.floor}"></label><p>Cosmetic only · free · saved to your café.</p><button data-save-decor="true">Save room style</button><button data-close="true">Cancel</button>`;return;
        }
        if(this.menu==='sign'&&cafe){
            if(!this.signEditor)this.signEditor=new CafeSignEditor(this.popup,cafe.sign,cafe.ownerName+'’s café',design=>this.action('sign',undefined,{sign:design}),()=>this.closePopup());
            this.signEditor.setBusy(this.pending);return;
        }
        this.popup.classList.toggle('recipe-menu',this.menu==='recipes');
        if(this.menu==='recipes'&&cafe){
            this.popup.setAttribute('aria-label','Cook a recipe');
            const recipes=Object.entries(RECIPES).filter(([,r])=>!this.recipeStarsFilter||recipeStars(r)===this.recipeStarsFilter),pages=Math.max(1,Math.ceil(recipes.length/8));
            this.recipePage=Math.max(0,Math.min(pages-1,this.recipePage||0));
            const recipeKey=JSON.stringify([cafe.ownerId,cafe.plotId,cafeStats(cafe).level,cafe.stock,this.recipeStarsFilter||0,this.recipePage]);
            if(this.recipeMenuKey===recipeKey&&this.popup.querySelector('.recipe-grid')){this.refreshButtons();return;}
            const recipeScroll=this.popup.scrollTop;
            const recipeGridScroll=this.popup.querySelector('.recipe-grid')?.scrollTop||0;
            this.recipeMenuKey=recipeKey;
            this.popup.innerHTML=`<span class="eyebrow">THE FROGSTEAD KITCHEN</span><h2>Made fresh, served happy.</h2><p data-next-unlock>${recipeGoal(cafe)}</p><nav style="display:flex;gap:5px" aria-label="Recipe star categories">${[0,...new Set(Object.values(RECIPES).map(recipeStars))].sort((a,b)=>a-b).map(s=>`<button data-stars="${s}" aria-pressed="${(this.recipeStarsFilter||0)===s}" style="font-size:12px;padding:8px">${s?s+'★':'All'}</button>`).join('')}</nav><div class="recipe-grid">${recipes.slice(this.recipePage*8,(this.recipePage+1)*8).map(([dish,recipe])=>cafeStats(cafe).level<(recipe.unlockLevel||1)?`<button class="recipe-card recipe-locked" disabled data-action="cook" data-dish="${dish}" aria-label="Locked · Café Lv.${recipe.unlockLevel}"><span class="locked-preview" aria-hidden="true"><span class="dish-art">${this.recipeThumbnail(dish)?`<img src="${this.recipeThumbnail(dish)}" alt="" style="width:140px;height:100px;object-fit:contain">`:recipe.icon||'🍽️'}</span><span class="locked-lines"></span></span><span class="locked-label">Locked · Café Lv.${recipe.unlockLevel}</span></button>`:`<button class="recipe-card" ${cafeStats(cafe).level<(recipe.unlockLevel||1)?'disabled':''} data-action="cook" data-dish="${dish}" aria-label="Cook ${dishNames[dish]}"><span class="dish-art ${dish}" aria-hidden="true">${this.recipeThumbnail(dish)?`<img src="${this.recipeThumbnail(dish)}" alt="" style="width:140px;height:100px;object-fit:contain">`:recipe.icon||'🍽️'}</span>${recipeCardCopy(recipe,recipeStars(recipe),PROGRESSION.prepSeconds,PROGRESSION.defaultRecipeXp,cafe.stock[dish]||0)}</button>`).join('')}</div>${pages>1?`<div class="recipe-pages" aria-label="Recipe pages"><button data-recipe-page="${this.recipePage-1}" ${this.recipePage===0?'disabled':''} aria-label="Previous recipe page">← Previous</button><span>Page ${this.recipePage+1} / ${pages}</span><button data-recipe-page="${this.recipePage+1}" ${this.recipePage===pages-1?'disabled':''} aria-label="Next recipe page">Next →</button></div>`:''}<p id="cafe-cooking" role="status"></p><button class="close-recipes" data-close="true">Back to café</button>`;
            this.popup.scrollTop=recipeScroll;
            this.popup.querySelector('.recipe-grid').scrollTop=recipeGridScroll;
        }else{
            const available=Array.from({length:12},(_,i)=>i+1).filter(id=>!this.state.cafes.some(c=>c.plotId===id));
            if(!available.includes(this.selectedPlot))this.selectedPlot=available[0];
            this.popup.setAttribute('aria-label','Claim a cafe');
            this.popup.innerHTML=`<h2>Your little café</h2><select aria-label="Cafe plot">${available.map(id=>`<option value="${id}" ${id===this.selectedPlot?'selected':''}>Plot ${String(id).padStart(2,'0')}</option>`).join('')}</select><button data-action="claim" ${!this.state.ownerId||!available.length||this.pending?'disabled':''}>Claim café</button><p>${this.state.ownerId?'Starter furniture included. Saved to your account.':'Log in to claim a café and save your progress.'}</p><button data-close="true">Close</button>`;
        }
        this.refreshButtons();
    }
    nearby(cafe,x,z) { return this.world.localFrog?.body?.position && point(cafe.plotId,x,z).distanceTo(new THREE.Vector3().copy(this.world.localFrog.body.position))<4.5; }
    refreshButtons() {
        for(const button of [...this.panel.querySelectorAll('[data-opening]'),...this.popup.querySelectorAll('[data-save-decor]')])button.disabled=this.pending||!this.network.socket.connected||!!this.world.localFrog?.isDead;
        this.signEditor?.setBusy(this.pending||!this.network.socket.connected||!!this.world.localFrog?.isDead);
        this.panel.querySelectorAll('[data-zoom]').forEach(button=>button.disabled=!this.world.cafeCameraKey||this.world.mapId!=='neighborhood'||!!this.world.localFrog?.isDead);
        const cafe=this.own();if(!cafe)return;
        const stoveItem=station(cafe,'stove'),tableItem=furniture(cafe).find(item=>(ITEMS[item.type]?.role||item.type)==='table'&&this.nearby(cafe,item.x,item.z)&&(cafe.tableTips?cafe.tableTips[item.id]:item.id==='table'&&cafe.tableMoney))||station(cafe,'table')||furniture(cafe).find(item=>(ITEMS[item.type]?.role||item.type)==='table');
        const stove=this.nearby(cafe,stoveItem.x,stoveItem.z),table=this.nearby(cafe,tableItem.x,tableItem.z);
        const stats=cafeStats(cafe),progress=this.panel.querySelector('[data-progress]');
        for(const button of this.buildPanel?.querySelectorAll?.('[data-buy], [data-item]')||[]){const type=button.dataset.buy||button.dataset.item,item=ITEMS[type],count=cafe.inventory?.[type]||0,owned=count+furniture(cafe).filter(f=>f.type===type).length;button.disabled=this.pending||!this.network.socket.connected||!!this.world.localFrog?.isDead||(button.dataset.buy?(owned>=item.limit||this.state.wallet<item.price):count<=0);}
        if(progress){const looks=looksBreakdown(cafe),markup=`<strong>Café Lv.${stats.level}</strong><small>${stats.xp.toLocaleString()}/${stats.xpToNext.toLocaleString()} XP</small><span style="display:block;height:4px;border-radius:4px;background:#ffffff20;overflow:hidden"><span style="display:block;height:100%;width:${Math.min(100,stats.xp/stats.xpToNext*100)}%;background:#f3cf69"></span></span><small style="max-width:210px">${recipeGoal(cafe)}</small><details ${this.looksOpen?'open':''}><summary style="cursor:pointer">★ ${stats.looks} looks · +${stats.bonusTip} tip</summary><div style="max-width:210px">${looks.rows.map(row=>`<div>${row}</div>`).join('')}<small>${looks.next}</small><small>Placed items only · stored items add 0</small></div></details>`;if(this.progressMarkup!==markup||!progress.firstChild){progress.innerHTML=markup;this.progressMarkup=markup;progress.querySelector('details').ontoggle=event=>{this.looksOpen=event.target.open;};}progress.title='XP earned when customers take a serving';}
        for(const button of [...this.panel.querySelectorAll('button[data-action]'),...this.popup.querySelectorAll('button[data-action]')])button.disabled=this.pending || !this.network.socket.connected || !!this.world.localFrog?.isDead || (button.dataset.action==='cook'&&(this.buildMode||!stove||!!cafe.cooking||this.state.wallet<(RECIPES[button.dataset.dish]?.cookCost||0)||stockCount(cafe)+(RECIPES[button.dataset.dish]?.servings||3)>PROGRESSION.storageCapacity||stats.level<(RECIPES[button.dataset.dish]?.unlockLevel||1))) || (button.dataset.action==='collect'&&(!table||!cafe.tableMoney));
        const money=cafe.tableTips?cafe.tableTips[tableItem.id]||0:cafe.tableMoney;
        for(const button of this.popup.querySelectorAll('[data-dish]')){
            const dish=button.dataset.dish,recipe=RECIPES[dish],reason=cookingBlockReason({cafe,pending:this.pending,connected:this.network.socket.connected,dead:!!this.world.localFrog?.isDead,nearStove:stove,buildMode:this.buildMode,dish,wallet:this.state.wallet});
            const label=button.querySelector('.cook-label'),active=recipeCookingProgress(cafe.cooking,dish,recipe,Date.now()+this.offset,PROGRESSION.prepSeconds),bar=button.querySelector('.recipe-progress'),timer=button.querySelector('.recipe-countdown');
            if(label)label.textContent=active?.label||(cafe.cooking?'Stove busy':reason||`Cook – ${recipe?.cookCost||0} Gold`);
            if(timer)timer.textContent=active&&active.seconds>0?active.seconds+'s':'';
            if(bar){bar.hidden=!active;bar.setAttribute('aria-valuenow',String(Math.round(active?.percent||0)));bar.firstElementChild.style.width=(active?.percent||0)+'%';}
            button.title=reason||`Prepare and cook ${recipe?.servings||3} servings`;
        }
        const collect=this.panel.querySelector('[data-action="collect"]');if(collect){collect.hidden=!table||!money;collect.dataset.tableId=tableItem.id;const label='Collect '+money+' coins';collect.title=label;collect.setAttribute('aria-label',label);collect.querySelector('span').textContent='Collect '+money;collect.disabled=this.pending||!this.network.socket.connected||!!this.world.localFrog?.isDead;}
        if(progress)compactProgress(progress);
        const cooking=this.popup.querySelector('#cafe-cooking');
        const nextUnlock=this.popup.querySelector('[data-next-unlock]');if(nextUnlock)nextUnlock.textContent=recipeGoal(cafe);
        if(cooking)cooking.textContent=(cafe.cooking?cookingStatus(cafe,Date.now()+this.offset):this.buildMode?'Finish building before cooking':!stove?'Get closer to your stove to cook':stockCount(cafe)>=PROGRESSION.storageCapacity?'Serving trays full · serve some food before cooking':'Separate trays for each dish · gold charged once when cooking starts')+` · Storage ${stockCount(cafe)}/${PROGRESSION.storageCapacity}`;
    }
    action(action,dish,extra={}) {
        if(this.pending||(this.input.blocked&&this.popup.hidden)||!this.network.socket.connected)return;
        if(action==='cook'){if(this.cookRequest?.dish!==dish)this.cookRequest={dish,id:crypto.randomUUID()};extra={...extra,cookId:this.cookRequest.id};}
        this.input.releaseControls();this.pending=true;this.refreshButtons();
        this.network.socket.timeout(6000).emit('cafeAction',{action,dish,plotId:this.selectedPlot,...extra},(error,result)=>{
            this.pending=false;
            if(action==='cook'&&!error)this.cookRequest=null;
            if(error||!result?.ok) {this.world.showToast(result?.error||'Cafe unavailable · try again');this.renderPanel();return;}
            this.receive(result.state);
            if(action==='collect'&&result.collected>0)this.showCollection(result.tableId,result.collected);
            if(action==='build'){this.buildMode=extra.enabled;this.selectItem(null);this.renderPanel();}
            if(action==='place'||action==='remove')this.selectItem(null);
            if(action==='cook'||action==='claim'||action==='sign'||action==='decor')this.closePopup();
            if(result.position){this.world.teleportToMap(result.position);this.world.cameraPitchAngle=Math.max(.45,this.world.cameraPitchAngle);}
            this.world.showToast(action==='build'?(extra.enabled?'Build mode · click furniture to move it':'Cafe open · customers welcome'):action==='remove'?'Item stored · place it again for free':action==='place'?'Layout saved':action==='claim'?'Your café is claimed and saved':action==='cook'&&result.duplicate?'Cooking request already saved · not charged again':action==='cook'?`Preparing stove · ${PROGRESSION.prepSeconds}s, then ${RECIPES[dish]?.cookSeconds||30}s cooking`:action==='collect'?'Coins collected and saved':action==='buy'?`${ITEMS[extra.type].name} bought · saved in Owned inventory`:'Welcome to your café');
            if(action==='sign')this.world.showToast('Your café sign is saved');
            if(action==='decor')this.world.showToast('Wall and floor style saved');
            if(action==='open')this.world.showToast(extra.open?'Café open · customers welcome':'Café closed · current diners can finish');
        });
    }
    showCollection(tableId,amount) {
        const cafe=this.own(),table=this.visuals.get(cafe?.plotId)?.furniture.get(tableId)?.group;
        if(!table||typeof document==='undefined')return;
        // Animate an inner element: CSS2DRenderer owns the outer screen transform.
        const element=document.createElement('div'),text=document.createElement('span');
        element.style.pointerEvents='none';element.appendChild(text);
        text.textContent=`+${amount} coins`;text.style.cssText='display:block;white-space:nowrap;font:900 25px Outfit,Arial;'+outlinedText;
        const label=new CSS2DObject(element);label.position.set(0,2.5,0);table.add(label);
        const animation=text.animate([{transform:'translateY(8px) scale(.5)',opacity:0},{transform:'translateY(-14px) scale(1.2)',opacity:1,offset:.18},{transform:'translateY(-8px) scale(1)',opacity:1,offset:.35},{transform:'translateY(-38px) scale(1)',opacity:0}],{duration:1400,easing:'ease-out'});
        animation.onfinish=()=>{label.removeFromParent();element.remove();};
    }
    toggleBuild() {this.closePopup();this.action('build',undefined,{enabled:!this.buildMode});}
    openShop() {this.catalogMode='shop';this.selectItem(null);if(!this.buildMode)this.toggleBuild();else this.renderBuild();}
    rotateSelection() {if(this.selection){this.rotation=(this.rotation+1)%4;this.placementPreview=null;this.renderBuild();}}
    selectItem(item) {
        this.placementPreview=null;
        // Never change shared material opacity: only the item being moved should fade.
        for(const saved of this.fadedMaterials||[]){saved.mesh.material.dispose();saved.mesh.material=saved.material;saved.mesh.renderOrder=saved.renderOrder;delete saved.mesh.userData.buildMoving;}
        this.fadedMaterials=[];
        if(this.ghost){this.ghost.traverse(mesh=>{mesh.material?.dispose();if(this.ghost.ownsGeometry||mesh===this.ghostFootprint)mesh.geometry?.dispose();});this.ghost.parent?.remove(this.ghost);this.ghost=null;this.ghostFootprint=null;}
        this.selection=item?{...item}:null;this.rotation=item?.rotation||0;
        if(item){
            const source=item.id?this.visuals.get(this.own()?.plotId)?.furniture.get(item.id)?.group:null;
            const copyView=node=>{const view=node.isMesh?new THREE.Mesh(node.geometry,this.material(node.material.color)):new THREE.Group();view.position.copy(node.position);view.quaternion.copy(node.quaternion);view.scale.copy(node.scale);view.visible=node.visible;if(view.isMesh){view.material.opacity=.85;view.material.depthWrite=false;}for(const child of node.children)view.add(copyView(child));return view;};
            const model=source?copyView(source):this.createFurnitureGroup(item.type);
            model.position.set(0,0,0);model.quaternion.identity();
            model.traverse(mesh=>{if(mesh.isMesh){mesh.material.transparent=true;mesh.material.opacity=.85;mesh.material.depthWrite=false;mesh.material.depthTest=false;mesh.renderOrder=30;}});
            const spec=ITEMS[item.type];
            this.ghostFootprint=new THREE.Mesh(new THREE.BoxGeometry(spec.w,.05,spec.d),new THREE.MeshBasicNodeMaterial({color:0xa0d28d,transparent:true,opacity:.6,depthWrite:false,depthTest:false}));this.ghostFootprint.position.y=.18;this.ghostFootprint.renderOrder=25;
            this.ghost=new THREE.Group();this.ghost.ownsGeometry=!source;this.ghost.add(model,this.ghostFootprint);this.world.neighborhood.add(this.ghost);this.ghost.visible=false;
            // Render above transparent floor surfaces, while retaining depth testing.
            if(source)source.traverse(mesh=>{if(!mesh.isMesh)return;this.fadedMaterials.push({mesh,material:mesh.material,renderOrder:mesh.renderOrder});mesh.material=this.material(mesh.material.color);mesh.material.transparent=true;mesh.material.opacity=.5;mesh.material.depthWrite=false;mesh.renderOrder=20;mesh.userData.buildMoving=true;});
        }
        this.renderBuild();
    }
    toggleBuildCollapsed() {
        if(!this.buildCollapsed)this.buildScroll=this.buildPanel.querySelector?.('.inventory-scroll')?.scrollTop??this.buildScroll??0;
        this.buildCollapsed=!this.buildCollapsed;
        this.renderBuild();
        this.buildPanel.querySelector?.(this.buildCollapsed?'.build-restore':'.catalog-collapse')?.focus();
    }
    renderBuild() {
        if(!this.buildPanel)return;
        const wasCollapsed=this.buildPanel.classList?.contains?.('is-collapsed');
        this.buildPanel.hidden=!this.buildMode;
        this.buildPanel.classList?.toggle('is-collapsed',!!this.buildCollapsed);
        const cafe=this.own();if(!this.buildMode||!cafe)return;
        const selected=this.selection,angle=this.rotation*90,category=this.buildCategory||'all';
        const selectedSpec=selected&&ITEMS[selected.type],selectedDetails=selectedSpec?`★ ${selectedSpec.looks||0} looks · ${this.rotation%2?selectedSpec.d:selectedSpec.w} × ${this.rotation%2?selectedSpec.w:selectedSpec.d} tiles · ${selected.id?'Moving · free':'From Owned inventory'}${selectedSpec.layer==='wall'?'<br>Snaps to wall · R changes wall · entrance stays clear':selectedSpec.layer==='floor'?'<br>Furniture can stand on top · floor pieces cannot overlap':''}`:'';
        const categories={all:{name:'Furniture',icon:'▦',items:Object.keys(ITEMS)},seats:{name:'Tables & chairs',icon:'🪑',items:['table','roundTable','chair','stool','cushionChair']},kitchen:{name:'Kitchen',icon:'♨',items:['stove','food','cashier']},decor:{name:'Décor · walls & floors',icon:'🌿',items:['plant','flowerPot','bookshelf','lamp','lantern',...Object.keys(ITEMS).filter(t=>ITEMS[t].layer)]}};
        const active=categories[category]||categories.all,scroll=this.buildCollapsed||wasCollapsed?(this.buildScroll||0):(this.buildPanel.querySelector?.('.inventory-scroll')?.scrollTop??this.buildScroll??0);
        this.buildScroll=scroll;
        this.buildThumbs ||= new Map();
        const preview=type=>{
            if(this.buildThumbs.has(type))return this.buildThumbs.get(type);
            if(typeof document==='undefined')return '';
            const visual=this.visuals.get(cafe.plotId),placed=furniture(cafe).find(f=>f.type===type),source=placed&&visual?.furniture.get(placed.id)?.group;
            const model=source||this.createFurnitureGroup(type),image=furnitureThumbnail(model,[visual?.coins,visual?.steam,placed&&visual?.furniture.get(placed.id)?.coins]);
            if(!source)model.traverse(mesh=>{mesh.geometry?.dispose();mesh.material?.dispose();});
            if(image)this.buildThumbs.set(type,image);return image;
        };
        const shopping=this.catalogMode==='shop',types=active.items.filter(type=>!shopping||ITEMS[type].price);
        const cards=types.map(type=>{
            const item=ITEMS[type],count=cafe.inventory?.[type]||0,placed=furniture(cafe).filter(f=>f.type===type).length,total=count+placed,image=preview(type);
            const capped=total>=item.limit,shortage=Math.max(0,item.price-this.state.wallet);
            const disabled=this.pending||!this.network.socket.connected||!!this.world.localFrog?.isDead||(shopping?(capped||shortage>0):count<=0);
            const label=shopping?'Buy '+item.name+' · '+item.price+' coins':item.name+' · '+count+' available';
            return '<button '+(shopping?'data-buy':'data-item')+'="'+type+'" '+(disabled?'disabled':'')+' aria-pressed="'+(!shopping&&selected?.type===type&&!selected.id)+'" aria-label="'+label+'" title="'+(shopping?(capped?'Ownership limit reached':shortage?'Earn '+shortage+' more coins':'Buy one · saved to Owned'):'Select owned furniture to place')+'"><span class="item-name">'+item.name+'<small style="display:block;color:#8c7228;font-size:10px;margin-top:3px">★ '+(item.looks||0)+' looks · '+item.w+' × '+item.d+'</small></span>'+(image?'<img class="item-preview" src="'+image+'" alt="" draggable="false">':'<span class="item-preview">'+item.icon+'</span>')+'<span class="item-stock"><span>'+(shopping?(capped?'Max owned':shortage?'Need '+shortage+' more':'Buy for '+item.price+' coins'):(count?'In inventory':'None stored'))+'</span><b>'+(shopping?'◉':count)+'</b></span><small style="font-size:9px;padding:4px 3px;color:#667a7e">'+total+'/'+item.limit+' owned · '+placed+' placed</small></button>';
        }).join('');
        this.buildPanel.innerHTML='<header><div class="catalog-title"><small>'+ (shopping?'FURNITURE SHOP':'OWNED INVENTORY')+'</small><h3>'+active.name+'</h3></div><div class="catalog-controls"><button class="catalog-collapse" data-collapse-build="true" aria-expanded="true" aria-label="Collapse build sidebar" title="Collapse build sidebar">‹</button><button class="catalog-close" data-build="true" aria-label="Finish building" title="Finish building">×</button></div></header><button class="build-restore" data-collapse-build="true" aria-expanded="false" aria-label="Expand build sidebar" title="Expand build sidebar"><span aria-hidden="true">›</span>Build · Expand</button><nav class="catalog-mode" aria-label="Shop and inventory"><button data-catalog-mode="owned" aria-pressed="'+!shopping+'">Owned</button><button data-catalog-mode="shop" aria-pressed="'+shopping+'">Shop · '+this.state.wallet+' coins</button><button data-menu="decor">Room style</button></nav><div class="catalog-body"><div class="inventory-scroll"><div class="inventory">'+cards+'</div></div><nav class="catalog-tabs" aria-label="Furniture categories">'+Object.entries(categories).map(([id,c])=>'<button data-category="'+id+'" aria-label="'+c.name+'" title="'+c.name+'" aria-pressed="'+(id===category)+'"><span aria-hidden="true">'+c.icon+'</span><small>'+(id==='all'?'All':id==='seats'?'Seats':id==='kitchen'?'Cook':'Décor')+'</small></button>').join('')+'</nav></div><footer><p>'+(shopping?'Buy once. Store and place again for free.<br>Looks points count only while placed.':selected?ITEMS[selected.type].name+' · '+angle+'°<br>'+selectedDetails:'Pick an owned item, or click furniture to move it.')+'</p>'+(!shopping&&selected?'<p data-placement-status role="status" aria-live="polite" style="min-height:30px;color:#f3cf69">'+(buildItemBlockReason(cafe,selected,Date.now()+(this.offset||0))||this.placementPreview?.text||'Choose a spot · access will be checked')+'</p>':'')+(!shopping?'<div class="build-actions"><button data-rotate="true" '+(!selected?'disabled':'')+'>↻ Rotate · R</button><button data-cancel="true" '+(!selected?'disabled':'')+'>Cancel · Esc</button>'+(selected?.id&&selected.id!==selected.type?'<button data-remove="true">Store item</button>':'')+'</div>':'')+'<small>Customers paused · autosaved · no refunds</small></footer>';
        const list=this.buildPanel.querySelector?.('.inventory-scroll');if(list)list.scrollTop=scroll;
    }
    updateBuild() {
        this.input.rightClickTongue=false;this.input.tongueHeld=false;this.input.leftClickPunch=false;
        if(this.input.blocked)return;
        this.clickRay.setFromCamera(this.input.mouse,this.world.camera);
        if(!this.selection){
            if(!this.input.leftClick)return;
            this.input.consumeLeftClick();
            const visual=this.visuals.get(this.own()?.plotId);
            const hit=visual&&this.clickRay.intersectObjects([...visual.furniture.values()].map(v=>v.group),true)[0];
            if(hit){let node=hit.object;while(node&&!node.userData.furnitureId)node=node.parent;const item=furniture(this.own()).find(f=>f.id===node?.userData.furnitureId);if(item)this.selectItem(item);}
            return;
        }
        const ground=new THREE.Plane(new THREE.Vector3(0,1,0),-30.15),target=new THREE.Vector3();
        if(!this.clickRay.ray.intersectPlane(ground,target)){if(this.ghost)this.ghost.visible=false;return;}
        const cafe=this.own(),plot=plotPosition(cafe.plotId),direction=plot.z<0?1:-1;
        let x=Math.round((target.x-plot.x)*direction*2)/2,z=Math.round((target.z-plot.z)*direction*2)/2;
        if(ITEMS[this.selection.type].layer==='wall'){
            const along=ITEMS[this.selection.type].w/2;
            if(this.rotation%2){x=this.rotation===1?-6.5:6.5;z=Math.max(Math.ceil((-7.5+along)*2)/2,Math.min(Math.floor((7.5-along)*2)/2,z));}
            else{z=this.rotation===0?-7.5:7.5;x=Math.max(Math.ceil((-6.5+along)*2)/2,Math.min(Math.floor((6.5-along)*2)/2,x));}
        }
        const request={id:this.selection.id,type:this.selection.type,x,z,rotation:this.rotation};
        const feedback=this.checkPlacement(cafe,request,Date.now());
        this.ghost.visible=true;this.ghost.position.copy(point(cafe.plotId,x,z));this.ghost.position.y=30;this.ghost.rotation.y=(direction<0?Math.PI:0)+this.rotation*Math.PI/2;this.ghostFootprint.material.color.set(feedback.status==='valid'?0xa0d28d:feedback.status==='invalid'?0xde685b:0xd4bc78);
        this.showPlacementFeedback(feedback);
        if(this.input.leftClick){this.input.consumeLeftClick();if(feedback.status==='valid')this.action('place',undefined,request);else this.world.showToast(feedback.text);}
    }
    showPlacementFeedback(feedback) {
        const label=this.buildPanel?.querySelector?.('[data-placement-status]');
        if(label){if(label.textContent!==feedback.text)label.textContent=feedback.text;label.style.color=feedback.status==='invalid'?'#ffbcaa':feedback.status==='valid'?'#c8ecac':'#f3cf69';}
        const store=this.buildPanel?.querySelector?.('[data-remove]');
        if(store){const reason=buildItemBlockReason(this.own(),this.selection,Date.now()+this.offset,true);store.disabled=!!reason||this.pending||!this.network.socket.connected;store.title=reason||'Return to Owned inventory · free';}
    }
    checkPlacement(cafe,request,now) {
        if(!this.network?.socket.connected)return {status:'invalid',text:'Reconnecting · wait to place'};
        if(this.pending)return {status:'checking',text:'Saving · please wait'};
        const reason=placementBlockReason(cafe,request,now+(this.offset||0));
        if(reason){this.placementPreview=null;return {status:'invalid',text:reason};}
        const key=JSON.stringify([this.state.ownerId,cafe.plotId,request,cafe.furniture,cafe.inventory,cafe.cooking?.cookStartsAt,customers(cafe).map(c=>[c.id,c.phase,c.phaseStarted,c.phaseEnds,c.chairId,c.tableId])]);
        if(this.placementPreview?.key!==key)this.placementPreview={key,since:now,status:'checking',text:'Checking customer access…',checkedAt:0};
        const preview=this.placementPreview;
        if(preview.checkedAt&&now-preview.checkedAt>1500){preview.status='checking';preview.text='Checking customer access…';}
        if(!this.previewRequestPending&&now-preview.since>=250&&(!preview.checkedAt||now-preview.checkedAt>=1000)){
            this.previewRequestPending=true;
            this.network.socket.timeout(1500).emit('cafePlacementPreview',request,(error,result)=>{
                this.previewRequestPending=false;
                if(this.placementPreview!==preview||!this.buildMode||!this.selection)return;
                preview.checkedAt=Date.now();preview.status=!error&&result?.ok?'valid':'invalid';
                preview.text=error?'Could not check access · retrying':result?.ok?'Ready to place · click the floor':result?.error||'Placement unavailable';
            });
        }
        return preview;
    }
    createFurnitureGroup(type) {
        const group=new THREE.Group();
        const addBox=(x,y,z,w,h,d,color,solid=false)=>{const finish=[0x604c3c,0xa67549].includes(color)?'wood':ITEMS[type]?.layer==='floor'&&type!=='cafeRug'?'ceramic':type==='cafeRug'?'fabric':'paint';const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),this.material(color,finish));mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;mesh.userData.buildSolid=solid;group.add(mesh);return mesh;};
        if(type==='table'){addBox(0,1.15,0,2.2,.2,2,0x604c3c,true);addBox(0,.56,0,.3,1.05,.3,0x233b32);}
        if(type==='chair'){addBox(0,.63,0,1.2,.18,1.2,0xb85d4d,true);addBox(0,1.2,.55,1.2,1.1,.18,0xb85d4d);for(const x of [-.45,.45])for(const z of [-.4,.4])addBox(x,.3,z,.12,.6,.12,0x604c3c);}
        if(type==='plant'){addBox(0,.3,0,.65,.6,.65,0xb85d4d,true);for(const [x,y,z] of [[0,1,0],[-.2,1.3,0],[.2,1.25,.15]])addBox(x,y,z,.6,.6,.6,0x7ba45f);}
        if(type==='lamp'){addBox(0,.08,0,.7,.15,.7,0x233b32,true);addBox(0,1.2,0,.1,2.3,.1,0x604c3c);addBox(0,2.4,0,.8,.5,.8,0xe5b944);}
        if(type==='roundTable'){
            const top=new THREE.Mesh(new THREE.CylinderGeometry(1,1,.2,24),this.material(0xa67549));top.position.y=1.15;top.castShadow=top.receiveShadow=true;top.userData.buildSolid=true;group.add(top);
            addBox(0,.56,0,.25,1.05,.25,0x233b32);addBox(0,.08,0,.8,.12,.8,0x233b32);
        }
        if(type==='stool'){addBox(0,.63,0,1,.18,1,0xe5b944,true);for(const x of [-.35,.35])for(const z of [-.35,.35])addBox(x,.3,z,.12,.6,.12,0x604c3c);}
        if(type==='cushionChair'){addBox(0,.58,0,1.2,.12,1.2,0x604c3c,true);addBox(0,.72,0,1.1,.2,1.1,0x5e869c);addBox(0,1.2,.55,1.2,1.1,.18,0x5e869c);for(const x of [-.45,.45])for(const z of [-.4,.4])addBox(x,.3,z,.12,.6,.12,0x604c3c);}
        if(type==='flowerPot'){addBox(0,.3,0,.7,.6,.7,0xdfd1ae,true);for(const [x,z,color] of [[-.2,0,0xe893a1],[.2,.1,0xe5b944],[0,-.2,0xb392ca]]){addBox(x,.85,z,.07,.7,.07,0x568878);addBox(x,1.2,z,.38,.16,.38,color);addBox(x,1.29,z,.14,.1,.14,0xe5b944);}}
        if(type==='bookshelf'){addBox(0,1.05,-.3,2,2.1,.16,0x604c3c,true);for(const x of [-.94,.94])addBox(x,1.05,0,.12,2.1,.8,0xa67549);for(const y of [.1,.8,1.5,2.05])addBox(0,y,0,2,.12,.8,0xa67549);for(const y of [.45,1.15,1.8])for(let i=0;i<6;i++)addBox(-.72+i*.28,y,.16,.19,.48,.45,[0x568878,0xb85d4d,0xe5b944,0x5e869c][i%4]);}
        if(type==='lantern'){addBox(0,.08,0,.7,.15,.7,0x233b32,true);addBox(0,1.05,0,.12,2,.12,0x233b32);addBox(0,2.15,0,.65,.65,.65,0xffcf82);for(const x of [-.32,.32])for(const z of [-.32,.32])addBox(x,2.15,z,.06,.72,.06,0x233b32);addBox(0,2.52,0,.8,.12,.8,0x233b32);addBox(0,1.78,0,.8,.12,.8,0x233b32);}
        if(['creamTile','mintTile','checkerTile'].includes(type)){
            addBox(0,.155,0,1,.025,1,0x604c3c);
            const colors=type==='creamTile'?[0xdfd1ae,0xdfd1ae]:type==='mintTile'?[0x78b49e,0x78b49e]:[0xf0deba,0x568878];
            for(let x=0;x<2;x++)for(let z=0;z<2;z++)addBox((x-.5)*.5,.18,(z-.5)*.5,.485,.025,.485,colors[(x+z)%2]);
        }
        if(type==='cafeRug'){
            addBox(0,.16,0,3,.025,2,0xb85d4d);addBox(0,.18,0,2.7,.015,1.7,0xdfd1ae);
            for(let i=-3;i<=3;i++)addBox(i*.36,.195,0,.12,.01,1.5,0x568878);
        }
        if(ITEMS[type]?.layer==='wall'){
            const spec=ITEMS[type],h=type==='frogTV'?1.35:type==='wallClock'?1:1.15;
            addBox(0,2.35,-.28,spec.w,h,.16,0x604c3c);
            addBox(0,2.35,-.18,spec.w-.12,h-.12,.04,type==='menuBoard'||type==='frogTV'?0x233b32:0xdfd1ae);
            if(type==='wifiSign'){
                for(const r of [.22,.38,.54]){const arc=new THREE.Mesh(new THREE.TorusGeometry(r,.035,6,24,Math.PI*.65),this.material(0x233b32));arc.rotation.z=Math.PI*.175;arc.position.set(0,2.15,-.14);group.add(arc);}
                addBox(0,2.1,-.13,.09,.09,.04,0x233b32);
            }
            if(type==='frogPoster'||type==='frogTV'){
                const face=addBox(0,2.3,-.1,.65,.5,.08,0x78b449);face.userData.tvFace=type==='frogTV';
                for(const x of [-.22,.22]){addBox(x,2.56,-.08,.25,.25,.1,0xf4ecd8);addBox(x,2.55,-.02,.07,.08,.03,0x233b32);}
                addBox(0,2.2,-.03,.24,.06,.04,0x233b32);
            }
            if(type==='frogTV'){
                const ticker=addBox(0,1.88,-.12,2.1,.09,.04,0xe5b944);ticker.userData.tvTicker=true;
                for(const x of [-.85,.85])addBox(x,2.3,-.13,.16,.7,.04,0x5e869c);
                addBox(.98,1.75,-.13,.06,.06,.03,0x78b449);
            }
            if(type==='coffeePoster'){
                addBox(0,2.27,-.1,.48,.4,.08,0xb85d4d);addBox(.3,2.27,-.1,.14,.25,.07,0xb85d4d);
                addBox(0,2.05,-.08,.7,.05,.08,0x604c3c);for(const x of [-.12,.12])addBox(x,2.63,-.09,.04,.2,.04,0x568878);
            }
            if(type==='menuBoard')for(let i=0;i<4;i++){addBox(-.1,2.65-i*.2,-.12,.95-i*.08,.035,.02,0xdfd1ae);addBox(.55,2.65-i*.2,-.12,.12,.035,.02,0xe5b944);}
            if(type==='wallClock'){
                const face=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.04,32),this.material(0xdfd1ae));face.rotation.x=Math.PI/2;face.position.set(0,2.35,-.12);group.add(face);
                for(let i=0;i<12;i++)addBox(Math.sin(i*Math.PI/6)*.34,2.35+Math.cos(i*Math.PI/6)*.34,-.08,.035,.035,.02,0x604c3c);
                for(const [length,kind] of [[.27,'minute'],[.18,'hour']]){const pivot=new THREE.Group();pivot.position.set(0,2.35,-.04);pivot.userData.clockHand=kind;const hand=addBox(0,length/2,0,.03,length,.025,0x233b32);group.remove(hand);pivot.add(hand);group.add(pivot);}
            }
        }
        return group;
    }
    material(color,finish='paint') {
        const roughness={paint:.78,wood:.72,ceramic:.42,fabric:.98,metal:.32}[finish]??.78;
        const material=new THREE.MeshStandardNodeMaterial({color,roughness,metalness:finish==='metal'?.65:0,transparent:false});
        material.userData.finish=finish;
        const grain=finish==='wood'?sin(positionLocal.x.mul(14).add(sin(positionLocal.z.mul(3)).mul(1.4))).mul(.025).add(.975):float(1);
        // Keep the authored Blender albedo neutral. Scene ACES handles highlights
        // once; a second material-level curve muddies the cream/sage palette.
        material.colorNode=materialColor.mul(grain);
        material.outputNode=output;
        return material;
    }
    tryInteract() {
        if(!this.input.leftClick||this.input.profileClick||this.input.blocked)return;
        this.clickRay.setFromCamera(this.input.mouse,this.world.camera);
        const targets=this.interactMeshes.filter(mesh=>{for(let node=mesh;node;node=node.parent)if(!node.visible)return false;return true;});
        const hit=this.clickRay.intersectObjects(targets,false)[0];
        if(!hit)return;
        const blocker=this.clickRay.intersectObjects(this.world.terrainMeshes.filter(mesh=>{for(let node=mesh;node;node=node.parent)if(!node.visible)return false;return true;}),false)[0];
        if(blocker&&blocker.distance<hit.distance-.15&&blocker.object!==hit.object)return;
        this.input.consumeLeftClick();this.input.rightClickTongue=false;this.input.tongueHeld=false;
        if(hit.object.userData.plotId!==this.own()?.plotId){this.world.showToast('This is another frog’s café');return;}
        if(hit.object.userData.cafeAction==='recipes')this.openPopup('recipes');
        else if(hit.object.userData.cafeAction==='stock')this.openPopup('stock');
        else if(hit.object.userData.cafeAction==='sign')this.openPopup('sign');
        else this.action('collect',undefined,{tableId:hit.object.userData.tableId||'table'});
    }
    createCafe(cafe) {
        // Replace the empty plot marker with the cafe's own sign, not an overlapping label.
        for(const child of this.world.neighborhood.children)if(child.userData.plotId===cafe.plotId)child.visible=false;
        const root=new THREE.Group(),plot=plotPosition(cafe.plotId);
        root.position.set(plot.x,30,plot.z);root.rotation.y=plot.z<0?0:Math.PI;
        this.world.neighborhood.add(root);
        const cream=this.material(0xdfd1ae,'ceramic'),wood=this.material(0x604c3c,'wood'),mint=this.material(0x568878),coral=this.material(0xb85d4d),dark=this.material(0x233b32),gold=this.material(0xe5b944,'metal'),wallSurfaces=[];
        const box=(x,y,z,w,h,d,material,solid=false)=>{
            // NodeMaterial.clone() does not copy the base color in this Three version.
            // Give occluding solids independent materials without losing their palette.
            const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),solid?this.material(material.color,material.userData.finish):material);mesh.position.set(x,y,z);root.add(mesh);
            mesh.castShadow=mesh.receiveShadow=true;
            if(solid&&material===mint&&(Math.abs(x)>=7||Math.abs(z)>=8))wallSurfaces.push(mesh);
            // Café cutaways use visibility, not the arena's camera-to-frog fade.
            if(solid){const p=point(cafe.plotId,x,z),body=new CANNON.Body({mass:0,material:this.world.physics.groundMaterial,collisionFilterGroup:this.world.physics.FILTER_TERRAIN});body.addShape(new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2)));body.position.set(p.x,30+y,p.z);this.world.physics.world.addBody(body);this.world.terrainMeshes.push(mesh);mesh.userData.body=body;}
            return mesh;
        };
        const parts=new Map();
        const capture=(id,start,x,z)=>{const group=new THREE.Group();for(const mesh of root.children.slice(start)){root.remove(mesh);mesh.position.x-=x;mesh.position.z-=z;group.add(mesh);}group.userData.furnitureId=id;root.add(group);parts.set(id,{group});};
        // Open-front, roofless starter shell: everything stays visible from the chase camera.
        const floorSurface=box(0,.075,0,14,.12,16,this.material(0xdfd1ae,'wood'));
        box(0,.75,-8,14,1.5,.3,mint,true);
        box(-7,.6,0,.3,1.2,16,mint,true);box(7,.6,0,.3,1.2,16,mint,true);
        // Stove, burners, pot and serving shelf.
        const stoveStart=root.children.length;
        box(-4,.75,-4,2,1.5,2,coral,true);box(-4,1.56,-4,2.1,.12,2.1,dark);
        // One burner matches the stove's single concurrent cooking slot.
        box(-4,1.65,-4,1.1,.07,1.1,wood);
        const pot=new THREE.Mesh(new THREE.CylinderGeometry(.35,.3,.42,10),mint);pot.position.set(-4,1.9,-4);root.add(pot);
        for(const mesh of root.children.slice(stoveStart)){mesh.userData.cafeAction='recipes';mesh.userData.plotId=cafe.plotId;this.interactMeshes.push(mesh);}
        const steam=new THREE.Group();root.add(steam);
        for(let i=0;i<3;i++){const puff=new THREE.Mesh(new THREE.SphereGeometry(.13,6,4),this.material(0xd6dfcb));puff.position.set(-4,2.3+i*.3,-4);steam.add(puff);}
        capture('stove',stoveStart,-4,-4);
        const flame=new THREE.Mesh(new THREE.ConeGeometry(.24,.32,8),this.material(0xffb63d));flame.position.set(0,1.72,0);parts.get('stove').group.add(flame);flame.visible=false;
        let stoveLabel;
        if(typeof document!=='undefined'){
            const element=document.createElement('div');element.style.cssText='white-space:pre-line;text-align:center;font:800 15px/1.35 Outfit,Arial;pointer-events:none;'+outlinedText;
            stoveLabel=new CSS2DObject(element);stoveLabel.position.set(0,3.2,0);parts.get('stove').group.add(stoveLabel);
        }
        // Cashier counter, register screen, and food ready for pickup.
        const cashierStart=root.children.length;
        box(4,.7,-4,3,1.4,2,mint,true);box(4,1.47,-4,3.2,.15,2.2,wood);
        box(4.8,1.72,-4,.7,.35,.7,dark);box(4.8,2,-4.25,.65,.45,.12,dark);box(4.8,2,-4.17,.48,.28,.02,gold);
        capture('cashier',cashierStart,4,-4);
        const foodStart=root.children.length;
        const servingTop=box(-4,1.12,1,3,.2,1.8,wood,true);servingTop.userData.cafeAction='stock';servingTop.userData.plotId=cafe.plotId;this.interactMeshes.push(servingTop);
        for(const x of [-5.1,-2.9])for(const z of [.45,1.55])box(x,.54,z,.15,1.08,.15,mint);
        const shelf=new THREE.Group();shelf.position.set(-4,0,1);root.add(shelf);
        const trays=new Map();
        for(const [dish,recipe] of Object.entries(RECIPES)){
            const tray=new THREE.Group();shelf.add(tray);
            const servings=[];
            trays.set(dish,{group:tray,servings});
        }
        let foodLabel;
        if(typeof document!=='undefined'){
            const element=document.createElement('div');element.style.cssText='font:800 14px/1.5 Outfit,Arial;white-space:pre-line;text-align:center;pointer-events:none;'+outlinedText;
            foodLabel=new CSS2DObject(element);foodLabel.position.set(0,3,0);shelf.add(foodLabel);
        }
        capture('food',foodStart,-4,1);
        // One dining set with a chair that faces the tabletop.
        const tableStart=root.children.length;
        const tableMesh=box(2,1.15,1,2.2,.2,2,wood,true);tableMesh.userData.cafeAction='collect';tableMesh.userData.plotId=cafe.plotId;this.interactMeshes.push(tableMesh);box(2,.56,1,.3,1.05,.3,dark);
        capture('table',tableStart,2,1);
        const chairStart=root.children.length;
        box(2,.63,3,1.2,.18,1.2,coral,true);box(2,1.2,3.55,1.2,1.1,.18,coral);
        for(const x of [1.55,2.45])for(const z of [2.6,3.4])box(x,.3,z,.12,.6,.12,wood);
        capture('chair',chairStart,2,3);
        const tableGroup=parts.get('table').group;
        const coins=new THREE.Group();tableGroup.add(coins);
        for(let i=0;i<4;i++){const coin=new THREE.Mesh(new THREE.CylinderGeometry(.16,.16,.06,10),gold);coin.position.set(-.65+(i%2)*.35,1.3+Math.floor(i/2)*.07,.4);coins.add(coin);}
        const exteriorStart=root.children.length;
        box(0,2.5,-8,14,2,.3,mint,true);
        box(-7,2.3,0,.3,2.2,16,mint,true);box(7,2.3,0,.3,2.2,16,mint,true);
        for(const x of [-4.3,4.3]){box(x,1.7,8,5.4,3.4,.3,mint,true);box(x,1.9,8.17,4.2,1.6,.08,dark);box(x,1.9,8.23,3.9,1.3,.04,this.material(0xa2c9b3));box(x,1.9,8.27,.08,1.4,.05,cream);}
        box(0,3.15,8,3.2,.5,.3,wood,true);
        // Keep a real doorway visible in cutaway view, even when its wall is hidden.
        const doorFrame=new THREE.Group();root.add(doorFrame);
        for(const x of [-1.55,1.55]){const post=box(x,1.5,8,.16,3,.45,wood);root.remove(post);doorFrame.add(post);}
        const lintel=box(0,3,8,3.25,.18,.45,wood);root.remove(lintel);doorFrame.add(lintel);
        const door=box(-1.35,1.35,7.35,.15,2.7,1.3,coral);root.remove(door);doorFrame.add(door);
        const doorWindow=box(-1.25,1.8,7.35,.04,1.1,.85,this.material(0xa2c9b3));root.remove(doorWindow);doorFrame.add(doorWindow);
        box(0,3.6,0,14.8,.35,16.8,coral);
        for(let i=0;i<10;i++)box(-6.3+i*1.4,2.8,8.7,1.4,.15,1.6,i%2?cream:coral);
        const exterior=new THREE.Group(),roof=new THREE.Group(),shell=[];
        for(const mesh of root.children.slice(exteriorStart)){
            if(mesh===doorFrame)continue;
            root.remove(mesh);exterior.add(mesh);
            const index=this.world.wallMeshes.indexOf(mesh);if(index>=0)this.world.wallMeshes.splice(index,1);
            // Roof and awning disappear inside; far walls and doorway remain.
            if(mesh.position.y>=3.4||mesh.position.z>8.4){exterior.remove(mesh);roof.add(mesh);}
            else shell.push({mesh,side:mesh.position.z<-7?'back':mesh.position.x<-6?'left':mesh.position.x>6?'right':mesh.position.z>7&&Math.abs(mesh.position.x)>2?'front':null});
        }
        root.add(exterior,roof);
        const signGroup=new THREE.Group();root.add(signGroup);
        const signFrame=new THREE.Mesh(new THREE.BoxGeometry(8.5,2.25,.22),this.material(0x604c3c));signFrame.position.set(0,4.8,8.55);signGroup.add(signFrame);
        const signBoard=new THREE.Mesh(new THREE.PlaneGeometry(8.1,1.85),new THREE.MeshBasicNodeMaterial({color:0xf4ecd8,side:THREE.DoubleSide}));signBoard.position.set(0,4.8,8.68);signBoard.userData.cafeAction='sign';signBoard.userData.plotId=cafe.plotId;signGroup.add(signBoard);this.interactMeshes.push(signBoard);
        let signCanvas,signTexture;
        if(typeof document!=='undefined'){signCanvas=document.createElement('canvas');signCanvas.width=800;signCanvas.height=200;signTexture=new THREE.CanvasTexture(signCanvas);signTexture.colorSpace=THREE.SRGBColorSpace;signBoard.material.map=signTexture;signBoard.material.color.set(0xffffff);}
        root.updateMatrixWorld(true);this.world._raycastTargets=null;
        const buildGrid=new THREE.Group(),gridMaterial=new THREE.MeshBasicNodeMaterial({color:0xffffff,transparent:true,opacity:.45,depthWrite:false});
        const vertical=new THREE.BoxGeometry(.035,.008,15),horizontal=new THREE.BoxGeometry(13,.008,.035);
        for(let x=-6.5;x<=6.5;x+=.5){const line=new THREE.Mesh(vertical,gridMaterial);line.position.set(x,.15,0);line.renderOrder=10;buildGrid.add(line);}
        for(let z=-7.5;z<=7.5;z+=.5){const line=new THREE.Mesh(horizontal,gridMaterial);line.position.set(0,.15,z);line.renderOrder=10;buildGrid.add(line);}
        buildGrid.visible=false;root.add(buildGrid);
        const visual={root,coins,steam,flame,stoveLabel,buildGrid,signGroup,signBoard,signCanvas,signTexture,shelf,trays,foodLabel,exterior,roof,shell,doorFrame,floorSurface,wallSurfaces,furniture:parts,npcs:new Map()};
        this.applyLayout(cafe,visual);
        if(typeof window!=='undefined')void attachCafeShell(this,cafe,visual);
        return visual;
    }
    applyLayout(cafe,visual) {
        for(const [id,part] of visual.furniture)if(part.shadow&&!furniture(cafe).some(item=>item.id===id)){part.shadow.removeFromParent();part.shadow.geometry.dispose();part.shadow.material.dispose();}
        this.applyDecor(cafe,visual);
        const layout=furniture(cafe),key=JSON.stringify(layout);if(visual.layoutKey===key)return;
        for(const [id,part] of visual.furniture){if(layout.some(item=>item.id===id))continue;part.group.traverse(mesh=>{if(mesh.userData.body)this.world.physics.world.removeBody(mesh.userData.body);this.interactMeshes=this.interactMeshes.filter(m=>m!==mesh);this.world.terrainMeshes=this.world.terrainMeshes.filter(m=>m!==mesh);this.world.wallMeshes=this.world.wallMeshes.filter(m=>m!==mesh);mesh.geometry?.dispose();mesh.material?.dispose();});visual.root.remove(part.group);visual.furniture.delete(id);}
        for(const item of layout){
            let part=visual.furniture.get(item.id);
            if(!part){
                const group=this.createFurnitureGroup(item.type);group.userData.furnitureId=item.id;visual.root.add(group);part={group};visual.furniture.set(item.id,part);
                if((ITEMS[item.type]?.role||item.type)==='lamp'){
                    // Actual placements only: previews and inventory thumbnails
                    // must not create invisible lights in the room.
                    const light=new THREE.PointLight(0xffcf82,18,12,2);
                    light.position.set(0,2.15,0);group.add(light);part.light=light;
                    const shade=group.children[2];shade.material.emissive.setHex(0xffcf82);shade.material.emissiveIntensity=.2;
                }
                group.traverse(mesh=>{if(!mesh.userData.buildSolid)return;const {width=ITEMS[item.type].w,height:h,depth=ITEMS[item.type].d}=mesh.geometry.parameters;const w=width,d=depth;const body=new CANNON.Body({mass:0,material:this.world.physics.groundMaterial,collisionFilterGroup:this.world.physics.FILTER_TERRAIN});body.addShape(new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2)));this.world.physics.world.addBody(body);mesh.userData.body=body;this.world.terrainMeshes.push(mesh);});
                if((ITEMS[item.type]?.role||item.type)==='table'){
                    const top=group.children[0];top.userData.cafeAction='collect';top.userData.plotId=cafe.plotId;top.userData.tableId=item.id;this.interactMeshes.push(top);
                    const coins=new THREE.Group();group.add(coins);part.coins=coins;
                    for(let i=0;i<4;i++){const coin=new THREE.Mesh(new THREE.CylinderGeometry(.16,.16,.06,10),this.material(0xe5b944));coin.position.set(-.65+(i%2)*.35,1.3+Math.floor(i/2)*.07,.4);coins.add(coin);}
                }
            }
            if(!ITEMS[item.type].layer&&!part.shadow){
                const spec=ITEMS[item.type],shade=new THREE.MeshBasicNodeMaterial({color:0x182520,transparent:true,depthWrite:false});
                shade.opacityNode=float(.16).mul(float(1).sub(smoothstep(float(.12),float(.5),length(uv().sub(.5)))));
                part.shadow=new THREE.Mesh(new THREE.PlaneGeometry(spec.w*1.2,spec.d*1.2),shade);
                part.shadow.rotation.x=-Math.PI/2;part.shadow.position.y=.215;part.shadow.userData.cafeContactShadow=true;visual.root.add(part.shadow);
            }
            if(part.shadow){part.shadow.position.set(item.x,.215,item.z);part.shadow.rotation.z=-item.rotation*Math.PI/2;}
            part.group.position.set(item.x,0,item.z);part.group.rotation.y=item.rotation*Math.PI/2;part.group.updateMatrixWorld(true);
            part.group.traverse(mesh=>{const body=mesh.userData.body;if(body){
                // A thin tabletop lets a radius-.5 frog walk beneath it. Block its
                // complete footprint, from floor to tabletop, without changing the model.
                if(['table','food'].includes(ITEMS[item.type]?.role||item.type)&&!mesh.userData.cafeFullCollider){
                    const {width=ITEMS[item.type].w,height,depth=ITEMS[item.type].d}=mesh.geometry.parameters,top=mesh.position.y+height/2;
                    body.removeShape(body.shapes[0]);body.addShape(new CANNON.Box(new CANNON.Vec3(width/2,top/2,depth/2)));
                    mesh.userData.bodyOffsetY=top/2-mesh.position.y;mesh.userData.cafeFullCollider=true;
                }
                const p=mesh.getWorldPosition(new THREE.Vector3()),q=mesh.getWorldQuaternion(new THREE.Quaternion());body.position.set(p.x,p.y+(mesh.userData.bodyOffsetY||0),p.z);body.quaternion.set(q.x,q.y,q.z,q.w);body.aabbNeedsUpdate=true;
            }});
        }
        visual.root.updateMatrixWorld(true);this.world._raycastTargets=null;visual.layoutKey=key;
    }
    applyDecor(cafe,visual) {
        const d=cafe.decor||{wall:'#568878',floor:'#dfd1ae',wallpaper:'plain'},key=JSON.stringify(d);if(visual.decorKey===key)return;
        visual.decorKey=key;visual.wallTexture?.dispose();let texture=null;
        if(d.wallpaper!=='plain'&&typeof document!=='undefined'){
            const canvas=document.createElement('canvas');canvas.width=canvas.height=128;const ctx=canvas.getContext('2d');ctx.fillStyle=d.wall;ctx.fillRect(0,0,128,128);ctx.fillStyle='rgba(255,255,255,.13)';
            if(d.wallpaper==='stripes'){for(let x=0;x<128;x+=32)ctx.fillRect(x,0,12,128);}else{ctx.strokeStyle='rgba(255,255,255,.3)';ctx.lineWidth=3;ctx.strokeRect(8,8,112,112);}
            texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(4,1);
        }
        visual.wallTexture=texture;for(const mesh of visual.wallSurfaces||[]){mesh.material.map=texture;mesh.material.color.set(texture?'#ffffff':d.wall);mesh.material.needsUpdate=true;}
        visual.floorSurface?.material.color.set(d.floor);
        visual.model?.decorate(d,texture);
    }
    syncVisuals() {
        for(const cafe of this.state.cafes){if(!this.visuals.has(cafe.plotId))this.visuals.set(cafe.plotId,this.createCafe(cafe));else this.applyLayout(cafe,this.visuals.get(cafe.plotId));}
        for(const cafe of this.state.cafes){const visual=this.visuals.get(cafe.plotId),key=JSON.stringify([cafe.ownerName,cafe.sign]);if(visual.signCanvas&&visual.signKey!==key){paintCafeSign(visual.signCanvas,cafe.sign,cafe.ownerName+'’s café');visual.signTexture.needsUpdate=true;visual.signKey=key;}}
    }
    createCustomer(visual,customer) {
        const npc=new THREE.Group(),pose=new THREE.Group(),crumbs=new THREE.Group();npc.add(pose,crumbs);this.world.neighborhood.add(npc);
        const plate=new THREE.Group();visual.root.add(plate);
        const base=new THREE.Mesh(new THREE.CylinderGeometry(.35,.35,.05,12),this.material(0xdfd1ae));plate.add(base);
        const meal=createRecipeModel(RECIPES[customer.dish]||{},color=>this.material(color));meal.position.y=.03;plate.add(meal);
        for(let i=0;i<7;i++){const crumb=new THREE.Mesh(new THREE.BoxGeometry(.07,.07,.07),this.material(0xe5b944));crumbs.add(crumb);}
        const ordinal=Number(String(customer.id).split(':').at(-1))||String(customer.id).length;
        const color=customerColors[(ordinal-1)%customerColors.length];
        const body=new CANNON.Body({type:CANNON.Body.KINEMATIC,shape:new CANNON.Sphere(.5),material:this.world.physics.frogMaterial,collisionFilterGroup:this.world.physics.FILTER_FROG||2,collisionFilterMask:(this.world.physics.FILTER_TERRAIN||1)|(this.world.physics.FILTER_FROG||2)});
        this.world.physics.world.addBody(body);
        let bubble,bubbleText;
        if(typeof document!=='undefined'){
            const element=document.createElement('div');element.style.cssText='max-width:170px;padding:6px 9px;border:1px solid #ffffff80;border-radius:13px 13px 13px 3px;background:#15251de0;box-shadow:0 3px 8px #0003;text-align:left;white-space:pre-line;font:800 13px/1.35 Outfit,Arial;pointer-events:none;'+outlinedText;
            // CSS2DRenderer owns the outer display style when hiding labels.
            const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:7px;';element.appendChild(row);
            const portrait=document.createElement('span');portrait.style.cssText='display:flex;flex:0 0 26px;align-items:center;';portrait.innerHTML=createFrogIcon(color,false,26,18);
            bubbleText=document.createElement('span');bubbleText.style.minWidth='0';row.appendChild(portrait);row.appendChild(bubbleText);
            bubble=new CSS2DObject(element);bubble.position.set(0,2.1,0);npc.add(bubble);
        }
        return {npc,pose,crumbs,plate,meal,body,bubble,bubbleText,color,ordinal,dish:customer.dish,modelReady:false};
    }
    updateCustomer(cafe,visual,customer,now,inMap) {
        let view=visual.npcs.get(customer.id);
        if(!view){view=this.createCustomer(visual,customer);visual.npcs.set(customer.id,view);}
        if(view.dish!==customer.dish){view.meal.traverse(mesh=>{mesh.geometry?.dispose();mesh.material?.dispose();});view.plate.remove(view.meal);view.meal=createRecipeModel(RECIPES[customer.dish]||{},color=>this.material(color));view.meal.position.y=.03;view.plate.add(view.meal);view.dish=customer.dish;}
        const {npc,pose,crumbs,plate,meal}=view;
        npc.visible=inMap;
        if(!view.modelReady&&Frog.modelGeometry){
            const model=Frog.modelGeometry.clone();Frog.prototype.applyColor.call(view,model);pose.add(model);view.modelReady=true;
        }
        const age=Math.max(0,now-customer.phaseStarted),t=Math.max(0,Math.min(1,age/Math.max(1,customer.phaseEnds-customer.phaseStarted))),eating=customer.phase==='eating';
        // Old saved diners have no pickup flag; their seating phase implies pickup.
        const carrying=customer.phase==='seating'&&customer.foodCollected!==false&&!!RECIPES[customer.dish];
        const food=beside(station(cafe,'food'),1.7),chair=station(cafe,customer.chairId||'chair')||station(cafe,'chair'),table=station(cafe,customer.tableId||'table')||station(cafe,'table');
        let a,b;
        switch(customer.phase){
            case 'arriving':a=point(cafe.plotId,0,18);b=point(cafe.plotId,0,8);break;
            case 'collecting':a=point(cafe.plotId,0,8);b=point(cafe.plotId,food.x,food.z);break;
            case 'waiting':a=b=point(cafe.plotId,food.x,food.z);break;
            case 'seating':a=point(cafe.plotId,food.x,food.z);b=point(cafe.plotId,chair.x,chair.z);break;
            case 'eating':a=b=point(cafe.plotId,chair.x,chair.z);break;
            default:if(t<.5){a=point(cafe.plotId,chair.x,chair.z);b=point(cafe.plotId,0,8);}else{a=point(cafe.plotId,0,8);b=point(cafe.plotId,0,18);}
        }
        const travelT=customer.phase==='leaving'?(t<.5?t*2:(t-.5)*2):t;
        npc.position.copy(a).lerp(b,travelT);npc.position.y=eating?31.35:30.65+Math.abs(Math.sin(now/140))*.12;
        const path=customer.paths?.[customer.phase];let routed;
        if(path?.length){routed=sampleRoute(path,t);npc.position.x=point(cafe.plotId,routed.x,routed.z).x;npc.position.z=point(cafe.plotId,routed.x,routed.z).z;}
        const direction=eating?point(cafe.plotId,table.x,table.z).sub(a):routed?new THREE.Vector3(routed.dx,0,routed.dz).multiplyScalar(plotPosition(cafe.plotId).z<0?1:-1):new THREE.Vector3().subVectors(b,a);
        if(direction.lengthSq()>.00001)npc.rotation.y=Math.atan2(direction.x,direction.z);
        const bite=Math.max(0,Math.sin(age/170));
        pose.rotation.x=eating?bite*.045:carrying?-.025:0;
        view.body.position.copy(npc.position);view.body.velocity.set(0,0,0);view.body.aabbNeedsUpdate=true;view.body.collisionFilterMask=inMap?3:0;
        if(view.bubble){
            const text=customerReaction(cafe,customer,age,view.ordinal);
            if(view.bubbleText.textContent!==text)view.bubbleText.textContent=text;
            view.bubble.visible=inMap&&!this.buildMode&&!!text&&(customer.phase==='waiting'?age%7000<3000:eating?(age%7000>350&&age%7000<2500):age>350&&age<3000);
        }
        if(view.mouthMesh&&view.mouthBaseScale){view.mouthMesh.scale.copy(view.mouthBaseScale);if(eating)view.mouthMesh.scale.y*=1+bite*.45;}
        // Each reserved chair gets its own plate, toward its edge of the shared table.
        const dx=chair.x-table.x,dz=chair.z-table.z,length=Math.hypot(dx,dz)||1;
        const plateParent=carrying?npc:visual.root;
        if(plate.parent!==plateParent)plateParent.add(plate);
        if(carrying){plate.position.set(0,.2,.95);plate.rotation.set(0,0,Math.sin(age/180)*.025);}
        else {
            plate.rotation.set(0,0,0);
            plate.position.set(table.x+dx/length*.55,1.31,table.z+dz/length*.55);
            // Briefly set the carried plate down rather than teleporting it to the table.
            if(eating){const settle=Math.min(1,age/400),smooth=settle*settle*(3-2*settle);plate.position.lerp(new THREE.Vector3(chair.x-dx/length*.95,.85,chair.z-dz/length*.95),1-smooth);}
        }
        plate.visible=inMap&&(carrying||eating)&&!!RECIPES[customer.dish];
        meal.scale.setScalar(eating?Math.max(.06,1-t*.94):1);
        crumbs.visible=inMap&&eating;
        if(eating){
            npc.updateMatrixWorld(true);
            const mouth=view.mouthMesh?npc.worldToLocal(view.mouthMesh.getWorldPosition(new THREE.Vector3())):new THREE.Vector3(0,.25,.55);
            crumbs.position.copy(mouth);
            crumbs.children.forEach((crumb,i)=>{
                crumb.visible=bite>.12;
                const age=(now/520+i/7)%1,spread=(i-3)*.055;
                crumb.position.set(spread*age*3,.07+age*.18-age*age*.65,.12+age*(.25+(i%3)*.07));crumb.rotation.set(age*6,i+age*5,age*4);crumb.scale.setScalar(1-age*.7);crumb.material.color.set(RECIPES[customer.dish]?.color||0xe5b944);
            });
        }
    }
    update(dt) {
        const inMap=this.world.mapId==='neighborhood'&&!!this.world.localFrog;
        if(typeof document!=='undefined')document.body.classList.toggle('cafe-ui',inMap);
        this.panel.hidden=!inMap;
        if(!inMap&&!this.popup.hidden)this.closePopup();
        if((!inMap||this.world.localFrog?.isDead)&&this.buildMode){this.buildMode=false;this.selectItem(null);if(this.buildPanel)this.buildPanel.hidden=true;this.network.socket.timeout(6000).emit('cafeAction',{action:'build',enabled:false},()=>{});}
        if(this.ghost)this.ghost.visible=false;
        const prepNow=Date.now()+this.offset;
        for(const frog of new Set([this.world.localFrog,...Object.values(this.world.frogs||{})].filter(Boolean))){
            const cafe=this.state.cafes.find(c=>c.cooking&&c.cooking.chefId===frog.id&&prepNow<c.cooking.cookStartsAt);
            const stove=cafe&&station(cafe,'stove');
            const job=cafe?.cooking,approaching=job&&prepNow<job.prepStartedAt&&job.approach?.length;
            const step=approaching&&sampleRoute(job.approach,Math.min(1,(prepNow-job.approachStartedAt+200)/(job.prepStartedAt-job.approachStartedAt)));
            frog.cafePreparation=inMap&&stove&&frog.mapId!=='arena'&&!frog.isDead?{progress:(prepNow-job.prepStartedAt)/(job.cookStartsAt-job.prepStartedAt),target:point(cafe.plotId,stove.x,stove.z),walkTarget:step?point(cafe.plotId,step.x,step.z):null}:null;
        }
        if(this.world.localFrog?.cafePreparation)this.input.releaseControls?.();
        if(inMap&&!this.world.localFrog?.cafePreparation){if(this.buildMode)this.updateBuild();else this.tryInteract();}
        if(inMap&&!this.wasInMap){this.syncVisuals();this.network.socket.emit('getCafeState');}
        this.wasInMap=inMap;
        this.uiTimer=(this.uiTimer||0)+dt;
        if(inMap&&this.uiTimer>.2){this.uiTimer=0;this.refreshButtons();}
        if(!this.world.neighborhood)return;
        const now=Date.now()+this.offset;
        for(const cafe of this.state.cafes) {
            const visual=this.visuals.get(cafe.plotId);if(!visual)continue;
            const position=this.world.localFrog?.body?.position,plot=plotPosition(cafe.plotId);
            const editing=this.buildMode&&cafe.ownerId===this.state.ownerId;
            visual.buildGrid.visible=inMap&&editing;
            const inside=inMap&&(editing||this.world.cafeCameraPlotId===cafe.plotId||position&&Math.abs(position.x-plot.x)<=7.4&&Math.abs(position.z-plot.z)<=8.4);
            const camera=this.world.camera?.position,orientation=plot.z<0?1:-1,cx=((camera?.x??plot.x)-plot.x)*orientation,cz=((camera?.z??plot.z+10)-plot.z)*orientation;
            visual.inside=inside;visual.cameraX=cx;visual.cameraZ=cz;
            if(visual.model)visual.model.visibility(inside,cx,cz);
            else{
                visual.roof.visible=!inside;visual.signGroup.visible=!inside;
                for(const {mesh,side} of visual.shell)mesh.visible=!inside||side==='back'&&cz>=0||side==='front'&&cz<=0||side==='left'&&cx>=0||side==='right'&&cx<=0||side===null;
            }
            visual.coins.visible=(cafe.tableTips?cafe.tableTips.table:cafe.tableMoney)>0;
            for(const [id,part] of visual.furniture)if(part.coins)part.coins.visible=(cafe.tableTips?.[id]||0)>0;
            for(const [id,part] of visual.furniture)if(part.shadow)part.shadow.visible=this.selection?.id!==id;
            for(const item of furniture(cafe)){
                const part=visual.furniture.get(item.id);if(!part||ITEMS[item.type]?.layer!=='wall')continue;
                part.group.visible=editing||!inside||item.rotation===0&&cz>=0||item.rotation===2&&cz<=0||item.rotation===1&&cx>=0||item.rotation===3&&cx<=0;
                if(item.type==='frogTV'||item.type==='wallClock')part.group.traverse(node=>{
                    if(node.userData.tvFace)node.scale.y=1+Math.sin(now/350)*.06;
                    if(node.userData.tvTicker)node.material.color.setHex(Math.floor(now/3000)%2?0xe5b944:0x78b49e);
                    if(node.userData.clockHand){const date=new Date(now),angle=node.userData.clockHand==='minute'?date.getMinutes()/60:((date.getHours()%12)+date.getMinutes()/60)/12;node.rotation.z=-angle*Math.PI*2;}
                });
            }
            visual.shelf.visible=true;
            const stocked=Object.keys(RECIPES).filter(dish=>(cafe.stock[dish]||0)>0);
            const columns=Math.max(1,Math.ceil(Math.sqrt(stocked.length*3/1.8))),rows=Math.max(1,Math.ceil(stocked.length/columns));
            for(const [dish,tray] of visual.trays){
                const count=cafe.stock[dish]||0,index=stocked.indexOf(dish);tray.group.visible=count>0;
                if(count>0&&!tray.servings.length){
                    const base=new THREE.Mesh(new THREE.BoxGeometry(1.22,.06,1.35),this.material(0xdfd1ae));base.position.y=1.27;tray.group.add(base);
                    for(let j=0;j<3;j++){const serving=createRecipeModel(RECIPES[dish],color=>this.material(color));serving.position.set((j%2)*.45-.22,1.31,Math.floor(j/2)*.5-.22);tray.group.add(serving);tray.servings.push(serving);}
                }
                const scale=Math.min(1,2.8/columns/1.22,1.6/rows/1.35);tray.group.scale.set(scale,1,scale);
                tray.group.position.set(((index%columns)+.5-columns/2)*2.8/columns,0,(Math.floor(index/columns)+.5-rows/2)*1.6/rows);
                tray.servings.forEach((serving,i)=>serving.visible=i<Math.min(count,3));
            }
            if(visual.foodLabel){const text=stocked.map(dish=>dishNames[dish]+' · '+cafe.stock[dish]+' left').join('\n')||'Serving table · empty';if(visual.foodLabel.element.textContent!==text)visual.foodLabel.element.textContent=text;visual.foodLabel.visible=inMap&&inside&&!this.selection;}
            const preparing=!!cafe.cooking&&now<cafe.cooking.cookStartsAt;
            const finished=!!cafe.cooking&&now>=cafe.cooking.readyAt;
            visual.steam.visible=!!cafe.cooking&&!preparing&&!finished;
            if(visual.flame){visual.flame.visible=visual.steam.visible;visual.flame.scale.setScalar(.85+Math.sin(now/90)*.15);}
            if(visual.stoveLabel){
                const text=cookingStatus(cafe,now).replace(' · ','\n');
                if(visual.stoveLabel.element.textContent!==text)visual.stoveLabel.element.textContent=text;
                visual.stoveLabel.visible=inMap&&inside&&!!cafe.cooking&&!this.selection;
            }
            visual.steam.children.forEach((p,i)=>{p.position.y=2.3+((now/1200+i*.3)%1);p.scale.setScalar(.7+((now/1200+i*.3)%1)*.6);});
            const active=customers(cafe);
            for(const [id,view] of visual.npcs)if(!active.some(c=>c.id===id)){
                view.npc.parent.remove(view.npc);view.plate.parent.remove(view.plate);
                this.world.physics.world.removeBody(view.body);view.bubble?.element.remove();
                // The GLTF clone shares geometry with the player; dispose only our effects.
                for(const group of [view.crumbs,view.plate])group.traverse(mesh=>{mesh.geometry?.dispose();mesh.material?.dispose();});
                view.pose.traverse(mesh=>mesh.material?.dispose());visual.npcs.delete(id);
            }
            for(const customer of active)this.updateCustomer(cafe,visual,customer,now,inMap);
        }
    }
}
