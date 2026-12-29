const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { EventEmitter } = require('node:events');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
const sessionClass = () => (req, res, next) => next();
sessionClass.hasValidSession = session => Boolean(session && session.userid && Number.isInteger(session.userclass));
mock('../module/session/sessionClass', sessionClass);
let staffVersion = 0;
const spotifyPlaylists = new Map();
const spotifyPreferences = new Map();
const rgbColors = new Map();
let rgbSaveGate;
let rgbSaveStarted;
const interactionEvents = [];
mock('../module/hardware/interactions', {
    triggerEvent: async (type, event) => { interactionEvents.push({ type, event }); }
});
mock('../module/database/db', {
    getStaffSessionState: async () => ({ user: 'staff', class: 100, session_version: staffVersion }),
    dbRecordKioskLogin: async () => {},
    dbGetClientDetailsById: async id => [1, 2].includes(id) ? [{
        id, name: `Customer ${id}`, nick: `C${id}`, account: 10
    }] : [],
    dbSpotifyPlaylist: async id => spotifyPlaylists.get(id) || null,
    dbCustomerRgbColor: async id => rgbColors.get(id) || null,
    dbSetCustomerRgbColor: async (id, color) => {
        if (rgbSaveGate) { rgbSaveStarted(); await rgbSaveGate; }
        rgbColors.set(id, color && color.toLowerCase());
    },
    dbSpotifyPlaylistDetails: async id => ({ playlistId: spotifyPlaylists.get(id) || null,
        preference: spotifyPreferences.get(id) || 'share', updatedAt: null, lastValidatedAt: null }),
    dbSaveSpotifyPlaylist: async (id, playlist, preference) => {
        if (playlist) {
            spotifyPlaylists.set(id, playlist);
            if (preference) spotifyPreferences.set(id, preference);
        } else {
            spotifyPlaylists.delete(id);
            spotifyPreferences.delete(id);
        }
    }
});
mock('../module/tools/spotifyService', {
    status: async () => ({ configured: true, connected: true, expired: false }),
    request: async () => ({ items: [] })
});
mock('../module/logger', {
    clientLogger: { clientRegistered() {}, clientUnregistered() {} },
    errorLogger: { error() {} }
});
const events = require('../routes/router_client_events');
const presence = require('../module/html/messageBoard/presence');
const clientRouter = require('../routes/router_client');
const app = express();
const storedSessions = new Map([
    ['session-one', { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 }],
    ['session-two', { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 }],
    ['session-three', { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 }]
]);
app.locals.sessionStore = { get: (id, callback) => callback(null, storedSessions.get(id)) };
app.use(express.json());
app.use((req, res, next) => {
    req.sessionID = req.get('x-session') || 'session-one';
    req.session = { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 };
    req.sessionStore = app.locals.sessionStore;
    next();
});
app.use('/events', events);
app.use('/presence', presence.router);
app.use('/client', clientRouter);
app.use('/manage/status', require('../routes/router_manage_status'));

test('personal streams announce scheduled session revalidation before closing', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const req = new EventEmitter();
    req.personalClient = { id: 1, name: 'Customer' };
    req.sessionID = 'session-one';
    const res = new EventEmitter();
    res.writeHead = () => {};
    res.write = () => {};
    let ending;
    res.end = data => { ending = data; };
    events.registerPersonal(req, res);
    try {
        t.mock.timers.tick(29999);
        assert.equal(ending, undefined);
        t.mock.timers.tick(1);
        assert.equal(ending, 'retry: 500\nevent: reconnect\ndata: {}\n\n');
    } finally {
        req.emit('close');
    }
});

