const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');
const path = require('node:path');

const clients = [
    { id: 1, name: 'Alice', nick: 'Ali', balance: 12 },
    { id: 2, name: 'Bob', nick: 'Bob', balance: 4 }
];
const defaults = require('../module/tools/personalSettings').defaults;
let settings = { ...defaults };
let globalVersion = 0;
const userVersions = new Map();
const policies = new Map();
const invitations = new Map();
const blocked = new Set();
const registrations = new Set();
const activities = new Set();
let placed;
let interactionEvent;
const interactionEvents = [];
let failure;
let failRegistration = false;
let messageQuery;
let unreadMessages = [];
let failDismiss = false;
let accountAccess;
let boardPost;
let shopConfig = { theme: 'default', backgroundMode: 'none' };
const spotifyLists = new Map();
const spotifyPreferences = new Map();
const rgbColors = new Map();
let spotifyAvailable = true;
const interactionsPath = require.resolve('../module/hardware/interactions');
require.cache[interactionsPath] = { id: interactionsPath, filename: interactionsPath, loaded: true,
    exports: { triggerOrder: async event => { interactionEvent = event; },
        triggerEvent: async (type, event) => { interactionEvents.push({ type, event }); } } };
const spotifyServicePath = require.resolve('../module/tools/spotifyService');
require.cache[spotifyServicePath] = { id: spotifyServicePath, filename: spotifyServicePath, loaded: true,
    exports: {
        status: async () => ({ configured: true, connected: true, expired: false }),
        request: async () => {
            if (!spotifyAvailable) throw Object.assign(new Error('unavailable'), { status: 404 });
            return { items: [] };
        }
    } };
const uiConfigPath = require.resolve('../module/tools/uiConfigStore');
require.cache[uiConfigPath] = { id: uiConfigPath, filename: uiConfigPath, loaded: true,
    exports: { getConfig: () => shopConfig } };
const boardRouterPath = require.resolve('../routes/router_messageBoard');
const fakeBoard = express.Router();
fakeBoard.get('/openBoard', (req, res) => res.send('<div>Board</div>'));
fakeBoard.post('/insertPost', (req, res) => { boardPost = req.body; res.json('ok'); });
fakeBoard.post('/pinPost', (req, res) => res.json(req.body));
fakeBoard.post('/insertImage', (req, res) => res.json({ ok: true }));
fakeBoard.use('/presence', require('../module/html/messageBoard/presence').router);
require.cache[boardRouterPath] = { id: boardRouterPath, filename: boardRouterPath, loaded: true, exports: fakeBoard };
const dbPath = require.resolve('../module/database/db');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbPersonalSettings: async () => ({ settings, sessionVersion: globalVersion }),
        dbGetActiveSessions: async () => [],
        dbPersonalProfile: async id => ({ sessionVersion: userVersions.get(id) || 0, allowedProducts: policies.get(id) ?? null }),
        dbPersonalDirectoryEntry: async id => ({ blocked: blocked.has(id) }),
        dbRememberPersonalRegistration: async id => { registrations.add(id); },
        dbRegisterPersonalClient: async client => {
            if (failRegistration) throw new Error('registration storage failed');
            const firstRegistration = !registrations.has(client.id);
            registrations.add(client.id); activities.add(client.id);
            return { firstRegistration };
        },
        dbPersonalActivity: async id => { activities.add(id); },
        dbPersonalMessages: async (id, before) => { messageQuery = [id, before]; return []; },
        dbPersonalUnreadMessages: async id => unreadMessages.filter(message => message.clientId === id).slice(0, 100),
        dbDismissPersonalMessage: async (id, messageId) => {
            if (failDismiss) throw new Error('dismiss failed');
            unreadMessages = unreadMessages.filter(message => message.clientId !== id || message.id !== messageId);
        },
        dbGetDisplayPosts: async () => [{ postid: 5, post: 'Pinned notice', display_priority: 1 }],
        dbPersonalInvite: async hash => invitations.get(hash) || null,
        dbCreatePersonalInvite: async (id, hash) => { invitations.set(hash, id); },
        dbConsumePersonalInvite: async (hash, id) => {
            if (invitations.get(hash) !== id) return false;
            invitations.delete(hash);
            return true;
        },
        dbPersonalSearchClients: async query => clients.filter(person => person.name.toLowerCase().includes(query.toLowerCase())),
        dbPersonalClient: async id => clients.find(person => person.id === id) || null,
        dbSpotifyPlaylist: async id => spotifyLists.get(id) || null,
        dbCustomerRgbColor: async id => rgbColors.get(id) || null,
        dbSetCustomerRgbColor: async (id, color) => { rgbColors.set(id, color && color.toLowerCase()); },
        dbSpotifyPlaylistDetails: async id => ({ playlistId: spotifyLists.get(id) || null,
            preference: spotifyPreferences.get(id) || 'share', updatedAt: null, lastValidatedAt: null }),
        dbSaveSpotifyPlaylist: async (id, playlist, preference) => {
            if (playlist) {
                spotifyLists.set(id, playlist);
                if (preference) spotifyPreferences.set(id, preference);
            } else {
                spotifyLists.delete(id);
                spotifyPreferences.delete(id);
            }
        },
        dbGetClientDetailsById: async id => [{ account: id * 10 }],
        dbGetClientInfoById: async id => { accountAccess = id; return [{ orderid: 44, sign: 0, sum: 7, info: 'Tea', formatted_date: '2026-01-01' }]; },
        dbPersonalNickConflict: async (id, nick) => nick === 'taken',
        dbChangeNickById: async (nick, id) => { accountAccess = [id, nick]; },
        dbDeletePersonalLastOrder: async (...args) => { accountAccess = args; if (failure) throw Object.assign(new Error(failure), { code: failure }); },
        dbGetPostById: async id => id === 7 ? [{ postid: 7 }] : [],
        dbGetProducts: async () => [{ itemid: 5, itemname: 'Tea', price: 7, itemimgpath: 'missing.png' }],
        dbPlacePersonalOrder: async (...args) => {
            placed = args;
            if (failure) throw Object.assign(new Error(failure), { code: failure });
            await args[5](44, 2);
            return { orderId: '44', total: 14 };
        }
    }
};

