import { io } from 'socket.io-client';
import * as THREE from 'three/webgpu';
import { Config } from './Config.js';

export class Network {
    constructor(world) {
        this.world = world;
        this.socket = io();

        // Connection
        this.socket.on('connect', () => {

            // Hide offline overlay if visible
            const overlay = document.getElementById('offline-overlay');
            if (overlay && overlay.classList.contains('visible')) {
                overlay.classList.remove('visible');
                // Reload the page to show login modal
                window.location.reload();
            }

            // Request spectator mode to see current players during login screen
            this.socket.emit('spectate');
        });

        // Disconnection handling
        this.socket.on('disconnect', (reason) => {

            this.showOfflineOverlay();
        });

        this.socket.on('connect_error', (error) => {

            this.showOfflineOverlay();
        });

        // Kicked from session (logged in elsewhere)
        this.socket.on('kicked', (reason) => {
            alert('Disconnected: ' + reason);
            window.location.reload();
        });

        // Initial State - other players already in the game
        this.socket.on('currentPlayers', (players) => {
            Object.keys(players).forEach((id) => {
                // All players in this list are remote (local player hasn't been added yet)
                this.world.addRemoteFrog(id, players[id]);
            });
        });

        // Our own player data after joining
        this.socket.on('selfJoined', (playerInfo) => {
            this.world.addLocalFrog(playerInfo.id, playerInfo.color, playerInfo);

            // Initialize level display for authenticated users
            if (playerInfo.accountData) {
                const data = playerInfo.accountData;

                // Update HUD level badge
                const levelBadge = document.getElementById('level-badge');
                const xpFill = document.getElementById('xp-fill');
                if (levelBadge) levelBadge.textContent = `Lv.${data.level || 1}`;
                if (xpFill && data.xpToNext) {
                    xpFill.style.width = `${(data.xp / data.xpToNext) * 100}%`;
                }

                // Populate Stats tab in profile panel
                const statLevel = document.getElementById('stat-level');
                const statXp = document.getElementById('stat-xp');
                const statKills = document.getElementById('stat-kills');
                const statDeaths = document.getElementById('stat-deaths');
                const statKd = document.getElementById('stat-kd');
                const statPlaytime = document.getElementById('stat-playtime');

                if (statLevel) statLevel.textContent = data.level || 1;
                if (statXp) statXp.textContent = data.xp || 0;
                if (statKills) statKills.textContent = data.kills || 0;
                if (statDeaths) statDeaths.textContent = data.deaths || 0;
                if (statKd) {
                    const kd = data.deaths > 0 ? (data.kills / data.deaths).toFixed(2) : (data.kills || 0).toFixed(2);
                    statKd.textContent = kd;
                }
                if (statPlaytime) {
                    const hours = Math.floor((data.totalPlaytime || 0) / 3600000);
                    const minutes = Math.floor(((data.totalPlaytime || 0) % 3600000) / 60000);
                    statPlaytime.textContent = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
                }

                // Request friend requests and unread DMs for notification dot
                this.socket.emit('getFriendRequests');
                this.socket.emit('getUnreadDMs');
            }
        });

        // New Player Joined
        this.socket.on('newPlayer', (playerInfo) => {
            this.world.addRemoteFrog(playerInfo.id, playerInfo);
            // Show join toast notification
            const playerName = playerInfo.name || `Frog ${playerInfo.id.substr(0, 4)}`;
            if (this.world.showToast) {
                this.world.showToast(`${playerName} joined the game`, 'join');
            }
        });

        // Someone changed their look (vest, scooter paint, stickers, add-ons).
        this.socket.on('playerLook', ({ id, look } = {}) => {
            if (id === this.socket.id) return;
            this.world.frogs[id]?.applyLook?.(look);
        });

        // Player Disconnected
        this.socket.on('playerDisconnected', (id) => {
            this.world.removeFrog(id);
            if (this.mutedPlayers) this.mutedPlayers.delete(id);
        });

        this.mutedPlayers = new Set();

        // Player AFK Status Change
        this.socket.on('playerAFKStatus', ({ id, isAFK }) => {
            const frog = this.world.frogs[id];
            if (frog) {
                frog.isAFK = isAFK;
                frog.updateNameTag(); // Refresh name tag to show/hide AFK badge
            }
        });

        // Player Color Changed
        this.socket.on('playerColorChanged', ({ id, color }) => {
            const frog = this.world.frogs[id];
            if (frog && frog.setColor) {
                frog.setColor(color);
            }
        });

        // Player Profile Updated (bio, badges, etc)
        this.socket.on('playerProfileUpdated', ({ id, bio, badges }) => {
            const frog = this.world.frogs[id];
            if (frog) {
                if (bio !== undefined) frog.bio = bio;
                if (badges !== undefined) frog.badges = badges;

                // If this is the current profile being viewed (by ID), refresh the UI
                if (this.world.currentProfileId === id) {
                    this.world.openProfile({
                        id: frog.id,
                        userId: frog.userId,
                        name: frog.name,
                        color: frog.color,
                        level: frog.level || 1,
                        bio: frog.bio,
                        badges: frog.badges,
                        isFriend: this.world.currentProfileData ? this.world.currentProfileData.isFriend : undefined
                    });
                }
            }
        });

        // Player Moved (legacy - still used for extra state like tongue, scooter)
        this.socket.on('playerMoved', (playerInfo) => {
            // Skip local player - they use their own physics
            if (playerInfo.id === this.socket.id) return;

            const frog = this.world.frogs[playerInfo.id];
            if (frog) {
                frog.mapId = playerInfo.mapId || 'city';
                // Apply the full sync state (pos, rot, vel, look, etc.)
                frog.applySyncState(playerInfo);
            }
        });

        this.socket.on('playerMapChanged', (playerInfo) => {
            const frog=this.world.frogs[playerInfo.id];
            if (!frog || frog.isLocal) return;
            frog.mapId=playerInfo.mapId;
            frog.finishTongue();
            frog.applySyncState(playerInfo);
        });

        // === SERVER-AUTHORITATIVE KNOCKBACK ===
        this.socket.on('playerKnockback', (data) => {
            const frog = this.world.frogs[data.id];
            if (frog && frog.isLocal && frog.body) {
                // Apply knockback impulse to local player's physics body
                frog.body.velocity.x += data.velocity.x;
                frog.body.velocity.y += data.velocity.y;
                frog.body.velocity.z += data.velocity.z;
            }
        });

        // Server respawned a player
        this.socket.on('playerRespawned', (data) => {
            const frog = this.world.frogs[data.id];
            if (frog) {
                frog.respawn(true);
                frog.health = data.health;
                // Teleport to respawn position (not out of a hospital bed)
                if (frog.body && !(frog.isLocal && this.world.hospital?.inside)) {
                    frog.body.position.set(data.x, data.y, data.z);
                    frog.body.velocity.set(0, 0, 0);
                }
                frog.mesh.position.set(data.x, data.y, data.z);
            }
        });

        // Tongue pulled by another player
        this.socket.on('tonguePulled', (data) => {
            const localFrog = this.world.localFrog;
            const sourceFrog = this.world.frogs[data.sourceId];

            if (localFrog && !localFrog.isDead && sourceFrog && !sourceFrog.isDead && localFrog.body) {
                // Calculate pull direction towards the puller
                const pullDir = new THREE.Vector3()
                    .subVectors(sourceFrog.mesh.position, localFrog.mesh.position)
                    .normalize();

                // Apply pull force
                const force = data.pullForce || 8;
                localFrog.body.velocity.x += pullDir.x * force;
                localFrog.body.velocity.y += Math.max(0, pullDir.y * force * 0.3);
                localFrog.body.velocity.z += pullDir.z * force;

                // Show toast
                if (this.world.showToast) {
                    this.world.showToast(`${sourceFrog.name || 'Someone'} grabbed you!`);
                }
            }
        });

        // Chat
        this.socket.on('chatMessage', (data) => {
            if (this.mutedPlayers.has(data.id)) return; // Filter muted players

            const frog = this.world.frogs[data.id];
            if (frog) {
                frog.showChat(data.text);

                // Add to chat history panel
                this.addToChatHistory(frog.name || `Frog ${data.id.substr(0, 4)}`, data.text, frog.color);
            }
        });

        // Send Chat Listener
        window.addEventListener('chat-send', (e) => {
            this.socket.emit('chatMessage', e.detail);
        });

        // --- Combat Sync Listeners ---

        this.socket.on('playerPunched', (id) => {
            const frog = this.world.frogs[id];
            if (frog) frog.remotePunch();
        });

        this.socket.on('playerDamaged', (data) => {
            const frog = this.world.frogs[data.targetId];
            if (frog) {
                // Apply damage locally (visuals + health) - pass attackerId for kill credit
                frog.takeDamage(data.damage, data.knockback, true, data.isCritical, data.attackerId);
            }
        });

        this.socket.on('playerDied', (data) => {
            // Handle both formats: just id (old) or { id, killerId } (new)
            const id = typeof data === 'object' ? data.id : data;
            const frog = this.world.frogs[id];
            if (frog) frog.die(true); // true = network triggered
        });

        this.socket.on('playerRespawn', (id) => {
            const frog = this.world.frogs[id];
            if (frog) frog.respawn(true);
        });

        // --- Drawing Sync ---
        this.socket.on('playerDrawingStatus', (data) => {
            console.log(`🎨 Network: Player ${data.id} drawing status: ${data.isDrawing}`);
            const frog = this.world.frogs[data.id];
            if (frog) {
                frog.setDrawingMode(data.isDrawing);
                if (data.isDrawing && data.drawingData) {
                    this.updateFrogTexture(frog, data.drawingData);
                }
            }
        });

        this.socket.on('playerDrawingUpdate', (data) => {
            const frog = this.world.frogs[data.id];
            if (frog && data.drawingData) {
                this.updateFrogTexture(frog, data.drawingData);
            }
        });

        // Ball Sync - when another player kicks the ball
        this.socket.on('ballKicked', (ballState) => {
            if (this.world.ball) {
                this.world.ball.applySyncState(ballState);
                this.world.isBallAuthority = false; // Someone else kicked it
            }
        });

        // Ball Sync - continuous updates from authority
        this.socket.on('ballSync', (ballState) => {
            if (this.world.ball && !this.world.isBallAuthority) {
                this.world.ball.applySyncState(ballState);
            }
        });

        // Ball authority assignment
        this.socket.on('ballAuthority', (isAuthority) => {
            this.world.isBallAuthority = isAuthority;

        });

        // Ping measurement
        this.ping = 0;
        this.allPings = {}; // All players' pings
        this._pingStartTime = 0;

        // Listen for pong response
        this.socket.on('pong_response', () => {
            this.ping = Date.now() - this._pingStartTime;
            // Share our ping with the server
            this.socket.emit('share_ping', this.ping);
        });

        // Receive all players' pings
        this.socket.on('all_pings', (pings) => {
            this.allPings = pings;
        });

        // Send ping every 2 seconds
        setInterval(() => {
            this._pingStartTime = Date.now();
            this.socket.emit('ping_request');
        }, 2000);
    }

