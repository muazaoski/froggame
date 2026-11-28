// Café UI only: keep gameplay handlers and stable menu DOM owned by CafeSystem.
export function recipeCardCopy(recipe,stars,prepSeconds,defaultXp,ready){
    const potIcon='<svg class="cook-pot" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 11v7a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-7M3 12h3m12 0h3M5 10h14M8 9a4 4 0 0 1 8 0M12 5c-2-2 2-2 0-4M7 6c-2-2 2-2 0-4M17 6c-2-2 2-2 0-4"/></svg>';
    const statArt={clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 8v5l3 2M9 2h6M12 2v3"/></svg>',plate:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="4.5"/><path d="M2 4v16M22 4v16"/></svg>'};
    const rows=[['gold','$',`${recipe.cookCost||0} gold / batch`],['gold','+',`${recipe.price} coins / serving`],['clock','◷',`${recipe.cookSeconds||30}s cook + ${prepSeconds}s prep`],['plate','◉',`${recipe.servings||3} servings`],['xp','XP',`+${recipe.xp??defaultXp} XP / serving`]];
    return `<span class="recipe-copy"><span class="recipe-heading"><strong class="recipe-name">${recipe.name}</strong><span class="recipe-rating" aria-label="${stars} out of 5 stars">★ ${stars}<span> / 5</span></span></span><span class="recipe-stats">${rows.map(([kind,icon,text])=>`<span class="recipe-stat"><span class="stat-icon ${kind}" aria-hidden="true">${statArt[kind]||icon}</span><span class="stat-text">${text}</span></span>`).join('')}</span><span class="recipe-description">${recipe.description||''}</span><span class="recipe-ready">${ready} ready on serving table</span><span class="recipe-footer"><span class="recipe-cook-row">${potIcon}<span class="cook-label">Cook – ${recipe.cookCost||0} Gold</span><span class="recipe-countdown"></span></span><span class="recipe-progress" hidden role="progressbar" aria-label="Cooking progress" aria-valuemin="0" aria-valuemax="100"><span></span></span></span></span>`;
}
export function recipeCookingProgress(job,dish,recipe,now,prepSeconds){
    if(!job||job.dish!==dish)return null;
    const start=job.cookStartsAt??job.readyAt-(recipe.cookSeconds||30)*1000;
    const prepStart=job.prepStartedAt??start-prepSeconds*1000;
    const preparing=now<start,approaching=now<prepStart;
    const ready=now>=job.readyAt;
    return {label:ready?'Ready · waiting for tray space':approaching?'Walking to stove':preparing?'Preparing stove':`Cooking ${recipe.name}`,seconds:Math.max(0,Math.ceil(((approaching?prepStart:preparing?start:job.readyAt)-now)/1000)),percent:Math.max(0,Math.min(100,(now-start)/Math.max(1,job.readyAt-start)*100))};
}
export function imageIcon(name){
    const asset=name==='coin'?'collect':name;
    return `<img class="ui-image-icon" src="/ui-icons/cozy-v1/${asset}.png" width="32" height="32" alt="" aria-hidden="true" draggable="false">`;
}
export function updateMusicButton(button,muted){
    button.innerHTML=imageIcon('music');button.classList.toggle('muted',muted);
    button.setAttribute('aria-label',muted?'Unmute music':'Mute music');button.setAttribute('aria-pressed',String(muted));
}
export function arrangeCafeHUD(panel){
    if(typeof document==='undefined')return;
    const stats=document.createElement('div');stats.className='cafe-status';
    for(const node of panel.querySelectorAll('.cafe-money,[data-progress]'))stats.appendChild(node);
    const dock=document.createElement('nav');dock.className='cafe-dock';dock.setAttribute('aria-label','Café actions');
    const zoom=panel.querySelector('.cafe-zoom'),collect=panel.querySelector('[data-action="collect"]');
    for(const node of [...panel.children])if(node!==zoom&&node!==collect)dock.appendChild(node);
    panel.append(stats,dock);if(collect)collect.classList.add('cafe-collect');
}
export function compactProgress(progress){
    if(typeof document==='undefined')return;
    const goal=[...progress.children].filter(n=>n.tagName==='SMALL')[1];
    const details=progress.querySelector('details>div');if(goal&&details)details.prepend(goal);
}
export function installCafeUI(){
    if(typeof document==='undefined')return;
    if(document.getElementById('cafe-ui-style'))return;
    const style=document.createElement('style');style.id='cafe-ui-style';style.textContent=`
#cafe-popup.recipe-menu:has(.recipe-grid){width:min(850px,calc(100vw - 32px));height:min(900px,calc(100dvh - 32px));max-height:calc(100dvh - 32px);padding:24px;background:#191a19;color:#fafafa;border:1px solid #ffffff20;border-radius:24px;box-shadow:0 24px 90px #0008;display:flex;flex-direction:column;overflow:hidden}
#cafe-popup[hidden]{display:none!important}
#cafe-popup.recipe-menu:has(.recipe-grid)>:not(.recipe-grid){flex-shrink:0}
#cafe-popup.recipe-menu:has(.recipe-grid) h2{color:#fafafa;margin-bottom:8px;font-size:26px}
#cafe-popup.recipe-menu:has(.recipe-grid) .eyebrow{color:#e3bd68}
#cafe-popup.recipe-menu:has(.recipe-grid) p{color:#a7aaa4}
#cafe-popup.recipe-menu [data-next-unlock]{margin:6px 0;font-size:12px}
#cafe-popup.recipe-menu:has(.recipe-grid) nav{margin:16px 0 12px}
#cafe-popup.recipe-menu:has(.recipe-grid) [data-stars]{background:#292b28;border-color:#ffffff18;color:#ccc}
#cafe-popup.recipe-menu:has(.recipe-grid) [data-stars][aria-pressed=true]{background:#e4bd68;color:#24241e}
#cafe-popup.recipe-menu .recipe-grid{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:max-content;gap:16px;max-height:none;min-height:0;flex:1;padding:3px 7px 8px 3px;scrollbar-color:#686451 #20221f;scrollbar-width:thin;overscroll-behavior:contain}
#cafe-popup.recipe-menu .recipe-grid .recipe-card{margin:0;padding:18px;background:#232422;border:1px solid #ffffff20;border-radius:20px;box-shadow:0 6px 14px #0003;color:#fff;text-align:left;align-self:stretch;transition:border-color .15s,background .15s}
#cafe-popup.recipe-menu .recipe-grid .recipe-card:disabled{background:#232422;color:#fff;opacity:1}
#cafe-popup.recipe-menu .recipe-grid .recipe-card:not(:disabled):hover{border-color:#dcb768;background:#282923}
#cafe-popup.recipe-menu .recipe-card:focus-visible{outline:2px solid #edc975;outline-offset:1px}
#cafe-popup.recipe-menu .recipe-grid .dish-art{position:relative;height:170px;border:1px solid #c4b18b80;border-radius:16px;background:radial-gradient(ellipse at 50% 48%,#988151,#57574e 80%);overflow:hidden}
#cafe-popup.recipe-menu .recipe-grid .dish-art img{position:absolute;inset:6px;width:calc(100% - 12px)!important;height:calc(100% - 12px)!important;min-width:0;min-height:0;object-fit:contain;object-position:center;filter:drop-shadow(0 3px 2px #0003);pointer-events:none}
#cafe-popup.recipe-menu .recipe-copy{padding:20px 2px 0;display:flex;flex-direction:column;height:auto;box-sizing:border-box}
#cafe-popup .recipe-heading{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:8px;min-height:56px;margin-bottom:16px}
#cafe-popup .recipe-name{font-size:25px;font-weight:800;line-height:1.1;flex:1;min-width:0;letter-spacing:-.5px}
#cafe-popup .recipe-rating{white-space:nowrap;color:#e4bd68;font-size:22px;line-height:1.2;font-weight:700}
#cafe-popup .recipe-rating>span{color:#8e918c;font-size:15px;font-weight:400}
#cafe-popup .recipe-stats{display:grid;gap:10px}
#cafe-popup .recipe-stat{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:400;line-height:1.35}
#cafe-popup .stat-icon{width:24px;height:24px;display:inline-grid;place-items:center;flex:none;background:#989b94;color:#252623;border-radius:50%;font:800 12px Arial}
#cafe-popup .stat-icon.gold{background:linear-gradient(140deg,#ffe28b,#cda24f);color:#926a23;box-shadow:inset 0 0 0 2px #f9d776;font-size:17px}
#cafe-popup .stat-icon.clock,#cafe-popup .stat-icon.plate{background:none;color:#989b94;font-size:27px}
#cafe-popup .stat-icon{line-height:1;align-self:center}
#cafe-popup .stat-icon svg{display:block;width:100%;height:100%}
#cafe-popup .stat-text{display:flex;align-items:center;min-height:24px;line-height:20px;margin:0;padding:0}
#cafe-popup .recipe-description{display:block;margin:18px 0 10px;color:#a2a59e;font-size:14px;font-weight:400;line-height:1.55}
#cafe-popup .recipe-ready{display:block;color:#888d82;font-size:11px;margin-bottom:10px;font-weight:400}
#cafe-popup .recipe-footer{display:block;margin-top:auto;border-top:1px solid #ffffff20;padding-top:15px}
#cafe-popup .recipe-cook-row{display:flex;gap:6px;align-items:center;justify-content:center;min-height:38px;box-sizing:border-box;padding:8px 10px;border:1px solid #ffe2a0;border-radius:999px;background:linear-gradient(180deg,#f9da86 0%,#e9bf66 42%,#cc913f 100%);box-shadow:inset 0 2px 3px #fff8,0 3px 0 #90602e,0 4px 12px #e7b75d30;transition:filter .15s,box-shadow .15s}
#cafe-popup .cook-pot{width:22px;height:22px;flex:none;color:#8b5b20;filter:drop-shadow(0 1px 0 #ffeab0)}
#cafe-popup.recipe-menu .recipe-grid .recipe-card .recipe-cook-row .cook-label{color:#fff;font-weight:800;font-size:13px;line-height:1.25;text-align:center;text-shadow:0 2px 2px #80562380;min-width:0;overflow-wrap:anywhere}
#cafe-popup.recipe-menu .recipe-card:not(:disabled):hover .recipe-cook-row{filter:brightness(1.08);box-shadow:inset 0 2px 3px #fff8,0 3px 0 #90602e,0 5px 16px #e7b75d50}
#cafe-popup.recipe-menu .recipe-card:not(:disabled):active .recipe-cook-row{box-shadow:inset 0 1px 3px #80562350,0 1px 0 #90602e;filter:brightness(.97)}
#cafe-popup.recipe-menu .recipe-card:disabled .recipe-cook-row{background:linear-gradient(180deg,#47443b,#35342e);border-color:#85745270;box-shadow:inset 0 1px 0 #ffffff10}
#cafe-popup.recipe-menu .recipe-grid .recipe-card:disabled .recipe-cook-row .cook-label{color:#d9c99e;text-shadow:none;font-weight:600}
#cafe-popup.recipe-menu .recipe-card:disabled .cook-pot{color:#b39a65;filter:none}
#cafe-popup .recipe-cook-row .recipe-countdown:empty{display:none}
#cafe-popup.recipe-menu .recipe-grid .cook-label{display:block;border:0;padding:0;margin:0;font-size:13px;line-height:1.4;color:#e6c476;font-weight:500}
#cafe-popup .recipe-countdown{font-size:16px;color:#d1ae60;font-variant-numeric:tabular-nums}
#cafe-popup .recipe-progress{display:block;height:10px;border-radius:20px;background:#3b3d38;margin-top:12px;overflow:hidden}
#cafe-popup .recipe-progress[hidden]{display:none}
#cafe-popup .recipe-progress>span{display:block;height:100%;background:linear-gradient(90deg,#aa8541,#f4d37d);border-radius:inherit;transition:width .2s linear}
#cafe-popup.recipe-menu .recipe-grid .recipe-locked{position:relative;min-height:310px}
#cafe-popup.recipe-menu .recipe-locked .locked-label{background:#111a;color:#e4bd68;font-size:16px}
#cafe-popup.recipe-menu:has(.recipe-grid) .close-recipes{color:#e9dfc5;border-color:#ffffff20;background:#292b28;margin-top:12px}
#cafe-popup.recipe-menu .recipe-grid .recipe-card{display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch}
#cafe-popup.recipe-menu .recipe-grid .dish-art{flex-shrink:0}
#cafe-popup.recipe-menu .recipe-copy{flex:1}
#cafe-popup .recipe-stat{display:grid;grid-template-columns:24px minmax(0,1fr);align-items:center;min-height:24px}
#cafe-popup .recipe-description{min-height:44px}
#cafe-popup .recipe-footer{min-height:48px;box-sizing:border-box}
#cafe-popup .recipe-pages{display:flex;align-items:center;justify-content:center;gap:12px;color:#aaa;font-size:12px;padding-top:8px}
#cafe-popup .recipe-pages button{width:auto;margin:0;padding:5px 14px;background:#292b28;border-color:#ffffff20;color:#e4bd68;font-size:12px}
@media(min-width:1000px){
 #cafe-popup.recipe-menu:has(.recipe-grid){width:min(1008px,calc(70vw - 34px));height:min(728px,calc(70dvh - 22px));padding:16px 20px}
 #cafe-popup.recipe-menu .recipe-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
 #cafe-popup.recipe-menu .recipe-grid .recipe-card{padding:10px;border-radius:14px}
 #cafe-popup.recipe-menu .recipe-grid .dish-art{height:80px;border-radius:10px}
 #cafe-popup.recipe-menu .recipe-copy{padding:8px 0 0}
 #cafe-popup .recipe-heading{min-height:60px;margin-bottom:4px}
 #cafe-popup .recipe-name{font-size:18px;line-height:20px;letter-spacing:0}
 #cafe-popup .recipe-rating{font-size:17px;line-height:20px}#cafe-popup .recipe-rating>span{font-size:12px}
 #cafe-popup .recipe-stats{gap:2px}#cafe-popup .recipe-stat{grid-template-columns:20px minmax(0,1fr);gap:8px;font-size:12px;min-height:20px}#cafe-popup .stat-text{min-height:20px;line-height:20px}
 #cafe-popup .stat-icon{width:20px;height:20px;font-size:10px}#cafe-popup .stat-icon.gold{font-size:14px}#cafe-popup .stat-icon.clock,#cafe-popup .stat-icon.plate{font-size:23px}
 #cafe-popup .recipe-description{margin:8px 0 4px;font-size:11px;line-height:16px;min-height:32px}
 #cafe-popup .recipe-ready{font-size:10px;margin-bottom:4px}
 #cafe-popup .recipe-footer{min-height:34px;padding-top:6px}#cafe-popup.recipe-menu .recipe-grid .cook-label{font-size:11px}#cafe-popup .recipe-countdown{font-size:13px}
 #cafe-popup .recipe-progress{height:7px;margin-top:6px}#cafe-popup.recipe-menu .recipe-grid .recipe-locked{min-height:330px}
 #cafe-popup.recipe-menu:has(.recipe-grid) nav{margin:8px 0}#cafe-popup.recipe-menu:has(.recipe-grid) h2{font-size:22px;margin:4px 0}
 #cafe-popup.recipe-menu:has(.recipe-grid) .close-recipes{padding:8px;margin-top:4px}
}
@media(min-width:1000px) and (max-width:1499px){#cafe-popup .recipe-description{min-height:48px}}
@media(max-width:620px){#cafe-popup.recipe-menu:has(.recipe-grid){padding:16px;border-radius:18px}#cafe-popup.recipe-menu .recipe-grid{grid-template-columns:1fr;max-height:58dvh}#cafe-popup.recipe-menu .recipe-grid .dish-art{height:185px}#cafe-popup.recipe-menu .recipe-copy{height:auto}#cafe-popup .recipe-name{font-size:26px}}
#cafe-hud,#cafe-build,#cafe-popup,#controls-hud,#player-table,.bottom-left-buttons,#settings-btn,#music-btn{user-select:none;-webkit-user-select:none}
#cafe-popup input,#cafe-popup textarea,#cafe-build input,#cafe-build textarea,[contenteditable="true"]{user-select:text;-webkit-user-select:text}
.ui-image-icon{-webkit-user-drag:none}
body.cafe-ui #level-display,body.cafe-ui #controls-mode{display:none!important}
body.cafe-ui #chat-panel{top:230px;left:20px;width:228px;box-sizing:border-box;max-height:150px;background:#17382ee8;border:1px solid #ffffff24;border-radius:14px;font-size:12px}
body.cafe-ui #chat-input{bottom:104px;z-index:1400;width:min(300px,calc(100vw - 40px));box-sizing:border-box}
#cafe-hud{inset:0;max-width:none;width:auto;padding:0;border:0;border-radius:0;background:none;box-shadow:none;backdrop-filter:none;pointer-events:none;display:block}
#cafe-hud .cafe-status,#cafe-hud .cafe-dock,#cafe-hud .cafe-zoom,#cafe-hud .cafe-collect{pointer-events:auto;background:#17382ef2;border:1px solid #ffffff24;box-shadow:0 8px 28px #0003;backdrop-filter:blur(12px)}
#cafe-hud .cafe-status{position:absolute;top:20px;left:20px;width:228px;padding:14px 16px;border-radius:18px;box-sizing:border-box}
#cafe-hud .cafe-money{border:0;padding:0 0 10px;margin:0;gap:9px}
#cafe-hud .cafe-money strong{font-size:25px;font-variant-numeric:tabular-nums}#cafe-hud .cafe-money small{font-size:10px;letter-spacing:1.2px}
#cafe-hud [data-progress]{padding:0!important;font-size:13px!important;line-height:1.6!important}
#cafe-hud [data-progress]>strong{font-size:14px}#cafe-hud [data-progress]>small{color:#adc3b7;font-size:11px}
#cafe-hud [data-progress]>span{margin:6px 0 8px;height:6px!important}#cafe-hud summary{font-size:11px;color:#e6d798;padding:3px 0}
#cafe-hud details>div{top:calc(100% + 10px);left:0;width:228px;box-sizing:border-box;font-size:12px;line-height:1.7}
#cafe-hud .cafe-dock{position:absolute;bottom:20px;left:50%;transform:translateX(-50%);display:flex;gap:4px;padding:7px;border-radius:20px}
#cafe-hud .cafe-dock button{min-width:60px;min-height:58px;font-size:11px;border-radius:13px;color:#e3eadc}
#cafe-hud .cafe-dock button[aria-pressed=true]{background:#f3cf69;color:#17382e}
#cafe-hud .cafe-zoom{position:absolute;right:20px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;padding:5px;margin:0;border-radius:14px}
#cafe-hud .cafe-zoom button{width:40px;height:40px;min-height:40px}
#cafe-hud .cafe-collect{position:absolute;bottom:108px;left:50%;transform:translateX(-50%);flex-direction:row;gap:9px;padding:10px 17px;min-height:44px;color:#f3cf69;font-size:13px}
body.cafe-ui #controls-hud{left:auto;right:20px;bottom:24px;transform:none;gap:5px}
body.cafe-ui #controls-hud button{background:#17382ef2;border-color:#ffffff24;border-radius:13px;min-height:44px;font-size:11px}
body.cafe-ui #settings-btn,body.cafe-ui #music-btn{top:20px;width:42px;height:42px;border:1px solid #ffffff24;border-radius:13px;background:#17382ef2;color:#e3eadc}
body.cafe-ui #settings-btn{left:auto;right:70px}body.cafe-ui #music-btn{left:auto;right:20px}
body.cafe-ui #player-table{top:76px;right:20px;width:185px;border:1px solid #ffffff24;border-radius:16px;background:#17382ef2;font-size:12px}
body.cafe-ui .bottom-left-buttons{bottom:24px;left:20px;gap:5px}body.cafe-ui .bottom-btn{width:44px;height:44px;border:1px solid #ffffff24;border-radius:13px;background:#17382ef2;color:#e3eadc}
.ui-line-icon{width:22px;height:22px;display:block;pointer-events:none}
.ui-image-icon{width:32px;height:32px;object-fit:contain;display:block;pointer-events:none;flex-shrink:0;filter:drop-shadow(0 2px 2px #0002)}
#cafe-hud .cafe-dock .ui-image-icon{width:34px;height:34px}#cafe-hud .cafe-money .ui-image-icon{width:28px;height:28px}
#music-btn.muted .ui-image-icon{filter:grayscale(1);opacity:.5}#music-btn.muted::after{content:'';position:absolute;inset:8px auto auto 50%;height:26px;width:3px;transform:rotate(-45deg);border-radius:3px;background:#e9b681;pointer-events:none}
#cafe-hud [data-opening][aria-pressed="false"] .ui-image-icon{filter:grayscale(1);opacity:.6}
#cafe-popup{border-radius:20px}#cafe-popup.recipe-menu{box-shadow:0 18px 60px #0005}#cafe-popup .recipe-card{border-radius:14px}#cafe-popup .recipe-card:focus-visible,#cafe-build button:focus-visible{outline:3px solid #e7b944;outline-offset:2px}
@media(max-width:1100px){#cafe-hud .cafe-dock{bottom:82px}#cafe-hud .cafe-collect{bottom:168px}#cafe-build{bottom:160px!important;max-height:calc(100dvh - 180px)}body.cafe-ui #chat-input{bottom:230px} }
@media(max-width:600px){#cafe-hud .cafe-status{top:12px;left:12px;width:180px;padding:11px 13px}#cafe-hud .cafe-money strong{font-size:21px}#cafe-hud .cafe-dock{bottom:78px;gap:2px;padding:5px;max-width:calc(100vw - 24px)}#cafe-hud .cafe-dock button{min-width:47px;min-height:52px;font-size:10px;padding:6px}#cafe-hud .cafe-dock svg{width:21px;height:21px}#cafe-hud .cafe-collect{bottom:150px}#cafe-hud .cafe-zoom{right:12px}body.cafe-ui #controls-hud{right:12px;bottom:18px}body.cafe-ui .bottom-left-buttons{left:12px;bottom:18px}body.cafe-ui .bottom-btn{width:36px;height:40px}body.cafe-ui #controls-hud button{padding:7px 9px;font-size:10px}body.cafe-ui #player-table{right:12px;top:65px;width:130px}body.cafe-ui #settings-btn{right:60px;top:12px}body.cafe-ui #music-btn{right:12px;top:12px}body.cafe-ui #world-weather{top:auto!important;bottom:144px}#cafe-hud details>div{width:210px} }
`;style.textContent+='@media(max-width:600px){body.cafe-ui #world-weather{top:182px!important;bottom:auto;left:12px!important;transform:none!important}} body.cafe-ui:has(#mobile-controls.visible) #cafe-hud .cafe-dock{bottom:174px}body.cafe-ui:has(#mobile-controls.visible) #cafe-hud .cafe-collect{bottom:260px}body.cafe-ui:has(#mobile-controls.visible) .bottom-left-buttons{bottom:auto;top:230px}body.cafe-ui:has(#mobile-controls.visible) #controls-hud{bottom:120px}body.cafe-ui #btn-tongue,body.cafe-ui #btn-punch,body.cafe-ui #btn-dive{display:none}';document.head.appendChild(style);
    const icons={'settings-btn':'settings','music-btn':'music','profile-editor-btn':'profile','friend-list-btn':'friends','emote-btn':'emote'};
    for(const [id,name]of Object.entries(icons)){const button=document.getElementById(id);if(!button)continue;if(id==='music-btn'){updateMusicButton(button,button.classList.contains('muted'));continue;}for(const node of [...button.childNodes])if(node.nodeType===3||node.nodeName==='SVG'||node.classList?.contains('ui-image-icon'))node.remove();button.insertAdjacentHTML('afterbegin',imageIcon(name));if(!button.getAttribute('aria-label'))button.setAttribute('aria-label',button.title||id);}
}