const app = express();
const store = new session.MemoryStore();
app.locals.sessionStore = store;
app.set('views', path.join(__dirname, '../views'));
app.use(express.json());
app.use('/personal', session({
    name: 'pub.personal.sid', secret: 'test-secret', resave: false, saveUninitialized: false, store,
    cookie: { path: '/personal', httpOnly: true, sameSite: 'lax' }
}), require('../routes/router_personal'));
app.use('/test-manager', (req, res, next) => {
    req.session = { userid: 'manager', userclass: 50 };
    next();
}, require('../routes/router_personal_manage'));
app.use('/test-status', require('../routes/router_manage_status'));
app.use('/client', require('../module/session/sessionClass')(100), (req, res) => res.sendStatus(200));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

function post(url, body, cookie, origin = base) {
    return fetch(base + url, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body), redirect: 'manual'
    });
}

function register(id, cookie) {
    const token = require('node:crypto').randomBytes(32).toString('base64url');
    invitations.set(require('node:crypto').createHash('sha256').update(token).digest('hex'), id);
    return post('/personal/api/invite-register', { token }, cookie);
}

test('personal RGB color is scoped to the session and rejects stale customers and cross-origin saves', async () => {
    const first = await register(1);
    const firstCookie = first.headers.get('set-cookie').split(';')[0];
    const second = await register(2);
    const secondCookie = second.headers.get('set-cookie').split(';')[0];
    assert.equal((await post('/personal/api/rgb-color', { customerId: 2, color: '#ff0000' }, firstCookie)).status, 409);
    assert.equal((await post('/personal/api/rgb-color', { customerId: 1, color: '#ff0000' }, firstCookie, 'http://example.test')).status, 403);
    assert.equal((await post('/personal/api/rgb-color', { customerId: 1, color: 'red' }, firstCookie)).status, 400);
    assert.equal((await post('/personal/api/rgb-color', { customerId: 1, color: '#FF0000' }, firstCookie)).status, 200);
    assert.deepEqual(await (await fetch(base + '/personal/api/rgb-color', { headers: { cookie: firstCookie } })).json(), { color: '#ff0000' });
    assert.deepEqual(await (await fetch(base + '/personal/api/rgb-color', { headers: { cookie: secondCookie } })).json(), { color: null });
    assert.equal((await post('/personal/api/rgb-color', { customerId: 1, color: null }, firstCookie)).status, 200);
    rgbColors.clear();
});

