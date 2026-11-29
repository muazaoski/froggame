// Day/night cycle and weather for Unfrog City.
//
// Time and weather come from the wall clock, so every player sees the same
// sky. A day lasts DAY_MS (24 real minutes); the weather changes every
// WEATHER_MS along a fixed forecast. Settings (or ?phase=0.5 in the URL)
// can pin either one.
//
// Everything visual eases toward its target, so changes roll in over ~20 s:
// sky gradient, sun/moon/stars, clouds, fog, lights, lit windows and street
// lamps at night, GPU rain, lightning + thunder in storms, rain sound.
import * as THREE from 'three/webgpu';
import { uniform, mix, screenUV, instanceIndex, hash, float, vec3, floor, fract, positionLocal } from 'three/tsl';
import { Config } from './Config.js';

export const DAY_MS = 24 * 60 * 1000;
const WEATHER_MS = 3 * 60 * 1000;

export const WEATHER = {
    clear:  { label: 'Clear',  icon: '☀️', nightIcon: '🌙', cloud: 0,   rain: 0,   fog: 0,   wind: .1,  storm: 0 },
    cloudy: { label: 'Cloudy', icon: '⛅', nightIcon: '☁️', cloud: .6,  rain: 0,   fog: .06, wind: .3,  storm: 0 },
    rain:   { label: 'Rain',   icon: '🌧️', nightIcon: '🌧️', cloud: .9,  rain: .55, fog: .22, wind: .35, storm: 0 },
    storm:  { label: 'Storm',  icon: '⛈️', nightIcon: '⛈️', cloud: 1,   rain: 1,   fog: .3,  wind: 1,   storm: 1 },
    fog:    { label: 'Fog',    icon: '🌫️', nightIcon: '🌫️', cloud: .55, rain: 0,   fog: 1,   wind: .05, storm: 0 },
};
// Sunny city: mostly clear, with cloudy spells, showers, the odd storm and fog.
const FORECAST = ['clear', 'clear', 'cloudy', 'clear', 'rain', 'clear', 'clear', 'fog', 'cloudy', 'clear', 'storm', 'rain', 'clear', 'cloudy'];
export const TIME_PRESETS = { morning: .3, noon: .5, sunset: .745, night: .96 };

const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const slotAt = (now) => Math.floor(now / WEATHER_MS);
const weatherForSlot = (slot) => FORECAST[((slot % FORECAST.length) + FORECAST.length) % FORECAST.length];

// Pure function of time: where the sun is and what the forecast says.
export function environmentAt(now, phaseOverride = null, weatherOverride = null) {
    const phase = phaseOverride ?? (((now % DAY_MS) + DAY_MS) % DAY_MS) / DAY_MS;
    const angle = (phase - .25) * Math.PI * 2;          // sunrise 06:00, noon, sunset 18:00
    const sun = Math.sin(angle);
    const daylight = smooth((sun + .18) / .36);
    const twilight = Math.max(0, 1 - Math.abs(sun) / .32);
    const slot = slotAt(now);
    const weather = weatherOverride ?? weatherForSlot(slot);
    const w = WEATHER[weather] || WEATHER.clear;
    // Next change (for the forecast tooltip).
    let next = null, inMs = 0;
    if (!weatherOverride) for (let k = 1; k < FORECAST.length; k++) {
        const name = weatherForSlot(slot + k);
        if (name !== weather) { next = name; inMs = (slot + k) * WEATHER_MS - now; break; }
    }
    return {
        phase, angle, sun, daylight, twilight, weather, next, inMs,
        cloud: w.cloud, rain: w.rain, fog: w.fog, wind: w.wind, storm: w.storm,
        hour: Math.floor(phase * 24), minute: Math.floor(phase * 24 * 60) % 60,
    };
}

