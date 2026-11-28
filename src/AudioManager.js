import * as THREE from 'three/webgpu';

export class AudioManager {
    constructor(camera, scene) {
        this.camera = camera;
        this.scene = scene;
        this.listener = new THREE.AudioListener();
        this.camera.add(this.listener);

        this.sounds = {};
        this.masterVolume = 0.5;
        this.isMuted = false;

        // Sound manifest
        this.manifest = {
            // Frog
            'hop': '/soundfx/Small Hop.mp3',
            'grunt1': '/soundfx/froggrunt-01.mp3',
            'grunt2': '/soundfx/froggrunt-02.mp3',
            'land': '/soundfx/landground.mp3',
            'splash': '/soundfx/watersplash.wav',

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

            // Items
            'ball_kick1': '/soundfx/ballkick-01.mp3',
            'ball_kick2': '/soundfx/ballkick-02.mp3',
            'ball_drop': '/soundfx/balldrop.mp3',
            'ball_swoosh': '/soundfx/ballswoosh.mp3',
            'scooter_mount': '/soundfx/mountscooter.wav',
            'scooter_engine': '/soundfx/scooterengine.mp3',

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

            // Ambiance
            'ambiance': '/soundfx/ambienceforest.wav'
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

    play(name, options = {}) {
        if (this.isMuted || !this.sounds[name]) return null;

        const sound = new THREE.Audio(this.listener);
        sound.setBuffer(this.sounds[name]);

        const volume = (options.volume !== undefined ? options.volume : 1.0) * this.masterVolume;
        sound.setVolume(volume);

        if (options.loop) sound.setLoop(true);

        // Pitch randomization
        if (options.randomizePitch !== false) {
            const pitch = 0.9 + Math.random() * 0.2; // 0.9 to 1.1
            sound.playbackRate = pitch;
        }

        sound.play();
        return sound;
    }

    playSpatial(name, position, options = {}) {
        if (this.isMuted || !this.sounds[name]) return null;

        const sound = new THREE.PositionalAudio(this.listener);
        sound.setBuffer(this.sounds[name]);

        const volume = (options.volume !== undefined ? options.volume : 1.0) * this.masterVolume;
        sound.setVolume(volume);

        const refDistance = options.refDistance || 10;
        sound.setRefDistance(refDistance);

        if (options.loop) sound.setLoop(true);

        if (options.randomizePitch !== false) {
            const pitch = 0.9 + Math.random() * 0.2;
            sound.playbackRate = pitch;
        }

        // Create a temporary object to hold the sound at the position
        const tempObj = new THREE.Object3D();
        tempObj.position.copy(position);

        // Add to scene (use provided scene, or camera parent, or scene the camera is in)
        const scene = this.scene || this.camera.parent;
        if (scene) {
            scene.add(tempObj);
        } else {
            // Last resort: find the root scene manually if parents aren't helpful
            let current = this.camera;
            while (current.parent) current = current.parent;
            current.add(tempObj);
        }

        tempObj.add(sound);
        sound.play();

        sound.onEnded = () => {
            tempObj.remove(sound);
            if (tempObj.parent) tempObj.parent.remove(tempObj);
        };

        return sound;
    }

    /**
     * Play spatial audio attached to a THREE.Object3D.
     * The sound will follow the object as it moves.
     * @param {string} name - Sound name from manifest
     * @param {THREE.Object3D} object3D - The object to attach the sound to
     * @param {Object} options - { volume, refDistance, loop, randomizePitch }
     * @returns {THREE.PositionalAudio} The sound object (call .stop() to stop)
     */
    playSpatialAttached(name, object3D, options = {}) {
        if (this.isMuted || !this.sounds[name] || !object3D) return null;

        const sound = new THREE.PositionalAudio(this.listener);
        sound.setBuffer(this.sounds[name]);

        const volume = (options.volume !== undefined ? options.volume : 1.0) * this.masterVolume;
        sound.setVolume(volume);

        const refDistance = options.refDistance || 10;
        sound.setRefDistance(refDistance);
        sound.setRolloffFactor(options.rolloff || 1);
        sound.setMaxDistance(options.maxDistance || 100);

        if (options.loop) sound.setLoop(true);

        if (options.randomizePitch !== false && !options.loop) {
            const pitch = 0.9 + Math.random() * 0.2;
            sound.playbackRate = pitch;
        }

        // Attach directly to the object - it will follow automatically!
        object3D.add(sound);
        sound.play();

        // Store reference for cleanup
        sound.userData = { attachedTo: object3D };

        sound.onEnded = () => {
            if (object3D) object3D.remove(sound);
        };

        return sound;
    }

    setMasterVolume(v) {
        this.masterVolume = THREE.MathUtils.clamp(v, 0, 1);
        this.listener.setMasterVolume(this.isMuted ? 0 : this.masterVolume);
    }

    toggleMute() {
        this.isMuted = !this.isMuted;
        this.listener.setMasterVolume(this.isMuted ? 0 : this.masterVolume);
        return this.isMuted;
    }
}