test('Spotify playlists are scoped to the signed-in customer and validated before saving', async () => {
    const registration = await register(1);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    const playlist = 'A'.repeat(22);
    assert.equal((await post('/personal/api/spotify-playlist', { playlist, preference: 'takeover', clientId: 2 }, cookie)).status, 200);
    assert.equal(spotifyLists.get(1), playlist);
    assert.equal(spotifyLists.has(2), false);
    const saved = await fetch(base + '/personal/api/spotify-playlist', { headers: { cookie } });
    const savedDetails = await saved.json();
    assert.equal(savedDetails.playlistId, playlist);
    assert.equal(savedDetails.preference, 'takeover');
    assert.equal((await post('/personal/api/spotify-playlist', { playlist, preference: 'invalid' }, cookie)).status, 400);
    assert.equal(spotifyPreferences.get(1), 'takeover');
    spotifyAvailable = false;
    try {
        assert.equal((await post('/personal/api/spotify-playlist', { playlist: 'B'.repeat(22) }, cookie)).status, 409);
        assert.equal(spotifyLists.get(1), playlist);
    } finally { spotifyAvailable = true; }
    assert.equal((await post('/personal/api/spotify-playlist', { playlist: '' }, cookie)).status, 200);
    assert.equal(spotifyLists.has(1), false);
    assert.equal((await post('/personal/api/spotify-playlist', { playlist }, cookie, 'https://other.example')).status, 403);
});

test('first personal registration triggers once per customer', async () => {
    registrations.delete(2);
    interactionEvents.length = 0;
    assert.equal((await register(2)).status, 200);
    assert.equal((await register(2)).status, 200);
    assert.deepEqual(interactionEvents.filter(item => item.type === 'first_registration'),
        [{ type: 'first_registration', event: { customerId: 2 } }]);
});

const bgFixtures = ['zz-personal-a.png', 'zz-personal-b.png'].map(n => require('node:path').join(__dirname, '..', 'public', 'img', 'library', n));

