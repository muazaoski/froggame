import * as THREE from 'three/webgpu';
import {uniform,mix,screenUV} from 'three/tsl';
import {Config} from './Config.js';

const DAY_MS=24*60*1000,WEATHER_MS=3*60*1000;
// Sunny city: mostly clear skies, the odd cloudy spell and a rare shower.
const weatherOrder=['clear','clear','cloudy','clear','clear','clear','rain','clear','cloudy','clear','clear'];
const cover={clear:0,cloudy:.55,rain:1};
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
export function environmentAt(now){
    const phase=((now%DAY_MS)+DAY_MS)%DAY_MS/DAY_MS,angle=(phase-.25)*Math.PI*2;
    const sun=Math.sin(angle),daylight=smooth((sun+.45)/.5),twilight=Math.max(0,1-Math.abs(sun)/.35);
    const slot=Math.floor(now/WEATHER_MS),index=((slot%weatherOrder.length)+weatherOrder.length)%weatherOrder.length;
    const weather=weatherOrder[index],previous=weatherOrder[(index+weatherOrder.length-1)%weatherOrder.length];
    const blend=smooth(((now%WEATHER_MS)+WEATHER_MS)%WEATHER_MS/20000);
    return {phase,angle,daylight,twilight,weather,cloud:cover[previous]+(cover[weather]-cover[previous])*blend,rain:(previous==='rain'?1:0)+((weather==='rain'?1:0)-(previous==='rain'?1:0))*blend,hour:Math.floor(phase*24),minute:Math.floor(phase*24*60)%60};
}
// Recycle only drops at the field boundary. Interior drops stay in world space,
// instead of translating the entire storm when the frog moves.
export function rainDropPosition(i,now,center,ground){
    const size=36,bx=(((i*73)%160)/160-.5)*size,bz=(((i*97)%160)/160-.5)*size;
    return {x:bx+Math.floor((center.x-bx)/size+.5)*size,z:bz+Math.floor((center.z-bz)/size+.5)*size,y:ground+18-((now/1000*11+i*.73)%18)};
}
export class EnvironmentCycle{
    constructor(world){
        this.world=world;this.skyBottom=uniform(new THREE.Color(0xbfe6ff));this.skyTop=uniform(new THREE.Color(0x2f8de8));
        this.groundTint=uniform(new THREE.Color(0xffffff));
        world.scene.backgroundNode=mix(this.skyBottom,this.skyTop,screenUV.y.smoothstep(.35,1));
        this.sunOffset=new THREE.Vector3(20,30,10);this.tint=new THREE.Color();this.skyTint=new THREE.Color();this.ambientTint=new THREE.Color();
        this.rainMesh=new THREE.InstancedMesh(new THREE.BoxGeometry(.04,.8,.04),new THREE.MeshBasicNodeMaterial({color:0xaac4d4,transparent:true,opacity:.55,depthWrite:false}),160);
        this.rainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.rainMesh.frustumCulled=false;this.rainMesh.visible=false;this.rainMesh.renderOrder=10;
        world.scene.add(this.rainMesh);this.dummy=new THREE.Object3D();
        if(typeof document!=='undefined'){this.badge=document.createElement('div');this.badge.id='world-weather';this.badge.setAttribute('aria-label','World time and weather');this.badge.style.cssText='position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:1100;pointer-events:none;padding:8px 12px;border:1px solid #ffffff30;border-radius:18px;background:#fffdf6;color:#15131c;border:3px solid #15131c;font:800 12px Outfit,Arial;white-space:nowrap;box-shadow:3px 3px 0 #15131c';document.body.appendChild(this.badge);}
    }
    update(now=Date.now()){
        // Debug/photo mode: ?phase=0.5 pins the clock (0.5 = noon, 0 = midnight).
        if(this.fixedPhase===undefined){const v=typeof location!=='undefined'?new URLSearchParams(location.search).get('phase'):null;this.fixedPhase=v===null||isNaN(+v)?null:((+v%1)+1)%1;}
        if(this.fixedPhase!==null)now=Math.floor(now/DAY_MS)*DAY_MS+this.fixedPhase*DAY_MS;
        const w=this.world,s=environmentAt(now);this.state=s;
        this.groundTint.value.setRGB(.28,.36,.52).lerp(this.tint.setRGB(1,1,1),s.daylight).multiplyScalar(1-.12*s.cloud);
        this.skyBottom.value.setHex(0x3a2a7a).lerp(this.tint.setHex(0xbfe6ff),s.daylight).lerp(this.tint.setHex(0xffa27a),s.twilight*.55).lerp(this.tint.setHex(s.daylight>.5?0xc9d6e6:0x2c2a55),s.cloud*.45);
        this.skyTop.value.setHex(0x140f3d).lerp(this.tint.setHex(0x2f8de8),s.daylight).lerp(this.tint.setHex(0x7a5cd6),s.twilight*.45).lerp(this.tint.setHex(s.daylight>.5?0x7f9cc9:0x1c1a40),s.cloud*.5);
        this.skyTint.set(Config.skyTint);this.skyBottom.value.multiply(this.skyTint);this.skyTop.value.multiply(this.skyTint);
        w.scene.background?.copy(this.skyBottom.value);if(w.scene.fog){w.scene.fog.color.copy(this.skyBottom.value);const view=Config.viewDistance||Config.fogFar;w.scene.fog.near=Config.fogEnabled?Math.max(0,view*.45-s.cloud*20):100000;w.scene.fog.far=Config.fogEnabled?Math.max(w.scene.fog.near+.1,view*.97-s.cloud*20):100001;}
        w.ambientLight.intensity=Config.ambientIntensity*(.45+.55*s.daylight)*(1-.12*s.cloud);
        w.ambientLight.color.setHex(0x8c86e0).lerp(this.tint.setHex(0xffffff),s.daylight).multiply(this.ambientTint.set(Config.ambientColor));
        w.hemiLight.intensity=Config.hemiIntensity*(.4+.6*s.daylight);
        w.hemiLight.color.setHex(0x6a62c9).lerp(this.tint.set(Config.hemiSkyColor),s.daylight);
        w.hemiLight.groundColor?.set(Config.hemiGroundColor);
        w.dirLight.intensity=Config.sunIntensity*(.14+.86*s.daylight)*(1-.45*s.cloud);
        w.dirLight.color.setHex(0x9aa6ff).lerp(this.tint.set(Config.sunColor),s.daylight).lerp(this.tint.setHex(0xffb58b),s.twilight*.5);
        this.sunOffset.set(Math.cos(s.angle)*30,26+Math.max(0,Math.sin(s.angle))*22,16);
        const frog=w.localFrog?.mesh,visible=!!frog&&s.rain>.01&&!w.localFrog.isUnderwater;
        this.rainMesh.visible=visible;
        if(visible){const center=frog.position,ground=0;
            this.rainMesh.material.opacity=s.rain*.55;
            for(let i=0;i<160;i++){const {x,z,y}=rainDropPosition(i,now,center,ground);
                this.dummy.position.set(x,y,z);this.dummy.rotation.z=-.12;this.dummy.updateMatrix();this.rainMesh.setMatrixAt(i,this.dummy.matrix);}
            this.rainMesh.instanceMatrix.needsUpdate=true;
        }
        if(this.badge){const text=(s.daylight>.5?'☀':'☾')+' '+String(s.hour).padStart(2,'0')+':'+String(s.minute).padStart(2,'0')+' · '+{clear:'Clear',cloudy:'Cloudy',rain:'Rain'}[s.weather];if(this.badge.textContent!==text)this.badge.textContent=text;}
        return s;
    }
}
