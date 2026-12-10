const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');

const defaults = require('../module/tools/personalSettings').defaults;
const ui = require('../ui/he.json').ui[0];
const posts = [
    { postid: 1, user: 0, post: 'Normal post', img: 0, pin: 0 },
    { postid: 2, user: 77, post: 'https://example.invalid/?token=private', img: 0, pin: 1 }
];
let inserted = 0;
let displayFilter;
const dbPath = require.resolve('../module/database/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    dbPersonalSettings: async () => ({ settings: defaults, sessionVersion: 0 }),
    dbPersonalProfile: async () => ({ sessionVersion: 0, allowedProducts: null }),
    dbPersonalDirectoryEntry: async () => ({ blocked: false }),
    dbPersonalClient: async id => ({ id, name: 'Test' }),
    dbGetAllPosts: async () => posts,
    dbGetPostById: async id => posts.filter(post => post.postid === id),
    dbGetDisplayPosts: async filter => { displayFilter = filter; return []; },
    dbInsertPost: async () => { inserted++; },
    dbDeletePostById: async () => {}
} };
const configPath = require.resolve('../module/tools/botConfigStore');
require.cache[configPath] = { id: configPath, filename: configPath, loaded: true, exports: {
    getBoardSettings: message => ({ ui: message, lang: 'he', chatbotEnabled: false,
        painterEnabled: false, instructions: { enabled: false } })
} };

const app = express();
app.use(express.json());
app.use('/personal', session({ secret: 'test-secret', resave: false, saveUninitialized: false, cookie: { path: '/personal' } }));
app.get('/personal/bootstrap', (req, res) => {
    req.session.personalClientId = 1;
    req.session.personalLastActivity = Date.now();
    res.json({ ok: true });
});
app.use('/personal', require('../routes/router_personal'));
app.use('/kiosk-board', require('../routes/router_messageBoard'));
let server;
let base;
test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('personal forum excludes staff system posts and cannot generate staff login links', async () => {
    const cookie = (await fetch(base + '/personal/bootstrap')).headers.get('set-cookie').split(';')[0];
    const headers = { cookie };
    const html = await (await fetch(base + '/personal/api/board/reloadPosts', { headers })).json();
    assert.match(html, /Normal post/);
    assert.doesNotMatch(html, /token=private/);
    const kioskHtml = await (await fetch(base + '/kiosk-board/reloadPosts')).json();
    assert.match(kioskHtml, /token=private/);
    assert.equal((await fetch(base + '/personal/api/display', { headers })).status, 200);
    assert.equal(displayFilter, true);
    const post = (url, body) => fetch(base + url, {
        method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
    for (const command of [ui.createQrToRemoteApp, ui.createQrToRemoteBoard]) {
        const response = await post('/personal/api/board/insertPost', { post: command });
        assert.equal(response.status, 403);
        assert.equal((await response.json()).error, 'staff_only');
    }
    assert.equal(inserted, 0);
    assert.equal((await post('/personal/api/board/pinPost', { postid: '2' })).status, 404);
    const afterDelete = await (await post('/personal/api/board/deletePost', { postid: '1' })).json();
    assert.doesNotMatch(afterDelete, /token=private/);
    assert.equal((await fetch(base + '/personal/api/board-images/qrCode/test.png', { headers })).status, 404);
    assert.equal((await post('/personal/api/board/insertPost', { post: 'Hello' })).status, 200);
    assert.equal(inserted, 1);
});