test('personal appearance follows the configured theme and only serves selected safe backgrounds', async () => {
    shopConfig = {
        theme: 'dark-night', backgroundMode: 'static', backgroundImage: 'img/library/zz-personal-a.png',
        backgroundImageOpacity: 0.4, backgroundPattern: 'dots', backgroundRandomEnabled: true,
        themeOverrides: {
            'dark-night': require('../public/js/theme-presets').defaults('dark-night'),
            candy: require('../public/js/theme-presets').defaults('candy')
        },
        backgroundRandomIntervalMin: 5, backgroundRandomPool: [
            'img/library/zz-personal-b.png', 'img/qrCode/17165331468788eaaa9c02fd04e21.png', 'img/missing.png'
        ]
    };
    for (const f of bgFixtures) require('node:fs').writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
    try {
        const appearance = (await (await fetch(base + '/personal/api/config')).json()).appearance;
        assert.equal(appearance.theme, 'dark-night');
        assert.deepEqual(appearance.themeOverrides, { 'dark-night': shopConfig.themeOverrides['dark-night'] });
        assert.equal((await fetch(base + '/personal/shared/theme-presets.js')).status, 200);
        assert.equal(appearance.backgroundMode, 'static');
        assert.match(appearance.backgroundImage, /^personal\/background\/current\/[a-f0-9]{16}$/);
        assert.equal(appearance.backgroundImageOpacity, 0.4);
        assert.equal(appearance.backgroundPattern, 'dots');
        assert.equal(appearance.backgroundRandomPool.length, 1);
        assert.match(appearance.backgroundRandomPool[0], /^personal\/background\/pool-0\/[a-f0-9]{16}$/);
        assert.equal((await fetch(base + '/' + appearance.backgroundImage)).status, 200);
        assert.equal((await fetch(base + '/' + appearance.backgroundRandomPool[0])).status, 200);
        assert.equal((await fetch(base + '/personal/background/pool-1/0000000000000000')).status, 404);
        assert.equal((await fetch(base + '/personal/background/pool-2/0000000000000000')).status, 404);
        const theme = await fetch(base + '/personal/theme/dark-night.css');
        assert.equal(theme.status, 200);
        assert.doesNotMatch(await theme.text(), /\/img\//);
        assert.equal((await fetch(base + '/personal/theme/aurora.css')).status, 404);
        assert.equal((await fetch(base + '/personal/board-icon/pin')).status, 200);
        assert.equal((await fetch(base + '/personal/board-icon/other')).status, 404);
        shopConfig.backgroundImage = 'img/qrCode/17165331468788eaaa9c02fd04e21.png';
        assert.equal((await fetch(base + '/' + appearance.backgroundImage)).status, 404);
    } finally {
        for (const f of bgFixtures) require('node:fs').rmSync(f, { force: true });
        shopConfig = { theme: 'default', backgroundMode: 'none' };
    }
});

test('registration text is exposed in both languages and defaults to empty', async () => {
    const blank = await (await fetch(base + '/personal/api/config')).json();
    for (const key of ['welcomeHeadingHe', 'welcomeHeadingEn', 'welcomeTitleHe', 'welcomeTitleEn', 'welcomeHe', 'welcomeEn']) {
        assert.equal(blank[key], '');
    }
    settings = { ...defaults, welcomeHeadingHe: 'שלום', welcomeTitleEn: 'Welcome', welcomeHe: 'Introduction' };
    try {
        const config = await (await fetch(base + '/personal/api/config')).json();
        assert.equal(config.welcomeHeadingHe, 'שלום');
        assert.equal(config.welcomeTitleEn, 'Welcome');
        assert.equal(config.welcomeHe, 'Introduction');
    } finally { settings = { ...defaults }; }
});

test('personal registration binds orders to the selected existing customer without staff access', async () => {
    const manifest = await (await fetch(base + '/personal/manifest.webmanifest')).json();
    assert.equal(manifest.start_url, '/personal/');
    assert.equal(manifest.scope, '/personal/');
    const page = await fetch(base + '/personal/');
    assert.equal(page.status, 200);
    const html = await page.text();
    const menu = html.split('<nav class="sideMenu"')[1].split('</nav>')[0];
    assert.deepEqual([...menu.matchAll(/<button id="([^"]+)"/g)].map(match => match[1]),
        ['closeSideMenu', 'language', 'install', 'logout']);
    assert.match(menu, /id="closeSideMenu" class="closeSideMenu"[^>]*aria-label="[^"]+">&#10233;<\/button>/);
    assert.doesNotMatch(html, /id="favoritesToggle"/);
    assert.match(html, /href="\/css\/style\.css"/);
    assert.match(html, /href="\/css\/shop\.css"/);
    assert.match(html, /name="mobile-web-app-capable" content="yes"/);
    assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
    const anonymousSession = await fetch(base + '/personal/api/session');
    assert.equal(anonymousSession.status, 200);
    assert.equal(anonymousSession.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await anonymousSession.json(), { client: null });
    const publicConfig = await (await fetch(base + '/personal/api/config')).json();
    assert.equal(publicConfig.useCustomColors, false);
    assert.equal((await fetch(base + '/personal/api/products')).status, 401);
    assert.equal((await fetch(base + '/personal/api/display')).status, 401);
    assert.equal((await post('/personal/api/register', { id: 99 })).status, 401);
    assert.equal((await post('/personal/api/register', { id: 1 }, null, 'https://other.example')).status, 403);
    assert.equal((await fetch(base + '/personal/api/search?q=Al')).status, 401);
    const registration = await register(1);
    assert.equal(registration.status, 200);
    assert.ok(registrations.has(1));
    assert.ok(activities.has(1));
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    assert.match(registration.headers.get('set-cookie'), /HttpOnly/i);
    assert.equal((await register(2, cookie)).status, 409);
    const sessionResponse = await fetch(base + '/personal/api/session', { headers: { cookie } });
    assert.equal((await sessionResponse.json()).client.id, 1);
    assert.equal((await (await fetch(base + '/personal/api/display', { headers: { cookie } })).json())[0].post, 'Pinned notice');
    assert.equal(sessionResponse.headers.get('cache-control'), 'no-store');
    const staffRoute = await fetch(base + '/client', { headers: { cookie }, redirect: 'manual' });
    assert.equal(staffRoute.status, 302);
    assert.equal(staffRoute.headers.get('location'), '/login');
    const products = await (await fetch(base + '/personal/api/products', { headers: { cookie } })).json();
    assert.deepEqual(products, [{ id: 5, name: 'Tea', price: 7, image: null }]);
    const order = {
        requestId: 'b4962385-39a8-457b-9883-723d3b624149', userId: 2,
        items: [{ id: 5, quantity: 2, expectedPrice: 7 }], expectedTotal: 14
    };
    const response = await post('/personal/api/order', order, cookie);
    assert.deepEqual(await response.json(), { orderId: '44', total: 14 });
    assert.equal(placed[0], 1);
    assert.equal(placed[1], order.requestId);
    assert.deepEqual(placed[3], order.items);
    assert.deepEqual(interactionEvent, { orderId: 44, orderCount: 2, total: 14, customerId: 1, productIds: [5],
        sessionId: interactionEvent.sessionId });
    assert.ok(interactionEvent.sessionId);
    assert.equal((await post('/personal/api/order', { ...order, items: [{ id: 5, quantity: -1 }] }, cookie)).status, 400);
    assert.equal((await post('/personal/api/order', { ...order, items: [order.items[0], order.items[0]] }, cookie)).status, 400);
    failure = 'ORDER_CHANGED';
    const changed = await post('/personal/api/order', order, cookie);
    assert.equal(changed.status, 409);
    assert.equal((await changed.json()).error, 'order_changed');
    failure = undefined;
    assert.equal((await post('/personal/api/logout', {}, cookie)).status, 200);
    assert.deepEqual(await (await fetch(base + '/personal/api/session', { headers: { cookie } })).json(), { client: null });
    assert.equal((await fetch(base + '/personal/api/products', { headers: { cookie } })).status, 401);
});

test('blocked customers cannot register or continue using an existing session', async () => {
    const registration = await register(1);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    blocked.add(1);
    try {
        const rejected = await register(1);
        assert.equal(rejected.status, 403);
        assert.equal((await rejected.json()).error, 'personal_blocked');
        const sessionResponse = await fetch(base + '/personal/api/session', { headers: { cookie } });
        assert.equal(sessionResponse.status, 403);
        assert.equal((await sessionResponse.json()).error, 'personal_blocked');
        assert.deepEqual(await (await fetch(base + '/personal/api/session', { headers: { cookie } })).json(), { client: null });
    } finally {
        blocked.clear();
    }
});

test('visible-app polling records presence without extending inactivity', async () => {
    const response = await register(1);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    const signed = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
    const id = require('cookie-signature').unsign(signed.slice(2), 'test-secret');
    const getSession = () => new Promise((resolve, reject) => store.get(id, (error, value) => error ? reject(error) : resolve(value)));
    const before = await getSession();
    assert.equal((await fetch(base + '/personal/api/messages', { headers: { cookie } })).status, 200);
    assert.equal((await fetch(base + '/personal/api/messages/unread', { headers: { cookie } })).status, 200);
    assert.equal((await fetch(base + '/personal/api/products?live=1', { headers: { cookie } })).status, 200);
    const controller = new AbortController();
    const stream = await fetch(base + '/personal/api/events', { headers: { cookie }, signal: controller.signal });
    await stream.body.getReader().read();
    controller.abort();
    const after = await getSession();
    assert.equal(after.personalLastActivity, before.personalLastActivity);
    assert.ok(after.personalPresenceAt >= before.personalPresenceAt);
});

test('personal live events deliver safe shared updates and targeted product policy changes', async () => {
    assert.equal((await fetch(base + '/personal/api/events')).status, 401);
    const cookies = [];
    for (const id of [1, 2]) {
        const registration = await register(id);
        cookies.push(registration.headers.get('set-cookie').split(';')[0]);
    }
    const controllers = [new AbortController(), new AbortController()];
    const readUntil = async (reader, marker) => {
        let content = '';
        while (!content.includes(marker)) {
            const result = await Promise.race([
                reader.read(),
                new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('Timed out waiting for event')), 3000);
                    timer.unref();
                })
            ]);
            assert.equal(result.done, false);
            content += new TextDecoder().decode(result.value);
        }
        return content;
    };
    try {
        const streams = await Promise.all(cookies.map((cookie, index) => fetch(base + '/personal/api/events', {
            headers: { cookie }, signal: controllers[index].signal
        })));
        assert.ok(streams.every(response => response.status === 200 && response.headers.get('content-type').includes('text/event-stream')));
        const readers = streams.map(response => response.body.getReader());
        await Promise.all(readers.map(reader => readUntil(reader, 'connected')));
        const events = require('../routes/router_client_events');
        events.sendEvents('reloadItems');
        await Promise.all(readers.map(reader => readUntil(reader, 'reloadItems')));
        events.sendPersonalEvent('reloadItems', 1);
        events.sendEvents('staff-only-message');
        events.sendEvents('uiConfig');
        const [first, second] = await Promise.all(readers.map(reader => readUntil(reader, 'uiConfig')));
        assert.match(first, /reloadItems/);
        assert.doesNotMatch(second, /reloadItems/);
        assert.doesNotMatch(first + second, /staff-only-message/);
        blocked.add(1);
        assert.equal((await fetch(base + '/personal/api/events', { headers: { cookie: cookies[0] } })).status, 403);
    } finally {
        blocked.clear();
        controllers.forEach(controller => controller.abort());
    }
});

