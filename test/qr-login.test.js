const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');
const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const vm = require('node:vm');

process.env.ACCESS_TOKEN_SECRET = 'qr-test-secret';

const links = new Map();
const visits = [];
const stored = [];
let uiConfig = { theme: 'forest-mist' };
const uiConfigPath = require.resolve('../module/tools/uiConfigStore');
require.cache[uiConfigPath] = { id: uiConfigPath, filename: uiConfigPath, loaded: true,
    exports: { getConfig: () => ({ ...uiConfig }), setConfig: config => { uiConfig = config; return config; } } };
const dbPath = require.resolve('../module/database/db');
const update = (id, values) => Boolean(links.has(id) && Object.assign(links.get(id), values));
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true, exports: {
        dbCreateQrLogin: async (nonce, codeHash, label) => {
            const id = links.size + 1;
            links.set(id, { id, nonce, code_hash: codeHash, label, created_by: 'boss', uses: 0, active: 1,
                max_entries: 0, open_days: '0123456' });
            return id;
        },
        dbListQrLogins: async () => [...links.values()],
        dbGetQrLogin: async id => links.get(id) || null,
        dbFindQrLogin: async hash => [...links.values()].find(link => link.code_hash === hash) || null,
        dbCountQrLoginEntry: async id => {
            const link = links.get(id);
            if (link.max_entries && link.uses >= link.max_entries) return false;
            link.uses++;
            return true;
        },
        dbAddQrVisit: async (linkId, result, ip, device) =>
            visits.push({ id: visits.length + 1, link_id: linkId, result, ip, device, ended: 0 }),
        dbGetQrVisit: async id => ({ ...links.get(visits[id - 1].link_id), ...visits[id - 1], within_time: 1 }),
        dbEndQrVisits: async (linkId, visitId) => {
            visits.filter(visit => visit.link_id === linkId && (!visitId || visit.id === visitId))
                .forEach(visit => { visit.ended = 1; });
        },
        dbUpdateQrLogin: async (id, settings) => update(id, { max_entries: settings.maxEntries }),
        dbSetQrLoginPaused: async (id, paused) => update(id, { paused: Number(paused) }),
        dbReplaceQrLoginCode: async (id, nonce, codeHash) => update(id, { nonce, code_hash: codeHash }),
        dbRevokeQrLogin: async id => update(id, { active: 0, revoked_at: '2026-01-01 00:00:00' }),
        storeSession: async (name, userclass) => stored.push({ name, userclass }),
        removeSession: async () => {}
    }
};

const qrLogin = require('../module/tools/qrLogin');
const staffSession = require('../module/session/staffSession');
const { createPublicRouter, createManageRouter } = require('../routes/router_qr_login');

test('the code is 64 bits, depends on the server secret and is validated', () => {
    const code = qrLogin.deriveCode('a'.repeat(32));
    assert.equal(Buffer.from(code, 'base64url').length, 8);
    assert.ok(qrLogin.isCode(code));
    assert.notEqual(qrLogin.deriveCode('a'.repeat(32), 'other-secret'), code);
    assert.throws(() => qrLogin.validateDesign({ background: '#ffffff', color: '#000000',
        images: [{ src: 'https://x/y.png', x: 1, y: 1, size: 10 }] }), /invalid_image/);
    const design = { background: '#ffffff', color: '#000000', backgroundImage: 'library/a.png', codeIconSize: 28,
        images: [{ src: 'items/b.png', x: 10, y: 90, size: 20 }, { src: 'items/b.png', x: 90, y: 90, size: 20 }] };
    assert.equal(qrLogin.validateDesign(design).images.length, 2);
    assert.throws(() => qrLogin.validateDesign({ ...design, backgroundImage: '../secret.png' }), /invalid_image/);
    assert.throws(() => qrLogin.validateDesign({ ...design, codeIconSize: 60 }), /invalid_design/);
});

test('device reports are limited to known fields and sizes', () => {
    const client = qrLogin.clientDetails({ deviceId: 'b'.repeat(32), model: ` Pixel\n8${'x'.repeat(500)}`,
        touchPoints: 5, mobile: true, password: 'secret', screen: { nested: true }, cores: '8' },
    { 'user-agent': 'Phone', 'accept-language': 'he-IL', cookie: 'session=1' });
    assert.equal(client.deviceId, 'b'.repeat(32));
    assert.equal(client.userAgent, 'Phone');
    assert.deepEqual(Object.keys(client.details).sort(), ['acceptLanguage', 'mobile', 'model', 'touchPoints']);
    assert.equal(client.details.model.length, 200);
    assert.ok(!client.details.model.includes('\n'));
    assert.equal(qrLogin.clientDetails({ deviceId: '<img>' }, {}).deviceId, null);
});

