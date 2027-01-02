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
        dbListQrVisitLog: async () => visits,
        dbGetQrVisitDetails: async id => visits.find(visit => visit.id === id) || null,
        dbGetClientDetailsById: async () => [],
        dbGetQrVisitStats: async () => ({}),
        dbListQrOrders: async () => visits.map(visit => ({
            id: visit.id, visit_id: visit.id, order_id: visit.id, ip: visit.ip
        })),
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
        await audit.list();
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
    const settings = await (await get('/manage/qr-login/page-title')).json();
    assert.equal(settings.he, title);
    assert.equal(settings.en, 'Hello pub');
    assert.equal(settings.invalidHe, '');
    assert.equal(settings.offlineEn, '');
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
    const message = '<script>custom message</script>';
    assert.equal((await post({ he: '', en: '', invalidHe: ` ${message} `, invalidEn: 'Ask staff' })).status, 200);
    assert.equal(uiConfig.qrLoginInvalidHe, message);
    const page = await (await get('/q')).text();
    assert.ok(page.includes('\\u003cscript>custom message\\u003c/script>'));
    assert.match(await (await get('/q', { 'x-lang': 'en' })).text(), /Ask staff/);
    assert.equal((await post({ he: '', en: '', invalidHe: null, invalidEn: '' })).status, 400);
    assert.equal((await post({ he: '', en: '', invalidHe: 'x'.repeat(1001), invalidEn: '' })).status, 400);
    assert.equal((await post({ he: '', en: '', invalidHe: '\u0000', invalidEn: '' })).status, 400);
    assert.ok(!JSON.stringify((await audit.list()).entries).includes('custom message'));
    assert.equal((await post({ he: '', en: '', invalidHe: '', invalidEn: '' })).status, 200);
    assert.match(await (await get('/q')).text(), /קוד ה-QR כבר לא בתוקף/);
    assert.match(await (await get('/q', { 'x-lang': 'en' })).text(), /This QR code is no longer valid/);
    const additional = Object.fromEntries(['paused', 'closed', 'full', 'busy', 'failed', 'offline']
        .flatMap(key => ['He', 'En'].map(lang => [key + lang, `${key}-${lang}`])));
    assert.equal((await post({ he: '', en: '', ...additional })).status, 200);
    for (const lang of ['He', 'En']) {
        const html = await (await get('/q', { 'x-lang': lang === 'En' ? 'en' : 'he' })).text();
        for (const key of ['paused', 'closed', 'full', 'busy', 'failed', 'offline']) {
            assert.ok(html.includes(`${key}-${lang}`));
        }
    }
    assert.equal((await post({ he: '', en: '', offlineHe: null })).status, 400);
    assert.equal((await post({ he: '', en: '', closedEn: 'x'.repeat(1001) })).status, 400);
    const blanks = Object.fromEntries(Object.keys(additional).map(key => [key, '']));
    assert.equal((await post({ he: '', en: '', ...blanks })).status, 200);
    assert.match(await (await get('/q')).text(), /אין חיבור לשרת/);
});

test('QR title editor loads before allowing edits and reports save failures', async () => {
    const source = await fs.readFile(path.join(__dirname, '../public/js/manage-qr-login.js'), 'utf8');
    const template = await fs.readFile(path.join(__dirname, '../views/manage.ejs'), 'utf8');
    assert.match(template, /id="qrPageTitleFields" disabled/);
    const form = {
        elements: { he: { value: '' }, en: { value: '' }, invalidHe: { value: '' }, invalidEn: { value: '' } },
        button: { disabled: false },
        addEventListener(event, callback) { this.submit = callback; },
        querySelector() { return this.button; }
    };
    for (const key of ['paused', 'closed', 'full', 'busy', 'failed', 'offline']) {
        form.elements[key + 'He'] = { value: '' };
        form.elements[key + 'En'] = { value: '' };
    }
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
            return { ...Object.fromEntries(Object.keys(form.elements).map(key => [key, ''])),
                he: 'שלום', en: 'Hello', invalidHe: 'פנו לצוות', invalidEn: 'Ask staff', closedHe: 'סגור' };
        },
        run: task => task(), loadList: async () => {}, loadOrders: async () => {}, loadLog: async () => {},
        loadActions: async () => {}
    };
    vm.runInNewContext(source.slice(source.indexOf("    const pageTitleForm ="), source.lastIndexOf('}());')), context);
    await window.loadQrLogins();
    assert.equal(fields.disabled, true);
    assert.match(status.textContent, /לא ניתן/);
    fail = false;
    await window.loadQrLogins();
    assert.equal(fields.disabled, false);
    assert.equal(form.elements.he.value, 'שלום');
    assert.equal(form.elements.invalidHe.value, 'פנו לצוות');
    assert.equal(form.elements.closedHe.value, 'סגור');
    form.elements.he.value = 'כותרת חדשה';
    await form.submit({ preventDefault() {} });
    assert.equal(posted.he, 'כותרת חדשה');
    assert.equal(posted.invalidEn, 'Ask staff');
    assert.equal(posted.closedHe, 'סגור');
    assert.match(status.textContent, /נשמרו/);
    fail = true;
    await form.submit({ preventDefault() {} });
    assert.match(status.textContent, /נכשלה/);
    assert.equal(form.button.disabled, false);
});

