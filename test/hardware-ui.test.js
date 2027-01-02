const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('external devices page contains the hardware units', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.match(template, /data-target="hardware"/);
    assert.match(template, /id="hardwareDevices"/);
});

test('installer groups setup fields and explains the device password', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const groups = [...template.matchAll(/<fieldset class="botConfigGroup">([\s\S]*?)<\/fieldset>/g)]
        .map(match => match[1]);
    for (const [first, second] of [
        ['hardwareFlashSsid', 'hardwareFlashPassword'],
        ['hardwareFlashHost', 'hardwareFlashPort'],
        ['hardwareFlashId', 'hardwareFlashToken']
    ]) {
        assert.ok(groups.some(group => group.includes(`id="${first}"`) && group.includes(`id="${second}"`)));
    }
    assert.match(template, /aria-describedby="hardwareFlashTokenHelp"/);
    assert.match(template, /id="hardwareFlashTokenHelp"[^>]*>[^<]*סיסמה/);
});

test('unified device list supports editing, reveal, activity and refresh failures', async () => {
    const elements = {};
    const listeners = {};
    const document = {
        hidden: false, activeElement: null,
        getElementById: id => elements[id],
        createElement: () => element(),
        addEventListener(event, callback) { listeners[event] = callback; }
    };
    function element() {
        return {
            disabled: false, hidden: false, textContent: '', children: [], value: '', listeners: {},
            addEventListener(event, callback) { this.listeners[event] = callback; },
            setAttribute() {},
            replaceChildren(...children) { this.children = children; },
            append(...children) { this.children.push(...children); },
            focus() { document.activeElement = this; },
            contains(node) { return this === node || this.children.some(child => child.contains(node)); }
        };
    }
    for (const id of ['hardware', 'hardwareRefresh', 'hardwareSearch', 'hardwareStatus', 'hardwareDevices',
        'hardwareAccountEditor', 'hardwareAccountTitle', 'hardwareAccountForm', 'hardwareAccountUsername',
        'hardwareAccountPassword', 'hardwareAccountSave', 'hardwareAccountCancel', 'hardwareAccountNew',
        'hardwareAccountStatus', 'hardwareFlashId', 'hardwareFlashToken', 'hardwareActivityPanel',
        'hardwareActivityTitle', 'hardwareActivityStatus', 'hardwareActivityList', 'hardwareActivityMore',
        'hardwareActivityClose']) elements[id] = element();
    let fail = false;
    let poll;
    let expire;
    let confirm = true;
    let releaseReveal;
    let delayReveal = false;
    const requests = [];
    let devices = [{ id: 'bar-1', reference: 17, connected: true, connectionCount: 2,
        firmware: { version: '1.2.0', board: 'ESP32', capabilities: ['stop', 'analog-rgb', 'addressable-rgb', 'relay'] },
        canRevealPassword: true, lastSeen: null }];
    elements.hardware.style = { display: 'block' };
    const response = data => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => data });
    const context = {
        window: {
            uiConfirm: () => confirm,
            setInterval(callback, delay) { assert.equal(delay, 5000); poll = callback; },
            setTimeout(callback, delay) { if (delay === 30000) expire = callback; else callback(); }
        },
        document,
        fetch: async (url, options) => {
            if (fail) throw new Error('offline');
            const body = options?.body && JSON.parse(options.body);
            requests.push({ url, body });
            if (url.endsWith('/devices')) return response({ enabled: true, devices });
            if (url.includes('/activity/')) {
                return response({ events: [{ time: '2025-01-01T00:00:00.000Z', outcome: 'authenticated' }],
                    nextBefore: url.endsWith('/17') ? 42 : null });
            }
            if (url.endsWith('/account-reveal')) {
                if (delayReveal) await new Promise(resolve => { releaseReveal = resolve; });
                return response({ password: '<pin>' });
            }
            if (url.endsWith('/account-update')) {
                devices = devices.map(device => device.id === body.username ? { ...device, id: body.newUsername } : device);
            } else if (url.endsWith('/account-create')) {
                devices = [...devices, { id: body.username, reference: 18, canRevealPassword: true, connectionCount: 0 }];
            } else if (url.endsWith('/account-delete')) {
                devices = devices.filter(device => device.id !== body.username);
            }
            return response({});
        },
        console: { error() {} },
        Date
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-hardware.js'), 'utf8'), context);
    await context.window.loadHardwareDevices();
    const controls = () => elements.hardwareDevices.children[0].children[2].children;
    assert.equal(elements.hardwareDevices.children[0].children[0].children[0].textContent, 'bar-1');
    assert.ok(elements.hardwareDevices.children[0].children[1].children.some(item =>
        item.textContent.includes('1.2.0') && item.textContent.includes('analog-rgb')));
    assert.match(elements.hardwareStatus.textContent, /1 מתוך 1/);
    await controls()[4].listeners.click();
    assert.ok(requests.some(request => request.url === '/manage/interactions/stop' && request.body.id === 17));
    assert.match(elements.hardwareStatus.textContent, /אישר עצירה/);

    await controls()[1].listeners.click();
    assert.equal(controls()[2].textContent, '<pin>');
    expire();
    assert.equal(controls()[1].textContent, 'הצגת סיסמה');
    await controls()[1].listeners.click();
    document.hidden = true;
    listeners.visibilitychange();
    assert.equal(controls()[1].textContent, 'הצגת סיסמה');
    document.hidden = false;
    delayReveal = true;
    const pendingReveal = controls()[1].listeners.click();
    document.hidden = true;
    listeners.visibilitychange();
    document.hidden = false;
    releaseReveal();
    await pendingReveal;
    assert.equal(controls()[1].textContent, 'הצגת סיסמה');

    controls()[2].listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.hardwareActivityList.children[0].textContent, /התחברות/);
    assert.equal(elements.hardwareActivityMore.hidden, false);
    await elements.hardwareActivityMore.listeners.click();
    assert.equal(elements.hardwareActivityList.children.length, 2);
    assert.equal(elements.hardwareActivityMore.hidden, true);

    controls()[0].listeners.click();
    assert.equal(elements.hardwareAccountUsername.value, 'bar-1');
    elements.hardwareAccountUsername.value = 'bar-2';
    await elements.hardwareAccountForm.listeners.submit({ preventDefault() {} });
    assert.deepEqual(requests.find(request => request.url.endsWith('/account-update')).body,
        { username: 'bar-1', newUsername: 'bar-2' });
    assert.equal(elements.hardwareDevices.children[0].children[0].children[0].textContent, 'bar-2');

    elements.hardwareAccountNew.listeners.click();
    elements.hardwareAccountUsername.value = 'new-unit';
    elements.hardwareAccountPassword.value = '0000';
    await elements.hardwareAccountForm.listeners.submit({ preventDefault() {} });
    assert.equal(elements.hardwareAccountPassword.value, '');
    assert.equal(elements.hardwareFlashId.value, 'new-unit');
    assert.equal(elements.hardwareFlashToken.value, '0000');
    assert.equal(elements.hardwareDevices.children.length, 2);
    confirm = false;
    await controls()[3].listeners.click();
    assert.equal(devices.length, 2);
    confirm = true;
    await controls()[3].listeners.click();
    assert.equal(devices.length, 1);
    assert.equal(elements.hardwareDevices.children.length, 1);

    poll();
    await new Promise(resolve => setImmediate(resolve));
    elements.hardware.style.display = 'none';
    const previousRequests = requests.length;
    poll();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, previousRequests);
    fail = true;
    await context.window.loadHardwareDevices();
    assert.equal(elements.hardwareDevices.children.length, 0);
    assert.match(elements.hardwareStatus.textContent, /לא ניתן/);
});
