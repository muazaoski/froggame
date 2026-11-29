import { float, mix, perspectiveDepthToViewZ, screenSize, screenUV, smoothstep, uniform, vec2, vec4 } from 'three/tsl';

// Outline depth silhouettes, not texture/shadow edges or individual triangles.
// Four shared depth taps reuse the scene pass; no extra geometry/render pass.
export function modelOutline(color, depth, camera, settings) {
    const near = uniform(camera.near), far = uniform(camera.far);
    const uv = screenUV;
    const step = vec2(settings.width).div(screenSize);
    const viewDepth = sample => perspectiveDepthToViewZ(sample, near, far).negate();
    const center = viewDepth(depth);
    const left = viewDepth(depth.sample(uv.sub(vec2(step.x, 0))));
    const right = viewDepth(depth.sample(uv.add(vec2(step.x, 0))));
    const up = viewDepth(depth.sample(uv.sub(vec2(0, step.y))));
    const down = viewDepth(depth.sample(uv.add(vec2(0, step.y))));
    // Subtract the continuous slope on the opposite side. Sloping floors/walls
    // stay clean, while a foreground-to-background depth jump gets a contour.
    const edgePair = (a, b) => a.sub(center).max(b.sub(center))
        .sub(a.sub(center).abs().min(b.sub(center).abs()).mul(settings.slopeRejection)).max(0);
    const jump = edgePair(left, right).max(edgePair(up, down));
    const threshold = center.mul(settings.distanceScale).add(settings.depthGap);
    const mask = smoothstep(threshold, threshold.mul(settings.softness), jump)
        .mul(float(1).sub(smoothstep(.99999, 1, depth.r)))
        .mul(settings.enabled).mul(settings.intensity)
        // fade out with the fog: no ink lines around buildings the fog has hidden
        .mul(settings.fogNear ? float(1).sub(smoothstep(settings.fogNear, settings.fogFar, center)) : 1);
    return vec4(mix(color.rgb, settings.color, mask), color.a);
}
