import * as THREE from 'three/webgpu';
import { hitNormal } from './HitNormal.js';
import * as CANNON from 'cannon-es';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three-stdlib';
import { Config } from './Config.js';
import { Scooter } from './Scooter.js';
import { toonFromStandard, toonMaterial } from './ToonStyle.js';
import { buildPiece, SLOTS, itemInfo } from './Fits.js';

// Shared objects for efficient target acquisition
const _raycaster = new THREE.Raycaster();
const _tmpGlideDir = new THREE.Vector3();
const _tmpGlideNormal = new THREE.Vector3();
const _tmpTumbleQ = new THREE.Quaternion();
const _mouthRaycaster = new THREE.Raycaster();
const _tmpV3 = new THREE.Vector3();
const _tmpV3_2 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector2();

function ndcToPx(ndc, w, h) {
    return new THREE.Vector2(
        (ndc.x * 0.5 + 0.5) * w,
        (1 - (ndc.y * 0.5 + 0.5)) * h
    );
}

function worldToScreenPx(worldPos, camera, w, h) {
    // Project requires a copy or will modify in-place? Actually project returns new vector but uses internally as well.
    // three.js docs: .project(camera) projects this vector from world space to NDC space.
    const p = _tmpV3_2.copy(worldPos).project(camera);
    return ndcToPx(p, w, h);
}

export class Frog {
    static modelGeometry = null;
    static drawingModelGeometry = null;
    static loader = (() => {
        const l = new GLTFLoader();
        l.setMeshoptDecoder(MeshoptDecoder);
        return l;
    })();

    static setLoaderManager(manager) {
        Frog.loader = new GLTFLoader(manager);
        Frog.loader.setMeshoptDecoder(MeshoptDecoder);
    }

    constructor(id, color, physicsWorld, isLocal = false) {
        this.id = id;
        this.isLocal = isLocal;
        this.color = color;

        // VISUALS
        this.mesh = new THREE.Group();
        this.bodyMesh = new THREE.Group(); // Normal state
        this.drawingMesh = new THREE.Group(); // Drawing pose
        this.drawingMesh.visible = false;
        this.mesh.add(this.bodyMesh);
        this.mesh.add(this.drawingMesh);

        // Load Normal Model
        if (Frog.modelGeometry) {
            const model = Frog.modelGeometry.clone();
            this.applyColor(model);
            this.bodyMesh.add(model);
        } else {
            Frog.loader.load('/models/frog.glb', (gltf) => {
                if (!gltf || !gltf.scene) return;
                const model = gltf.scene;
                model.scale.set(0.5, 0.5, 0.5);
                model.position.y = -0.6;
                model.rotation.y = Math.PI;
                Frog.modelGeometry = model.clone();
                this.applyColor(model);
                this.bodyMesh.add(model);
            });
        }

        // Load Drawing Pose Model
        if (Frog.drawingModelGeometry) {
            this.initDrawingModel(Frog.drawingModelGeometry.clone());
        } else {
            Frog.loader.load('/models/frog_draw.glb', (gltf) => {
                if (!gltf || !gltf.scene) return;
                const model = gltf.scene;
                model.scale.set(0.5, 0.5, 0.5);
                model.position.y = -0.6;
                model.rotation.y = Math.PI;
                Frog.drawingModelGeometry = model.clone();
                this.initDrawingModel(model);
            }, undefined, (err) => {
                console.error("Drawing pose model error:", err);
                if (this.isLocal && this.world && this.world.showToast) {
                    this.world.showToast('Error loading frog_draw.glb!', 'error');
                }
            });
        }

        // Chat Bubble Support
        this.chatBubbleDiv = document.createElement('div');
        this.chatBubbleDiv.className = 'chat-container';
        this.chatBubble = new CSS2DObject(this.chatBubbleDiv);
        this.chatBubble.position.set(0, 1.5, 0);
        this.mesh.add(this.chatBubble);
        this.chatTimer = null; // Used for mouth animation only now

        // PHYSICS
        if (physicsWorld) {
            const shape = new CANNON.Sphere(0.5);

            if (this.isLocal) {
                this.body = new CANNON.Body({
                    mass: 1, // Dynamic
                    shape: shape,
                    material: physicsWorld.frogMaterial,
                    fixedRotation: true,
                    collisionFilterGroup: physicsWorld.FILTER_FROG,
                    collisionFilterMask: physicsWorld.FILTER_TERRAIN | physicsWorld.FILTER_FROG | physicsWorld.FILTER_INTERACTIVE
                });
                this.body.linearDamping = Config.linearDamping;
            } else {
                // Remote players are KINEMATIC (infinite mass, moved by code)
                // They act as obstacles for the local player
                this.body = new CANNON.Body({
                    type: CANNON.Body.KINEMATIC,
                    shape: shape,
                    material: physicsWorld.frogMaterial,
                    collisionFilterGroup: physicsWorld.FILTER_FROG,
                    collisionFilterMask: physicsWorld.FILTER_TERRAIN | physicsWorld.FILTER_FROG | physicsWorld.FILTER_INTERACTIVE
                });
            }

            this.body.position.set(0, 5, 0);
            this.body.updateMassProperties();
            physicsWorld.world.addBody(this.body);
        } else {
            this.body = null;
        }

        // State
        this.onGround = false;
        this.jumpCooldown = 0;
        this.lastGroundTime = -Infinity;
        this.jumpBufferedUntil = -Infinity;
        this.facingAngle = 0;
        this.moveAnimTimer = 0; // For hopping animation

        // Scooter riding state
        this.isRidingScooter = false;
        this.currentScooter = null;

        // Jiggle physics state
        this.jiggleVelocity = 0;
        this.jiggleOffset = 0;
        this.lastVelocityY = 0;
        this.wasMoving = false;

        // Punch/kick animation state
        this.isPunching = false;
        this.punchProgress = 0;      // 0 to 1 for swing, then back to 0
        this.punchCooldownTimer = 0;

        // VFX state
        this.walkDustTimer = 0;
        this.wasOnGround = false;
        this.particles = null;  // Set by World

        // Health & Combat
        this.health = Config.maxHealth;
        this.isDead = false;
        this.deathTimer = 0;
        this.respawnTimer = 0;
        this.healthBarVisibleTimer = 0; // Timer for health bar visibility
        this.healthBarVisible = false;
        this.isAFK = false; // AFK status (set by server)

        // Underwater / Diving
        this.isUnderwater = false;

        // Tongue mechanics (Reworked - ref1.md spec)
        // New structured state object for 3-phase tongue system
        this.tongue = {
            state: 'idle',              // 'idle' | 'extending' | 'attached' | 'retracting'
            target: null,               // { type, id, object, point, distance, angle }
            lockedPoint: new THREE.Vector3(), // World position locked at fire time
            startTime: 0,               // For duration-based animation
            progress: 0,                // 0-1 animation progress
            cooldownTimer: 0            // Cooldown between uses
        };
        this.tongueStartPos = new THREE.Vector3();  // Mouth position (updates each frame)

        // Tongue proxy collider (invisible mesh for better raycasting)
        const proxyGeo = new THREE.SphereGeometry(0.8, 8, 8);
        const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
        this.tongueProxy = new THREE.Mesh(proxyGeo, proxyMat);
        this.tongueProxy.position.y = 0.5; // Center of body
        this.mesh.add(this.tongueProxy);

        this.flies = 0;                 // Currency
        this.tongueLine = null;         // Visual line
        this.tongueTip = null;          // Visual tip sphere
        this.tongueTube = null;         // Visual tube geometry (for thickness)
        this.laserLine = null;          // Visual laser sight guide
        this.laserDot = null;           // End of laser dot
        this.swing = null;              // Active web swing {anchor, length, ...}
        this.isSwinging = false;        // Track swing state
        this.lockTimer = 0;             // Stability timer
        this.lockedTarget = null;       // Sticky target lock
        this.lastTargetId = null;       // For hysteresis tracking

        // Health Bar UI
        this.healthBarContainer = document.createElement('div');
        this.healthBarContainer.className = 'health-bar-container';
        this.healthBarContainer.style.opacity = '0'; // Hidden by default
        this.healthBarContainer.style.transition = 'opacity 0.3s ease';
        this.healthBarContainer.innerHTML = `
            <div class="health-bar-bg">
                <div class="health-bar-fill"></div>
            </div>
        `;
        this.healthBarFill = this.healthBarContainer.querySelector('.health-bar-fill');
        this.healthBar = new CSS2DObject(this.healthBarContainer);
        this.healthBar.position.set(0, 2.0, 0);
        this.healthBar.visible = false; // own health lives in the HUD; others' is hidden
        this.mesh.add(this.healthBar);

        // Damage Toast Container
        this.damageToasts = [];

        // Name Tag
        this.nameTagDiv = document.createElement('div');
        this.nameTagDiv.className = 'name-tag';
        this.nameTagDiv.textContent = `Frog ${id.substr(0, 4)}`;
        this.nameTag = new CSS2DObject(this.nameTagDiv);
        this.nameTag.position.set(0, 1.2, 0); // Above head, below health bar
        this.mesh.add(this.nameTag);

        this.audio = null; // Set by World

        // Pose/Editor States
        this.isPoserMode = false;
        this.isDrawingPose = false;
    }

    setName(name) {
        this.name = name;
        this.updateNameTag();
    }

    updateNameTag() {
        // Build name tag HTML with optional AFK badge
        let html = `<span>${this.name || 'Frog'}</span>`;
        if (this.isAFK) {
            html += '<span class="afk-badge">AFK</span>';
        }
        this.nameTagDiv.innerHTML = html;
    }