    join(name, color) {
        this.socket.emit('joinGame', { name, color });
    }

    addToChatHistory(name, text, color = '#ffffff') {
        const chatHistory = document.getElementById('chat-history');
        if (!chatHistory) return;

        const msg = document.createElement('div');
        msg.className = 'chat-message';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'chat-name';
        nameSpan.textContent = name + ':';
        nameSpan.style.color = color;

        const textSpan = document.createElement('span');
        textSpan.textContent = text;

        msg.appendChild(nameSpan);
        msg.appendChild(textSpan);
        chatHistory.appendChild(msg);

        // Scroll to bottom
        chatHistory.scrollTop = chatHistory.scrollHeight;

        // Limit to 100 messages (permanent until server restart)
        while (chatHistory.children.length > 100) {
            chatHistory.removeChild(chatHistory.firstChild);
        }
    }

    update(dt) {
        // Any network smoothing logic could go here
    }

    sendUpdate(frog) {
        if (!frog.body) return;

        // Use the new sync state gatherer
        const syncData = frog.getSyncState();
        if (syncData) {
            this.socket.emit('playerMove', syncData);
        }
    }

    sendPunch() {
        this.socket.emit('playerPunch');
    }


    // Send player inputs to server (for activity tracking only)
    // Movement is handled via sendUpdate (client-authoritative)
    sendInput(input, cameraAngle) {
        this.socket.emit('playerInput', {
            forward: input.keys.forward,
            backward: input.keys.backward,
            left: input.keys.left,
            right: input.keys.right,
            jump: input.keys.jump,
            punch: input.keys.punch,
            cameraAngle: cameraAngle
        });
    }