test('opening hours and days, including windows past midnight', () => {
    // 2026-01-04 was a Sunday (day 0); the default system zone is UTC.
    const at = (day, time) => new Date(`2026-01-0${4 + day}T${time}:00Z`);
    const night = { open_from: '18:00', open_to: '02:00', open_days: '0' };
    assert.equal(qrLogin.isOpen(night, at(0, '23:00')), true);
    assert.equal(qrLogin.isOpen(night, at(1, '01:59')), true);
    assert.equal(qrLogin.isOpen(night, at(1, '18:00')), false);
    assert.equal(qrLogin.isOpen(night, at(0, '01:00')), false);
    assert.equal(qrLogin.isOpen({ open_days: '1' }, at(0, '12:00')), false);
    const settings = { label: 'wall', maxEntries: 0, sessionMinutes: 0, openDays: '01' };
    assert.equal(qrLogin.validateSettings(settings).hours, null);
    assert.throws(() => qrLogin.validateSettings({ ...settings, openFrom: '18:00' }), /invalid_settings/);
    assert.throws(() => qrLogin.validateSettings({ ...settings, openDays: '' }), /invalid_settings/);
    assert.throws(() => qrLogin.validateSettings({ ...settings, maxEntries: -1 }), /invalid_settings/);
});

test('QR entry title is configurable per language, escaped, authorized and audited', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'qr-title-test-'));
    const audit = require('../module/tools/auditLog').createAuditLog(path.join(directory, 'audit.jsonl'));
    const app = express();
    app.set('views', path.join(__dirname, '../views'));
    app.set('view engine', 'ejs');
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = { userid: 'manager', userclass: Number(req.get('x-class') || 50), lang: req.get('x-lang') };
        next();
    });
    app.use(audit.middleware);
    app.use('/q', createPublicRouter());
    app.use('/manage/qr-login', createManageRouter());
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await fs.rm(directory, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = (url, headers = {}) => fetch(base + url, { headers });
    const post = (body, headers = {}) => fetch(base + '/manage/qr-login/page-title', {
        method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers },
        body: JSON.stringify(body)
    });
    assert.match(await (await get('/q')).text(), /הקיוסק של הפאב/);
    assert.equal((await get('/manage/qr-login/page-title', { 'x-class': '100' })).status, 403);
    assert.equal((await post({ he: 'test', en: 'test' }, { origin: 'https://other.invalid' })).status, 403);
    for (const body of [{ he: 'x'.repeat(121), en: '' }, { he: null, en: '' }, { he: 'bad\nline', en: '' }]) {
        assert.equal((await post(body)).status, 400);
    }
    const title = '<script>alert(1)</script>';
    assert.equal((await post({ he: ` ${title} `, en: 'Hello pub' })).status, 200);
    assert.deepEqual(await (await get('/manage/qr-login/page-title')).json(), { he: title, en: 'Hello pub' });
    const hebrew = await (await get('/q')).text();
    assert.match(hebrew, /<h1>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h1>/);
    assert.match(await (await get('/q', { 'x-lang': 'en' })).text(), /<h1>Hello pub<\/h1>/);
    assert.equal(uiConfig.theme, 'forest-mist');
    const entries = (await audit.list()).entries;
    assert.ok(entries.some(entry => entry.action === '/manage/qr-login/page-title' && entry.status === 200));
    assert.ok(!JSON.stringify(entries).includes(title));
    assert.equal((await post({ he: '', en: '' })).status, 200);
    assert.match(await (await get('/q')).text(), /הקיוסק של הפאב/);
    assert.match(await (await get('/q', { 'x-lang': 'en' })).text(), /Pub kiosk/);
});

test('QR title editor loads before allowing edits and reports save failures', async () => {
    const source = await fs.readFile(path.join(__dirname, '../public/js/manage-qr-login.js'), 'utf8');
    const template = await fs.readFile(path.join(__dirname, '../views/manage.ejs'), 'utf8');
    assert.match(template, /id="qrPageTitleFields" disabled/);
    const form = {
        elements: { he: { value: '' }, en: { value: '' } },
        button: { disabled: false },
        addEventListener(event, callback) { this.submit = callback; },
        querySelector() { return this.button; }
    };
    const status = { textContent: '' };
    const fields = { disabled: true };
    let fail = true;
    let posted;
    const window = {};
    const context = {
        window, console: { error() {} },
        byId: id => ({ qrPageTitleForm: form, qrPageTitleStatus: status, qrPageTitleFields: fields })[id],
        api: async (route, body) => {
            if (fail) throw new Error('unavailable');
            if (body) { posted = body; return body; }
            return { he: 'שלום', en: 'Hello' };
        },
        run: task => task(), loadList: async () => {}, loadOrders: async () => {}, loadLog: async () => {}
    };
    vm.runInNewContext(source.slice(source.indexOf("    const pageTitleForm ="), source.lastIndexOf('}());')), context);
    await window.loadQrLogins();
    assert.equal(fields.disabled, true);
    assert.match(status.textContent, /לא ניתן/);
    fail = false;
    await window.loadQrLogins();
    assert.equal(fields.disabled, false);
    assert.equal(form.elements.he.value, 'שלום');
    form.elements.he.value = 'כותרת חדשה';
    await form.submit({ preventDefault() {} });
    assert.equal(posted.he, 'כותרת חדשה');
    assert.match(status.textContent, /נשמרה/);
    fail = true;
    await form.submit({ preventDefault() {} });
    assert.match(status.textContent, /נכשלה/);
    assert.equal(form.button.disabled, false);
});