// Kept for compatibility (old CPU rain): drops wrap around the centre one by one.
export function rainDropPosition(i, now, center, ground) {
    const size = 36, bx = (((i * 73) % 160) / 160 - .5) * size, bz = (((i * 97) % 160) / 160 - .5) * size;
    return { x: bx + Math.floor((center.x - bx) / size + .5) * size, z: bz + Math.floor((center.z - bz) / size + .5) * size, y: ground + 18 - ((now / 1000 * 11 + i * .73) % 18) };
}

const RAIN_MAX = 1800, RAIN_FIELD = 46, RAIN_HEIGHT = 28, RAIN_SPEED = 26;
const STAR_COUNT = 320;
const _sunDir = new THREE.Vector3(), _moonDir = new THREE.Vector3();

export class EnvironmentCycle {
    constructor(world) {
        this.world = world;
        this.skyBottom = uniform(new THREE.Color(0xbfe6ff));
        this.skyTop = uniform(new THREE.Color(0x2f8de8));
        this.groundTint = uniform(new THREE.Color(0xffffff));
        world.scene.backgroundNode = mix(this.skyBottom, this.skyTop, screenUV.y.smoothstep(.35, 1));
        this.sunOffset = new THREE.Vector3(20, 30, 10);
        this.tint = new THREE.Color(); this.tint2 = new THREE.Color(); this.skyTint = new THREE.Color(); this.ambientTint = new THREE.Color();
        // Eased values (what's on screen) vs. targets (what the clock says).
        this.mix = { cloud: 0, rain: 0, fog: 0, wind: .1, storm: 0, lights: 0 };
        this.flash = 0; this.flashQueue = []; this.nextBolt = 4;
        this.lastNow = null;
        this.loadOverrides();
        this.buildRain();
        this.buildSkyBodies();
        this.buildBadge();
    }

    // ---- settings ------------------------------------------------------------
    loadOverrides() {
        try {
            const t = localStorage.getItem('unfrog-time'), w = localStorage.getItem('unfrog-weather');
            this.timeOverride = t && TIME_PRESETS[t] !== undefined ? t : 'live';
            this.weatherOverride = w && WEATHER[w] ? w : 'live';
        } catch { this.timeOverride = 'live'; this.weatherOverride = 'live'; }
    }
    setTimeOverride(name) {
        this.timeOverride = TIME_PRESETS[name] !== undefined ? name : 'live';
        try { localStorage.setItem('unfrog-time', this.timeOverride); } catch { /* storage denied */ }
    }
    setWeatherOverride(name) {
        this.weatherOverride = WEATHER[name] ? name : 'live';
        try { localStorage.setItem('unfrog-weather', this.weatherOverride); } catch { /* storage denied */ }
    }

