const db = require('../database/db');
const spotify = require('./spotifyService');
const auditLog = require('./auditLog');
const { randomTrack } = require('./spotifyPlaylists');

function createAutomation({ database = db, service = spotify, audit = auditLog, now = Date.now, random = Math.random } = {}) {
    let running = false;
    let retryAfter = 0;

    async function auditAction(job, action, outcome) {
        const orderId = Number(job.orderId);
        await audit.recordAction({ action: `/jobs/spotify-${action}`, outcome,
            ...(Number.isSafeInteger(orderId) && orderId > 0 ? { orderId } : {}) });
    }

    async function request(endpoint, options) {
        const status = await service.status();
        if (!status.configured || !status.connected) throw Object.assign(new Error('Spotify is not connected'), { code: 'NOT_CONNECTED' });
        if (status.expired) {
            try {
                await service.refresh();
            } catch (error) {
                await audit.recordAction({ action: '/jobs/spotify-refresh', outcome: 'failed' });
                throw error;
            }
            await audit.recordAction({ action: '/jobs/spotify-refresh', outcome: 'succeeded' });
        }
        return service.request(endpoint, options);
    }

    async function finish(store, job, status, code) {
        if (await store.update(job, status, { error: code || null })) {
            await auditAction(job, status, status === 'done' ? 'succeeded' : 'failed');
        }
    }

    async function run() {
        if (running || now() < retryAfter) return;
        running = true;
        try {
            const state = await service.status();
            if (!state.configured || !state.connected) return;
            await database.dbSpotifyWithLock(async store => {
                const job = await store.next();
                if (!job) return;
                if (job.retryAfterMs > now()) return;
                try {
                    const settings = await database.dbSpotifySettings();
                    if (job.status === 'pending') {
                        if (!job.orderExists) {
                            await finish(store, job, 'skipped', 'order_removed');
                            return;
                        }
                        if (job.source !== 'interaction' || now() - job.createdMs > 30 * 60 * 1000) {
                            await finish(store, job, 'skipped', job.source !== 'interaction' ? 'automatic_retired' : 'expired');
                            return;
                        }
                        if (!settings.deviceId || !/^[a-zA-Z0-9]{22}$/.test(settings.normalPlaylist || '')) {
                            await finish(store, job, 'failed', 'invalid_settings');
                            return;
                        }
                        const initialPlayback = await request('/me/player');
                        if (!initialPlayback || !initialPlayback.is_playing || !initialPlayback.device ||
                            initialPlayback.device.id !== settings.deviceId || !initialPlayback.item || !initialPlayback.item.uri ||
                            !Number.isSafeInteger(initialPlayback.item.duration_ms) || initialPlayback.item.duration_ms <= 0 ||
                            !Number.isSafeInteger(initialPlayback.progress_ms) || initialPlayback.progress_ms < 0 ||
                            initialPlayback.progress_ms >= initialPlayback.item.duration_ms) {
                            await finish(store, job, 'failed', 'device_not_playing');
                            return;
                        }
                        const initialObservedAt = now();
                        let track;
                        try {
                            track = await randomTrack(request, job.playlistId, random);
                        } catch (error) {
                            if (error.code !== 'EMPTY_PLAYLIST' && error.status !== 404 && error.status !== 403) throw error;
                            await finish(store, job, 'failed', error.code === 'EMPTY_PLAYLIST' ? 'empty_playlist' : 'playlist_unavailable');
                            return;
                        }
                        const playback = await request('/me/player');
                        if (!playback || !playback.is_playing || !playback.device || playback.device.id !== settings.deviceId ||
                            !playback.item || playback.item.uri !== initialPlayback.item.uri ||
                            playback.item.duration_ms !== initialPlayback.item.duration_ms ||
                            !Number.isSafeInteger(playback.progress_ms) || playback.progress_ms < initialPlayback.progress_ms ||
                            playback.progress_ms >= playback.item.duration_ms ||
                            Math.abs(playback.progress_ms - initialPlayback.progress_ms - (now() - initialObservedAt)) > 10000 ||
                            (playback.context && playback.context.uri) !== (initialPlayback.context && initialPlayback.context.uri)) {
                            await finish(store, job, 'skipped', 'manual_change');
                            return;
                        }
                        const observedAt = now();
                        const snapshot = { deviceId: settings.deviceId, item: playback.item.uri,
                            context: playback.context?.uri || null, durationMs: playback.item.duration_ms,
                            progress: playback.progress_ms, observedAt,
                            endsAt: observedAt + playback.item.duration_ms - playback.progress_ms,
                            selectedDurationMs: track.durationMs };
                        await store.update(job, 'waiting', { trackUri: track.uri, snapshot, error: null });
                        return;
                    }
                    if (job.status === 'waiting') {
                        if (job.source !== 'interaction') {
                            await finish(store, job, 'skipped', 'automatic_retired');
                            return;
                        }
                        if (!job.orderExists || now() - job.createdMs > 30 * 60 * 1000) {
                            await finish(store, job, 'skipped', job.orderExists ? 'expired' : 'order_removed');
                            return;
                        }
                        const waiting = job.snapshot;
                        if (!waiting || !waiting.deviceId || !waiting.item || !job.trackUri ||
                            !Number.isFinite(waiting.endsAt) || !Number.isFinite(waiting.observedAt) ||
                            !Number.isFinite(waiting.progress) || !Number.isFinite(waiting.selectedDurationMs)) {
                            await finish(store, job, 'failed', 'invalid_state');
                            return;
                        }
                        if (settings.deviceId !== waiting.deviceId || !/^[a-zA-Z0-9]{22}$/.test(settings.normalPlaylist || '')) {
                            await finish(store, job, 'failed', 'invalid_settings');
                            return;
                        }
                        const playback = await request('/me/player');
                        if (!playback || !playback.is_playing || playback.device?.id !== waiting.deviceId ||
                            !playback.item?.uri || !Number.isSafeInteger(playback.progress_ms) || playback.progress_ms < 0) {
                            await finish(store, job, 'skipped', 'manual_change');
                            return;
                        }
                        const sameTrack = playback.item.uri === waiting.item;
                        if (sameTrack && (playback.context?.uri || null) !== waiting.context) {
                            await finish(store, job, 'skipped', 'manual_change');
                            return;
                        }
                        const restarted = sameTrack && now() >= waiting.endsAt - 1000 &&
                            playback.progress_ms < waiting.durationMs - 1000;
                        if (sameTrack && !restarted) {
                            const expected = waiting.progress + now() - waiting.observedAt;
                            if (Math.abs(playback.progress_ms - expected) > 10000 || now() > waiting.endsAt + 10000) {
                                await finish(store, job, 'skipped', 'manual_change');
                            }
                            return;
                        }
                        if (now() < waiting.endsAt - 1000 || now() > waiting.endsAt + 10000 ||
                            playback.progress_ms > now() - waiting.endsAt + 11000) {
                            await finish(store, job, 'skipped', 'manual_change');
                            return;
                        }
                        const context = playback.context && playback.context.uri;
                        const restorable = /^spotify:(playlist|album):[a-zA-Z0-9]{22}$/.test(context || '') &&
                            /^spotify:track:[a-zA-Z0-9]{22}$/.test(playback.item.uri);
                        const snapshot = {
                            deviceId: waiting.deviceId,
                            context: restorable ? context : `spotify:playlist:${settings.normalPlaylist}`,
                            item: restorable ? playback.item.uri : null,
                            position: restorable && Number.isSafeInteger(playback.progress_ms) ? Math.max(0, playback.progress_ms) : 0,
                            durationMs: waiting.selectedDurationMs, startedAt: now()
                        };
                        if (!await store.update(job, 'starting', { snapshot, error: null })) return;
                        job.status = 'starting';
                        job.snapshot = snapshot;
                        try {
                            await request(`/me/player/play?device_id=${encodeURIComponent(snapshot.deviceId)}`, {
                                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ uris: [job.trackUri] })
                            });
                        } catch (error) {
                            await auditAction(job, 'play', 'failed');
                            throw error;
                        }
                        snapshot.startedAt = now();
                        await store.update(job, 'playing', { snapshot });
                        await auditAction(job, 'play', 'succeeded');
                        return;
                    }
                    const snapshot = job.snapshot;
                    if (!snapshot || !snapshot.deviceId || !snapshot.context || !job.trackUri) {
                        await finish(store, job, 'failed', 'invalid_state');
                        return;
                    }
                    if (job.status === 'playing' && now() > snapshot.startedAt + snapshot.durationMs + 120000) {
                        await finish(store, job, 'failed', 'playback_timeout');
                        return;
                    }
                    const playback = await request('/me/player');
                    const sameDevice = playback && playback.device && playback.device.id === snapshot.deviceId;
                    const sameTrack = sameDevice && playback.item && playback.item.uri === job.trackUri;
                    if (job.status === 'starting') {
                        if (sameTrack && playback.is_playing && snapshot.item !== job.trackUri) {
                            snapshot.startedAt = now() - (Number.isFinite(playback.progress_ms) ? Math.max(0, playback.progress_ms) : 0);
                            await store.update(job, 'playing', { snapshot });
                        } else {
                            await finish(store, job, 'failed', 'start_uncertain');
                        }
                        return;
                    }
                    if (job.status === 'restoring') {
                        if (sameDevice && playback.context && playback.context.uri === snapshot.context &&
                            (!snapshot.item || (playback.item && playback.item.uri === snapshot.item))) {
                            await finish(store, job, 'done');
                        } else {
                            await finish(store, job, 'failed', 'restore_uncertain');
                        }
                        return;
                    }
                    const ended = now() >= snapshot.startedAt + snapshot.durationMs;
                    if (!sameDevice || (sameTrack && !playback.is_playing &&
                        (!ended || !Number.isFinite(playback.progress_ms) || playback.progress_ms < snapshot.durationMs - 2000)) ||
                        (!sameTrack && !ended)) {
                        await finish(store, job, 'skipped', 'manual_change');
                        return;
                    }
                    if (sameTrack && Number.isFinite(playback.progress_ms) &&
                        Math.abs(playback.progress_ms - (now() - snapshot.startedAt)) > 10000) {
                        await finish(store, job, 'skipped', 'manual_change');
                        return;
                    }
                    if (!ended) return;
                    if (!await store.update(job, 'restoring')) return;
                    job.status = 'restoring';
                    const body = { context_uri: snapshot.context, position_ms: snapshot.position };
                    if (snapshot.item) body.offset = { uri: snapshot.item };
                    try {
                        await request(`/me/player/play?device_id=${encodeURIComponent(snapshot.deviceId)}`, {
                            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
                        });
                    } catch (error) {
                        await auditAction(job, 'restore', 'failed');
                        throw error;
                    }
                    await finish(store, job, 'done');
                } catch (error) {
                    const attempts = (job.attempts || 0) + 1;
                    const delayMs = Math.max(30000, (error.retryAfter || 0) * 1000);
                    const status = job.status === 'pending' && attempts >= 3 ? 'failed' : job.status;
                    if (await store.update(job, status, { attempts, retryAfterMs: now() + delayMs, error: 'service_unavailable' })) {
                        await auditAction(job, 'error', 'failed');
                    }
                    throw error;
                }
            });
        } catch (error) {
            retryAfter = now() + Math.max(30000, (error.retryAfter || 0) * 1000);
            throw error;
        } finally {
            running = false;
        }
    }

    function start() {
        const tick = () => run().catch(error => console.error('Spotify automation failed:', error.code || error.status || 'operation error'));
        const timer = setInterval(tick, 2000);
        timer.unref();
        tick();
        return timer;
    }
    return { run, start };
}

module.exports = { createAutomation, ...createAutomation() };