test('personal terminals are targetable only while their personal sessions remain valid', async () => {
    const cookie1 = (await register(1)).headers.get('set-cookie').split(';')[0];
    const cookie2 = (await register(2)).headers.get('set-cookie').split(';')[0];
    const controllers = [new AbortController(), new AbortController()];
    const events = require('../routes/router_client_events');
    const readUntil = async (reader, marker) => {
        let content = '';
        while (!content.includes(marker)) {
            const result = await Promise.race([
                reader.read(),
                new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('Timed out waiting for event')), 3000);
                    timer.unref();
                })
            ]);
            assert.equal(result.done, false);
            content += new TextDecoder().decode(result.value);
        }
        return content;
    };
    try {
        const responses = await Promise.all([cookie1, cookie2].map((cookie, index) =>
            fetch(base + '/personal/api/events', { headers: { cookie }, signal: controllers[index].signal })));
        const readers = responses.map(response => response.body.getReader());
        await Promise.all(readers.map(reader => readUntil(reader, 'connected')));
        const recipients = (await (await fetch(base + '/test-status/message/recipients')).json()).recipients;
        assert.equal(recipients.length, 2);
        assert.ok(recipients.every(recipient => recipient.personal === true));
        assert.equal(recipients.some(recipient => 'sessionId' in recipient || 'customerId' in recipient), false);
        const activity = await (await fetch(base + '/test-status/current')).json();
        assert.equal(activity.apps.filter(app => app.personal && app.page === '/personal/').length, 2);
        assert.ok(activity.apps.every(app => !('sessionId' in app) && !('customerId' in app)));
        const alice = recipients.find(recipient => recipient.customer === 'Ali');
        const selected = await post('/test-status/message', { audience: 'selected', ids: [alice.id], message: 'private broadcast' });
        assert.deepEqual(await selected.json(), { sent: 1 });
        assert.match(await readUntil(readers[0], 'private broadcast'), /"type":"message"/);
        blocked.add(2);
        const all = await post('/test-status/message', { audience: 'loggedIn', message: 'valid only' });
        assert.deepEqual(await all.json(), { sent: 1 });
        events.sendPersonalEvent('uiConfig');
        assert.match(await readUntil(readers[0], 'uiConfig'), /valid only/);
        assert.doesNotMatch(await readUntil(readers[1], 'uiConfig'), /"type":"message"/);
        blocked.delete(2);
        userVersions.set(2, 1);
        const revoked = await post('/test-status/message', { audience: 'loggedIn', message: 'not revoked' });
        assert.deepEqual(await revoked.json(), { sent: 1 });
        controllers[0].abort();
        for (let i = 0; i < 100 && events.getConnectedClients().some(client => client.id === alice.id); i++) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal(events.getConnectedClients().some(client => client.id === alice.id), false);
    } finally {
        blocked.clear();
        userVersions.delete(2);
        controllers.forEach(controller => controller.abort());
    }
});

