import * as THREE from 'three/webgpu';
import { WebGPURenderer, PostProcessing } from 'three/webgpu';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three-stdlib';
import * as CANNON from 'cannon-es';
import { Physics } from './Physics.js';
import { Frog } from './Frog.js';
import { Ball } from './Ball.js';
import { inGarageZone } from './Garage.js';
import { Scooter } from './Scooter.js';
import { createWaterMaterial } from './WaterMaterial.js';
import { modelOutline } from './ModelOutline.js';
import {
    pass,
    saturation,
    viewportSafeUV,
    color,
    float,
    mix,
    smoothstep,
    distance,
    vec2,
    vec3,
    add,
    mul,
    sub,
    fract,
    sin,
    clamp,
    time,
    dot,
    uniform
} from 'three/tsl';
import { normalWorld, positionWorld, materialColor, screenUV, vec4 } from 'three/tsl';
import { floor, screenSize } from 'three/tsl';
// WebGPU Post-Processing Effects (from three.js addons)
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { dotScreen } from 'three/addons/tsl/display/DotScreenNode.js';
import { rgbShift } from 'three/addons/tsl/display/RGBShiftNode.js';
import { sobel } from 'three/addons/tsl/display/SobelOperatorNode.js';
import { Config } from './Config.js';
import { ParticleSystem } from './ParticleSystem.js';
import {EnvironmentCycle} from './EnvironmentCycle.js';
import { Soundscape } from './Soundscape.js';
import { Flood } from './Flood.js';
import { Market } from './Market.js';
import { Waypoint } from './MapView.js';
import { LrtTrain } from './Elevated.js';
import { heightAt, LAND } from './Countryside.js';
import { groundY, waterSurfaceAt } from './CityTerrain.js';
import { InstanceIndex } from './InstanceIndex.js';
import { HelmetThrows } from './HelmetThrow.js';
import { NightRoads } from './NightRoads.js';
import { Speedometer } from './Speedometer.js';
import { Battery } from './Battery.js';
import { Gps } from './Gps.js';
import { Sidecar } from './Sidecar.js';
const FPV_MIN = 1, FPV_AT = 2.4; // scroll in past the normal limit: first person below 2.4 m
import { Wildlife } from './Wildlife.js';
import { RouteTraffic } from './RouteTraffic.js';
import { CemeteryNight } from './CemeteryNight.js';
import { AudioManager } from './AudioManager.js';
import { CityGenerator, CITY, CHUNK } from './CityGenerator.js';
// Small things vanish sooner than buildings (a fraction of the draw distance):
// trims, window frames, road markings, poles and bushes are a few pixels far away.
const DETAIL_REACH = { trim: .7, detail: .75, flat: .65, cyl: .85, cone: .9, ball: .9 };

export class World {
    constructor() {
        this.container = document.getElementById('canvas-container');

        // SCENE
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xbfe6ff);
        this.scene.backgroundNode = mix(color(0xbfe6ff), color(0x2f8de8), screenUV.y);
        this.scene.fog = new THREE.Fog(0xbfe6ff, Config.fogNear, Config.fogFar);