test('QR entry selects the matching failure message and distinguishes offline from server errors', async () => {
    const template = await fs.readFile(path.join(__dirname, '../views/qrLogin.ejs'), 'utf8');
    const code = template.slice(template.indexOf('            async function enter()'), template.indexOf("            button.addEventListener('click', enter)"));
    const status = {};
    const button = {};
    const messages = Object.fromEntries(['wait', 'invalid', 'busy', 'failed', 'paused', 'closed', 'full', 'offline']
        .map(key => [key, key]));
    let response;
    const context = {
        status, button, messages, location: { hash: '#code', replace() {} },
        device: async () => undefined,
        fetch: async () => { if (response instanceof Error) throw response; return response; }
    };
    vm.runInNewContext(code, context);
    for (const [httpStatus, error, expected] of [[404, 'invalid_link', 'invalid'],
        [429, 'too_many_attempts', 'busy'], [403, 'paused', 'paused'],
        [403, 'closed', 'closed'], [403, 'full', 'full'], [500, 'error', 'failed']]) {
        response = { ok: false, status: httpStatus, json: async () => ({ error }) };
        await context.enter();
        assert.equal(status.textContent, expected);
    }
    response = new Error('Network failure');
    await context.enter();
    assert.equal(status.textContent, 'offline');
    assert.equal(button.hidden, false);
    response = { ok: false, json: async () => { throw new Error('Invalid JSON'); } };
    await context.enter();
    assert.equal(status.textContent, 'failed');
});

