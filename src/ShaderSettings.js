// Rendering-only controls. No movement, physics, economy or camera preferences.
const n=(key,label,min,max,step,help)=>({key,label,min,max,step,help,type:'number'});
const b=(key,label,help)=>({key,label,help,type:'boolean'});
const c=(key,label,help)=>({key,label,help,type:'color'});
export const SHADER_GROUPS = [
    ['Color & exposure', [
        n('renderExposure','Exposure',.1,3,.01,'ACES exposure. Lower for bright highlights; higher also lifts the room lighting.'),
        n('shaderSaturation','Saturation',0,2,.01,'0 is monochrome; 1 is original saturation.'),
        n('shaderBrightness','Linear brightness',-.25,.25,.005,'Adds linear light before ACES. Small adjustments are best.'),
        n('shaderContrast','Contrast',.25,2,.01,'Contrast around linear middle grey, not a white clipping filter.'),
        n('shaderGamma','Midtone gamma',.3,2.5,.01,'1 is neutral. Higher lifts midtones without changing exposure.'),
        n('shaderSplitTone','Warm/cool grading',0,1,.01,'0 disables the existing cool-shadows/warm-highlights art grade.')
    ]],
    ['Color tint', [
        n('shaderTemperature','Temperature',-1,1,.01,'Negative cools; positive warms. Large values can tint dark areas.'),
        ...['R','G','B'].map((channel,i)=>n('shaderTint'+channel,['Red multiplier','Green multiplier','Blue multiplier'][i],0,2,.01,'1 keeps this color channel unchanged.'))
    ]],
    ['Bloom / glow', [
        b('bloomEnabled','Enabled','Adds glow around bright HDR areas. Does not control café lamps.'),
        n('bloomIntensity','Glow strength',0,2,.01,'0 removes bloom. Strong glow can wash out pale frogs.'),
        n('bloomThreshold','HDR threshold',0,4,.01,'Values above 1 select bright highlights; lower includes more scenery.'),
        n('bloomRadius','Glow spread',0,1,.01,'Blends wider bloom blur levels; does not resize actual lights.')
    ]],
    ['Café contact shadows / GTAO', [
        b('gtaoEnabled','Enabled · café only','Real depth occlusion on the Frogstead map; intentionally absent in the arena.'),
        n('gtaoIntensity','Contact shadow mix',0,1,.01,'0 removes AO darkening, 1 applies full occlusion.'),
        n('gtaoRadius','World-space radius',.05,3,.05,'How far nearby surfaces occlude each other. Too wide makes dark halos.'),
        n('gtaoThickness','Depth thickness',.05,3,.05,'Rejects occluders separated too far in depth. Lower reduces leaking.'),
        n('gtaoSamples','Samples · GPU cost',4,32,1,'More samples reduce noise but cost GPU time. Denoise stays enabled.')
    ]],
    ['Vignette', [
        b('vignetteEnabled','Enabled','Darkens screen edges, not in-world materials.'),
        n('vignetteOffset','Inner radius',0,1,.01,'Darkening starts at this UV distance from center. Screen corners are about .707.'),
        n('vignetteDarkness','Outer radius',.01,2,.01,'Distance where edges become black. Automatically kept beyond the inner radius.')
    ]],
    ['Chromatic aberration', [
        b('chromaticEnabled','Enabled','Samples red/blue at offset screen UVs; intentionally off by default.'),
        n('chromaticIntensity','Channel separation',0,.05,.0001,'UV displacement. Start around .001–.005 for subtle fringing.'),
        b('chromaticRadial','Radial separation','On: stronger toward edges. Off: horizontal separation everywhere.')
    ]],
    ['Film grain', [
        b('grainEnabled','Enabled','Real screen-space noise. Does not alter material textures.'),
        n('grainIntensity','Noise strength',0,.3,.005,'Amplitude in linear color. Keep low for clean cartoon shading.'),
        n('grainSize','Grain size · pixels',.5,8,.1,'Larger creates coarser grain; independent of world movement.'),
        n('grainSpeed','Updates / second',0,30,.1,'0 freezes the grain pattern; higher animates it faster.')
    ]],
    ['Depth of field', [
        b('dofEnabled','Enabled','Camera depth blur; off by default. Can hide small objects at extreme settings.'),
        n('dofFocus','Focus distance',.5,200,.5,'Distance from camera in world units. Aim around the scene depth you want sharp.'),
        n('dofAperture','Focal length',1,750,1,'Installed Three.js DOF focal-length parameter; not an f-stop.'),
        n('dofMaxBlur','Bokeh scale',0,20,.1,'0 removes bokeh blur. Larger exaggerates the depth blur.')
    ]],
    ['Optional color effects', [
        b('sepiaEnabled','Sepia enabled','Mixes a warm photographic sepia matrix into the graded image.'),
        n('sepiaIntensity','Sepia mix',0,1,.01,'0 original image; 1 full sepia.'),
        b('rgbShiftEnabled','RGB shift enabled','Directional color split, separate from radial chromatic aberration.'),
        n('rgbShiftAmount','RGB offset',0,.02,.0001,'UV channel displacement. 0 leaves channels aligned.'),
        n('rgbShiftAngle','RGB angle · radians',-3.14,3.14,.01,'Direction of color separation.'),
        b('dotScreenEnabled','Halftone enabled','Stylized black-and-white dot pattern; off by default.'),
        n('dotScreenScale','Dot density',.1,5,.05,'Higher produces smaller, denser dots.'),
        n('dotScreenAngle','Dot angle · radians',-3.14,3.14,.01,'Rotates the halftone pattern.'),
        b('sobelEnabled','Color-edge Sobel','Texture/color edges, NOT model outlines. Use Model Stroke for cartoon silhouettes.'),
        b('fxaaEnabled','FXAA smoothing','Smooths jagged model outlines and geometry edges.')
    ]],
    ['Lighting · follows day/night', [
        n('sunIntensity','Sun base intensity',0,6,.05,'Scaled by day/night and clouds. Zero disables sun illumination.'),
        c('sunColor','Day sun color','Daytime key-light color. Night and sunset still follow the cycle.'),
        n('ambientIntensity','Ambient base intensity',0,2,.01,'Global fill, still modulated by weather/daylight. Too much flattens shadows.'),
        c('ambientColor','Ambient tint','Multiplies the cycle ambient color; white is neutral.'),
        n('hemiIntensity','Hemisphere fill',0,3,.01,'Sky/ground fill intensity; still follows day/night.'),
        c('hemiSkyColor','Day sky light','Day hemisphere sky color.'),
        c('hemiGroundColor','Ground bounce','Hemisphere light from below. Keep muted to avoid glowing floors.')
    ]],
    ['Sky & fog', [
        c('skyTint','Cycle sky tint','Multiplies both live sky gradient colors. White preserves day/weather colors.'),
        b('fogEnabled','Fog enabled','Atmospheric distance fog. Does not control rain or the weather schedule.'),
        n('fogNear','Clear-weather near',0,150,1,'Fog start distance; cloudy/rainy weather moves it closer by up to 8 units.'),
        n('fogFar','Clear-weather far',1,250,1,'Fog end distance; clouds move it closer by up to 18 units. Never below start.')
    ]],
    ['Sun shadows', [
        b('shadowEnabled','Cast sun shadows','Changes the sun castShadow flag. Shadow renderer stays initialized for safe toggling.'),
        n('shadowBias','Arena depth bias',-.02,.02,.0001,'Offsets shadow depth. Too negative causes acne; too positive detaches shadows.'),
        n('shadowNormalBias','Arena normal bias',0,.2,.001,'Normal offset to reduce acne. Large values detach shadow edges.'),
        n('shadowCameraSize','Arena coverage',10,100,1,'Half-width of the shadow camera. Wider coverage reduces effective detail.'),
        n('cafeShadowBias','Café depth bias',-.01,.01,.0001,'Separate tight café shadow bias; survives map transitions.'),
        n('cafeShadowNormalBias','Café normal bias',0,.2,.001,'Separate café surface offset.'),
        n('cafeShadowCameraSize','Café coverage',10,50,.5,'Half-width of café shadow camera. Start near 18 for crisp room shadows.')
    ]],
    ['Water · arena only', [
        c('waterColor','Deep water color','Base color; depth-dependent shallow shading remains.'),
        n('waterOpacity','Opacity',0,1,.01,'Water transparency. Zero hides the surface, not swimming/collision.'),
        n('waterRoughness','Surface roughness',.05,1,.01,'Lower sharpens lighting highlights; higher makes water matte.'),
        n('waterMetalness','Metalness',0,1,.01,'Usually near zero for water. High values create stylized metallic shading.'),
        n('waterReflectionStrength','Sky sheen',0,1,.01,'Grazing-angle sky tint, not a live mirror/reflection pass.'),
        n('waterWaveStrength','Wave lighting strength',0,3,.05,'Normal perturbation only; 0 gives smooth lighting. No geometry/swimming changes.'),
        n('waterScale','World wave scale',.1,5,.05,'Changes world-space wave density.'),
        ...[1,2,3].flatMap(i=>[n('waterFrequency'+i,'Wave '+i+' frequency',0,40,.1,'Frequency of this wave layer. Zero flattens this layer.'),n('waterSpeed'+i,'Wave '+i+' speed',-5,5,.05,'Animation speed; negative reverses direction; 0 freezes this layer.')]),
        n('waterDistortion','Wave warp',0,1,.01,'Distorts wave phase without displacing the actual surface.'),
        n('waterShimmerIntensity','Ripple highlight mix',0,1,.01,'Thin crest highlight strength.'),
        n('waterShimmerThreshold','Shimmer threshold',-1,1,.01,'Selects wave values contributing to highlights.'),
        n('waterShimmerSoftness','Shimmer softness',.001,1,.01,'Smooth transition around the shimmer threshold.'),
        n('waterFoamIntensity','Shore foam mix',0,1,.01,'Intersection foam strength. Zero removes shore foam.'),
        n('waterFoamRange','Foam depth range',.001,2,.01,'View-depth distance for foam; higher broadens contact bands.')
    ]]
];
export const SHADER_KEYS=SHADER_GROUPS.flatMap(([,fields])=>fields.map(field=>field.key));
const aliases={shaderSaturation:'saturationVal',shaderBrightness:'brightness',shaderContrast:'contrast',shaderGamma:'gamma',shaderSplitTone:'splitTone',shaderTemperature:'temperature',shaderTintR:'tintR',shaderTintG:'tintG',shaderTintB:'tintB',bloomIntensity:'bloomStrength',chromaticIntensity:'chromaStrength',chromaticEnabled:'chromaEnabled',chromaticRadial:'chromaRadial',grainIntensity:'grainStrength'};