test('disconnecting one live-events client leaves the others connected', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/events`;
    const controllers = Array.from({ length: 3 }, () => new AbortController());
    try {
        const responses = await Promise.all(controllers.map(controller => fetch(base, { signal: controller.signal })));
        const readers = responses.map(response => response.body.getReader());
        await Promise.all(readers.map(reader => reader.read()));
        assert.equal((await (await fetch(`${base}/status`)).json()).clients, 3);
        const connectedApps = events.getConnectedClients();
        assert.equal(connectedApps.length, 3);
        assert.equal(connectedApps[0].user, 'staff');
        assert.match(connectedApps[0].page, /events/);
        assert.ok(connectedApps[0].connectedAt);
        controllers[0].abort();
        for (let i = 0; i < 100; i++) {
            if ((await (await fetch(`${base}/status`)).json()).clients === 2) break;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal((await (await fetch(`${base}/status`)).json()).clients, 2);
        events.sendEvents('reloadPosts');
        for (const reader of readers.slice(1)) {
            let content = '';
            while (!content.includes('reloadPosts')) {
                const message = await reader.read();
                content += new TextDecoder().decode(message.value);
            }
        }
    } finally {
        controllers.forEach(controller => controller.abort());
        server.close();
    }
});

test('revoked staff cannot receive live events or forum presence', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
        const responses = await Promise.all(['/events', '/presence'].map(route =>
            fetch(base + route, { signal: controller.signal })));
        const readers = responses.map(response => response.body.getReader());
        const readUntil = async (reader, marker) => {
            let content = '';
            while (!content.includes(marker)) {
                const part = await reader.read();
                assert.equal(part.done, false);
                content += new TextDecoder().decode(part.value);
            }
        };
        await Promise.all([readUntil(readers[0], 'event: forum-presence'), readUntil(readers[1], 'data: ')]);
        staffVersion++;
        assert.equal(await events.sendEventTo('revoked-event', () => true), 0);
        presence.setBotTyping('chatbot', true);
        for (const reader of readers) assert.equal((await reader.read()).done, true);
    } finally {
        staffVersion = 0;
        presence.setBotTyping('chatbot', false);
        clearTimeout(timeout);
        controller.abort();
        await new Promise(resolve => server.close(resolve));
    }
});

test('client login and logout maintain the current logged-in user per session', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/client`;
    const post = (path, id, session = 'session-one') => fetch(`${base}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-session': session },
        body: JSON.stringify({ id })
    });
    try {
        assert.equal((await post('userLogin', 99)).status, 404);
        const login = await post('userLogin', 1);
        assert.equal(login.status, 200);
        assert.equal((await login.json()).id, 1);
        assert.equal(clientRouter.getCurrentLogins().length, 1);

        await post('userLogout', 1, 'another-session');
        assert.equal(clientRouter.getCurrentLogins().length, 1);
        await post('userLogout', 1);
        assert.equal(clientRouter.getCurrentLogins().length, 0);

        await post('userLogin', 1);
        await post('userAutoLogout', 1);
        assert.equal(clientRouter.getCurrentLogins().length, 0);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
});

test('kiosk RGB color requires the active customer and a same-origin request', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const post = (route, body, session = 'session-one', source = origin) => fetch(`${origin}/client/${route}`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-session': session, origin: source },
        body: JSON.stringify(body)
    });
    try {
        assert.equal((await post('rgb-color', { customerId: 1, color: '#ffffff' })).status, 401);
        await post('userLogin', { id: 1 });
        await post('userLogin', { id: 2 }, 'session-two');
        assert.equal((await post('rgb-color', { customerId: 2, color: '#ffffff' })).status, 409);
        assert.equal((await post('rgb-color', { customerId: 1, color: '#ffffff' }, 'session-one', 'http://example.test')).status, 403);
        assert.equal((await post('rgb-color', { customerId: 1, color: '#123456' })).status, 200);
        assert.deepEqual(await (await fetch(`${origin}/client/rgb-color`, { headers: { 'x-session': 'session-two' } })).json(), { color: null });
        assert.equal(rgbColors.get(1), '#123456');
    } finally {
        clientRouter.removeCurrentLogin('session-one');
        clientRouter.removeCurrentLogin('session-two');
        rgbColors.clear();
        await new Promise(resolve => server.close(resolve));
    }
});

test('kiosk customer changes wait for an in-flight color save', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const post = (route, body) => fetch(`${origin}/client/${route}`, { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-session': 'session-one', origin }, body: JSON.stringify(body) });
    let release;
    try {
        await post('userLogin', { id: 1 });
        rgbSaveGate = new Promise(resolve => { release = resolve; });
        const started = new Promise(resolve => { rgbSaveStarted = resolve; });
        const saving = post('rgb-color', { customerId: 1, color: '#ff0000' });
        await started;
        let changed = false;
        const switching = post('userLogin', { id: 2 }).then(response => { changed = true; return response; });
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(changed, false);
        release();
        assert.equal((await saving).status, 200);
        assert.equal((await switching).status, 200);
        assert.equal(clientRouter.getCurrentLogins().find(item => item.sessionId === 'session-one').id, 2);
        assert.equal(rgbColors.get(1), '#ff0000');
    } finally {
        if (release) release();
        rgbSaveGate = undefined;
        rgbSaveStarted = undefined;
        clientRouter.removeCurrentLogin('session-one');
        rgbColors.clear();
        await new Promise(resolve => server.close(resolve));
    }
});

test('kiosk Spotify playlists follow the selected customer in each session', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const get = session => fetch(`${origin}/client/spotify-playlist`, { headers: { 'x-session': session } });
    const post = (path, body, session, source = origin) => fetch(`${origin}/client/${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-session': session, origin: source },
        body: JSON.stringify(body)
    });
    try {
        assert.equal((await get('session-one')).status, 401);
        await post('userLogin', { id: 1 }, 'session-one');
        await post('userLogin', { id: 2 }, 'session-two');
        assert.ok(interactionEvents.some(item => item.type === 'kiosk_login' && item.event.customerId === 1));
        const playlist = 'A'.repeat(22);
        assert.equal((await post('spotify-playlist', { playlist, preference: 'takeover', clientId: 2 }, 'session-one')).status, 200);
        assert.equal((await (await get('session-one')).json()).playlistId, playlist);
        assert.equal((await (await get('session-one')).json()).preference, 'takeover');
        assert.equal((await (await get('session-two')).json()).playlistId, null);
        assert.equal((await post('spotify-playlist', { playlist, preference: 'invalid' }, 'session-one')).status, 400);
        assert.equal((await (await get('session-one')).json()).preference, 'takeover');
        assert.equal((await post('spotify-playlist', { playlist: '' }, 'session-one', 'https://other.example')).status, 403);
        assert.equal((await post('spotify-playlist', { playlist: '' }, 'session-one')).status, 200);
        assert.equal((await (await get('session-one')).json()).playlistId, null);
        const beforeLogout = interactionEvents.filter(item => item.type === 'kiosk_logout').length;
        await post('userLogout', { id: 2 }, 'session-one');
        assert.equal(interactionEvents.filter(item => item.type === 'kiosk_logout').length, beforeLogout);
        await post('userLogout', { id: 1 }, 'session-one');
        assert.ok(interactionEvents.some(item => item.type === 'kiosk_logout' && item.event.customerId === 1));
    } finally {
        clientRouter.removeCurrentLogin('session-one');
        clientRouter.removeCurrentLogin('session-two');
        spotifyPlaylists.clear();
        spotifyPreferences.clear();
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
});