test('new phones become client users only, under the manager\'s control', async t => {
    const app = express();
    const sessions = [];
    app.use(express.json());
    app.use((req, res, next) => {
        const signedIn = req.get('x-class');
        const data = signedIn ? { userid: 'boss', userclass: Number(signedIn) } : {};
        req.sessionID = 'visitor';
        data.regenerate = callback => callback();
        req.session = data;
        sessions.push(data);
        next();
    });
    app.use('/q', createPublicRouter());
    app.use('/manage/qr-login', createManageRouter());
    app.set('views', path.join(__dirname, '../views'));
    app.set('view engine', 'ejs');
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (url, body, userclass, origin = base) => fetch(base + url, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', origin, ...(userclass !== undefined && { 'x-class': userclass }) }
    });
    const manage = async (action, body) => (await post(`/manage/qr-login/${action}`, body, 50)).status;
    const codeNow = async () => (await (await fetch(`${base}/manage/qr-login/links/1?base=https://pub.example/x`,
        { headers: { 'x-class': '50' } })).json()).url?.split('#')[1];
    const scan = async code => {
        const response = await post('/q/login', { code });
        return [response.status, await response.json()];
    };

    assert.equal((await post('/manage/qr-login/links', { label: 'wall', hours: 24 }, 100)).status, 403);
    assert.equal(await manage('links', { label: 'wall', hours: 0 }), 400);
    assert.equal(await manage('links', { label: 'wall', hours: 24 }), 201);
    let code = await codeNow();
    assert.match(code, /^[A-Za-z0-9_-]{11}$/);

    assert.match(await (await fetch(`${base}/q`)).text(), /\/q\/login/);
    assert.equal((await post('/q/login', { code }, undefined, 'https://evil.example')).status, 403);
    assert.equal((await scan('AAAAAAAAAAA'))[0], 404);
    // Signed-in admins, managers, accountants and clients keep the session they have.
    for (const userclass of [0, 50, 75, 100]) {
        assert.equal((await post('/q/login', { code }, userclass)).status, 200);
    }
    assert.equal(stored.length, 0);
    assert.equal(visits.length, 0);

    assert.deepEqual(await scan(code), [200, { redirect: '/app' }]);
    const visitor = sessions.at(-1);
    assert.deepEqual(stored, [{ name: 'public', userclass: 100 }]);
    assert.equal(visitor.userid, 'public');
    assert.equal(await staffSession.isCurrent(visitor), true);
    assert.equal(await staffSession.isCurrent({ ...visitor, userclass: 0 }), false);

    assert.equal(await manage('pause', { id: 1 }), 200);
    assert.equal(await staffSession.isCurrent(visitor), false);
    assert.deepEqual(await scan(code), [403, { error: 'paused' }]);
    assert.equal(await manage('resume', { id: 1 }), 200);
    assert.equal(await staffSession.isCurrent(visitor), false);

    await scan(code);
    const returned = sessions.at(-1);
    assert.equal(await manage('disconnect', { id: 1, visitId: returned.qrVisitId }), 200);
    assert.equal(await staffSession.isCurrent(returned), false);

    assert.equal(await manage('settings',
        { id: 1, label: 'wall', maxEntries: 2, sessionMinutes: 0, openDays: '0123456' }), 200);
    assert.deepEqual(await scan(code), [403, { error: 'full' }]);
    assert.deepEqual(visits.map(visit => visit.result), ['entered', 'paused', 'entered', 'full']);

    links.get(1).max_entries = 0;
    assert.equal(await manage('new-code', { id: 1 }), 200);
    assert.equal((await scan(code))[0], 404);
    code = await codeNow();
    assert.equal((await scan(code))[0], 200);

    const latest = sessions.at(-1);
    assert.equal(await manage('revoke', { id: 1 }), 200);
    assert.equal(await staffSession.isCurrent(latest), false);
    assert.equal((await scan(code))[0], 404);
});