test('QR entry text uses foldable bilingual fields and one shared save bar', async () => {
    const template = await fs.readFile(path.join(__dirname, '../views/manage.ejs'), 'utf8');
    const markup = template.slice(template.indexOf('<details class="staff-section" id="qrPageTitleSection">'),
        template.indexOf('<details class="staff-section" id="qrNew">'));
    const rendered = require('ejs').render(markup);
    assert.equal((rendered.match(/class="qrFold"/g) || []).length, 8);
    for (const key of ['invalid', 'paused', 'closed', 'full', 'busy', 'offline', 'failed']) {
        for (const lang of ['He', 'En']) assert.match(rendered, new RegExp(`name="${key}${lang}"`));
    }
    assert.equal((rendered.match(/type="submit"/g) || []).length, 1);
    assert.match(rendered, /class="qrEntryTextSave">[\s\S]*id="qrPageTitleStatus"/);
    const styles = await fs.readFile(path.join(__dirname, '../public/css/staff.css'), 'utf8');
    assert.match(styles, /\.qrEntryTextPair\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(styles, /@media \(max-width: 600px\)\s*\{\s*\.staff-panel \.qrEntryTextPair\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
});

test('QR usage follows configuration and has a bounded scrollable table', async () => {
    const template = await fs.readFile(path.join(__dirname, '../views/manage.ejs'), 'utf8');
    const editor = template.slice(template.indexOf('id="qrEditor"'), template.indexOf('id="qrStatusLine"'));
    assert.ok(editor.indexOf('id="qrUsageSection"') > editor.indexOf('id="qrDesignForm"'));
    assert.ok(editor.indexOf('id="qrUsageSection"') > editor.indexOf('id="qrDownload"'));
    assert.match(editor, /id="qrUsageSection"[\s\S]*class="qrTableWrap" tabindex="0" role="region"/);
    const styles = await fs.readFile(path.join(__dirname, '../public/css/staff.css'), 'utf8');
    assert.match(styles, /#qrUsageSection \.qrTableWrap\s*\{[^}]*max-height: min\(45vh, 360px\);[^}]*overflow: auto/);
});

test('QR usage tables isolate IPv4 and IPv6 addresses in left-to-right text', async () => {
    const source = await fs.readFile(path.join(__dirname, '../public/js/manage-qr-login.js'), 'utf8');
    class Element {
        constructor(tag) { this.tag = tag; this.children = []; }
        append(...children) { this.children.push(...children); }
    }
    const context = {
        document: { createElement: tag => new Element(tag) }, Node: Element,
        orderStates: {}, visitState: () => '', detailsButton: () => new Element('button')
    };
    const helpers = source.slice(source.indexOf('    function cell('), source.indexOf('    const visitState'));
    const rows = source.slice(source.indexOf('    const orderRow'), source.indexOf('    const loadLog'));
    vm.runInNewContext(`${helpers}\n${rows}\nthis.orderRow = orderRow; this.visitRow = visitRow;`, context);
    for (const ip of ['203.0.113.7', '2001:db8::42']) {
        for (const [row, index] of [
            [context.orderRow({ ip }), 8],
            [context.visitRow({ ip }), 4]
        ]) {
            const element = row.children[index].children[0];
            assert.equal(element.tag, 'bdi');
            assert.equal(element.dir, 'ltr');
            assert.equal(element.textContent, ip);
        }
    }
});

test('QR live stream is manager-only and notifies after an audit action is persisted', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'qr-live-test-'));
    const auditModule = require('../module/tools/auditLog');
    const audit = auditModule.createAuditLog(path.join(directory, 'audit.jsonl'));
    t.mock.method(auditModule, 'onChange', audit.onChange);
    t.mock.method(auditModule, 'forVisits', audit.forVisits);
    const db = require('../module/database/db');
    t.mock.method(db, 'dbListQrVisitLog', async filter => [
        { id: 7, link_id: 1, label: 'Wall', ip: '203.0.113.7', device: 'Phone' },
        { id: 8, link_id: 2, label: 'Garden', ip: '203.0.113.8', device: 'Tablet' }
    ].filter(row => !filter.linkId || row.link_id === filter.linkId));
    t.mock.method(db, 'dbGetClientDetailsById', async () => [{ name: 'Alice' }]);
    t.mock.method(staffSession, 'streamWriter', (req, res) => async payload => {
        res.write(payload);
        return true;
    });
    const app = express();
    app.use((req, res, next) => {
        req.session = req.get('x-class') ? { userid: 'boss', userclass: Number(req.get('x-class')) } : {};
        next();
    });
    app.use('/manage/qr-login', createManageRouter());
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const abort = new AbortController();
    t.after(async () => {
        abort.abort();
        await new Promise(resolve => server.close(resolve));
        await fs.rm(directory, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${server.address().port}/manage/qr-login/live`;
    assert.equal((await fetch(base)).status, 403);
    assert.equal((await fetch(base, { headers: { 'x-class': '100' } })).status, 403);
    const response = await fetch(base, { headers: { 'x-class': '50' }, signal: abort.signal });
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    const reader = response.body.getReader();
    let buffer = '';
    async function next() {
        for (;;) {
            const match = /data: (.*)\n\n/.exec(buffer);
            if (match) {
                buffer = buffer.slice(match.index + match[0].length);
                return JSON.parse(match[1]);
            }
            const { value, done } = await reader.read();
            assert.equal(done, false);
            buffer += Buffer.from(value).toString();
        }
    }
    assert.ok((await next()).capturedAt);
    const start = Date.now();
    await audit.recordAction({ action: '/client/placeOrder', visitId: 7, orderId: 4 });
    assert.ok((await next()).capturedAt);
    assert.ok(Date.now() - start < 2000, 'action must update before the heartbeat');
    assert.equal((await audit.forVisit(7))[0].orderId, 4);
    await audit.recordAction({ action: '/client/userLogin', visitId: 7, subjectId: 3, status: 200 });
    await audit.recordAction({ action: '/client/changeNick', visitId: 8, subjectId: 3, status: 200 });
    assert.ok((await next()).capturedAt);
    const actionsUrl = base.replace('/live', '/actions');
    assert.equal((await fetch(actionsUrl, { headers: { 'x-class': '100' } })).status, 403);
    const actions = await (await fetch(actionsUrl + '?link=1', { headers: { 'x-class': '50' } })).json();
    assert.deepEqual(actions.map(row => row.action), ['/client/userLogin', '/client/placeOrder']);
    assert.equal(actions[0].customer, 'Alice');
    assert.equal(actions[0].visitId, 7);
    assert.equal(actions[0].ip, '203.0.113.7');
    assert.equal(actions[0].label, 'Wall');
});

test('the main QR log renders non-order actions without opening visit details', async () => {
    const source = await fs.readFile(path.join(__dirname, '../public/js/manage-qr-login.js'), 'utf8');
    const template = await fs.readFile(path.join(__dirname, '../views/manage.ejs'), 'utf8');
    const section = template.slice(template.indexOf('id="qrLogSection"'), template.indexOf('id="qrEditor"'));
    assert.match(section, /id="qrActionList"/);
    const list = { replaceChildren(...rows) { this.rows = rows; } };
    const none = {};
    let query = 'link=1';
    const context = {
        logQuery: () => query,
        api: async url => {
            assert.equal(url, '/actions?link=1');
            return [{ time: '12:00', visitId: 7, action: '/client/userLogin', customer: 'Alice',
                status: 200, label: 'Wall', device: 'Phone', ip: '203.0.113.7' }];
        },
        byId: id => id === 'qrActionList' ? list : none,
        tableRow: row => row, ipAddress: ip => ip, detailsButton: id => `details ${id}`
    };
    vm.runInNewContext(source.slice(source.indexOf('    const actionNames ='), source.indexOf('    const detailNames =')), context);
    await context.loadActions();
    assert.equal(list.rows[0][1], '#7');
    assert.equal(list.rows[0][2], 'בחירת לקוח');
    assert.equal(list.rows[0][3], 'Alice');
    assert.equal(list.rows[0][9], '203.0.113.7');
    assert.equal(none.hidden, true);
    context.api = async () => { query = 'link=2'; return []; };
    await context.loadActions();
    assert.equal(list.rows.length, 1, 'ignore a response for a filter that changed');
    context.api = async () => [];
    await context.loadActions();
    assert.equal(list.rows.length, 0);
    assert.equal(none.hidden, false);
});

test('QR live refresh coalesces events, preserves edits and closes hidden streams', async () => {
    const source = await fs.readFile(path.join(__dirname, '../public/js/manage-qr-login.js'), 'utf8');
    let updates = 0;
    let actionUpdates = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const status = { textContent: '' };
    const listeners = {};
    class Stream {
        constructor(url) { this.url = url; }
        close() { this.closed = true; }
    }
    const context = {
        window: { addEventListener() {} },
        document: { hidden: false, addEventListener: (name, handler) => { listeners[name] = handler; } },
        page: { style: { display: 'block' } }, EventSource: Stream, console,
        byId: id => id === 'qrLiveStatus' ? status : { open: false },
        link: { id: 1, design: { title: 'unsaved' } }, detailId: null,
        loadList: async () => { updates++; if (updates === 1) await gate; },
        api: async () => ({ id: 1, orders: 2, design: { title: 'saved' } }),
        baseInput: { value: 'https://pub.example' }, showLink() {}, loadVisits: async () => {},
        loadOrders: async () => {}, loadLog: async () => {},
        loadActions: async () => { actionUpdates++; }
    };
    vm.runInNewContext(source.slice(source.indexOf('    let liveStream ='), source.indexOf('    const pageTitleForm =')), context);
    context.window.setQrLiveActive(true);
    const stream = vm.runInNewContext('liveStream', context);
    const first = stream.onmessage();
    await stream.onmessage();
    assert.equal(updates, 1);
    release();
    await first;
    assert.equal(updates, 2);
    assert.equal(actionUpdates, 2);
    assert.equal(context.link.design.title, 'unsaved');
    assert.equal(context.link.orders, 2);
    context.document.hidden = true;
    listeners.visibilitychange();
    assert.equal(stream.closed, true);
    context.document.hidden = false;
    listeners.visibilitychange();
    assert.notEqual(vm.runInNewContext('liveStream', context), stream);
});

test('live QR log updates keep older loaded history and its pagination cursor', async () => {
    const source = await fs.readFile(path.join(__dirname, '../public/js/manage-qr-login.js'), 'utf8');
    const list = {
        children: [],
        append(row) { this.children.push(row); },
        replaceChildren(...rows) { this.children = rows; },
        get lastElementChild() { return this.children.at(-1); }
    };
    const more = { hidden: false, dataset: { before: '2' } };
    const row = item => ({
        dataset: { id: String(item.id) }, total: item.total,
        replaceWith(next) { list.children[list.children.indexOf(this)] = next; }
    });
    list.children = [row({ id: 3, total: 0 }), row({ id: 2, total: 0 })];
    const context = {
        logQuery: () => 'link=1', byId: id => id === 'list' ? list : more,
        api: async () => [{ id: 4, total: 10 }, { id: 3, total: 20 }]
    };
    vm.runInNewContext(source.slice(source.indexOf('    async function loadPage('), source.indexOf('    const orderRow')), context);
    await context.loadPage('/visits', 'list', 'more', row, undefined, true);
    assert.deepEqual(list.children.map(item => Number(item.dataset.id)), [4, 3, 2]);
    assert.equal(list.children[1].total, 20);
    assert.equal(more.dataset.before, '2');
    assert.equal(more.hidden, false);
});

test('new phones become client users only, under the manager\'s control', async t => {
    const app = express();
    const sessions = [];
    const audit = require('../module/tools/auditLog');
    const originalForVisit = audit.forVisit;
    audit.forVisit = async () => [];
    t.after(() => { audit.forVisit = originalForVisit; });
    app.set('trust proxy', 1);
    app.use(require('../module/middleware/realIp'));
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
    const post = (url, body, userclass, origin = base, headers = {}) => fetch(base + url, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', origin, ...(userclass !== undefined && { 'x-class': userclass }), ...headers }
    });
    const manage = async (action, body) => (await post(`/manage/qr-login/${action}`, body, 50)).status;
    const codeNow = async () => (await (await fetch(`${base}/manage/qr-login/links/1?base=https://pub.example/x`,
        { headers: { 'x-class': '50' } })).json()).url?.split('#')[1];
    const scan = async (code, headers) => {
        const response = await post('/q/login', { code }, undefined, base, headers);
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

    assert.deepEqual(await scan(code, { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.8' }),
        [200, { redirect: '/app' }]);
    const visitor = sessions.at(-1);
    assert.equal(visits.at(-1).ip, '203.0.113.7');
    const managerGet = async route => (await fetch(`${base}/manage/qr-login${route}`,
        { headers: { 'x-class': '50' } })).json();
    assert.equal((await managerGet('/visits'))[0].ip, '203.0.113.7');
    assert.equal((await managerGet('/links/1/visits')).visits[0].ip, '203.0.113.7');
    assert.equal((await managerGet('/visits/1')).ip, '203.0.113.7');
    assert.equal((await managerGet('/orders'))[0].ip, '203.0.113.7');
    assert.deepEqual(stored, [{ name: 'public', userclass: 100 }]);
    assert.equal(visitor.userid, 'public');
    assert.equal(await staffSession.isCurrent(visitor), true);
    assert.equal(await staffSession.isCurrent({ ...visitor, userclass: 0 }), false);

    assert.equal(await manage('pause', { id: 1 }), 200);
    assert.equal(await staffSession.isCurrent(visitor), false);
    assert.deepEqual(await scan(code, { 'x-real-ip': '2001:db8::42' }), [403, { error: 'paused' }]);
    assert.equal((await managerGet('/visits')).at(-1).ip, '2001:db8::42');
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
