const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');
const { createSpotify } = require('../module/tools/spotify');
const { createSpotifyService } = require('../module/tools/spotifyService');
const { validateAccess } = require('../module/tools/spotifyPlaylists');
const { createRouter } = require('../routes/router_manage_spotify');
const { createAuditLog } = require('../module/tools/auditLog');
test.after(() => require('../module/database/db').dbClose());

test('Spotify PKCE connection, refresh and disconnect keep tokens private', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotify-test-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const tokenFile = path.join(dir, 'token.json');
    assert.throws(() => createSpotify({ clientId: 'a' }), /settings must be provided/);
    let time = 100000;
    const requests = [];
    const spotify = createSpotify({
        clientId: 'client', redirectUri: 'http://127.0.0.1:3000/manage/spotify/callback', tokenFile,
        now: () => time,
        fetchImpl: async (url, options) => {
            requests.push({ url, options });
            if (url.includes('/api/token')) {
                return { ok: true, json: async () => ({ access_token: 'access-secret', expires_in: 3600,
                    ...(options.body.get('grant_type') === 'authorization_code' ? { refresh_token: 'refresh-secret' } : {}) }) };
            }
            return { ok: true, status: 204 };
        }
    });
    const auth = spotify.authorization();
    const url = new URL(auth.url);
    assert.equal(url.searchParams.get('state'), auth.state);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.notEqual(url.searchParams.get('code_challenge'), auth.verifier);
    assert.deepEqual(await spotify.status(), { configured: true, connected: false, expired: false });
    await spotify.complete('auth-code', auth.verifier);
    assert.equal(requests[0].options.body.get('code_verifier'), auth.verifier);
    assert.equal((await fs.stat(tokenFile)).mode & 0o777, 0o600);
    assert.deepEqual(await spotify.status(), { configured: true, connected: true, expired: false });
    await spotify.request('/me/player/pause', { method: 'PUT' });
    assert.equal(requests[1].options.headers.Authorization, 'Bearer access-secret');
    time += 3600000;
    await assert.rejects(spotify.request('/me/player'), { code: 'TOKEN_EXPIRED' });
    await spotify.refresh();
    assert.equal(JSON.parse(await fs.readFile(tokenFile)).refresh_token, 'refresh-secret');
    assert.equal((await spotify.status()).expired, false);
    await spotify.disconnect();
    assert.equal((await spotify.status()).connected, false);
});

test('Spotify rejects unsafe configuration and insecure stored credentials', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotify-test-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const tokenFile = path.join(dir, 'token.json');
    assert.throws(() => createSpotify({ clientId: 'a', redirectUri: 'http://example.com/manage/spotify/callback', tokenFile }),
        /Invalid Spotify/);
    assert.throws(() => createSpotify({ clientId: 'a', redirectUri: 'http://127.0.0.1/manage/spotify/callback',
        tokenFile: path.join(__dirname, '../test/../token.json') }), /Invalid Spotify/);
    const spotify = createSpotify({ clientId: 'a', redirectUri: 'http://127.0.0.1:3000/manage/spotify/callback', tokenFile });
    await fs.writeFile(tokenFile, '{}', { mode: 0o644 });
    await assert.rejects(spotify.status(), /private/);
});

test('Spotify playlist validation requires access and rejects another owner', async () => {
    const id = 'A'.repeat(22);
    const owned = {
        status: async () => ({ configured: true, connected: true, expired: false }),
        refresh: async () => {},
        request: async endpoint => endpoint === '/me' ? { id: 'home-account' } :
            endpoint === `/playlists/${id}` ? { owner: { id: 'home-account' } } :
            { items: [] }
    };
    await validateAccess(owned, id);
    const other = {
        status: async () => ({ configured: true, connected: true, expired: false }),
        refresh: async () => {},
        request: async endpoint => endpoint === '/me' ? { id: 'home-account' } :
            endpoint === `/playlists/${id}` ? { owner: { id: 'other-account' } } :
            { items: [] }
    };
    await assert.rejects(validateAccess(other, id), { code: 'PLAYLIST_OWNER_MISMATCH' });
});