test('personal message dismissal is account scoped, idempotent and reports storage errors', async () => {
    const cookie1 = (await register(1)).headers.get('set-cookie').split(';')[0];
    const cookie2 = (await register(2)).headers.get('set-cookie').split(';')[0];
    unreadMessages = [{ id: 1, clientId: 1, message: 'First' }, { id: 2, clientId: 2, message: 'Second' }];
    try {
        assert.equal((await fetch(base + '/personal/api/messages/unread')).status, 401);
        assert.equal((await (await fetch(base + '/personal/api/messages/unread', { headers: { cookie: cookie1 } })).json()).length, 1);
        assert.equal((await post('/personal/api/messages/2/dismiss', {}, cookie1)).status, 200);
        assert.equal(unreadMessages.length, 2);
        failDismiss = true;
        assert.equal((await post('/personal/api/messages/1/dismiss', {}, cookie1)).status, 500);
        assert.equal(unreadMessages.length, 2);
        failDismiss = false;
        assert.equal((await post('/personal/api/messages/1/dismiss', {}, cookie1)).status, 200);
        assert.equal((await post('/personal/api/messages/1/dismiss', {}, cookie1)).status, 200);
        assert.equal((await (await fetch(base + '/personal/api/messages/unread', { headers: { cookie: cookie2 } })).json()).length, 1);
        assert.equal((await post('/personal/api/messages/0/dismiss', {}, cookie1)).status, 400);
    } finally {
        unreadMessages = [];
        failDismiss = false;
    }
});

