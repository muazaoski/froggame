// Only these visual preferences are saved locally; never save gameplay Config.
export const OUTLINE_STORAGE_KEY = 'unfrog-model-stroke-v1';
export const OUTLINE_CONTROLS = [
    ['outlineWidth', 'Thickness · CSS px', .25, 5, .05, 'Width in screen pixels, independent of renderer pixel ratio. Wider strokes can merge small details.'],
    ['outlineIntensity', 'Opacity', 0, 1, .01, '0 hides the stroke, 1 makes it solid.'],
    ['outlineDepthGap', 'Minimum depth gap', .005, 1, .005, 'Lower reveals shallow edges; too low can outline roads/floors. Measured in world units.'],
    ['outlineDistanceScale', 'Distance threshold', 0, .02, .0001, 'Adds depth rejection with distance. Higher keeps distant scenery cleaner; lower shows more distant edges.'],
    ['outlineSoftness', 'Edge softness', 1.01, 4, .01, 'Higher feathers weak edges. Does not blur the whole scene.'],
    ['outlineSlopeRejection', 'Slope rejection', 0, 1, .01, '1 removes false edges on sloped surfaces. 0 allows slope edges, useful for diagnosis.']
];
export const OUTLINE_KEYS = ['outlineEnabled', 'outlineColor', ...OUTLINE_CONTROLS.map(([key]) => key)];

export function validOutlineSettings(value) {
    const result = {};
    if (!value || typeof value !== 'object') return result;
    if (typeof value.outlineEnabled === 'boolean') result.outlineEnabled = value.outlineEnabled;
    if (typeof value.outlineColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.outlineColor)) result.outlineColor = value.outlineColor;
    for (const [key, , min, max] of OUTLINE_CONTROLS) {
        if (typeof value[key] === 'number' && Number.isFinite(value[key])) result[key] = Math.max(min, Math.min(max, value[key]));
    }
    return result;
}

export function loadOutlineSettings(config, storage) {
    try { Object.assign(config, validOutlineSettings(JSON.parse(storage.getItem(OUTLINE_STORAGE_KEY)))); }
    catch { /* Disabled storage or a malformed preset must never prevent startup. */ }
}

export function applyOutlineUniforms(config, world) {
    const uniforms = world?.ppUniforms;
    if (!uniforms) return;
    for (const key of OUTLINE_KEYS) {
        if (!uniforms[key]) continue;
        if (key === 'outlineColor') uniforms[key].value.set(config[key]);
        else if (key === 'outlineEnabled') uniforms[key].value = config[key] ? 1 : 0;
        else if (key === 'outlineWidth') uniforms[key].value = config[key] * world.renderer.getPixelRatio();
        else uniforms[key].value = config[key];
    }
}

export function addOutlineGUI(gui, config, defaults, world, storage, clipboard) {
    const folder = gui.addFolder('Model Stroke / Outline');
    const controllers = [];
    const update = () => applyOutlineUniforms(config, world);
    const add = (controller, help) => {
        controller.domElement.title = help;
        controller.onChange(update);
        controllers.push(controller);
    };
    add(folder.add(config, 'outlineEnabled').name('Enabled'), 'Applies to arena and café. No changes to gameplay.');
    add(folder.addColor(config, 'outlineColor').name('Stroke color'), 'Black by default; choose any outline color.');
    for (const [key, label, min, max, step, help] of OUTLINE_CONTROLS) add(folder.add(config, key, min, max, step).name(label), help);
    const message = text => world?.showToast?.(text);
    const actions = {
        save() {
            try {
                storage.setItem(OUTLINE_STORAGE_KEY, JSON.stringify(validOutlineSettings(config)));
                message('Stroke saved · this browser only');
            } catch { message('Browser storage unavailable · tuning is still live'); }
        },
        reset() {
            Object.assign(config, Object.fromEntries(OUTLINE_KEYS.map(key => [key, defaults[key]])));
            update();
            controllers.forEach(controller => controller.updateDisplay());
            try { storage.removeItem(OUTLINE_STORAGE_KEY); } catch { /* Live reset still works. */ }
            message('Stroke reset to shipped defaults');
        },
        async copy() {
            try {
                await clipboard.writeText(JSON.stringify(validOutlineSettings(config), null, 2));
                message('Stroke settings copied · send them to me');
            } catch { message('Clipboard unavailable · use Log Changed Settings below'); }
        }
    };
    folder.add(actions, 'save').name('Save · this browser');
    folder.add(actions, 'reset').name('Reset stroke defaults');
    folder.add(actions, 'copy').name('Copy stroke JSON');
    folder.open();
    return { folder, actions };
}