test('Spotify uses the client secret for server-side code exchange and refresh', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotify-code-flow-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const requests = [];
    const spotify = createSpotify({
        clientId: 'client', clientSecret: 'privatevalue', redirectUri: 'http://127.0.0.1:3000/manage/spotify/callback',
        tokenFile: path.join(dir, 'token.json'),
        fetchImpl: async (url, options) => {
            requests.push(options);
            return { ok: true, json: async () => ({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 }) };
        }
    });
    const authorization = spotify.authorization();
    assert.equal(new URL(authorization.url).searchParams.has('code_challenge'), false);
    await spotify.complete('code', authorization.verifier);
    await spotify.refresh();
    for (const request of requests) {
        assert.equal(request.headers.Authorization, `Basic ${Buffer.from('client:privatevalue').toString('base64')}`);
        assert.equal(request.body.has('client_id'), false);
        assert.equal(request.body.has('code_verifier'), false);
    }
    assert.equal(requests[0].body.get('grant_type'), 'authorization_code');
    assert.equal(requests[1].body.get('grant_type'), 'refresh_token');
});

test('manager configuration survives restart and invalid environment does not crash startup', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotify-config-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const directory = path.join(dir, 'private');
    const env = { SPOTIFY_CLIENT_ID: 'incomplete' };
    const service = createSpotifyService({ directory, env });
    assert.deepEqual(await service.status(), { configured: false, connected: false, expired: false, configError: true });
    await assert.rejects(service.configure({ clientId: 'short', redirectUri: 'http://127.0.0.1:3000/manage/spotify/callback' }),
        { code: 'INVALID_CONFIG' });
    await assert.rejects(service.configure({ clientId: 'client', redirectUri: 'http://example.com/manage/spotify/callback' }),
        { code: 'INVALID_CONFIG' });
    assert.equal((await service.getConfig()).invalid, true);
    const redirectUri = 'http://127.0.0.1:3000/manage/spotify/callback';
    const legacy = createSpotifyService({ directory: path.join(dir, 'legacy-config'), env: {
        SPOTIFY_CLIENT_ID: 'legacy', SPOTIFY_REDIRECT_URI: redirectUri, SPOTIFY_TOKEN_FILE: path.join(dir, 'legacy-token')
    } });
    assert.equal((await legacy.status()).configured, true);
    await service.configure({ clientId: 'c'.repeat(32), redirectUri });
    assert.equal((await fs.stat(path.join(directory, 'config.json'))).mode & 0o777, 0o600);
    assert.equal((await fs.stat(directory)).mode & 0o777, 0o700);
    assert.deepEqual(await service.status(), { configured: true, connected: false, expired: false });
    const restarted = createSpotifyService({ directory, env });
    assert.deepEqual(await restarted.getConfig(), { clientId: 'c'.repeat(32), redirectUri, hasClientSecret: false, source: 'manager', invalid: false });
    assert.equal(new URL((await restarted.authorization()).url).searchParams.get('redirect_uri'), redirectUri);
    const config = JSON.parse(await fs.readFile(path.join(directory, 'config.json'), 'utf8'));
    await fs.writeFile(config.tokenFile, JSON.stringify({ access_token: 'a', refresh_token: 'b', expires_at: Date.now() + 3600000 }), { mode: 0o600 });
    await assert.rejects(restarted.configure({ clientId: 'o'.repeat(32), redirectUri }), { code: 'CONNECTED' });
    await restarted.disconnect();
    await restarted.configure({ clientId: 'o'.repeat(32), redirectUri, clientSecret: 'privatevalue' });
    assert.equal((await restarted.getConfig()).clientId, 'o'.repeat(32));
    assert.equal((await restarted.getConfig()).hasClientSecret, true);
    assert.doesNotMatch(JSON.stringify(await restarted.getConfig()), /privatevalue/);
    assert.equal(new URL((await restarted.authorization()).url).searchParams.has('code_challenge'), false);
    await restarted.configure({ clientId: 'o'.repeat(32), redirectUri });
    assert.equal((await restarted.getConfig()).hasClientSecret, true);
    await assert.rejects(restarted.configure({ clientId: 'd'.repeat(31), redirectUri }), { code: 'INVALID_CONFIG' });
    await restarted.configure({ clientId: 'd'.repeat(32), redirectUri, removeClientSecret: true });
    assert.equal((await restarted.getConfig()).hasClientSecret, false);
    assert.equal(new URL((await restarted.authorization()).url).searchParams.has('code_challenge'), true);
    const agent = createSpotifyService({ directory, env: { APP_PORT_ROLE: 'agent' } });
    assert.equal((await agent.status()).configured, false);
    await assert.rejects(agent.configure({ clientId: 'client', redirectUri }), { code: 'NOT_CONFIGURED' });
});