export function applyShaderSettings(config,world){
    const u=world.ppUniforms||{};
    for(const key of SHADER_KEYS){const target=u[aliases[key]||key];if(target)target.value=typeof config[key]==='boolean'?(config[key]?1:0):config[key];}
    if(world.renderer)world.renderer.toneMappingExposure=config.renderExposure;
    for(const [pass,values] of [[world.bloomPass,{strength:config.bloomIntensity,threshold:config.bloomThreshold,radius:config.bloomRadius}],[world.rgbPass,{amount:config.rgbShiftAmount,angle:config.rgbShiftAngle}],[world.dotPass,{scale:config.dotScreenScale,angle:config.dotScreenAngle}],[world.cafeAO,{radius:config.gtaoRadius,thickness:config.gtaoThickness,samples:config.gtaoSamples}]]){
        if(pass)for(const [key,value] of Object.entries(values))if(pass[key])pass[key].value=value;
    }
    for(const key of SHADER_KEYS.filter(key=>key.startsWith('water'))){const name=key.slice(5);const uniform=world.waterUniforms?.[name[0].toLowerCase()+name.slice(1)];if(uniform){if(name==='Color')uniform.value.set(config[key]);else uniform.value=config[key];}}
    if(world.dirLight){world.dirLight.castShadow=config.shadowEnabled;world.cafeShadowMode=undefined;}
    world.environment?.update();
}

