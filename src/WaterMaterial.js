/**
 * WebGPU-compatible Water Material using TSL (Three.js Shading Language)
 * Replaces GLSL ShaderMaterial with TSL nodes
 */
import * as THREE from 'three/webgpu';
import { MeshStandardNodeMaterial, NodeMaterial } from 'three/webgpu';
import {
    vec2,
    vec3,
    vec4,
    float,
    add,
    sub,
    mul,
    sin,
    cos,
    smoothstep,
    mix,
    time,
    positionWorld,
    cameraNear,
    cameraFar,
    color,
    viewportLinearDepth,
    positionView
} from 'three/tsl';
import { cameraViewMatrix, positionViewDirection, transformDirection } from 'three/tsl';

/**
 * Creates a WebGPU-compatible water material with shimmer effect
 * @param {Object} options - Configuration options (should contain TSL uniforms)
 * @returns {MeshStandardNodeMaterial}
 */
export function createWaterMaterial(options = {}) {
    const {
        color: uColor,
        opacity: uOpacity,
        scale: uScale,
        frequency1: uFreq1,
        frequency2: uFreq2,
        frequency3: uFreq3,
        speed1: uSpeed1,
        speed2: uSpeed2,
        speed3: uSpeed3,
        distortion: uDistortion,
        shimmerIntensity: uShimmerIntensity,
        shimmerThreshold: uShimmerThreshold,
        shimmerSoftness: uShimmerSoftness,
        foamIntensity: uFoamIntensity,
        foamRange: uFoamRange
    } = options;

    const material = new MeshStandardNodeMaterial();
    material.colorNode = uColor;
    material.transparent = true;
    material.side = THREE.DoubleSide;
    material.depthWrite = false; // Required for depth-based foam to "see" what's behind the plane
    material.roughness = 0.38;
    material.metalness = 0.04;
    material.roughnessNode = options.roughness ?? float(.38);
    material.metalnessNode = options.metalness ?? float(.04);

    // TSL Shimmer effect
    // World-space waves stay consistent across differently sized water meshes.
    const vUv = positionWorld.xz.mul(uScale).mul(0.12);
    const t = time;

    // Layer 1 - Vertical-ish
    const waveShift = sin(add(mul(vUv.x, float(2.0)), mul(t, float(0.5)))).mul(uDistortion);
    const phase1 = add(mul(add(vUv.x, vUv.y.add(waveShift)), uFreq1), mul(t, uSpeed1));
    const ripple1 = sin(phase1);

    // Layer 2 - Diagonal
    const phase2 = sub(mul(sub(vUv.x, vUv.y), uFreq2), mul(t, uSpeed2));
    const ripple2 = sin(phase2);

    // Layer 3 - Large scale slow movement
    const phase3 = add(mul(vUv.y, uFreq3), mul(t, uSpeed3));
    const ripple3 = sin(phase3);

    // Analytic wave slopes change lighting, not geometry or swimming height.
    const slopeScale = uScale.mul(0.12);
    const warpSlope = cos(vUv.x.mul(2.0).add(t.mul(0.5))).mul(uDistortion).mul(2.0);
    const slopeX = cos(phase1).mul(uFreq1).mul(warpSlope.add(1.0)).mul(0.075)
        .add(cos(phase2).mul(uFreq2).mul(0.045)).mul(slopeScale);
    const slopeZ = cos(phase1).mul(uFreq1).mul(0.075)
        .sub(cos(phase2).mul(uFreq2).mul(0.045))
        .add(cos(phase3).mul(uFreq3).mul(0.035)).mul(slopeScale);
    const waveNormal = vec3(slopeX.negate().mul(options.waveStrength ?? float(1)), 1.0, slopeZ.negate().mul(options.waveStrength ?? float(1))).normalize();
    const viewNormal = transformDirection(waveNormal, cameraViewMatrix);
    material.normalNode = viewNormal;

    // Combined Shimmer - 3 Layer mix
    const shimmerValue = add(
        mul(ripple1, float(0.4)),
        add(mul(ripple2, float(0.4)), mul(ripple3, float(0.2)))
    );

    // shimmer = smoothstep(threshold, threshold + softness, shimmer)
    const shimmerFinal = smoothstep(uShimmerThreshold, add(uShimmerThreshold, uShimmerSoftness.max(.001)), shimmerValue);

    // --- DEPTH FOAM ---
    // Compare scene depth behind water with water's own depth
    // Linear depth is normalized; convert it to the same view-space units as water.
    const sceneDepth = viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear);
    const waterDepth = positionView.z.negate();
    const depthDiff = sceneDepth.sub(waterDepth).max(0.0);

    // Foam at edges / intersections
    const foamEdge = float(1.0).sub(smoothstep(float(0.0), uFoamRange.max(0.001), depthDiff));
    const foamColorNode = color(0xd9f2e5);
    const foamBreakup = smoothstep(float(-0.65), float(0.65), ripple1.mul(0.45).add(ripple3.mul(0.55)));

    // Combine base water color with shimmer highlights
    const depthBlend = smoothstep(float(0.08), float(3.5), depthDiff);
    const shallowColor = mix(uColor, color(0x73cbb1), float(0.55));
    const bodyColor = mix(shallowColor, uColor.mul(0.58), depthBlend);
    material.opacityNode = uOpacity.mul(mix(float(0.78), float(1.0), depthBlend));

    // Thin moving ripple crests rather than large white spots across the pond.
    const crest = float(1.0).sub(smoothstep(float(0.015), float(0.11), shimmerValue.abs()));
    const crestMask = smoothstep(float(-0.1), float(0.65), ripple3);
    const shimmeredColor = mix(bodyColor, foamColorNode, crest.mul(crestMask).mul(shimmerFinal.mul(0.3).add(0.7)).mul(uShimmerIntensity));

    // Stylized grazing-angle sky sheen; no extra reflection render pass.
    const fresnel = float(1.0).sub(viewNormal.dot(positionViewDirection).abs().clamp(0.0, 1.0)).pow(3.0);
    const reflectedColor = mix(shimmeredColor, color(0xb8e0dc), fresnel.mul(options.reflectionStrength ?? float(.35)));

    // Final combine with edge foam
    material.colorNode = mix(reflectedColor, foamColorNode, foamEdge.mul(foamBreakup.mul(0.6).add(0.4)).mul(uFoamIntensity));

    return material;
}
