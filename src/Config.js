export const Config = {
    // Physics
    gravity: -34,
    friction: 0.0,
    restitution: 0.336,

    // Movement
    moveSpeed: 8.5,
    jumpVelocity: 15.5,
    rotationSpeed: 10.077,
    airControl: 0.5,
    airAccel: 26,             // air steering (momentum preserving)
    jumpCooldown: 0.18,
    fallGravityMult: 1.65,    // falls are faster than rises
    lowJumpGravityMult: 2.4,  // tap jump = short hop, hold = full jump
    swingGravityMult: 1.35,   // snappier swing arcs
    maxFallSpeed: 55,

    // Animation
    hopHeight: 0.545,
    hopSpeed: 7.119,
    talkSpeed: 4.335,

    // Physics Details
    linearDamping: 0.01,

    // Leg Animation
    legKickForce: 0.466,
    legKickDecay: 7.4854,
    walkLegSpeed: 1.0424,
    walkLegHeight: 0.754,

    // Environment
    sunIntensity: 3.1,
    ambientIntensity: 0.35,
    sunColor: '#fff4dc',
    ambientColor: '#ffffff',
    skyTint: '#ffffff',
    fogEnabled: true,
    fogNear: 220,
    fogFar: 1100,
    renderExposure: 1.0,

    // Living city
    npcCount: 22,             // townsfolk frogs simulated around the player
    npcRadius: 130,           // recycled to nearer blocks beyond this distance
    npcDrawDistance: 80,
    npcPhysicsRadius: 55,     // NPCs closer than this are real physics bodies (walls, kicks, bumps)
    chatBubbleDistance: 40,   // speech bubbles only show for frogs this close
    nameTagDistance: 70,
    trafficCount: 26,         // vehicles driving around the player
    trafficRadius: 190,

    bloodEnabled: true,
    healthRegenDelay: 6,      // seconds without damage before you heal
    healthRegenRate: 7,       // health per second while healing
    fallDamageSpeed: 32,      // landing faster than this hurts (big drops only)
    npcHealth: 100,
    copHealth: 140,
    npcDownTime: 12,          // seconds a knocked-out frog stays down before being cleared       // cartoon blood (Settings toggle, remembered per browser)

    // Police (GTA-style wanted system)
    policeMaxCars: 5,         // one cruiser per wanted star
    policeMaxCops: 10,
    policeSightRange: 50,     // cops/cruisers see you within this range (line of sight)
    arrestTime: 1.2,          // seconds a cop must stay on you to arrest

    // Render distance (units) for city chunks; fog ends just inside it.
    viewDistance: 260,

    // Performance: render resolution adapts to the measured frame rate.
    adaptiveResolution: true,
    maxPixelRatio: 1.5,
    minPixelRatio: 0.6,
    adaptiveLowFps: 48,
    adaptiveHighFps: 57,

    // Shadows
    shadowEnabled: true,
    shadowMapSize: 2048,
    shadowType: 'Basic',
    shadowRadius: 4.0,
    shadowBlurSamples: 32,
    shadowBias: -0.0008,
    shadowNormalBias: 0.04,
    shadowIntensity: 0.8, // Increased for visibility
    shadowCameraNear: 1.6444,
    shadowCameraFar: 220,
    shadowCameraSize: 60,
    shadowCameraLeft: -50,
    shadowCameraRight: 50,
    shadowCameraTop: 50,
    shadowCameraBottom: -50,
    shadowAutoUpdate: true,
    shadowCascades: 1,

    // Cycles Mode Rendering (PBR)
    toonEnabled: false,
    outlineEnabled: true,
    outlineIntensity: 1.0,
    outlineWidth: 2.6,
    outlineColor: '#15131c',
    outlineDepthGap: 0.12,
    outlineDistanceScale: 0.0045,
    outlineSoftness: 3.34,
    outlineSlopeRejection: 1.0,
    saonEnabled: false,

    // Hemisphere Light
    hemiSkyColor: 0xb3b8ff,
    hemiGroundColor: 0xf2d6b8,
    hemiIntensity: 1.25,

    // Rim Light
    rimColor: 16763402,
    rimIntensity: 1.885,
    rimPosX: 23.6,
    rimPosY: 18.9,
    rimPosZ: 4.2,

    // Local Frog Aura
    auraIntensity: 0.0, // Disabled as requested
    auraDistance: 6.0,
    auraColor: 0x00f2ff,

    // Shader FX - Post Processing
    useShader: true,

    // Color Grading
    shaderSaturation: 1.12,
    shaderBrightness: 0.0,
    shaderContrast: 1.04,
    shaderGamma: 1.0,
    shaderSplitTone: 0.6,
    shaderTintR: 1.0,
    shaderTintG: 1.0,
    shaderTintB: 1.0,
    shaderTemperature: 0.0,

    // Vignette Effect
    vignetteEnabled: false,
    vignetteIntensity: 0.267,
    vignetteRadius: 0.661,
    vignetteSoftness: 0.35,
    vignetteOffset: 1,
    vignetteDarkness: 1.2,    // TSL: Outer radius where vignette is fully dark

    // Chromatic Aberration
    chromaticEnabled: false,
    chromaticIntensity: 0.0364,
    chromaticRadial: true,

    // Film Grain
    grainEnabled: false, // Cleaner toon look
    grainIntensity: 0.1533,
    grainSpeed: 0.1,
    grainSize: 3.5,

    // Sharpen Filter
    sharpenEnabled: false,
    sharpenIntensity: 1, // Full sharpen

    // Bloom (glow effect)
    bloomEnabled: false, // flat toon colours; bloom adds ~10 GPU passes
    bloomIntensity: 0.08,
    bloomThreshold: 0.92,
    bloomRadius: 0.81,

    // FXAA Anti-Aliasing
    fxaaEnabled: true,

    // Depth of Field (values from user image)
    dofEnabled: false,
    dofFocus: 30,
    dofAperture: 227.1,   // Focal length: 227.1
    dofMaxBlur: 12.514,   // Bokeh scale: 12.514

    // GTAO - Ambient Occlusion
    gtaoEnabled: false,
    gtaoRadius: 0.65,
    gtaoIntensity: 0.5,
    gtaoThickness: 1.0,
    gtaoSamples: 16,

    // Sepia Tone
    sepiaEnabled: false,
    sepiaIntensity: 1.0,

    // RGB Shift
    rgbShiftEnabled: false,
    rgbShiftAmount: 0.005,
    rgbShiftAngle: 0,

    // Dot Screen (Halftone)
    dotScreenEnabled: false,
    dotScreenScale: 1.0,
    dotScreenAngle: 1.57,

    // Sobel Edge Detection
    sobelEnabled: false,

    // Camera
    cameraHeight: 15,
    cameraDistance: 16.34,
    cameraLerp: 0.15471,

    // Camera Controls
    cameraMinDistance: 4.591,
    cameraMaxDistance: 30,
    cameraZoomSpeed: 1.7555,
    cameraRotateSpeed: 0.006662,
    cameraMinPitch: 0.1,
    cameraMaxPitch: 1.4,
    cameraOrbitAngle: 0,
    cameraPitchAngle: 0.6,

    // Spectator Camera (login screen background)
    spectatorDistance: 34.04,
    spectatorPitch: 0.1,
    spectatorSpeed: 0.22866,
    spectatorHeight: 8.7,

    // Jiggle Physics (Ass)
    jiggleEnabled: true,
    jiggleIntensity: 0.15,
    jiggleSpeed: 12,
    jiggleDamping: 10.198,
    jiggleBounce: 1.746,
    jiggleMovementResponse: 1.0,
    jiggleWalkWobble: 0.1968,
    jiggleWalkSpeed: 10,

    // Tongue Mechanics (Reworked - ref1.md spec)
    tongueRange: 18.0,
    tongueExtendDuration: 0.12,
    tongueRetractDuration: 0.05,    // Faster retraction on misses
    tongueConeAngle: 45,
    tongueAssistRadius: 3.5,
    tongueLaserSight: true,
    tongueLaserIntensity: 0.4,

    tongueMagnetRadius: 1.5,
    tongueAngleWeight: 0.85,
    tongueDistanceWeight: 0.15,
    tongueGrappleForce: 120,        // Zipping force (Fast Zip Mode)
    tongueSwingForce: 45,           // Swing steering force (Pendulum Mode)
    tongueGrappleMaxForce: 2e4,     // Constraint max force
    tongueMode: 'swing',            // 'zip' or 'swing'
    tongueGrabForce: 35,
    tongueCooldown: 0.15,
    // Web swing (Spider-Man style)
    swingRange: 46,             // max anchor distance
    swingAttachShorten: 0.9,    // rope starts slightly shorter than the gap: instant pull
    swingReelSpeed: 22,         // how fast the rope reels to its target length
    swingGroundClearance: 3,    // arc bottom stays this far above the street
    swingMinAnchorHeight: 5,    // anchors must be at least this high
    swingMinLength: 4,
    swingSteer: 16,             // input acceleration along the arc
    swingAssist: 9,             // automatic forward drive while below the anchor
    swingLaunch: 7,             // upward pop when attaching from the ground
    swingMaxSpeed: 48,
    swingReleaseBoost: 0.2,     // fling = +20% speed (capped)
    swingReleaseBoostMax: 9,
    swingReleaseLift: 5,
    speedFovBoost: 14,          // extra camera FOV at full speed



    tongueColor: '#ff6b9d',         // Pink tongue color
    tongueLineWidth: 4,             // Line thickness (works on some GPUs)
    tongueTipSize: 0.15,            // Size of tongue tip sphere
    tongueThicknessBase: 0.08,      // Base thickness near mouth
    tongueThicknessTip: 0.04,       // Tapered thickness at tip
    tongueDebugEnabled: false,      // Toggle debug visualization (F3)
    jiggleReturnSpeed: 8,

    // Punch/Kick Animation
    punchSwingDistance: 2.537,
    punchSwingSpeed: 5,
    punchReturnSpeed: 18.848,
    punchCooldown: 0.7597,
    punchLegRotation: 0.1,
    punchHitRadius: 2.0,           // Collision radius for punch hits

    // VFX Settings
    vfxEnabled: true,
    vfxDustCount: 3,
    vfxDustSize: 0.0905,
    vfxDustLife: 0.6,
    vfxImpactCount: 16,
    vfxImpactSize: 0.372,
    vfxImpactLife: 0.4915,
    vfxWalkInterval: 0.12,
    vfxGroundOffset: -0.45,   // Shift from center to floor
    vfxForwardOffset: 0.3,    // Shift away from the butt

    // Combat Settings
    maxHealth: 200,
    punchDamageMin: 6,         // Base damage min
    punchDamageMax: 10,        // Base damage max
    criticalDamageMin: 15,     // Critical damage min
    criticalDamageMax: 20,     // Critical damage max
    criticalChance: 0.15,      // 15% chance for critical hit
    knockbackForce: 15,
    knockbackUpward: 8,
    respawnTime: 2.035,
    deathFadeDuration: 1.0025,

    // Ball Settings
    ballRadius: 0.5,
    ballMass: 0.3812,
    ballLinearDamping: 0.533,
    ballAngularDamping: 0.975,
    ballBounciness: 0.7,
    ballFriction: 0.422,
    ballKickForce: 21.4,
    ballKickUpward: 6.885,
    ballSpawnHeight: 30,
    ballSpawnRangeX: 12, // Plaza
    ballSpawnRangeZ: 12,
    ballResetHeight: -20,

    // Scooter Settings
    scooterSpeed: 18,              // Movement speed on scooter
    scooterTurnSpeed: 3,
    scooterMaxTurn: 0.5,           // Max handle rotation (radians)
    scooterWheelSpeed: 15,         // Wheel rotation speed
    scooterVisualOffsetY: -0.45,    // NEW: Offset to push model down to floor level

    scooterAcceleration: 8,        // How fast it speeds up
    scooterDeceleration: 5,        // How fast it slows down
    scooterSpawnRadius: 2,         // Radius of spawn area trigger
    scooterDismountKey: 'KeyE',    // Key to dismount

    // Scooter Rider Position (frog on scooter)
    scooterRiderY: 0.55,
    scooterLegOffsetX: 0,
    scooterLegOffsetY: -0.1,
    scooterLegOffsetZ: -0.85,      // Keep reasonable depth
    scooterLegRotationX: 1.15840734641021,
    scooterLegRotationY: 0.2,      // Keep slight angle
    scooterLegRotationZ: 0.208407346410207,
    scooterAssOffsetY: 0.0,
    scooterAssOffsetZ: 0.0,
    scooterBanking: 0.18,

    // Water Settings
    waterColor: 0x1fb8d6,
    waterOpacity: 1,
    waterScale: 0.75,
    waterFrequency1: 7.6,
    waterFrequency2: 8,
    waterFrequency3: 10.1,
    waterSpeed1: 1.15,
    waterSpeed2: -0.899999999999999,
    waterSpeed3: 2.65,
    waterDistortion: 0.63,
    waterShimmerIntensity: 0.34,
    waterShimmerThreshold: 0.39,
    waterShimmerSoftness: 0.321,
    waterFoamIntensity: 0.8,
    waterFoamRange: 1.081,
    waterRoughness: 0.05,
    waterMetalness: 0,
    waterWaveStrength: 1.8,
    waterReflectionStrength: 0.22,

    showFPS: true,                  // Show FPS counter
};
