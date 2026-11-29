import * as THREE from 'three/webgpu';
import { waterSurfaceAt } from './CityTerrain.js';
import { hitNormal } from './HitNormal.js';
import { toonFromStandard } from './ToonStyle.js';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three-stdlib';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Config } from './Config.js';
import { buildKit, fullLook, lookKey } from './RideLook.js';

const SCOOTER_HIT = ['WATCH WHERE YOU RIDE!', 'My toes!!', 'Get a licence!', 'OOF', 'Hit and run!!', 'Sidewalk is for walking!'];
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e1 = new THREE.Euler();
const TAU = Math.PI * 2;
const wrapAngle = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

export class Scooter {
    static loader = (() => {
        const l = new GLTFLoader();
        l.setMeshoptDecoder(MeshoptDecoder);
        return l;
    })();
    static modelCache = null;

    static setLoaderManager(manager) {
        Scooter.loader = new GLTFLoader(manager);
        Scooter.loader.setMeshoptDecoder(MeshoptDecoder);
    }

    constructor(id, color, scene, physicsWorld) {
        this.id = id;
        this.color = color;
        this.scene = scene;
        this.physicsWorld = physicsWorld;

        // State
        this.rider = null;
        this.velocity = 0;
        this.facingAngle = 0;
        this.wheelRotation = 0;
        this.jumpCooldown = 0; // Prevent jump spam
        this.steerAmount = 0;  // Current steering direction (-1 to 1)
        this.audio = null;     // Set by World
        this.engineSound = null;

        // Terrain Alignment
        this.terrainNormal = new THREE.Vector3(0, 1, 0);
        this.targetQuaternion = new THREE.Quaternion();
        this.alignQuat = new THREE.Quaternion(); // terrain-aligned pose (before wobble/wreck)

        // Crash physics
        this.world = null;            // set by World
        this.contacts = [];           // wall normals touched during the last physics step
        this.cmd = new THREE.Vector3();   // velocity we asked for last frame
        this.push = new THREE.Vector3();  // rebound impulse, fades out
        this.wob = { p: 0, r: 0, vp: 0, vr: 0 }; // pitch/roll spring (bumps, hits, landings)
        this.dip = 0;                 // suspension squash
        this.stun = 0;                // seconds of lost control after a hit
        this.impactCooldown = 0;
        this.prevVy = 0;
        this.wreck = null;            // tumbling / lying on its side after a wipeout
        this.raycaster = new THREE.Raycaster();
        this.isGrounded = true; // Track if we are on the ground
        this._lastGroundY = null; // Will be set by alignWithTerrain raycast
        this.raycaster.far = 3.0;

        // Highlight state
        this.isHighlighted = false;

        // Mesh references
        this.mesh = new THREE.Group();
        this.board = null;
        this.handle = null;
        this.wheels = {
            backLeft: null,
            backRight: null,
            frontLeft: null,
            frontRight: null
        };
        this.allMeshes = [];

        // Physics body
        this.body = null;

        // Load model
        this.loadModel();

        // Create physics
        this.createPhysics();

        // Create prompt label
        this.createPromptLabel();

        // Add to scene
        scene.add(this.mesh);
    }

    loadModel() {
        if (Scooter.modelCache) {
            this.setupModel(Scooter.modelCache.clone());
            return;
        }

        // Add placeholder while loading
        const placeholderGeo = new THREE.BoxGeometry(0.5, 0.1, 1.0);
        const placeholderMat = new THREE.MeshStandardMaterial({ color: this.color });
        const placeholder = new THREE.Mesh(placeholderGeo, placeholderMat);
        placeholder.position.y = 0; // Center in physics body
        this.mesh.add(placeholder);

        Scooter.loader.load('/models/scooter.glb', (gltf) => {
            if (!gltf || !gltf.scene) return;
            // Remove placeholder
            this.mesh.remove(placeholder);
            placeholder.geometry.dispose();
            placeholder.material.dispose();

            const model = gltf.scene;
            Scooter.modelCache = model.clone();
            this.setupModel(model);
        });
    }

