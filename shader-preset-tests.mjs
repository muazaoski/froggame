import assert from 'node:assert/strict';
import {Config} from './src/Config.js';
import {SHADER_KEYS} from './src/ShaderSettings.js';
const preset={
 renderExposure:0.73,shaderSaturation:0.98,shaderBrightness:0.015,shaderContrast:1.06,shaderGamma:0.91,shaderSplitTone:1,shaderTemperature:0.08,shaderTintR:1,shaderTintG:1,shaderTintB:1,
 bloomEnabled:true,bloomIntensity:0.16,bloomThreshold:0.62,bloomRadius:0.81,gtaoEnabled:true,gtaoIntensity:0.5,gtaoRadius:0.65,gtaoThickness:1,gtaoSamples:16,
 vignetteEnabled:false,vignetteOffset:1,vignetteDarkness:1.2,chromaticEnabled:false,chromaticIntensity:0.0364,chromaticRadial:true,grainEnabled:false,grainIntensity:0.1533,grainSize:3.5,grainSpeed:0.1,
 dofEnabled:false,dofFocus:30,dofAperture:227.1,dofMaxBlur:12.514,sepiaEnabled:false,sepiaIntensity:1,rgbShiftEnabled:false,rgbShiftAmount:0.005,rgbShiftAngle:0,dotScreenEnabled:false,dotScreenScale:1,dotScreenAngle:1.57,sobelEnabled:false,fxaaEnabled:true,
 sunIntensity:4.8,sunColor:'#ffe8c4',ambientIntensity:0.45,ambientColor:'#ffffff',hemiIntensity:1.43,hemiSkyColor:13231085,hemiGroundColor:3707983,skyTint:'#ffffff',fogEnabled:true,fogNear:35,fogFar:105,
 shadowEnabled:true,shadowBias:-0.0019,shadowNormalBias:0.05,shadowCameraSize:37,cafeShadowBias:-0.0003,cafeShadowNormalBias:0.035,cafeShadowCameraSize:18,
 waterColor:944492,waterOpacity:1,waterRoughness:0.05,waterMetalness:0,waterReflectionStrength:0.22,waterWaveStrength:1.8,waterScale:0.75,waterFrequency1:7.6,waterSpeed1:1.15,waterFrequency2:8,waterSpeed2:-0.899999999999999,waterFrequency3:10.1,waterSpeed3:2.65,waterDistortion:0.63,waterShimmerIntensity:0.34,waterShimmerThreshold:0.39,waterShimmerSoftness:0.321,waterFoamIntensity:0.8,waterFoamRange:1.081
};
assert.deepEqual(Object.keys(preset).sort(),[...SHADER_KEYS].sort());
for(const [key,value] of Object.entries(preset))assert.equal(Config[key],value,key+' exact requested default');
assert.equal(Config.outlineWidth,3.15);assert.equal(Config.outlineColor,'#000000');
console.log('PASS: all 80 user shader defaults exact, prior stroke retained');
