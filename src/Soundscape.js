// The city's soundscape: what you hear when nothing in particular is
// happening. Built the way open-world games usually do it:
//   beds    long stereo loops that never stop, faded by game state:
//           city hum, birds by day, crickets at night, rain (light + heavy),
//           wind, and a room tone indoors (rain muffled through the walls)
//   spots   short sounds scattered around you at random: distant honks and
//           passing cars by day, a dripping tap in the holding cell
//   engines the few cars nearest you get a voice each (pitch follows speed);
//           the rest of the traffic is the city hum
// Beds are recorded CC0 loops (OpenGameArt) with a crossfade baked into the
// loop point, or noise shaped with filters. Everything runs through the
// ambience bus, so mute and volume reach it.

const ENGINE_VOICES = 4, ENGINE_RANGE = 46;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Soundscape {
    constructor(world) {
        this.world = world;
        this.beds = {};
        this.voices = [];
        this.spotIn = 4;
        this.dripIn = 2;
        this.tick = 0;
    }

    get audio() { return this.world.audio; }
    get ctx() { const c = this.audio?.listener?.context; return c && c.state === 'running' ? c : null; }

    // ---- building blocks -------------------------------------------------------
    noise(seconds, brown) {
        const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
        // fade the ends together so the loop doesn't click
        const f = Math.floor(ctx.sampleRate * .05);
        for (let i = 0; i < f; i++) { const k = i / f; d[i] *= k; d[len - 1 - i] *= k; }
        return buf;
    }

    // A looping bed: a recorded sample (by name) or filtered noise. Starts silent.
    bed(key, make) {
        if (this.beds[key]) return this.beds[key];
        const ctx = this.ctx;
        if (!ctx) return null;
        let src, chainEnd, extra = {};
        if (typeof make === 'string') {
            const buf = this.audio.sounds[make];
            if (!buf) return null; // not loaded yet: try again next tick
            src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
            // skip MP3 encoder padding at both ends
            src.loopStart = .03; src.loopEnd = buf.duration - .03;
            chainEnd = src;
        } else ({ src, chainEnd, ...extra } = make(ctx));
        const muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000;
        const gain = ctx.createGain(); gain.gain.value = 0;
        chainEnd.connect(muffle).connect(gain).connect(this.audio.ambience);
        src.start(0, typeof make === 'string' ? Math.random() * src.buffer.duration * .8 : 0);
        return (this.beds[key] = { src, gain, muffle, level: 0, ...extra });
    }

    set(key, make, level, muffleHz = 20000, rate = .6) {
        let b = this.beds[key];
        if (!b) { if (level < .002) return; b = this.bed(key, make); if (!b) return; }
        const t = this.ctx.currentTime;
        if (Math.abs(b.level - level) > .0005) { b.gain.gain.setTargetAtTime(level, t, rate); b.level = level; }
        if (Math.abs((b.muffleHz || 20000) - muffleHz) > 10) { b.muffle.frequency.setTargetAtTime(muffleHz, t, .4); b.muffleHz = muffleHz; }
    }

    // City hum: brown noise, low-passed, swelling slowly like distant traffic.
    cityHum(ctx) {
        const src = ctx.createBufferSource(); src.buffer = this.noise(6, true); src.loop = true;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
        const swell = ctx.createGain(); swell.gain.value = .8;
        const lfo = ctx.createOscillator(); lfo.frequency.value = .07; const depth = ctx.createGain(); depth.gain.value = .25;
        lfo.connect(depth).connect(swell.gain); lfo.start();
        src.connect(lp).connect(swell);
        return { src, chainEnd: swell };
    }

    // Wind: white noise through a band-pass whose centre wanders (gusts).
    wind(ctx) {
        const src = ctx.createBufferSource(); src.buffer = this.noise(5, false); src.loop = true;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = .9;
        const gust = ctx.createGain(); gust.gain.value = .7;
        const lfo = ctx.createOscillator(); lfo.frequency.value = .13; const depth = ctx.createGain(); depth.gain.value = .3;
        lfo.connect(depth).connect(gust.gain); lfo.start();
        const sweep = ctx.createOscillator(); sweep.frequency.value = .05; const sd = ctx.createGain(); sd.gain.value = 180;
        sweep.connect(sd).connect(bp.frequency); sweep.start();
        src.connect(bp).connect(gust);
        return { src, chainEnd: gust };
    }

    // Indoors: a soft room tone (fridge / lights hum).
    roomTone(ctx) {
        const src = ctx.createBufferSource(); src.buffer = this.noise(4, true); src.loop = true;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;
        const g = ctx.createGain(); g.gain.value = 1;
        const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 100; const hg = ctx.createGain(); hg.gain.value = .05;
        hum.connect(hg).connect(g); hum.start();
        src.connect(lp).connect(g);
        return { src, chainEnd: g };
    }

    // A one-shot somewhere around you: random side, a little muffled.
    spot(name, volume, { rate = .85 + Math.random() * .3, pan = Math.random() * 1.6 - .8, muffle = 2400 } = {}) {
        const ctx = this.ctx, buf = this.audio.sounds[name];
        if (!ctx || !buf) return;
        const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = muffle;
        const g = ctx.createGain(); g.gain.value = volume;
        const p = ctx.createStereoPanner(); p.pan.value = pan;
        src.connect(lp).connect(g).connect(p).connect(this.audio.ambience);
        src.start();
    }

    // ---- the frame ---------------------------------------------------------------
    update(dt) {
        const ctx = this.ctx;
        if (!ctx || this.audio.isMuted) { this.silenceEngines(); return; }
        this.tick -= dt;
        this.updateEngines(dt);
        if (this.tick > 0) return;
        this.tick = .15; // beds only need ~7 updates a second

        const w = this.world, env = w.environment, s = env?.state || {}, mix = env?.mix || {};
        const frog = w.localFrog, wet = mix.rain || 0, storm = mix.storm || 0, windy = mix.wind || 0;
        const day = s.daylight ?? 1, night = 1 - smooth(.2, .6, day);
        const inside = !!w.inGarage, inCell = !!w.jail?.inside, inStore = !!w.store?.inside;
        const under = frog?.isUnderwater && !frog.inFlood ? .25 : 1; // swimming a flood isn't diving
        const out = inside ? 0 : under;
        const muffle = inside ? 600 : under < 1 ? 500 : 20000;

        // Outside
        this.set('city', (c) => this.cityHum(c), out * (.16 + .1 * (1 - night)) * (1 - .4 * wet), muffle);
        this.set('birds', 'birds', out * smooth(.35, .75, day) * (1 - smooth(.15, .6, wet)) * .55, muffle);
        this.set('crickets', 'crickets', out * night * (1 - smooth(.2, .7, wet)) * .5, muffle);
        this.set('wind', (c) => this.wind(c), out * Math.max(0, windy - .15) * .5, muffle);
        // Rain: heard outside, and through the walls (muffled) when you're in.
        const rainHere = inside ? .45 : under;
        this.set('rain_light', 'rain_light', rainHere * smooth(.03, .5, wet) * (1 - .6 * storm) * .7, muffle);
        this.set('rain_heavy', 'rain_heavy', rainHere * smooth(.45, 1, wet) * (.45 + .55 * storm) * .8, muffle);
        // Indoors
        this.set('room', (c) => this.roomTone(c), inside ? (inCell ? .55 : inStore ? .3 : .4) : 0, 20000, .4);

        // Spots: the city by day (honks, cars going by), the cell's drip.
        if (!inside && under === 1) {
            this.spotIn -= .15;
            if (this.spotIn <= 0) {
                this.spotIn = (night > .5 ? 14 : 6) + Math.random() * 10;
                const r = Math.random(), quiet = 1 - .5 * night;
                if (r < .4) this.spot('far_honk', .1 * quiet);
                else if (r < .6) this.spot('far_horn', .08 * quiet, { rate: .8 + Math.random() * .2 });
                else this.spot('car_by', .08 * quiet, { muffle: 1600 });
            }
        }
        if (inCell) {
            this.dripIn -= .15;
            if (this.dripIn <= 0) { this.dripIn = 1.8 + Math.random() * 3.5; this.spot('drip', .22, { pan: .5, muffle: 6000, rate: .95 + Math.random() * .1 }); }
        }
        this.tropics(s, mix, out, night, day, muffle);
    }

    // ---- the tropics, by time of day ---------------------------------------------
    // Cicadas buzz in the heat of the day (loudest near trees and gardens),
    // koels call at dawn, cicak geckos chirp "chak-chak" at night, and frogs
    // croak in chorus after the rain and through the night.
    tropics(s, mix, out, night, day, muffle) {
        const w = this.world, p = w.localFrog?.body?.position, hour = (s.hour ?? 12) + (s.minute ?? 0) / 60;
        const wet = mix.rain || 0;
        // Wet ground memory: frogs keep singing for a while after the rain stops.
        this.wetness = Math.max(wet, (this.wetness || 0) - .15 / 240);
        // How green it is around you (gardens, parks, the cemetery, the seafront).
        let green = .3;
        if (p && w.city?.blockKind) {
            const bi = Math.round(p.x / 60), bj = Math.round(p.z / 60), area = w.city.areaAt?.(p.x, p.z), kind = area === 'cemetery' ? 'cemetery' : area === 'kampung' ? 'kampung' : area === 'highway' ? 'midtown' : w.city.blockKind(bi, bj);
            green = { kampung: 1.2, park: 1, cemetery: 1, houses: .85, seaside: .7, skate: .5, midtown: .4, downtown: .25, plaza: .35 }[kind] ?? .3;
        }
        const heat = smooth(.55, .9, day) * (1 - smooth(.1, .4, wet));
        this.set('cicadas', (c) => this.cicadas(c), out * heat * green * .5, muffle);
        if (!out) return;
        const T = .15;
        // Koel at dawn (05:30 to 07:30): "ko-el, ko-el", climbing.
        this.koelIn = (this.koelIn ?? 3) - T;
        if (hour > 5.5 && hour < 7.5 && wet < .3 && this.koelIn <= 0) { this.koelIn = 9 + Math.random() * 9; this.koel(); }
        // Cicak at night.
        this.cicakIn = (this.cicakIn ?? 5) - T;
        if (night > .6 && this.cicakIn <= 0) { this.cicakIn = 6 + Math.random() * 14; this.cicak(); }
        // Frog chorus: after rain, or any night in the green parts of town.
        const chorus = Math.max(smooth(.1, .5, this.wetness) * (1 - smooth(.5, .9, wet) * .5), night * green * .6);
        this.croakIn = (this.croakIn ?? 1) - T;
        if (chorus > .15 && this.croakIn <= 0) { this.croakIn = .15 + Math.random() * (1.1 - chorus * .8); this.croak(chorus); }
    }

    // White noise, band-passed high, gated fast and swelling slowly.
    cicadas(ctx) {
        const src = ctx.createBufferSource(); src.buffer = this.noise(3, false); src.loop = true;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 6;
        const gate = ctx.createGain(); gate.gain.value = .6;
        const fast = ctx.createOscillator(); fast.frequency.value = 46; const fd = ctx.createGain(); fd.gain.value = .4;
        fast.connect(fd).connect(gate.gain); fast.start();
        const swell = ctx.createGain(); swell.gain.value = .7;
        const slow = ctx.createOscillator(); slow.frequency.value = .09; const sd = ctx.createGain(); sd.gain.value = .3;
        slow.connect(sd).connect(swell.gain); slow.start();
        src.connect(bp).connect(gate).connect(swell);
        return { src, chainEnd: swell };
    }

    // One-shot synth voices into the ambience bus, panned somewhere around you.
    chirp(build) {
        const ctx = this.ctx;
        if (!ctx || this.audio.isMuted) return;
        const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - .8;
        p.connect(this.audio.ambience);
        build(ctx, p, ctx.currentTime);
    }
    koel() {
        const n = 3 + Math.floor(Math.random() * 3);
        this.chirp((ctx, out, t) => {
            for (let k = 0; k < n; k++) {
                const lift = 1 + k * .06; // each call a little higher, as koels do
                for (const [at, f0, f1, len] of [[0, 620, 900, .18], [.24, 700, 1080, .28]]) {
                    const t0 = t + k * .85 + at, o = ctx.createOscillator(), g = ctx.createGain();
                    o.type = 'sine'; o.frequency.setValueAtTime(f0 * lift, t0); o.frequency.exponentialRampToValueAtTime(f1 * lift, t0 + len);
                    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.05, t0 + .03); g.gain.linearRampToValueAtTime(0, t0 + len);
                    o.connect(g).connect(out); o.start(t0); o.stop(t0 + len + .02);
                }
            }
        });
    }
    cicak() {
        const n = 5 + Math.floor(Math.random() * 3);
        this.chirp((ctx, out, t) => {
            for (let k = 0; k < n; k++) {
                const t0 = t + k * .13, o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'square'; o.frequency.value = 2300 - k * 60;
                g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.025, t0 + .004); g.gain.exponentialRampToValueAtTime(.0005, t0 + .04);
                o.connect(g).connect(out); o.start(t0); o.stop(t0 + .05);
            }
        });
    }
    croak(level) {
        this.chirp((ctx, out, t) => {
            const o = ctx.createOscillator(), am = ctx.createOscillator(), amg = ctx.createGain(), g = ctx.createGain(), f = ctx.createBiquadFilter();
            const base = 110 + Math.random() * 160, len = .18 + Math.random() * .2;
            o.type = 'sawtooth'; o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * .85, t + len);
            am.frequency.value = 22 + Math.random() * 18; amg.gain.value = .5;
            f.type = 'lowpass'; f.frequency.value = 900;
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.03 * level, t + .02); g.gain.linearRampToValueAtTime(0, t + len);
            am.connect(amg).connect(g.gain);
            o.connect(f).connect(g).connect(out); o.start(t); am.start(t); o.stop(t + len + .02); am.stop(t + len + .02);
        });
    }

    // Thunder from the storm system: a sample, delayed by distance.
    thunder(delay, loudness) {
        const ctx = this.ctx;
        if (!ctx || this.audio.isMuted) return false;
        const near = loudness > .75, buf = this.audio.sounds[near ? 'thunder_near' : 'thunder_far'];
        if (!buf) return false;
        const inside = !!this.world.inGarage;
        const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = .85 + Math.random() * .25;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = inside ? 380 : 900 + loudness * 1600;
        const g = ctx.createGain(); g.gain.value = (inside ? .35 : .9) * loudness;
        const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.2 - .6;
        src.connect(lp).connect(g).connect(p).connect(this.audio.ambience);
        src.start(ctx.currentTime + delay);
        return true;
    }

    // ---- traffic engines ---------------------------------------------------------
    // A small pool of synth voices (two detuned oscillators through a low-pass)
    // handed to the nearest moving cars; pitch and brightness follow speed.
    voice() {
        const ctx = this.ctx;
        const a = ctx.createOscillator(); a.type = 'sawtooth';
        const b = ctx.createOscillator(); b.type = 'square'; b.detune.value = 7;
        const bg = ctx.createGain(); bg.gain.value = .5;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 1.5;
        const g = ctx.createGain(); g.gain.value = 0;
        const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse';
        pan.refDistance = 6; pan.rolloffFactor = 1.3; pan.maxDistance = ENGINE_RANGE;
        a.connect(lp); b.connect(bg).connect(lp); lp.connect(g).connect(pan).connect(this.audio.listener.getInput());
        a.start(); b.start();
        return { a, b, lp, g, pan, car: null, level: 0 };
    }

    updateEngines(dt) {
        const w = this.world, cars = w.traffic?.vehicles;
        if (!cars || w.inGarage) { this.silenceEngines(); return; }
        this.pickIn = (this.pickIn || 0) - dt;
        const c = w.camera.position;
        if (this.pickIn <= 0) {
            this.pickIn = .25;
            const near = [];
            for (const v of cars) {
                if (!v.active) continue;
                const d = Math.hypot(v.pos.x - c.x, v.pos.z - c.z);
                if (d < ENGINE_RANGE) near.push([d, v]);
            }
            near.sort((x, y) => x[0] - y[0]);
            const keep = new Set(near.slice(0, ENGINE_VOICES).map(n => n[1]));
            while (this.voices.length < Math.min(ENGINE_VOICES, keep.size)) this.voices.push(this.voice());
            for (const vo of this.voices) if (vo.car && !keep.has(vo.car)) vo.car = null;
            for (const car of keep) if (!this.voices.some(vo => vo.car === car)) { const free = this.voices.find(vo => !vo.car); if (free) free.car = car; }
        }
        const t = this.ctx.currentTime;
        for (const vo of this.voices) {
            const v = vo.car;
            if (!v || !v.active) { if (vo.level) { vo.g.gain.setTargetAtTime(0, t, .2); vo.level = 0; } vo.car = null; continue; }
            const sp = Math.abs(v.speed || 0), k = Math.min(1, sp / 14);
            const hz = 34 + sp * 3.4 + (v.slot % 5) * 2.5; // each car a bit different
            vo.a.frequency.setTargetAtTime(hz, t, .12); vo.b.frequency.setTargetAtTime(hz * .5, t, .12);
            vo.lp.frequency.setTargetAtTime(180 + k * 520, t, .15);
            const level = .045 + k * .07;
            if (Math.abs(level - vo.level) > .002) { vo.g.gain.setTargetAtTime(level, t, .2); vo.level = level; }
            vo.pan.positionX.setTargetAtTime(v.pos.x, t, .05); vo.pan.positionY.setTargetAtTime(.6, t, .05); vo.pan.positionZ.setTargetAtTime(v.pos.z, t, .05);
        }
    }

    silenceEngines() {
        const t = this.ctx?.currentTime;
        if (t === undefined) return;
        for (const vo of this.voices) if (vo.level) { vo.g.gain.setTargetAtTime(0, t, .1); vo.level = 0; vo.car = null; }
    }
}