    setupModel(model) {
        model.scale.set(0.5, 0.5, 0.5);
        model.rotation.y = Math.PI; // Correct model facing to +Z

        // Find and store mesh references
        model.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                this.allMeshes.push(child);
                if (child.material && !child.material.isMeshToonMaterial) child.material = toonFromStandard(child.material);

                // Apply custom color to board
                const name = child.name.toLowerCase();
                if (name.includes('board') || name.includes('deck')) {
                    child.material.color.set(this.color);
                    this.board = child;
                }
                if (name.includes('handle')) {
                    this.handle = child;
                }
                if (name.includes('wheel')) {
                    if (name.includes('back') && name.includes('left')) this.wheels.backLeft = child;
                    if (name.includes('back') && name.includes('right')) this.wheels.backRight = child;
                    if (name.includes('front') && name.includes('left')) this.wheels.frontLeft = child;
                    if (name.includes('front') && name.includes('right')) this.wheels.frontRight = child;
                }
            }
        });

        model.position.y = Config.scooterVisualOffsetY; // Push model down to floor
        this.mesh.add(model);
        if (this.look) { const l = this.look; this.look = null; this.applyLook(l); }
    }

    renderPosition() {
        const b = this.body, ip = b.interpolatedPosition, p = b.position;
        return ip && Math.abs(ip.x - p.x) + Math.abs(ip.y - p.y) + Math.abs(ip.z - p.z) < 4 ? ip : p;
    }

    // Personal ride look (paint, lights, food box, add-ons): see RideLook.js.
    applyLook(look) {
        // your own scooter: the double box comes with the upgrade, whatever the saved look says
        if (this.mine && this.world?.deliveries) look = { ...(look || {}), double: !!this.world.deliveries.upgrades?.doublebox, sidecar: !!this.world.deliveries.upgrades?.sidecar };
        const next = fullLook(look);
        const prev = this.look;
        this.look = next;
        if (!this.board) return; // model still loading; setupModel re-applies
        this.setColor(next.paint);
        for (const m of this.allMeshes) {
            const n = m.name.toLowerCase();
            if (n.includes('handle')) m.material.color.set(next.trim);
            else if (n.includes('wheel')) m.material.color.set(next.wheels);
        }
        // Stickers only: repaint the box; anything else: rebuild the kit.
        const shape = (l) => lookKey({ ...l, stickers: null });
        if (this.kit && prev && shape(prev) === shape(next)) { this.kit.repaint(next); return; }
        if (this.kit) {
            // Free the old parts a moment later: the renderer may still have
            // them queued (pipelines compile async on the first frames).
            const old = this.kit;
            this.mesh.remove(old.group);
            setTimeout(() => old.dispose(), 2000);
        }
        this.kit = typeof document !== 'undefined' ? buildKit(next) : null;
        if (this.kit) this.mesh.add(this.kit.group);
    }

    setColor(color) {
        if (!color || color === this.color) return;
        this.color = color;
        if (this.board && this.board.material) {
            this.board.material.color.set(this.color);
        }
    }

    dispose() {
        // Disconnect rider if any
        if (this.rider) {
            this.dismount();
        }

        if (this.engineSound) {
            this.engineSound.stop();
            this.engineSound = null;
        }

        // Remove prompt label
        if (this.label && this.label.element && this.label.element.parentNode) {
            this.label.element.parentNode.removeChild(this.label.element);
        }

        // Remote physics body
        if (this.body && this.physicsWorld) {
            this.physicsWorld.world.removeBody(this.body);
        }

        // Remove mesh from scene
        if (this.mesh && this.mesh.parent) {
            this.mesh.parent.remove(this.mesh);
        }

        // Dispose geometries and materials for memory management
        this.mesh.traverse((child) => {
            if (child.isMesh) {
                if (child.geometry) child.geometry.dispose();
                if (child.material) {
                    if (Array.isArray(child.material)) {
                        child.material.forEach(m => m.dispose());
                    } else {
                        child.material.dispose();
                    }
                }
            }
        });
    }

    createPhysics() {
        if (!this.physicsWorld) return;

        // Simple sphere for scooter physics
        const shape = new CANNON.Sphere(0.5);
        this.body = new CANNON.Body({
            mass: 5,
            shape: shape,
            material: this.physicsWorld.frogMaterial,
            linearDamping: 0.9,
            angularDamping: 0.99,
            fixedRotation: true
        });

        this.body.position.set(0, 1, 0);
        this.physicsWorld.world.addBody(this.body);

        // Remember what we ran into (static world only: walls, poles, trees,
        // parked cars). Floors and curb tops are ignored by their normal.
        this.body.addEventListener('collide', (e) => {
            const other = e.body;
            if (!other || other.mass > 0 || !this.rider) return;
            const c = e.contact;
            let nx = c.ni.x, ny = c.ni.y, nz = c.ni.z;
            if (c.bi === this.body) { nx = -nx; ny = -ny; nz = -nz; } // normal from the obstacle to us
            if (Math.abs(ny) > .5) return;
            const l = Math.hypot(nx, nz);
            if (l < 1e-4) return;
            this.contacts.push({ x: nx / l, z: nz / l });
        });
    }

    createPromptLabel() {
        const div = document.createElement('div');
        div.className = 'scooter-prompt';
        div.textContent = 'Press E to ride';
        div.style.cssText = `
            color: white;
            background: rgba(0,0,0,0.7);
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 12px;
            font-family: sans-serif;
            white-space: nowrap;
            opacity: 0;
            transition: opacity 0.2s;
        `;
        this.promptLabel = new CSS2DObject(div);
        this.promptLabel.position.set(0, 1.5, 0);
        this.mesh.add(this.promptLabel);
    }

    setHighlight(on) {
        this.isHighlighted = on;
        if (this.promptLabel && this.promptLabel.element) {
            this.promptLabel.element.style.opacity = on ? '1' : '0';
        }
    }

    // === SIMPLIFIED MOUNT ===
    mount(frog) {
        if (this.rider) return false;

        this.rider = frog;
        frog.isRidingScooter = true;
        frog.currentScooter = this;
        // The rider's own body sits inside the scooter's: without this the
        // solver shoves it out every step, which made the frog bounce up.
        if (frog.body) { frog.body.collisionResponse = false; frog.body.velocity.set(0, 0, 0); }
        frog.jiggleOffset = 0;
        this.wreck = null; this.stun = 0; this.push.set(0, 0, 0); this.contacts.length = 0;
        this.wob.p = this.wob.r = this.wob.vp = this.wob.vr = 0;
        this.prevVy = 0;
        if (frog.laserLine) frog.laserLine.visible = false; // tongue aim line would freeze in place
        if (frog.laserDot) frog.laserDot.visible = false;

        // Reset velocity
        this.velocity = 0;

        // Get initial facing angle from frog's current rotation
        this.facingAngle = frog.mesh.rotation.y;

        // Keep frog legs visible while riding
        // (Previously we hid them, but user wants to see legs)

        // Hide prompt
        this.setHighlight(false);

        // Position frog on scooter immediately
        this.updateRiderPosition();

        // Play mount sound
        if (this.audio) {
            this.audio.playSpatial('scooter_mount', this.mesh.position);

            // Start engine sound (attached to scooter mesh so it follows)
            if (!this.engineSound) {
                this.engineSound = this.audio.playSpatialAttached('scooter_engine', this.mesh, { loop: true, volume: 0.3, refDistance: 8 });
            }
        }


        return true;
    }

    // === SIMPLIFIED DISMOUNT ===
    dismount() {
        if (!this.rider) return;

        const frog = this.rider;

        // Restore frog legs visibility
        if (frog.leftLeg) frog.leftLeg.visible = true;
        if (frog.rightLeg) frog.rightLeg.visible = true;

        // Reset leg positions and rotations to original
        if (frog.leftLeg && frog.leftLegBasePos) {
            frog.leftLeg.position.copy(frog.leftLegBasePos);
            frog.leftLeg.rotation.set(0, 0, 0);
        }
        if (frog.rightLeg && frog.rightLegBasePos) {
            frog.rightLeg.position.copy(frog.rightLegBasePos);
            frog.rightLeg.rotation.set(0, 0, 0);
        }
        // Reset ass meshes
        if (frog.assLeft && frog.assLeftBasePos) {
            frog.assLeft.position.copy(frog.assLeftBasePos);
        }
        if (frog.assRight && frog.assRightBasePos) {
            frog.assRight.position.copy(frog.assRightBasePos);
        }

        // Position frog beside scooter
        const offset = new THREE.Vector3(1.5, 0, 0);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.facingAngle);

        frog.mesh.position.copy(this.mesh.position);
        frog.mesh.position.add(offset);
        frog.mesh.position.y += 0.5;

        // Sync physics body
        if (frog.body) {
            frog.body.collisionResponse = true;
            frog.body.position.copy(frog.mesh.position);
            frog.body.velocity.set(0, 5, 0); // Small upward boost
        }

        // Clear riding state
        frog.isRidingScooter = false;
        frog.currentScooter = null;
        this.rider = null;

        // Stop engine sound
        if (this.engineSound) {
            this.engineSound.stop();
            this.engineSound = null;
        }

        // Play dismount sound (re-use mount or just let it be)
        if (this.audio) {
            this.audio.playSpatial('scooter_mount', this.mesh.position, { playbackRate: 0.8 });
        }


    }

    updateRiderPosition() {
        if (!this.rider) return;

        // Match scooter orientation exactly
        this.rider.mesh.quaternion.copy(this.mesh.quaternion);

        // ONLY move the rider if it's the local player. 
        // For remote players, they are moved by network interpolation, 
        // and the scooter follows THEM.
        if (this.rider.isLocal) {
            // Calculate world-up offset based on current tilt
            const localUp = new THREE.Vector3(0, Config.scooterRiderY, 0).applyQuaternion(this.mesh.quaternion);
            this.rider.mesh.position.copy(this.mesh.position).add(localUp);
        } else {
            // Squash for remote visual
            this.rider.mesh.scale.y = 0.75;
        }

        // Apply leg position offsets while riding
        if (this.rider.leftLeg && this.rider.leftLegBasePos) {
            this.rider.leftLeg.position.x = this.rider.leftLegBasePos.x + Config.scooterLegOffsetX;
            this.rider.leftLeg.position.y = this.rider.leftLegBasePos.y + Config.scooterLegOffsetY;
            this.rider.leftLeg.position.z = this.rider.leftLegBasePos.z + Config.scooterLegOffsetZ;

            this.rider.leftLeg.rotation.x = Config.scooterLegRotationX;
            this.rider.leftLeg.rotation.y = Config.scooterLegRotationY + (this.steerAmount * 0.4);
            this.rider.leftLeg.rotation.z = Config.scooterLegRotationZ + (this.steerAmount * 0.1);
        }
        if (this.rider.rightLeg && this.rider.rightLegBasePos) {
            this.rider.rightLeg.position.x = this.rider.rightLegBasePos.x - Config.scooterLegOffsetX;
            this.rider.rightLeg.position.y = this.rider.rightLegBasePos.y + Config.scooterLegOffsetY;
            this.rider.rightLeg.position.z = this.rider.rightLegBasePos.z + Config.scooterLegOffsetZ;

            this.rider.rightLeg.rotation.x = Config.scooterLegRotationX;
            this.rider.rightLeg.rotation.y = -Config.scooterLegRotationY + (this.steerAmount * 0.4);
            this.rider.rightLeg.rotation.z = -Config.scooterLegRotationZ - (this.steerAmount * 0.1);
        }

        // Apply ass/butt offsets (pull them in/down to look like sitting)
        if (this.rider.assLeft && this.rider.assLeftBasePos) {
            this.rider.assLeft.position.y = this.rider.assLeftBasePos.y + Config.scooterAssOffsetY;
            this.rider.assLeft.position.z = this.rider.assLeftBasePos.z + Config.scooterAssOffsetZ;
        }
        if (this.rider.assRight && this.rider.assRightBasePos) {
            this.rider.assRight.position.y = this.rider.assRightBasePos.y + Config.scooterAssOffsetY;
            this.rider.assRight.position.z = this.rider.assRightBasePos.z + Config.scooterAssOffsetZ;
        }

        // Also sync frog's physics body position (so camera follows correctly)
        if (this.rider.body) {
            this.rider.body.position.set(
                this.rider.mesh.position.x,
                this.rider.mesh.position.y,
                this.rider.mesh.position.z
            );
            // Move with the scooter so nothing reads a bogus fall/bounce.
            if (this.rider.isLocal && this.body) this.rider.body.velocity.copy(this.body.velocity);
        }
    }

    // === SIMPLIFIED UPDATE ===
    update(dt, input, terrainMeshes) {
        this.kit?.update(dt, this.velocity, this.steerAmount);
        // Engine: revs (pitch) and loudness follow speed.
        const eng = this.engineSound?.source;
        if (eng && this.engineSound.isPlaying) {
            const k = Math.min(1.25, Math.abs(this.velocity || 0) / Config.scooterSpeed), t = this.engineSound.context.currentTime;
            const loud = this.rider?.isLocal && this.world?.deliveries?.effects?.exhaust; // Ekzos Racing: lower, louder, angrier
            eng.playbackRate.setTargetAtTime((loud ? .66 : .78) + k * (loud ? .75 : .55) + (this.nos?.burst > 0 ? .25 : 0), t, .1);
            this.engineSound.gain.gain.setTargetAtTime((.16 + k * .16) * (loud ? 1.1 : .5), t, .15);
        }
        // Parked on the garage turntable: the garage poses it.
        if (this.showroom) { this.velocity = 0; return; }
        // Sync mesh to physics body when not riding
        if (!this.rider || !this.rider.isLocal) {
            // REMOTE FOLLOW LOGIC
            if (this.rider && this.rider.mesh) {
                // Follow rider position (with offset for sitting)
                this.mesh.position.copy(this.rider.mesh.position);
                this.mesh.position.y -= Config.scooterRiderY || 0.6;
                this.facingAngle = this.rider.facingAngle;

                // Sync velocity for wheels and dust
                if (this.rider.remoteVelocity) {
                    this.velocity = this.rider.remoteVelocity.length();
                } else {
                    this.velocity = 0;
                }

                // Decode steer amount from rider if available
                this.steerAmount = this.rider.remoteSteerAmount || 0;
            } else if (this.body) {
                this.mesh.position.copy(this.renderPosition());
            }

            // Align to ground (including remote)
            const banking = -this.steerAmount * Config.scooterBanking * (Math.abs(this.velocity) / Config.scooterSpeed);
            if (terrainMeshes && terrainMeshes.length > 0) {
                this.alignWithTerrain(terrainMeshes, dt, banking);
            } else {
                // No terrain meshes provided - fallback to rider's Y position
                if (this.rider && this.rider.mesh) {
                    this._lastGroundY = this.rider.mesh.position.y - (Config.scooterRiderY || 0.6);
                }
            }

            this.contacts.length = 0;
            if (!this.rider) this.updateWreck(dt);
            this.applyPose(dt);
            this.animateWheels(dt);
            this.spawnDustParticles(dt);
            return;
        }

        // === RIDING LOGIC ===
        this.impactCooldown = Math.max(0, this.impactCooldown - dt);
        this.stun = Math.max(0, this.stun - dt);

        // What did the last physics step do to us? Walls first...
        if (this.contacts.length) {
            let best = null, bestVn = 0;
            for (const n of this.contacts) {
                const vn = -(this.cmd.x * n.x + this.cmd.z * n.z);
                if (vn > bestVn) { bestVn = vn; best = n; }
            }
            this.contacts.length = 0;
            // Scraping along a wall bleeds some speed and turns you parallel
            // to it, so you slide off instead of grinding to a halt.
            const bv = this.body.velocity;
            const along = bv.x * Math.sin(this.facingAngle) + bv.z * Math.cos(this.facingAngle);
            if (along < this.velocity && this.velocity > 0) this.velocity = Math.max(along, this.velocity - (2 + bestVn * 2.5) * dt);
            if (best && this.velocity > 1 && bestVn < 2.5) {
                const tx = this.cmd.x + best.x * bestVn, tz = this.cmd.z + best.z * bestVn;
                if (Math.hypot(tx, tz) > .5) this.facingAngle += wrapAngle(Math.atan2(tx, tz) - this.facingAngle) * Math.min(1, dt * 4);
            }
            if (best && bestVn > 2.5 && this.impactCooldown <= 0) {
                this.impact(best, bestVn, 'wall');
                if (!this.rider) return; // wiped out
            }
        }
        // ...then landings: suspension squash, and big drops hurt or throw you.
        const vy = this.body.velocity.y;
        if (this.prevVy < -6 && vy > this.prevVy + 4) {
            const fall = -this.prevVy;
            this.dip = Math.min(.32, fall * .016);
            this.kickWobble(-.02 - fall * .004, (Math.random() - .5) * fall * .006);
            this.particles?.spawnLandingDust?.(this.mesh.position.clone().setY(this.mesh.position.y - .45), Math.min(14, fall * .5), '#ffffff');
            if (fall > 27) { this.prevVy = 0; this.wipeout(null, fall * .55); return; }
            if (fall > 15) { this.rider.hurt?.((fall - 15) * 2.2, 'fall'); this.stun = .25; this.world?.triggerScreenShake?.(.12, .2); }
        }
        this.prevVy = vy;
        this.hitNpcs();
        if (!this.rider) return;
        // Into the river (or the sea): the scooter sinks, the frog swims.
        const surface = waterSurfaceAt(this.body.position.x, this.body.position.z);
        if (surface !== null && this.body.position.y < surface - .25) {
            this.world?.showToast?.('Splash! Your scooter is in the water. Call another from your phone.');
            this.world?.audio?.playSpatial?.('splash_step', this.mesh.position.clone(), { volume: 1 });
            this.wipeout(null, 2, true);
            return;
        }

        // Get input (none while you're still wobbling from a hit)
        const control = this.stun <= 0;
        const forward = !control ? 0 : input.keys.forward ? 1 : (input.keys.backward ? -1 : 0);
        const turn = !control ? 0 : input.keys.left ? 1 : (input.keys.right ? -1 : 0);
        const jump = control && input.keys.jump;

        // Upgrades (garage): nitro, disc brakes, rain tyres, racing exhaust; the battery.
        const fx = this.world?.deliveries?.effects || {}, battery = this.world?.battery;
        const rain = this.world?.environment?.state?.rain || 0, wet = fx.tyres ? 0 : rain;
        const nosOn = this.updateNitro(dt, fx, control && input.keys.dive, battery);
        const flat = battery?.empty;
        const boost = (fx.scooter || 1) * (fx.exhaust ? 1.06 : 1) * (nosOn ? 1.45 : 1) * (flat ? .25 : 1);
        const push = nosOn ? 1 : forward; // nitro drives you on even off the throttle
        const before = this.velocity;
        // Acceleration/Deceleration
        if (push !== 0) {
            const braking = Math.sign(push) !== Math.sign(this.velocity) && Math.abs(this.velocity) > .3;
            const rate = braking ? Config.scooterAcceleration * [1, 2.2, 3][fx.brakes || 0] * (1 - .4 * wet) : Config.scooterAcceleration * (fx.scooter || 1) * (nosOn ? 2.6 : 1);
            this.velocity += push * rate * dt;
            const top = Config.scooterSpeed * boost;
            if (this.velocity > top) this.velocity = Math.max(top, before - 7 * dt); // after a nitro burst: ease back down
            this.velocity = Math.max(-Config.scooterSpeed * 0.5, this.velocity);
            // Flood water: the scooter crawls (a swimming frog is faster); rain tyres push through.
            if ((this.world?.flood?.depthAt(this.mesh.position.x, this.mesh.position.z) || 0) > .3) this.velocity = THREE.MathUtils.clamp(this.velocity, -2, Config.scooterSpeed * (fx.tyres ? .65 : .3));
        } else {
            // Decelerate
            if (Math.abs(this.velocity) > 0.1) {
                this.velocity -= Math.sign(this.velocity) * Config.scooterDeceleration * dt;
            } else {
                this.velocity = 0;
            }
        }

        // Battery: what you ride comes off the charge (nitro x3, the exhaust a bit more).
        battery?.drain(Math.abs(this.velocity) * dt, (nosOn ? 3 : 1) * (fx.exhaust ? 1.1 : 1));
        if (fx.exhaust) this.exhaustEffects(dt);

        // Steering (only when moving); worn tyres slip in the rain
        if (Math.abs(this.velocity) > 0.5) {
            const turnDir = this.velocity > 0 ? 1 : -1;
            this.facingAngle += turn * Config.scooterTurnSpeed * dt * turnDir * (1 - .3 * wet);
        }

        // Store current steering for leg animation
        this.steerAmount = turn;

        // Apply movement using VELOCITY (not position) so physics collisions work!
        if (this.body) {
            // Calculate velocity direction
            this.push.multiplyScalar(Math.max(0, 1 - dt * 5));
            const velX = Math.sin(this.facingAngle) * this.velocity + this.push.x;
            const velZ = Math.cos(this.facingAngle) * this.velocity + this.push.z;
            this.cmd.set(velX, 0, velZ);

            // Set horizontal velocity (preserve vertical velocity for gravity/jumping)
            this.body.velocity.x = velX;
            this.body.velocity.z = velZ;

            // Update jump cooldown
            if (this.jumpCooldown > 0) {
                this.jumpCooldown -= dt;
            }

            // Jump - require grounded (low y velocity) AND cooldown expired
            const isGrounded = Math.abs(this.body.velocity.y) < 1.0 && this.isGrounded;
            if (jump && isGrounded && this.jumpCooldown <= 0) {
                this.body.velocity.y = 10;
                this.jumpCooldown = 0.5; // 500ms cooldown
            }
        }

        // Sync mesh to physics (interpolated between fixed steps: smooth at any refresh rate)
        this.mesh.position.copy(this.renderPosition());

        // Face movement direction - handled by terrain alignment quaternion
        // this.mesh.rotation.y = this.facingAngle;

        // Banking (Lean into turns) - Applied as a local Z rotation later or merged
        const banking = -this.steerAmount * Config.scooterBanking * (Math.abs(this.velocity) / Config.scooterSpeed);

        // Align with Terrain
        if (terrainMeshes) {
            this.alignWithTerrain(terrainMeshes, dt, banking);
        } else {
            // Fallback if no terrain meshes provided
            this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, banking, dt * 8);
        }

        // Rotate handle with steering
        if (this.handle) {
            this.handle.rotation.y = this.steerAmount * Config.scooterMaxTurn;
        }

        // Update visual children
        this.applyPose(dt);
        this.updateRiderPosition();
        this.animateWheels(dt);
        this.spawnDustParticles(dt);

        // Update engine sound pitch/volume based on velocity
        if (this.engineSound && this.rider) {
            const speedFactor = Math.abs(this.velocity) / Config.scooterSpeed;
            this.engineSound.setPlaybackRate(0.8 + speedFactor * 0.7);
            this.engineSound.setVolume(0.2 + speedFactor * 0.4);
        }
    }

    alignWithTerrain(terrainMeshes, dt, extraRoll = 0) {
        // Raycast down from slightly above the scooter
        const hOffset = (!this.rider || !this.rider.isLocal) ? 3.0 : 1.5;
        const rayOrigin = this.mesh.position.clone().add(new THREE.Vector3(0, hOffset, 0));
        const rayDir = new THREE.Vector3(0, -1, 0);
        this.raycaster.set(rayOrigin, rayDir);
        this.raycaster.far = hOffset + 2.0;

        const intersects = this.raycaster.intersectObjects(terrainMeshes, true);

        if (intersects.length > 0) {
            const dist = intersects[0].distance;
            this.isGrounded = dist < (hOffset + 1.0);
            this._lastGroundY = intersects[0].point.y;

            if (intersects[0].face) {
                const normal = hitNormal(intersects[0]);
                this.terrainNormal.lerp(normal, dt * 15);
            }
        } else {
            this.isGrounded = false;
        }

        if (!this.isGrounded) {
            this.terrainNormal.lerp(new THREE.Vector3(0, 1, 0), dt * 2);
        }

        // Calculate basis vectors
        const forward = new THREE.Vector3(Math.sin(this.facingAngle), 0, Math.cos(this.facingAngle));
        const right = new THREE.Vector3().crossVectors(this.terrainNormal, forward).normalize();
        const adjustedForward = new THREE.Vector3().crossVectors(right, this.terrainNormal);

        const matrix = new THREE.Matrix4();
        matrix.makeBasis(right, this.terrainNormal, adjustedForward);
        this.targetQuaternion.setFromRotationMatrix(matrix);

        if (extraRoll !== 0) {
            const rollQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), extraRoll);
            this.targetQuaternion.multiply(rollQuat);
        }

        this.alignQuat.slerp(this.targetQuaternion, Math.min(1, dt * 15));
        this.mesh.quaternion.copy(this.alignQuat);
    }

    // ---- crash physics ---------------------------------------------------

    kickWobble(pitch, roll) {
        this.wob.vp += pitch * 60;
        this.wob.vr += roll * 60;
    }

    // Terrain pose + suspension wobble + wreck tumble.
    applyPose(dt) {
        const w = this.wob, h = Math.min(dt, .05);
        w.vp += (-140 * w.p - 11 * w.vp) * h; w.vr += (-140 * w.r - 11 * w.vr) * h;
        w.p = THREE.MathUtils.clamp(w.p + w.vp * h, -.6, .6);
        w.r = THREE.MathUtils.clamp(w.r + w.vr * h, -.6, .6);
        this.dip *= Math.max(0, 1 - dt * 9);
        this.mesh.quaternion.copy(this.alignQuat);
        if (this.wreck) this.mesh.quaternion.multiply(_q1.setFromEuler(_e1.set(this.wreck.pitch, 0, this.wreck.roll)));
        this.mesh.quaternion.multiply(_q2.setFromEuler(_e1.set(w.p, 0, w.r)));
        let drop = this.dip;
        if (this.wreck) drop += Math.abs(Math.sin(this.wreck.roll)) * .22; // lying on its side
        this.mesh.position.y -= drop;
    }

    // We hit something solid at speed vn (into its surface along normal n).
    impact(n, vn, source = 'wall') {
        this.impactCooldown = .3;
        if (vn > 3) this.audio?.playSpatial?.('crash', this.mesh.position, { volume: Math.min(1.3, .35 + vn / 14), refDistance: 7 });
        const speed = Math.max(Math.hypot(this.cmd.x, this.cmd.z), vn, .01);
        const frontal = Math.min(1, vn / speed); // 1 = head-on, 0 = scrape
        const pos = this.mesh.position;
        const into = new THREE.Vector3(-n.x, 0, -n.z);
        if (this.rider && vn >= 11 && frontal > .55) { this.wipeout(n, vn); return; }

        // Bounce off: keep (some of) the slide along the surface, rebound off it.
        const tx = this.cmd.x + n.x * vn, tz = this.cmd.z + n.z * vn;
        const rebound = vn * (.3 + .2 * frontal);
        this.push.set(n.x * rebound, 0, n.z * rebound);
        const fx = Math.sin(this.facingAngle), fz = Math.cos(this.facingAngle);
        this.velocity = (tx * fx + tz * fz) * .7;
        // A glancing hit steers you along the wall.
        if (frontal < .9 && Math.hypot(tx, tz) > 1 && this.velocity >= 0) {
            this.facingAngle += wrapAngle(Math.atan2(tx, tz) - this.facingAngle) * .5 * (1 - frontal);
        }
        this.stun = .12 + vn * .035;
        const side = Math.sign(fx * n.z - fz * n.x) || 1;
        this.kickWobble(-(.04 + vn * .02) * frontal, side * (.03 + vn * .014) * (1 - frontal * .5));
        this.particles?.spawnPunchImpact?.(pos.clone().addScaledVector(into, .6), into);
        if (vn > 5) this.world?.triggerScreenShake?.(.06 + vn * .012, .2);
        this.audio?.playSpatial('punch', pos, { volume: Math.min(.9, .2 + vn / 14), playbackRate: 1.25 });
        if (vn > 7 && this.rider) this.rider.hurt?.((vn - 7) * 2.2, 'crash');
    }

    // Nitro (garage upgrade): a full charge gives a burst; it refills after.
    // Returns whether it's burning right now.
    updateNitro(dt, fx, pressed, battery) {
        const lvl = fx.nitro || 0;
        this.nos ||= { charge: 1, burst: 0 };
        const n = this.nos;
        if (!lvl) { n.burst = 0; this.nitroFlame(false, dt); return false; }
        const dur = [0, 2, 2.6, 3.2][lvl], refill = [0, 15, 12, 9][lvl];
        if (n.burst > 0) { n.burst -= dt; n.charge = Math.max(0, n.burst / dur); }
        else n.charge = Math.min(1, n.charge + dt / refill);
        if (pressed && n.burst <= 0 && n.charge >= 1 && !battery?.empty) {
            n.burst = dur;
            this.audio?.playSpatial?.('car_by', this.mesh.position, { volume: 1.1, playbackRate: 1.5 });
            this.world?.triggerScreenShake?.(.1, .25);
        }
        const on = n.burst > 0;
        this.nitroFlame(on, dt);
        return on;
    }
    // Blue flames out of the exhaust while it burns.
    nitroFlame(on, dt) {
        if (!this.flame && on && this.mesh) {
            const g = this.flame = new THREE.Group();
            const outer = new THREE.MeshBasicNodeMaterial({ color: 0x3aa8ff }), inner = new THREE.MeshBasicNodeMaterial({ color: 0xe8fbff });
            for (const [mat, r, l] of [[outer, .16, .9], [inner, .08, .55]]) {
                const cone = new THREE.Mesh(new THREE.ConeGeometry(r, l, 8).rotateX(-Math.PI / 2).translate(0, 0, -l / 2), mat);
                cone.raycast = () => {}; g.add(cone);
            }
            g.position.set(.22, .32, -.78);
            this.mesh.add(g);
        }
        if (!this.flame) return;
        this.flame.visible = on;
        if (on) this.flame.scale.set(1, 1, .8 + Math.random() * .6);
    }
    // Ekzos Racing: frogs nearby jump out of the way; a cop nearby may take an interest.
    exhaustEffects(dt) {
        this.exhaustIn = (this.exhaustIn || 0) - dt;
        if (this.exhaustIn > 0 || Math.abs(this.velocity) < 6) return;
        this.exhaustIn = .6;
        const w = this.world, pos = this.mesh.position, npcs = w?.npcs;
        npcs?.emitEvent?.({ type: 'panic', position: pos.clone(), severity: 0, radius: 7, priority: 0 });
        if (Math.abs(this.velocity) < 12 || performance.now() < (this.noticedAt || 0)) return;
        const near = (npcs?.cops || []).some(c => c.active && c.body.position.distanceTo(pos) < 25)
            || (w?.traffic?.vehicles || []).some(v => v.active && v.type === 'police' && Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z) < 35);
        if (near) {
            this.noticedAt = performance.now() + 45000;
            w.wanted?.report?.('exhaust-' + Date.now(), 1);
            w.showToast?.('🚓 Ekzos bising! The police noticed you.');
        }
    }
    // Crash Guard (garage upgrade): bars that take a hit that would have
    // thrown you off. Returns true if it saved you.
    guardSaves(strength, n) {
        const lvl = this.world?.deliveries?.effects?.guard || 0;
        if (!lvl || !this.rider || strength > [0, 14, 21, 30][lvl]) return false;
        this.velocity *= .3; this.stun = Math.max(this.stun, .55);
        if (n) this.push.set(n.x * 5, 0, n.z * 5);
        this.kickWobble(-.08, (Math.random() - .5) * .3);
        this.particles?.spawnPunchImpact?.(this.mesh.position.clone(), new THREE.Vector3(0, 1, 0));
        this.audio?.playSpatial?.('crash', this.mesh.position, { volume: .7 });
        if (performance.now() > (this.guardToastAt || 0)) { this.guardToastAt = performance.now() + 6000; this.world?.showToast?.('🛡️ Crash Guard saved you!'); }
        return true;
    }

    // Too hard: the rider goes over the handlebars and the scooter cartwheels.
    wipeout(n, strength, force = false) {
        if (!force && this.guardSaves(strength, n)) return;
        const frog = this.rider;
        const fwd = new THREE.Vector3(Math.sin(this.facingAngle), 0, Math.cos(this.facingAngle));
        const speed = Math.max(Math.abs(this.velocity), strength);
        const pos = this.mesh.position.clone();
        this.dismount();
        if (frog?.body && !frog.isDead) {
            const vel = n
                ? new THREE.Vector3(fwd.x * speed * .25 + n.x * (2 + strength * .25), 7 + strength * .45, fwd.z * speed * .25 + n.z * (2 + strength * .25))
                : new THREE.Vector3(fwd.x * speed * .7, 6 + strength * .3, fwd.z * speed * .7);
            frog.body.position.set(pos.x, pos.y + 1.1, pos.z);
            frog.crashOff?.(vel, strength, 'scooter');
        }
        const away = n
            ? new THREE.Vector3(n.x, 0, n.z).multiplyScalar(strength * .35).addScaledVector(fwd, -strength * .05)
            : fwd.clone().multiplyScalar(speed * .5);
        this.wreckOut(away, strength);
        this.particles?.spawnPunchImpact?.(pos, fwd);
        this.world?.triggerScreenShake?.(.3 + strength * .02, .35);
        this.audio?.playSpatial('punch', pos, { volume: 1, playbackRate: .8 });
    }

    // Send an empty scooter tumbling (wipeout, or traffic ploughing into it).
    wreckOut(vel, strength) {
        if (this.rider || !this.body) return;
        this.body.velocity.set(vel.x, Math.max(this.body.velocity.y, 3 + strength * .25), vel.z);
        this.velocity = 0; this.push.set(0, 0, 0);
        this.wreck = {
            time: 0, pitch: 0, roll: 0, landed: false,
            spin: (5 + strength * .55) * (Math.random() < .25 ? -1 : 1),
            yawSpin: (Math.random() - .5) * (2 + strength * .3),
            rollTarget: (Math.random() < .5 ? -1 : 1) * Math.PI / 2,
        };
    }

    updateWreck(dt) {
        const k = this.wreck;
        if (!k) return;
        k.time += dt;
        if (!k.landed) {
            k.pitch += k.spin * dt;
            k.roll += (k.rollTarget * .4 - k.roll) * Math.min(1, dt * 3);
            this.facingAngle += k.yawSpin * dt;
            if (k.time > .3 && this.isGrounded && Math.abs(this.body.velocity.y) < 2) {
                k.landed = true;
                k.pitchTarget = Math.round(k.pitch / TAU) * TAU;
                this.particles?.spawnLandingDust?.(this.mesh.position.clone().setY(this.mesh.position.y - .45), 10, '#ffffff');
                this.audio?.playSpatial('land', this.mesh.position, { volume: .6 });
                this.kickWobble(.05, 0);
            }
        } else {
            k.pitch += (k.pitchTarget - k.pitch) * Math.min(1, dt * 10);
            k.roll += (k.rollTarget - k.roll) * Math.min(1, dt * 7);
            this.body.velocity.x *= Math.max(0, 1 - dt * 4); // scrapes to a stop
            this.body.velocity.z *= Math.max(0, 1 - dt * 4);
        }
    }

    // Riding into frogs on the street knocks them flying (and slows you down).
    hitNpcs() {
        const npcs = this.world?.npcs;
        if (!npcs || !this.rider?.isLocal) return;
        const p = this.body.position, vx = this.cmd.x, vz = this.cmd.z;
        const now = performance.now();
        for (const npc of npcs.all) {
            if (!npc.active || npc.down || !npc.body) continue;
            const q = npc.body.position;
            if (Math.abs(q.y - p.y) > 1.6) continue;
            const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
            if (d > 1.3 || d < 1e-3) continue;
            const closing = (vx * dx + vz * dz) / d;
            if (closing < 3 || now < (npc.scooterHitUntil || 0)) continue;
            npc.scooterHitUntil = now + 700;
            const dir = new THREE.Vector3(vx, 0, vz).normalize().multiplyScalar(.6).add(new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(.4)).normalize();
            if (!npc.knock(dir, .45 + closing / 13, SCOOTER_HIT, 6 + closing * 2.4)) continue;
            const at = npc.mesh.position;
            if (closing > 7) this.world.blood?.spray(at, dir, .4 + closing / 12);
            this.particles?.spawnPunchImpact?.(at, dir);
            this.world.triggerScreenShake?.(.08 + closing * .01, .2);
            this.audio?.playSpatial('punch', at, { volume: Math.min(1, .3 + closing / 15) });
            // The scooter takes the hit too.
            this.velocity *= closing > 12 ? .35 : .6;
            this.kickWobble(-.05 - closing * .012, (Math.random() - .5) * .12);
            this.stun = Math.max(this.stun, .1 + closing * .015);
            if (npc.role === 'cop') this.world.wanted?.report('cop-scooter-' + now, 1);
            else if (closing > 6) npcs.emitEvent({ type: 'melee', position: new THREE.Vector3(q.x, q.y, q.z), victim: npc, attacker: 'player', severity: 1 });
            if (closing > 15 && Math.random() < .6) { this.wipeout(null, closing * .8); return; }
        }
    }

    animateWheels(dt) {
        this.wheelRotation += this.velocity * Config.scooterWheelSpeed * dt;
        const wheels = [this.wheels.backLeft, this.wheels.backRight, this.wheels.frontLeft, this.wheels.frontRight];
        wheels.forEach(wheel => {
            if (wheel) wheel.rotation.x = this.wheelRotation;
        });
    }

    spawnDustParticles(dt) {
        if (!this.particles || !Config.vfxEnabled) return;
        if (Math.abs(this.velocity) < 2) return;

        this._dustTimer = (this._dustTimer || 0) + dt;
        if (this._dustTimer > 0.1 && this.isGrounded) {
            this._dustTimer = 0;
            const pos = this.mesh.position.clone();

            // Determine dust Y position
            // Priority: detected ground > rider mesh Y > scooter mesh Y - offset
            if (this._lastGroundY !== null && this._lastGroundY !== undefined) {
                pos.y = this._lastGroundY;
            } else if (this.rider && this.rider.mesh) {
                // Use rider's Y minus approximate standing height
                pos.y = this.rider.mesh.position.y - (Config.scooterRiderY || 0.5);
            } else {
                // Last resort: use scooter mesh position with offset
                pos.y = this.mesh.position.y - 0.5;
            }

            this.particles.spawnWalkDust(pos, this.color || '#ffffff');
        }
    }

    dispose() {
        if (this.body && this.physicsWorld) {
            this.physicsWorld.world.removeBody(this.body);
        }
        if (this.mesh.parent) {
            this.mesh.parent.remove(this.mesh);
        }
    }
}