test('manager routes validate authorization and settings; legacy playback routes are unavailable', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotify-routes-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const calls = [];
    const session = { userid: 'manager', userclass: 50, save: callback => callback() };
    let authGeneration = 0;
    let savedSettings;
    const service = {
        authorization: () => ({ url: 'https://accounts.spotify.com/authorize', state: 'state-secret', verifier: 'verifier-secret', expiresAt: Date.now() + 60000 }),
        complete: async (...args) => { calls.push(['complete', ...args]); },
        disconnect: async () => {},
        configure: async ({ clientId, redirectUri, clientSecret }) => { calls.push(['configure', clientId, redirectUri, clientSecret]); },
        getConfig: async () => ({ clientId: '', redirectUri: '' }),
        status: async () => ({ configured: true, connected: true, expired: false }),
        request: async (...args) => { calls.push(args); return null; }
    };
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.session = session; next(); });
    app.use(audit.middleware);
    app.use('/manage/spotify', createRouter(service, {
        dbSpotifyWithLock: async callback => { await callback({ next: async () => null }); return true; },
        dbSpotifySettings: async () => ({ maxVolume: 60, authGeneration }),
        dbSpotifyInvalidateAuthorization: async () => { authGeneration++; },
        dbSpotifyClearData: async () => { authGeneration++; },
        dbSaveSpotifySettings: async settings => { savedSettings = settings; }
    }));
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (endpoint, body, origin = base) => fetch(`${base}/manage/spotify/${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body)
    });

    assert.equal((await post('authorize', {}, 'https://evil.example')).status, 403);
    const callback = await fetch(`${base}/manage/spotify/callback?code=secret`);
    assert.equal(callback.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(callback.headers.get('cache-control'), 'no-store');
    assert.equal((await post('authorize', {})).status, 200);
    assert.equal((await post('complete', { state: 'wrong', code: 'code-secret' })).status, 400);
    assert.equal((await post('complete', { state: 'state-secret', code: 'code-secret' })).status, 400);
    await post('authorize', {});
    const beforeConfig = { ...session.spotifyAuthorization };
    assert.equal((await post('config', { clientId: 'client', redirectUri: 'http://127.0.0.1/manage/spotify/callback', clientSecret: 'privatevalue' })).status, 200);
    assert.deepEqual(calls.shift(), ['configure', 'client', 'http://127.0.0.1/manage/spotify/callback', 'privatevalue']);
    session.spotifyAuthorization = beforeConfig;
    assert.equal((await post('complete', { state: 'state-secret', code: 'code-secret' })).status, 409);
    await post('authorize', {});
    assert.equal((await post('complete', { state: 'state-secret', code: 'code-secret' })).status, 200);
    assert.deepEqual(calls.shift(), ['complete', 'code-secret', 'verifier-secret']);
    assert.equal((await post('control', { action: 'play' })).status, 404);
    assert.equal((await post('retry', { orderId: 42 })).status, 404);
    assert.equal((await post('settings', { deviceId: 'device1', normalPlaylist: 'A'.repeat(22), maxVolume: 60 })).status, 200);
    assert.deepEqual(savedSettings, { deviceId: 'device1', normalPlaylist: 'A'.repeat(22), maxVolume: 60 });
    await post('authorize', {});
    const oldAuthorization = { ...session.spotifyAuthorization };
    assert.equal((await post('disconnect', {})).status, 200);
    session.spotifyAuthorization = oldAuthorization;
    assert.equal((await post('complete', { state: 'state-secret', code: 'code-secret' })).status, 409);
    assert.equal(calls.length, 0);
    session.userclass = 100;
    assert.equal((await post('config', { clientId: 'client', redirectUri: 'http://127.0.0.1/manage/spotify/callback' })).status, 403);
    assert.equal((await post('control', { action: 'pause' })).status, 403);
    const entries = (await audit.list()).entries;
    assert.ok(entries.some(entry => entry.action === '/manage/spotify/control' && entry.status === 404));
    assert.doesNotMatch(JSON.stringify(entries), /secret|code-secret|device1|privatevalue/);
});
