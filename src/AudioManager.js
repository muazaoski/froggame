import * as THREE from 'three/webgpu';

// Game audio. Everything ends up in the camera's AudioListener, whose master
// gain follows the volume slider / mute button, so nothing escapes them.
//   sfx: one-shots via play / playSpatial / playSpatialAttached
//   ambience: its own bus (this.ambience), driven by Soundscape.js
// Cheap by design: equal-power panning (HRTF is a convolution per voice),
// and a voice cap per sound so a burst of the same hit can't stack up.
//
// Levels: sample sounds are trimmed by SAMPLE_TRIM and the listener runs at
// masterVolume * 2, so at the default 50% everything sounds as it always
// did, and the slider is applied exactly once.
const SAMPLE_TRIM = 0.5;

export class AudioManager {
    constructor(camera, scene) {
        this.camera = camera;
        this.scene = scene;
        this.listener = new THREE.AudioListener();
        this.camera.add(this.listener);

        this.sounds = {};
        this.masterVolume = 0.5;
        this.isMuted = false;
        this.listener.setMasterVolume(this.masterVolume * 2);
        const ctx = this.listener.context;
        this.ambience = ctx.createGain();
        this.ambience.connect(this.listener.getInput());
        this.voices = new Map(); // name -> playing sounds, oldest first

        const C = '/soundfx/city/';
        this.manifest = {
            // Frog
            'hop': '/soundfx/Small Hop.mp3',
            'grunt1': '/soundfx/froggrunt-01.mp3',
            'grunt2': '/soundfx/froggrunt-02.mp3',
            'land': '/soundfx/landground.mp3',
            'splash': '/soundfx/watersplash.wav',
            'splash_step': C + 'splash_step.mp3',

            // Tongue
            'tongue_shoot': '/soundfx/whiplashtongue.wav',
            'tongue_hit_surface': '/soundfx/tongueimpactsurface.mp3',
            'tongue_hit_player1': '/soundfx/tonguehitplayer1.mp3',
            'tongue_hit_player2': '/soundfx/tonguehitplayer2.mp3',
            'tongue_miss': '/soundfx/tonguemiss.mp3',

            // Combat
            'punch': '/soundfx/punchbase.mp3',
            'punch_crit': '/soundfx/punchcritical.wav',
            'punch_whoosh': '/soundfx/quickwhoosh-01.mp3',
            'punch_whoosh2': '/soundfx/quickwhoosh-02.mp3',
            'death': '/soundfx/deathjingle.mp3',
            'respawn': '/soundfx/respawn.wav',

            // Items + vehicles
            'ball_kick1': '/soundfx/ballkick-01.mp3',
            'ball_kick2': '/soundfx/ballkick-02.mp3',
            'ball_drop': '/soundfx/balldrop.mp3',
            'ball_swoosh': '/soundfx/ballswoosh.mp3',
            'scooter_mount': '/soundfx/mountscooter.wav',
            'scooter_engine': '/soundfx/scooterengine.mp3',
            'car_stop': C + 'car_stop.mp3',
            'car_hit': C + 'car_hit.mp3',
            'crash': C + 'crash.mp3',

            // Deliveries + food bag
            'doorbell': C + 'doorbell.mp3',
            'order_up': C + 'order_up.mp3',
            'cash': C + 'cash.mp3',
            'coins': C + 'coins.mp3',
            'fail': C + 'fail.mp3',
            'grab': C + 'grab.mp3',
            'bag_drop': C + 'bag_drop.mp3',
            'bag_zip': C + 'bag_zip.mp3',
            'squish': C + 'squish.mp3',

            // Phone
            'notify': C + 'notify.mp3',
            'phone_open': C + 'phone_open.mp3',
            'phone_close': C + 'phone_close.mp3',
            'tap': C + 'tap.mp3',

            // Police + holding cell
            'cuffs': C + 'cuffs.mp3',
            'cell_door': C + 'cell_door.mp3',
            'shutter': C + 'shutter.mp3',
            'drip': C + 'drip.mp3',
            'knock': C + 'knock.mp3',
            'gunshot': C + 'gunshot.mp3',
            'gun_cock': C + 'gun_cock.mp3',
            'sizzle': C + 'sizzle.mp3',
            'heartbeat': C + 'heartbeat.mp3',
            'stinger': C + 'stinger.mp3',
            'gate_creak': C + 'gate_creak.mp3',
            'eerie': C + 'eerie.mp3',

            // Garage + UNIHOP
            'garage_door': C + 'garage_door.mp3',
            'shop_door': C + 'shop_door.mp3',
            'shop_chime': C + 'shop_chime.mp3',
            'rustle': C + 'rustle.mp3',

            // Ambience (looped / scattered by Soundscape.js)
            'rain_light': C + 'rain_light.mp3',
            'rain_heavy': C + 'rain_heavy.mp3',
            'birds': C + 'birds.mp3',
            'crickets': C + 'crickets.mp3',
            'frog1': C + 'frog1.mp3', 'frog2': C + 'frog2.mp3', 'frog3': C + 'frog3.mp3', 'frog4': C + 'frog4.mp3', // CC0 croaks
            'far_honk': C + 'far_honk.mp3',
            'far_horn': C + 'far_horn.mp3',
            'car_by': C + 'car_by.mp3',
            'thunder_near': C + 'thunder_near.mp3',
            'thunder_far': C + 'thunder_far.mp3',

            // UI
            'ui_click': '/soundfx/clickbutton-ui.mp3',
            // Shop + horns (clips from the SFX library, trimmed + loudness-normalised)
            'buy': '/soundfx/horns/buy.mp3',
            'sparkle': '/soundfx/horns/sparkle.mp3',
            'horn_ribbit': '/soundfx/horns/ribbit.mp3',
            'horn_honk': '/soundfx/horns/honk.mp3',
            'horn_squeak': '/soundfx/horns/squeak.mp3',
            'horn_bell': '/soundfx/horns/bell.mp3',
            'horn_boing': '/soundfx/horns/boing.mp3',
            'horn_bighorn': '/soundfx/horns/bighorn.mp3',
            'horn_fanfare': '/soundfx/horns/fanfare.mp3',
            'ui_error': '/soundfx/error_toast.wav',
            'ui_success': '/soundfx/toast_success.mp3',
            'login_success': '/soundfx/login_success.wav',
            'levelup': '/soundfx/levelup.mp3',
            'message': '/soundfx/message_received.wav',
            'friend_req': '/soundfx/new_friend_req.wav',
        };

        this.loader = new THREE.AudioLoader();
        this.loadAll();
    }

