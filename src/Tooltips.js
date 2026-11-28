export const TOOLTIP_CSS = `
.game-tooltip-bubble{box-sizing:border-box;max-width:min(320px,calc(100vw - 24px));padding:11px 15px;border:1px solid #cbbb97;border-radius:14px;background:#f2e7cc;color:#17382e;font:600 12px/1.5 Outfit,Arial,sans-serif;text-align:left;white-space:pre-line;overflow-wrap:anywhere;box-shadow:0 5px 0 #17382e12,0 12px 28px #0b261e25;pointer-events:none;user-select:none;-webkit-text-stroke:0;text-shadow:none}
#game-tooltip{position:fixed;z-index:12000;animation:tooltip-pop .12s ease-out}
#game-tooltip[hidden]{display:none}
#game-tooltip::after{content:"";position:absolute;width:10px;height:10px;left:var(--tip-arrow-x);background:#f2e7cc;transform:translateX(-50%) rotate(45deg)}
#game-tooltip[data-side=above]::after{bottom:-6px;border-right:1px solid #cbbb97;border-bottom:1px solid #cbbb97}
#game-tooltip[data-side=below]::after{top:-6px;border-left:1px solid #cbbb97;border-top:1px solid #cbbb97}
.art-tooltip.game-tooltip-bubble{position:absolute;z-index:10000}
.art-tooltip.game-tooltip-bubble span{color:#17382e!important}
@keyframes tooltip-pop{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){#game-tooltip{animation:none}}
`;

export function tooltipPosition(anchor, size, viewport) {
    const margin=12,gap=12,center=anchor.left+anchor.width/2;
    const left=Math.max(margin,Math.min(viewport.width-size.width-margin,center-size.width/2));
    const above=anchor.top>=size.height+gap+margin;
    const top=Math.max(margin,Math.min(viewport.height-size.height-margin,above?anchor.top-size.height-gap:anchor.bottom+gap));
    return {left,top,side:above?'above':'below',arrow:Math.max(14,Math.min(size.width-14,center-left))};
}

export function installTooltips(doc=document,win=window) {
    const style=doc.createElement('style');style.textContent=TOOLTIP_CSS;doc.head.appendChild(style);
    const bubble=doc.createElement('div');bubble.id='game-tooltip';bubble.className='game-tooltip-bubble';
    bubble.setAttribute('role','tooltip');bubble.hidden=true;doc.body.appendChild(bubble);
    let owner=null,timer=null,described=null;
    const unlink=()=>{
        if(!described)return;
        const ids=(described.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!==bubble.id);
        if(ids.length)described.setAttribute('aria-describedby',ids.join(' '));else described.removeAttribute('aria-describedby');
        described=null;
    };
    const hide=()=>{win.clearTimeout(timer);unlink();owner=null;bubble.hidden=true;};
    const show=()=>{
        if(!owner?.isConnected||!owner.getClientRects().length||win.getComputedStyle(owner).visibility==='hidden'){hide();return;}
        const text=owner.getAttribute('data-game-tooltip');if(!text){hide();return;}
        bubble.textContent=text; // Tooltip content is text, never executable HTML.
        bubble.hidden=false;
        const target=owner.contains(doc.activeElement)?doc.activeElement:owner;
        if(target!==described)unlink();described=target;
        const ids=new Set((target.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add(bubble.id);target.setAttribute('aria-describedby',[...ids].join(' '));
        const p=tooltipPosition(owner.getBoundingClientRect(),bubble.getBoundingClientRect(),{width:win.innerWidth,height:win.innerHeight});
        bubble.style.left=p.left+'px';bubble.style.top=p.top+'px';bubble.dataset.side=p.side;bubble.style.setProperty('--tip-arrow-x',p.arrow+'px');
    };
    const migrate=element=>{
        if(!element.hasAttribute?.('title'))return;
        const text=element.getAttribute('title');element.removeAttribute('title');
        // Preserve the native title's accessible name for icon-only buttons/links.
        if(text?.trim()&&element.matches?.('button,a')&&!element.hasAttribute('aria-label')&&!/[\p{L}\p{N}]/u.test(element.textContent||''))element.setAttribute('aria-label',text);
        if(text?.trim())element.setAttribute('data-game-tooltip',text);else element.removeAttribute('data-game-tooltip');
        if(owner===element&&!bubble.hidden)show();
    };
    const scan=root=>{migrate(root);root.querySelectorAll?.('[title]').forEach(migrate);};
    scan(doc.body);
    const observer=new win.MutationObserver(records=>{
        for(const r of records){if(r.type==='attributes')migrate(r.target);else r.addedNodes.forEach(scan);}
        if(owner&&!owner.isConnected)hide();
    });
    observer.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['title']});
    const find=target=>{const el=target.closest?.('[title], [data-game-tooltip]');if(el)migrate(el);return el;};
    const enter=(event,immediate=false)=>{
        if(event.pointerType==='touch')return; // Taps retain their current button action.
        const next=find(event.target);if(next===owner){if(immediate)show();return;}hide();if(!next)return;
        owner=next;if(immediate)show();else timer=win.setTimeout(show,250);
    };
    const pointerover=event=>enter(event);
    const focusin=event=>enter(event,true);
    const leave=event=>{if(owner&&!owner.contains(event.relatedTarget))hide();};
    const keydown=event=>{if(event.key!=='Tab')hide();};
    const listeners=[['pointerover',pointerover],['focusin',focusin],['pointerout',leave],['focusout',leave],['pointerdown',hide],['keydown',keydown],['scroll',hide]];
    // Window capture runs before the popup back handler consumes Escape/outside taps.
    listeners.forEach(([type,fn])=>win.addEventListener(type,fn,true));
    win.addEventListener('resize',hide);win.addEventListener('blur',hide);
    return {bubble,hide,destroy(){hide();observer.disconnect();listeners.forEach(([type,fn])=>win.removeEventListener(type,fn,true));win.removeEventListener('resize',hide);win.removeEventListener('blur',hide);bubble.remove();style.remove();}};
}
