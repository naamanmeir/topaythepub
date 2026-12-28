const express = require('express');
const path = require('node:path');
const sessionClass = require('../module/session/sessionClass');
const spotify = require('../module/tools/spotifyService');
const db = require('../module/database/db');
const playlists = require('../module/tools/spotifyPlaylists');
const spotifyControl = require('../module/tools/spotifyControl');
const auditLog = require('../module/tools/auditLog');

function createRouter(service = spotify, database = db, audit = auditLog) {
    const router = express.Router();
    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        res.set('Referrer-Policy', 'no-referrer');
        if (!sessionClass.hasValidSession(req.session) || Number(req.session.userclass) > 50) {
            return res.status(403).json({ error: 'Manager access required' });
        }
        const remote = req.socket.remoteAddress;
        const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
        const localHttp = loopback && req.protocol === 'http' && req.hostname === '127.0.0.1' &&
            !req.get('x-forwarded-for') && !req.get('x-forwarded-proto');
        const secure = req.socket.encrypted || (loopback && req.get('x-forwarded-proto') === 'https');
        if (!secure && !localHttp) return res.status(403).json({ error: 'Secure connection required' });
        if (req.method !== 'GET') {
            let origin;
            try { origin = new URL(req.get('origin')); } catch (error) {
                return res.status(403).json({ error: 'Invalid origin' });
            }
            if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` ||
                !req.is('application/json') ||
                (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
                return res.status(403).json({ error: 'Invalid origin' });
            }
        }
        return next();
    });

    const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
    const saveSession = session => new Promise((resolve, reject) => session.save(error => error ? reject(error) : resolve()));

    router.get('/status', wrap(async (req, res) => res.json(await service.status())));
    router.get('/config', wrap(async (req, res) => res.json(await service.getConfig())));
    router.post('/config', wrap(async (req, res) => {
        const { clientId, redirectUri, clientSecret, removeClientSecret } = req.body || {};
        const locked = await database.dbSpotifyWithLock(async () => {
            await service.configure({ clientId, redirectUri, clientSecret, removeClientSecret });
            await database.dbSpotifyInvalidateAuthorization();
        });
        if (!locked) return res.status(409).json({ error: 'Spotify is busy' });
        delete req.session.spotifyAuthorization;
        await saveSession(req.session);
        return res.json({ ok: true });
    }));
    router.post('/authorize', wrap(async (req, res) => {
        let url;
        const locked = await database.dbSpotifyWithLock(async () => {
            const authorization = await service.authorization();
            const { authGeneration } = await database.dbSpotifySettings();
            req.session.spotifyAuthorization = { ...authorization, url: undefined, authGeneration };
            url = authorization.url;
            await saveSession(req.session);
        });
        if (!locked) return res.status(409).json({ error: 'Spotify is busy' });
        res.json({ url });
    }));
    router.get('/callback', (req, res) => {
        res.sendFile(path.join(__dirname, '../public/spotify-callback.html'));
    });
    router.post('/complete', wrap(async (req, res) => {
        const authorization = req.session.spotifyAuthorization;
        delete req.session.spotifyAuthorization;
        await saveSession(req.session);
        const { code, state } = req.body || {};
        if (!authorization || authorization.expiresAt < Date.now() ||
            typeof code !== 'string' || code.length < 1 || code.length > 2048 ||
            typeof state !== 'string' || state !== authorization.state) {
            return res.status(400).json({ error: 'Invalid or expired Spotify authorization' });
        }
        let valid = false;
        const locked = await database.dbSpotifyWithLock(async () => {
            const settings = await database.dbSpotifySettings();
            if (settings.authGeneration !== authorization.authGeneration) return;
            valid = true;
            await service.complete(code, authorization.verifier);
        });
        if (!locked || !valid) return res.status(409).json({ error: 'Authorization expired' });
        return res.json({ ok: true });
    }));
    router.post('/refresh', wrap(async (req, res) => {
        await service.refresh();
        res.json({ ok: true });
    }));
    router.post('/disconnect', wrap(async (req, res) => {
        delete req.session.spotifyAuthorization;
        await saveSession(req.session);
        const locked = await database.dbSpotifyWithLock(async () => {
            await service.disconnect();
            await database.dbSpotifyClearData();
        });
        if (!locked) return res.status(409).json({ error: 'Spotify is busy' });
        res.json({ ok: true });
    }));
    router.get('/devices', wrap(async (req, res) => res.json(await service.request('/me/player/devices'))));
    router.get('/playback', wrap(async (req, res) => res.json(await service.request('/me/player'))));
    router.get('/queue', wrap(async (req, res) => res.json(await service.request('/me/player/queue'))));
    router.get('/settings', wrap(async (req, res) => res.json(await database.dbSpotifySettings())));
    router.get('/requests', wrap(async (req, res) => res.json(await database.dbSpotifyRecentRequests())));
    router.post('/test-playback', wrap(async (req, res) => {
        const { action, deviceId } = req.body || {};
        if (!['play', 'pause', 'next', 'previous'].includes(action)) {
            return res.status(400).json({ error: 'invalid_control' });
        }
        await spotifyControl.execute({ action, ...(deviceId === '' || deviceId === undefined ? {} : { deviceId }) },
            { database, service, audit, refresh: true });
        return res.json({ ok: true });
    }));
    router.post('/settings', wrap(async (req, res) => {
        const { deviceId, normalPlaylist, maxVolume } = req.body || {};
        const playlist = normalPlaylist === '' || normalPlaylist === null ? null : playlists.playlistId(normalPlaylist);
        const device = deviceId === '' || deviceId === null ? null : deviceId;
        if ((device !== null && (typeof device !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(device))) ||
            (normalPlaylist && !playlist) ||
            !Number.isInteger(maxVolume) || maxVolume < 0 || maxVolume > 100) {
            return res.status(400).json({ error: 'Invalid Spotify settings' });
        }
        const saved = await database.dbSpotifyWithLock(async () => {
            await database.dbSaveSpotifySettings({ deviceId: device, normalPlaylist: playlist, maxVolume });
        });
        if (!saved) return res.status(409).json({ error: 'Spotify is busy' });
        return res.json({ ok: true });
    }));
    router.post('/customer-playlist', wrap(async (req, res) => {
        const { clientId, playlist } = req.body || {};
        if (!Number.isSafeInteger(clientId) || clientId <= 0 || typeof playlist !== 'string' || playlist.length > 500) {
            return res.status(400).json({ error: 'Invalid customer or playlist' });
        }
        if (!await database.dbPersonalClient(clientId)) return res.status(404).json({ error: 'Customer not found' });
        try {
            await playlists.saveForCustomer(database, service, clientId, playlist);
        } catch (error) {
            if (error.code === 'INVALID_PLAYLIST') return res.status(400).json({ error: 'Invalid playlist' });
            if (error.code === 'PLAYLIST_OWNER_MISMATCH') return res.status(409).json({ error: 'Playlist must belong to the connected account' });
            throw error;
        }
        return res.json({ ok: true });
    }));
    router.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        console.error('Spotify operation failed', error.code || error.status || '');
        if (req.path === '/test-playback') {
            if (Number.isInteger(error.spotifyStatus) && error.spotifyStatus >= 400 && error.spotifyStatus <= 599) {
                return res.status(502).json({ error: 'spotify_api_error', spotifyStatus: error.spotifyStatus });
            }
            if (error.code === 'SPOTIFY_NETWORK_ERROR') {
                return res.status(502).json({ error: 'spotify_unreachable' });
            }
            if (!['INVALID_CONTROL', 'SPOTIFY_BUSY', 'AUDIT_FAILED', 'NOT_CONNECTED',
                'NOT_CONFIGURED', 'TOKEN_EXPIRED'].includes(error.code)) {
                return res.status(500).json({ error: 'playback_test_failed' });
            }
        }
        const status = error.code === 'INVALID_CONTROL' ? 400 : error.code === 'SPOTIFY_BUSY' ? 409 :
            error.code === 'AUDIT_FAILED' ? 500 : error.code === 'NOT_CONNECTED' ? 409 :
            error.code === 'NOT_CONFIGURED' ? 503 : error.code === 'INVALID_CONFIG' ? 400 :
            error.code === 'CONNECTED' ? 409 : error.code === 'TOKEN_EXPIRED' ? 401 :
            error.code === 'VOLUME_LIMIT' ? 400 : 502;
        return res.status(status).json({ error: error.code === 'INVALID_CONTROL' ? 'invalid_control' :
            error.code === 'SPOTIFY_BUSY' ? 'spotify_busy' : error.code === 'AUDIT_FAILED' ? 'audit_failed' :
            error.code === 'NOT_CONNECTED' ? 'not_connected' : error.code === 'NOT_CONFIGURED' ? 'not_configured' :
            error.code === 'TOKEN_EXPIRED' ? 'spotify_token_expired' :
            error.code === 'VOLUME_LIMIT' ? 'volume_limit' : error.code === 'INVALID_CONFIG' ? 'invalid_config' :
            error.code === 'CONNECTED' ? 'spotify_connected' : 'spotify_unavailable' });
    });
    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
