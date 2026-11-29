// Shared HUD image icons (moved out of the removed café UI).
export function imageIcon(name){
    return `<img class="ui-image-icon" src="/ui-icons/cozy-v1/${name}.png" width="32" height="32" alt="" aria-hidden="true" draggable="false">`;
}

export function updateMusicButton(button,muted){
    button.innerHTML=imageIcon('music');button.classList.toggle('muted',muted);
    button.setAttribute('aria-label',muted?'Unmute sound':'Mute sound');button.setAttribute('aria-pressed',String(muted));
}

export function installHudIcons(){
    if(typeof document==='undefined'||document.getElementById('hud-icon-style'))return;
    const style=document.createElement('style');style.id='hud-icon-style';style.textContent=`
#controls-hud,#player-table,.bottom-left-buttons,#settings-btn,#music-btn{user-select:none;-webkit-user-select:none}
[contenteditable="true"]{user-select:text;-webkit-user-select:text}
.ui-image-icon{width:32px;height:32px;object-fit:contain;display:block;pointer-events:none;flex-shrink:0;-webkit-user-drag:none;filter:drop-shadow(0 2px 0 #0003)}
#music-btn.muted .ui-image-icon{filter:grayscale(1);opacity:.5}
#music-btn.muted::after{content:'';position:absolute;inset:8px auto auto 50%;height:26px;width:3px;transform:rotate(-45deg);border-radius:3px;background:#ff6f61;pointer-events:none}
.name-tag{font-family:Outfit,Arial;font-weight:800;color:#fff;-webkit-text-stroke:2px #141414;paint-order:stroke fill}
`;
    document.head.appendChild(style);
    const icons={'settings-btn':'settings','music-btn':'music','profile-editor-btn':'profile','friend-list-btn':'friends','emote-btn':'emote'};
    for(const [id,name] of Object.entries(icons)){
        const button=document.getElementById(id);if(!button)continue;
        if(id==='music-btn'){updateMusicButton(button,button.classList.contains('muted'));continue;}
        for(const node of [...button.childNodes])if(node.nodeType===3||node.nodeName==='SVG'||node.nodeName==='svg'||node.classList?.contains('ui-image-icon'))node.remove();
        button.insertAdjacentHTML('afterbegin',imageIcon(name));
        if(!button.getAttribute('aria-label'))button.setAttribute('aria-label',button.title||id);
    }
}
