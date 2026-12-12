const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const sessions = require('express-session');
const signature = require('cookie-signature');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { mkdtempSync } = require('node:fs');
const auditPath = require.resolve('../module/tools/auditLog');
const auditDir = mkdtempSync(path.join(os.tmpdir(), 'pub-login-audit-'));
const auditFile = path.join(auditDir, 'audit.jsonl');
const audit = require(auditPath).createAuditLog(auditFile);
require.cache[auditPath].exports = audit;

let store;
const storePath = require.resolve('express-mysql-session');
require.cache[storePath] = {
    id: storePath, filename: storePath, loaded: true,
    exports: () => class extends sessions.MemoryStore {
        constructor() {
            super();
            store = this;
        }
    }
};

let temporaryPasswordValid = true;
let removedTokens = 0;
let failAuthentication = false;
const db = {
    dbInitSchema: async () => {},
    dbRunNextPersonalSchedule: async () => false,
    userLogin: async (user, password) => {
        if (failAuthentication) throw new Error('authentication database unavailable');
        if (user === 'missing') return [0];
        if (password !== 'valid' || (user === 'temporary' && !temporaryPasswordValid)) return [1];
        return [2];
    },
    getUserClassByName: async user => user === 'remote' || user === 'temporary' ? 120 : 50,
    storeSession: async () => 1,
    removeSession: async () => {},
    dbFindToken: async token => token === 'valid-token',
    dbRemoveToken: async () => { removedTokens++; },
    dbDeletePostByUsername: async () => {},
    dbPersonalClient: async id => id === 1 ? { id, name: 'Alice', nick: 'Alice', balance: 0 } : null,
    dbPersonalSettings: async () => ({ settings: require('../module/tools/personalSettings').defaults, sessionVersion: 0 }),
    dbPersonalProfile: async () => ({ sessionVersion: 0, allowedProducts: null }),
    dbPersonalDirectoryEntry: async () => ({ blocked: false }),
    dbPersonalInvite: async () => 1,
    dbConsumePersonalInvite: async () => true,
    dbRememberPersonalRegistration: async () => {},
    dbRegisterPersonalClient: async () => {},
    dbPersonalActivity: async () => {}
};
for (const [modulePath, exports] of [
    ['../module/database/db.js', db],
    ['../module/tools/startupClean.js', {}]
]) {
    const filename = require.resolve(modulePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
process.env.APP_PORT = '0';
process.env.APP_MODE = 'production';
process.env.ACCESS_TOKEN_SECRET = 'login-test-secret';
process.env.SESSION_NAME = 'login-test-session';
process.env.TEMP_BOARD_USER = 'temporary';
process.env.TEMP_BOARD_PASS = 'valid';
process.env.TEMP_MASOF_USER = 'staff';
process.env.TEMP_MASOF_PASS = 'valid';

let server;
const listen = express.application.listen;
express.application.listen = function (...args) {
    server = listen.apply(this, args);
    return server;
};
try {
    require('../app');
} finally {
    express.application.listen = listen;
}

test('login, protected routes, temporary links, and logout use the current valid session', async () => {
    if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (url, options = {}) => fetch(base + url, { redirect: 'manual', ...options });
    const postLogin = body => request('/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
    const redirect = (response, target) => {
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), target);
    };
    const seedSession = async (id, data) => {
        await new Promise((resolve, reject) => store.set(id, { cookie: { maxAge: 60000 }, ...data }, error => error ? reject(error) : resolve()));
        return `${process.env.SESSION_NAME}=${encodeURIComponent('s:' + signature.sign(id, process.env.ACCESS_TOKEN_SECRET))}`;
    };
    try {
        assert.equal((await request('/')).status, 200);
        assert.equal((await request('/login')).status, 200);
        for (const path of ['/manage', '/manage/nested', '/app', '/client/userLogin', '/remoteMboard/', '/events/status', '/js/script_main.js']) {
            redirect(await request(path), '/login');
        }
        redirect(await request('/manage', { headers: { cookie: `${process.env.SESSION_NAME}=invalid` } }), '/login');
        redirect(await request('/login', { method: 'POST' }), '/login');
        for (const [id, data] of Object.entries({
            empty: {},
            language: { lang: 'en' },
            missingUser: { userclass: 0 },
            missingClass: { userid: 'staff' },
            nullClass: { userid: 'staff', userclass: null },
            badClass: { userid: 'staff', userclass: 'invalid' },
            negativeClass: { userid: 'staff', userclass: -1 },
            excessiveClass: { userid: 'staff', userclass: 121 }
        })) {
            const cookie = await seedSession(id, data);
            redirect(await request('/manage/deep', { headers: { cookie } }), '/login');
            assert.equal((await request('/', { headers: { cookie } })).status, 200);
        }
        const numericStringCookie = await seedSession('numeric-class', { userid: 'admin', userclass: '0' });
        assert.equal((await request('/secretadminpanel', { headers: { cookie: numericStringCookie } })).status, 200);
        const restartUnavailable = await request('/secretadminpanel/restart', {
            method: 'POST',
            headers: { cookie: numericStringCookie, origin: base, 'content-type': 'application/json' },
            body: '{}'
        });
        assert.equal(restartUnavailable.status, 503);
        assert.deepEqual(await restartUnavailable.json(), {
            ok: false,
            error: 'Restart is available only when started with npm start under Nodemon'
        });
        redirect(await postLogin({}), '/login');
        redirect(await postLogin({ username: ['staff'], password: 'valid' }), '/login');
        redirect(await postLogin({ username: 'bad!', password: 'valid' }), '/login?message=username%20invalid');
        redirect(await postLogin({ username: 'staff', password: 'bad!' }), '/login?message=password%20invalid');
        redirect(await postLogin({ username: 'missing', password: 'valid' }), '/login?message=username%20invalid');
        redirect(await postLogin({ username: 'staff', password: 'wrong' }), '/login?message=password%20invalid');
        failAuthentication = true;
        assert.equal((await postLogin({ username: 'staff', password: 'valid' })).status, 500);
        failAuthentication = false;

        const login = await postLogin({ username: 'staff', password: 'valid' });
        redirect(login, '/app');
        const cookie = login.headers.get('set-cookie').split(';')[0];
        redirect(await request('/', { headers: { cookie } }), '/app');
        assert.equal((await request('/app', { headers: { cookie } })).status, 200);
        const personalLogin = await request('/personal/api/invite-register', {
            method: 'POST',
            headers: { cookie, origin: base, 'content-type': 'application/json' },
            body: JSON.stringify({ token: 'A'.repeat(43) })
        });
        assert.equal(personalLogin.status, 200);
        const personalCookie = personalLogin.headers.get('set-cookie').split(';')[0];
        const bothCookies = `${cookie}; ${personalCookie}`;
        assert.equal((await request('/personal/api/session', { headers: { cookie: bothCookies } })).status, 200);
        redirect(await request('/manage/personal/settings', { headers: { cookie: personalCookie } }), '/login');
        assert.equal((await request('/manage/personal/settings', { headers: { cookie: bothCookies } })).status, 200);
        assert.equal((await request('/app', { headers: { cookie: bothCookies } })).status, 200);
        assert.equal((await request('/personal/api/logout', {
            method: 'POST',
            headers: { cookie: bothCookies, origin: base, 'content-type': 'application/json' },
            body: '{}'
        })).status, 200);
        assert.equal((await request('/app', { headers: { cookie: bothCookies } })).status, 200);
        assert.deepEqual(await (await request('/personal/api/session', { headers: { cookie: bothCookies } })).json(), { client: null });
        for (const path of ['/events/', '/mboard/presence']) {
            const controller = new AbortController();
            try {
                const response = await request(path, { headers: { cookie }, signal: controller.signal });
                assert.equal(response.status, 200);
                assert.match(response.headers.get('content-type'), /text\/event-stream/);
                const reader = response.body.getReader();
                let frame = '';
                const expected = path === '/events/' ? 'event: forum-presence\n' : 'data: ';
                while (!frame.includes(expected) || !frame.includes('data: ')) {
                    frame += new TextDecoder().decode((await reader.read()).value);
                }
                const state = JSON.parse(frame.match(/^data: (.*)/m)[1]);
                assert.equal(state.painterMode, null);
                if (path === '/events/') {
                    const update = await request('/mboard/presence/typing', {
                        method: 'POST',
                        headers: { cookie, origin: base, 'content-type': 'application/json' },
                        body: JSON.stringify({ token: state.id, typing: true, sequence: 0 })
                    });
                    assert.equal(update.status, 204);
                }
            } finally {
                controller.abort();
            }
        }
        assert.equal((await request('/')).status, 200);
        redirect(await request('/secretadminpanel', { headers: { cookie } }), '/');
        redirect(await request('/logout', { headers: { cookie } }), '/login');
        redirect(await request('/manage', { headers: { cookie } }), '/login');

        const remoteLogin = await postLogin({ username: 'remote', password: 'valid' });
        redirect(remoteLogin, '/remoteMboard/');
        const remoteCookie = remoteLogin.headers.get('set-cookie').split(';')[0];
        redirect(await request('/', { headers: { cookie: remoteCookie } }), '/remoteMboard/');
        redirect(await request('/manage/subpage', { headers: { cookie: remoteCookie } }), '/');
        assert.equal((await request('/remoteMboard/', { headers: { cookie: remoteCookie } })).status, 200);

        for (const path of ['/tempLogin', '/tempLoginToApp']) {
            assert.equal((await request(path)).status, 400);
            assert.equal((await request(path + '?token=invalid')).status, 400);
        }
        temporaryPasswordValid = false;
        redirect(await request('/tempLogin?token=valid-token'), '/login?message=password%20invalid');
        assert.equal(removedTokens, 0);
        temporaryPasswordValid = true;
        redirect(await request('/tempLogin?token=valid-token'), '/remoteMboard/');
        redirect(await request('/tempLoginToApp?token=valid-token'), '/app');
        assert.equal(removedTokens, 2);
        process.env.TEMP_BOARD_PASS = '';
        redirect(await request('/tempLogin?token=valid-token'), '/login');
        assert.equal(removedTokens, 2);
        const { entries } = await audit.list();
        assert.ok(entries.some(entry => entry.action === '/secretadminpanel/restart' && entry.status === 503 && entry.actor.staff === 'admin'));
        assert.ok(entries.some(entry => entry.action === '/login' && entry.outcome === 'authenticated' && entry.actor.staff === 'staff'));
        assert.ok(entries.some(entry => entry.action === '/login' && entry.outcome === 'denied'));
        assert.ok(entries.some(entry => entry.action === '/personal/api/invite-register' && entry.actor && entry.actor.customerId === 1));
        assert.ok(entries.some(entry => entry.action === '/logout' && entry.actor.staff === 'staff'));
        assert.doesNotMatch(await fs.readFile(auditFile, 'utf8'), /valid-token|password/);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        await audit.list();
        await fs.rm(auditFile, { force: true });
        await fs.rmdir(auditDir);
    }
});
