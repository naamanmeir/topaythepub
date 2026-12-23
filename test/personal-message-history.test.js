const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('unread personal messages use the shared popup in order and remain until dismissal succeeds', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    let rows = Array.from({ length: 101 }, (_, index) => ({ id: index + 1, message: `Message ${index + 1}` }));
    let popup;
    let fail = true;
    const context = {
        client: { id: 1 }, personalMessages: [], broadcastMessages: [], activePersonalMessage: null,
        personalMessagesLoading: false, personalMessagesRefreshPending: false, personalMessageDismissing: false,
        personalMessagesGeneration: 0, personalMessagesRevision: 0,
        openMessageWindow: (message, className, options) => { popup = { message, className, options }; },
        closeMessageWindow() {},
        t: key => key, showNotice() {}, console: { error() {} },
        setTimeout: callback => setImmediate(callback),
        api: async (path, options) => {
            if (!options) return rows.slice(0, 100);
            if (fail) throw new Error('offline');
            rows = rows.filter(row => row.id !== Number(path.split('/')[1]));
            return { ok: true };
        }
    };
    vm.runInNewContext(script.slice(script.indexOf('function showNextPersonalMessage()'),
        script.indexOf('async function api(')), context);
    await context.loadPersonalMessages();
    assert.equal(popup.message, 'Message 1');
    assert.equal(popup.className, 'serverMessage');
    assert.equal(popup.options.text, true);
    assert.equal(popup.options.sticky, true);
    assert.equal(await popup.options.onDismiss(), false);
    assert.equal(rows.length, 101);
    fail = false;
    assert.equal(await popup.options.onDismiss(), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(popup.message, 'Message 2');
    assert.equal(rows.length, 100);
    assert.equal(context.personalMessages.length, 100);
});

test('personal SSE shows manager broadcasts and keeps shared product updates', () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    let source;
    let shown = 0;
    let refreshes = 0;
    class EventSource {
        constructor(url) { this.url = url; source = this; }
        close() {}
        addEventListener(name, handler) { this[name] = handler; }
    }
    const context = {
        personalEvents: null, personalEventsConnected: false, broadcastMessages: [],
        EventSource, window: { EventSource, pubSound: { play() {}, handleEvent() {} } }, console,
        showNextPersonalMessage: () => { shown++; },
        queueProductRefresh: () => { refreshes++; },
        loadPersonalMessages: async () => {},
        refreshPersonalStatus() {}, showNotice() {}, t: key => key
    };
    vm.runInNewContext(script.slice(script.indexOf('function connectPersonalEvents()'),
        script.indexOf('async function loadShop()')), context);
    context.connectPersonalEvents();
    assert.equal(source.url, '/personal/api/events');
    source.onmessage({ data: JSON.stringify({ type: 'message', text: '<b>hello</b>' }) });
    assert.equal(context.broadcastMessages[0].message, '<b>hello</b>');
    assert.equal(shown, 1);
    delete context.window.pubSound;
    source.onmessage({ data: JSON.stringify({ type: 'message', text: 'still works' }) });
    assert.equal(context.broadcastMessages[1].message, 'still works');
    assert.equal(shown, 2);
    source.onmessage({ data: JSON.stringify('reloadItems') });
    assert.equal(refreshes, 1);
});

test('personal SSE reports unexpected errors but not scheduled reconnects', () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const warnings = [];
    class EventSource {
        constructor() { source = this; }
        addEventListener(name, handler) { this[name] = handler; }
        close() {}
    }
    let source;
    const context = {
        personalEvents: null, personalEventsConnected: false,
        EventSource, window: { EventSource }, console: { warn: (...args) => warnings.push(args) },
        queueProductRefresh() {}, loadPersonalMessages: async () => {}
    };
    vm.runInNewContext(script.slice(script.indexOf('function connectPersonalEvents()'),
        script.indexOf('async function loadShop()')), context);
    context.connectPersonalEvents();
    source.onopen();
    source.reconnect();
    source.onerror({});
    assert.equal(context.personalEventsConnected, false);
    assert.equal(warnings.length, 0);
    source.onerror({});
    assert.equal(warnings.length, 1);
    source.onopen();
    source.onerror({});
    assert.equal(warnings.length, 2);
});

test('saved audio messages expose playback and stop it when dismissed', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    let popup;
    let played;
    let stopped = 0;
    const context = {
        client: { id: 1 }, personalMessages: [{ id: 42, hasAudio: true }], broadcastMessages: [],
        activePersonalMessage: null, personalMessagesGeneration: 0, personalMessagesRevision: 0,
        personalMessageDismissing: false, t: key => key, console, showNotice() {}, setTimeout() {},
        window: { pubSound: { playSavedMessage: id => { played = id; return true; }, stop: () => { stopped++; } } },
        openMessageWindow: (message, className, options) => { popup = { message, options }; },
        api: async () => ({ ok: true })
    };
    vm.runInNewContext(script.slice(script.indexOf('function showNextPersonalMessage()'),
        script.indexOf('async function loadPersonalMessages()')), context);
    context.showNextPersonalMessage();
    assert.equal(popup.message, 'audioMessage');
    assert.equal(popup.options.audio.play(() => {}), true);
    assert.equal(played, 42);
    assert.equal(await popup.options.onDismiss(), true);
    assert.equal(stopped, 1);
});
