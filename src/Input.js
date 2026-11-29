export class Input {
    constructor() {
        this.keys = {
            forward: false,
            backward: false,
            left: false,
            right: false,
            jump: false
        };

        this.mouse = { x: 0, y: 0 };

        // Camera control state
        this.middleMouseDown = false;
        this.mouseDelta = { x: 0, y: 0 };
        this.lastMouse = { x: 0, y: 0 };
        this.scrollDelta = 0;

        // Punch/kick click
        this.leftClickPunch = false;

        // Tongue (left click); kick is keyboard F.
        this.leftClick = false;
        this.profileClick = false;
        this.rightClickTongue = false;
        this.tongueHeld = false;

        this.chatOpen = false;
        this.chatInput = document.getElementById('chat-input');

        // Mobile detection
        this.isMobile = this.detectMobile();
        this.playing = false;
        this.blocked = false;
        this.analogMove = { x: 0, y: 0 };
        this.jumpRequested = false;
        this.sensitivity = 1;
        this.invertY = false;

        document.addEventListener('keydown', (e) => this.onKeyDown(e));
        document.addEventListener('keyup', (e) => this.onKeyUp(e));
        document.addEventListener('mousemove', (e) => this.onMouseMove(e));
        document.addEventListener('mousedown', (e) => this.onMouseDown(e));
        document.addEventListener('mouseup', (e) => this.onMouseUp(e));
        document.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
        window.addEventListener('blur', () => this.releaseControls());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.releaseControls();
        });
        document.addEventListener('focusin', (e) => {
            if (e.target.matches('input, textarea, select, [contenteditable="true"]')) this.releaseControls();
        });

        // Right-drag controls the camera, so suppress the browser menu.
        document.addEventListener('contextmenu', (e) => {
            e.preventDefault(); // Always prevent context menu for game
        });

        // Prevent pinch zoom on mobile
        document.addEventListener('gesturestart', (e) => e.preventDefault());
        document.addEventListener('gesturechange', (e) => e.preventDefault());
        document.addEventListener('gestureend', (e) => e.preventDefault());

        // Mobile touch controls
        if (this.isMobile) {
            this.setupMobileControls();
            this.checkOrientation();
            window.addEventListener('resize', () => this.checkOrientation());
        }
        this.setupControlsUI();
    }

    get pointerLocked() { return !!this.gameCanvas && document.pointerLockElement === this.gameCanvas; }

    resetControls() {
        for (const key of Object.keys(this.keys)) this.keys[key] = false;
        this.analogMove.x = this.analogMove.y = 0;
        this.jumpRequested = this.leftClickPunch = this.rightClickTongue = this.tongueHeld = false;
        this.leftClick = this.profileClick = false;
        this.dismountPressed = false;
        this.mouseDelta.x = this.mouseDelta.y = this.scrollDelta = 0;
        this.middleMouseDown = this.pointerLocked;
        if (this.joystick) { this.joystick.active = false; this.joystick.touchId = null; }
        if (this.cameraTouch) { this.cameraTouch.active = false; this.cameraTouch.touchId = null; }
        if (this.joystickStick) this.joystickStick.style.transform = 'translate(0, 0)';
    }

    releaseControls() {
        this.resetControls();
        if (this.pointerLocked) document.exitPointerLock();
    }

    startGameplay() {
        this.playing = true;
        this.gameCanvas = document.querySelector('#canvas-container canvas');
        this.controlsHUD.hidden = false;
        if (this.isMobile) this.mouse.x = this.mouse.y = 0;
        this.syncUIState();
    }

    async togglePlayMode() {
        if (this.pointerLocked) { this.releaseControls(); return; }
        if (!this.playing || this.blocked || this.isMobile) return;
        try { await this.gameCanvas?.requestPointerLock(); }
        catch { this.modeButton.textContent = 'Mouse-look unavailable · use middle drag'; }
    }

    setupControlsUI() {
        const ui = document.createElement('div');
        ui.innerHTML = `<div id="controls-hud" hidden><button id="controls-mode">Play mode · V</button><button id="controls-help" aria-label="Controls and camera settings">Controls ?</button><button id="controls-interact" hidden>Mount · E</button></div>
        <div id="aim-reticle" hidden aria-hidden="true"></div>
        <section id="controls-panel" role="dialog" aria-modal="true" aria-label="Unfrog controls" hidden>
        <h2>Your frog. Your controls.</h2><p>WASD / arrows · Move<br>Space · Jump / swim up<br>1–9 / Shift + wheel · Pick hotbar item<br>Left click · Use item (Tongue: hold to web-swing)<br>F · Kick<br>Right drag · Rotate camera<br>Shift · Dive<br>E · Mount / dismount<br>Alt + left click · Frog profile<br>V · Mouse-look / cursor<br>Esc · Free cursor / close panel<br>Middle drag · Camera fallback<br>Wheel or − / = · Zoom</p>
        <p>On touch: left stick moves, right-side drag looks, centre reticle aims. Buttons work together.</p>
        <label>Camera sensitivity <input id="controls-sensitivity" type="range" min="0.25" max="2.5" step="0.05" value="1"></label>
        <label><input id="controls-invert" type="checkbox"> Invert camera Y</label>
        <p id="controls-status">Cursor mode is for drawing, chatting and clicking profiles. Enter play mode for centre-screen aiming.</p><button id="controls-close">Back to game</button></section>`;
        document.body.appendChild(ui);
        const style = document.createElement('style');
        style.textContent = `#controls-hud{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);display:flex;gap:8px;z-index:1200}#controls-hud[hidden],#controls-panel[hidden],#aim-reticle[hidden],#controls-interact[hidden]{display:none}#controls-hud button,#controls-close{border:1px solid #ffffff44;border-radius:20px;background:#163235e8;color:white;padding:10px 14px;font:600 12px Outfit,Arial;cursor:pointer}#controls-panel{position:fixed;inset:50% auto auto 50%;transform:translate(-50%,-50%);width:min(390px,calc(100vw - 48px));max-height:80vh;overflow:auto;padding:24px;border:1px solid #ffffff44;border-radius:20px;background:#122b2ff5;color:white;font:14px/1.7 Outfit,Arial;z-index:9000}#controls-panel h2{margin:0 0 10px}#controls-panel label{display:block;margin:12px 0}#controls-panel input[type=range]{display:block;width:100%;accent-color:#bce978}#aim-reticle{position:fixed;left:50%;top:50%;width:10px;height:10px;border:2px solid white;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 2px #102b3466;pointer-events:none;z-index:1100}#aim-reticle.target-ready{border-color:#caff80}#mobile-controls .m-btn{font:700 14px Outfit,Arial;touch-action:none}#mobile-controls .m-btn.secondary{font-size:12px}@media(max-width:1024px){#controls-hud{bottom:10px}#controls-mode{display:none}#controls-hud button{padding:9px 10px}#controls-panel{max-height:70vh}}`;
        document.head.appendChild(style);
        this.controlsHUD = ui.querySelector('#controls-hud');
        this.controlsPanel = ui.querySelector('#controls-panel');
        this.modeButton = ui.querySelector('#controls-mode');
        this.reticle = ui.querySelector('#aim-reticle');
        this.interactButton = ui.querySelector('#controls-interact');
        this.modeButton.onclick = () => this.togglePlayMode();
        ui.querySelector('#controls-help').onclick = () => { this.releaseControls(); this.controlsPanel.hidden = false; this.syncUIState(); ui.querySelector('#controls-close').focus(); };
        ui.querySelector('#controls-close').onclick = () => { this.controlsPanel.hidden = true; this.syncUIState(); this.modeButton.focus(); };
        this.interactButton.onclick = () => { if (!this.blocked) this.dismountPressed = true; };
        const sensitivity = ui.querySelector('#controls-sensitivity'), invert = ui.querySelector('#controls-invert');
        try {
            const saved = JSON.parse(localStorage.getItem('unfrog-controls') || 'null');
            if (saved && Number.isFinite(saved.sensitivity)) this.sensitivity = Math.max(0.25, Math.min(2.5, saved.sensitivity));
            this.invertY = saved?.invertY === true;
        } catch {}
        sensitivity.value = this.sensitivity; invert.checked = this.invertY;
        const save = () => { this.sensitivity = Number(sensitivity.value); this.invertY = invert.checked; try { localStorage.setItem('unfrog-controls', JSON.stringify({sensitivity:this.sensitivity,invertY:this.invertY})); } catch {} };
        sensitivity.oninput = save; invert.onchange = save;
        document.addEventListener('pointerlockchange', () => {
            this.resetControls();
            if (this.pointerLocked) this.mouse.x = this.mouse.y = 0;
            this.modeButton.textContent = this.pointerLocked ? 'Cursor mode · V / Esc' : 'Play mode · V';
            this.reticle.hidden = this.blocked || !(this.pointerLocked || (this.isMobile && this.playing));
        });
        this.panelSelector = '.panel-overlay, #profile-modal, #dm-chat-panel, #emote-wheel.active, #friend-list-overlay, #profile-editor-overlay, #drawing-modal, #note-creator-modal, #note-viewer-modal, #login-modal, #settings-overlay.visible, #offline-overlay.visible, #death-screen.active, #controls-panel, .lil-gui, #pack-panel, #garage-ui, #store-ui, #map-full.open';
        new MutationObserver(records => {
            if (records.some(r => r.target instanceof Element && r.target.matches(this.panelSelector.replace(/\.active|\.visible/g, '')))) this.syncUIState();
        }).observe(document.body, {subtree:true,attributes:true,attributeFilter:['style','class','hidden']});
        // Panels that fade out are still "visible" when their class changes,
        // which left input blocked (e.g. clicks ignored while placing a
        // drawing). Re-check when fades finish, plus a cheap safety net.
        for (const type of ['transitionend', 'animationend']) {
            document.addEventListener(type, (e) => {
                if (e.target instanceof Element && e.target.matches(this.panelSelector.replace(/\.active|\.visible/g, ''))) this.syncUIState();
            }, true);
        }
        setInterval(() => { if (this.blocked) this.syncUIState(); }, 400);
    }

    syncUIState() {
        const blocked = this.chatOpen || [...document.querySelectorAll(this.panelSelector)].some(el => !el.hidden && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
        if (blocked && !this.blocked) this.releaseControls();
        this.blocked = !!blocked;
        this.reticle.hidden = this.blocked || !(this.pointerLocked || (this.isMobile && this.playing));
        if (this.mobileUI) this.mobileUI.style.pointerEvents = this.blocked ? 'none' : '';
    }

    setInteractionAvailable(available, riding, label = null) {
        this.interactButton.hidden = !available;
        const text = label || (riding ? 'Dismount · E' : 'Mount · E');
        if (this.interactButton.textContent !== text) this.interactButton.textContent = text;
    }

    consumeJumpRequest() { const requested = this.jumpRequested; this.jumpRequested = false; return requested; }

    // Call this when player enters the game
    showMobileControls() {
        if (this.mobileUI) {
            this.mobileUI.classList.add('visible');
        }
    }

    detectMobile() {
        return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) // iPad Pro fix
            || (window.innerWidth <= 1024 && ('ontouchstart' in window || navigator.maxTouchPoints > 0));
    }

    checkOrientation() {
        const isPortrait = window.innerHeight > window.innerWidth;
        if (isPortrait && this.isMobile) {
            if (!this.orientationOverlay) {
                this.createOrientationOverlay();
            }
            this.orientationOverlay.style.display = 'flex';
        } else if (this.orientationOverlay) {
            this.orientationOverlay.style.display = 'none';
            // Auto-fullscreen when rotating to landscape
            this.toggleFullscreen(true);
        }
    }

    createOrientationOverlay() {
        const overlay = document.createElement('div');
        overlay.id = 'orientation-overlay';
        overlay.innerHTML = `
            <div class="oo-content">
                <div class="oo-icon">🔄</div>
                <h2>Rotate for Better Grip!</h2>
                <p>Please rotate your device to landscape for the best froggy experience.</p>
            </div>
        `;
        document.body.appendChild(overlay);
        this.orientationOverlay = overlay;

        const style = document.createElement('style');
        style.textContent = `
            #orientation-overlay {
                position: fixed;
                top: 0; left: 0; width: 100%; height: 100%;
                background: #1a1a1a;
                color: white;
                z-index: 10000;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                text-align: center;
                font-family: 'Outfit', sans-serif;
            }
            .oo-icon { font-size: 80px; margin-bottom: 20px; animation: oo-rotate 2s ease-in-out infinite; }
            @keyframes oo-rotate {
                0% { transform: rotate(0deg); }
                50% { transform: rotate(90deg); }
                100% { transform: rotate(0deg); }
            }
        `;
        document.head.appendChild(style);
    }

    setupMobileControls() {
        this.createMobileUI();

        // Joystick state
        this.joystick = {
            active: false,
            startX: 0,
            startY: 0,
            currentX: 0,
            currentY: 0,
            touchId: null,
            maxRadius: 60
        };

        // Camera touch state
        this.cameraTouch = {
            active: false,
            startX: 0,
            startY: 0,
            touchId: null
        };

        // Touch events
        document.addEventListener('touchstart', (e) => this.onTouchStart(e), { passive: false });
        document.addEventListener('touchmove', (e) => this.onTouchMove(e), { passive: false });
        document.addEventListener('touchend', (e) => this.onTouchEnd(e), { passive: false });
        document.addEventListener('touchcancel', () => this.releaseControls(), { passive: false });
    }

    createMobileUI() {
        const mobileUI = document.createElement('div');
        mobileUI.id = 'mobile-controls';
        mobileUI.innerHTML = `
            <div id="joystick-boundary">
                <div id="joystick-base">
                    <div id="joystick-stick"></div>
                </div>
            </div>

            <div id="mobile-action-buttons">
                <div class="btn-row">
                    <button id="btn-tongue" class="m-btn secondary">Tongue</button>
                    <button id="btn-jump" class="m-btn primary">Jump</button>
                </div>
                <div class="btn-row">
                    <button id="btn-dive" class="m-btn secondary">Dive</button>
                    <button id="btn-punch" class="m-btn primary">Kick</button>
                </div>
            </div>

            <div id="mobile-utils">
                <button id="m-btn-fullscreen" class="m-util-btn">⛶</button>
                <button id="m-btn-chat" class="m-util-btn">💬</button>
                <button id="m-btn-tab" class="m-util-btn">👥</button>
                <button id="m-btn-esc" class="m-util-btn">⚙️</button>
            </div>
        `;
        document.body.appendChild(mobileUI);
        this.mobileUI = mobileUI;

        const style = document.createElement('style');
        style.textContent = `
            #mobile-controls {
                position: fixed;
                top: 0; left: 0; width: 100%; height: 100%;
                pointer-events: none;
                z-index: 1000;
                display: none;
                opacity: 0;
                transition: opacity 0.5s ease;
            }
            #mobile-controls.visible { display: block; opacity: 1; }

            #joystick-boundary {
                position: absolute;
                bottom: 40px; left: 40px;
                width: 180px; height: 180px;
                pointer-events: auto;
            }
            #joystick-base {
                width: 140px; height: 140px;
                background: rgba(255, 255, 255, 0.1);
                backdrop-filter: blur(5px);
                border: 2px solid rgba(255, 255, 255, 0.2);
                border-radius: 50%;
                position: relative;
                top: 20px; left: 20px;
            }
            #joystick-stick {
                width: 60px; height: 60px;
                background: rgba(255, 255, 255, 0.8);
                border-radius: 50%;
                position: absolute;
                top: 40px; left: 40px;
                box-shadow: 0 4px 15px rgba(0,0,0,0.5);
                pointer-events: none;
            }

            #mobile-action-buttons {
                position: absolute;
                bottom: 40px; right: 40px;
                display: flex;
                flex-direction: column;
                gap: 20px;
                pointer-events: auto;
            }
            .btn-row { display: flex; gap: 20px; justify-content: flex-end; }
            .m-btn {
                width: 85px; height: 85px;
                border-radius: 50%;
                border: none;
                background: rgba(255, 255, 255, 0.15);
                backdrop-filter: blur(8px);
                color: white;
                font-size: 32px;
                display: flex; align-items: center; justify-content: center;
                box-shadow: 0 8px 32px rgba(0,0,0,0.3);
                -webkit-tap-highlight-color: transparent;
                transition: transform 0.1s, background 0.1s;
            }
            .m-btn:active { transform: scale(0.9); background: rgba(255, 255, 255, 0.3); }
            .m-btn.primary { background: rgba(76, 175, 80, 0.4); border: 2px solid rgba(76, 175, 80, 0.6); }
            .m-btn.secondary { width: 70px; height: 70px; font-size: 24px; position: relative; top: 7.5px; }

            #mobile-utils {
                position: absolute;
                top: 20px; right: 20px;
                display: flex; gap: 15px;
                pointer-events: auto;
            }
            .m-util-btn {
                width: 50px; height: 50px;
                border-radius: 12px;
                border: none;
                background: rgba(0, 0, 0, 0.5);
                backdrop-filter: blur(5px);
                color: white; font-size: 20px;
                display: flex; align-items: center; justify-content: center;
                -webkit-tap-highlight-color: transparent;
            }
        `;
        document.head.appendChild(style);

        // Bind utility buttons
        const fsBtn = document.getElementById('m-btn-fullscreen');
        const fsHandler = (e) => {
            e.preventDefault();
            this.toggleFullscreen();
        };
        fsBtn.addEventListener('touchstart', fsHandler);
        fsBtn.addEventListener('click', fsHandler);

        // Global touch to trigger fullscreen on login
        document.body.addEventListener('touchstart', (e) => {
            if (this.isMobile && !document.fullscreenElement) {
                // If login modal is visible, use any tap to enter fullscreen
                const loginModal = document.getElementById('login-modal');
                if (loginModal && loginModal.style.display !== 'none') {
                    this.toggleFullscreen(true);
                }
            }
        }, { passive: true });

        document.getElementById('m-btn-chat').addEventListener('touchstart', (e) => {
            e.preventDefault();
            this.toggleChat();
        });
        document.getElementById('m-btn-esc').addEventListener('touchstart', (e) => {
            e.preventDefault();
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
        });
        document.getElementById('m-btn-tab').addEventListener('touchstart', (e) => {
            e.preventDefault();
            const tabBtn = document.getElementById('player-table');
            if (tabBtn) tabBtn.classList.toggle('visible-mobile');
        });

        // Setup individual action buttons
        this.setupActionBtn('btn-jump', 'jump');
        this.setupActionBtn('btn-punch', (down) => { this.leftClickPunch = down; this.leftClick = down; });
        this.setupActionBtn('btn-tongue', (down) => {
            this.rightClickTongue = down;
            this.tongueHeld = down;
        });
        this.setupActionBtn('btn-dive', 'dive');
    }

    setupActionBtn(id, action) {
        const btn = document.getElementById(id);
        btn.addEventListener('touchstart', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!this.playing || this.blocked) return;
            if (action === 'jump' && !this.keys.jump) this.jumpRequested = true;
            if (typeof action === 'string') this.keys[action] = true;
            else action(true);
        });
        const release = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof action === 'string') this.keys[action] = false;
            else action(false);
        };
        btn.addEventListener('touchend', release);
        btn.addEventListener('touchcancel', release);
    }

    onTouchStart(e) {
        if (!this.playing || this.blocked) return;
        for (const touch of e.changedTouches) {
            const x = touch.clientX;
            const y = touch.clientY;

            // Update mouse coordinates for raycasting
            this.mouse.x = this.mouse.y = 0;
            if (document.elementFromPoint(x, y)?.closest('button, input, textarea, #controls-panel, .panel, .panel-overlay')) continue;

            // Joystick zone (left 40% of screen)
            if (x < window.innerWidth * 0.4 && !this.joystick.active) {
                this.joystick.active = true;
                this.joystick.touchId = touch.identifier;
                this.joystick.startX = x;
                this.joystick.startY = y;
                // Move joystick base to touch start position for better feel
                this.updateJoystickPosition(x, y);
            }
            // Camera zone (anywhere else not on UI)
            else if (!this.cameraTouch.active) {
                // Check if touch is on any UI button
                const onUI = document.elementFromPoint(x, y)?.closest('button, #joystick-boundary');
                if (!onUI) {
                    this.cameraTouch.active = true;
                    this.cameraTouch.touchId = touch.identifier;
                    this.cameraTouch.startX = x;
                    this.cameraTouch.startY = y;
                }
            }
        }
    }

    updateJoystickPosition(x, y) {
        const base = document.getElementById('joystick-base');
        const boundary = document.getElementById('joystick-boundary');
        // We keep it within a reasonable range but follow the finger initially
        // Actually for now let's just use the fixed position to start
    }

    onTouchMove(e) {
        if (!this.playing || this.blocked) return;
        for (const touch of e.changedTouches) {
            // Always update mouse coordinates for raycasting, regardless of which zone is touched
            this.mouse.x = this.mouse.y = 0;

            if (this.joystick.active && touch.identifier === this.joystick.touchId) {
                const dx = touch.clientX - this.joystick.startX;
                const dy = touch.clientY - this.joystick.startY;

                const distance = Math.sqrt(dx * dx + dy * dy);
                const clampedDistance = Math.min(distance, this.joystick.maxRadius);
                const angle = Math.atan2(dy, dx);

                const clampedX = Math.cos(angle) * clampedDistance;
                const clampedY = Math.sin(angle) * clampedDistance;

                // Update visual
                if (this.joystickStick) {
                    this.joystickStick.style.transform = `translate(${clampedX}px, ${clampedY}px)`;
                }

                // Update movement logic
                const normX = clampedX / this.joystick.maxRadius;
                const normY = clampedY / this.joystick.maxRadius;

                const threshold = 0.2;
                const magnitude = Math.min(1, distance / this.joystick.maxRadius);
                const strength = magnitude <= threshold ? 0 : (magnitude - threshold) / (1 - threshold);
                this.analogMove.x = Math.cos(angle) * strength;
                this.analogMove.y = Math.sin(angle) * strength;
                this.keys.forward = normY < -threshold;
                this.keys.backward = normY > threshold;
                this.keys.left = normX < -threshold;
                this.keys.right = normX > threshold;

                e.preventDefault();
            }

            if (this.cameraTouch.active && touch.identifier === this.cameraTouch.touchId) {
                const dx = touch.clientX - this.cameraTouch.startX;
                const dy = touch.clientY - this.cameraTouch.startY;

                this.mouseDelta.x += dx * 1.5;
                this.mouseDelta.y += dy * 1.5;

                this.cameraTouch.startX = touch.clientX;
                this.cameraTouch.startY = touch.clientY;

                this.middleMouseDown = true;
                e.preventDefault();
            }
        }
    }

    onTouchEnd(e) {
        for (const touch of e.changedTouches) {
            if (this.joystick.active && touch.identifier === this.joystick.touchId) {
                this.joystick.active = false;
                this.joystick.touchId = null;
                if (this.joystickStick) this.joystickStick.style.transform = 'translate(0, 0)';

                this.keys.forward = false;
                this.keys.backward = false;
                this.keys.left = false;
                this.keys.right = false;
                this.analogMove.x = this.analogMove.y = 0;
            }

            if (this.cameraTouch.active && touch.identifier === this.cameraTouch.touchId) {
                this.cameraTouch.active = false;
                this.cameraTouch.touchId = null;
                this.middleMouseDown = false;
                this.mouseDelta.x = 0;
                this.mouseDelta.y = 0;
            }
        }
    }

    onMouseMove(e) {
        if (this.pointerLocked) {
            this.mouse.x = this.mouse.y = 0;
            this.mouseDelta.x += e.movementX || 0;
            this.mouseDelta.y += e.movementY || 0;
            return;
        }
        this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        this.mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

        // Track delta for camera rotation
        if (this.middleMouseDown) {
            this.mouseDelta.x += e.clientX - this.lastMouse.x;
            this.mouseDelta.y += e.clientY - this.lastMouse.y;
        }

        this.lastMouse.x = e.clientX;
        this.lastMouse.y = e.clientY;
    }

    onMouseDown(e) {
        if (!this.playing || this.blocked || e.target.closest('button, input, textarea, select, [contenteditable], .panel, .panel-overlay, #controls-hud, #controls-panel, .lil-gui')) return;
        // Middle mouse button (button 1)
        if (e.button === 1 || e.button === 2) {
            this.middleMouseDown = true;
            this.lastMouse.x = e.clientX;
            this.lastMouse.y = e.clientY;
            this.mouseDelta.x = 0;
            this.mouseDelta.y = 0;
            e.preventDefault();
        }

        // Check if clicking on UI elements - don't trigger game actions
        const isUIClick = e.target.closest('button, input, textarea, #phone, .panel, .panel-overlay, .bottom-left-buttons, #profile-modal, #dm-chat-panel, #emote-wheel, #friend-list-overlay, #profile-editor-overlay, #art-edit-ui, #drawing-modal, #note-creator-modal, #note-viewer-modal');

        // Left click uses the selected hotbar item (tongue by default);
        // cursor-mode clicks are still delivered for placing art/notes.
        if (e.button === 0 && !this.chatOpen && !isUIClick && !e.target.closest('#hotbar')) {
            this.profileClick = !!e.altKey && !this.pointerLocked;
            this.leftClick = !this.profileClick;
            const item = this.hotbar?.itemId ?? 'tongue';
            if (!this.profileClick) {
                if (item === 'tongue') { this.rightClickTongue = true; this.tongueHeld = true; }
                else if (item === 'fist') this.leftClickPunch = true;
                else if (item === 'paint' || item === 'note') this.hotbarUse = item;
            }
            e.preventDefault();
        }
    }

    onMouseUp(e) {
        if (e.button === 1 || e.button === 2) {
            this.middleMouseDown = this.pointerLocked || !!(e.buttons & 6);
            if (!this.middleMouseDown) this.mouseDelta.x = this.mouseDelta.y = 0;
        }
        // Release tongue grapple on left mouse up.
        if (e.button === 0) {
            this.tongueHeld = false;
        }
    }

    onWheel(e) {
        if (!this.playing || this.blocked || e.target.closest('input, textarea, select, .panel, .panel-overlay, #controls-panel, .lil-gui')) return;
        // Don't zoom if chat is open
        if (this.chatOpen) return;

        // Don't zoom if scrolling inside chat panel
        const chatPanel = document.getElementById('chat-panel');
        if (chatPanel && chatPanel.contains(e.target)) {
            return; // Let the chat panel handle its own scroll
        }

        // Wheel zooms the camera; Shift+wheel switches hotbar slots.
        // (Browsers turn Shift+wheel into horizontal scroll, so use deltaX too.)
        if (e.shiftKey && this.hotbar && !this.hotbar.root?.hidden) this.hotbar.scroll(e.deltaY || e.deltaX);
        else this.scrollDelta += e.deltaY;
        e.preventDefault();
    }

    // Call this after processing scroll to reset it
    consumeScroll() {
        const delta = this.scrollDelta;
        this.scrollDelta = 0;
        return delta;
    }

    // Call this after processing mouse delta to reset it
    consumeMouseDelta() {
        const delta = { x: this.mouseDelta.x * this.sensitivity, y: this.mouseDelta.y * this.sensitivity * (this.invertY ? -1 : 1) };
        this.mouseDelta.x = 0;
        this.mouseDelta.y = 0;
        return delta;
    }

    // Call this to check and consume punch click
    consumePunch() {
        const clicked = this.leftClickPunch;
        this.leftClickPunch = false;
        return clicked;
    }

    consumeLeftClick() {
        const clicked = this.leftClick;
        this.leftClick = false;
        if (clicked) this.rightClickTongue = this.tongueHeld = false;
        return clicked;
    }

    // Call this to check and consume tongue click
    consumeTongue() {
        const clicked = this.rightClickTongue;
        this.rightClickTongue = false;
        return clicked;
    }

    onKeyDown(e) {
        if (e.code === 'Escape') {
            if (this.pointerLocked || !this.controlsPanel?.hidden) e.stopPropagation();
            this.releaseControls();
            if (this.controlsPanel) this.controlsPanel.hidden = true;
            this.syncUIState();
        }
        // Check if any input/textarea is focused
        const isTyping = document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
        if (!this.pointerLocked && document.activeElement?.matches('button, summary, a[href]') && ['Space', 'Enter'].includes(e.code)) return;

        // Chat toggle - only if not typing in other inputs
        if (e.code === 'Enter' && this.playing && (!this.blocked || this.chatOpen)) {
            if (this.chatOpen) {
                this.toggleChat();
                e.preventDefault();
                return;
            } else if (!isTyping) {
                this.toggleChat();
                e.preventDefault();
                return;
            }
        }

        // F3 - Toggle tongue debug mode
        if (e.code === 'F3') {
            e.preventDefault();
            // Dispatch event to toggle debug - handled elsewhere
            window.dispatchEvent(new CustomEvent('toggle-tongue-debug'));
            return;
        }

        // Disable movement while chatting or typing in any input
        if (!this.playing || this.blocked || this.chatOpen || isTyping) return;
        if (e.code === 'KeyV' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat) {
            e.preventDefault(); this.togglePlayMode(); return;
        }
        if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
        if (e.code === 'Space' && !e.repeat && !this.keys.jump) this.jumpRequested = true;

        // Keep track of all pressed keys for systems that need them (like Drawing rotation)
        this.keys[e.code] = true;

        switch (e.code) {
            case 'ArrowUp':
            case 'KeyW': this.keys.forward = true; break;
            case 'ArrowDown':
            case 'KeyS': this.keys.backward = true; break;
            case 'ArrowLeft':
            case 'KeyA': this.keys.left = true; break;
            case 'ArrowRight':
            case 'KeyD': this.keys.right = true; break;
            case 'Space': this.keys.jump = true; break;
            case 'ShiftLeft':
            case 'ShiftRight': this.keys.dive = true; break;
            case 'KeyE': if (!e.repeat) this.dismountPressed = true; break;
            case 'KeyF': if (!e.repeat) this.leftClickPunch = true; break;
            case 'Minus': case 'NumpadSubtract': this.scrollDelta += 120; break;   // zoom out
            case 'Equal': case 'NumpadAdd': this.scrollDelta -= 120; break;        // zoom in
        }
        // 1-9 pick a hotbar slot.
        const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
        if (digit && this.hotbar && !e.repeat) this.hotbar.select(Number(digit[2]) - 1);
    }

    consumeHotbarUse() {
        const use = this.hotbarUse;
        this.hotbarUse = null;
        return use;
    }

    // Check and consume dismount press
    consumeDismount() {
        const pressed = this.dismountPressed;
        this.dismountPressed = false;
        return pressed;
    }

    onKeyUp(e) {
        // Check if any input/textarea is focused
        const isTyping = document.activeElement &&
            (document.activeElement.tagName === 'INPUT' ||
                document.activeElement.tagName === 'TEXTAREA');

        // Clear key from tracker
        this.keys[e.code] = false;

        switch (e.code) {
            case 'ArrowUp':
            case 'KeyW': this.keys.forward = !!(this.keys.KeyW || this.keys.ArrowUp); break;
            case 'ArrowDown':
            case 'KeyS': this.keys.backward = !!(this.keys.KeyS || this.keys.ArrowDown); break;
            case 'ArrowLeft':
            case 'KeyA': this.keys.left = !!(this.keys.KeyA || this.keys.ArrowLeft); break;
            case 'ArrowRight':
            case 'KeyD': this.keys.right = !!(this.keys.KeyD || this.keys.ArrowRight); break;
            case 'Space': this.keys.jump = false; break;
            case 'ShiftLeft':
            case 'ShiftRight': this.keys.dive = !!(this.keys.ShiftLeft || this.keys.ShiftRight); break;
        }
    }

    toggleFullscreen(force = false) {
        if (!document.fullscreenElement) {
            const doc = document.documentElement;
            const request = doc.requestFullscreen || doc.mozRequestFullScreen || doc.webkitRequestFullscreen || doc.msRequestFullscreen;
            if (request) {
                request.call(doc).catch(err => {
                    console.warn(`Fullscreen denied: ${err.message}`);
                });
            }
        } else if (!force) {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            }
        }
    }

    cancelChat() {
        this.chatOpen = false;
        this.chatInput.style.display = 'none';
        this.chatInput.blur(); // Keep the draft; back must never send a message.
        this.syncUIState();
    }

    toggleChat() {
        this.chatOpen = !this.chatOpen;
        if (this.chatOpen) {
            this.releaseControls();
            this.chatInput.style.display = 'block';
            this.chatInput.focus();
            // Reset movement keys so we don't keep moving while typing
            this.keys.forward = false;
            this.keys.backward = false;
            this.keys.left = false;
            this.keys.right = false;
            this.keys.jump = false;
        } else {
            // Send message if there is one
            const text = this.chatInput.value.trim();
            if (text) {
                // Emit event via global network instance (hacky but quick)
                // Better: Input emits event, Main listens and calls Network
                const event = new CustomEvent('chat-send', { detail: text });
                window.dispatchEvent(event);
            }
            this.chatInput.value = '';
            this.chatInput.style.display = 'none';
        }
        this.syncUIState();
    }
}