test('messages reach selected and all authenticated shop streams, not management or expired sessions', async () => {
        const server = app.listen(0, '127.0.0.1');
        await new Promise(resolve => server.once('listening', resolve));
        const origin = `http://127.0.0.1:${server.address().port}`;
        const controllers = Array.from({ length: 4 }, () => new AbortController());
        const streams = [
            { session: 'session-one', referer: '/app' },
            { session: 'session-two', referer: '/app/', query: '?channel=shop' },
            { session: 'session-three', referer: '/app' },
            { session: 'session-one', referer: '/manage' }
        ];
        const readUntil = async (reader, marker) => {
            let content = '';
            while (!content.includes(marker)) {
                const result = await Promise.race([
                    reader.read(),
                    new Promise((resolve, reject) => {
                        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${marker}`)), 3000);
                        timer.unref();
                    })
                ]);
                assert.equal(result.done, false);
                content += new TextDecoder().decode(result.value);
            }
            return content;
        };
        try {
            const responses = await Promise.all(streams.map((stream, index) => fetch(
                `${origin}/events${stream.query || ''}`, {
                    headers: { 'x-session': stream.session, referer: origin + stream.referer },
                    signal: controllers[index].signal
                }
            )));
            const readers = responses.map(response => response.body.getReader());
            await Promise.all(readers.map(reader => readUntil(reader, 'connected')));
            const recipientsResponse = await fetch(`${origin}/manage/status/message/recipients`);
            const recipients = (await recipientsResponse.json()).recipients;
            assert.equal(recipients.length, 3);
            assert.ok(recipients.every(recipient => recipient.personal === false));
            assert.equal('sessionId' in recipients[0], false);

            const post = (body, requestOrigin = origin) => fetch(`${origin}/manage/status/message`, {
                method: 'POST',
                headers: { origin: requestOrigin, 'content-type': 'application/json' },
                body: JSON.stringify(body)
            });
            const connections = events.getConnectedClients();
            const first = connections.find(client => client.sessionId === 'session-one' && client.shop);
            const selected = await post({ audience: 'selected', ids: [first.id], message: 'selected\nmessage' });
            assert.deepEqual(await selected.json(), { sent: 1 });
            assert.deepEqual(interactionEvents.at(-1), { type: 'manager_broadcast',
                event: { text: 'selected\nmessage', audience: 'selected' } });
            assert.match(await readUntil(readers[0], 'selected\\nmessage'), /"type":"message"/);

            storedSessions.delete('session-three');
            const all = await post({ audience: 'loggedIn', message: 'broadcast' });
            assert.deepEqual(await all.json(), { sent: 2 });
            const triggeredBeforeAutomatic = interactionEvents.length;
            await require('../module/tools/interactionMessages').createMessageSender(app.locals.sessionStore)(
                { destination: 'broadcast', text: 'automatic' });
            assert.equal(interactionEvents.length, triggeredBeforeAutomatic);
            const excludedIds = connections
                .filter(client => client.sessionId === 'session-three' || !client.shop)
                .map(client => client.id);
            const excluded = await post({ audience: 'selected', ids: excludedIds, message: 'excluded' });
            assert.deepEqual(await excluded.json(), { sent: 0 });
            events.sendEvents('test-marker');
            for (const reader of readers.slice(0, 2)) {
                const content = await readUntil(reader, 'test-marker');
                assert.match(content, /"text":"broadcast"/);
                assert.match(content, /"text":"automatic"/);
                assert.doesNotMatch(content, /selected/);
            }
            let expired;
            do {
                expired = await readers[2].read();
                if (!expired.done) assert.doesNotMatch(new TextDecoder().decode(expired.value), /"type":"message"/);
            } while (!expired.done);
            assert.doesNotMatch(await readUntil(readers[3], 'test-marker'), /"type":"message"/);
            assert.equal((await post({ audience: 'loggedIn', message: 'x' }, 'https://other.invalid')).status, 403);
            assert.equal((await post({ audience: 'selected', ids: [], message: 'x' })).status, 400);
            assert.equal((await post({ audience: 'loggedIn', message: 'x'.repeat(2001) })).status, 400);
            storedSessions.delete('session-one');
            storedSessions.delete('session-two');
            await assert.rejects(require('../module/tools/interactionMessages').createMessageSender(app.locals.sessionStore)(
                { destination: 'broadcast', text: 'nobody' }), /No connected displays/);
        } finally {
            storedSessions.set('session-one', { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 });
            storedSessions.set('session-two', { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 });
            storedSessions.set('session-three', { userid: 'staff', userclass: 100, staffUserId: 1, staffSessionVersion: 0 });
            controllers.forEach(controller => controller.abort());
            server.close();
        }
});
