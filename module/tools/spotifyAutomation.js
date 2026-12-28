const db = require('../database/db');
const spotify = require('./spotifyService');
const auditLog = require('./auditLog');
const { randomTrack } = require('./spotifyPlaylists');

function restorableContext(value) {
    return /^spotify:(playlist|album):[a-zA-Z0-9]{22}$/.test(value || '');
}

function playableUri(value) {
    return /^spotify:(track|episode):[a-zA-Z0-9]{22}$/.test(value || '');
}

function usableDevice(device) {
    return device && !device.is_restricted && /^[a-zA-Z0-9_-]{1,128}$/.test(device.id || '');
}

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

    async function currentPlayback() {
        const playback = await request('/me/player');
        if (playback !== null && (!playback || typeof playback !== 'object' ||
            Array.isArray(playback) || typeof playback.is_playing !== 'boolean')) {
            throw new Error('Invalid Spotify playback response');
        }
        return playback;
    }

    async function finish(store, job, status, code) {
        if (await store.update(job, status, { error: code || null })) {
            await auditAction(job, status, status === 'done' ? 'succeeded' : 'failed');
        }
    }

    async function selectDevice(playback, settings) {
        if (usableDevice(playback?.device) &&
            (!settings.deviceId || settings.deviceId === playback.device.id)) return playback.device.id;
        if (playback?.is_playing) return null;
        const result = await request('/me/player/devices');
        if (!result || !Array.isArray(result.devices)) throw new Error('Invalid Spotify device response');
        const devices = result.devices.filter(usableDevice);
        const active = devices.filter(device => device.is_active);
        const selected = settings.deviceId ? devices.find(device => device.id === settings.deviceId) :
            active.length === 1 ? active[0] : (devices.length === 1 ? devices[0] : null);
        return selected?.id || null;
    }

    async function startTrack(store, job, trackUri, snapshot) {
        if (!await store.update(job, 'starting', { trackUri, snapshot, error: null })) return;
        job.status = 'starting';
        job.trackUri = trackUri;
        job.snapshot = snapshot;
        const customerContext = snapshot.mode === 'continue' ? snapshot.context : snapshot.customerContext;
        const body = customerContext ?
            { context_uri: customerContext, offset: { uri: trackUri } } : { uris: [trackUri] };
        try {
            await request(`/me/player/play?device_id=${encodeURIComponent(snapshot.deviceId)}`, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
        } catch (error) {
            await auditAction(job, 'play', 'failed');
            throw error;
        }
        if (snapshot.mode === 'continue') {
            await auditAction(job, 'play', 'succeeded');
            await finish(store, job, 'done');
        } else {
            snapshot.startedAt = now();
            await store.update(job, 'playing', { snapshot });
            await auditAction(job, 'play', 'succeeded');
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
                        if ((job.timing !== undefined && !['next', 'instant'].includes(job.timing)) ||
                            (job.policy !== undefined && !['standard', 'share', 'takeover'].includes(job.policy)) ||
                            (job.policy === 'share' && job.timing !== 'next') ||
                            (job.policy === 'takeover' && job.timing !== 'instant')) {
                            await finish(store, job, 'failed', 'invalid_state');
                            return;
                        }
                        if (job.source === 'interaction' && !job.orderExists) {
                            await finish(store, job, 'skipped', 'order_removed');
                            return;
                        }
                        if (job.source === 'event' && job.clientExists === false) {
                            await finish(store, job, 'skipped', 'customer_removed');
                            return;
                        }
                        if (!['interaction', 'test', 'event'].includes(job.source) || now() - job.createdMs > 30 * 60 * 1000) {
                            await finish(store, job, 'skipped', !['interaction', 'test', 'event'].includes(job.source) ? 'automatic_retired' : 'expired');
                            return;
                        }
                        const initialPlayback = await currentPlayback();
                        const deviceId = await selectDevice(initialPlayback, settings);
                        if (!deviceId) {
                            await finish(store, job, 'failed', 'device_unavailable');
                            return;
                        }
                        if (initialPlayback?.is_playing && (!initialPlayback.item || !initialPlayback.item.uri ||
                            !Number.isSafeInteger(initialPlayback.item.duration_ms) || initialPlayback.item.duration_ms <= 0 ||
                            !Number.isSafeInteger(initialPlayback.progress_ms) || initialPlayback.progress_ms < 0 ||
                            initialPlayback.progress_ms >= initialPlayback.item.duration_ms)) {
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
                        const playback = await currentPlayback();
                        if (!initialPlayback?.is_playing) {
                            if (playback?.is_playing || (playback?.device?.id || null) !== (initialPlayback?.device?.id || null) ||
                                (playback?.item?.uri || null) !== (initialPlayback?.item?.uri || null) ||
                                (playback?.progress_ms ?? null) !== (initialPlayback?.progress_ms ?? null) ||
                                (playback?.context?.uri || null) !== (initialPlayback?.context?.uri || null)) {
                                await finish(store, job, 'skipped', 'manual_change');
                                return;
                            }
                            if (job.policy === 'share') {
                                let nextItem = null;
                                let restoreUnavailable = false;
                                if (playback?.item) {
                                    let queue;
                                    try {
                                        queue = await request('/me/player/queue');
                                    } catch (error) {
                                        if (![403, 404].includes(error.status)) throw error;
                                        restoreUnavailable = true;
                                    }
                                    if (!restoreUnavailable && (!queue || !Array.isArray(queue.queue))) {
                                        restoreUnavailable = true;
                                    } else if (queue?.queue.length) {
                                        nextItem = queue.queue[0]?.uri;
                                        if (!playableUri(nextItem)) {
                                            nextItem = null;
                                            restoreUnavailable = true;
                                        }
                                    }
                                }
                                await startTrack(store, job, track.uri, {
                                    mode: 'share', deviceId, context: null, item: nextItem,
                                    position: 0, durationMs: track.durationMs, startedAt: now(),
                                    ...(restoreUnavailable ? { restoreUnavailable: true } : {})
                                });
                            } else {
                                await startTrack(store, job, track.uri, {
                                    mode: 'continue', deviceId, context: `spotify:playlist:${job.playlistId}`
                                });
                            }
                            return;
                        }
                        if (!playback || !playback.is_playing || !playback.device || playback.device.id !== deviceId ||
                            !playback.item || playback.item.uri !== initialPlayback.item.uri ||
                            playback.item.duration_ms !== initialPlayback.item.duration_ms ||
                            !Number.isSafeInteger(playback.progress_ms) || playback.progress_ms < initialPlayback.progress_ms ||
                            playback.progress_ms >= playback.item.duration_ms ||
                            Math.abs(playback.progress_ms - initialPlayback.progress_ms - (now() - initialObservedAt)) > 10000 ||
                            (playback.context?.uri || null) !== (initialPlayback.context?.uri || null)) {
                            await finish(store, job, 'skipped', 'manual_change');
                            return;
                        }
                        if (job.timing === 'instant') {
                            if (job.policy === 'takeover' || !restorableContext(playback.context?.uri)) {
                                await startTrack(store, job, track.uri, {
                                    mode: 'continue', deviceId, context: `spotify:playlist:${job.playlistId}`
                                });
                            } else if (!/^spotify:track:[a-zA-Z0-9]{22}$/.test(playback.item.uri)) {
                                await finish(store, job, 'failed', 'restore_unavailable');
                            } else {
                                await startTrack(store, job, track.uri, {
                                    deviceId, context: playback.context.uri, item: playback.item.uri,
                                    customerContext: `spotify:playlist:${job.playlistId}`,
                                    position: playback.progress_ms, durationMs: track.durationMs, startedAt: now()
                                });
                            }
                            return;
                        }
                        const observedAt = now();
                        const snapshot = { deviceId, configuredDeviceId: settings.deviceId || null,
                            mode: job.policy === 'share' ? 'share' :
                                restorableContext(playback.context?.uri) ? 'restore' : 'continue', item: playback.item.uri,
                            context: playback.context?.uri || null, durationMs: playback.item.duration_ms,
                            progress: playback.progress_ms, observedAt,
                            endsAt: observedAt + playback.item.duration_ms - playback.progress_ms,
                            selectedDurationMs: track.durationMs };
                        await store.update(job, 'waiting', { trackUri: track.uri, snapshot, error: null });
                        return;
                    }
                    if (job.status === 'waiting') {
                        if (!['interaction', 'test', 'event'].includes(job.source)) {
                            await finish(store, job, 'skipped', 'automatic_retired');
                            return;
                        }
                        if (job.source === 'event' && job.clientExists === false) {
                            await finish(store, job, 'skipped', 'customer_removed');
                            return;
                        }
                        if ((job.source === 'interaction' && !job.orderExists) || now() - job.createdMs > 30 * 60 * 1000) {
                            await finish(store, job, 'skipped', job.source !== 'interaction' || job.orderExists ? 'expired' : 'order_removed');
                            return;
                        }
                        const waiting = job.snapshot;
                        if (!waiting || !waiting.deviceId || !waiting.item || !job.trackUri ||
                            !Number.isFinite(waiting.endsAt) || !Number.isFinite(waiting.observedAt) ||
                            !Number.isFinite(waiting.progress) || !Number.isFinite(waiting.selectedDurationMs)) {
                            await finish(store, job, 'failed', 'invalid_state');
                            return;
                        }
                        const configuredDeviceId = Object.hasOwn(waiting, 'configuredDeviceId') ?
                            waiting.configuredDeviceId : waiting.deviceId;
                        if ((settings.deviceId || null) !== configuredDeviceId) {
                            await finish(store, job, 'failed', 'invalid_settings');
                            return;
                        }
                        const playback = await request('/me/player');
                        const naturallyEnded = ['continue', 'share'].includes(waiting.mode) && playback && !playback.is_playing &&
                            playback.item?.uri === waiting.item && Number.isSafeInteger(playback.progress_ms) &&
                            playback.progress_ms >= waiting.durationMs - 2000 &&
                            now() >= waiting.endsAt - 1000 && now() <= waiting.endsAt + 10000;
                        if (waiting.mode === 'share' && !playback &&
                            now() >= waiting.endsAt && now() <= waiting.endsAt + 10000) {
                            await startTrack(store, job, job.trackUri, {
                                mode: 'share', deviceId: waiting.deviceId, context: null, item: null,
                                position: 0, durationMs: waiting.selectedDurationMs, startedAt: now()
                            });
                            return;
                        }
                        if (!playback || (!playback.is_playing && !naturallyEnded) || playback.device?.id !== waiting.deviceId ||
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
                        if (sameTrack && !restarted && !naturallyEnded) {
                            const expected = waiting.progress + now() - waiting.observedAt;
                            if (Math.abs(playback.progress_ms - expected) > 10000 || now() > waiting.endsAt + 10000) {
                                await finish(store, job, 'skipped', 'manual_change');
                            }
                            return;
                        }
                        if (now() < waiting.endsAt - 1000 || now() > waiting.endsAt + 10000 ||
                            (!naturallyEnded && playback.progress_ms > now() - waiting.endsAt + 11000)) {
                            await finish(store, job, 'skipped', 'manual_change');
                            return;
                        }
                        if (waiting.mode === 'share') {
                            if (!naturallyEnded && !playableUri(playback.item.uri)) {
                                await finish(store, job, 'failed', 'restore_unavailable');
                                return;
                            }
                            await startTrack(store, job, job.trackUri, {
                                mode: 'share', deviceId: waiting.deviceId,
                                context: !naturallyEnded && restorableContext(playback.context?.uri) ? playback.context.uri : null,
                                item: naturallyEnded ? null : playback.item.uri,
                                position: naturallyEnded ? 0 : playback.progress_ms,
                                durationMs: waiting.selectedDurationMs, startedAt: now()
                            });
                            return;
                        }
                        if (waiting.mode === 'continue') {
                            await startTrack(store, job, job.trackUri, {
                                mode: 'continue', deviceId: waiting.deviceId, context: `spotify:playlist:${job.playlistId}`
                            });
                            return;
                        }
                        const context = playback.context && playback.context.uri;
                        const restorable = restorableContext(context) &&
                            /^spotify:track:[a-zA-Z0-9]{22}$/.test(playback.item.uri);
                        const fallback = /^[a-zA-Z0-9]{22}$/.test(settings.normalPlaylist || '') ?
                            `spotify:playlist:${settings.normalPlaylist}` : waiting.context;
                        if (!restorable && !restorableContext(fallback)) {
                            await finish(store, job, 'failed', 'restore_unavailable');
                            return;
                        }
                        const snapshot = {
                            deviceId: waiting.deviceId,
                            context: restorable ? context : fallback,
                            item: restorable ? playback.item.uri : null,
                            position: restorable && Number.isSafeInteger(playback.progress_ms) ? Math.max(0, playback.progress_ms) : 0,
                            durationMs: waiting.selectedDurationMs, startedAt: now()
                        };
                        await startTrack(store, job, job.trackUri, snapshot);
                        return;
                    }
                    const snapshot = job.snapshot;
                    if (!snapshot || !snapshot.deviceId || (snapshot.mode !== 'share' && !snapshot.context) || !job.trackUri ||
                        (snapshot.mode === 'share' && snapshot.item !== null && !playableUri(snapshot.item))) {
                        await finish(store, job, 'failed', 'invalid_state');
                        return;
                    }
                    if (job.status === 'playing' && snapshot.mode !== 'share' && now() > snapshot.startedAt + snapshot.durationMs + 120000) {
                        await finish(store, job, 'failed', 'playback_timeout');
                        return;
                    }
                    const playback = await request('/me/player');
                    const sameDevice = playback && playback.device && playback.device.id === snapshot.deviceId;
                    const sameTrack = sameDevice && playback.item && playback.item.uri === job.trackUri;
                    if (job.status === 'starting') {
                        if (snapshot.mode === 'continue') {
                            if (sameTrack && playback.is_playing && playback.context?.uri === snapshot.context) {
                                await finish(store, job, 'done');
                            } else {
                                await finish(store, job, 'failed', 'start_uncertain');
                            }
                            return;
                        }
                        if (sameTrack && playback.is_playing && snapshot.item !== job.trackUri &&
                            (!snapshot.customerContext || playback.context?.uri === snapshot.customerContext)) {
                            snapshot.startedAt = now() - (Number.isFinite(playback.progress_ms) ? Math.max(0, playback.progress_ms) : 0);
                            await store.update(job, 'playing', { snapshot });
                        } else {
                            await finish(store, job, 'failed', 'start_uncertain');
                        }
                        return;
                    }
                    if (job.status === 'restoring') {
                        if (snapshot.mode === 'share' ?
                            sameDevice && (snapshot.item ? playback.item?.uri === snapshot.item &&
                                (!snapshot.context || playback.context?.uri === snapshot.context) : !playback.is_playing) :
                            sameDevice && playback.context && playback.context.uri === snapshot.context &&
                            (!snapshot.item || (playback.item && playback.item.uri === snapshot.item))) {
                            await finish(store, job, snapshot.restoreUnavailable ? 'failed' : 'done',
                                snapshot.restoreUnavailable ? 'restore_unavailable' : undefined);
                        } else {
                            await finish(store, job, 'failed', 'restore_uncertain');
                        }
                        return;
                    }
                    const ended = now() >= snapshot.startedAt + snapshot.durationMs;
                    if (snapshot.mode !== 'share' && (!sameDevice || (sameTrack && !playback.is_playing &&
                        (!ended || !Number.isFinite(playback.progress_ms) || playback.progress_ms < snapshot.durationMs - 2000)) ||
                        (!sameTrack && !ended))) {
                        await finish(store, job, 'skipped', 'manual_change');
                        return;
                    }
                    if (snapshot.mode !== 'share' && sameTrack && Number.isFinite(playback.progress_ms) &&
                        Math.abs(playback.progress_ms - (now() - snapshot.startedAt)) > 10000) {
                        await finish(store, job, 'skipped', 'manual_change');
                        return;
                    }
                    if (!ended) return;
                    if (!await store.update(job, 'restoring')) return;
                    job.status = 'restoring';
                    const body = snapshot.mode === 'share' && !snapshot.context ?
                        { uris: [snapshot.item], position_ms: snapshot.position } :
                        { context_uri: snapshot.context, position_ms: snapshot.position };
                    if (snapshot.item && snapshot.context) body.offset = { uri: snapshot.item };
                    try {
                        if (snapshot.mode === 'share' && !snapshot.item) {
                            await request(`/me/player/pause?device_id=${encodeURIComponent(snapshot.deviceId)}`, { method: 'PUT' });
                        } else {
                            try {
                                await request(`/me/player/play?device_id=${encodeURIComponent(snapshot.deviceId)}`, {
                                    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
                                });
                            } catch (error) {
                                if (snapshot.mode !== 'share' || !snapshot.context || ![400, 404].includes(error.status)) throw error;
                                snapshot.context = null;
                                if (!await store.update(job, 'restoring', { snapshot })) return;
                                await request(`/me/player/play?device_id=${encodeURIComponent(snapshot.deviceId)}`, {
                                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ uris: [snapshot.item], position_ms: snapshot.position })
                                });
                            }
                        }
                    } catch (error) {
                        await auditAction(job, 'restore', 'failed');
                        throw error;
                    }
                    await finish(store, job, snapshot.restoreUnavailable ? 'failed' : 'done',
                        snapshot.restoreUnavailable ? 'restore_unavailable' : undefined);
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
