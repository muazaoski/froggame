import assert from 'node:assert/strict';
import fs from 'node:fs';
import {installTooltips,tooltipPosition,TOOLTIP_CSS} from './src/Tooltips.js';
class Element {
 constructor(){this.attrs=new Map();this.children=[];this.hidden=false;this.isConnected=true;this.dataset={};this.style={setProperty:(key,value)=>this.style[key]=value};this.rect={left:400,top:300,bottom:340,width:100,height:40};}
 setAttribute(k,v){this.attrs.set(k,String(v));}getAttribute(k){return this.attrs.get(k)??null;}hasAttribute(k){return this.attrs.has(k);}removeAttribute(k){this.attrs.delete(k);}
 appendChild(el){this.children.push(el);el.parent=this;}remove(){this.isConnected=false;}
 querySelectorAll(){return this.children.flatMap(c=>[...(c.hasAttribute('title')?[c]:[]),...c.querySelectorAll()]);}
 getClientRects(){return this.hidden?[]:[this.rect];}getBoundingClientRect(){return this.id==='game-tooltip'?{width:200,height:60}:this.rect;}
 closest(){return this.hasAttribute('title')||this.hasAttribute('data-game-tooltip')?this:this.parent?.closest();}
 contains(el){return el===this||this.children.some(c=>c.contains(el));}
}
const body=new Element(),head=new Element(),doc={body,head,createElement:()=>new Element()};
const button=new Element();button.matches=()=>true;button.textContent='⚙';button.setAttribute('title','Arrange your café');button.setAttribute('aria-describedby','existing-help');body.appendChild(button);
const child=new Element();button.appendChild(child);
const handlers=new Map(),timers=new Map();let serial=0,observer;
const win={innerWidth:1000,innerHeight:700,getComputedStyle:()=>({visibility:'visible'}),setTimeout(fn){const id=++serial;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},addEventListener(type,fn){handlers.set(type,fn);},removeEventListener(type){handlers.delete(type);},MutationObserver:class{constructor(fn){this.fn=fn;observer=this;}observe(){}disconnect(){this.disconnected=true;}}};
const ui=installTooltips(doc,win),emit=(type,event={})=>handlers.get(type)?.({target:button,...event});
assert.equal(button.hasAttribute('title'),false,'no duplicate native browser tooltip');assert.equal(button.getAttribute('data-game-tooltip'),'Arrange your café');
assert.equal(button.getAttribute('aria-label'),'Arrange your café','icon-only accessible name retained');
assert.equal(ui.bubble.getAttribute('role'),'tooltip');assert.equal(ui.bubble.hidden,true);
emit('pointerover',{target:child});assert.equal(ui.bubble.hidden,true,'hover delay');
for(const fn of [...timers.values()])fn();timers.clear();
assert.equal(ui.bubble.textContent,'Arrange your café');assert.equal(ui.bubble.hidden,false);assert.equal(ui.bubble.dataset.side,'above');
assert.equal(button.getAttribute('aria-describedby'),'existing-help game-tooltip');
emit('pointerout',{relatedTarget:child});assert.equal(ui.bubble.hidden,false,'child movement stable');
emit('pointerout',{relatedTarget:null});assert.equal(ui.bubble.hidden,true);assert.equal(button.getAttribute('aria-describedby'),'existing-help');
emit('focusin');assert.equal(ui.bubble.hidden,false,'keyboard focus immediate');
button.setAttribute('title','<img src=x onerror=alert(1)>');observer.fn([{type:'attributes',target:button}]);
assert.equal(ui.bubble.textContent,'<img src=x onerror=alert(1)>','untrusted tooltip text not HTML');assert.equal(button.hasAttribute('title'),false);
emit('keydown',{key:'Escape'});assert.equal(ui.bubble.hidden,true);
doc.activeElement=child;emit('focusin',{target:child});assert.equal(child.getAttribute('aria-describedby'),'game-tooltip','focused field described when title belongs to ancestor');emit('focusout');assert.equal(child.getAttribute('aria-describedby'),null);doc.activeElement=null;
for(const type of ['pointerdown','scroll','resize','blur']){emit('focusin');emit(type);assert.equal(ui.bubble.hidden,true,type+' hides without consuming actions');}
emit('pointerover',{pointerType:'touch'});assert.equal(ui.bubble.hidden,true,'touch tap does not steal button action');
const dynamic=new Element();dynamic.setAttribute('title','Earn 10 more coins');body.appendChild(dynamic);observer.fn([{type:'childList',addedNodes:[dynamic]}]);
assert.equal(dynamic.getAttribute('data-game-tooltip'),'Earn 10 more coins');emit('focusin',{target:dynamic});dynamic.isConnected=false;observer.fn([{type:'childList',addedNodes:[]}]);assert.equal(ui.bubble.hidden,true,'removed popup cannot leave tooltip');
button.setAttribute('title','');observer.fn([{type:'attributes',target:button}]);assert.equal(button.hasAttribute('data-game-tooltip'),false,'cleared title clears custom text');
for(const anchor of [{left:0,top:0,bottom:30,width:20},{left:990,top:670,bottom:700,width:10}]){const p=tooltipPosition(anchor,{width:200,height:60},{width:1000,height:700});assert.ok(p.left>=12&&p.left+200<=988);assert.ok(p.top>=12&&p.top+60<=688);assert.ok(p.arrow>=14&&p.arrow<=186);}
assert.equal(tooltipPosition({left:0,top:0,bottom:30,width:20},{width:200,height:60},{width:1000,height:700}).side,'below');
assert.ok(TOOLTIP_CSS.includes('background:#f2e7cc;color:#17382e'));assert.ok(TOOLTIP_CSS.includes('prefers-reduced-motion'));assert.ok(TOOLTIP_CSS.includes('pointer-events:none'));
const drawing=fs.readFileSync('src/Drawing.js','utf8');assert.ok(drawing.includes("'art-tooltip game-tooltip-bubble'"));assert.ok(!drawing.includes("this.tooltip.style.background"));
const main=fs.readFileSync('src/main.js','utf8');assert.ok(main.indexOf('        installTooltips();')<main.indexOf('        installPopupDismiss(['),'tooltip hide registered before popup capture');
ui.destroy();assert.ok(observer.disconnected);assert.equal(handlers.size,0);
console.log('PASS: beige/green tooltips, native-title migration, dynamic text, hover/focus/touch, safe content, accessibility cleanup, edge positioning and modal dismissal order');
