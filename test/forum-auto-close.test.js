const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

test('forum timeout defaults and saved values survive configuration reloads', () => {
    let data;
    const configFs = {
        existsSync: () => data !== undefined,
        readFileSync: () => data,
        writeFileSync: (file, value) => { data = value; }
    };
    function loadStore() {
        const module = { exports: {} };
        const context = {
            module, __dirname: '/app/module/tools',
            require: name => name === 'fs' ? configFs :
                require(name.startsWith('.') ? path.join(__dirname, '../module/tools', name) : name)
        };
        vm.runInNewContext(fs.readFileSync(require.resolve('../module/tools/uiConfigStore'), 'utf8'), context);
        return module.exports;
    }
    const first = loadStore();
    assert.equal(first.getConfig().forumAutoCloseSeconds, 90);
    first.setConfig({ ...first.getConfig(), forumAutoCloseSeconds: 0 });
    assert.equal(loadStore().getConfig().forumAutoCloseSeconds, 0);
    first.setConfig({ ...first.getConfig(), forumAutoCloseSeconds: 7200 });
    assert.equal(loadStore().getConfig().forumAutoCloseSeconds, 7200);
    const edit = require('../public/js/theme-presets').defaults('candy');
    first.setConfig({ ...first.getConfig(), themeOverrides: { candy: edit } });
    assert.deepEqual(JSON.parse(JSON.stringify(loadStore().getConfig().themeOverrides)), { candy: edit });
    first.setConfig({ ...first.getConfig(), qrLoginTitleHe: 'כותרת', qrLoginTitleEn: 'Welcome' });
    assert.equal(loadStore().getConfig().qrLoginTitleHe, 'כותרת');
    assert.equal(loadStore().getConfig().qrLoginTitleEn, 'Welcome');
});

test('admin forum setting validates, persists, broadcasts and is audited', async () => {
    const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'forum-settings-'));
    const audit = require('../module/tools/auditLog').createAuditLog(path.join(directory, 'audit.jsonl'));
    let config = { forumAutoCloseSeconds: 90, theme: 'existing' };
    const events = [];
    mock('../module/database/db', {
        createUser: async () => [1],
        listUsers: async () => [],
        getUserById: async () => ({ user: 'testuser', class: 100 })
    });
    mock('../module/tools/uiConfigStore', {
        getConfig: () => ({ ...config }),
        setConfig: next => { config = next; return config; }
    });
    mock('../routes/router_client_events', { sendEvents: event => events.push(event) });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = { userid: 'tester', userclass: Number(req.get('x-class') || 0) };
        next();
    });
    app.use(audit.middleware);
    app.use('/secretadminpanel', require('../module/session/sessionClass')(0), require('../routes/router_admin'));
    app.use('/manage', require('../module/session/sessionClass')(50), require('../routes/router_manage'));
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (body, headers = {}) => fetch(base + '/secretadminpanel/forum-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
        body: JSON.stringify(body), redirect: 'manual'
    });
    try {
        const create = classValue => fetch(base + '/secretadminpanel/createUser', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'testuser', password: 'valid', class: classValue })
        });
        for (const classValue of [101, 120]) {
            assert.equal((await create(classValue)).status, 400);
        }
        assert.equal((await create(100)).status, 200);
        const users = await (await fetch(base + '/secretadminpanel/users')).json();
        assert.deepEqual(users.classes.map(entry => entry.value), [0, 50, 75, 100]);
        const update = await fetch(base + '/secretadminpanel/users/1/update', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ class: 120 })
        });
        assert.equal(update.status, 400);
        assert.deepEqual(await (await fetch(base + '/secretadminpanel/forum-settings')).json(), { ok: true, autoCloseSeconds: 90 });
        assert.equal((await post({ autoCloseSeconds: 5 }, { 'x-class': '50' })).status, 302);
        assert.equal((await post({ autoCloseSeconds: 5 }, { Origin: 'https://other.invalid' })).status, 403);
        for (const value of [-1, 7201, 1.5, '30', null]) {
            assert.equal((await post({ autoCloseSeconds: value })).status, 400);
        }
        assert.equal((await post({ autoCloseSeconds: 0 })).status, 200);
        assert.equal((await post({ autoCloseSeconds: 7200 })).status, 200);
        assert.deepEqual(config, { forumAutoCloseSeconds: 7200, theme: 'existing' });
        assert.deepEqual(events, ['uiConfig', 'uiConfig']);
        const manager = await fetch(base + '/manage/ui-config', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-class': '50' },
            body: JSON.stringify({ forumAutoCloseSeconds: 1 })
        });
        assert.equal(manager.status, 400);
        assert.equal(config.forumAutoCloseSeconds, 7200);
        const shopText = { placeholderHe: 'שם', placeholderFocusHe: 'שם בפוקוס', emptyOrderHe: 'בחר מוצר',
            unknownNameHe: 'נסו שוב', placeholderEn: 'Name', placeholderFocusEn: 'Enter name',
            emptyOrderEn: 'Choose a product', unknownNameEn: 'Try again' };
        const saveText = (body, origin = base) => fetch(base + '/manage/shop-text', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-class': '50', Origin: origin },
            body: JSON.stringify(body)
        });
        assert.equal((await saveText(shopText, 'https://other.invalid')).status, 403);
        assert.equal((await saveText({ ...shopText, emptyOrderHe: 'x'.repeat(161) })).status, 400);
        assert.equal((await saveText(shopText)).status, 200);
        assert.deepEqual(config.shopText, shopText);
        const entries = (await audit.list()).entries;
        assert.ok(entries.some(entry => entry.action === '/secretadminpanel/forum-settings' &&
            entry.method === 'POST' && entry.status === 200));
        assert.ok(entries.every(entry => !Object.hasOwn(entry, 'body')));
        assert.ok(entries.some(entry => entry.action === '/manage/shop-text' && entry.status === 200));
        assert.ok(!JSON.stringify(entries).includes(shopText.emptyOrderHe));
    } finally {
        await new Promise(resolve => server.close(resolve));
        await fsp.rm(directory, { recursive: true, force: true });
    }
});