export function addShaderGUI(gui,config,defaults,world,clipboard){
    const root=gui.addFolder('Shaders / Rendering'),controllers=[];
    const apply=()=>applyShaderSettings(config,world);
    const refresh=()=>controllers.forEach(controller=>controller.updateDisplay());
    const resetKeys=keys=>{for(const key of keys)config[key]=defaults[key];apply();refresh();};
    for(const [name,fields] of SHADER_GROUPS){
        const folder=root.addFolder(name);
        for(const field of fields){
            const control=field.type==='color'?folder.addColor(config,field.key):field.type==='boolean'?folder.add(config,field.key):folder.add(config,field.key,field.min,field.max,field.step);
            control.name(field.label).onChange(apply);control.domElement.title=field.help;control.$name.title=field.help;
            control.$name.addEventListener('dblclick',()=>resetKeys([field.key]));controllers.push(control);
        }
        folder.add({reset:()=>resetKeys(fields.map(field=>field.key))},'reset').name('Reset this group');
        folder.close();
    }
    const actions={reset:()=>resetKeys(SHADER_KEYS),async copy(){try{await clipboard.writeText(JSON.stringify(Object.fromEntries(SHADER_KEYS.map(key=>[key,config[key]])),null,2));world.showToast?.('Shader settings copied · visuals only');}catch{world.showToast?.('Clipboard unavailable · use Log Changed Settings');}}};
    root.add(actions,'reset').name('Reset shader settings only');root.add(actions,'copy').name('Copy shader JSON');
    root.open();return {root,actions};
}