    async loadAll() {
        const promises = Object.entries(this.manifest).map(([name, url]) => {
            return new Promise((resolve) => {
                this.loader.load(url, (buffer) => {
                    this.sounds[name] = buffer;
                    resolve();
                }, undefined, (err) => {
                    console.warn(`Failed to load sound: ${name} from ${url}`, err);
                    resolve(); // Continue anyway
                });
            });
        });
        await Promise.all(promises);
    }

    // At most `max` copies of one sound at once (the oldest is cut), and
    // never two copies started within 30 ms (they'd just sound louder).
    claim(name, sound, max = 4) {
        const now = performance.now();
        let list = this.voices.get(name);
        if (!list) this.voices.set(name, list = []);
        for (let i = list.length - 1; i >= 0; i--) if (!list[i].sound.isPlaying) list.splice(i, 1);
        if (list.length && now - list[list.length - 1].at < 30) return false;
        while (list.length >= max) { const old = list.shift(); try { old.sound.stop(); } catch { /* already done */ } }
        list.push({ sound, at: now });
        return true;
    }

    applyOptions(sound, name, options) {
        sound.setBuffer(this.sounds[name]);
        sound.setVolume((options.volume !== undefined ? options.volume : 1.0) * SAMPLE_TRIM);
        if (options.loop) sound.setLoop(true);
        if (options.playbackRate) sound.setPlaybackRate(options.playbackRate);
        else if (options.randomizePitch !== false && !options.loop) sound.setPlaybackRate(0.9 + Math.random() * 0.2);
    }

    play(name, options = {}) {
        if (this.isMuted || !this.sounds[name]) return null;
        const sound = new THREE.Audio(this.listener);
        this.applyOptions(sound, name, options);
        if (!options.loop && !options.delay && !this.claim(name, sound, options.maxVoices)) return null; // scheduled sounds skip the flam check
        sound.play(options.delay || 0);
        return sound;
    }

    positional(options) {
        const sound = new THREE.PositionalAudio(this.listener);
        sound.panner.panningModel = 'equalpower';
        sound.setRefDistance(options.refDistance || 10);
        sound.setRolloffFactor(options.rolloff || 1);
        sound.setMaxDistance(options.maxDistance || 100);
        return sound;
    }

    playSpatial(name, position, options = {}) {
        if (this.isMuted || !this.sounds[name] || !position) return null;
        const sound = this.positional(options);
        this.applyOptions(sound, name, options);
        if (!options.loop && !options.delay && !this.claim(name, sound, options.maxVoices)) return null; // scheduled sounds skip the flam check

        // A throwaway holder at the position, removed when the sound ends.
        const tempObj = new THREE.Object3D();
        tempObj.position.copy(position);
        let scene = this.scene || this.camera.parent;
        if (!scene) { scene = this.camera; while (scene.parent) scene = scene.parent; }
        scene.add(tempObj);
        tempObj.add(sound);
        tempObj.updateMatrixWorld(true);
        sound.play(options.delay || 0);
        sound.onEnded = () => {
            sound.isPlaying = false;
            tempObj.remove(sound);
            if (tempObj.parent) tempObj.parent.remove(tempObj);
        };
        return sound;
    }

    /**
     * Play spatial audio attached to a THREE.Object3D: it follows the object.
     * Returns the sound (call .stop() to stop a loop).
     */
    playSpatialAttached(name, object3D, options = {}) {
        if (this.isMuted || !this.sounds[name] || !object3D) return null;
        const sound = this.positional(options);
        this.applyOptions(sound, name, options);
        if (!options.loop && !options.delay && !this.claim(name, sound, options.maxVoices)) return null; // scheduled sounds skip the flam check
        object3D.add(sound);
        sound.play();
        sound.userData = { attachedTo: object3D };
        sound.onEnded = () => {
            sound.isPlaying = false;
            if (object3D) object3D.remove(sound);
        };
        return sound;
    }

    // The slider sets the listener's master gain, and nothing else.
    setMasterVolume(v) {
        this.masterVolume = THREE.MathUtils.clamp(v, 0, 1);
        this.listener.setMasterVolume(this.isMuted ? 0 : this.masterVolume * 2);
    }

    toggleMute() {
        this.isMuted = !this.isMuted;
        this.listener.setMasterVolume(this.isMuted ? 0 : this.masterVolume * 2);
        return this.isMuted;
    }
}