test('admin forum tab loads and saves the timeout', async () => {
    const makeElement = () => ({
        listeners: {}, value: '', textContent: '', hidden: false,
        classList: { toggle() {} },
        addEventListener(name, callback) { this.listeners[name] = callback; },
        replaceChildren() {}, reportValidity: () => true
    });
    const ids = ['adminStatus', 'userRows', 'createUserForm', 'restartApp', 'restartStatus',
        'forumSettingsForm', 'forumAutoCloseSeconds', 'forumSettingsStatus', 'portSettingsForm',
        'mainPort', 'agentPort', 'portSettingsStatus', 'activePortStatus', 'classData', 'tab-users', 'tab-forum', 'tab-ports',
        'systemTimeForm', 'systemTimeZone', 'systemTimeStatus', 'systemClock'];
    const elements = Object.fromEntries(ids.map(id => [id, makeElement()]));
    elements.classData.textContent = '[]';
    const forumTab = { ...makeElement(), dataset: { tab: 'forum' } };
    const portsTab = { ...makeElement(), dataset: { tab: 'ports' } };
    const pages = ['tab-users', 'tab-forum', 'tab-ports'].map(id => Object.assign(elements[id], { id }));
    let submitted;
    const context = {
        document: {
            getElementById: id => elements[id],
            querySelectorAll: selector => selector === 'button.admin-tab' ? [forumTab, portsTab] : pages
        },
        window: { addEventListener() {} }, history: { replaceState() {} },
        fetch: async (url, options) => {
            if (url.endsWith('/users')) return { json: async () => ({ ok: true, users: [] }) };
            if (options.method === 'POST') {
                submitted = JSON.parse(options.body);
                return { json: async () => ({ ok: true }) };
            }
            if (url.endsWith('/port-settings')) {
                return { json: async () => ({ ok: true, mainPort: 3090, agentPort: 3091, activeRole: 'main', activePort: 3090 }) };
            }
            return { json: async () => ({ ok: true, autoCloseSeconds: 90 }) };
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/admin.js'), 'utf8'), context);
    forumTab.listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.forumAutoCloseSeconds.value, 90);
    elements.forumAutoCloseSeconds.value = '0';
    await elements.forumSettingsForm.listeners.submit({ preventDefault() {} });
    assert.equal(submitted.autoCloseSeconds, 0);
    assert.equal(elements.forumSettingsStatus.textContent, 'Saved.');
    portsTab.listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.mainPort.value, 3090);
    assert.equal(elements.agentPort.value, 3091);
    assert.match(elements.activePortStatus.textContent, /main port 3090/);
    elements.agentPort.value = '4001';
    await elements.portSettingsForm.listeners.submit({ preventDefault() {} });
    assert.equal(submitted.mainPort, 3090);
    assert.equal(submitted.agentPort, 4001);
    assert.match(elements.portSettingsStatus.textContent, /Restart/);
});

