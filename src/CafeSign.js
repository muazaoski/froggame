const defaults={background:'#f4ecd8',ink:'#17382e',strokes:[]};
export function paintCafeSign(canvas,design={},fallback='Frog café') {
    design ||= {};
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.fillStyle=design.background||defaults.background;ctx.fillRect(0,0,w,h);
    for(const stroke of design.strokes||[]){
        // Erase paints the selected background, not transparent holes in the sign.
        ctx.globalCompositeOperation='source-over';ctx.strokeStyle=stroke.erase?(design.background||defaults.background):stroke.color;
        ctx.lineWidth=stroke.width*h;ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();
        const first=stroke.points[0];ctx.moveTo(first[0]*w,first[1]*h);
        for(const p of stroke.points.slice(1))ctx.lineTo(p[0]*w,p[1]*h);
        if(stroke.points.length===1)ctx.lineTo(first[0]*w+.01,first[1]*h);ctx.stroke();
    }
    const text=design.text??fallback;
    ctx.fillStyle=design.ink||defaults.ink;ctx.textAlign='center';ctx.textBaseline='middle';
    let size=h*.43;ctx.font=`800 ${size}px Arial`;
    while(size>h*.12&&ctx.measureText(text).width>w*.88){size-=1;ctx.font=`800 ${size}px Arial`;}
    ctx.fillText(text,w/2,h/2,w*.88);
}

export class CafeSignEditor {
    constructor(container,design,fallback,onSave,onClose) {
        this.design=structuredClone({...defaults,...design,text:design?.text??fallback});this.container=container;
        container.classList.remove('recipe-menu');container.classList.add('sign-menu');container.setAttribute('aria-label','Customize café sign');
        container.innerHTML=`<header><span class="eyebrow">YOUR CAFÉ, YOUR NAME</span><h2>Make your mark.</h2></header><label>Sign text<input id="sign-text" maxlength="40" placeholder="Name your café"></label><canvas id="sign-canvas" width="800" height="200" aria-label="Paint your café sign"></canvas><div class="sign-tools"><label>Board<input id="sign-background" type="color"></label><label>Text<input id="sign-ink" type="color"></label><label>Brush<input id="sign-brush" type="color" value="#b85d4d"></label><label>Size<input id="sign-size" type="range" min="2" max="18" value="6"></label></div><div class="sign-tools"><button id="sign-eraser" aria-pressed="false">Eraser</button><button id="sign-undo">Undo</button><button id="sign-clear">Clear paint</button></div><p id="sign-status" role="status">Draw with your mouse or finger. Text stays on top.</p><div class="sign-actions"><button id="sign-cancel">Cancel</button><button id="sign-save">Save sign ↗</button></div>`;
        this.canvas=container.querySelector('#sign-canvas');this.status=container.querySelector('#sign-status');this.save=container.querySelector('#sign-save');
        for(const [id,key] of [['sign-text','text'],['sign-background','background'],['sign-ink','ink']]){
            const field=container.querySelector('#'+id);field.value=this.design[key];field.oninput=()=>{this.design[key]=field.value;this.redraw();};
        }
        container.querySelector('#sign-eraser').onclick=event=>{this.erase=!this.erase;event.currentTarget.setAttribute('aria-pressed',String(this.erase));};
        container.querySelector('#sign-undo').onclick=()=>{this.design.strokes.pop();this.redraw();};
        container.querySelector('#sign-clear').onclick=()=>{this.design.strokes=[];this.redraw();};
        container.querySelector('#sign-cancel').onclick=onClose;
        this.save.onclick=()=>{this.endStroke();onSave(structuredClone(this.design));};
        const position=event=>{const r=this.canvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(event.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(event.clientY-r.top)/r.height))].map(n=>Math.round(n*10000)/10000);};
        this.canvas.onpointerdown=event=>{
            if(event.button!==0||this.busy)return;event.preventDefault();
            if(this.design.strokes.length>=80||this.pointCount()>=4000){this.status.textContent='Paint limit reached · undo or clear some strokes.';return;}
            this.canvas.setPointerCapture(event.pointerId);this.pointerId=event.pointerId;
            this.stroke={color:container.querySelector('#sign-brush').value,width:Number(container.querySelector('#sign-size').value)/200,erase:!!this.erase,points:[position(event)]};this.design.strokes.push(this.stroke);this.redraw();
        };
        this.canvas.onpointermove=event=>{if(!this.stroke||event.pointerId!==this.pointerId)return;event.preventDefault();const p=position(event),last=this.stroke.points.at(-1);if(this.pointCount()<4000&&Math.hypot(p[0]-last[0],p[1]-last[1])>.002){this.stroke.points.push(p);this.redraw();}};
        this.canvas.onpointerup=this.canvas.onpointercancel=()=>this.endStroke();
        this.redraw();
    }
    pointCount(){return this.design.strokes.reduce((n,s)=>n+s.points.length,0);}
    endStroke(){if(this.pointerId!==undefined&&this.canvas.hasPointerCapture(this.pointerId))this.canvas.releasePointerCapture(this.pointerId);this.stroke=null;this.pointerId=undefined;}
    redraw(){paintCafeSign(this.canvas,this.design);}
    setBusy(busy){this.busy=busy;for(const field of this.container.querySelectorAll('input,button'))field.disabled=busy;this.status.textContent=busy?'Saving your sign…':'Draw with your mouse or finger. Text stays on top.';}
    dispose(){this.endStroke();this.container.classList.remove('sign-menu');}
}