    update(dt, input, lookTarget, cameraOrbitAngle = 0, isPlacing = false) {
        this.updateFit(dt);
        // POSER MODE or DRAWING MODE: Skip all physics/animation updates if enabled
        if (this.isPoserMode || this.isDrawingPose) return;

        // ...

        // Update Punch/Kick Animation
        this.updatePunch(dt, input, isPlacing);

        // Handle scooter riding state FIRST for remote players...
        if (this.isRidingScooter && this.currentScooter) {
            // Seated: no walking hop. (Mounting mid-hop used to freeze the
            // body up to a hop-height above the deck for the whole ride.)
            this.moveAnimTimer = 0;
            this.bodyMesh.position.y = 0;
            // Update health bar and jiggle even while riding
            this.updateHealthBar();
            this.updateHealthBarVisibility(dt);
            this.updateJiggle(dt, Math.abs(this.currentScooter.velocity) > 1);
            return; // Scooter controls the frog position - exit early
        }

        // Body check
        if (!this.body) return;

        // Handle death state
        if (this.isDead) {
            this.deathTimer += dt;
            // Respawn timer
            this.respawnTimer -= dt;
            if (this.respawnTimer <= 0) {
                this.respawn();
            }
            return; // Don't process input while dead
        }

        // Update Laser Sight (Local only)
        if (this.isLocal && Config.tongueLaserSight && (this.world?.hotbar?.itemId ?? 'tongue') === 'tongue') {
            this.updateLaserSight(input, dt);
        } else if (this.laserLine) {
            this.laserLine.visible = false;
            if (this.laserDot) this.laserDot.visible = false;
        }

        // Update health bar
        this.updateHealthBar();
        this.updateHealthBarVisibility(dt);

        // Sync Mesh Position to Body (interpolated between physics steps)
        this.mesh.position.copy(this.renderPosition());

        // VISUAL ROTATION (Manually handle rotation)
        const axis = new THREE.Vector3(0, 1, 0);

        // When swinging: add body tilt toward anchor point (but keep horizontal facing unchanged)
        if (this.tongue.state === 'attached' && this.tongue.lockedPoint && this.isLocal) {
            const toAnchor = new THREE.Vector3().subVectors(this.tongue.lockedPoint, this.mesh.position);
            const dist = toAnchor.length();

            if (dist > 0.1) {
                toAnchor.normalize();

                // Calculate pitch (tilt up toward anchor)
                const pitch = Math.atan2(toAnchor.y, Math.sqrt(toAnchor.x * toAnchor.x + toAnchor.z * toAnchor.z));
                const clampedPitch = THREE.MathUtils.clamp(pitch, -Math.PI * 0.4, Math.PI * 0.6);

                // Apply yaw (facingAngle stays as-is) + pitch (tilt toward anchor)
                const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.facingAngle);
                const pitchQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -clampedPitch);
                this.mesh.quaternion.copy(yawQuat).multiply(pitchQuat);
            } else {
                this.mesh.quaternion.setFromAxisAngle(axis, this.facingAngle);
            }
        } else {
            this.mesh.quaternion.setFromAxisAngle(axis, this.facingAngle);
        }

        // Chat Fade Logic
        if (this.chatTimer > 0) {
            // ...
        }

        // REMOTE INTERPOLATION (If not local, follow targetPos)
        if (!this.isLocal && this.targetPos) {
            // Move body toward target (to keep physics in sync)
            if (this.body) {
                this.body.position.x = THREE.MathUtils.lerp(this.body.position.x, this.targetPos.x, 0.3);
                this.body.position.y = THREE.MathUtils.lerp(this.body.position.y, this.targetPos.y, 0.3);
                this.body.position.z = THREE.MathUtils.lerp(this.body.position.z, this.targetPos.z, 0.3);
                this.body.velocity.set(0, 0, 0); // Don't let physics move remote bodies
            }
            // Slerp rotation
            if (this.targetRot) {
                this.mesh.quaternion.slerp(this.targetRot, 0.3);
            }

            // Sync Mesh Position to Body (even for remote)
            this.mesh.position.copy(this.body.position);
        }

        // Proceed to visual updates (animations, jiggle, tongue) regardless of input
        // But skip physical calculation and input handling if no input
        if (!input) {
            // REMOTE VISUAL UPDATES
            const remoteIsMoving = this.remoteVelocity && this.remoteVelocity.length() > 0.1;

            // Detect landing for remote players
            if (this.isRemoteGrounded && !this.wasRemoteGrounded) {
                const impactForce = Math.abs(this.remoteVelocity ? this.remoteVelocity.y : 0);
                if (this.audio && impactForce > 2) {
                    this.audio.playSpatial('land', this.mesh.position, { volume: Math.min(impactForce / 10, 0.8) });
                }
                if (this.particles && impactForce > 3) {
                    const landPos = this.mesh.position.clone();
                    landPos.y += Config.vfxGroundOffset;
                    this.particles.spawnLandingDust(landPos, impactForce, this.color);
                }
            }

            // Detect jump for remote players (Velocity Y jump)
            if (!this.isRemoteGrounded && this.wasRemoteGrounded && this.remoteVelocity && this.remoteVelocity.y > 5) {
                if (this.audio) {
                    this.audio.playSpatial('hop', this.mesh.position, { volume: 0.6 });
                    const grunt = Math.random() > 0.5 ? 'grunt1' : 'grunt2';
                    this.audio.playSpatial(grunt, this.mesh.position, { volume: 0.4 });
                }
            }
            this.wasRemoteGrounded = this.isRemoteGrounded;

            // Update Animations (Legs)
            this.updateAnimations(dt, remoteIsMoving, this.isRemoteGrounded);

            // Update Jiggle
            this.updateJiggle(dt, remoteIsMoving);

            // Update Eyes
            if (this.targetLook) this.updateEyes(this.targetLook);

            // Update Tongue (Visuals and Sounds for remote)
            const oldTongueState = this.tongue.state;
            this.updateTongue(dt, null);

            // Remote Tongue Sounds
            if (this.audio && this.tongue.state !== oldTongueState) {
                if (this.tongue.state === 'extending') {
                    this.audio.playSpatial('tongue_shoot', this.getMouthPosition(), { volume: 0.5 });
                } else if (this.tongue.state === 'attached') {
                    // Hit something
                    const sound = Math.random() > 0.5 ? 'tongue_hit_player1' : 'tongue_hit_player2';
                    this.audio.playSpatial(sound, this.tongue.lockedPoint, { volume: 0.6 });
                }
            }

            // Animate Mouth
            if (this.isRemoteTalking && this.mouthMesh && this.mouthBaseScale) {
                const talkSpeed = Config.talkSpeed;
                const openAmount = 0.5 + Math.sin(Date.now() / 100 * talkSpeed) * 0.5;
                this.mouthMesh.scale.y = this.mouthBaseScale.y * (1 + openAmount * 0.5);
            }

            // Remote Walking Dust
            if (!this.remoteScooter && this.particles && remoteIsMoving && this.isRemoteGrounded) {
                this.walkDustTimer -= dt;
                if (this.walkDustTimer <= 0) {
                    const footPos = this.mesh.position.clone();
                    footPos.y += Config.vfxGroundOffset;
                    this.particles.spawnWalkDust(footPos, this.color);
                    this.walkDustTimer = Config.vfxWalkInterval;
                }
            }

            // Remote Punch Audio Logic
            if (this.isPunching && !this.remotePunchPlayed) {
                // If remote player starts pulsing punchProgress, play sound once
                if (this.audio) {
                    this.audio.playSpatial('punch', this.mesh.position, { volume: 0.5 });
                }
                this.remotePunchPlayed = true;
            } else if (!this.isPunching) {
                this.remotePunchPlayed = false;
            }

            // Update Remote Scooter
            if (this.remoteScooter) {
                const terrain = this.world ? this.world.terrainMeshes : null;
                this.remoteScooter.update(dt, null, terrain);
            }

            return;
        }

        // CHECK GROUND (Collision Check)
        this.onGround = false;

        if (this.body.world) {
            // Check all contacts to see if we are standing on something
            for (const contact of this.body.world.contacts) {
                let normalY = 0;

                // Identify which body is the frog and get the normal pointing OUT of the other body
                if (contact.bi === this.body) {
                    // Contact normal points from bi to bj. 
                    // If bi is frog, we want normal pointing UP (opposite to contact normal)
                    normalY = -contact.ni.y;
                } else if (contact.bj === this.body) {
                    // Contact normal points from bi to bj.
                    // If bj is frog, normal points TOWARDS frog (Up).
                    normalY = contact.ni.y;
                }

                // If normal is pointing somewhat up (Slope limit > 45 deg approx)
                if (normalY > 0.5) {
                    this.onGround = true;
                    break;
                }
            }
        }

        // Fallback for flat ground map 
        if (this.body.position.y < 0.6) this.onGround = true;
        if (this.onVehicleRoof && performance.now() - this.onVehicleRoof < 120) this.onGround = true;

        // Knocked by a vehicle: tumble through the air, no control until landed.
        this.updateTumble(dt);
        const stunned = this.isStunned();



        // MOVEMENT (Camera-relative)
        // Apply underwater slowdown (50% speed reduction when diving)
        // Diving is slow; swimming across a flooded street is a frog's superpower.
        const underwaterMultiplier = this.inFlood ? 1.35 : this.isUnderwater ? 0.5 : 1.0;
        const targetSpeed = Config.moveSpeed * underwaterMultiplier;
        const inputVec = new THREE.Vector3(0, 0, 0);

        // Get raw input direction
        if (stunned) {
            // dazed: no steering
        } else if (input.isMobile && input.analogMove) {
            inputVec.set(input.analogMove.x, 0, input.analogMove.y);
        } else {
            if (input.keys.forward) inputVec.z -= 1;
            if (input.keys.backward) inputVec.z += 1;
            if (input.keys.left) inputVec.x -= 1;
            if (input.keys.right) inputVec.x += 1;
        }

        if (inputVec.length() > 0) {
            if (inputVec.lengthSq() > 1) inputVec.normalize();

            // Rotate input by camera orbit angle to make movement camera-relative
            const cos = Math.cos(cameraOrbitAngle);
            const sin = Math.sin(cameraOrbitAngle);
            const moveVec = new THREE.Vector3(
                inputVec.x * cos + inputVec.z * sin,
                0,
                -inputVec.x * sin + inputVec.z * cos
            );

            // Calculate target angle from the rotated movement vector
            const targetAngle = Math.atan2(moveVec.x, moveVec.z);

            // Smooth rotation towards movement direction
            let angleDiff = targetAngle - this.facingAngle;
            while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
            while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

            // Face movement direction (swing/fling facing is handled below)
            if (this.onGround || Math.hypot(this.body.velocity.x, this.body.velocity.z) < 12) this.facingAngle += angleDiff * Config.rotationSpeed * dt;


            const isGrappling = this.tongue.state === 'attached';
            if (this.onGround && !isGrappling) {
                // Ground: snappy approach to run speed.
                const targetVelX = moveVec.x * targetSpeed, targetVelZ = moveVec.z * targetSpeed;
                this.body.velocity.x = THREE.MathUtils.lerp(this.body.velocity.x, targetVelX, Math.min(1, 12.0 * dt));
                this.body.velocity.z = THREE.MathUtils.lerp(this.body.velocity.z, targetVelZ, Math.min(1, 12.0 * dt));
            } else if (!isGrappling) {
                // Air: steer without bleeding swing/fling momentum. Speed can
                // grow up to run speed, never be dragged down to it.
                const vx = this.body.velocity.x, vz = this.body.velocity.z;
                const before = Math.hypot(vx, vz);
                let nx = vx + moveVec.x * Config.airAccel * dt, nz = vz + moveVec.z * Config.airAccel * dt;
                const after = Math.hypot(nx, nz), cap = Math.max(before, targetSpeed);
                if (after > cap) { nx *= cap / after; nz *= cap / after; }
                this.body.velocity.x = nx; this.body.velocity.z = nz;
            }

            // ANIMATION (Simple Hop)
            if (this.onGround) {
                this.moveAnimTimer += dt * Config.hopSpeed;
                const hopY = Math.abs(Math.sin(this.moveAnimTimer)) * Config.hopHeight;
                this.bodyMesh.position.y = hopY;

                // Walking dust VFX
                if (this.particles) {
                    this.walkDustTimer -= dt;
                    if (this.walkDustTimer <= 0) {
                        // Calculate "Foot" position (floor level + alternate sides)
                        const footPos = this.mesh.position.clone();
                        footPos.y += Config.vfxGroundOffset;

                        const lateralOffset = 0.25;
                        const side = Math.sin(this.moveAnimTimer * 2) > 0 ? 1 : -1;
                        const offset = new THREE.Vector3(lateralOffset * side, 0, 0.1); // Slightly forward
                        offset.applyQuaternion(this.mesh.quaternion);
                        footPos.add(offset);

                        this.particles.spawnWalkDust(footPos, this.color);
                        this.walkDustTimer = Config.vfxWalkInterval;
                    }
                }
            }
        } else {
            // Reset animation when stopped
            this.moveAnimTimer = 0;
            this.bodyMesh.position.y = THREE.MathUtils.lerp(this.bodyMesh.position.y, 0, dt * 10);

            // Snappy deceleration when no input (prevents "ice skating" feel)
            // Slower deceleration underwater for floaty feel
            if (this.onGround) {
                const stopScale = this.isUnderwater ? 5.0 : 15.0;
                this.body.velocity.x = THREE.MathUtils.lerp(this.body.velocity.x, 0, stopScale * dt);
                this.body.velocity.z = THREE.MathUtils.lerp(this.body.velocity.z, 0, stopScale * dt);
            }
        }

        // UNDERWATER PHYSICS - diving and floating
        if (this.isUnderwater && this.body) {
            let buoyancyAmt = 12.0; // Base buoyancy (slightly higher than gravity)

            if (input.keys.dive) {
                buoyancyAmt = -15.0; // Dive down with Left Control
            } else if (input.keys.jump) {
                buoyancyAmt = 25.0; // Float up with Jump/Space
            }

            this.body.velocity.y += buoyancyAmt * dt;

            // Drag (Water resistance)
            this.body.velocity.x *= 0.98;
            this.body.velocity.z *= 0.98;
            this.body.velocity.y *= 0.95;

            // Limit vertical speed in water
            const maxSwimVertical = 5.0;
            this.body.velocity.y = Math.max(-maxSwimVertical, Math.min(maxSwimVertical, this.body.velocity.y));
        }

        // GRAVITY FEEL: the world applies base gravity; the frog adds extra
        // pull when falling or when jump is released early (short hop), and
        // caps fall speed. Swinging gets a little extra for faster arcs.
        if (!this.isUnderwater && !this.onGround) {
            const g = -Config.gravity; // positive magnitude
            const vy = this.body.velocity.y;
            let extra = 0;
            if (this.tongue.state === 'attached') extra = Config.swingGravityMult - 1;
            else if (vy < 0) extra = Config.fallGravityMult - 1;
            else if (!input.keys.jump && this.jumpRising) extra = Config.lowJumpGravityMult - 1; // released early: short hop
            this.body.velocity.y -= g * extra * dt;
            if (this.body.velocity.y < -Config.maxFallSpeed) this.body.velocity.y = -Config.maxFallSpeed;
        }
        if (this.body.velocity.y <= 0 || this.onGround && this.jumpCooldown <= 0) this.jumpRising = false;
        const flatSpeed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
        if (!this.onGround && flatSpeed > 12) {
            const travel = Math.atan2(this.body.velocity.x, this.body.velocity.z);
            let d = travel - this.facingAngle;
            while (d > Math.PI) d -= Math.PI * 2;
            while (d < -Math.PI) d += Math.PI * 2;
            this.facingAngle += d * Math.min(1, 8 * dt);
        }

        this.glideAlongWalls();

        // JUMP
        const jumpTime = performance.now();
        if (this.onGround) this.lastGroundTime = jumpTime;
        if (input.consumeJumpRequest ? input.consumeJumpRequest() : input.keys.jump) this.jumpBufferedUntil = jumpTime + 120;
        if (input.blocked) this.jumpBufferedUntil = -Infinity;
        if (!stunned && jumpTime <= this.jumpBufferedUntil && (this.onGround || (!this.isUnderwater && jumpTime - this.lastGroundTime <= 100)) && this.jumpCooldown <= 0) {
            this.jumpBufferedUntil = this.lastGroundTime = -Infinity;
            this.body.velocity.y = Config.jumpVelocity * (this.isLocal ? (this.world?.deliveries?.effects?.jump || 1) : 1); // Spring Legs upgrade
            this.jumpRising = true;
            this.jumpCooldown = Config.jumpCooldown;
            // Trigger Kick Animation
            this.jumpKickAmount = 1.0;

            // Jump dust VFX
            if (this.particles) {
                const jumpPos = this.mesh.position.clone();
                jumpPos.y += Config.vfxGroundOffset;
                const forward = this.getForwardDirection();
                jumpPos.add(forward.multiplyScalar(Config.vfxForwardOffset));
                this.particles.spawnJumpDust(jumpPos, this.color);
            }

            // Play Jump Sound
            if (this.audio) {
                this.audio.playSpatial('hop', this.mesh.position);
                const grunt = Math.random() > 0.5 ? 'grunt1' : 'grunt2';
                this.audio.playSpatial(grunt, this.mesh.position, { volume: 0.6 });
            }
        }

        // Landing detection for VFX
        if (this.onGround && !this.wasOnGround) {
            // Just landed!
            const impactForce = Math.abs(this.lastVelocityY);
            if (impactForce > Config.fallDamageSpeed && !this.isUnderwater) this.hurt((impactForce - Config.fallDamageSpeed) * 4, 'fall');
            if (this.particles && impactForce > 3) {
                const landPos = this.mesh.position.clone();
                landPos.y += Config.vfxGroundOffset;
                const forward = this.getForwardDirection();
                landPos.add(forward.multiplyScalar(Config.vfxForwardOffset));
                this.particles.spawnLandingDust(landPos, impactForce, this.color);

                // Screen shake on heavy impact (if local player)
                if (this.isLocal && impactForce > 8 && this.world) {
                    this.world.triggerScreenShake(impactForce * 0.05, 0.2);
                }

                // Play Land Sound
                if (this.audio && impactForce > 3) {
                    this.audio.playSpatial('land', this.mesh.position, { volume: Math.min(impactForce / 10, 1.0) });
                    // Puddles everywhere when it's raining.
                    const wet = this.world?.environment?.mix?.rain || 0;
                    if (wet > .25 && !this.world?.inGarage) this.audio.playSpatial('splash_step', this.mesh.position, { volume: Math.min(.9, wet * Math.min(impactForce / 8, 1)) });
                }
            }
        }
        this.wasOnGround = this.onGround;

        if (this.jumpCooldown > 0) this.jumpCooldown -= dt;

        // Update Eyes
        if (lookTarget) {
            this.lookTarget = lookTarget; // Store for network sync
            this.updateEyes(lookTarget);
        }

        // Update Animations (Legs)
        const isMoving = inputVec.length() > 0;
        this.updateAnimations(dt, isMoving, this.onGround);

        // Update Jiggle Physics (Ass)
        this.updateJiggle(dt, isMoving);

        // Update Punch/Kick Animation is handled earlier in the function with isPlacing param
        // (Do not call updatePunch here again)

        // Update Tongue - pass input for swing mechanics
        this.updateTongue(dt, input);

        // Animate Mouth
        if (this.isTalking && this.mouthMesh && this.mouthBaseScale) {
            const talkSpeed = Config.talkSpeed;
            const openAmount = 0.5 + Math.sin(Date.now() / 100 * talkSpeed) * 0.5;
            this.mouthMesh.scale.y = this.mouthBaseScale.y * (1 + openAmount * 0.5);
        }

        // Update Shader
        if (this.bodyUniforms) {
            this.bodyUniforms.uTime.value = performance.now() / 1000;
            this.bodyUniforms.uSpeed.value = Config.shaderSpeed;
            this.bodyUniforms.uIntensity.value = Config.shaderIntensity;
            this.bodyUniforms.uMix.value = Config.shaderColorMix;
        }
    }

    // For remote players
    updatePosition(pos, rot) {
        // Store target for interpolation in update()
        this.targetPos = new THREE.Vector3(pos.x, pos.y, pos.z);
        this.targetRot = new THREE.Quaternion(rot.qx, rot.qy, rot.qz, rot.qw);

        // Sync Physics Body immediately (so local player hits them where the server says they are)
        if (this.body) {
            this.body.position.set(pos.x, pos.y, pos.z);
        }
    }

    // --- Network Sync Methods ---

    getSyncState() {
        if (!this.body) return null;

        // When riding scooter, use mesh position (body position is stale)
        const pos = this.isRidingScooter ? this.mesh.position : this.body.position;
        const vel = this.isRidingScooter ? { x: 0, y: 0, z: 0 } : this.body.velocity;

        // Get steer amount from scooter if riding
        const steerAmount = (this.isRidingScooter && this.currentScooter)
            ? this.currentScooter.steerAmount
            : 0;

        // Encode tongue state: 0=idle, 1=extending, 2=retracting, 3=attached
        let tongueStateCode = 0;
        if (this.tongue.state === 'extending') tongueStateCode = 1;
        else if (this.tongue.state === 'retracting') tongueStateCode = 2;
        else if (this.tongue.state === 'attached') tongueStateCode = 3;

        return {
            x: pos.x,
            y: pos.y,
            z: pos.z,
            qx: this.mesh.quaternion.x,
            qy: this.mesh.quaternion.y,
            qz: this.mesh.quaternion.z,
            qw: this.mesh.quaternion.w,
            vx: vel.x,
            vy: vel.y,
            vz: vel.z,
            lookX: this.lookTarget?.x || 0,
            // Encode scooter color in lookY if riding (add 1Billion)
            lookY: (this.isRidingScooter && this.currentScooter)
                ? (1000000000 + parseInt(this.currentScooter.color.replace('#', ''), 16))
                : (this.lookTarget?.y || 0),
            // Encode steer amount in lookZ if riding (multiply by 10, add 1000 offset)
            lookZ: (this.isRidingScooter && this.currentScooter)
                ? (1000 + steerAmount * 10)
                : (this.lookTarget?.z || 0),
            isGrounded: this.onGround,
            isTalking: this.isTalking,
            isPunching: this.isPunching,
            // Encode state in punchProgress bitmask (server filters unknown fields)
            // +200: swimming/underwater, +100: riding, +10/20/30: tongue state
            punchProgress: this.punchProgress +
                (this.isRidingScooter ? 100 : 0) +
                (tongueStateCode * 10) +
                (this.isUnderwater ? 200 : 0),
            // Tongue target (for remote visualization)
            tongueTargetX: this.tongue.lockedPoint?.x || 0,
            tongueTargetY: this.tongue.lockedPoint?.y || 0,
            tongueTargetZ: this.tongue.lockedPoint?.z || 0,
            tongueProgress: this.tongue.progress || 0
        };
    }

    applySyncState(state, dt = 1 / 60) {
        // Target Position & Rotation
        this.targetPos = new THREE.Vector3(state.x, state.y, state.z);
        this.targetRot = new THREE.Quaternion(state.qx, state.qy, state.qz, state.qw);

        // Extract facingAngle from rotation for remote visuals (scooter/eyes)
        const euler = new THREE.Euler().setFromQuaternion(this.targetRot, 'YXZ');
        this.facingAngle = euler.y;

        // Velocity (Important for Jiggle & Animation prediction)
        this.remoteVelocity = new THREE.Vector3(state.vx, state.vy, state.vz);

        // Look Target & Scooter Color/Steer Decode
        if (state.lookX !== undefined) {
            let lookY = state.lookY;
            let lookZ = state.lookZ;

            // Decode scooter color from lookY
            if (lookY >= 1000000000) {
                const colorInt = lookY - 1000000000;
                this.remoteScooterColor = '#' + colorInt.toString(16).padStart(6, '0');
                lookY = 0; // Default look height
            }

            // Decode steer amount from lookZ (1000 + steer*10)
            if (lookZ >= 990 && lookZ <= 1010) {
                this.remoteSteerAmount = (lookZ - 1000) / 10;
                lookZ = 0; // Default look z
            } else {
                this.remoteSteerAmount = 0;
            }

            this.targetLook = new THREE.Vector3(state.lookX, lookY, lookZ);
        }

        // Ground Status
        this.isRemoteGrounded = state.isGrounded;

        // Talking Status
        this.isRemoteTalking = state.isTalking;

        this.isRemotePunching = state.isPunching;

        // Decode state from punchProgress bitmask
        let rawPunchProgress = state.punchProgress || 0;
        let isRiding = false;
        let tongueStateCode = 0;
        let isUnderwaterRemote = false;

        // Extract underwater flag (200)
        if (rawPunchProgress >= 200) {
            isUnderwaterRemote = true;
            rawPunchProgress -= 200;
        }

        // Extract riding flag (100)
        if (rawPunchProgress >= 100) {
            isRiding = true;
            rawPunchProgress -= 100;
        }

        // Then extract tongue state (encoded as 10, 20, 30)
        if (rawPunchProgress >= 30) {
            tongueStateCode = 3; // grappling
            rawPunchProgress -= 30;
        } else if (rawPunchProgress >= 20) {
            tongueStateCode = 2; // retracting
            rawPunchProgress -= 20;
        } else if (rawPunchProgress >= 10) {
            tongueStateCode = 1; // extending
            rawPunchProgress -= 10;
        }

        this.remotePunchProgress = rawPunchProgress;
        this.remoteTongueStateCode = tongueStateCode;
        this.isRemoteUnderwater = isUnderwaterRemote;

        // Tongue target for remote visualization
        if (state.tongueTargetX !== undefined) {
            this.remoteTongueTarget = new THREE.Vector3(
                state.tongueTargetX,
                state.tongueTargetY,
                state.tongueTargetZ
            );
            this.remoteTongueProgress = state.tongueProgress || 0;

            // Apply to internal tongue state for visualization
            if (this.remoteTongueStateCode > 0) {
                const states = ['idle', 'extending', 'retracting', 'attached'];
                this.tongue.state = states[this.remoteTongueStateCode];
                this.tongue.progress = this.remoteTongueProgress;
                this.tongue.lockedPoint.copy(this.remoteTongueTarget);

                // Ensure visual exists
                this.createTongueVisual();
                if (this.tongueLine) this.tongueLine.visible = true;
                if (this.tongueTip) this.tongueTip.visible = true;
            } else if (this.tongue.state !== 'idle') {
                this.finishTongue();
            }
        }

        // Scooter Status
        if (this.isRemoteRidingScooter !== isRiding) {
            this.isRemoteRidingScooter = isRiding;

            if (this.isRemoteRidingScooter && !this.remoteScooter) {
                // Create visual scooter for remote player
                this.remoteScooter = new Scooter(
                    `scooter_remote_${this.id}`,
                    this.remoteScooterColor || this.color,
                    this.mesh.parent || (this.world ? this.world.scene : null), // Parent to scene, not frog mesh
                    null // No physics
                );
                this.remoteScooter.particles = this.particles; // Helper for dust
                this.remoteScooter.rider = this; // Set rider for following
                if (this.rideLook) this.remoteScooter.applyLook(this.rideLook);

                // Immediate update to prevent "stuck at origin" frame
                const terrain = this.world ? this.world.terrainMeshes : null;
                this.remoteScooter.update(dt, null, terrain);
            } else if (!this.isRemoteRidingScooter && this.remoteScooter) {
                // DISMOUNT - Remove scooter and reset leg positions
                this.remoteScooter.dispose();
                this.remoteScooter = null;

                // Reset leg positions and rotations
                if (this.leftLeg && this._originalLeftLegX !== undefined) {
                    this.leftLeg.position.x = this._originalLeftLegX;
                    this.leftLeg.position.y = this._originalLeftLegY;
                    this.leftLeg.position.z = this._originalLeftLegZ;
                    this.leftLeg.rotation.x = 0;
                    this.leftLeg.rotation.y = 0;
                    this.leftLeg.rotation.z = 0;
                }
                if (this.rightLeg && this._originalRightLegX !== undefined) {
                    this.rightLeg.position.x = this._originalRightLegX;
                    this.rightLeg.position.y = this._originalRightLegY;
                    this.rightLeg.position.z = this._originalRightLegZ;
                    this.rightLeg.rotation.x = 0;
                    this.rightLeg.rotation.y = 0;
                    this.rightLeg.rotation.z = 0;
                }
            }
        }

        // Update scooter color if riding and color changed (separate from state change logic)
        if (this.isRemoteRidingScooter && this.remoteScooter && this.remoteScooterColor) {
            this.remoteScooter.setColor(this.remoteScooterColor);
        }

        // Sync Physics Body (Immediate snap)
        if (this.body) {
            this.body.position.set(state.x, state.y, state.z);
            // We don't snap velocity on kinematic bodies usually, but we store it for logic
        }
    }

    // Apply authoritative physics state from server
    applyServerPhysics(state) {
        if (!state) return;

        // Store server target for interpolation
        this.serverTargetPos = { x: state.x, y: state.y, z: state.z };
        this.serverVelocity = { x: state.vx, y: state.vy, z: state.vz };
        this.serverFacingAngle = state.facingAngle;
        this.serverIsGrounded = state.isGrounded;
        this.serverIsPunching = state.isPunching;
        this.serverIsDead = state.isDead;
        this.serverHealth = state.health;

        // Update health
        if (this.health !== state.health) {
            this.health = state.health;
            this.updateHealthBar();
            if (this.health < Config.maxHealth) {
                this.showHealthBar();
            }
        }

        // Handle death state
        if (state.isDead && !this.isDead) {
            this.die(true);
        }

        // For LOCAL player: apply server corrections smoothly
        if (this.isLocal) {
            // Only correct position if significantly different (reduces jitter)
            if (this.body) {
                const dx = state.x - this.body.position.x;
                const dy = state.y - this.body.position.y;
                const dz = state.z - this.body.position.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

                // If position differs significantly, correct it
                if (dist > 0.5) {
                    // Snap correction for large differences
                    if (dist > 3) {
                        this.body.position.set(state.x, state.y, state.z);
                        this.body.velocity.set(state.vx, state.vy, state.vz);
                    } else {
                        // Smooth correction for small differences
                        this.body.position.x += dx * 0.3;
                        this.body.position.y += dy * 0.3;
                        this.body.position.z += dz * 0.3;
                    }
                }
            }
        } else {
            // For REMOTE players: interpolate towards server position
            this.targetPos = new THREE.Vector3(state.x, state.y, state.z);
            this.remoteVelocity = new THREE.Vector3(state.vx, state.vy, state.vz);
            this.isRemoteGrounded = state.isGrounded;
            this.isRemotePunching = state.isPunching;

            // Update facing angle
            const targetRot = new THREE.Quaternion();
            targetRot.setFromAxisAngle(new THREE.Vector3(0, 1, 0), state.facingAngle);
            this.targetRot = targetRot;

            // Sync physics body for collision
            if (this.body) {
                this.body.position.set(state.x, state.y, state.z);
            }
        }
    }

    updateRemote(dt) {
        if (!this.targetPos) return;

        // Interpolate Position
        this.mesh.position.lerp(this.targetPos, 15 * dt); // Snappier lerp

        // Interpolate Rotation
        if (this.targetRot) {
            this.mesh.quaternion.slerp(this.targetRot, 15 * dt);
        }

        // --- VISUALS & ANIMATION SYNC ---

        // 1. EYES
        if (this.targetLook) {
            this.updateEyes(this.targetLook);
        }

        // 2. MOVEMENT & ANIMATION
        // Use received velocity to determine movement state
        const vel = this.remoteVelocity || new THREE.Vector3();
        // Only check horizontal speed for walking animation to avoid buoyancy/gravity jitter
        const horizontalSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
        const isMoving = horizontalSpeed > 0.1;
        const isSwimming = this.isRemoteUnderwater;

        // Use received ground state (fallback to Y check if missing)
        const isGrounded = (this.isRemoteGrounded !== undefined)
            ? this.isRemoteGrounded
            : (this.mesh.position.y < 0.1);

        // Detect Jump Start (sudden upward velocity while previously grounded-ish)
        // Or just if not grounded and moving up?
        if (!isGrounded && vel.y > 2.0 && this.wasRemoteGrounded) {
            // Trigger Jump Kick locally
            this.jumpKickAmount = 1.0;
            if (this.particles) this.particles.spawnJumpDust(this.mesh.position, 0xccaa88);
        }

        // Landing Dust
        if (isGrounded && !this.wasRemoteGrounded) {
            if (this.particles && Math.abs(this.lastRemoteVelY) > 2) {
                this.particles.spawnLandingDust(this.mesh.position, Math.abs(this.lastRemoteVelY), 0xccaa88);
            }
        }

        // Store history
        this.wasRemoteGrounded = isGrounded;
        this.lastRemoteVelY = vel.y;

        // Update Leg Animations
        this.updateAnimations(dt, isMoving, isGrounded, isSwimming);

        // Update Punch Animation (Input null, just processes existing global punch state)
        this.updatePunch(dt, null);

        // Animate Mouth (Remote)
        if (this.isRemoteTalking && this.mouthMesh && this.mouthBaseScale) {
            const talkSpeed = Config.talkSpeed;
            const openAmount = 0.5 + Math.sin(Date.now() / 100 * talkSpeed) * 0.5;
            this.mouthMesh.scale.y = this.mouthBaseScale.y * (1 + openAmount * 0.5);
        } else if (this.mouthMesh && this.mouthBaseScale) {
            // Close mouth if not talking
            this.mouthMesh.scale.lerp(this.mouthBaseScale, dt * 10);
        }

        // Update Hop Bobbing (Procedural) - not while they ride a scooter
        if (isMoving && isGrounded && !this.isRemoteRidingScooter) {
            this.moveAnimTimer = (this.moveAnimTimer || 0) + 15 * dt;
            const hopY = Math.abs(Math.sin(this.moveAnimTimer)) * Config.hopHeight;
            this.bodyMesh.position.y = hopY;

            // Walking dust VFX for remote players
            if (this.particles) {
                this.walkDustTimer = (this.walkDustTimer || 0) - dt;
                if (this.walkDustTimer <= 0) {
                    this.particles.spawnWalkDust(this.mesh.position, 0xccaa88);
                    this.walkDustTimer = Config.vfxWalkInterval;
                }
            }
        } else {
            this.moveAnimTimer = 0;
            this.bodyMesh.position.y = THREE.MathUtils.lerp(this.bodyMesh.position.y, 0, dt * 10);
        }

        // 3. JIGGLE PHYSICS
        // We need to simulate the velocity on the body for updateJiggle to work, 
        // OR we pass the remote velocity manualy.
        // updateJiggle reads `this.body.velocity.y`.
        // Let's hack it: temporarily set body velocity if kinematic
        if (this.body) {
            this.body.velocity.copy(vel);
            this.updateJiggle(dt, isMoving);
        }

        // 4. REMOTE SCOOTER STEER ANIMATION
        if (this.isRemoteRidingScooter && this.remoteScooter) {
            const steer = this.remoteSteerAmount || 0;
            this.remoteScooter.steerAmount = steer;

            // Rotate handle
            if (this.remoteScooter.handle) {
                this.remoteScooter.handle.rotation.y = steer * Config.scooterMaxTurn;
            }

            // Animate legs with steering (don't call updateRiderPosition - it moves frog position!)
            const steerRotation = steer * 0.3;
            if (this.leftLeg && this._originalLeftLegZ !== undefined) {
                this.leftLeg.position.x = this._originalLeftLegX + Config.scooterLegOffsetX;
                this.leftLeg.position.y = this._originalLeftLegY + Config.scooterLegOffsetY;
                this.leftLeg.position.z = this._originalLeftLegZ + Config.scooterLegOffsetZ;
                this.leftLeg.rotation.x = Config.scooterLegRotationX;
                this.leftLeg.rotation.y = Config.scooterLegRotationY + steerRotation;
                this.leftLeg.rotation.z = Config.scooterLegRotationZ;
            }
            if (this.rightLeg && this._originalRightLegZ !== undefined) {
                this.rightLeg.position.x = this._originalRightLegX - Config.scooterLegOffsetX;
                this.rightLeg.position.y = this._originalRightLegY + Config.scooterLegOffsetY;
                this.rightLeg.position.z = this._originalRightLegZ + Config.scooterLegOffsetZ;
                this.rightLeg.rotation.x = Config.scooterLegRotationX;
                this.rightLeg.rotation.y = -Config.scooterLegRotationY + steerRotation;
                this.rightLeg.rotation.z = -Config.scooterLegRotationZ;
            }

            // Spawn dust particles for remote scooter (check position change, not velocity)
            if (this.particles && Config.vfxEnabled) {
                // Track last position to detect movement
                const currentPos = this.mesh.position;
                if (!this._lastRemoteScooterPos) {
                    this._lastRemoteScooterPos = currentPos.clone();
                }
                const moveDistance = currentPos.distanceTo(this._lastRemoteScooterPos);
                this._lastRemoteScooterPos.copy(currentPos);

                if (moveDistance > 0.05) { // Moving
                    this._remoteScooterDustTimer = (this._remoteScooterDustTimer || 0) + dt;
                    if (this._remoteScooterDustTimer > 0.1) {
                        this._remoteScooterDustTimer = 0;
                        const pos = this.mesh.position.clone();
                        pos.y = 0.1;
                        this.particles.spawnWalkDust(pos, this.color || '#ffffff');
                    }
                }
            }
        }

        // 5. HEALTH BAR VISIBILITY
        this.updateHealthBarVisibility(dt);

        // 6. REMOTE TONGUE VISUALIZATION
        if (this.remoteTongueStateCode > 0 && this.remoteTongueTarget) {
            // Create tongue visual if not exists
            if (!this.tongueLine) {
                this.createTongueVisual();
            }

            if (this.tongueLine && this.tongueTip) {
                this.tongueLine.visible = true;
                this.tongueTip.visible = true;

                // Update internal state values so updateTongueVisual works
                this.tongueStartPos.copy(this.getMouthPosition());
                this.tongue.progress = this.remoteTongueProgress;

                // Decode internal state string for visual effects (sag/wobble)
                const states = ['idle', 'extending', 'retracting', 'attached'];
                this.tongue.state = states[this.remoteTongueStateCode] || 'idle';
                this.tongue.lockedPoint.copy(this.remoteTongueTarget);

                // Call the standard visual update
                this.updateTongueVisual();
            }
        } else if (this.tongueLine && this.tongueLine.visible) {
            // Hide tongue when idle
            this.tongueLine.visible = false;
            if (this.tongueTip) this.tongueTip.visible = false;
        }
    }

    showChat(message) {
        // Create new bubble
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble';
        bubble.innerText = message;

        // Add to container (Newest at bottom -> Prepend)
        this.chatBubbleDiv.prepend(bubble);

        // Limit stack size to 9
        while (this.chatBubbleDiv.children.length > 9) {
            this.chatBubbleDiv.removeChild(this.chatBubbleDiv.lastElementChild);
        }

        // Cleanup after animation
        bubble.addEventListener('animationend', () => {
            if (bubble.parentNode) {
                bubble.remove();
            }
        });

        // Mouth Animation Trigger
        this.isTalking = true;
        if (this.chatTimer) clearTimeout(this.chatTimer);

        // Constant talking time for a burst of text, or estimate based on length
        const duration = Math.min(3000, message.length * 100);

        this.chatTimer = setTimeout(() => {
            this.isTalking = false;
            // Reset mouth
            if (this.mouthMesh && this.mouthBaseScale) {
                this.mouthMesh.scale.copy(this.mouthBaseScale);
            }
        }, duration);
    }


    // Where to draw the frog: physics runs at a fixed 60 Hz while the screen
    // refreshes at 72/120/144 Hz, so some frames have no physics step at all.
    // Drawing the body's interpolated position (blended between the last two
    // steps by cannon-es) keeps motion smooth; after a teleport the blend
    // would show a point in between, so snap to the real position then.
    renderPosition() {
        const b = this.body;
        if (!b) return this.mesh.position;
        const ip = b.interpolatedPosition, p = b.position;
        return ip && Math.abs(ip.x - p.x) + Math.abs(ip.y - p.y) + Math.abs(ip.z - p.z) < 4 ? ip : p;
    }

    // Another player's look, as the server shares it: their vest and their
    // personal scooter's paint / box / add-ons (shown whenever they ride).
    applyLook(look) {
        if (!look) return;
        this.setVest(!!look.vest);
        this.setFit(look.fit || {});
        this.rideLook = look.ride || null;
        if (this.remoteScooter && this.rideLook) this.remoteScooter.applyLook(this.rideLook);
    }

    // UNIHOP outfit: one piece per slot (see Fits.js). Shoes ride on the legs.
    setFit(fit) {
        this.fit = { ...(fit || {}) };
        this.fitParts ||= {};
        for (const slot of SLOTS) {
            const id = this.fit[slot] || null, cur = this.fitParts[slot];
            // Shoes wait for the leg meshes (the model loads async the first time).
            if (cur?.id === id && !(cur.onLegs && !cur.attached)) continue;
            if (cur) { cur.group.removeFromParent(); for (const s of cur.onLegs || []) s.removeFromParent(); delete this.fitParts[slot]; }
            if (!id) continue;
            const piece = buildPiece(id);
            if (!piece) continue;
            this.bodyMesh.add(piece.group);
            if (piece.onLegs) {
                const legs = [this.leftLeg, this.rightLeg];
                if (legs[0] && legs[1]) {
                    this.mesh.updateMatrixWorld(true);
                    piece.onLegs.forEach((shoe, i) => { this.bodyMesh.add(shoe); shoe.updateMatrixWorld(true); legs[i].attach(shoe); });
                    piece.attached = true;
                }
            }
            this.fitParts[slot] = piece;
        }
        this.fitVest();
    }

    updateFit(dt) {
        const parts = this.fitParts;
        if (!parts) return;
        this._fitT = (this._fitT || 0) + dt;
        const v = this.body?.velocity, speed = this.isRidingScooter ? Math.abs(this.currentScooter?.velocity || 0) : v ? Math.hypot(v.x, v.z) : (this.remoteVelocity?.length?.() || 0);
        for (const slot in parts) parts[slot].update?.(dt, this._fitT, speed);
        if (parts.feet && !parts.feet.attached && this.leftLeg) this.setFit(this.fit);
    }

    // Hi-Vis Vest (shop upgrade): fluoro yellow wrap, open at the front so
    // the face shows, with two silver reflective bands that stay bright at
    // night (unlit material, like real retroreflective tape).
    setVest(on) {
        if (!on) { if (this.vest) this.vest.visible = false; return; }
        if (!this.vest) {
            Frog.vestParts ||= {
                cloth: toonMaterial({ color: 0xd4ff2a, side: THREE.DoubleSide }),
                tape: new THREE.MeshBasicNodeMaterial({ color: 0xeef6ff, side: THREE.DoubleSide }),
            };
            const P = Frog.vestParts;
            // The frog's body is a near-square block (faces .57 out, corners
            // ~.76), so the vest is a tight rounded-
            // rectangle band (open at the front for the face), extruded upward.
            const band = (grow, h, y, mat) => {
                const pts = vestOutline(.605 + grow, .605 + grow, .13);
                const inner = vestOutline(.575 + grow, .575 + grow, .1).reverse();
                const shape = new THREE.Shape([...pts, ...inner].map(([x, z]) => new THREE.Vector2(x, z)));
                const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 4 });
                g.rotateX(Math.PI / 2); g.translate(0, y + h / 2, 0);
                return new THREE.Mesh(g, mat);
            };
            const v = new THREE.Group();
            v.name = 'HiVisVest';
            v.add(band(0, .6, .12, P.cloth), band(.012, .08, .32, P.tape), band(.012, .07, .08, P.tape)); // sits high so it shows above the butt
            v.position.set(0, .02, -.275);
            v.traverse(c => { if (c.isMesh) { c.castShadow = false; c.raycast = () => {}; } });
            this.bodyMesh.add(v);
            this.vest = v;
        }
        this.vest.visible = true;
        this.fitVest();
    }

    // The vest goes over whatever top you wear (a puffer is bulkier).
    fitVest() {
        if (!this.vest) return;
        const t = itemInfo(this.fit?.top)?.type;
        const k = t === 'puffer' ? 1.12 : t === 'hoodie' || t === 'blazer' || t === 'flannel' ? 1.075 : t ? 1.035 : 1;
        this.vest.scale.set(k, 1, k);
    }

    applyColor(model) {
        this.pupils = [];
        this.leftLeg = null;
        this.rightLeg = null;



        model.traverse((child) => {
            if (child.isMesh) {
                const name = child.name.toLowerCase();

                // Clone material
                child.material = toonFromStandard(child.material);
                child.castShadow = true;
                child.receiveShadow = true;

                if (name.includes('pupil')) {
                    child.material.color.set(0x000000);
                    child.userData.initialPos = child.position.clone();
                    this.pupils.push(child);
                } else if (name.includes('eye') || name.includes('white')) {
                    child.material.color.set(0xffffff);
                } else if (name.includes('mouth')) {
                    const darkColor = new THREE.Color(this.color);
                    darkColor.multiplyScalar(0.8);
                    child.material.color.set(darkColor);
                    this.mouthMesh = child;
                    this.mouthBaseScale = child.scale.clone();
                } else if (name.includes('leftleg')) {
                    this.leftLeg = child;
                    this.leftLegBasePos = child.position.clone();
                    this._originalLeftLegX = child.position.x;
                    this._originalLeftLegY = child.position.y;
                    this._originalLeftLegZ = child.position.z;
                    child.material.color.set(this.color);
                } else if (name.includes('rightleg')) {
                    this.rightLeg = child;
                    this.rightLegBasePos = child.position.clone();
                    this._originalRightLegX = child.position.x;
                    this._originalRightLegY = child.position.y;
                    this._originalRightLegZ = child.position.z;
                    child.material.color.set(this.color);
                } else if (name.includes('assleft') || name.includes('ass_left')) {
                    this.assLeft = child;
                    this.assLeftBasePos = child.position.clone();
                    this.assLeftBaseScale = child.scale.clone();
                    child.material.color.set(this.color);
                } else if (name.includes('assright') || name.includes('ass_right')) {
                    this.assRight = child;
                    this.assRightBasePos = child.position.clone();
                    this.assRightBaseScale = child.scale.clone();
                    child.material.color.set(this.color);
                } else {
                    // Body Mesh - Normal Color
                    child.material.color.set(this.color);
                }
            }
        });

    }

    initDrawingModel(model) {
        this.drawingMesh.add(model);
        this.paperMesh = null;

        model.traverse(child => {
            if (child.isMesh) {
                const name = child.name.toLowerCase();
                child.material = child.material.clone();

                // Color standard parts
                if (name.includes('eye') || name.includes('white')) {
                    child.material.color.set(0xffffff);
                } else if (name.includes('pupil')) {
                    child.material.color.set(0x000000);
                } else if (name.includes('paper') || name.includes('plane') || name.includes('canvas') || name.includes('sheet') || name.includes('page') || name.includes('quad')) {
                    // This is our drawing surface!
                    this.paperMesh = child;

                    // Force a consistent material that ignores world lighting
                    if (!(child.material instanceof THREE.MeshBasicMaterial)) {
                        child.material = new THREE.MeshBasicMaterial({
                            color: 0xffffff,
                            side: THREE.DoubleSide
                        });
                    }

                    // Ensure it can show the texture
                    child.material.map = null;
                    child.material.needsUpdate = true;
                } else {
                    child.material.color.set(this.color);
                }
            }
        });

        if (this.isLocal && this.world && this.world.showToast) {
            this.world.showToast('🎨 Artist Pose Loaded!', 'success');
        }
        console.log(`[Frog ${this.id}] Drawing model initialized. Paper mesh found: ${!!this.paperMesh}`);
    }

    setDrawingMode(enabled) {
        this.isDrawingPose = enabled;
        console.log(`[Frog ${this.id}] setDrawingMode: ${enabled}`);

        if (this.drawingMesh) {
            this.drawingMesh.visible = enabled;
            this.bodyMesh.visible = !enabled;

            // Recurse to be absolutely sure
            this.drawingMesh.traverse(child => { if (child.isMesh) child.visible = enabled; });
            this.bodyMesh.traverse(child => { if (child.isMesh) child.visible = !enabled; });
        }
    }

    updateDrawingTexture(source) {
        if (!this.paperMesh || !source) return;

        // Force material type if it got reset or lost (ensures paper is always visible)
        if (!(this.paperMesh.material instanceof THREE.MeshBasicMaterial)) {
            this.paperMesh.material = new THREE.MeshBasicMaterial({
                color: 0xffffff,
                side: THREE.DoubleSide
            });
        }

        if (!this.drawingTexture) {
            // Check if source is canvas or image
            if (source instanceof HTMLCanvasElement) {
                this.drawingTexture = new THREE.CanvasTexture(source);
            } else {
                this.drawingTexture = new THREE.Texture(source);
            }

            this.drawingTexture.minFilter = THREE.LinearFilter;
            this.drawingTexture.magFilter = THREE.LinearFilter;
            this.paperMesh.material.map = this.drawingTexture;
        } else if (source instanceof HTMLImageElement && this.drawingTexture.image !== source) {
            // Update texture image from network source
            this.drawingTexture.image = source;
        }

        // Always mark for update to trigger re-render
        this.drawingTexture.needsUpdate = true;
        this.paperMesh.material.needsUpdate = true;
    }

    // Change frog color at runtime
    setColor(newColor) {
        this.color = newColor;

        // Update all mesh materials
        if (this.bodyMesh) {
            this.bodyMesh.traverse((child) => {
                if (child.isMesh && child.material) {
                    const name = child.name.toLowerCase();

                    // Skip eyes and pupils
                    if (name.includes('pupil') || name.includes('eye') || name.includes('white')) {
                        return;
                    }

                    // Mouth is darker version
                    if (name.includes('mouth')) {
                        const darkColor = new THREE.Color(newColor);
                        darkColor.multiplyScalar(0.8);
                        child.material.color.set(darkColor);
                    } else {
                        // Body, legs, etc
                        child.material.color.set(newColor);
                    }

                    // Update originalColor for hit effects
                    child.userData.originalColor = child.material.color.clone();

                    // Enable shadows
                    child.castShadow = true;
                    child.receiveShadow = true;
                }
            });
        }
    }

    /**
     * Update leg animations based on movement state
     */
    updateAnimations(dt, isMoving, isGrounded, isSwimming = false) {
        if (!this.leftLeg || !this.rightLeg) return;

        // SWIMMING / UNDERWATER (Disable walking, maybe add treading later)
        if (isSwimming) {
            this.jumpKickAmount = 0;
            // Smoothly return to base or play subtle swim animation
            this.leftLeg.position.lerp(this.leftLegBasePos, dt * 5);
            this.rightLeg.position.lerp(this.rightLegBasePos, dt * 5);
            return;
        }

        // JUMP ANIMATION (Legs kick down)
        if (!isGrounded) {
            if (this.jumpKickAmount > 0) {
                this.jumpKickAmount -= dt * Config.legKickDecay;
                if (this.jumpKickAmount < 0) this.jumpKickAmount = 0;
                // Cubic Ease Out
                const ease = this.jumpKickAmount * this.jumpKickAmount * this.jumpKickAmount;
                const offset = -Config.legKickForce * ease;

                this.leftLeg.position.y = this.leftLegBasePos.y + offset;
                this.rightLeg.position.y = this.rightLegBasePos.y + offset;
            }
        } else {
            // Grounded
            this.jumpKickAmount = 0;

            // WALK ANIMATION
            if (isMoving) {
                // Use a running timer for consistent phase
                const time = Date.now() / 1000 * (Config.hopSpeed * Config.walkLegSpeed);

                // Sin wave moves from -1 to 1. 
                // We want: 
                // Left: Starts at 0, goes UP, then stays flat at 0 while Right goes UP.
                // Standard Sin: UP(0->1), DOWN(1->-1), UP(-1->0)
                // We can clamp negative values to 0. 
                // If we shift phases correctly, one is positive while other is negative.

                const rawSin = Math.sin(time);

                // Left Leg (Active when sin > 0)
                const leftOffset = Math.max(0, rawSin) * Config.walkLegHeight;

                // Right Leg (Active when sin < 0, so flip it)
                const rightOffset = Math.max(0, -rawSin) * Config.walkLegHeight;

                this.leftLeg.position.y = this.leftLegBasePos.y + leftOffset;
                this.rightLeg.position.y = this.rightLegBasePos.y + rightOffset;

            } else {
                // Return to base
                this.leftLeg.position.lerp(this.leftLegBasePos, dt * 10);
                this.rightLeg.position.lerp(this.rightLegBasePos, dt * 10);
            }
        }
    }

    updateJiggle(dt, isMoving) {
        if (!Config.jiggleEnabled) return;
        if (!this.assLeft && !this.assRight) return;

        // Get current vertical velocity for landing detection (the scooter's
        // while riding: the rider's own body is just carried along)
        const ride = (this.isRidingScooter ? this.currentScooter : this.isRemoteRidingScooter ? this.remoteScooter : null)?.body;
        const currentVelY = ride ? ride.velocity.y : this.body ? this.body.velocity.y : 0;

        // Detect landing impact (was falling, now stopped or going up)
        const landingImpact = (this.lastVelocityY < -2 && currentVelY > this.lastVelocityY) ?
            Math.abs(this.lastVelocityY) * 0.1 * Config.jiggleBounce : 0;

        // Detect movement start/stop
        const deltaVelY = Math.abs(currentVelY - this.lastVelocityY);

        // Add bounce based on landing impact
        if (deltaVelY > 0.5) {
            this.jiggleOffset += deltaVelY * Config.jiggleBounce * (ride ? .15 : 1);
        }

        // Apply damping
        this.jiggleOffset -= this.jiggleOffset * Config.jiggleDamping * dt;
        if (this.jiggleOffset < 0) this.jiggleOffset = 0;
        // Seated: a little wobble over bumps, never a bounce off the seat.
        if (ride) this.jiggleOffset = Math.min(this.jiggleOffset, 1.2);

        // Add movement wobble
        const movementJiggle = isMoving ? Math.sin(Date.now() * 0.01 * Config.jiggleSpeed) * Config.jiggleMovementResponse : 0;

        // Calculate final jiggle effect
        const jiggleAmount = (this.jiggleOffset + movementJiggle) * Config.jiggleIntensity;

        // Walk wobble - alternating forward/back (Z axis) with slight rotation
        const walkTime = Date.now() * 0.001 * Config.jiggleWalkSpeed;
        if (ride) isMoving = false; // no walking waddle on the scooter
        const leftWobbleZ = isMoving ? Math.sin(walkTime) * Config.jiggleWalkWobble : 0;
        const rightWobbleZ = isMoving ? Math.sin(walkTime + Math.PI) * Config.jiggleWalkWobble : 0;
        const leftRotX = isMoving ? Math.sin(walkTime) * Config.jiggleWalkWobble * 0.5 : 0;
        const rightRotX = isMoving ? Math.sin(walkTime + Math.PI) * Config.jiggleWalkWobble * 0.5 : 0;

        // Smooth return speed
        const returnSpeed = Config.jiggleReturnSpeed;

        // Apply to ass meshes with slight phase difference for natural look
        if (this.assLeft && this.assLeftBaseScale) {
            const leftJiggle = jiggleAmount;
            this.assLeft.scale.x = this.assLeftBaseScale.x * (1 + leftJiggle * 0.5);
            this.assLeft.scale.y = this.assLeftBaseScale.y * (1 - leftJiggle * 0.3);
            this.assLeft.scale.z = this.assLeftBaseScale.z * (1 + leftJiggle * 0.4);

            // Z wobble with smooth lerp back to base
            const targetZ = this.assLeftBasePos.z + leftWobbleZ;
            this.assLeft.position.z = THREE.MathUtils.lerp(this.assLeft.position.z, targetZ, dt * returnSpeed);
            this.assLeft.position.y = this.assLeftBasePos.y + (ride ? Config.scooterAssOffsetY : leftJiggle * 0.1);

            // Rotation with smooth lerp back
            this.assLeft.rotation.x = THREE.MathUtils.lerp(this.assLeft.rotation.x, leftRotX, dt * returnSpeed);
        }

        if (this.assRight && this.assRightBaseScale) {
            const rightJiggle = jiggleAmount * 0.9 + Math.sin(Date.now() * 0.012 * Config.jiggleSpeed) * 0.1 * Config.jiggleIntensity;
            this.assRight.scale.x = this.assRightBaseScale.x * (1 + rightJiggle * 0.5);
            this.assRight.scale.y = this.assRightBaseScale.y * (1 - rightJiggle * 0.3);
            this.assRight.scale.z = this.assRightBaseScale.z * (1 + rightJiggle * 0.4);

            // Z wobble with smooth lerp back to base
            const targetZ = this.assRightBasePos.z + rightWobbleZ;
            this.assRight.position.z = THREE.MathUtils.lerp(this.assRight.position.z, targetZ, dt * returnSpeed);
            this.assRight.position.y = this.assRightBasePos.y + (ride ? Config.scooterAssOffsetY : rightJiggle * 0.1);

            // Rotation with smooth lerp back
            this.assRight.rotation.x = THREE.MathUtils.lerp(this.assRight.rotation.x, rightRotX, dt * returnSpeed);
        }

        // Store for next frame
        this.lastVelocityY = currentVelY;
        this.wasMoving = isMoving;
    }

    updatePunch(dt, input, isPlacingMode) {
        if (!this.rightLeg || !this.rightLegBasePos) return;

        // Prevent punch if we are placing art/notes
        if (isPlacingMode) {
            // console.log("Punch BLOCKED by placement mode"); 
            return;
        }

        // Update cooldown
        if (this.punchCooldownTimer > 0) {
            this.punchCooldownTimer -= dt;
        }

        // Check for punch trigger
        if (input && input.consumePunch() && this.punchCooldownTimer <= 0 && !this.isPunching) {
            this.isPunching = true;
            this.punchProgress = 0;
            this.punchCooldownTimer = Config.punchCooldown;
            this.punchHitChecked = false;  // Track if we've checked for hits this punch

            // Send punch to network
            if (this.isLocal && this.world && this.world.network) {
                this.world.network.sendPunch();
            }
        }

        // Animate punch
        if (this.isPunching) {
            // Swing forward phase
            if (this.punchProgress < 1) {
                this.punchProgress += dt * Config.punchSwingSpeed;
                if (this.punchProgress >= 1) {
                    this.punchProgress = 1;
                }
            } else {
                // Return phase - mark as no longer punching, let lerp handle return
                this.isPunching = false;
            }

            // Apply swing animation - leg extends forward (foot kick, not knee)
            const swingAmount = Math.sin(this.punchProgress * Math.PI) * Config.punchSwingDistance;
            this.rightLeg.position.z = this.rightLegBasePos.z - swingAmount;  // Forward thrust
            this.rightLeg.position.y = this.rightLegBasePos.y + swingAmount * 0.15;  // Slight lift only

            // Very slight tilt back (opposite direction) so foot goes forward, not knee
            this.rightLeg.rotation.x = swingAmount * Config.punchLegRotation;  // Positive = foot forward

            // Spawn VFX at peak of swing (around 0.5 progress)
            if (this.punchProgress > 0.4 && this.punchProgress < 0.6 && !this.punchHitChecked) {
                this.punchHitChecked = true;

                // Get kick direction (forward from frog's facing)
                const kickDir = new THREE.Vector3(
                    Math.sin(this.facingAngle),
                    0,
                    Math.cos(this.facingAngle)
                );

                // Get foot position for collision check
                let checkPosition = this.mesh.position.clone();
                if (this.rightLeg) {
                    this.rightLeg.getWorldPosition(checkPosition);
                    checkPosition.add(kickDir.clone().multiplyScalar(0.5));
                }

                // Check for collision with other frogs (handled by World)
                if (this.onPunchHit) {
                    const hitSomething = this.onPunchHit(checkPosition, kickDir, Config.punchHitRadius);

                    // Play Punch Sound
                    if (this.audio) {
                        let soundName;
                        if (hitSomething) {
                            soundName = Math.random() > 0.15 ? 'punch' : 'punch_crit';
                        } else {
                            soundName = Math.random() > 0.5 ? 'punch_whoosh' : 'punch_whoosh2';
                        }
                        this.audio.playSpatial(soundName, checkPosition, { volume: hitSomething ? 1.0 : 0.7 });
                    }

                    // Shake screen on successful hit or just a tiny shake on miss for juice
                    if (this.isLocal && this.world) {
                        this.world.triggerScreenShake(hitSomething ? 1.5 : 0.3, 0.2);
                    }
                }
            }
        } else {
            // Smooth return to base position
            this.rightLeg.position.z = THREE.MathUtils.lerp(
                this.rightLeg.position.z,
                this.rightLegBasePos.z,
                dt * Config.punchReturnSpeed
            );
            this.rightLeg.position.y = THREE.MathUtils.lerp(
                this.rightLeg.position.y,
                this.rightLegBasePos.y,
                dt * Config.punchReturnSpeed
            );
            this.rightLeg.rotation.x = THREE.MathUtils.lerp(
                this.rightLeg.rotation.x,
                0,
                dt * Config.punchReturnSpeed
            );
        }
    }

    // === TONGUE MECHANICS (Reworked - ref1.md spec) ===
    // Three-phase system: AIM & LOCK → EXTEND & COMMIT → RESOLVE & RETRACT

    /**
     * Get the mouth position in world coordinates
     */
    getMouthPosition() {
        const mouthOffset = new THREE.Vector3(0, 0.3, 0.5);
        mouthOffset.applyQuaternion(this.mesh.quaternion);
        return this.mesh.position.clone().add(mouthOffset);
    }

    /**
     * Get the forward direction (using frog's facing, not camera)
     */
    getForwardDirection() {
        return new THREE.Vector3(0, 0, 1).applyQuaternion(this.mesh.quaternion);
    }

    /**
     * Simple, reliable tongue target acquisition
     * Raycasts from camera with multiple fallbacks for maximum reliability
     */
    selectTongueTarget(world, input, camera, dt) {
        if (!world || !input || !camera || this.isDead || this.isRidingScooter || input.blocked) return null;
        const range = Config.tongueRange;
        const mouth = this.getMouthPosition();
        const statics = [...(world.terrainMeshes || []), ...(world.wallMeshes || [])];
        const candidates = this._gatherTongueCandidates(world);
        const interactives = candidates.map(c => c.type === 'frog' ? (c.object.tongueProxy || c.object.mesh) : (c.object.mesh || c.object));
        _raycaster.near = 0;
        _raycaster.far = Infinity; // Rope checks must not truncate later aim rays.
        _raycaster.setFromCamera(input.mouse, camera);
        const visible = hit => {
            for (let obj = hit.object; obj; obj = obj.parent) if (!obj.visible) return false;
            return true;
        };
        // Camera sees faded walls, but the mouth still cannot shoot through them.
        const hits = _raycaster.intersectObjects([...statics, ...interactives], true)
            .filter(h => visible(h) && !(h.object.userData?.targetOpacity < 1));
        const direct = hits[0];
        if (direct) {
            const target = this._processHit(direct, world);
            if (mouth.distanceTo(target.point) <= range && this.hasTongueLineOfSight(world, mouth, target.point)) return target;
        }
        // Small aim assist, bounded by both angle and perpendicular ray distance.
        const assisted = candidates.map(c => {
            const point = this.getTongueTargetPoint(c);
            if (!point) return null;
            const distance = mouth.distanceTo(point);
            const offset = point.clone().sub(_raycaster.ray.origin);
            const along = offset.dot(_raycaster.ray.direction);
            const miss = _raycaster.ray.distanceToPoint(point);
            const angle = offset.angleTo(_raycaster.ray.direction);
            if (along <= 0 || distance > range || miss > Config.tongueAssistRadius ||
                angle > THREE.MathUtils.degToRad(Math.min(Config.tongueConeAngle, 12)) ||
                (direct && along > direct.distance + 0.5) ||
                !this.hasTongueLineOfSight(world, mouth, point)) return null;
            return {...c, point, score: miss / Config.tongueAssistRadius + angle};
        }).filter(Boolean).sort((a, b) => a.score - b.score);
        return assisted[0] || null;
    }

    hasTongueLineOfSight(world, mouth, point) {
        const direction = point.clone().sub(mouth);
        const distance = direction.length();
        if (distance < 0.1) return true;
        _mouthRaycaster.set(mouth, direction.normalize());
        _mouthRaycaster.near = 0.05;
        _mouthRaycaster.far = Math.max(0.05, distance - 0.15);
        return !_mouthRaycaster.intersectObjects(
            [...(world.terrainMeshes || []), ...(world.wallMeshes || [])], true
        ).some(hit => hit.object.visible);
    }

    getTongueTargetPoint(target) {
        if (!target || (target.type === 'frog' && target.object?.isDead)) return null;
        if (target.type === 'wall' || target.type === 'miss') return target.point?.clone() || null;
        const mesh = target.object?.mesh || target.object;
        if (!mesh?.getWorldPosition || !mesh.parent) return null;
        const point = mesh.getWorldPosition(new THREE.Vector3());
        if (target.type === 'frog') point.y += 0.3;
        return point;
    }

    /**
     * Process a raycast hit and determine what type of object it is
     */
    _processHit(hit, world) {
        let targetType = 'wall';
        let targetObject = hit.object;
        let targetId = null;
        for (let node = hit.object; node; node = node.parent) {
            const hook = world.grappleHooks?.find(h => h === node);
            const scooter = world.scooters?.find(s => s.mesh === node && !s.rider);
            const frog = Object.values(world.frogs || {}).find(f => f.id !== this.id && !f.isDead && (f.mesh === node || f.tongueProxy === node));
            const ball = world.ball?.mesh === node ? world.ball : null;
            if (hook || scooter || frog || ball) {
                return {type: hook ? 'hook' : scooter ? 'scooter' : frog ? 'frog' : 'ball',
                    id: frog?.id || scooter?.id || null, object: hook || scooter || frog || ball,
                    point: hit.point.clone(), normal: hitNormal(hit), confidence: 1};
            }
        }

        // Check if it's a grapple hook
        if (world.grappleHooks && world.grappleHooks.includes(hit.object)) {
            targetType = 'hook';
        }
        // Check if it's the ball
        else if (world.ball && (hit.object === world.ball.mesh || hit.object.parent === world.ball.mesh)) {
            targetType = 'ball';
            targetObject = world.ball;
        }
        // Check if it's a frog
        else if (world.frogs) {
            for (const [id, frog] of Object.entries(world.frogs)) {
                if (frog.mesh && (hit.object === frog.mesh || hit.object === frog.tongueProxy || hit.object.parent === frog.mesh)) {
                    targetType = 'frog';
                    targetObject = frog;
                    targetId = id;
                    break;
                }
            }
        }

        return {
            type: targetType,
            id: targetId,
            object: targetObject,
            point: hit.point.clone(),
            normal: hitNormal(hit),
            confidence: 1.0
        };
    }

    /**
     * Verifies if a locked target is still viable for sticky aim
     */
    _stillValid(locked, mouthPos) {
        if (!locked || !locked.object) return false;

        const objPos = _tmpV3;
        if (locked.object.mesh) locked.object.mesh.getWorldPosition(objPos);
        else if (locked.object.getWorldPosition) locked.object.getWorldPosition(objPos);
        else objPos.copy(locked.point);

        const dist = mouthPos.distanceTo(objPos);
        if (dist > (Config.tongueRange * 1.2 || 30)) return false; // Extra slack for lock

        if (locked.type === 'frog' && locked.object.isDead) return false;

        return true;
    }

    /**
     * Gather all possible interactive targets into a unified array
     */
    _gatherTongueCandidates(world) {
        const candidates = [];

        // 1. Other Players
        if (world.frogs) {
            for (const [id, frog] of Object.entries(world.frogs)) {
                if (id === this.id || frog.isDead) continue;
                if (!frog.mesh) continue;
                candidates.push({ type: 'frog', id, object: frog, point: frog.mesh.position });
            }
        }

        // 2. Grapple Hooks
        if (world.grappleHooks) {
            for (const hook of world.grappleHooks) {
                candidates.push({ type: 'hook', id: `hook_${hook.uuid}`, object: hook, point: hook.position });
            }
        }

        // 3. Ball
        if (world.ball && world.ball.mesh) {
            candidates.push({ type: 'ball', id: 'ball', object: world.ball, point: world.ball.mesh.position });
        }

        // 4. Scooters
        if (world.scooters) {
            for (const scooter of world.scooters) {
                if (scooter.rider) continue;
                candidates.push({ type: 'scooter', id: `scooter_${scooter.id}`, object: scooter, point: scooter.mesh.position });
            }
        }

        return candidates;
    }

    getWallTarget() {
        // Obsolete: functionality merged into selectTongueTarget
        return null;
    }

    /**
     * Create or update the laser sight visual
     */
    updateLaserSight(input, dt) {
        if (!this.world || !this.world.camera) return;

        // Hide laser if tongue is active or drawing/placing
        if (this.tongue.state !== 'idle' || this.isRidingScooter) {
            if (this.laserLine) this.laserLine.visible = false;
            if (this.laserDot) this.laserDot.visible = false;
            return;
        }

        if (!this.laserLine) {
            // Create laser line
            const laserGeo = new THREE.BufferGeometry();
            const positions = new Float32Array(6);
            laserGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            const laserMat = new THREE.LineBasicMaterial({
                color: 0xff0000,
                transparent: true,
                opacity: Config.tongueLaserIntensity || 0.4,
                depthWrite: false
            });
            this.laserLine = new THREE.Line(laserGeo, laserMat);
            this.laserLine.frustumCulled = false;
            this.world.scene.add(this.laserLine);

            // Create laser dot
            const dotGeo = new THREE.SphereGeometry(0.1, 8, 8);
            const dotMat = new THREE.MeshBasicMaterial({
                color: 0xff0000,
                transparent: true,
                opacity: 0.8,
                depthTest: false
            });
            this.laserDot = new THREE.Mesh(dotGeo, dotMat);
            this.world.scene.add(this.laserDot);
        }

        const mouthPos = this.getMouthPosition();

        // Find actual target to "Stick" to using modern acquisition
        const bestTarget = this.selectTongueTarget(this.world, input, this.world.camera, dt);

        // "Remove Stick with Air": If we hit nothing (Sky), hide the laser dot and potentially the line
        if (!bestTarget) {
            if (this.laserLine) this.laserLine.visible = false;
            if (this.laserDot) this.laserDot.visible = false;
            return;
        }

        const targetPoint = bestTarget.point;

        this.laserLine.visible = true;
        this.laserDot.visible = true;

        // Update line positions
        const positions = this.laserLine.geometry.attributes.position.array;
        positions[0] = mouthPos.x;
        positions[1] = mouthPos.y;
        positions[2] = mouthPos.z;
        positions[3] = targetPoint.x;
        positions[4] = targetPoint.y;
        positions[5] = targetPoint.z;
        this.laserLine.geometry.attributes.position.needsUpdate = true;

        // Update dot
        this.laserDot.position.copy(targetPoint);

        // Color feedback: Green if locked on target
        if (bestTarget.type !== 'wall' && bestTarget.type !== 'miss') {
            this.laserLine.material.color.setHex(0x00ff88);
            this.laserDot.material.color.setHex(0x00ff88);
            this.laserDot.scale.set(1.5, 1.5, 1.5);
        } else {
            this.laserLine.material.color.setHex(0xff0000);
            this.laserDot.material.color.setHex(0xff0000);
            this.laserDot.scale.set(1, 1, 1);
        }
    }

    /**
     * Create tongue visual elements (thick tube + tip)
     */
    createTongueVisual() {
        if (this.tongueLine) return; // Already created

        // Store curve points for TubeGeometry updates
        this.tongueSegmentCount = 16;
        this.tongueCurvePoints = [];
        for (let i = 0; i <= this.tongueSegmentCount; i++) {
            this.tongueCurvePoints.push(new THREE.Vector3(0, 0, 0));
        }

        // Create initial curve and tube geometry
        const curve = new THREE.CatmullRomCurve3(this.tongueCurvePoints);
        const tubeRadius = Config.tongueThicknessBase || 0.08;
        const tongueGeometry = new THREE.TubeGeometry(curve, this.tongueSegmentCount, tubeRadius, 8, false);

        const tongueMaterial = new THREE.MeshBasicMaterial({
            color: Config.tongueColor
        });

        this.tongueLine = new THREE.Mesh(tongueGeometry, tongueMaterial);
        this.tongueLine.visible = false;
        this.tongueLine.frustumCulled = false;

        // Create tongue tip (sphere)
        const tipGeometry = new THREE.SphereGeometry(Config.tongueTipSize, 8, 8);
        const tipMaterial = new THREE.MeshBasicMaterial({ color: Config.tongueColor });
        this.tongueTip = new THREE.Mesh(tipGeometry, tipMaterial);
        this.tongueTip.visible = false;

        // Add to scene (not to frog mesh, because tongue needs world coords)
        if (this.mesh.parent) {
            this.mesh.parent.add(this.tongueLine);
            this.mesh.parent.add(this.tongueTip);
        }
    }

    shootTongue(input, world) {
        if (this.isDead || input?.blocked) return;
        if (this.isRidingScooter) return; // Can't use tongue while riding
        // Chain swings: a new shot cancels a retracting tongue immediately.
        if (this.tongue.state === 'retracting') this.finishTongue(true);
        if (this.tongue.state !== 'idle') return;
        if (this.tongue.cooldownTimer > 0) return;
        this.world = world;

        // Frogs, the ball and scooters under the reticle keep the grab/pull.
        const direct = this.selectTongueTarget(world, input, world.camera, 0);
        let target = direct && ['frog', 'ball', 'scooter'].includes(direct.type) ? direct : null;
        if (!target) {
            const anchor = this.findSwingAnchor(world, input, world.camera);
            if (anchor) target = { type: 'swing', id: null, object: null, point: anchor, confidence: 1 };
        }
        if (!target) {
            _raycaster.setFromCamera(input.mouse, world.camera);
            this.playTongueMiss(_raycaster.ray.direction.clone());
            return;
        }

        this.tongue.target = target;
        this.tongue.lockedPoint.copy(target.point);
        this.tongue.state = 'extending';
        this.tongue.startTime = performance.now();
        this.tongue.progress = 0;
        this.tongueStartPos.copy(this.getMouthPosition());
        // Longer webs take a touch longer, but even 45 units lands in ~0.16 s.
        this.tongue.extendDuration = target.type === 'swing'
            ? THREE.MathUtils.clamp(this.tongueStartPos.distanceTo(target.point) / 260, 0.05, 0.16)
            : Config.tongueExtendDuration;
        this.audio?.playSpatial?.('tongue_shoot', this.tongueStartPos, { volume: 0.5 });

        this.createTongueVisual();
        if (this.tongueLine) this.tongueLine.visible = true;
        if (this.tongueTip) this.tongueTip.visible = true;
    }

    /**
     * Spider-Man style anchor picking. Uses the building under the reticle
     * if it is in range and above the frog; otherwise fans rays up and ahead
     * (camera forward blended with travel direction) and scores the hits:
     * far ahead, comfortably high, close to straight on.
     */
    findSwingAnchor(world, input, camera) {
        const blockers = world.swingAnchors || world.cameraBlockers || [];
        if (!blockers.length) return null;
        const mouth = this.getMouthPosition();
        const range = Config.swingRange;
        _raycaster.near = 0;
        // Only the instances within reach (InstanceIndex.js), plus any plain meshes.
        const idx = world.anchorIndex, extras = world.anchorExtras || [];
        const nearby = idx ? idx.near(mouth, range + 1, this._anchorCands ||= []) : null;
        const cast = () => {
            if (!idx) return _raycaster.intersectObjects(blockers, false);
            const hits = idx.raycast(_raycaster, nearby);
            if (extras.length) { hits.push(..._raycaster.intersectObjects(extras, false)); hits.sort((a, b) => a.distance - b.distance); }
            return hits;
        };

        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward); forward.y = 0;
        if (forward.lengthSq() < 1e-4) forward.copy(this.getForwardDirection()).setY(0);
        forward.normalize();

        // Aimed: the reticle's building, if it is in range, above the frog and
        // in front of it (rays can also clip buildings behind the frog).
        _raycaster.setFromCamera(input.mouse, camera);
        _raycaster.far = range + camera.position.distanceTo(mouth);
        const aimedHits = cast();
        _raycaster.far = Infinity;
        for (const hit of aimedHits) {
            const ahead = (hit.point.x - mouth.x) * forward.x + (hit.point.z - mouth.z) * forward.z;
            if (ahead < 2) continue;
            const height = hit.point.y - mouth.y;
            const flat = Math.hypot(hit.point.x - mouth.x, hit.point.z - mouth.z);
            // Too shallow to swing from (you'd drag along the street): auto-pick instead.
            if (hit.point.distanceTo(mouth) <= range && height > 1.5 && height / Math.max(flat, 0.1) > 0.35) return hit.point.clone();
            break;
        }
        const v = this.body?.velocity;
        const flat = v ? Math.hypot(v.x, v.z) : 0;
        if (flat > 6) forward.multiplyScalar(0.55).add(new THREE.Vector3(v.x / flat, 0, v.z / flat).multiplyScalar(0.45)).normalize();

        const dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), toHit = new THREE.Vector3();
        const flatSpeedNow = flat;
        let best = null;
        // High/near-forward first; low and wide angles catch houses and trees
        // set back from suburban streets.
        for (const elevation of [58, 45, 70, 34, 24, 16]) {
            const el = THREE.MathUtils.degToRad(elevation);
            for (const yawDeg of [0, 20, -20, 42, -42, 65, -65]) {
                dir.copy(forward).applyAxisAngle(up, THREE.MathUtils.degToRad(yawDeg)).multiplyScalar(Math.cos(el));
                dir.y = Math.sin(el);
                dir.normalize();
                _raycaster.set(mouth, dir);
                _raycaster.far = range;
                const hit = cast()[0];
                // Airborne swings may anchor about level with you (you drop into
                // the arc); from the street the anchor must be clearly above.
                const above = this.onGround ? 2.5 : 0.5;
                if (!hit || hit.point.y < Math.max(mouth.y + above, Config.swingMinAnchorHeight)) continue;
                toHit.subVectors(hit.point, mouth);
                const ahead = toHit.dot(forward);
                if (ahead < 3) continue;
                const height = hit.point.y - mouth.y;
                const flat = Math.hypot(toHit.x, toHit.z);
                const steep = height / Math.max(flat, 0.1);
                const normal = hitNormal(hit);
                // A wall facing straight back at us is a building in our path:
                // swinging toward it ends in a face-plant.
                const blocking = normal ? Math.max(0, -(normal.x * forward.x + normal.z * forward.z) - 0.6) * 40 : 0;
                // Ideal anchor sits well ahead (further when moving fast) so the
                // arc carries you forward, not straight up.
                const idealAhead = THREE.MathUtils.clamp(12 + flatSpeedNow * 0.5, 12, 30);
                const score = Math.min(height, 22) * 0.5
                    - Math.abs(ahead - idealAhead) * 0.6
                    - (this.onGround ? Math.max(0, 0.55 - steep) * 35 : 0)
                    - Math.abs(yawDeg) * 0.06 - blocking;
                if (!best || score > best.score) best = { point: hit.point.clone(), score };
            }
        }
        _raycaster.far = Infinity;
        return best?.point || null;
    }

    /**
     * Play a quick tongue poke for misses (no target found)
     */
    playTongueMiss(customAimDir = null) {
        // Quick visible poke forward then retract
        this.createTongueVisual();

        const aimDir = customAimDir || this.getForwardDirection();
        const range = Config.tongueRange || 15;

        this.tongue.target = {
            type: 'miss',
            id: null,
            object: null,
            point: this.getMouthPosition().add(aimDir.clone().multiplyScalar(range)),
            distance: range,
            angle: 0
        };
        this.tongue.lockedPoint.copy(this.tongue.target.point);
        this.tongue.state = 'extending';
        this.tongue.startTime = performance.now();
        this.tongue.progress = 0;

        this.tongueStartPos.copy(this.getMouthPosition());

        if (this.tongueLine) this.tongueLine.visible = true;
        if (this.tongueTip) this.tongueTip.visible = true;
    }

    /**
     * Main tongue update loop
     * Handles PHASE 2 (animation) and PHASE 3 (resolution)
     */
    updateTongue(dt, input = null) {
        if (this.isLocal && input?.blocked && this.tongue.state !== 'idle') {
            this.finishTongue();
            return;
        }
        // Update cooldown when idle
        if (this.tongue.state === 'idle') {
            this.tongue.cooldownTimer = Math.max(0, this.tongue.cooldownTimer - dt);
            return;
        }

        // Always update mouth position (start follows frog)
        this.tongueStartPos.copy(this.getMouthPosition());

        // Calculate elapsed time since animation started
        const elapsed = (performance.now() - this.tongue.startTime) / 1000;

        // === PHASE 2: EXTEND & COMMIT (animation only) ===
        if (this.tongue.state === 'extending') {
            if (this.isLocal && input && !input.tongueHeld && ['wall', 'hook', 'swing'].includes(this.tongue.target?.type)) {
                this.tongue.state = 'retracting';
                this.tongue.retractFrom = this.tongue.progress;
                this.tongue.startTime = performance.now();
                return;
            }
            const movingPoint = this.getTongueTargetPoint(this.tongue.target);
            if (movingPoint && !['wall', 'miss', 'swing'].includes(this.tongue.target?.type)) this.tongue.lockedPoint.copy(movingPoint);
            const duration = this.tongue.target?.type === 'miss'
                ? Config.tongueExtendDuration * 0.5  // Faster for miss
                : (this.tongue.extendDuration || Config.tongueExtendDuration);

            const t = Math.min(elapsed / duration, 1);

            // Power3.out easing: 1 - (1 - t)^3 (snappy extension)
            this.tongue.progress = 1 - Math.pow(1 - t, 3);

            if (t >= 1) {
                // Extension complete - resolve!
                this.resolveTongue();
            }
        }
        // === RETRACTING STATE ===
        else if (this.tongue.state === 'retracting') {
            const duration = Config.tongueRetractDuration;
            const t = Math.min(elapsed / duration, 1);

            // Linear retraction (or slight ease)
            this.tongue.progress = (this.tongue.retractFrom ?? 1) * (1 - t);

            if (t >= 1) {
                this.finishTongue();
            }
        }
        // === ATTACHED STATE (grappling) ===
        else if (this.tongue.state === 'attached') {
            this.updateGrapplePull(dt, input);
        }

        // Always update visual
        this.updateTongueVisual();
    }

    /**
     * PHASE 3: RESOLUTION
     * Called when tongue reaches target - decide hit or miss
     */
    resolveTongue() {
        const target = this.tongue.target;

        // Miss type (no target was found)
        if (!target || target.type === 'miss') {
            this.tongue.state = 'retracting';
            this.tongue.startTime = performance.now();
            return;
        }

        if (target.type === 'swing') {
            this.tongue.state = 'attached';
            this.playHitEffect();
            this.startSwing(this.tongue.lockedPoint);
            return;
        }

        // Check if target still exists and is valid
        if (target.type === 'frog' && (!target.object || target.object.isDead)) {
            this.tongue.state = 'retracting';
            this.tongue.startTime = performance.now();
            this.playMissEffect();
            return;
        }

        const currentPos = this.getTongueTargetPoint(target);
        if (!currentPos) {
            this.tongue.state = 'retracting';
            this.tongue.startTime = performance.now();
            return;
        }

        // === MAGNET RADIUS CHECK ===
        const mouth = this.getMouthPosition();
        if (mouth.distanceTo(currentPos) > Config.tongueRange || !this.hasTongueLineOfSight(this.world, mouth, currentPos)) {
            this.tongue.state = 'retracting';
            this.tongue.startTime = performance.now();
            this.playMissEffect();
            return;
        }
        // If target moved too far from locked position, it's a miss
        const movedDistance = this.tongue.lockedPoint.distanceTo(currentPos);
        const magnetThreshold = Config.tongueMagnetRadius * 3; // Allow some movement

        if (movedDistance > magnetThreshold) {
            // Target escaped - MISS!

            this.tongue.state = 'retracting';
            this.tongue.startTime = performance.now();
            this.playMissEffect();
            return;
        }

        // === SUCCESS - Apply effect based on target type ===
        this.tongue.lockedPoint.copy(currentPos);
        switch (target.type) {
            case 'frog':
                this.grabFrog(target.object);
                this.tongue.state = 'retracting';
                this.tongue.startTime = performance.now();
                this.playHitEffect();
                break;

            case 'hook':
            case 'wall':
                // Attach and start grappling
                this.tongue.state = 'attached';
                // Snap locked point to current position (magnet effect)
                this.tongue.lockedPoint.copy(currentPos);
                this.playHitEffect();

                this.startSwing(currentPos);
                break;

            case 'ball':
                this.grabBall(target.object);
                this.tongue.state = 'retracting';
                this.tongue.startTime = performance.now();
                this.playHitEffect();
                break;

            case 'scooter':
                this.pullScooter(target.object);
                this.tongue.state = 'retracting';
                this.tongue.startTime = performance.now();
                this.playHitEffect();
                break;

            default:
                this.tongue.state = 'retracting';
                this.tongue.startTime = performance.now();
        }
    }

    /**
     * Apply grab force to another frog
     */
    grabFrog(otherFrog) {
        if (!otherFrog || !otherFrog.body) return;

        const pullDir = new THREE.Vector3()
            .subVectors(this.mesh.position, otherFrog.mesh.position)
            .normalize();

        // Apply pull force to the other frog
        // Multiplayer targets apply the validated impulse on their own client.
        if (!this.world?.network) {
            otherFrog.body.velocity.x += pullDir.x * Config.tongueGrabForce;
            otherFrog.body.velocity.y += pullDir.y * Config.tongueGrabForce * 0.5;
            otherFrog.body.velocity.z += pullDir.z * Config.tongueGrabForce;
        }



        // Send to network if multiplayer
        if (this.world?.network) {
            this.world.network.socket.emit('tongueResult', {
                sourceId: this.id,
                targetId: otherFrog.id,
                type: 'pull'
            });
        }
    }

    /**
     * Apply grab force to ball
     */
    grabBall(ball) {
        if (!ball || !ball.body) return;

        const pullDir = new THREE.Vector3()
            .subVectors(this.mesh.position, ball.mesh.position)
            .normalize();

        // Pull ball toward frog
        ball.body.velocity.x += pullDir.x * Config.tongueGrabForce;
        ball.body.velocity.y += pullDir.y * Config.tongueGrabForce * 0.3;
        ball.body.velocity.z += pullDir.z * Config.tongueGrabForce;


    }

    /**
     * Apply pull to scooter (bring it closer)
     */
    pullScooter(scooter) {
        if (!scooter || !scooter.body) return;

        const pullDir = new THREE.Vector3()
            .subVectors(this.mesh.position, scooter.mesh.position)
            .normalize();

        scooter.body.velocity.x += pullDir.x * Config.tongueGrabForce * 0.5;
        scooter.body.velocity.z += pullDir.z * Config.tongueGrabForce * 0.5;


    }

    /**
     * Attached: per-frame swing input. The rope itself is enforced every
     * physics sub-step (see swingPostStep).
     */
    updateGrapplePull(dt, input) {
        const swing = this.swing;
        if (!swing || !this.body) return;
        swing.age += dt;

        // Steering: camera-relative input projected onto the swing plane.
        swing.steer.set(0, 0, 0);
        if (input?.keys) {
            let ix = 0, iz = 0;
            if (input.isMobile && input.analogMove) { ix = input.analogMove.x; iz = input.analogMove.y; }
            else {
                if (input.keys.forward) iz -= 1;
                if (input.keys.backward) iz += 1;
                if (input.keys.left) ix -= 1;
                if (input.keys.right) ix += 1;
            }
            const len = Math.hypot(ix, iz);
            if (len > 0) {
                if (len > 1) { ix /= len; iz /= len; }
                const angle = this.world?.cameraControlAngle ?? this.world?.cameraOrbitAngle ?? 0;
                const c = Math.cos(angle), s = Math.sin(angle);
                swing.steer.set(ix * c + iz * s, 0, -ix * s + iz * c);
            }
        }

        // Rope clipped by a building between frog and anchor: let go cleanly.
        if ((swing.checkFrame = (swing.checkFrame + 1) % 6) === 0 && this.world?.cameraBlockers) {
            const mouth = this.getMouthPosition();
            const toAnchor = swing.anchor.clone().sub(mouth);
            const d = toAnchor.length();
            if (d > 2) {
                _raycaster.set(mouth, toAnchor.divideScalar(d));
                _raycaster.near = 0; _raycaster.far = d - 1.2;
                const blocked = _raycaster.intersectObjects(this.world.cameraBlockers, false).length > 0;
                _raycaster.far = Infinity;
                if (blocked) { this.releaseTongue(false); return; }
            }
        }
    }

    // Rope + steering applied inside every physics sub-step so the swing
    // stays exactly on its arc at any frame rate.
    swingPostStep() {
        const swing = this.swing, body = this.body;
        if (!swing || !body) return;
        const h = 1 / 60;
        const a = swing.anchor, p = body.position, v = body.velocity;
        let rx = p.x - a.x, ry = p.y - a.y, rz = p.z - a.z;
        let d = Math.hypot(rx, ry, rz);
        if (d < 1e-3) return;
        let nx = rx / d, ny = ry / d, nz = rz / d;

        // Reel toward the target length: keeps the bottom of the arc off the
        // street, and the pull itself converts into speed.
        if (swing.length > swing.target) swing.length = Math.max(swing.target, swing.length - (Config.swingReelSpeed + (swing.length - swing.target) * 4) * h);

        // Steering + automatic forward drive along the tangent of the arc.
        const below = ny < 0.2;
        let sx = swing.steer.x * Config.swingSteer, sy = 0, sz = swing.steer.z * Config.swingSteer;
        if (below && swing.drive) { sx += swing.drive.x * Config.swingAssist; sz += swing.drive.z * Config.swingAssist; }
        const radial = sx * nx + sy * ny + sz * nz;
        v.x += (sx - nx * radial) * h; v.y += (sy - ny * radial) * h; v.z += (sz - nz * radial) * h;

        // Inextensible rope: clamp to length and remove outward velocity only
        // (tangential speed — the fun part — is kept).
        if (d > swing.length) {
            p.x = a.x + nx * swing.length; p.y = a.y + ny * swing.length; p.z = a.z + nz * swing.length;
            const out = v.x * nx + v.y * ny + v.z * nz;
            if (out > 0) { v.x -= nx * out; v.y -= ny * out; v.z -= nz * out; }
        }
        const speed = Math.hypot(v.x, v.y, v.z);
        if (speed > Config.swingMaxSpeed) { const k = Config.swingMaxSpeed / speed; v.x *= k; v.y *= k; v.z *= k; }
    }

    // At speed (swinging or flung), turn an imminent face-plant into a glide
    // along the wall: drop the velocity into the wall, keep the rest.
    glideAlongWalls() {
        const v = this.body?.velocity;
        const blockers = this.world?.cameraBlockers;
        if (!v || !blockers?.length || this.onGround) return;
        const speed = Math.hypot(v.x, v.y, v.z);
        if (speed < 14) return;
        if ((this._glideFrame = ((this._glideFrame || 0) + 1) % 2) !== 0) return;
        const dir = _tmpGlideDir.set(v.x / speed, v.y / speed, v.z / speed);
        _raycaster.set(this.mesh.position, dir);
        _raycaster.near = 0; _raycaster.far = 0.9 + speed * 0.12;
        const hit = _raycaster.intersectObjects(blockers, false)[0];
        _raycaster.far = Infinity;
        if (!hit) return;
        const n = hitNormal(hit, _tmpGlideNormal);
        if (!n) return;
        const into = v.x * n.x + v.y * n.y + v.z * n.z;
        if (into >= 0) return;
        // Tumbling bodies bounce off walls; flying frogs glide along them.
        const k = this.tumble ? 1.35 : 1;
        v.x -= n.x * into * k; v.y -= n.y * into * k; v.z -= n.z * into * k;
    }

    // Pushed by an angry townsfrog: knocked back, small hop, brief daze.
    takeShove(dir, strength = 7) {
        if (!this.body || this.isDead) return;
        if (this.isRidingScooter && this.currentScooter) this.currentScooter.dismount();
        if (this.tongue.state !== 'idle') this.finishTongue(true);
        const v = this.body.velocity;
        v.x += dir.x * strength; v.z += dir.z * strength;
        v.y = Math.max(v.y, 4.5);
        const pos = this.mesh.position;
        this.particles?.spawnPunchImpact?.(pos, dir);
        this.world?.blood?.spray(pos, dir, .5);
        this.hurt(10 + strength * .8, 'shove');
        this.world?.triggerScreenShake?.(.18, .18);
        this.audio?.playSpatial?.('punch', pos, { volume: .6 });
        this.audio?.playSpatial?.(Math.random() > .5 ? 'grunt1' : 'grunt2', pos, { volume: .6 });
        this.showHitTint?.();
    }

    // Damage from the world (vehicles, angry frogs, cops, falls). Local only:
    // dying reports to the server, which respawns us as usual.
    hurt(amount, source = 'world') {
        if (!this.isLocal || this.isDead || amount <= 0) return;
        if (performance.now() < (this.arrestedUntil || 0)) return;
        this.lastHurtSource = source;
        this.takeDamage(Math.round(amount), null, false, amount >= 60, null);
    }

    // Slow regeneration after a few seconds without taking damage.
    regenerate(dt) {
        if (!this.isLocal || this.isDead || this.health >= Config.maxHealth) return;
        if (performance.now() - (this.lastDamageAt || 0) < Config.healthRegenDelay * 1000) return;
        this.health = Math.min(Config.maxHealth, this.health + Config.healthRegenRate * dt);
    }

    isStunned() {
        return (!!this.tumble && this.tumble.time < this.tumble.stun) || performance.now() < (this.arrestedUntil || 0);
    }

    /**
     * Hit by a moving vehicle: launch along the vehicle's travel plus away
     * from it, scaled by impact speed, and tumble head-over-heels until we
     * land and roll back onto our feet. Returns false while still recovering.
     */
    hitByVehicle(vehicleVel, normal, impactSpeed) {
        if (!this.body || this.isDead) return false;
        const now = performance.now();
        if (now < (this.vehicleHitUntil || 0)) return false;
        this.vehicleHitUntil = now + 650;
        const scooter = this.isRidingScooter ? this.currentScooter : null;
        if (scooter?.guardSaves?.(impactSpeed * 1.4, normal)) { this.hurt(4 + impactSpeed * 1.2, 'vehicle'); return true; } // Crash Guard took it
        this.hurt(12 + impactSpeed * 4.2, 'vehicle');
        if (this.isDead) return true;
        if (scooter) {
            scooter.dismount();
            // The scooter gets ploughed away too.
            scooter.wreckOut?.(new THREE.Vector3(vehicleVel.x * .9 + normal.x * 4, 0, vehicleVel.z * .9 + normal.z * 4), impactSpeed);
        }
        if (this.tongue.state !== 'idle') this.finishTongue(true);
        const launch = Math.min(impactSpeed, 32);
        const v = this.body.velocity;
        v.x = vehicleVel.x * 1.15 + normal.x * (4 + launch * .35);
        v.z = vehicleVel.z * 1.15 + normal.z * (4 + launch * .35);
        v.y = Math.max(v.y, 6.5 + launch * .7);
        const flat = new THREE.Vector3(v.x, 0, v.z);
        if (flat.lengthSq() < 1e-4) flat.set(normal.x, 0, normal.z);
        flat.normalize();
        this.tumble = {
            axis: new THREE.Vector3(flat.z, 0, -flat.x), // roll forward along the flight path
            angle: 0, spin: 9 + launch * .7, time: 0, stun: .7 + launch * .025,
            landed: false, q: new THREE.Quaternion(),
        };
        // Body flops in the air: random secondary wobble axis.
        this.tumble.wobble = new THREE.Vector3(Math.random() - .5, 0, Math.random() - .5).normalize();
        const pos = this.mesh.position;
        this.particles?.spawnPunchImpact?.(pos, flat);
        this.particles?.spawnLandingDust?.(pos.clone().setY(pos.y - .4), 12, this.color);
        this.world?.triggerScreenShake?.(.35 + launch * .025, .35);
        if (this.audio) {
            this.audio.playSpatial('punch', pos, { volume: Math.min(1, .5 + launch / 30) });
            this.audio.playSpatial(Math.random() > .5 ? 'grunt1' : 'grunt2', pos, { volume: .8 });
        }
        return true;
    }

    // Thrown off a scooter (wipeout): fly with this velocity and tumble.
    crashOff(vel, impact, source = 'scooter') {
        if (!this.body || this.isDead) return false;
        this.vehicleHitUntil = performance.now() + 500;
        this.hurt(6 + impact * 2.2, source);
        if (this.isDead) return true;
        if (this.tongue.state !== 'idle') this.finishTongue(true);
        this.body.velocity.set(vel.x, vel.y, vel.z);
        const flat = new THREE.Vector3(vel.x, 0, vel.z);
        if (flat.lengthSq() < 1e-4) flat.set(Math.sin(this.facingAngle), 0, Math.cos(this.facingAngle));
        flat.normalize();
        const launch = Math.min(impact, 30);
        this.tumble = {
            axis: new THREE.Vector3(flat.z, 0, -flat.x),
            angle: 0, spin: 8 + launch * .6, time: 0, stun: .6 + launch * .025,
            landed: false, q: new THREE.Quaternion(),
            wobble: new THREE.Vector3(Math.random() - .5, 0, Math.random() - .5).normalize(),
        };
        const pos = this.mesh.position;
        this.particles?.spawnPunchImpact?.(pos, flat);
        if (this.audio) this.audio.playSpatial(Math.random() > .5 ? 'grunt1' : 'grunt2', pos, { volume: .8 });
        return true;
    }

    updateTumble(dt) {
        const t = this.tumble;
        if (!t) return;
        t.time += dt;
        if (!t.landed && this.onGround && t.time > .2) {
            t.landed = true;
            // Finish the roll on the nearest upright angle.
            t.target = Math.ceil(t.angle / (Math.PI * 2)) * Math.PI * 2;
            const impact = Math.abs(this.lastVelocityY || 0);
            // Thud: a stain where we land.
            this.world?.blood?.spray(this.mesh.position, new THREE.Vector3(this.body.velocity.x, 0, this.body.velocity.z), .4);
            this.particles?.spawnLandingDust?.(this.mesh.position.clone().setY(this.mesh.position.y - .4), Math.max(6, impact), this.color);
        }
        if (t.landed) {
            t.angle += (t.target - t.angle) * Math.min(1, dt * 9);
            // Ground friction while sliding after the crash.
            this.body.velocity.x *= Math.max(0, 1 - dt * 3);
            this.body.velocity.z *= Math.max(0, 1 - dt * 3);
            if (Math.abs(t.target - t.angle) < .03 && t.time >= t.stun) { this.tumble = null; return; }
        } else {
            t.angle += t.spin * dt;
            t.dripIn = (t.dripIn ?? 0) - dt;
            if (t.time < .9 && t.dripIn <= 0) { t.dripIn = .06; this.world?.blood?.drip(this.mesh.position); }
        }
        const wobble = Math.sin(t.time * 11) * (t.landed ? 0 : .35);
        t.q.setFromAxisAngle(t.axis, t.angle);
        const wq = _tmpTumbleQ.setFromAxisAngle(t.wobble, wobble);
        this.mesh.quaternion.premultiply(t.q).premultiply(wq);
    }

    startSwing(point) {
        if (!this.body || !this.world?.physics) return;
        this.stopSwing();
        const mouth = this.body.position;
        const dist = Math.hypot(point.x - mouth.x, point.y - mouth.y, point.z - mouth.z);
        const drive = new THREE.Vector3(point.x - mouth.x, 0, point.z - mouth.z);
        if (drive.lengthSq() > 1e-4) drive.normalize(); else drive.copy(this.getForwardDirection()).setY(0).normalize();
        // Rope target: a little shorter than the gap, and short enough that the
        // lowest point of the arc clears the ground by swingGroundClearance.
        const groundY = Math.min(0, mouth.y - 0.5);
        const clearanceLength = point.y - groundY - Config.swingGroundClearance;
        const target = Math.max(Config.swingMinLength, Math.min(dist * Config.swingAttachShorten, clearanceLength));
        this.swing = {
            anchor: point.clone(), length: Math.max(target, dist), target,
            age: 0, steer: new THREE.Vector3(), drive, checkFrame: 0, groundY,
        };
        // Leave the ground on attach, like jumping into the swing.
        if (this.onGround || this.body.velocity.y < 2) this.body.velocity.y = Math.max(this.body.velocity.y, Config.swingLaunch);
        this.body.linearDamping = 0;
        this._swingListener ||= () => this.swingPostStep();
        this.world.physics.world.addEventListener('postStep', this._swingListener);
        this.isSwinging = true;
        this.ropeWrapPoints = [];
        this.ropeCurrentAnchor = null;
    }

    stopSwing() {
        if (this._swingListener && this.world?.physics) this.world.physics.world.removeEventListener('postStep', this._swingListener);
        this.swing = null;
        if (this.body) this.body.linearDamping = Config.linearDamping;
        this.isSwinging = false;
    }

    /**
     * Finish tongue action and reset state
     */
    finishTongue(chaining = false) {
        this.stopSwing();
        this.ropeWrapPoints = [];
        this.ropeCurrentAnchor = null;
        this.tongue.retractFrom = undefined;
        this.tongue.state = 'idle';
        this.tongue.progress = 0;
        // Swings and misses chain with no cooldown; grabs keep a short one.
        const type = this.tongue.target?.type;
        this.tongue.target = null;
        this.tongue.cooldownTimer = chaining || type === 'swing' || type === 'miss' ? 0 : Config.tongueCooldown;
        if (this.tongueLine) this.tongueLine.visible = false;
        if (this.tongueTip) this.tongueTip.visible = false;
    }

    /**
     * Release tongue (called when player releases button). Flings the frog
     * along its swing with a boost and a little lift.
     */
    releaseTongue(fling = true) {
        if (this.tongue.state !== 'attached') return;
        if (fling && this.body && this.swing) {
            const v = this.body.velocity;
            const speed = Math.hypot(v.x, v.y, v.z);
            if (speed > 4) {
                const boost = Math.min(speed * Config.swingReleaseBoost, Config.swingReleaseBoostMax) / speed;
                v.x += v.x * boost; v.y += v.y * boost; v.z += v.z * boost;
            }
            if (v.y > -6) v.y += Config.swingReleaseLift;
        }
        this.stopSwing();
        this.tongue.state = 'retracting';
        this.tongue.retractFrom = 1;
        this.tongue.startTime = performance.now();
    }

    /**
     * Update tongue visual (thick tube + tip position)
     */
    updateTongueVisual() {
        if (!this.tongueLine || !this.tongueTip || !this.tongueCurvePoints) return;

        // Calculate current tongue end based on progress
        const targetPos = this.tongue.lockedPoint;
        const currentEnd = new THREE.Vector3().lerpVectors(
            this.tongueStartPos,
            targetPos,
            this.tongue.progress
        );

        const segments = this.tongueSegmentCount || 16;

        const time = performance.now() / 1000;
        const isAttached = this.tongue.state === 'attached';
        const isExtending = this.tongue.state === 'extending';
        const ropePath = isAttached && this.ropeWrapPoints?.length
            ? [this.tongueStartPos, this.ropeCurrentAnchor, ...this.ropeWrapPoints.slice().reverse()]
            : null;
        const pathLengths = ropePath?.slice(1).map((p, i) => p.distanceTo(ropePath[i]));
        const totalPath = pathLengths?.reduce((sum, n) => sum + n, 0);

        // --- High-End Visuals: Dynamic Sag & Wobble ---
        const dist = this.tongueStartPos.distanceTo(currentEnd);

        // Get player velocity for swing-based effects
        let swingSpeed = 0;
        let velDir = new THREE.Vector3(0, 0, 0);
        if (this.body && isAttached) {
            const vel = this.body.velocity;
            swingSpeed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
            velDir.set(vel.x, vel.y, vel.z).normalize();
        }

        // Sag amount: More sag when attached and close (slack), less when stretched
        let sagBase = 0;
        if (isAttached) {
            const maxSlackDist = 8.0;
            sagBase = Math.max(0, (maxSlackDist - dist) * 0.2);
            sagBase *= Math.max(0.2, 1 - swingSpeed * 0.05);
        }

        // Swing bow: Tongue bows opposite to movement direction
        const swingBow = isAttached ? Math.min(swingSpeed * 0.08, 0.8) : 0;

        // Wobble amount (faster during extension)
        const wobbleIntensity = isExtending ? 0.12 : (isAttached ? 0.03 : 0);
        const wobbleSpeed = isExtending ? 30 : 12;
        const wobble = Math.sin(time * wobbleSpeed) * wobbleIntensity;

        // Update curve points
        for (let i = 0; i <= segments; i++) {
            const t = i / segments;
            const p = this.tongueCurvePoints[i];
            p.lerpVectors(this.tongueStartPos, currentEnd, t);
            if (ropePath && totalPath > 0) {
                let remaining = t * totalPath;
                for (let section = 0; section < pathLengths.length; section++) {
                    const length = pathLengths[section];
                    if (remaining <= length || section === pathLengths.length - 1) {
                        p.lerpVectors(ropePath[section], ropePath[section + 1], length > 0 ? Math.min(1, remaining / length) : 0);
                        break;
                    }
                    remaining -= length;
                }
            }

            // Parabola factor (strongest in middle of tongue)
            const archFactor = Math.sin(t * Math.PI);

            // Apply gravity sag
            if (sagBase > 0) {
                p.y -= archFactor * sagBase;
            }

            // Apply swing bow (tongue bends opposite to velocity)
            if (swingBow > 0) {
                p.x -= velDir.x * archFactor * swingBow;
                p.z -= velDir.z * archFactor * swingBow;
            }

            // Apply organic wobble wave
            if (isExtending || isAttached) {
                const waveOffset = Math.sin(t * Math.PI * 2 + time * 10) * (wobble * archFactor);
                p.z += waveOffset;
                p.x += waveOffset * 0.5;
            }
        }

        // Update existing GPU buffers rather than allocating new geometry every frame.
        const curve = new THREE.CatmullRomCurve3(this.tongueCurvePoints);
        const tubeRadius = Config.tongueThicknessBase || 0.08;
        const frames = curve.computeFrenetFrames(segments, false);
        const positions = this.tongueLine.geometry.attributes.position;
        const normals = this.tongueLine.geometry.attributes.normal;
        const normal = new THREE.Vector3();
        for (let i = 0; i <= segments; i++) {
            const centre = curve.getPointAt(i / segments);
            const radius = THREE.MathUtils.lerp(tubeRadius, Config.tongueThicknessTip || 0.04, i / segments);
            for (let j = 0; j <= 8; j++) {
                const angle = j / 8 * Math.PI * 2;
                normal.copy(frames.normals[i]).multiplyScalar(-Math.cos(angle)).addScaledVector(frames.binormals[i], Math.sin(angle)).normalize();
                const index = i * 9 + j;
                positions.setXYZ(index, centre.x + normal.x * radius, centre.y + normal.y * radius, centre.z + normal.z * radius);
                normals.setXYZ(index, normal.x, normal.y, normal.z);
            }
        }
        positions.needsUpdate = normals.needsUpdate = true;

        // Update tip position
        this.tongueTip.position.copy(currentEnd);

        // Pulse tip scale - bigger pulse when extending
        const pulseIntensity = isExtending ? 0.2 : 0.1;
        const tipPulse = 1.0 + Math.sin(time * 15) * pulseIntensity;
        this.tongueTip.scale.setScalar(tipPulse);
    }



    /**
     * Visual feedback - HIT effect
     */
    playHitEffect() {
        // Camera punch/shake
        if (this.world && this.isLocal) {
            this.world.triggerScreenShake(0.5, 0.1);

            // Spawn wet splatter at the hit point
            if (this.particles && this.tongue.target) {
                this.particles.spawnTongueImpact(this.tongue.lockedPoint, Config.tongueColor);
            }

            // Play Hit Sound based on target type
            if (this.audio && this.tongue.target) {
                const type = this.tongue.target.type;
                if (type === 'frog') {
                    const sound = Math.random() > 0.5 ? 'tongue_hit_player1' : 'tongue_hit_player2';
                    this.audio.playSpatial(sound, this.tongue.lockedPoint);
                } else {
                    this.audio.playSpatial('tongue_hit_surface', this.tongue.lockedPoint);
                }
            }
        }
    }

    /**
     * Visual feedback - MISS effect
     */
    playMissEffect() {
        // Small screen shake for feedback
        if (this.world && this.isLocal) {
            this.world.triggerScreenShake(0.2, 0.05);
        }

        // Play Miss Sound
        if (this.audio) {
            this.audio.playSpatial('tongue_miss', this.getMouthPosition(), { volume: 0.5 });
        }
    }

    updateEyes(targetPoint) {
        if (!this.pupils || this.pupils.length === 0 || !targetPoint) return;

        this.pupils.forEach(pupil => {
            const localTarget = pupil.parent.worldToLocal(targetPoint.clone());
            const startPos = pupil.userData.initialPos;

            // Calculate vector from center
            const diff = new THREE.Vector3().subVectors(localTarget, startPos);

            // Lock Z axis (depth) to prevent popping out
            diff.z = 0;

            // Clamp radius
            const maxRadius = 0.12;
            if (diff.length() > maxRadius) {
                diff.normalize().multiplyScalar(maxRadius);
            }

            const targetPos = startPos.clone().add(diff);
            pupil.position.lerp(targetPos, 0.2);
        });
    }

    // Trigger punch animation (visual only, for remote players)
    remotePunch() {
        this.punchTimer = 0;
        this.isPunching = true;
        this.punchProgress = 0;
        this.punchHitChecked = false;
    }

    takeDamage(amount, knockback, isNetworked = false, isCritical = false, attackerId = null) {
        if (this.isDead) return;

        this.health -= amount;
        this.lastDamageAt = performance.now();

        // Track last attacker for kill credit
        if (attackerId) {
            this.lastAttackerId = attackerId;
        }

        this.showHealthBar();
        this.updateHealthBar();
        this.showHitTint();

        if (this.particles && this.mesh) {
            const hitPos = this.mesh.position.clone();
            hitPos.y += 0.5;
            const hitDir = knockback
                ? new THREE.Vector3(knockback.x, knockback.y, knockback.z).normalize()
                : new THREE.Vector3(0, 1, 0);
            this.particles.spawnPunchImpact(hitPos, hitDir);
        }

        if (this.isLocal && this.world) {
            const shakeAmount = isCritical ? 2.0 : 1.0;
            this.world.triggerScreenShake(shakeAmount, 0.50);
        }

        if (knockback && this.body && this.body.type !== 2) {
            this.body.velocity.set(knockback.x, knockback.y, knockback.z);
        }

        this.showDamageToast(amount, isCritical);

        if (this.health <= 0) {
            this.health = 0;
            this.die(isNetworked);
        }
    }

    showHitTint() {
        this.bodyMesh.traverse((child) => {
            if (child.isMesh && child.material) {
                if (!child.userData.originalColor) {
                    if (child.material.color) {
                        child.userData.originalColor = child.material.color.clone();
                    }
                }
                if (child.material.color) {
                    const red = new THREE.Color(0xff0000);
                    child.material.color.lerp(red, 0.6);
                }
            }
        });

        if (this.hitTintTimeout) clearTimeout(this.hitTintTimeout);
        this.hitTintTimeout = setTimeout(() => {
            this.fadeHitTint();
        }, 100);
    }

    fadeHitTint() {
        let progress = 0;
        const fadeInterval = setInterval(() => {
            progress += 0.1;

            this.bodyMesh.traverse((child) => {
                if (child.isMesh && child.material && child.userData.originalColor) {
                    child.material.color.lerp(child.userData.originalColor, 0.3);
                }
            });

            if (progress >= 1) {
                clearInterval(fadeInterval);
                this.bodyMesh.traverse((child) => {
                    if (child.isMesh && child.material && child.userData.originalColor) {
                        child.material.color.copy(child.userData.originalColor);
                    }
                });
            }
        }, 50);
    }

    showHealthBar() {
        this.healthBarVisible = true;
        this.healthBarVisibleTimer = 3.0;

        if (this.isHidden) {
            this.healthBarContainer.style.opacity = this.isLocal ? '0.2' : '0';
        } else {
            this.healthBarContainer.style.opacity = '1';
        }
    }

    hideHealthBar() {
        this.healthBarVisible = false;
        this.healthBarContainer.style.opacity = '0';
    }

    updateHealthBarVisibility(dt) {
        if (this.healthBarVisible && this.healthBarVisibleTimer > 0) {
            this.healthBarVisibleTimer -= dt;
            if (this.healthBarVisibleTimer <= 0) {
                this.hideHealthBar();
            } else if (this.isHidden) {
                this.healthBarContainer.style.opacity = this.isLocal ? '0.2' : '0';
            }
        }
    }

    die(isNetworked = false) {
        if (this.isDead) return;
        this.finishTongue();

        if (this.isRidingScooter && this.currentScooter) {
            this.currentScooter.dismount();
        }

        this.isDead = true;
        this.deathTimer = 0;
        this.respawnTimer = Config.respawnTime;

        if (this.particles) {
            this.particles.spawnDeathDisperse(this.mesh.position, this.color);
        }

        this.setMeshOpacity(0);
        this.bodyMesh.visible = false;

        if (this.body) {
            this.body.velocity.set(0, 0, 0);
            this.body.position.y = 1000;
        }

        this.healthBarContainer.style.display = 'none';

        if (this.isLocal && window.showDeathScreen) {
            window.showDeathScreen();
        }

        if (this.audio) {
            this.audio.play('death', { volume: 0.8, randomizePitch: false });
        }

        if (this.isLocal && !isNetworked && this.world && this.world.network) {
            this.world.network.sendDeath(this.lastAttackerId || null);
        }
    }

    respawn(isNetworked = false) {
        // Already up and in a hospital bed (the server's respawn can arrive after ours).
        if (this.isLocal && !this.isDead && this.world?.hospital?.inside) return;
        this.lastGroundTime = this.jumpBufferedUntil = -Infinity;
        this.jumpCooldown = 0;
        this.isDead = false;
        this.health = Config.maxHealth;
        this.deathTimer = 0;
        this.lastAttackerId = null;

        if (this.body) {
            const spawn = this.world?.getSpawnPoint?.() || { x: 0, y: 10, z: 0 };
            this.body.position.set(spawn.x, spawn.y, spawn.z);
            this.body.velocity.set(0, 0, 0);
            this.mesh.position.set(spawn.x, spawn.y, spawn.z);
        }

        this.setHidden(false);
        this.setMeshOpacity(1);
        this.bodyMesh.visible = true;

        this.healthBarContainer.style.display = 'block';
        this.updateHealthBar();

        if (this.isLocal && window.hideDeathScreen) {
            window.hideDeathScreen();
        }

        if (this.audio) {
            this.audio.playSpatial('respawn', this.mesh.position);
        }

        if (this.isLocal && !isNetworked && this.world && this.world.network) {
            this.world.network.sendRespawn();
        }
        // Local frog: wake up in Hop General instead of the plaza.
        if (this.isLocal) this.world?.hospital?.admit();
    }

    setHidden(isHidden) {
        if (this.isHidden === isHidden) return;
        this.isHidden = isHidden;

        const opacity = isHidden ? (this.isLocal ? '0.2' : '0') : '1';
        const display = isHidden && !this.isLocal ? 'none' : 'block';

        if (this.nameTagDiv) {
            this.nameTagDiv.style.opacity = opacity;
            this.nameTagDiv.style.display = display;
            this.nameTagDiv.style.transition = 'opacity 0.3s ease';
        }

        if (this.healthBarContainer) {
            if (isHidden) {
                this.healthBarContainer.style.opacity = this.isLocal ? '0.2' : '0';
                if (!this.isLocal) this.healthBarContainer.style.display = 'none';
            } else {
                this.healthBarContainer.style.display = 'block';
                if (this.healthBarVisibleTimer > 0) {
                    this.healthBarContainer.style.opacity = '1';
                } else {
                    this.healthBarContainer.style.opacity = '0';
                }
            }
        }

        if (this.chatBubbleDiv) {
            this.chatBubbleDiv.style.opacity = opacity;
            this.chatBubbleDiv.style.display = display;
        }

        if (this.isLocal) {
            this.setMeshOpacity(isHidden ? 0.7 : 1.0);
        }
    }

    updateHealthBar() {
        if (!this.healthBarFill) return;

        const percent = (this.health / Config.maxHealth) * 100;
        this.healthBarFill.style.width = `${percent}%`;

        this.healthBarFill.classList.remove('low', 'critical');
        if (percent <= 25) {
            this.healthBarFill.classList.add('critical');
        } else if (percent <= 50) {
            this.healthBarFill.classList.add('low');
        }
    }

    setMeshOpacity(opacity) {
        this.bodyMesh.traverse((child) => {
            if (child.isMesh && child.material) {
                child.material.transparent = true;
                child.material.opacity = opacity;
            }
        });
    }

    showDamageToast(amount, isCritical = false) {
        const toastDiv = document.createElement('div');
        toastDiv.className = 'damage-toast' + (isCritical ? ' critical' : '');
        toastDiv.textContent = isCritical ? `CRIT! -${amount}` : `-${amount}`;

        const toast = new CSS2DObject(toastDiv);
        toast.position.set(
            (Math.random() - 0.5) * 0.5,
            2.5 + Math.random() * 0.5,
            0
        );
        this.mesh.add(toast);

        setTimeout(() => {
            this.mesh.remove(toast);
            toastDiv.remove();
        }, 1000);
    }

    dispose() {
        if (this.chatBubbleDiv && this.chatBubbleDiv.parentNode) {
            this.chatBubbleDiv.parentNode.removeChild(this.chatBubbleDiv);
        }
        if (this.healthBarContainer && this.healthBarContainer.parentNode) {
            this.healthBarContainer.parentNode.removeChild(this.healthBarContainer);
        }
        if (this.nameTagDiv && this.nameTagDiv.parentNode) {
            this.nameTagDiv.parentNode.removeChild(this.nameTagDiv);
        }

        if (this.chatTimer) {
            clearTimeout(this.chatTimer);
            this.chatTimer = null;
        }

        this.bodyMesh.traverse((child) => {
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
}

// Perimeter of a rounded rectangle (half-width hw, half-depth hd, corner r)
// as [x, z] points, from the front-left round the back to the front-right,
// leaving the front centre open (where the frog's face is).
function vestOutline(hw, hd, r, gap = .3, n = 6) {
    const pts = [];
    const corner = (cx, cz, a0) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } };
    pts.push([-gap, hd]);
    corner(-hw + r, hd - r, Math.PI / 2);          // front-left
    corner(-hw + r, -hd + r, Math.PI);             // back-left
    corner(hw - r, -hd + r, Math.PI * 1.5);        // back-right
    corner(hw - r, hd - r, 0);                     // front-right
    pts.push([gap, hd]);
    return pts;
}
