const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const sessions = require('express-session');
const signature = require('cookie-signature');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcrypt');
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

let failAuthentication = false;
let failSessionLookup = false;
let revokeDuringLogin = false;
const users = new Map([
    [1, { userId: 1, user: 'admin', class: 0, session_version: 0, password: 'valid' }],
    [2, { userId: 2, user: 'staff', class: 50, session_version: 0, password: 'valid' }],
    [3, { userId: 3, user: 'remote', class: 120, session_version: 0, password: 'valid' }]
]);
const db = {
    dbInitSchema: async () => {},
    dbRunNextPersonalSchedule: async () => false,
    userLogin: async (user, password) => {
        if (failAuthentication) throw new Error('authentication database unavailable');
        const account = [...users.values()].find(entry => entry.user === user);
        if (!account) return [0];
        const valid = account.password.startsWith('$2')
            ? await bcrypt.compare(password, account.password) : password === account.password;
        if (!valid) return [1];
        const identity = { userId: account.userId, userclass: account.class, sessionVersion: account.session_version };
        if (revokeDuringLogin) account.session_version++;
        return [2, user, '', identity];
    },
    getStaffSessionState: async id => {
        if (failSessionLookup) throw new Error('staff lookup unavailable');
        return users.get(id) || null;
    },
    getUserById: async id => users.has(id) ? { ...users.get(id) } : null,
    countUsersInClass: async userclass => [...users.values()].filter(user => user.class === userclass).length,
    updateUser: async (id, fields) => {
        const user = users.get(id);
        if (!user) return { ok: false, error: 'User not found' };
        Object.assign(user, fields);
        user.session_version++;
        return { ok: true };
    },
    deleteUser: async id => users.delete(id),
    storeSession: async () => 1,
    removeSession: async () => {},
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
    ['../module/tools/portConfig', { getConfig: () => ({ mainPort: 0, agentPort: 3091 }) }]
]) {
    const filename = require.resolve(modulePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
process.env.APP_PORT = '0';
process.env.APP_MODE = 'production';
process.env.ACCESS_TOKEN_SECRET = 'login-test-secret';
process.env.SESSION_NAME = 'login-test-session';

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

test('login, protected routes, and logout use the current valid session', async () => {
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
        const account = [...users.values()].find(user => user.user === data.userid);
        const identity = account ? { staffUserId: account.userId, staffSessionVersion: account.session_version } : {};
        await new Promise((resolve, reject) => store.set(id, { cookie: { maxAge: 60000 }, ...identity, ...data }, error => error ? reject(error) : resolve()));
        return `${process.env.SESSION_NAME}=${encodeURIComponent('s:' + signature.sign(id, process.env.ACCESS_TOKEN_SECRET))}`;
    };
    try {
        assert.equal((await request('/')).status, 200);
        assert.equal((await request('/login')).status, 200);
        for (const path of ['/manage', '/manage/nested', '/app', '/client/userLogin', '/events/status', '/js/script_main.js']) {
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
            excessiveClass: { userid: 'staff', userclass: 101 }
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

        const oldCookie = await seedSession('before-login', { lang: 'en' });
        const login = await request('/login', {
            method: 'POST',
            headers: { cookie: oldCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ username: 'staff', password: 'valid' })
        });
        redirect(login, '/app');
        const cookie = login.headers.get('set-cookie').split(';')[0];
        assert.notEqual(cookie, oldCookie);
        redirect(await request('/app', { headers: { cookie: oldCookie } }), '/login');
        redirect(await request('/', { headers: { cookie } }), '/app');
        assert.equal((await request('/app', { headers: { cookie } })).status, 200);
        failSessionLookup = true;
        assert.equal((await request('/app', { headers: { cookie } })).status, 500);
        failSessionLookup = false;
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

        redirect(await postLogin({ username: 'remote', password: 'valid' }), '/login');
        const remoteCookie = await seedSession('former-remote', { userid: 'remote', userclass: 120 });
        assert.equal((await request('/', { headers: { cookie: remoteCookie } })).status, 200);
        redirect(await request('/events/status', { headers: { cookie: remoteCookie } }), '/login');
        for (const removed of ['/remoteMboard/', '/remoteMboard/reloadPosts/', '/tempLogin', '/tempLoginToApp']) {
            assert.equal((await request(removed + '?token=valid-token')).status, 404);
        }
        const validCookie = await seedSession('active-staff', { userid: 'staff', userclass: 100 });
        for (const action of ['insertPost', 'insertImage', 'pinPost', 'deletePost', 'presence/typing']) {
            assert.equal((await request('/remoteMboard/' + action, {
                method: 'POST', headers: { cookie: validCookie, 'content-type': 'application/json' }, body: '{}'
            })).status, 404);
        }
        const adminLogin = await postLogin({ username: 'admin', password: 'valid' });
        const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];
        const loginStaff = async (username = 'staff', password = 'valid') => {
            const response = await postLogin({ username, password });
            redirect(response, '/app');
            return response.headers.get('set-cookie').split(';')[0];
        };
        const update = (id, body, method = 'update') => request(`/secretadminpanel/users/${id}/${method}`, {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify(body)
        });
        const staffOne = await loginStaff();
        const staffTwo = await loginStaff();
        assert.equal((await request('/manage', { headers: { cookie: staffOne } })).status, 200);
        assert.equal((await update(2, { class: 75 })).status, 200);
        for (const revoked of [staffOne, staffTwo]) {
            redirect(await request('/app', { headers: { cookie: revoked } }), '/login');
        }
        assert.equal((await request('/secretadminpanel', { headers: { cookie: adminCookie } })).status, 200);
        const roleUpdated = await loginStaff();
        redirect(await request('/manage', { headers: { cookie: roleUpdated } }), '/');
        assert.equal((await update(2, { password: 'valid2' })).status, 200);
        redirect(await request('/app', { headers: { cookie: roleUpdated } }), '/login');
        redirect(await postLogin({ username: 'staff', password: 'valid' }), '/login?message=password%20invalid');
        const passwordUpdated = await loginStaff('staff', 'valid2');
        assert.equal((await update(2, { username: 'renamed' })).status, 200);
        redirect(await request('/app', { headers: { cookie: passwordUpdated } }), '/login');
        const renamed = await loginStaff('renamed', 'valid2');
        assert.equal((await update(2, {}, 'delete')).status, 200);
        redirect(await request('/app', { headers: { cookie: renamed } }), '/login');
        users.set(4, { userId: 4, user: 'renamed', class: 75, session_version: 0, password: 'valid2' });
        redirect(await request('/app', { headers: { cookie: renamed } }), '/login');
        assert.equal((await request('/app', { headers: { cookie: await loginStaff('renamed', 'valid2') } })).status, 200);
        const legacyCookie = await seedSession('legacy', {
            userid: 'admin', userclass: 0, staffUserId: undefined, staffSessionVersion: undefined
        });
        redirect(await request('/secretadminpanel', { headers: { cookie: legacyCookie } }), '/login');
        revokeDuringLogin = true;
        const racedLogin = await loginStaff('renamed', 'valid2');
        revokeDuringLogin = false;
        redirect(await request('/app', { headers: { cookie: racedLogin } }), '/login');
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