test('message history validates cursors and always uses the session customer', async () => {
    const registration = await register(1);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base + '/personal/api/messages?before=42', { headers: { cookie } })).status, 200);
    assert.deepEqual(messageQuery, [1, 42]);
    assert.equal((await fetch(base + '/personal/api/messages?before=-1', { headers: { cookie } })).status, 400);
});

test('personal account actions use the session customer and reject stale deletions', async () => {
    assert.equal((await fetch(base + '/personal/api/account')).status, 401);
    const registration = await register(1);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    const account = await (await fetch(base + '/personal/api/account?id=2', { headers: { cookie } })).json();
    assert.equal(account.account, 10);
    assert.equal(account.orders[0].id, 44);
    assert.equal(accountAccess, 1);
    assert.equal((await post('/personal/api/nickname', { nick: 'taken', id: 2 }, cookie)).status, 409);
    assert.equal((await post('/personal/api/nickname', { nick: ' New ', id: 2 }, cookie)).status, 200);
    assert.deepEqual(accountAccess, [1, 'New']);
    assert.equal((await post('/personal/api/delete-last-order', { orderId: 44, clientId: 2 }, cookie)).status, 200);
    assert.deepEqual(accountAccess, [1, 44, 0, 0]);
    failure = 'ORDER_CHANGED';
    try {
        assert.equal((await post('/personal/api/delete-last-order', { orderId: 44 }, cookie)).status, 409);
    } finally { failure = undefined; }
});

test('personal board requires a valid session and same-origin writes', async () => {
    assert.equal((await fetch(base + '/personal/api/board/openBoard')).status, 401);
    const registration = await register(1);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base + '/personal/api/board/openBoard', { headers: { cookie } })).status, 200);
    assert.equal((await post('/personal/api/board/insertPost', { post: 'hello' }, cookie, 'https://other.example')).status, 403);
    assert.equal((await post('/personal/api/board/insertPost/', { post: '', user: 77 }, cookie)).status, 400);
    assert.equal((await post('/personal/api/board/insertPost/', { post: 'hello', user: 77 }, cookie)).status, 200);
    assert.deepEqual(boardPost, { post: 'hello' });
    assert.equal((await post('/personal/api/board/pinPost/', { postid: '8' }, cookie)).status, 404);
    assert.equal((await post('/personal/api/board/pinPost/', { postid: '7' }, cookie)).status, 200);
    const form = new FormData();
    form.append('post', 'fixture');
    assert.equal((await fetch(base + '/personal/api/board/insertImage', {
        method: 'POST', headers: { cookie, origin: 'https://other.example' }, body: form
    })).status, 403);
    assert.equal((await fetch(base + '/personal/api/board/insertImage', {
        method: 'POST', headers: { cookie, origin: base }, body: form
    })).status, 200);
    const controller = new AbortController();
    const presence = await fetch(base + '/personal/api/board/presence', { headers: { cookie }, signal: controller.signal });
    assert.equal(presence.status, 200);
    const { value } = await presence.body.getReader().read();
    assert.match(new TextDecoder().decode(value), /data:.*"id"/);
    controller.abort();
    blocked.add(1);
    try { assert.equal((await fetch(base + '/personal/api/board/openBoard', { headers: { cookie } })).status, 403); }
    finally { blocked.clear(); }
});

test('removed customers lose access to personal endpoints', async () => {
    const registration = await register(2);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    const removed = clients.pop();
    try {
        assert.equal((await fetch(base + '/personal/api/products', { headers: { cookie } })).status, 401);
        assert.deepEqual(await (await fetch(base + '/personal/api/session', { headers: { cookie } })).json(), { client: null });
    } finally {
        clients.push(removed);
    }
});

