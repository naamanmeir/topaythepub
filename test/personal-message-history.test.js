const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('receipts temporarily pause unread popups without dismissing text or audio messages', () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const message = { id: 42, message: 'Unread', hasAudio: true };
    let popup;
    let stopped = 0;
    const context = {
        client: { id: 1 }, personalMessages: [message], broadcastMessages: [], activePersonalMessage: message,
        personalReceiptActive: false, personalMessagesGeneration: 0, t: key => key,
        window: { pubSound: { stop: () => { stopped++; } } },
        openMessageWindow: (html, className, options) => { popup = { html, className, options }; }
    };
    vm.runInNewContext(script.slice(script.indexOf('function showNextPersonalMessage()'),
        script.indexOf('async function loadPersonalMessages()')), context);
    context.showPersonalReceipt('<div>receipt</div>');
    assert.equal(stopped, 1);
    assert.equal(popup.options.card, true);
    context.showNextPersonalMessage();
    assert.equal(popup.html, '<div>receipt</div>');
    assert.equal(context.personalMessages[0], message);
    popup.options.onClose();
    assert.equal(popup.className, 'serverMessage');
    assert.equal(context.activePersonalMessage, message);
});

test('shared receipt close callbacks run only after the current card closes', () => {
    const timers = [];
    let closed = 0;
    const element = () => ({ style: {}, classList: { add() {} }, setAttribute() {}, appendChild() {}, remove() {} });
    const context = { document: { createElement: element, body: { appendChild() {} } },
        setTimeout: callback => { timers.push(callback); }, clearTimeout() {}, Date };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/message-window.js'), 'utf8'), context);
    context.openMessageWindow('receipt', '', { card: true, onClose: () => { closed++; } });
    timers.shift()();
    assert.equal(closed, 0);
    timers.shift()();
    assert.equal(closed, 1);
});

test('unread personal messages use the shared popup in order and remain until dismissal succeeds', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    let rows = Array.from({ length: 101 }, (_, index) => ({ id: index + 1, message: `Message ${index + 1}` }));
    let popup;
    let fail = true;
    const context = {
        client: { id: 1 }, personalMessages: [], broadcastMessages: [], activePersonalMessage: null,
        personalMessagesLoading: false, personalMessagesRefreshPending: false, personalMessageDismissing: false,
        personalMessagesGeneration: 0, personalMessagesRevision: 0, personalReceiptActive: false,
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
        $: () => ({ style: {} }),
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

test('account message history shows safe text and audio together and paginates without dismissing messages', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const node = () => ({ children: [], append(child) { this.children.push(child); } });
    const list = node();
    const elements = { audioHistoryList: list, audioHistoryMore: {}, audioHistoryStatus: {} };
    const requests = [];
    const messages = Array.from({ length: 100 }, (_, index) => ({
        id: 200 - index, message: index === 0 ? '<img src=x onerror=alert(1)>' : `Text ${index}`,
        hasAudio: index === 0, created_at: '02/01/27 10:30'
    }));
    const context = {
        client: { id: 1 }, audioHistoryLoading: false, audioHistoryGeneration: 0,
        audioHistoryBefore: null, audioHistoryLoaded: false,
        $: id => elements[id], document: { createElement: node }, window: {}, t: key => key, console,
        api: async (url, options) => {
            requests.push({ url, options });
            return requests.length === 1 ? messages : [{ id: 100, message: 'Older text' }];
        }
    };
    vm.runInNewContext(script.slice(script.indexOf('async function loadAudioHistory()'),
        script.indexOf("$('audioHistory').addEventListener")), context);
    await context.loadAudioHistory();
    assert.equal(list.children.length, 100);
    assert.equal(list.children[0].children[1].textContent, '<img src=x onerror=alert(1)>');
    assert.equal(list.children[0].children.length, 3);
    list.children[0].children[2].onclick();
    assert.equal(elements.audioHistoryStatus.textContent, 'audioMuted');
    assert.equal(elements.audioHistoryMore.hidden, false);
    await context.loadAudioHistory();
    assert.equal(requests[1].url, 'messages?before=101');
    assert.equal(list.children.length, 101);
    assert.equal(elements.audioHistoryMore.hidden, true);
    assert.equal(requests.some(request => request.options), false);
});

test('saved audio messages expose playback and stop it when dismissed', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    let popup;
    let played;
    let stopped = 0;
    const context = {
        client: { id: 1 }, personalMessages: [{ id: 42, hasAudio: true }], broadcastMessages: [],
        activePersonalMessage: null, personalMessagesGeneration: 0, personalMessagesRevision: 0, personalReceiptActive: false,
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