    sendHit(targetId, damage, knockback, isCritical = false) {
        this.socket.emit('playerHit', { targetId, damage, knockback, isCritical });
    }

    sendDeath(killerId = null) {
        this.socket.emit('playerDied', { id: this.socket.id, killerId: killerId });
    }

    sendRespawn() {
        this.socket.emit('playerRespawn', this.socket.id);
    }

    sendBallKick(ballState) {
        this.world.isBallAuthority = true; // We become authority when we kick
        this.socket.emit('ballKick', ballState);
    }

    sendBallUpdate(ballState) {
        if (this.world.isBallAuthority) {
            this.socket.emit('ballUpdate', ballState);
        }
    }

    showOfflineOverlay() {
        const overlay = document.getElementById('offline-overlay');
        if (overlay) {
            overlay.classList.add('visible');
        }
    }

    // --- Drawing Sync Methods ---
    sendDrawingStatus(isDrawing, drawingData = null) {
        this.socket.emit('playerDrawingStatus', { isDrawing, drawingData });
    }

    sendDrawingUpdate(drawingData) {
        this.socket.emit('playerDrawingUpdate', { drawingData });
    }

    updateFrogTexture(frog, dataUrl) {
        const img = new Image();
        img.onload = () => {
            frog.updateDrawingTexture(img);
        };
        img.src = dataUrl;
    }

    toggleMute(id) {
        if (this.mutedPlayers.has(id)) {
            this.mutedPlayers.delete(id);
            return false;
        } else {
            this.mutedPlayers.add(id);
            return true;
        }
    }
}