    // ---- building ------------------------------------------------------------
    buildRain() {
        // Drops are positioned entirely on the GPU: each instance hashes its
        // own spot in a box around the camera and falls with time.
        this.rainCenter = uniform(new THREE.Vector3());
        this.rainTime = uniform(0);
        this.rainWind = uniform(new THREE.Vector2());
        const i = float(instanceIndex);
        const rx = hash(i.mul(1.31)).sub(.5).mul(RAIN_FIELD);
        const rz = hash(i.mul(2.17).add(5)).sub(.5).mul(RAIN_FIELD);
        const fall = fract(hash(i.mul(3.71).add(11)).add(this.rainTime.mul(RAIN_SPEED / RAIN_HEIGHT)));
        const c = this.rainCenter;
        const wx = rx.add(floor(c.x.sub(rx).div(RAIN_FIELD).add(.5)).mul(RAIN_FIELD));
        const wz = rz.add(floor(c.z.sub(rz).div(RAIN_FIELD).add(.5)).mul(RAIN_FIELD));
        const y = c.y.add(RAIN_HEIGHT * .55).sub(fall.mul(RAIN_HEIGHT));
        const drift = fall.oneMinus().mul(4);
        const material = new THREE.MeshBasicNodeMaterial({ color: 0xc4d8e8, transparent: true, opacity: .5, depthWrite: false });
        material.positionNode = vec3(
            positionLocal.x.add(positionLocal.y.mul(this.rainWind.x.mul(.35))).add(wx).add(this.rainWind.x.mul(drift)),
            positionLocal.y.add(y),
            positionLocal.z.add(positionLocal.y.mul(this.rainWind.y.mul(.35))).add(wz).add(this.rainWind.y.mul(drift)),
        );
        this.rainMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.035, .95, .035), material, RAIN_MAX);
        this.rainMesh.frustumCulled = false; this.rainMesh.visible = false; this.rainMesh.renderOrder = 10;
        this.rainMesh.raycast = () => {};
        this.rainMesh.name = 'Rain';
        this.world.scene.add(this.rainMesh);
    }

    buildSkyBodies() {
        const disc = (color, opacity = 1) => {
            const m = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity, fog: false, depthWrite: false }));
            m.renderOrder = -3; m.frustumCulled = false; m.raycast = () => {};
            this.world.scene.add(m);
            return m;
        };
        this.sunHalo = disc(0xfff0b0, .25);
        this.sunDisc = disc(0xfff4c2);
        this.moonDisc = disc(0xf1efff);
        // Stars: tiny shapes on a dome that follows the camera.
        const starMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff, transparent: true, opacity: 0, fog: false, depthWrite: false });
        this.stars = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), starMat, STAR_COUNT);
        const o = new THREE.Object3D();
        for (let k = 0; k < STAR_COUNT; k++) {
            const a = Math.random() * Math.PI * 2, e = .12 + Math.pow(Math.random(), .7) * 1.3;
            o.position.set(Math.cos(a) * Math.cos(e) * 900, Math.sin(e) * 900, Math.sin(a) * Math.cos(e) * 900);
            o.scale.setScalar(.9 + Math.random() * 1.6);
            o.updateMatrix();
            this.stars.setMatrixAt(k, o.matrix);
        }
        this.stars.instanceMatrix.needsUpdate = true;
        this.stars.frustumCulled = false; this.stars.renderOrder = -4; this.stars.raycast = () => {};
        this.world.scene.add(this.stars);
    }

    buildBadge() {
        if (typeof document === 'undefined') return;
        this.badge = document.createElement('div');
        this.badge.id = 'world-weather';
        this.badge.setAttribute('aria-label', 'World time and weather');
        this.badge.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:1100;pointer-events:auto;cursor:default;padding:8px 12px;border-radius:18px;background:#fffdf6;color:#15131c;border:3px solid #15131c;font:800 12px Outfit,Arial;white-space:nowrap;box-shadow:3px 3px 0 #15131c';
        document.body.appendChild(this.badge);
    }

    // ---- per frame -----------------------------------------------------------
    update(now = Date.now()) {
        const t = performance.now();
        const dt = this.lastNow === null ? 1 / 60 : Math.min(.25, (t - this.lastNow) / 1000);
        this.lastNow = t;
        // Debug/photo mode: ?phase=0.5 pins the clock unless Settings pick a time.
        if (this.urlPhase === undefined) {
            const v = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('phase') : null;
            this.urlPhase = v === null || isNaN(+v) ? null : ((+v % 1) + 1) % 1;
        }
        const phase = this.timeOverride !== 'live' ? TIME_PRESETS[this.timeOverride] : this.urlPhase;
        const target = environmentAt(now, phase, this.weatherOverride !== 'live' ? this.weatherOverride : null);

        // Ease toward the target weather (~20 s to settle).
        const k = 1 - Math.exp(-dt / 5);
        const m = this.mix;
        if (!this.started) { Object.assign(m, { cloud: target.cloud, rain: target.rain, fog: target.fog, wind: target.wind, storm: target.storm }); this.started = true; }
        for (const key of ['cloud', 'rain', 'fog', 'wind', 'storm']) m[key] += (target[key] - m[key]) * k;
        // Lights come on at dusk, and on dark stormy / foggy days.
        const lightsTarget = Math.max(smooth((.62 - target.daylight) / .45), m.storm * .45, m.fog * .35, m.rain * .25);
        m.lights += (lightsTarget - m.lights) * (1 - Math.exp(-dt / 1.5));

        let s = this.state = { ...target, cloud: m.cloud, rain: m.rain, fog: m.fog, wind: m.wind, storm: m.storm, lights: m.lights, night: 1 - target.daylight };
        // In your garage: bright indoor light, no rain, whatever the weather outside.
        if (this.world.inGarage) s = this.state = { ...s, daylight: 1, twilight: 0, sun: .8, angle: Math.PI * .42, cloud: 0, rain: 0, fog: 0, storm: 0, wind: 0, lights: 1, night: 0 };
        this.updateLightning(dt, s);
        s.flash = this.flash;
        this.applyLighting(s);
        this.applyGrade(s);
        this.updateSkyBodies(s);
        this.updateClouds(s);
        this.updateRain(dt, s);
        this.updateCityLights(s);
        this.updateRainSound(s);
        this.updateBadge(s);
        this.warmUp();
        return s;
    }

    // Draw every weather/night material (nearly invisible) for a few frames
    // after load, so their shaders compile now instead of hitching at dusk
    // or when the first storm rolls in.
    warmUp() {
        const city = this.world.city;
        if (this.warm === undefined) this.warm = 0;
        if (this.warm > 4 || !city?.glowMaterial) return;
        this.warm++;
        const done = this.warm > 4;
        if (done) return; // the regular update sets the real visibility next frame
        for (const mat of [city.glowMaterial, city.lampBulbMaterial, this.world.traffic?.beamMaterial, this.stars.material, this.moonDisc.material]) {
            if (!mat || mat.visible) continue;
            mat.visible = true;
            if (mat.transparent && mat.opacity < .001) mat.opacity = .001;
        }
        if (!this.rainMesh.visible) { this.rainMesh.visible = true; this.rainMesh.count = 1; }
        this.stars.visible = true; this.moonDisc.visible = true;
    }

    applyLighting(s) {
        const w = this.world, flash = this.flash;
        const gloom = Math.max(s.cloud * .5, s.fog * .45, s.storm * .25);
        this.groundTint.value.setRGB(.28, .36, .52).lerp(this.tint.setRGB(1, 1, 1), s.daylight).multiplyScalar(1 - .12 * s.cloud);
        // Sky gradient: day blue / sunset orange-violet / night indigo, greyed by clouds and fog.
        const clearSky = 1 - s.cloud * .7;
        this.skyBottom.value.setHex(0x2a2266).lerp(this.tint.setHex(0xbfe6ff), s.daylight).lerp(this.tint.setHex(0xffa27a), s.twilight * .6 * clearSky);
        this.skyTop.value.setHex(0x0c0a2e).lerp(this.tint.setHex(0x2f8de8), s.daylight).lerp(this.tint.setHex(0x7a5cd6), s.twilight * .45 * clearSky);
        const overcast = Math.min(1, s.cloud * .5 + s.rain * .35 + s.fog * .55);
        this.skyBottom.value.lerp(this.tint.setHex(s.daylight > .5 ? 0xb9c4d4 : 0x25243f), overcast);
        this.skyTop.value.lerp(this.tint.setHex(s.daylight > .5 ? 0x7d8fae : 0x1a1936), Math.min(1, overcast + s.cloud * .1));
        // Storm: a heavy slate-grey sky.
        if (s.storm > .01) { this.skyBottom.value.lerp(this.tint.setHex(s.daylight > .5 ? 0x7c8496 : 0x1c1b30), s.storm * .75); this.skyTop.value.lerp(this.tint.setHex(s.daylight > .5 ? 0x454c62 : 0x100f22), s.storm * .8); }
        if (flash > 0) { this.skyBottom.value.lerp(this.tint.setHex(0xe6ecff), flash * .7); this.skyTop.value.lerp(this.tint.setHex(0xc9d3ff), flash * .6); }
        this.skyTint.set(Config.skyTint);
        this.skyBottom.value.multiply(this.skyTint); this.skyTop.value.multiply(this.skyTint);
        w.scene.background?.copy?.(this.skyBottom.value);

        // Fog: normal distance haze, pulled right in for fog (and a bit for rain).
        if (w.scene.fog) {
            w.scene.fog.color.copy(this.skyBottom.value);
            const view = Config.viewDistance || Config.fogFar;
            let near = Config.fogEnabled ? view * .45 : 100000, far = Config.fogEnabled ? view * .97 : 100001;
            const heavy = s.fog, light = s.rain * .35;
            if (heavy > .01 || light > .01) {
                const baseNear = Math.min(near, view * .45), baseFar = Math.min(far, view * .97);
                near = THREE.MathUtils.lerp(baseNear, 6, Math.max(heavy, light));
                far = Math.min(THREE.MathUtils.lerp(baseFar, 70, heavy), THREE.MathUtils.lerp(baseFar, 120, light / .35));
            }
            w.scene.fog.near = near; w.scene.fog.far = Math.max(near + .1, far);
        }
        w.ambientLight.intensity = Config.ambientIntensity * (.42 + .58 * s.daylight) * (1 - .12 * s.cloud - .15 * s.storm) + flash * 1.4;
        w.ambientLight.color.setHex(0x7f7ad8).lerp(this.tint.setHex(0xffffff), s.daylight).multiply(this.ambientTint.set(Config.ambientColor));
        w.hemiLight.intensity = Config.hemiIntensity * (.38 + .62 * s.daylight) * (1 - gloom * .25 - s.storm * .2) + flash * 1.1;
        w.hemiLight.color.setHex(0x5f58c4).lerp(this.tint.set(Config.hemiSkyColor), s.daylight);
        w.hemiLight.groundColor?.set(Config.hemiGroundColor);
        // Overcast skies kill the hard sun (and its shadows).
        w.dirLight.intensity = Config.sunIntensity * (.14 + .86 * s.daylight) * (1 - .6 * s.cloud) * (1 - .4 * s.fog) * (1 - .3 * s.rain) * (1 - .35 * s.storm);
        w.dirLight.color.setHex(0x9aa6ff).lerp(this.tint.set(Config.sunColor), s.daylight).lerp(this.tint.setHex(0xffb58b), s.twilight * .55);

        // Sun across the sky by day, moon by night; the shadow light follows whichever is up.
        _sunDir.set(Math.cos(s.angle), Math.sin(s.angle), .38).normalize();
        _moonDir.copy(_sunDir).negate(); _moonDir.z = Math.abs(_moonDir.z);
        const src = s.sun > -.05 ? _sunDir : _moonDir;
        this.sunOffset.set(src.x * 40, Math.max(20, src.y * 48), src.z * 40 + 8);
    }

    // Colour grade on top of the player's shader settings: rain and storms
    // wash the colour out and cool it down, fog goes milky and flat.
    applyGrade(s) {
        const u = this.world.ppUniforms;
        if (!u?.saturationVal) return;
        const wet = Math.min(1, s.rain + s.storm * .5);
        u.saturationVal.value = (Config.shaderSaturation ?? 1) * (1 - .3 * wet - .28 * s.fog - .08 * s.cloud);
        u.brightness.value = (Config.shaderBrightness ?? 0) - .045 * wet - .03 * s.storm + .025 * s.fog + this.flash * .12;
        if (u.contrast) u.contrast.value = (Config.shaderContrast ?? 1) * (1 - .12 * s.fog);
        if (u.tintR) u.tintR.value = (Config.shaderTintR ?? 1) * (1 - .07 * wet);
        if (u.tintB) u.tintB.value = (Config.shaderTintB ?? 1) * (1 + .04 * wet);
        if (this.world.renderer) this.world.renderer.toneMappingExposure = (Config.renderExposure ?? 1) * (1 - .14 * s.storm - .06 * s.rain);
    }

    updateSkyBodies(s) {
        const cam = this.world.camera;
        const place = (mesh, dir, size, opacity) => {
            mesh.visible = opacity > .01 && dir.y > -.08;
            if (!mesh.visible) return;
            mesh.position.copy(cam.position).addScaledVector(dir, 900);
            mesh.scale.setScalar(size);
            mesh.lookAt(cam.position);
            mesh.material.opacity = opacity;
        };
        const clear = Math.max(0, 1 - s.cloud * 1.05 - s.fog * .9);
        const low = 1 - smooth(_sunDir.y / .35);
        this.sunDisc.material.color.setHex(0xfff4c2).lerp(this.tint.setHex(0xff8a4d), low);
        this.sunHalo.material.color.copy(this.sunDisc.material.color);
        place(this.sunDisc, _sunDir, 34, clear);
        place(this.sunHalo, _sunDir, 70, clear * .22);
        place(this.moonDisc, _moonDir, 22, clear * smooth((.55 - s.daylight) / .4));
        this.stars.position.copy(cam.position);
        this.stars.material.opacity = Math.max(0, 1 - s.daylight * 1.6) * Math.max(0, 1 - s.cloud * 1.2 - s.fog);
        this.stars.visible = this.stars.material.opacity > .01;
    }

    updateClouds(s) {
        const city = this.world.city;
        if (!city?.cloudSprites?.length) return;
        const show = Math.round(9 + s.cloud * (city.cloudSprites.length - 9));
        city.cloudSprites.forEach((c, i) => { c.visible = i < show && s.fog < .85; });
        // White by day, grey under rain, pink at sunset, dark blue at night; flashes in storms.
        const c = this.tint.setHex(0xffffff)
            .lerp(this.tint2.setHex(0x8d93a8), Math.min(1, s.rain * .8 + s.storm * .3))
            .lerp(this.tint2.setHex(0xffb3a0), s.twilight * .45 * (1 - s.cloud * .6))
            .lerp(this.tint2.setHex(0x3a3a66), (1 - s.daylight) * .75);
        if (this.flash > 0) c.lerp(this.tint2.setHex(0xffffff), this.flash);
        for (const mat of city.cloudMaterials) mat.color.copy(c);
    }

    updateRain(dt, s) {
        const frog = this.world.localFrog;
        const amount = frog?.isUnderwater ? 0 : s.rain;
        this.rainMesh.visible = amount > .02;
        if (!this.rainMesh.visible) return;
        this.rainMesh.count = Math.round(RAIN_MAX * Math.min(1, amount));
        this.rainMesh.material.opacity = .32 + amount * .25;
        this.rainCenter.value.copy(this.world.camera.position);
        this.rainTime.value += dt;
        const windAngle = .7; // blowing in from the sea
        this.rainWind.value.set(Math.cos(windAngle) * s.wind * 3, Math.sin(windAngle) * s.wind * 3);
    }

    // Lit windows, street lamps and car headlights.
    updateCityLights(s) {
        const city = this.world.city, L = s.lights;
        if (city?.glowMaterial) {
            // Opaque windows: fade from dark glass to their lit colour.
            const k = Math.min(1, L * 1.15);
            city.glowMaterial.color.setRGB(.1 + .9 * k, .11 + .89 * k, .18 + .82 * k);
            city.glowMaterial.visible = L > .04;
        }
        if (city?.nightLight) city.nightLight.value = L;
        if (city?.lampBulbMaterial) city.lampBulbMaterial.visible = L > .25;
        this.world.traffic?.setHeadlights?.(Math.max(L, s.fog * .8));
    }

    // ---- storms --------------------------------------------------------------
    updateLightning(dt, s) {
        this.flash = Math.max(0, this.flash - dt * 7);
        for (const f of this.flashQueue) f.in -= dt;
        while (this.flashQueue.length && this.flashQueue[0].in <= 0) this.flash = Math.max(this.flash, this.flashQueue.shift().strength);
        if (s.storm < .5) return;
        this.nextBolt -= dt;
        if (this.nextBolt > 0) return;
        this.nextBolt = 5 + Math.random() * 11;
        this.strike();
    }

    strike() {
        const strength = .7 + Math.random() * .3;
        this.flashQueue.push({ in: 0, strength }, { in: .11 + Math.random() * .06, strength: strength * .6 });
        if (Math.random() < .5) this.flashQueue.push({ in: .32, strength: strength * .45 });
        const distance = Math.random(); // 0 = right overhead
        this.thunder(.35 + distance * 2.4, 1 - distance * .6);
        this.onThunder?.(distance);
    }

    audioContext() {
        const ctx = this.world.audio?.listener?.context;
        return ctx && ctx.state === 'running' ? ctx : null;
    }

    noiseBuffer(ctx, seconds, brown = false) {
        const len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < len; i++) {
            const white = Math.random() * 2 - 1;
            if (brown) { last = (last + .02 * white) / 1.02; d[i] = last * 3.5; } else d[i] = white;
        }
        return buf;
    }

    thunder(delay, loudness) {
        // Recorded thunder via the soundscape; this noise rumble is the fallback.
        if (this.world.soundscape?.thunder(delay, loudness)) return;
        const ctx = this.audioContext();
        if (!ctx) return;
        this.brownNoise ||= this.noiseBuffer(ctx, 4, true);
        const t0 = ctx.currentTime + delay;
        const src = ctx.createBufferSource(); src.buffer = this.brownNoise;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140 + loudness * 160;
        const g = ctx.createGain();
        const vol = .5 * loudness;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(vol, t0 + .06 + (1 - loudness) * .3);
        g.gain.exponentialRampToValueAtTime(vol * .35, t0 + .9);
        g.gain.exponentialRampToValueAtTime(.0001, t0 + 3.4);
        src.connect(lp).connect(g).connect(this.world.audio.listener.getInput());
        src.start(t0, Math.random() * .5); src.stop(t0 + 3.6);
    }

    updateRainSound(s) {
        if (this.world.soundscape) return; // recorded rain beds live in Soundscape.js
        const level = s.rain * (this.world.localFrog?.isUnderwater ? .2 : 1);
        if (!this.rainSound) {
            if (level < .02) return;
            const ctx = this.audioContext();
            if (!ctx) return;
            const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(ctx, 2.5); src.loop = true;
            const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
            const gain = ctx.createGain(); gain.gain.value = 0;
            src.connect(hp).connect(lp).connect(gain).connect(ctx.destination);
            src.start();
            this.rainSound = { ctx, gain, lp };
        }
        const { ctx, gain, lp } = this.rainSound;
        gain.gain.setTargetAtTime(level * .045, ctx.currentTime, .5);
        lp.frequency.setTargetAtTime(5200 - s.storm * 2000, ctx.currentTime, .5);
    }

    updateBadge(s) {
        if (!this.badge) return;
        const w = WEATHER[s.weather] || WEATHER.clear;
        const icon = s.daylight > .5 ? w.icon : w.nightIcon;
        const text = `${icon} ${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} · ${w.label}`;
        if (this.badge.textContent !== text) this.badge.textContent = text;
        const mins = Math.ceil(s.inMs / 60000);
        const title = s.next ? `Forecast: ${WEATHER[s.next].label} in ~${mins} min` : 'Weather pinned in Settings';
        if (this.badge.title !== title) this.badge.title = title;
    }
}