test('forum timer resets on activity, applies changes and can be disabled', () => {
    const tasks = new Map();
    let next = 0;
    const listeners = {};
    const classes = new Set();
    const board = {
        classList: { contains: name => classes.has(name) },
        addEventListener: (name, fn) => { listeners[name] = fn; },
        removeEventListener: name => { delete listeners[name]; }
    };
    const posts = { addEventListener() {}, scrollHeight: 100, style: {} };
    const button = { addEventListener() {} };
    let hidden = 0;
    const context = {
        divMessageBoard: board,
        document: { getElementById: id => id === 'messageBoardDivPosts' ? posts : button },
        openWindows: () => classes.add('windowConstant'),
        hideWindows: () => { hidden++; classes.clear(); },
        mBoardUtilities() {},
        resetAutoLogout() {},
        setTimeout: (callback, delay) => { const id = ++next; tasks.set(id, { callback, delay }); return id; },
        clearTimeout: id => tasks.delete(id),
        console
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/script_mboard.js'), 'utf8'), context);
    context.mBoardUtilities = () => {};
    context.displayMessageBoard('board');
    const timer = () => [...tasks.values()].find(item => item.delay !== 500);
    assert.equal(timer().delay, 90000);
    const initial = timer();
    listeners.pointerdown();
    assert.notEqual(timer(), initial);
    context.setForumAutoCloseSeconds(120);
    assert.equal(timer().delay, 120000);
    context.setForumAutoCloseSeconds(0);
    assert.equal(timer(), undefined);
    listeners.keydown();
    assert.equal(timer(), undefined);
    context.setForumAutoCloseSeconds(1);
    assert.equal(timer().delay, 1000);
    timer().callback();
    assert.equal(hidden, 1);
    assert.equal(context.isMessageBoardOpen(), false);
    assert.equal(listeners.pointerdown, undefined);
});

test('customer inactivity logs out without closing an open forum', () => {
    const main = fs.readFileSync(require.resolve('../public/js/script_main.js'), 'utf8');
    const content = fs.readFileSync(require.resolve('../public/js/script_content.js'), 'utf8');
    const board = { className: 'windowConstant', style: {} };
    const calls = [];
    const context = {
        currentUserLogged: { id: 1 }, divMessageBoard: board, orderBusy: false,
        isMessageBoardOpen: () => true,
        messageClient: { clientAutoLogout: 'logout', notUsed: 'idle' },
        userPageButton: { setAttribute() {}, style: {} },
        divContent: { classList: { remove: () => calls.push('show-content') } },
        searchBox1: { value: 'test', blur() {} }, windowFadeTime: 800, closeAppAttempt: 1,
        enableUserPageButton() {}, keyboardFocusMain: () => calls.push('focus'),
        document: { querySelectorAll: selector => selector === '.windowConstant' ? [board] : [] },
        setTimeout: fn => fn(), getRequest() {},
        showOrderNotice() {}, postRequest() {}, window: { parent: { userLoggedOut() {} } },
        userLogout: () => calls.push('logout'), clearCounts() {}, orderClear() {}, userIndicMessage() {}
    };
    vm.runInNewContext(main.slice(main.indexOf('function closeWindows(){'), main.indexOf('function openWindows(')), context);
    vm.runInNewContext(content.slice(content.indexOf('function autoLogout(){'), content.indexOf('function resetAutoLogout(){')), context);
    context.autoLogout();
    assert.equal(board.className, 'windowConstant');
    assert.ok(calls.includes('logout'));
    assert.equal(calls.includes('show-content'), false);
    assert.equal(calls.includes('focus'), false);
});