        // CAMERA
        this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1600);
        this.camera.position.set(0, 15, 15);
        this.camera.lookAt(0, 0, 0);

        // Camera orbit state
        this.cameraOrbitAngle = Config.cameraOrbitAngle;
        this.cameraPitchAngle = Config.cameraPitchAngle;
        this.cameraDistance = Config.cameraDistance;

        // Screen shake state
        this.shakeIntensity = 0;
        this.shakeTimer = 0;
        this.shakeOffset = new THREE.Vector3();

        // Tongue mechanics - grapple hooks
        this.grappleHooks = [];

        // Tongue cursor indicator
        this.tongueCursorIndicator = null;
        this.createTongueCursorIndicator();

        // RENDERER - Deferred to async init() for WebGPU
        this.renderer = null;
        this.rendererReady = false;

        // LABEL RENDERER (Chat bubbles, damage toasts, health bars)
        this.labelRenderer = new CSS2DRenderer();
        this.labelRenderer.setSize(window.innerWidth, window.innerHeight);
        this.labelRenderer.domElement.style.position = 'absolute';
        this.labelRenderer.domElement.style.top = '0px';
        this.labelRenderer.domElement.style.left = '0px';
        this.labelRenderer.domElement.style.pointerEvents = 'none'; // Click through
        this.container.appendChild(this.labelRenderer.domElement);

        // LIGHTS
        const ambientLight = new THREE.AmbientLight(0xffffff, Config.ambientIntensity);
        this.scene.add(ambientLight);
        this.ambientLight = ambientLight;

        // Hemisphere Light for natural sky/ground contrast
        const hemiLight = new THREE.HemisphereLight(Config.hemiSkyColor, Config.hemiGroundColor, Config.hemiIntensity);
        this.scene.add(hemiLight);
        this.hemiLight = hemiLight;

        // Main Directional Light (Sun)
        const dirLight = new THREE.DirectionalLight(0xffffff, Config.sunIntensity);
        dirLight.color.setHex(0xffe8c4);
        dirLight.position.set(20, 30, 10);
        this.dirLight = dirLight;

        // Shadow settings from Config
        dirLight.castShadow = Config.shadowEnabled;
        dirLight.shadow.mapSize.width = Config.shadowMapSize;
        dirLight.shadow.mapSize.height = Config.shadowMapSize;
        dirLight.shadow.camera.near = Config.shadowCameraNear;
        dirLight.shadow.camera.far = Config.shadowCameraFar;
        dirLight.shadow.camera.left = -Config.shadowCameraSize;
        dirLight.shadow.camera.right = Config.shadowCameraSize;
        dirLight.shadow.camera.top = Config.shadowCameraSize;
        dirLight.shadow.camera.bottom = -Config.shadowCameraSize;
        dirLight.shadow.bias = Config.shadowBias;
        dirLight.shadow.normalBias = Config.shadowNormalBias;
        dirLight.shadow.radius = Config.shadowRadius;
        dirLight.shadow.blurSamples = Config.shadowBlurSamples;

        this.scene.add(dirLight);
        this.scene.add(dirLight.target);
        this.environment=new EnvironmentCycle(this);

        // PHYSICS
        this.physics = new Physics();

        // LOADING MANAGER
        this.loadingManager = new THREE.LoadingManager();
        this.setupLoadingManager();

        // Pass manager to entity loaders
        Frog.setLoaderManager(this.loadingManager);
        Scooter.setLoaderManager(this.loadingManager);
        Ball.setLoaderManager(this.loadingManager);

        // COLLISION GROUPS
        this.terrainMeshes = []; // For scooter alignment & dust
        this.wallMeshes = [];    // For camera occlusion
        this.waterMeshes = [];   // For water detection


        // ENTITIES
        this.frogs = {}; // Map socketId -> Frog
        this.localFrog = null;
        this.isBallAuthority = false; // Whether this client controls ball physics sync

        // SCOOTERS
        this.scooters = [];
        this.scooterSpawnZones = []; // Positions where scooters can spawn
        this.playerHasScooter = {}; // Track which players have spawned scooters

        // WATER / DIVING
        this.waterLevel = null; // Will be set when water mesh is detected


        // RESIZE
        window.addEventListener('resize', () => this.onWindowResize());

        // RAYCASTER (For eye looking)
        this.raycaster = new THREE.Raycaster();
        this.mousePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // Ground plane

        // FPS Tracking
        this.fpsCounter = document.getElementById('fps-counter');
        this.frameCount = 0;
        this.lastFpsUpdate = performance.now();


        // WATER ANIMATION
        // WATER UNIFORMS (TSL) - For real-time pattern adjustments
        this.waterUniforms = {
            color: uniform(new THREE.Color(Config.waterColor)),
            opacity: uniform(Config.waterOpacity),
            scale: uniform(Config.waterScale),
            frequency1: uniform(Config.waterFrequency1),
            frequency2: uniform(Config.waterFrequency2),
            frequency3: uniform(Config.waterFrequency3),
            speed1: uniform(Config.waterSpeed1),
            speed2: uniform(Config.waterSpeed2),
            speed3: uniform(Config.waterSpeed3),
            distortion: uniform(Config.waterDistortion),
            shimmerIntensity: uniform(Config.waterShimmerIntensity),
            shimmerThreshold: uniform(Config.waterShimmerThreshold),
            shimmerSoftness: uniform(Config.waterShimmerSoftness),
            foamIntensity: uniform(Config.waterFoamIntensity),
            foamRange: uniform(Config.waterFoamRange),
            roughness: uniform(Config.waterRoughness),
            metalness: uniform(Config.waterMetalness),
            waveStrength: uniform(Config.waterWaveStrength),
            reflectionStrength: uniform(Config.waterReflectionStrength)
        };

        // Initialize Particle System for VFX
        this.particles = new ParticleSystem(this.scene);

        // LOAD LEVEL (needs water uniforms, scooter lists and particles above)
        this.loadLevel();

        // Initialize Soccer Ball - spawn from sky in a random area
        const spawnX = (Math.random() - 0.5) * Config.ballSpawnRangeX * 2;
        const spawnZ = (Math.random() - 0.5) * Config.ballSpawnRangeZ * 2;
        this.ball = new Ball(this.physics, this.scene, { x: spawnX, y: Config.ballSpawnHeight, z: spawnZ });

        // AUDIO MANAGER
        this.audio = new AudioManager(this.camera, this.scene);
        this.soundscape = new Soundscape(this);
        this.flood = new Flood(this);
        this.helmets = new HelmetThrows(this);
        this.nightRoads = new NightRoads(this);
        this.speedo = new Speedometer(this);
        this.battery = new Battery(this);
        this.gps = new Gps(this);
        this.sidecar = new Sidecar(this);
        this.market = new Market(this);
        this.waypointMarker = new Waypoint(this);
        this.lrt = new LrtTrain(this);
        this.wildlife = new Wildlife(this);
        this.routeTraffic = new RouteTraffic(this);
        this.cemeteryNight = new CemeteryNight(this);
        this.ball.audio = this.audio;
    }

    /**
     * Async initialization for WebGPU renderer.
     * MUST be called and awaited before the game loop starts.
     */
    async init() {
        console.log('🚀 Initializing WebGPU Renderer...');

        if (!navigator.gpu) {
            throw new Error('WebGPU is not supported. Use Chrome 113+, Edge 113+, Firefox 141+, or Safari 26+.');
        }

        // Create and init WebGPU Renderer
        // ?gputime=1: GPU timestamp queries (renderer.info.render.timestamp) for profiling.
        const gpuTime = typeof location !== 'undefined' && new URLSearchParams(location.search).has('gputime');
        this.renderer = new WebGPURenderer({ antialias: false, trackTimestamp: gpuTime });
        await this.renderer.init();

        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, Config.maxPixelRatio));
        this.renderer.toneMapping = THREE.NeutralToneMapping; // keeps toon colours saturated
        this.renderer.toneMappingExposure = Config.renderExposure;

        // Enable Shadow Maps for WebGPU
        this.renderer.shadowMap.enabled = Config.shadowEnabled;
        this.renderer.shadowMap.type = THREE.PCFShadowMap; // crisp cel-shadow edges

        this.container.appendChild(this.renderer.domElement);

        this.rendererReady = true;
        console.log('✅ WebGPU Renderer ready with shadows!');

        // Setup TSL Post-Processing
        this.setupPostProcessing();

        return this;
    }

    setupPostProcessing() {
        if (!this.renderer) return;

        // First call: Build the shader graph with uniform nodes
        if (!this.postProcessing) {
            this.postProcessing = new PostProcessing(this.renderer);

            // Create all uniforms for real-time control
this.ppUniforms = {
                // Bloom
                bloomStrength: uniform(Config.bloomIntensity ?? 1.0),
                bloomThreshold: uniform(Config.bloomThreshold ?? 0.5),
                bloomEnabled: uniform(Config.bloomEnabled ? 1.0 : 0.0),
                // Chromatic Aberration
                chromaStrength: uniform(Config.chromaticIntensity ?? 0.005),
                chromaEnabled: uniform(Config.chromaticEnabled ? 1.0 : 0.0),
                // Film Grain
                grainStrength: uniform(Config.grainIntensity ?? 0.1),
                grainEnabled: uniform(Config.grainEnabled ? 1.0 : 0.0),
                // Vignette
                vignetteOffset: uniform(Config.vignetteOffset ?? 0.5),
                vignetteDarkness: uniform(Config.vignetteDarkness ?? 1.2),
                vignetteEnabled: uniform(Config.vignetteEnabled ? 1.0 : 0.0),
                // Color Grading
                saturationVal: uniform(Config.shaderSaturation ?? 1.0),
                brightness: uniform(Config.shaderBrightness ?? 0.0),
                contrast: uniform(Config.shaderContrast ?? 1.0),
                tintR: uniform(Config.shaderTintR ?? 1.0),
                tintG: uniform(Config.shaderTintG ?? 1.0),
                tintB: uniform(Config.shaderTintB ?? 1.0),
                temperature: uniform(Config.shaderTemperature ?? 0.0),
                gamma: uniform(Config.shaderGamma),
                splitTone: uniform(Config.shaderSplitTone),
                chromaRadial: uniform(Config.chromaticRadial ? 1 : 0),
                grainSpeed: uniform(Config.grainSpeed),
                grainSize: uniform(Config.grainSize),
                gtaoIntensity: uniform(Config.gtaoIntensity),
                // New Effects
                fxaaEnabled: uniform(Config.fxaaEnabled ? 1.0 : 0.0),
                dofEnabled: uniform(Config.dofEnabled ? 1.0 : 0.0),
                dofFocus: uniform(Config.dofFocus !== undefined ? Config.dofFocus : 500),
                dofAperture: uniform(Config.dofAperture !== undefined ? Config.dofAperture : 200),
                dofMaxBlur: uniform(Config.dofMaxBlur !== undefined ? Config.dofMaxBlur : 10),
                gtaoEnabled: uniform(Config.gtaoEnabled ? 1.0 : 0.0),
                sepiaEnabled: uniform(Config.sepiaEnabled ? 1.0 : 0.0),
                sepiaIntensity: uniform(Config.sepiaIntensity ?? 1.0),
                rgbShiftEnabled: uniform(Config.rgbShiftEnabled ? 1.0 : 0.0),
                rgbShiftAmount: uniform(Config.rgbShiftAmount ?? 0.005),
                dotScreenEnabled: uniform(Config.dotScreenEnabled ? 1.0 : 0.0),
                dotScreenScale: uniform(Config.dotScreenScale ?? 1.0),
                sobelEnabled: uniform(Config.sobelEnabled ? 1.0 : 0.0),
                outlineEnabled: uniform(Config.outlineEnabled ? 1.0 : 0.0),
                outlineIntensity: uniform(Config.outlineIntensity),
                outlineWidth: uniform(Config.outlineWidth * this.renderer.getPixelRatio()),
                outlineColor: uniform(new THREE.Color(Config.outlineColor)),
                outlineDepthGap: uniform(Config.outlineDepthGap),
                outlineDistanceScale: uniform(Config.outlineDistanceScale),
                outlineSoftness: uniform(Config.outlineSoftness),
                outlineSlopeRejection: uniform(Config.outlineSlopeRejection),
                fogNear: uniform(220), fogFar: uniform(1100) // follow scene.fog (see updateChunkVisibility)
            };

            this.scenePass = pass(this.scene, this.camera);
            this.postProcessing.outputNode = this.buildPostGraph();
            this.postEffectsKey = this.postEffectsSignature();
            console.log('📺 Post-Processing initialized!');
        }
        // Note: GUI controls now update uniforms directly via world.ppUniforms
    }

    // Which optional effects are on. Disabled effects are left out of the
    // shader graph entirely: a mix() with a 0 uniform still renders the
    // effect's extra full-screen passes (DOF, bloom mips, halftone, etc.).
    postEffectsSignature() {
        return ['dofEnabled', 'chromaticEnabled', 'bloomEnabled', 'vignetteEnabled', 'sepiaEnabled', 'grainEnabled',
            'dotScreenEnabled', 'rgbShiftEnabled', 'sobelEnabled', 'fxaaEnabled']
            .map(key => Config[key] ? 1 : 0).join('');
    }

    refreshPostEffects() {
        if (!this.postProcessing) return;
        const key = this.postEffectsSignature();
        if (key === this.postEffectsKey) return;
        this.postEffectsKey = key;
        for (const node of [this.dofPass, this.bloomPass, this.dotPass, this.rgbPass]) node?.dispose?.();
        this.dofPass = this.bloomPass = this.dotPass = this.rgbPass = null;
        this.postProcessing.outputNode = this.buildPostGraph();
        this.postProcessing.needsUpdate = true;
    }

    buildPostGraph() {
        const u = this.ppUniforms, C = Config;
        const scenePassColor = this.scenePass.getTextureNode();
        const depth = this.scenePass.getTextureNode('depth');
        let postFX = scenePassColor;

        if (C.dofEnabled) {
            this.dofPass = dof(postFX, this.scenePass.getViewZNode(), u.dofFocus, u.dofAperture, u.dofMaxBlur);
            postFX = this.dofPass;
        }
        if (C.chromaticEnabled) {
            const chromaOffset = mix(vec2(1, 0), screenUV.sub(.5).mul(2), u.chromaRadial).mul(u.chromaStrength);
            const chromaColor = vec4(scenePassColor.sample(screenUV.add(chromaOffset).clamp(0, 1)).r,
                scenePassColor.g, scenePassColor.sample(screenUV.sub(chromaOffset).clamp(0, 1)).b, scenePassColor.a);
            postFX = vec4(postFX.rgb.add(chromaColor.rgb.sub(scenePassColor.rgb)), postFX.a);
        }
        if (C.bloomEnabled) {
            this.bloomPass = bloom(scenePassColor, u.bloomStrength, C.bloomRadius, u.bloomThreshold);
            postFX = add(postFX, this.bloomPass);
        }
        if (C.vignetteEnabled) {
            const dist = distance(viewportSafeUV(), vec2(0.5));
            const vignetteAmt = smoothstep(u.vignetteOffset, u.vignetteDarkness.max(u.vignetteOffset.add(.001)), dist);
            postFX = mix(postFX, color(0x000000), vignetteAmt);
        }

        // Colour grading (always on, cheap per-pixel maths).
        postFX = saturation(postFX, u.saturationVal);
        postFX = add(postFX, u.brightness);
        postFX = add(mul(sub(postFX, float(0.18)), u.contrast), float(0.18));
        postFX = mul(postFX, vec3(u.tintR, u.tintG, u.tintB));
        postFX = add(postFX, vec3(mul(u.temperature, float(0.1)), float(0.0), mul(u.temperature, float(-0.1))));
        const luminance = postFX.rgb.dot(vec3(0.2126, 0.7152, 0.0722));
        const lightWeight = smoothstep(float(0.12), float(0.85), luminance);
        const grade = mix(vec3(0.93, 0.985, 1.035), vec3(1.035, 1.01, 0.955), lightWeight);
        postFX = vec4(postFX.rgb.mul(mix(vec3(1), grade, u.splitTone)).max(vec3(0.0)).pow(float(1).div(u.gamma.max(.1))), postFX.a);

        if (C.sepiaEnabled) {
            const sepiaColor = vec3(postFX.rgb.dot(vec3(.393, .769, .189)),
                postFX.rgb.dot(vec3(.349, .686, .168)), postFX.rgb.dot(vec3(.272, .534, .131)));
            postFX = vec4(mix(postFX.rgb, sepiaColor, u.sepiaIntensity), postFX.a);
        }
        if (C.grainEnabled) {
            const grainUV = floor(screenUV.mul(screenSize).div(u.grainSize.max(.5)));
            const noise = fract(sin(grainUV.dot(vec2(12.9898, 78.233)).add(floor(time.mul(u.grainSpeed)).mul(37.719))).mul(43758.5453)).sub(.5);
            postFX = vec4(postFX.rgb.add(noise.mul(u.grainStrength)).max(vec3(0)), postFX.a);
        }
        if (C.dotScreenEnabled) {
            this.dotPass = dotScreen(postFX);
            this.dotPass.scale.value = C.dotScreenScale ?? 1.0;
            this.dotPass.angle.value = C.dotScreenAngle;
            postFX = this.dotPass;
        }
        if (C.rgbShiftEnabled) {
            this.rgbPass = rgbShift(postFX);
            this.rgbPass.amount.value = C.rgbShiftAmount ?? 0.005;
            this.rgbPass.angle.value = C.rgbShiftAngle;
            postFX = this.rgbPass;
        }
        if (C.sobelEnabled) postFX = sobel(postFX);
        // Ink contour (no extra pass; its own uniform toggles it) before FXAA.
        postFX = modelOutline(postFX, depth, this.camera, {
            enabled: u.outlineEnabled, intensity: u.outlineIntensity, width: u.outlineWidth,
            color: u.outlineColor, depthGap: u.outlineDepthGap, distanceScale: u.outlineDistanceScale,
            softness: u.outlineSoftness, slopeRejection: u.outlineSlopeRejection, fogNear: u.fogNear, fogFar: u.fogFar
        });
        if (C.fxaaEnabled) postFX = fxaa(postFX);
        this.baseOutput = postFX;
        return postFX;
    }

    setupLoadingManager() {
        const loadingBar = document.getElementById('loading-bar');
        const loadingStatus = document.getElementById('loading-status');
        const loadingScreen = document.getElementById('loading-screen');

        this.loadingManager.onProgress = (url, itemsLoaded, itemsTotal) => {
            const progress = (itemsLoaded / itemsTotal) * 100;
            if (loadingBar) loadingBar.style.width = progress + '%';

            // Helpful status messages based on what's loading
            if (url.includes('scooter.glb')) {
                if (loadingStatus) loadingStatus.textContent = 'Polishing Scooters...';
            } else if (url.includes('frog_ready')) {
                if (loadingStatus) loadingStatus.textContent = 'Waking up Frogs...';
            } else {
                if (loadingStatus) loadingStatus.textContent = `Gathering assets... (${itemsLoaded}/${itemsTotal})`;
            }
        };

        // The screen stays up until the model files are in AND the GPU has
        // built the city's shaders (warmUpGPU), or 25 s at the most.
        this.warmedUp = new Promise(res => { this._warmed = res; });
        this.loadingManager.onLoad = async () => {
            console.log('Loading complete!');
            if (loadingStatus) loadingStatus.textContent = 'Painting the city...';
            await Promise.race([this.warmedUp, new Promise(res => setTimeout(res, 25000))]);

            setTimeout(() => {
                if (loadingScreen) {
                    loadingScreen.classList.add('fade-out');
                    // Completely remove after transition
                    setTimeout(() => {
                        loadingScreen.style.display = 'none';
                        const loginModal = document.getElementById('login-modal');
                        // ONLY show login modal if user hasn't started the game yet
                        if (loginModal && document.body.classList.contains('spectator-mode')) {
                            loginModal.style.display = 'flex';
                        }
                    }, 800);
                }
            }, 500);
        };

        this.loadingManager.onError = (url) => {
            console.error('Error loading: ' + url);
            if (loadingStatus) loadingStatus.textContent = 'Error loading assets. Please refresh.';
        };
    }

    getShadowMapType(type) {
        switch (type) {
            case 'Basic':
                return THREE.BasicShadowMap;
            case 'PCF':
                return THREE.PCFShadowMap;
            case 'PCFSoft':
                return THREE.PCFSoftShadowMap;
            case 'VSM':
                return THREE.VSMShadowMap;
            default:
                return THREE.PCFSoftShadowMap;
        }
    }


    setupWaterMaterial(mesh) {
        // Enhanced translucent blue water with subtle shimmer using TSL
        const waterMaterial = createWaterMaterial(this.waterUniforms);

        mesh.material = waterMaterial;
        mesh.renderOrder = 1;

        mesh.castShadow = false;
        mesh.receiveShadow = false;

        // Store the water level for diving detection
        mesh.updateMatrixWorld();
        const worldPos = new THREE.Vector3();
        mesh.getWorldPosition(worldPos);
        this.waterLevel = worldPos.y;
        console.log(`[WATER] Water surface detected at Y = ${this.waterLevel} (Basic Material)`);
    }

    loadLevel() {

        // PRELOAD ALL ENTITY MODELS during loading screen
        // These will be cached by their respective classes for instant cloning later
        Frog.loader.setMeshoptDecoder(MeshoptDecoder);
        Frog.loader.load('/models/frog.glb', (gltf) => {
            if (!gltf) return;
            const model = gltf.scene;
            if (!model) return;
            model.scale.set(0.5, 0.5, 0.5);
            model.position.y = -0.6;
            model.rotation.y = Math.PI;
            Frog.modelGeometry = model.clone();
            console.log('🐸 Frog model preloaded');
        });
        Frog.loader.load('/models/frog_draw.glb', (gltf) => {
            if (!gltf) return;
            const model = gltf.scene;
            if (!model) return;
            model.scale.set(0.5, 0.5, 0.5);
            model.position.y = -0.6;
            model.rotation.y = Math.PI;
            Frog.drawingModelGeometry = model.clone();
            console.log('🎨 Frog drawing model preloaded');
        });
        Scooter.loader.setMeshoptDecoder(MeshoptDecoder);
        Scooter.loader.load('/models/scooter.glb', (gltf) => {
            if (!gltf || !gltf.scene) return;
            Scooter.modelCache = gltf.scene.clone();
            console.log('🛴 Scooter model preloaded');
            // No random scooters any more: every frog has their own (see ensureMyScooter).
        });
        Ball.loader.setMeshoptDecoder(MeshoptDecoder);
        Ball.loader.load('/models/ball.glb', (gltf) => {
            if (!gltf || !gltf.scene) return;
            Ball.modelCache = gltf.scene.clone();
            console.log('⚽ Ball model preloaded');
        });

        this.buildCity();
    }

    buildCity() {
        const started = performance.now();
        this.city = new CityGenerator(this).build();
        this.terrainMeshes.push(...this.city.groundMeshes, ...this.city.solidMeshes);
        this.wallMeshes = [];
        this.cameraBlockers = this.city.solidMeshes;
        this.swingAnchors = [...this.city.solidMeshes, ...this.city.canopyMeshes];
        // A grid over their instances: the tongue's anchor search only tests what's near (InstanceIndex.js).
        this.anchorIndex = new InstanceIndex(this.swingAnchors);
        this.anchorExtras = this.swingAnchors.filter(m => !m.isInstancedMesh);
        this.setupWaterMaterial(this.city.water);
        this.waterMeshes.push(this.city.water);
        this.city.updateStreaming([new THREE.Vector3(0, 0, 0)]);
        this._raycastTargets = null;
        console.log(`City built in ${Math.round(performance.now() - started)} ms: ${this.city.houses.length} homes, ${this.city.restaurants.length} restaurants, ${this.city.shops.length} shops`);
    }

    getSpawnPoint() {
        const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 6;
        return { x: Math.cos(a) * r, y: 4, z: Math.sin(a) * r };
    }

    spawnGrappleHooks() {
        // Create several grapple points around the map
        const hookPositions = [
            { x: -10, y: 8, z: -10 },
            { x: 10, y: 10, z: -10 },
            { x: -10, y: 7, z: 10 },
            { x: 10, y: 9, z: 10 },
            { x: 0, y: 12, z: 0 },
            { x: -15, y: 6, z: 0 },
            { x: 15, y: 6, z: 0 },
            { x: 0, y: 8, z: -15 },
            { x: 0, y: 8, z: 15 },
        ];

        hookPositions.forEach(pos => {
            // Create hook visual
            const hookGeometry = new THREE.SphereGeometry(0.3, 8, 8);
            const hookMaterial = new THREE.MeshBasicMaterial({
                color: 0xffd700
            });
            const hook = new THREE.Mesh(hookGeometry, hookMaterial);
            hook.position.set(pos.x, pos.y, pos.z);
            hook.castShadow = false;

            // Add a hanging rope visual
            const ropeGeometry = new THREE.CylinderGeometry(0.03, 0.03, 2, 8);
            const ropeMaterial = new THREE.MeshBasicMaterial({ color: 0x8b4513 });
            const rope = new THREE.Mesh(ropeGeometry, ropeMaterial);
            rope.position.y = 1;
            hook.add(rope);

            this.scene.add(hook);
            this.grappleHooks.push(hook);
        });


    }

    createTongueCursorIndicator() {
        // Create a ring indicator that shows where tongue will hit
        const ringGeometry = new THREE.RingGeometry(0.3, 0.4, 32);
        const ringMaterial = new THREE.MeshBasicMaterial({
            color: Config.tongueColor,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.8,
            depthTest: false // Render on top
        });

        this.tongueCursorIndicator = new THREE.Mesh(ringGeometry, ringMaterial);
        this.tongueCursorIndicator.visible = false;

        // Add a glow effect (inner filled circle)
        const glowGeometry = new THREE.CircleGeometry(0.3, 32);
        const glowMaterial = new THREE.MeshBasicMaterial({
            color: Config.tongueColor,
            transparent: true,
            opacity: 0.3,
            depthTest: false
        });
        const glow = new THREE.Mesh(glowGeometry, glowMaterial);
        this.tongueCursorIndicator.add(glow);

        this.scene.add(this.tongueCursorIndicator);
    }

    updateTongueCursorIndicator(input) {
        const indicator = this.tongueCursorIndicator;
        const frog = this.localFrog;
        // Only the tongue item shows its target marker.
        const usingTongue = (this.hotbar?.itemId ?? 'tongue') === 'tongue';
        // Show where the tongue will really go: a frog/ball/scooter under the
        // reticle, otherwise the web-swing anchor it would pick.
        let target = null;
        if (usingTongue && indicator && frog?.tongue.state === 'idle' && !frog.isRidingScooter && input) {
            const direct = frog.selectTongueTarget(this, input, this.camera, 0);
            if (direct && ['frog', 'ball', 'scooter'].includes(direct.type)) target = direct;
            else {
                // The anchor fan is costlier: refresh it every other check.
                if ((this._anchorTick = (this._anchorTick || 0) + 1) % 2 === 1 || this._anchorTarget === undefined) {
                    const point = frog.findSwingAnchor(this, input, this.camera);
                    this._anchorTarget = point ? { type: 'swing', point } : null;
                }
                target = this._anchorTarget;
            }
        } else this._anchorTarget = undefined;
        input?.reticle?.classList.toggle('target-ready', !!target);
        if (!indicator) return;
        indicator.visible = !!target;
        if (!target) return;
        indicator.position.copy(target.point);
        if (target.normal) {
            indicator.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), target.normal);
            indicator.position.addScaledVector(target.normal, 0.05);
        } else {
            indicator.quaternion.copy(this.camera.quaternion);
        }
        indicator.material.color.set(target.type === 'swing' || target.type === 'wall' ? Config.tongueColor : '#00ff88');
        // Keep the ring readable at swing distances.
        const dist = this.camera.position.distanceTo(target.point);
        indicator.scale.setScalar(Math.max(1, dist / 12) * (1 + Math.sin(performance.now() * 0.006) * 0.08));
        return;
        indicator.scale.setScalar(1 + Math.sin(performance.now() * 0.006) * 0.08);
    }

    /**
     * Get potential tongue targets currently in the cone
     * Used for visual feedback on the cursor indicator
     */
    getPotentialTongueTargets(customAimDir = null) {
        if (!this.localFrog) return [];

        const mouthPos = this.localFrog.getMouthPosition();
        const forward = customAimDir || this.localFrog.getForwardDirection();
        const maxRange = Config.tongueRange;
        const coneAngleRad = THREE.MathUtils.degToRad(Config.tongueConeAngle);
        const candidates = [];

        // Check frogs
        for (const [id, frog] of Object.entries(this.frogs)) {
            if (id === this.localFrog.id) continue;
            if (frog.isDead) continue;

            const targetPos = frog.mesh.position.clone();
            targetPos.y += 0.3;

            const toTarget = new THREE.Vector3().subVectors(targetPos, mouthPos);
            const distance = toTarget.length();
            if (distance > maxRange) continue;

            const normalizedDir = toTarget.clone().normalize();
            if (normalizedDir.dot(forward) < 0) continue;

            const angle = normalizedDir.angleTo(forward);
            if (angle > coneAngleRad) continue;

            candidates.push({ type: 'frog', point: targetPos, distance, angle });
        }

        // Check grapple hooks
        for (const hook of this.grappleHooks) {
            const toTarget = new THREE.Vector3().subVectors(hook.position, mouthPos);
            const distance = toTarget.length();
            if (distance > maxRange) continue;

            const normalizedDir = toTarget.clone().normalize();
            if (normalizedDir.dot(forward) < 0) continue;

            const angle = normalizedDir.angleTo(forward);
            if (angle > coneAngleRad) continue;

            candidates.push({ type: 'hook', point: hook.position.clone(), distance, angle });
        }

        // Check ball
        if (this.ball && this.ball.mesh) {
            const ballPos = this.ball.mesh.position.clone();
            const toTarget = new THREE.Vector3().subVectors(ballPos, mouthPos);
            const distance = toTarget.length();

            if (distance <= maxRange) {
                const normalizedDir = toTarget.clone().normalize();
                if (normalizedDir.dot(forward) >= 0) {
                    const angle = normalizedDir.angleTo(forward);
                    if (angle <= coneAngleRad) {
                        candidates.push({ type: 'ball', point: ballPos, distance, angle });
                    }
                }
            }
        }

        // Score and sort
        return candidates.map(c => ({
            ...c,
            score: (Config.tongueAngleWeight * (c.angle / coneAngleRad)) +
                (Config.tongueDistanceWeight * (c.distance / maxRange))
        })).sort((a, b) => a.score - b.score);
    }

    /**
     * Phase 7: Debug visualization for tongue targeting
     * Toggle with F3 key
     */
    updateTongueDebug() {
        // Create debug objects on first call
        if (!this.tongueDebugCone) {
            // Create cone mesh for visualization
            const coneRadius = Math.tan(THREE.MathUtils.degToRad(Config.tongueConeAngle)) * Config.tongueRange;
            const coneGeo = new THREE.ConeGeometry(coneRadius, Config.tongueRange, 32, 1, true);
            const coneMat = new THREE.MeshBasicMaterial({
                color: 0x00ff00,
                transparent: true,
                opacity: 0.15,
                wireframe: false,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            this.tongueDebugCone = new THREE.Mesh(coneGeo, coneMat);
            this.tongueDebugCone.visible = false;
            this.scene.add(this.tongueDebugCone);

            // Wireframe overlay
            const wireGeo = new THREE.ConeGeometry(coneRadius, Config.tongueRange, 16, 1, true);
            const wireMat = new THREE.MeshBasicMaterial({
                color: 0x00ff00,
                wireframe: true,
                transparent: true,
                opacity: 0.4
            });
            this.tongueDebugConeWire = new THREE.Mesh(wireGeo, wireMat);
            this.tongueDebugConeWire.visible = false;
            this.scene.add(this.tongueDebugConeWire);

            // Target highlight spheres (pool of 10)
            this.tongueDebugTargets = [];
            for (let i = 0; i < 10; i++) {
                const sphereGeo = new THREE.SphereGeometry(Config.tongueMagnetRadius, 16, 16);
                const sphereMat = new THREE.MeshBasicMaterial({
                    color: 0xffff00,
                    transparent: true,
                    opacity: 0.5,
                    wireframe: true
                });
                const sphere = new THREE.Mesh(sphereGeo, sphereMat);
                sphere.visible = false;
                this.scene.add(sphere);
                this.tongueDebugTargets.push(sphere);
            }
        }

        // Toggle visibility based on config
        if (!Config.tongueDebugEnabled) {
            this.tongueDebugCone.visible = false;
            this.tongueDebugConeWire.visible = false;
            for (const sphere of this.tongueDebugTargets) {
                sphere.visible = false;
            }
            return;
        }

        if (!this.localFrog) return;

        // Position cone at frog mouth, pointing forward
        const mouthPos = this.localFrog.getMouthPosition();
        const forward = this.localFrog.getForwardDirection();

        // Position cone (cone points in -Y by default, need to rotate)
        this.tongueDebugCone.position.copy(mouthPos);
        this.tongueDebugConeWire.position.copy(mouthPos);

        // Offset forward by half the cone height
        const halfHeight = Config.tongueRange / 2;
        this.tongueDebugCone.position.add(forward.clone().multiplyScalar(halfHeight));
        this.tongueDebugConeWire.position.add(forward.clone().multiplyScalar(halfHeight));

        // Rotate cone to point in forward direction
        // Default cone points in -Y, we want it to point in forward direction
        const up = new THREE.Vector3(0, -1, 0);
        const quaternion = new THREE.Quaternion().setFromUnitVectors(up, forward);
        this.tongueDebugCone.quaternion.copy(quaternion);
        this.tongueDebugConeWire.quaternion.copy(quaternion);

        this.tongueDebugCone.visible = true;
        this.tongueDebugConeWire.visible = true;

        // Highlight potential targets
        const targets = this.getPotentialTongueTargets();
        for (let i = 0; i < this.tongueDebugTargets.length; i++) {
            if (i < targets.length) {
                this.tongueDebugTargets[i].position.copy(targets[i].point);
                this.tongueDebugTargets[i].visible = true;
                // Best target is green, others are yellow
                this.tongueDebugTargets[i].material.color.setHex(i === 0 ? 0x00ff00 : 0xffff00);
            } else {
                this.tongueDebugTargets[i].visible = false;
            }
        }
    }

    createPhysicsForMesh(mesh) {
        // Simple approach: Use Trimesh for static world geometry
        const geometry = mesh.geometry;

        // Ensure vertex position data is present
        if (!geometry || !geometry.attributes || !geometry.attributes.position) {
            console.warn(`Skipping physics for mesh "${mesh.name}": no position attributes`);
            return;
        }

        const posAttr = geometry.attributes.position;
        const indexAttr = geometry.index;

        // Skip if no vertices
        if (!posAttr || posAttr.count === 0) {
            console.warn(`Skipping physics for mesh "${mesh.name}": empty vertices`);
            return;
        }

        // Need at least 3 vertices to form a triangle
        if (posAttr.count < 3) {
            console.warn(`Skipping physics for mesh "${mesh.name}": not enough vertices(${posAttr.count})`);
            return;
        }

        // Scale vertices by mesh scale
        const scale = mesh.getWorldScale(new THREE.Vector3());

        // Validate scale - skip if mesh has zero scale
        if (scale.x === 0 || scale.y === 0 || scale.z === 0) {
            console.warn(`Skipping physics for mesh "${mesh.name}": zero scale`);
            return;
        }

        const vertices = [];
        const indices = [];

        for (let i = 0; i < posAttr.count; i++) {
            const x = posAttr.getX(i) * scale.x;
            const y = posAttr.getY(i) * scale.y;
            const z = posAttr.getZ(i) * scale.z;

            // Skip if any vertex contains NaN or Infinity
            if (!isFinite(x) || !isFinite(y) || !isFinite(z)) {
                console.warn(`Skipping physics for mesh "${mesh.name}": invalid vertex at index ${i} `);
                return;
            }

            vertices.push(x, y, z);
        }

        if (indexAttr && indexAttr.count > 0) {
            // Need at least 3 indices to form a triangle
            if (indexAttr.count < 3) {
                console.warn(`Skipping physics for mesh "${mesh.name}": not enough indices(${indexAttr.count})`);
                return;
            }

            for (let i = 0; i < indexAttr.count; i++) {
                const idx = indexAttr.getX(i);
                // Validate index is within bounds
                if (idx < 0 || idx >= posAttr.count) {
                    console.warn(`Skipping physics for mesh "${mesh.name}": index out of bounds at ${i} `);
                    return;
                }
                indices.push(idx);
            }
        } else {
            // Unindexed geometry - make sequential indices
            // Need vertex count to be divisible by 3 for triangles
            if (posAttr.count % 3 !== 0) {
                console.warn(`Skipping physics for mesh "${mesh.name}": vertex count not divisible by 3`);
                return;
            }
            for (let i = 0; i < posAttr.count; i++) {
                indices.push(i);
            }
        }

        // Final validation - need at least one complete triangle
        if (vertices.length < 9 || indices.length < 3) {
            console.warn(`Skipping physics for mesh "${mesh.name}": insufficient data for triangles`);
            return;
        }

        try {
            const shape = new CANNON.Trimesh(vertices, indices);

            // Additional CANNON.js specific validation
            if (!shape.vertices || shape.vertices.length === 0 ||
                !shape.indices || shape.indices.length === 0) {
                console.warn(`Skipping physics for mesh "${mesh.name}": Trimesh creation resulted in empty data`);
                return;
            }

            const body = new CANNON.Body({
                mass: 0,
                material: this.physics.groundMaterial,
                collisionFilterGroup: this.physics.FILTER_TERRAIN
            });
            body.addShape(shape);

            // Position/Rotation
            const pos = mesh.getWorldPosition(new THREE.Vector3());
            const quat = mesh.getWorldQuaternion(new THREE.Quaternion());

            body.position.copy(pos);
            body.quaternion.copy(quat);

            this.physics.world.addBody(body);
        } catch (error) {
            console.error(`Failed to create physics for mesh "${mesh.name}": `, error);
        }
    }

    getMouseIntersection(input) {
        if (!input) return null;

        // Setup raycaster from camera through mouse position
        this.raycaster.setFromCamera(input.mouse, this.camera);

        // Optimized raycasting: Only intersect with terrain and wall meshes
        if (!this._raycastTargets) {
            this._raycastTargets = [...this.terrainMeshes, ...this.wallMeshes];
        }
        const intersects = this.raycaster.intersectObjects(this._raycastTargets, false);

        // Filter to only include valid targets (not tongue, not particles, etc)
        for (const hit of intersects) {
            // Skip invisible objects
            if (!hit.object.visible) continue;

            // --- FIX: Back-shooting bug ---
            // If we hit an object that is currently occluded (faded to 0.2 opacity), SKIP IT.
            // This prevents shooting the tongue at the back of walls that the camera is "looking through".
            if (hit.object.userData && hit.object.userData.targetOpacity !== undefined && hit.object.userData.targetOpacity < 1.0) {
                continue;
            }

            // Skip tongue visuals
            if (hit.object.parent && hit.object.parent.type === 'Line') continue;
            // Skip particles (very small meshes)
            if (hit.object.geometry && hit.object.geometry.type === 'BoxGeometry') {
                const box = hit.object.geometry.boundingBox || hit.object.geometry.computeBoundingBox();
                if (box) {
                    const size = new THREE.Vector3();
                    hit.object.geometry.boundingBox.getSize(size);
                    if (size.x < 0.3 && size.y < 0.3 && size.z < 0.3) continue; // Skip small particles
                }
            }

            // Valid hit!
            return hit.point.clone();
        }

        // Free Aim Fallback: If no geometry hit, use a point far away in the ray direction
        // This allows 'shooting the sky' and aiming anywhere like a gun.
        if (this.localFrog) {
            const target = new THREE.Vector3();
            this.raycaster.ray.at(Config.tongueRange || 15, target);
            return target;
        }

        return null;
    }

    addLocalFrog(id, color, startData) {
        const frog = new Frog(id, color, this.physics, true);
        frog.world = this; // Give access to world for screen shake
        if (startData) {
            frog.body.position.set(startData.x, startData.y, startData.z);
            if (startData.name) frog.setName(startData.name);
            frog.level = startData.level || 1;
            frog.bio = startData.bio || '';
            frog.badges = startData.badges || [];
            frog.userId = startData.userId || null;
        }
        this.scene.add(frog.mesh);
        this.localFrog = frog;
        this.frogs[id] = frog;
        frog.mapId = startData?.mapId || 'city';
        this.mapId = frog.mapId;

        // Give frog access to particle system and audio for VFX
        frog.particles = this.particles;
        frog.audio = this.audio;

        // Punch collision callback
        frog.onPunchHit = (position, direction, radius) => {
            return this.checkPunchCollision(id, position, direction, radius); // Return result
        };

        this.ensureMyScooter(frog);
        return frog;
    }

    // Your own scooter, parked next to you when you join. Its look (paint,
    // food box, stickers, add-ons) comes from your saved garage setup.
    ensureMyScooter(frog) {
        if (this.myScooter || !frog?.body) return;
        const sc = new Scooter('my_scooter', '#2ecc71', this.scene, this.physics);
        sc.particles = this.particles; sc.audio = this.audio; sc.world = this;
        sc.mine = true;
        const p = frog.body.position, a = frog.facingAngle || 0;
        const x = p.x + Math.cos(a) * 2, z = p.z - Math.sin(a) * 2;
        sc.mesh.position.set(x, p.y + .6, z);
        if (sc.body) sc.body.position.set(x, p.y + .6, z);
        sc.applyLook(this.deliveries?.upgrades?._ride);
        this.scooters.push(sc);
        this.myScooter = sc;
    }

    addRemoteFrog(id, data) {
        // Guard: Don't create duplicate if frog already exists
        if (this.frogs[id]) {

            // Update existing frog's data
            const existing = this.frogs[id];
            if (data.name) existing.setName(data.name);
            if (data.color) existing.setColor(data.color);
            if (data.level) existing.level = data.level;
            if (data.bio !== undefined) existing.bio = data.bio;
            if (data.badges) existing.badges = data.badges;
            if (data.userId) existing.userId = data.userId;
            if (data.look) existing.applyLook(data.look);
            return existing;
        }

        const frog = new Frog(id, data.color, this.physics, false);
        frog.mapId = data.mapId || 'city';
        if (data.name) frog.setName(data.name);
        frog.level = data.level || 1;
        frog.bio = data.bio || '';
        frog.badges = data.badges || [];
        frog.userId = data.userId || null;
        this.scene.add(frog.mesh);
        this.frogs[id] = frog;
        frog.world = this; // Set world before updating

        // Initial state sync
        frog.applySyncState(data);
        if (data.look) frog.applyLook(data.look);

        // Initial drawing state
        if (data.isDrawing) {
            frog.setDrawingMode(true);
            if (data.drawingData && this.network) {
                this.network.updateFrogTexture(frog, data.drawingData);
            }
        }

        // Remote frogs also get particles and audio for their effects
        frog.particles = this.particles;
        frog.audio = this.audio;

        return frog;
    }

    checkPunchCollision(attackerId, position, direction, radius) {
        let hit = false;
        // Check all frogs except the attacker
        for (const id in this.frogs) {
            if (id === attackerId) continue;

            const targetFrog = this.frogs[id];
            if (!targetFrog.mesh || targetFrog.isDead) continue;

            const distance = position.distanceTo(targetFrog.mesh.position);

            if (distance < radius) {
                // Calculate critical hit
                const isCritical = Math.random() < Config.criticalChance;

                // Random damage from ranges
                let damage;
                if (isCritical) {
                    damage = Math.floor(Math.random() * (Config.criticalDamageMax - Config.criticalDamageMin + 1)) + Config.criticalDamageMin;
                } else {
                    damage = Math.floor(Math.random() * (Config.punchDamageMax - Config.punchDamageMin + 1)) + Config.punchDamageMin;
                }

                // Calculate knockback (stronger for critical)
                const knockbackMult = isCritical ? 1.5 : 1;
                const knockback = direction.clone().multiplyScalar(Config.knockbackForce * knockbackMult);
                knockback.y = Config.knockbackUpward * knockbackMult;

                // NETWORKED COMBAT:
                // Don't apply damage locally yet. Send to server, wait for 'playerDamaged' event.
                // This ensures consistency (all clients apply damage at same time).
                if (this.network) {
                    this.network.sendHit(id, damage, knockback, isCritical);
                }
                this.npcs?.emitEvent({ type: 'melee', position: targetFrog.mesh.position.clone(), victim: 'player-frog', attacker: 'player', severity: 1 });

                // Spawn impact VFX immediately for feedback
                if (this.particles) {
                    this.particles.spawnPunchImpact(targetFrog.mesh.position, direction);
                }
                this.blood?.spray(targetFrog.mesh.position, direction, isCritical ? 1.6 : 1);


                hit = true;
            } else {
                // Debug: log near misses
                if (distance < radius * 2) {

                }
            }
        }

        // Townsfolk, traffic and parked scooters react to kicks too.
        if (this.npcs?.kick(position, direction, radius)) hit = true;
        if (this.traffic?.kick(position, direction, radius)) {
            hit = true;
            this.npcs?.emitEvent({ type: 'vandal', position: position.clone(), attacker: 'player', severity: .5 });
        }
        for (const scooter of this.scooters) {
            if (scooter.rider || !scooter.body || !scooter.mesh) continue;
            if (scooter.mesh.position.distanceTo(position) > radius + 1) continue;
            scooter.body.velocity.x += direction.x * 11;
            scooter.body.velocity.z += direction.z * 11;
            scooter.body.velocity.y += 3;
            this.particles?.spawnPunchImpact(scooter.mesh.position, direction);
            hit = true;
        }

        // Check if kick hit the ball
        if (this.ball && this.ball.mesh) {
            const ballDistance = position.distanceTo(this.ball.mesh.position);
            const ballKickRadius = radius + this.ball.radius; // Extend radius to account for ball size

            if (ballDistance < ballKickRadius) {
                // Kick the ball!
                this.ball.kick(direction, 12);

                // Spawn impact VFX at ball position
                if (this.particles) {
                    this.particles.spawnPunchImpact(this.ball.mesh.position, direction);
                }


                hit = true;

                // Send ball state to network for sync
                if (this.network) {
                    this.network.sendBallKick(this.ball.getSyncState());
                }
            }
        }

        return hit;
    }

    removeFrog(id) {
        if (this.frogs[id]) {
            const frog = this.frogs[id];
            const frogName = frog.name || `Frog ${id.substr(0, 4)} `;

            // Call dispose to clean up CSS2D elements
            if (frog.dispose) {
                frog.dispose();
            }

            this.scene.remove(frog.mesh);
            if (frog.body) {
                this.physics.world.removeBody(frog.body);
            }
            delete this.frogs[id];

            // Show leave toast
            this.showToast(`${frogName} left the game`, 'leave');
        }
    }

    showToast(message, type = 'info') {
        // Create toast container if it doesn't exist
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.style.cssText = `
position: fixed;
top: 20px;
right: 20px;
z - index: 1000;
display: flex;
flex - direction: column;
gap: 10px;
pointer - events: none;
`;
            document.body.appendChild(container);
        }

        // Create toast element
        const toast = document.createElement('div');
        toast.className = `game - toast toast - ${type} `;
        toast.innerHTML = `
    < span class="toast-icon" > ${type === 'join' ? '🐸' : type === 'leave' ? '👋' : 'ℹ️'}</span >
        <span class="toast-message">${message}</span>
`;
        toast.style.cssText = `
background: ${type === 'join' ? 'linear-gradient(135deg, #22c55e, #16a34a)' :
                type === 'leave' ? 'linear-gradient(135deg, #f87171, #ef4444)' :
                    'linear-gradient(135deg, #3b82f6, #2563eb)'
            };
color: white;
padding: 12px 20px;
border - radius: 12px;
font - family: 'Segoe UI', sans - serif;
font - weight: 600;
font - size: 14px;
box - shadow: 0 4px 15px rgba(0, 0, 0, 0.3);
display: flex;
align - items: center;
gap: 10px;
animation: toast - slide -in 0.3s ease - out;
transform - origin: right center;
`;

        // Add animation keyframes if not already added
        if (!document.getElementById('toast-styles')) {
            const style = document.createElement('style');
            style.id = 'toast-styles';
            style.textContent = `
@keyframes toast - slide -in {
    from { opacity: 0; transform: translateX(100 %); }
                    to { opacity: 1; transform: translateX(0); }
                }
@keyframes toast - slide - out {
                    from { opacity: 1; transform: translateX(0); }
                    to { opacity: 0; transform: translateX(100 %); }
}
`;
            document.head.appendChild(style);
        }

        container.appendChild(toast);

        // Remove after 3 seconds
        setTimeout(() => {
            toast.style.animation = 'toast-slide-out 0.3s ease-in forwards';
            setTimeout(() => {
                if (toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                }
            }, 300);
        }, 3000);
    }

    updateCamera(input,dt=1/60) {
        if (this.cameraOverride) { this.cameraOverride(dt); return; }
        if (!this.localFrog || !this.localFrog.mesh) return;

        // Get target position (frog)
        const targetPos = this.localFrog.mesh.position.clone();
        // Process input for camera control
        if (input) {
            // Handle mouse drag rotation (middle mouse button)
            if (input.middleMouseDown) {
                const delta = input.consumeMouseDelta();
                this.cameraOrbitAngle -= delta.x * Config.cameraRotateSpeed;
                this.cameraPitchAngle += delta.y * Config.cameraRotateSpeed;

                // Clamp pitch angle
                this.cameraPitchAngle = Math.max(Config.cameraMinPitch,
                    Math.min(Config.cameraMaxPitch, this.cameraPitchAngle));
            }

            // Handle scroll zoom
            const scrollDelta = input.consumeScroll();
            if (scrollDelta !== 0) {
                // Positive scroll = zoom out, negative = zoom in
                this.cameraDistance += scrollDelta * Config.cameraZoomSpeed * 0.01;
                this.cameraDistance = Math.max(FPV_MIN,
                    Math.min(Config.cameraMaxDistance, this.cameraDistance));
            }
        }

        // Zoomed all the way in: first person, from the frog's eyes.
        if (this.updateFirstPerson(targetPos, dt)) return;

        // DYNAMIC CAMERA: Adjust for swing state
        let dynamicDistance = this.cameraDistance;
        let cameraLerpSpeed = Config.cameraLerp;

        // Speed feel: pull back and widen the lens as the frog goes faster
        // (swings, flings, falls); ease back to normal when slowing down.
        const frogVel = this.localFrog.body?.velocity;
        const speed = frogVel ? Math.hypot(frogVel.x, frogVel.y, frogVel.z) : 0;
        const rush = THREE.MathUtils.clamp((speed - 10) / 28, 0, 1);
        dynamicDistance = this.cameraDistance * (1 + rush * 0.35);
        if (this.localFrog.isSwinging || rush > 0) cameraLerpSpeed = Math.max(Config.cameraLerp, 0.22);
        const targetFov = (this.baseFov ??= this.camera.fov) + rush * Config.speedFovBoost;
        if (Math.abs(this.camera.fov - targetFov) > 0.05) {
            this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 4));
            this.camera.updateProjectionMatrix();
        }

        // Calculate camera position based on orbit angles
        const horizontalDistance = dynamicDistance * Math.cos(this.cameraPitchAngle);
        const verticalOffset = dynamicDistance * Math.sin(this.cameraPitchAngle);

        const cameraX = targetPos.x + horizontalDistance * Math.sin(this.cameraOrbitAngle);
        const cameraY = targetPos.y + verticalOffset;
        const cameraZ = targetPos.z + horizontalDistance * Math.cos(this.cameraOrbitAngle);

        // Smooth camera follow
        const targetCameraPos = new THREE.Vector3(cameraX, cameraY, cameraZ);
        if (this.shakeOffset) {
            targetCameraPos.add(this.shakeOffset);
        }
        this.collideCamera(targetPos, targetCameraPos);
        // Same smoothing at any frame rate (the old per-frame lerp moved further
        // per second at 144 Hz than at 60 Hz, and unevenly when frames vary).
        this.camera.position.lerp(targetCameraPos, 1 - Math.pow(1 - cameraLerpSpeed, Math.min(dt, .1) * 60));
        this.camera.lookAt(targetPos);this._cameraLookAt=targetPos.clone();this.cameraControlAngle=this.cameraOrbitAngle;
    }

    // First person (scroll all the way in). On the scooter the view swings
    // round to where you're heading; on foot you look around with the mouse.
    // Your own frog is hidden so you don't see the inside of your head.
    updateFirstPerson(targetPos, dt) {
        const f = this.localFrog, fpv = this.cameraDistance < FPV_AT && !this.inGarage && !f.isDead;
        if (fpv !== this.fpv) {
            this.fpv = fpv;
            if (!fpv && this._fpvHid) { f.mesh.visible = true; this._fpvHid = false; }
        }
        if (!fpv) return false;
        if (f.mesh.visible) { f.mesh.visible = false; this._fpvHid = true; }
        const sc = f.isRidingScooter ? f.currentScooter : null;
        if (sc) { // ease the view behind the handlebars
            let d = (sc.facingAngle + Math.PI) - this.cameraOrbitAngle;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            this.cameraOrbitAngle += d * Math.min(1, dt * 6);
        }
        const yaw = this.cameraOrbitAngle, pitch = this.cameraPitchAngle * .35 + (sc ? .1 : 0);
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        const eye = this._fpvEye ||= new THREE.Vector3(), look = this._fpvLook ||= new THREE.Vector3();
        eye.set(targetPos.x + fx * (sc ? -.3 : .25), targetPos.y + (sc ? 1.02 : .55), targetPos.z + fz * (sc ? -.3 : .25));
        if (this.shakeOffset) eye.addScaledVector(this.shakeOffset, .3);
        this.camera.position.copy(eye);
        look.set(eye.x + fx * Math.cos(pitch) * 10, eye.y - Math.sin(pitch) * 10, eye.z + fz * Math.cos(pitch) * 10);
        this.camera.lookAt(look);
        const fov = (this.baseFov ??= this.camera.fov) + 8 + Math.min(12, Math.abs(sc?.velocity || 0) * .4);
        if (Math.abs(this.camera.fov - fov) > .05) { this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, fov, Math.min(1, dt * 4)); this.camera.updateProjectionMatrix(); }
        this._cameraLookAt = look.clone(); this.cameraControlAngle = yaw;
        return true;
    }

    // Pull the camera in front of buildings instead of fading them.
    collideCamera(targetPos, desired) {
        if (!this.cameraBlockers?.length) return;
        const origin = this._camOrigin ||= new THREE.Vector3();
        const dir = this._camDir ||= new THREE.Vector3();
        origin.copy(targetPos); origin.y += 1;
        dir.subVectors(desired, origin);
        const length = dir.length();
        if (length < 0.001) return;
        dir.divideScalar(length);
        this.raycaster.set(origin, dir);
        this.raycaster.near = 0; this.raycaster.far = length;
        const hit = this.raycaster.intersectObjects(this.cameraBlockers, false)[0];
        if (hit) desired.copy(origin).addScaledVector(dir, Math.max(1.2, hit.distance - 0.6));
        this.raycaster.far = Infinity;
    }

    updateWallOcclusion(playerPos) {
        if (!this.wallMeshes || this.wallMeshes.length === 0) return;

        // Throttle occlusion checks to every 3 frames for performance
        this._occlusionFrame = (this._occlusionFrame || 0) + 1;
        if (this._occlusionFrame % 3 !== 0) return;

        // Raycast from camera to player
        const direction = new THREE.Vector3().subVectors(playerPos, this.camera.position).normalize();
        const distance = this.camera.position.distanceTo(playerPos);

        this.raycaster.set(this.camera.position, direction);
        this.raycaster.far = distance;

        // Only intersect with wall meshes directly (not recursive to avoid accidental hits)
        const intersects = this.raycaster.intersectObjects(this.wallMeshes, false);

        // Create a set of objects that are blocking
        const blockingObjects = new Set();
        for (const hit of intersects) {
            if (hit.distance < distance - 0.5) { // Ensure it's between camera and player
                blockingObjects.add(hit.object);
            }
        }

        // Update wall opacity - only affect walls, never frogs
        for (const wall of this.wallMeshes) {
            // Skip if this isn't actually from world.glb
            if (!wall.userData.originalOpacity) continue;

            const isBlocking = blockingObjects.has(wall);
            wall.userData.targetOpacity = isBlocking ? 0.2 : 1;

            // Smooth fade
            if (wall.material) {
                const current = wall.material.opacity;
                const target = wall.userData.targetOpacity;
                const speed = 5; // Fade speed

                if (Math.abs(current - target) > 0.01) {
                    wall.material.opacity = THREE.MathUtils.lerp(current, target, speed * 0.016);
                } else {
                    wall.material.opacity = target;
                }
            }
        }
    }

    step(dt, input) {
        this.environment?.update();
        this.city?.update(dt);
        // Inside your garage the city holds still (no traffic or pedestrians
        // to spawn around a room that's off the map).
        const outside = !this.inGarage;
        if (outside) this.npcs?.update(dt);
        if (outside) this.police?.update(dt);
        this.garage?.update(dt);
        this.store?.update(dt);
        this.jail?.update(dt);
        this.hospital?.update(dt);
        this.loanShark?.update(dt);
        this.horns?.update();
        this.soundscape?.update(dt);
        this.flood?.update(dt);
        this.helmets?.update(dt);
        this.nightRoads?.update(dt);
        this.battery?.update(dt);
        this.gps?.update(dt);
        this.sidecar?.update(dt);
        this.speedo?.update(dt);
        this.market?.update(dt);
        this.waypointMarker?.update();
        this.lrt?.update(dt);
        this.wildlife?.update(dt);
        if (!this.inGarage) this.routeTraffic?.update(dt);
        this.cemeteryNight?.update(dt);
        this.blood?.update(dt);
        this.updateHealth(dt);
        if (outside) this.minimap?.update(dt);
        this.deliveries?.update(dt);
        this.wanted?.update();
        if (outside) this.traffic?.update(dt);
        this.updateColliderStreaming();
        this.updateChunkVisibility();
        this.updateLabelVisibility();
        // Step Physics
        this.physics.step(dt);
        // Put the walking frog where physics says *now* (interpolated) before
        // the camera and the render use it; its own update runs after the
        // render, which made the view trail a frame behind.
        const me = this.localFrog;
        if (me?.mesh && me.body && !me.isRidingScooter && !me.isDead) me.mesh.position.copy(me.renderPosition());

        // Update Particles (VFX)
        if (this.particles) {
            this.particles.update(dt);
        }

        // Update direction light to follow player
        // The shadow map is re-rendered every other frame (it redraws every
        // caster); the light only follows the frog on those frames so the
        // shadows never swim against a stale map.
        this._shadowFrame = (this._shadowFrame || 0) + 1;
        const shadowFrame = this._shadowFrame % 2 === 0;
        if (this.dirLight?.shadow) { this.dirLight.shadow.autoUpdate = false; if (shadowFrame) this.dirLight.shadow.needsUpdate = true; }
        if (this.localFrog && this.localFrog.mesh && shadowFrame) {
            if (this.dirLight) {
                const targetPos = this.localFrog.mesh.position;
                const offset = this.environment?.sunOffset || new THREE.Vector3(20, 30, 10);
                this.dirLight.position.copy(targetPos).add(offset);
                this.dirLight.target.position.copy(targetPos);
                this.dirLight.target.updateMatrixWorld();
            }
        }

        // DIVING DETECTION
        if ((this.waterLevel !== null || this.flood) && this.localFrog && this.localFrog.mesh) {
            const playerY = this.localFrog.mesh.position.y;
            // Below the canal water, or floating in a flooded street (Flood.js).
            const mp = this.localFrog.mesh.position, surface = this.waterLevel === null ? null : waterSurfaceAt(mp.x, mp.z);
            const isUnderwater = playerY < (surface ?? -Infinity) || (!!this.localFrog.inFlood && this.localFrog.body.position.y < this.flood.level + .15);

            // Update frog's underwater state
            if (this.localFrog.isUnderwater !== isUnderwater) {
                this.localFrog.isUnderwater = isUnderwater;
            }
        }

        // Hills (Countryside.js): a fast fall can tunnel through the heightfield;
        // anything that ends up under the surface is put back on top of it.
        for (const b of [this.localFrog?.body, this.myScooter?.body]) {
            if (!b) continue;
            if (b.position.x > LAND.x1) { // the raised blocks of Bukit Katak: never inside one
                const g = groundY(b.position.x, b.position.z);
                if (g > .5 && b.position.y < g - 1.6 && b.position.y > -5) { b.position.y = g + .7; if (b.velocity.y < 0) b.velocity.y = 0; }
                continue;
            }
            const g = heightAt(b.position.x, b.position.z);
            if (g > .05 && b.position.y < g - .25) { b.position.y = g + .55; if (b.velocity.y < 0) b.velocity.y = 0; }
        }

        // Fell out of the world: put the frog back on the plaza.
        const lf = this.localFrog;
        if (lf?.body && !lf.isDead && lf.body.position.y < -30) {
            const spawn = this.getSpawnPoint();
            lf.finishTongue?.();
            lf.body.position.set(spawn.x, spawn.y, spawn.z);
            lf.body.velocity.set(0, 0, 0);
        }

        // Update Ball
        if (this.ball) {
            this.ball.update(dt, this.ball.body ? waterSurfaceAt(this.ball.body.position.x, this.ball.body.position.z) : null);

            if (this.isBallAuthority && this.network && this.ball.body) {
                const vel = this.ball.body.velocity;
                const isMoving = Math.abs(vel.x) > 0.1 || Math.abs(vel.y) > 0.1 || Math.abs(vel.z) > 0.1;
                if (isMoving) {
                    this.network.sendBallUpdate(this.ball.getSyncState());
                }
            }
        }

        // Update Scooters
        for (const scooter of this.scooters) {
            scooter.update(dt, input, this.terrainMeshes);
        }

        // Update Frogs (Visuals & Network interpolation)
        for (const id in this.frogs) {
            const frog = this.frogs[id];
            if (!frog.isLocal) {
                frog.update(dt, null, frog.targetLook);
                // Players in their own garage are "inside": hidden from everyone.
                const away = inGarageZone(frog.mesh.position);
                if (away !== !!frog.awayInGarage) {
                    frog.awayInGarage = away;
                    frog.mesh.visible = !away;
                    for (const o of [frog.nameTag, frog.healthBar, frog.chatBubble]) if (o) o.visible = !away;
                    if (frog.remoteScooter) frog.remoteScooter.mesh.visible = !away;
                }
            }
        }

        // Check scooter spawn zones for highlighting
        this.checkScooterSpawnZones(input);

        // E key to mount/dismount
        if (input && input.consumeDismount && input.consumeDismount()) {
            if (this.localFrog && this.localFrog.isRidingScooter) {
                // Dismount
                const ridingIt = (this.interactables || []).find(it => it.riding && it.test(this.localFrog?.body?.position));
                if (ridingIt) ridingIt.act(); // e.g. charge at a Stesen Cas without getting off
                else if (this.localFrog.currentScooter) {
                    this.localFrog.currentScooter.dismount();
                    this.showToast("Dismounted! 🐸");
                }
            } else if ((this.interactables || []).some(it => it.test(this.localFrog?.body?.position) && (it.act(), true))) {
                // a generic interaction (LRT lift / board / get off) handled it
            } else if (this.store?.nearDoor(this.localFrog?.body?.position)) {
                this.store.enter();
            } else {
                // Try to mount a nearby scooter
                this.tryMountScooter();
            }
        }

        // Update Screen Shake
        if (this.shakeTimer > 0) {
            this.shakeTimer -= dt;
            const amount = this.shakeIntensity * (this.shakeTimer > 0 ? 1 : 0);
            this.shakeOffset.set(
                (Math.random() - 0.5) * amount,
                (Math.random() - 0.5) * amount,
                (Math.random() - 0.5) * amount
            );
        } else {
            this.shakeOffset.set(0, 0, 0);
        }

        // Update Camera (Orbital follow)
        this.updateCamera(input,dt);

        // Update Tongue Cursor Indicator (Throttled)
        if (this.frameCount % 3 === 0) {
            this.updateTongueCursorIndicator(input);
        }

        // Update Tongue Debug Visualization (Phase 7)
        this.updateTongueDebug();

        // Update Local Frog Aura (Blue Glow)
        this.updateLocalFrogAura();

        this.updateAdaptiveResolution(dt);

        // Update FPS Counter
        this.frameCount++;
        const now = performance.now();
        if (now - this.lastFpsUpdate > 1000) {
            const fps = Math.round((this.frameCount * 1000) / (now - this.lastFpsUpdate));
            if (this.fpsCounter) {
                const rendererName = this.renderer && this.renderer.isWebGPURenderer ? 'WebGPU' : 'WebGL';
                // Try to get GPU name if available in the renderer (WebGPU provides adapter info)
                const gpuName = this.renderer && this.renderer.adapter ? this.renderer.adapter.name : '';

                this.fpsCounter.style.display = Config.showFPS ? 'flex' : 'none';
                this.fpsCounter.style.flexDirection = 'column';
                this.fpsCounter.style.alignItems = 'flex-end';
                this.fpsCounter.innerHTML = `
                    <div style="font-weight: 900; color: #4ade80;">FPS: ${fps}</div>
                    <div style="font-size: 10px; opacity: 0.8; color: #60a5fa;">🚀 ${rendererName}</div>
                    ${gpuName ? `<div style="font-size: 9px; opacity: 0.6; color: #94a3b8;">📟 ${gpuName}</div>` : ''}
                `;
            }
            this.frameCount = 0;
            this.lastFpsUpdate = now;
        }

        // Render
        if (this.localFrog) {
            this.checkFrogClick(input);
        }

        // WebGPU: Render with Post-Processing
        if (this.postProcessing) {
            this.postProcessing.render();
        } else if (this.renderer) {
            this.renderer.render(this.scene, this.camera);
        }

        this.labelRenderer.render(this.scene, this.camera);
    }

    // Lower the render resolution on slow devices (and raise it back when
    // there is headroom) instead of letting the frame rate collapse.
    updateAdaptiveResolution(dt) {
        if (!this.renderer || !Config.adaptiveResolution) return;
        // Warm-up skips shader compilation / loading hitches.
        const a = this._adaptive ||= { time: 0, frames: 0, cooldown: 8, blockedFor: 0, trial: null };
        a.time += dt; a.frames++; a.cooldown -= dt; a.blockedFor -= dt;
        if (a.time < 1.5) return;
        const fps = a.frames / a.time;
        a.time = 0; a.frames = 0;
        // A hidden / unfocused window is throttled by the browser (a few fps):
        // that says nothing about the GPU, so don't lower the quality for it.
        if ((typeof document !== 'undefined' && document.hidden) || fps < 12) return;
        const current = this.renderer.getPixelRatio();
        const setRatio = (ratio) => {
            this.renderer.setPixelRatio(ratio);
            this.renderer.setSize(window.innerWidth, window.innerHeight);
            if (this.ppUniforms) this.ppUniforms.outlineWidth.value = Config.outlineWidth * ratio;
        };
        // A lower resolution only helps when the GPU is the bottleneck. If the
        // last step down did not speed things up, undo it and stop trying.
        if (a.trial) {
            const trial = a.trial; a.trial = null;
            if (fps < trial.fps * 1.08) { setRatio(trial.ratio); a.blockedFor = 45; a.cooldown = 4; return; }
        }
        if (a.cooldown > 0) return;
        const max = Math.min(window.devicePixelRatio || 1, Config.maxPixelRatio);
        if (fps < Config.adaptiveLowFps && a.blockedFor <= 0 && current > Config.minPixelRatio + 0.01) {
            a.trial = { ratio: current, fps };
            setRatio(Math.max(Config.minPixelRatio, current - 0.2));
            a.cooldown = 1.5;
        } else if (fps > Config.adaptiveHighFps && current < max - 0.01) {
            setRatio(Math.min(max, current + 0.1));
            a.cooldown = 6;
        }
    }

    // Minecraft-style render distance: city chunks beyond Config.viewDistance
    // are not drawn at all; fog (EnvironmentCycle) fades them out first.
    updateChunkVisibility(force = false) {
        const meshes = this.city?.chunkMeshes;
        if (!meshes) return;
        this._chunkFrame = (this._chunkFrame || 0) + 1;
        if (!force && this._chunkFrame % 8 !== 0) return;
        const cx = this.camera.position.x, cz = this.camera.position.z;
        // Nothing past the fog is drawn (it's invisible anyway: drawing it was
        // pure cost, and the ink outline used to show it as white ghosts).
        // Rain and fog pull the fog in, and the draw distance with it.
        const fog = this.scene.fog;
        const view = Math.min(Config.viewDistance, fog ? fog.far + 4 : Infinity);
        if (this.ppUniforms?.fogNear && fog) { this.ppUniforms.fogNear.value = fog.near; this.ppUniforms.fogFar.value = fog.far; }
        const half = CHUNK / 2;
        for (const mesh of meshes) {
            const c = mesh.userData.chunk;
            if (!c) continue;
            // distance to the nearest point of the chunk, not its centre
            const dx = Math.max(0, Math.abs(c.x - cx) - half), dz = Math.max(0, Math.abs(c.z - cz) - half);
            const reach = view * (DETAIL_REACH[mesh.userData.batch] ?? 1);
            mesh.visible = dx * dx + dz * dz <= reach * reach;
        }
    }

    // Speech bubbles and name tags are DOM overlays (CSS2D) that would
    // otherwise show at any distance, even through the whole city.
    updateLabelVisibility() {
        this._labelFrame = (this._labelFrame || 0) + 1;
        if (this._labelFrame % 4 !== 0) return;
        const cam = this.camera.position;
        const chat2 = Config.chatBubbleDistance ** 2, name2 = Config.nameTagDistance ** 2;
        for (const frog of Object.values(this.frogs)) {
            if (frog.isLocal || !frog.mesh) continue;
            const p = frog.mesh.position;
            const d2 = (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2;
            if (frog.chatBubble) frog.chatBubble.visible = d2 < chat2;
            if (frog.nameTag) frog.nameTag.visible = d2 < name2;
        }
    }

    setViewDistance(distance) {
        Config.viewDistance = distance;
        try { localStorage.setItem('unfrog-view-distance', String(distance)); } catch { /* storage denied */ }
        this.updateChunkVisibility(true);
        this.environment?.update();
    }

    // Player health HUD, regeneration and GTA-style WASTED on death.
    updateHealth(dt) {
        const frog = this.localFrog;
        if (!frog) return;
        frog.regenerate?.(dt);
        this.healthHud?.update(frog);
        if (frog.isDead && !this._wasDead) {
            this.police?.showBanner('WASTED', 'wasted');
            this.wanted?.clear('wasted');
        }
        this._wasDead = frog.isDead;
    }

    updateColliderStreaming() {
        if (!this.city) return;
        this._streamFrame = (this._streamFrame || 0) + 1;
        // Every 15 frames, or at once after a jump in position (a lift, the
        // LRT, a respawn) so the floor is there before the frog lands on it.
        const fp = this.localFrog?.body?.position, last = this._streamAt;
        const jumped = fp && last && Math.hypot(fp.x - last.x, fp.z - last.z) > 20;
        if (this._streamFrame % 15 !== 1 && !jumped) return;
        if (fp) this._streamAt = { x: fp.x, z: fp.z };
        const points = [];
        if (this.localFrog?.body) points.push(this.localFrog.body.position);
        if (this.ball?.body) points.push(this.ball.body.position);
        for (const scooter of this.scooters) if (scooter.body) points.push(scooter.body.position);
        if (!points.length) points.push({ x: 0, z: 0 });
        this.city.updateStreaming(points);
    }

    triggerScreenShake(intensity, duration) {
        if (!Config.vfxEnabled) return;
        this.shakeIntensity = intensity;
        this.shakeTimer = duration;
    }

    onWindowResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        if (this.renderer) {
            this.renderer.setSize(window.innerWidth, window.innerHeight);
        }
        this.labelRenderer.setSize(window.innerWidth, window.innerHeight);
        if (this.composer) {
            this.composer.setSize(window.innerWidth, window.innerHeight);
        }
        // Update shader resolution
        if (this.customPass && this.customPass.uniforms.uResolution) {
            this.customPass.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
        }
    }

    checkScooterSpawnZones(input) {
        if (this.inGarage) { input?.setInteractionAvailable(false, false); return; }
        // At the UNIHOP doors: go in.
        const lf = this.localFrog;
        if (lf && !lf.isRidingScooter && this.store?.nearDoor(lf.body?.position)) { input?.setInteractionAvailable(true, false, 'Enter UNIHOP · E'); return; }
        for (const it of this.interactables || []) { const label = lf && it.test(lf.body?.position); if (label) { input?.setInteractionAvailable(true, false, label); return; } }
        let available = !!this.localFrog?.isRidingScooter;
        input?.setInteractionAvailable(available, available);
        if (!this.localFrog || !this.localFrog.mesh) return;

        const frogPos = this.localFrog.mesh.position;

        // Check proximity to existing scooters for mounting
        for (const scooter of this.scooters) {
            if (scooter.rider) continue; // Already has rider

            const distance = frogPos.distanceTo(scooter.mesh.position);
            const isNearby = distance < Config.scooterSpawnRadius;
            available ||= isNearby;

            // Update highlight
            scooter.setHighlight(isNearby && !this.localFrog.isRidingScooter);
        }
        input?.setInteractionAvailable(available, this.localFrog.isRidingScooter);
    }

    // Called when E key is pressed
    tryMountScooter() {
        if (!this.localFrog || this.localFrog.isRidingScooter) return false;

        const frogPos = this.localFrog.mesh.position;

        // Find nearest unmounted scooter
        for (const scooter of this.scooters) {
            if (scooter.rider) continue;

            const distance = frogPos.distanceTo(scooter.mesh.position);
            if (distance < Config.scooterSpawnRadius) {
                scooter.mount(this.localFrog);
                this.showToast("Vroom! 🛴 (Jump to dismount)");
                return true;
            }
        }

        return false;
    }

    // Spawn scooter at zone (called when zone loads)
    spawnScooterAtZone(zone) {
        // Random bright color
        const randomColor = '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');

        const scooter = new Scooter(
            `scooter_${Date.now()}_${Math.random().toString(36).substr(2, 9)} `,
            randomColor,
            this.scene,
            this.physics
        );
        scooter.particles = this.particles;
        scooter.audio = this.audio;
        scooter.world = this;
        this.scooters.push(scooter);

        // Use zone position (X and Z) with a small Y lift to let it fall flush
        const spawnX = zone.position.x + (Math.random() - 0.5) * 4;
        const spawnZ = zone.position.z + (Math.random() - 0.5) * 4;
        const spawnY = zone.position.y + 1.0;

        scooter.mesh.position.set(spawnX, spawnY, spawnZ);
        if (scooter.body) {
            scooter.body.position.set(spawnX, spawnY, spawnZ);
        }



    }

    showToast(message) {
        // Create or reuse toast element
        let toast = document.getElementById('game-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'game-toast';
            toast.style.cssText = `
position: fixed;
top: 20 %;
left: 50 %;
transform: translateX(-50 %);
background: rgba(0, 0, 0, 0.8);
color: white;
padding: 15px 25px;
border - radius: 10px;
font - size: 18px;
font - weight: bold;
z - index: 9999;
pointer - events: none;
opacity: 0;
transition: opacity 0.3s ease;
`;
            document.body.appendChild(toast);
        }

        toast.textContent = message;
        toast.style.opacity = '1';

        // Hide after 2 seconds
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
        this.toastTimeout = setTimeout(() => {
            toast.style.opacity = '0';
        }, 2000);
    }

    // --- PROFILE SYSTEM ---

    checkFrogClick(input) {
        const clicked = input?.profileClick;
        if (input) input.profileClick = false;
        if (input?.pointerLocked) return;
        if (!clicked) return;

        this.raycaster.setFromCamera(input.mouse, this.camera);
        const frogMeshes = Object.values(this.frogs).filter(f => !f.isLocal && f.mesh).map(f => f.mesh);
        const intersects = this.raycaster.intersectObjects([...frogMeshes, ...this.terrainMeshes], true);

        for (const hit of intersects) {
            // Find if hit object belongs to a remote frog
            let obj = hit.object;
            while (obj) {
                // Check if this object is a frog mesh
                for (const frog of Object.values(this.frogs)) {
                    if (frog.mesh === obj && !frog.isLocal) {
                        // Open profile directly
                        this.showProfileButton(frog);
                        return true;
                    }
                }
                obj = obj.parent;
            }
        }

        return false;
    }

    showProfileButton(frog) {
        // DIRECT OPEN - NO FLOATING BUTTON
        this.profileButtonTarget = frog;

        if (this.network && this.network.socket) {
            // Pre-fetch fresh data just like the Friend List does (High Authority route)
            const fetchRoute = (frog.userId && String(frog.userId).length < 15) ? 'getProfile' : 'getProfileBySocket';
            const fetchId = (fetchRoute === 'getProfile') ? frog.userId : frog.id;


            this.network.socket.emit(fetchRoute, fetchId, (freshData) => {
                const profileData = {
                    id: frog.id,
                    userId: freshData?.id || frog.userId, // Prefer fresh ID
                    name: freshData?.username || frog.name,
                    color: freshData?.color || frog.color,
                    level: freshData?.level || frog.level || 1,
                    bio: freshData?.bio || frog.bio || '',
                    badges: freshData?.badges || frog.badges || [],
                    kills: freshData?.kills || 0,
                    deaths: freshData?.deaths || 0,
                    isFriend: undefined // Trigger checkFriendship in openProfile
                };

                // If fresh data, update the local frog object too just in case
                if (freshData) {
                    frog.userId = profileData.userId;
                    frog.bio = profileData.bio;
                    frog.badges = profileData.badges;
                    frog.level = profileData.level;
                }


                this.openProfile(profileData);
            });
        } else {
            // Fallback for non-networked scenarios
            this.openProfile({
                id: frog.id,
                userId: frog.userId,
                name: frog.name,
                color: frog.color,
                level: frog.level || 1,
                bio: frog.bio || '',
                badges: frog.badges || [],
                isFriend: undefined
            });
        }
    }



    /**
    * Open Profile Popup with standardized data object (POJO)
    * @param {Object} data - Profile data { id, userId, name, color, level, bio, badges, isFriend }
    */
    openProfile(data) {
        this.currentProfileId = data.id; // Track ID instead of object ref
        this.currentProfileData = data;  // Store current data for reference

        const modal = document.getElementById('profile-modal');
        const nameEl = document.getElementById('p-username');
        const levelEl = document.getElementById('p-level');
        const bioEl = document.getElementById('p-bio');
        const badgesEl = document.getElementById('p-badges-row');
        const actionBtn = document.getElementById('p-btn-action');
        const muteBtn = document.getElementById('p-btn-mute');
        const closeBtn = document.getElementById('p-close-btn');
        const avatarContainer = document.getElementById('p-avatar-canvas-container');
        const killsEl = document.getElementById('p-kills');
        const deathsEl = document.getElementById('p-deaths');

        // Null checks
        if (!modal || !nameEl || !levelEl || !actionBtn || !muteBtn) {
            console.error('Profile modal elements missing!');
            return;
        }

        // populate content
        const idStr = String(data.id || '');
        nameEl.textContent = data.name || `Frog ${idStr.substring(0, 4)} `;
        levelEl.textContent = `LEVEL ${data.level || 1} `;
        bioEl.textContent = data.bio || 'No bio set.';

        if (killsEl) killsEl.textContent = data.kills || 0;
        if (deathsEl) deathsEl.textContent = data.deaths || 0;

        const kdEl = document.getElementById('p-kd');
        if (kdEl) {
            const kills = data.kills || 0;
            const deaths = data.deaths || 0;
            const kd = deaths > 0 ? (kills / deaths).toFixed(2) : (kills > 0 ? kills.toFixed(2) : "0.00");
            kdEl.textContent = kd;
        }

        // --- BADGE RENDERING (No background, just emojis) ---
        if (badgesEl) {
            let badgeArray = [];
            try {
                badgeArray = Array.isArray(data.badges) ? data.badges : JSON.parse(data.badges || '[]');
            } catch (e) { badgeArray = []; }

            badgesEl.innerHTML = '';
            // Only show up to 4 badges
            const displayBadges = badgeArray.slice(0, 4);

            displayBadges.forEach(emoji => {
                const badge = document.createElement('div');
                badge.className = 'profile-badge-new';
                badge.textContent = emoji;
                badgesEl.appendChild(badge);
            });
        }

        // --- AVATAR PREVIEW (3D 360 Spin) ---
        if (avatarContainer) {
            this.showFrogPreviewInModal(data, avatarContainer);
        }

        // --- MUTE BUTTON ---
        const isMuted = this.network && this.network.mutedPlayers && this.network.mutedPlayers.has(data.id);
        muteBtn.innerHTML = isMuted ? '<span>🔊</span> Unmute Chat' : '<span>🔇</span> Mute Chat';

        muteBtn.onclick = (e) => {
            e.stopPropagation();
            if (this.network) {
                this.network.toggleMute(data.id);
                // Update UI immediately (toggle state)
                const nowMuted = this.network.mutedPlayers.has(data.id);
                muteBtn.innerHTML = nowMuted ? '<span>🔊</span> Unmute Chat' : '<span>🔇</span> Mute Chat';
            }
        };

        // --- ACTION BUTTON (Add Friend / Chat) ---
        // Helper to update button text
        const updateActionBtn = (isFriend) => {
            if (isFriend) {
                actionBtn.innerHTML = '<span>💬</span> Send Message';
            } else {
                actionBtn.innerHTML = '<span>✚</span> Add Friend';
            }
        };

        // Initial state
        updateActionBtn(data.isFriend);

        // Logic
        actionBtn.onclick = (e) => {
            e.stopPropagation();
            // Check if authenticated
            if (window.game && !window.game.isAuthenticated) {
                this.showToast('Register an account to interact!');
                return;
            }

            if (data.isFriend) {
                // Open DM
                if (this.network) {
                    this.network.openDM(data.id, data.name);
                    this.closeProfile();
                }
            } else {
                // Send Request
                if (this.network && this.network.socket) {
                    this.network.socket.emit('sendFriendRequest', data.name, (result) => {
                        if (result.success) {
                            this.showToast(`Friend request sent to ${data.name} !`);
                            actionBtn.innerHTML = '<span>🕒</span> Sent';
                        } else {
                            this.showToast(result.error || 'Failed to send');
                        }
                    });
                }
            }
        };

        // Check friendship status if undefined (async)
        // Use userId for persistent friendship check, fallback to id
        const targetId = data.userId || data.id;
        if (data.isFriend === undefined && this.network && this.network.socket && targetId) {
            this.network.socket.emit('checkFriendship', targetId, (result) => {
                if (result && result.isFriend) {
                    data.isFriend = true;
                    updateActionBtn(true);
                }
            });
        }

        // --- CLOSE LOGIC ---
        if (closeBtn) closeBtn.onclick = () => this.closeProfile();

        // Open Modal
        modal.style.display = 'block';
        // Force reflow
        void modal.offsetWidth;
        modal.classList.add('active');
    }

    closeProfile() {
        const modal = document.getElementById('profile-modal');
        if (modal) {
            modal.classList.remove('active');
            setTimeout(() => { modal.style.display = 'none'; }, 300);
        }
        this.currentProfileId = null;
        this.currentProfileData = null;

        // Stop preview animation
        if (this.previewFrameId) {
            cancelAnimationFrame(this.previewFrameId);
            this.previewFrameId = null;
        }
    }

    showFrogPreviewInModal(data, container) {
        // Clear existing preview
        container.innerHTML = '';

        // Setup mini Three.js scene
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10);
        camera.position.set(0, 0.4, 3.5); // Further back to reduce zoom
        camera.lookAt(0, 0.1, 0);

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(120, 120); // Scaled down matching new UI
        renderer.setPixelRatio(window.devicePixelRatio);
        container.appendChild(renderer.domElement);

        // Lights
        const ambient = new THREE.AmbientLight(0xffffff, 1.0);
        scene.add(ambient);
        const direct = new THREE.DirectionalLight(0xffffff, 1.5);
        direct.position.set(2, 2, 5);
        scene.add(direct);

        // Get frog model - clone from bodyMesh or create fallback
        let previewModel;

        // Find existing frog in world to clone skin/color accurately
        const frog = this.frogs[data.id];

        if (frog && frog.bodyMesh) {
            previewModel = frog.bodyMesh.clone();
        } else if (this.frogModel) {
            previewModel = this.frogModel.clone();
            // Apply color if model cloned from source
            if (data.color) {
                previewModel.traverse(child => {
                    if (child.isMesh && child.name.includes('Body')) {
                        child.material = child.material.clone();
                        child.material.color.set(data.color);
                    }
                });
            }
        } else {
            // Fallback: create a simple colored box
            const geometry = new THREE.BoxGeometry(0.8, 0.6, 1.0);
            const material = new THREE.MeshLambertMaterial({ color: data.color || '#4CAF50' });
            previewModel = new THREE.Mesh(geometry, material);
        }

        previewModel.position.set(0, -0.1, 0); // Center slightly
        previewModel.scale.set(1.2, 1.2, 1.2); // Reduced scale
        scene.add(previewModel);

        // Animation Loop
        const animatePreview = () => {
            if (this.currentProfileId !== data.id) {
                renderer.dispose();
                return;
            }

            previewModel.rotation.y += 0.02; // 360 spinning
            renderer.render(scene, camera);
            this.previewFrameId = requestAnimationFrame(animatePreview);
        };
        animatePreview();
    }

    ensureAura() {
        if (this.localAura) return;
        this.localAura = new THREE.PointLight(Config.auraColor, 0, Config.auraDistance);
        this.localAura.position.set(0, -50, 0);
        this.scene.add(this.localAura);
    }

    // Behind the loading screen: draw everything once (every city chunk, the
    // rooms off the map, night-only materials, shadows) so the GPU builds
    // every shader pipeline and uploads every buffer now, instead of the
    // first time each thing comes into view (a hitch every new area).
    async warmUpGPU() {
        try {
            if (!this.renderer || !this.rendererReady) return;
            const status = document.getElementById('loading-status');
            if (status) status.textContent = 'Warming up the graphics... (quicker next time)';
            this.ensureAura();
            const objs = [], mats = new Map(), white = new THREE.Color(0xffffff);
            // An InstancedMesh drawn before it has per-instance colours is built
            // without them, and colours set later never show (the highway cars
            // went white). Give every one a white default first (no visual change).
            this.scene.traverse(o => { if (o.isInstancedMesh && !o.instanceColor) { o.setColorAt(0, white); o.instanceColor.needsUpdate = true; } });
            this.scene.traverse(o => {
                objs.push([o, o.visible, o.frustumCulled]);
                o.visible = true; o.frustumCulled = false;
                const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
                for (const m of list) if (!mats.has(m)) { mats.set(m, m.visible); m.visible = true; }
            });
            const started = performance.now();
            try {
                const device = this.renderer.backend?.device;
                // Compile in parallel, off the main thread (createRenderPipelineAsync),
                // for the target the scene really renders into (the post-processing pass).
                const target = this.scenePass?.renderTarget || null, keep = this.renderer.getRenderTarget();
                if (target) { // the pass sizes its target on its first render; it isn't rendered yet
                    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                    target.setSize(size.x, size.y);
                }
                if (this.renderer.compileAsync) {
                    // (not the water: its depth-based shader copies the depth buffer,
                    // which isn't valid outside a real frame; the frame below builds it)
                    const water = this.waterMeshes || [];
                    for (const m of water) m.visible = false;
                    this.renderer.setRenderTarget(target);
                    try { await this.renderer.compileAsync(this.scene, this.camera); }
                    finally { this.renderer.setRenderTarget(keep); for (const m of water) m.visible = true; }
                }
                this._warmCompiled = Math.round(performance.now() - started);
                // Then one real frame: the shadow pass and anything compileAsync missed.
                if (this.postProcessing) this.postProcessing.render(); else this.renderer.render(this.scene, this.camera);
                if (device) await device.queue.onSubmittedWorkDone();
            } finally {
                for (const [o, v, f] of objs) { o.visible = v; o.frustumCulled = f; }
                for (const [m, v] of mats) m.visible = v;
            }
            console.log(`🔥 GPU warm-up: ${objs.length} objects, ${mats.size} materials: compiled in ${this._warmCompiled} ms, done in ${Math.round(performance.now() - started)} ms`);
        } catch (e) { console.warn('GPU warm-up skipped', e); }
        finally { this._warmed?.(); }
    }

    updateLocalFrogAura() {
        if (!this.localFrog || !this.localFrog.mesh) return;

        // Throttle update for performance
        this._auraUpdateFrame = (this._auraUpdateFrame || 0) + 1;
        if (this._auraUpdateFrame % 4 !== 0) return;

        this.ensureAura();

        // Dimmed while dead, never hidden: adding, removing or hiding a light
        // changes the light set, and WebGPU then rebuilds every lit shader.
        if (this.localFrog.isDead) {
            this.localAura.intensity = 0;
        } else {
            // Update position to follow frog (slightly above)
            this.localAura.position.copy(this.localFrog.mesh.position);
            this.localAura.position.y += 0.5;

            // Sync with Config values
            this.localAura.color.set(Config.auraColor);
            this.localAura.distance = Config.auraDistance;

            // Subtle pulse based on Config base intensity
            const time = performance.now() / 1000;
            const pulse = Math.sin(time * 4.0) * (Config.auraIntensity * 0.2);
            this.localAura.intensity = Config.auraIntensity + pulse;
        }
    }
}