test('only valid single-use invitations permit registration', async () => {
    const crypto = require('node:crypto');
    const token = crypto.randomBytes(32).toString('base64url');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    invitations.set(hash, 1);
    try {
        assert.equal((await post('/personal/api/register', { id: 1 })).status, 401);
        assert.equal((await fetch(base + '/personal/api/search?q=Al')).status, 401);
        assert.equal((await post('/personal/api/invite-register', {})).status, 400);
        assert.equal((await post('/personal/api/invite-register', { token: 'A'.repeat(43) })).status, 404);
        assert.equal((await post('/personal/api/invite-register', { token }, null, 'https://other.example')).status, 403);
        assert.deepEqual(await (await post('/personal/api/invite-preview', { token })).json(), { name: 'Alice' });
        blocked.add(1);
        assert.equal((await post('/personal/api/invite-register', { token })).status, 403);
        blocked.delete(1);
        const registered = await post('/personal/api/invite-register', { token, id: 2 });
        assert.equal(registered.status, 200);
        const cookie = registered.headers.get('set-cookie').split(';')[0];
        assert.equal((await (await fetch(base + '/personal/api/session', { headers: { cookie } })).json()).client.id, 1);
        assert.equal((await post('/personal/api/invite-register', { token })).status, 404);
        assert.equal((await post('/personal/api/invite-preview', { token })).status, 404);
    } finally {
        blocked.delete(1);
        settings = { ...defaults };
    }
});

test('a manager-created link signs in only its selected customer', async () => {
    const response = await post('/test-manager/invite', { clientId: 2, hours: 2 });
    assert.equal(response.status, 200);
    const { token } = await response.json();
    assert.deepEqual(await (await post('/personal/api/invite-preview', { token })).json(), { name: 'Bob' });
    const login = await post('/personal/api/invite-register', { token, id: 1 });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).client.id, 2);
    assert.equal((await post('/personal/api/invite-register', { token })).status, 404);
});

test('a registration storage failure removes the saved session', async () => {
    const sessions = () => new Promise((resolve, reject) => store.all((error, records) =>
        error ? reject(error) : resolve(Object.keys(records))));
    const before = await sessions();
    failRegistration = true;
    try {
        assert.equal((await register(1)).status, 500);
        assert.deepEqual((await sessions()).sort(), before.sort());
    } finally { failRegistration = false; }
});

test('individual and global revocation invalidate personal sessions; restrictions filter products', async () => {
    let response = await register(1);
    let cookie = response.headers.get('set-cookie').split(';')[0];
    policies.set(1, []);
    assert.deepEqual(await (await fetch(base + '/personal/api/products', { headers: { cookie } })).json(), []);
    userVersions.set(1, 1);
    assert.equal((await fetch(base + '/personal/api/session', { headers: { cookie } })).status, 401);
    response = await register(1);
    cookie = response.headers.get('set-cookie').split(';')[0];
    globalVersion++;
    assert.equal((await fetch(base + '/personal/api/session', { headers: { cookie } })).status, 401);
    policies.clear();
    userVersions.clear();
    globalVersion = 0;
});

test('disabling personal mode blocks registration and sessions but exposes status', async () => {
    settings = { ...defaults, enabled: false };
    try {
        assert.equal((await (await fetch(base + '/personal/api/config')).json()).enabled, false);
        assert.equal((await register(1)).status, 503);
        assert.equal((await fetch(base + '/personal/api/session')).status, 503);
    } finally {
        settings = { ...defaults };
    }
});

test('configured inactivity expires sessions even if the cookie still exists', async () => {
    settings = { ...defaults, sessionDays: 1 };
    try {
        const response = await register(1);
        const cookie = response.headers.get('set-cookie').split(';')[0];
        const signed = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
        const id = require('cookie-signature').unsign(signed.slice(2), 'test-secret');
        const record = await new Promise((resolve, reject) => store.get(id, (error, value) => error ? reject(error) : resolve(value)));
        record.personalLastActivity = Date.now() - 86400001;
        await new Promise((resolve, reject) => store.set(id, record, error => error ? reject(error) : resolve()));
        assert.equal((await fetch(base + '/personal/api/session', { headers: { cookie } })).status, 401);
    } finally {
        settings = { ...defaults };
    }
});
