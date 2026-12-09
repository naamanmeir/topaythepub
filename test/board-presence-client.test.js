const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('composer reports activity without sending text, reconnects and cleans up', async () => {
    function element() {
        return {
            listeners: {},
            addEventListener(type, handler) { this.listeners[type] = handler; },
            removeEventListener(type) { delete this.listeners[type]; },
            fire(type, event) { this.listeners[type]?.(event); }
        };
    }
    const input = Object.assign(element(), { value: '', placeholder: 'Write here' });
    const indicator = { dataset: { one: 'one', many: '{count} people', chatbot: 'chat ✍', painter: 'image 📷', painting: 'painting 🎨' } };
    const window = element();
    const requests = [];
    let timerId = 0;
    const intervals = new Map();
    const timeouts = new Map();
    const context = {
        window, console, Date,
        fetch: async (url, options) => { requests.push(JSON.parse(options.body)); return { ok: true }; },
        setTimeout: (callback, delay) => { timeouts.set(++timerId, { callback, delay }); return timerId; },
        clearTimeout: id => timeouts.delete(id),
        setInterval: callback => { intervals.set(++timerId, callback); return timerId; },
        clearInterval: id => intervals.delete(id)
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-presence.js'), 'utf8'), context);
    context.setBoardEventsConnected(true);
    const board = { querySelector: key => key === '#postInput' ? input : indicator };
    const presence = context.setupForumPresence(board, '/presence');
    assert.equal(input.placeholder, 'Write here');
    input.value = 'private text';
    input.fire('input');
    assert.equal(requests.length, 0);
    context.setForumPresenceState(JSON.stringify({ id: 'one', others: 2, chatbot: true, painter: true, painterMode: 2 }));
    assert.equal(indicator.textContent, '2 people · chat ✍ · painting 🎨');
    assert.equal(input.placeholder, '2');
    assert.equal(input.value, 'private text');
    const advanceAnimation = () => {
        const [id, timer] = [...timeouts].find(([, item]) => item.delay !== 3000);
        timeouts.delete(id);
        timer.callback();
    };
    for (const message of ['2 people', 'chat ✍']) {
        for (let i = 0; i < 50 && input.placeholder !== message; i++) advanceAnimation();
        assert.equal(input.placeholder, message);
    }
    context.setForumPresenceState(JSON.stringify({ id: 'one', others: 3, chatbot: true, painter: true, painterMode: 2 }));
    assert.equal(input.placeholder, 'chat ✍');
    for (let i = 0; i < 50 && input.placeholder !== 'painting 🎨'; i++) advanceAnimation();
    assert.equal(input.placeholder, 'painting 🎨');
    assert.deepEqual(requests[0], { token: 'one', typing: true, sequence: 0 });
    intervals.values().next().value();
    assert.deepEqual(requests[1], { token: 'one', typing: true, sequence: 1 });
    context.setBoardEventsConnected(false);
    assert.equal(indicator.textContent, '');
    assert.equal(input.placeholder, 'Write here');
    context.setBoardEventsConnected(true);
    context.setForumPresenceState(JSON.stringify({ id: 'two', others: 0, chatbot: false, painter: true, painterMode: 1 }));
    assert.deepEqual(requests[2], { token: 'two', typing: true, sequence: 0 });
    window.fire('pagehide');
    assert.deepEqual(requests[3], { token: 'two', typing: false, sequence: 1 });
    await Promise.resolve();
    context.setBoardEventsConnected(false);
    assert.equal(indicator.textContent, '');
    context.setBoardEventsConnected(true);
    context.setForumPresenceState(JSON.stringify({ id: 'two', others: 0, chatbot: false, painter: false, painterMode: null }));
    assert.equal(input.placeholder, 'Write here');
    assert.equal(input.value, 'private text');
    presence.close();
    assert.equal(Object.keys(input.listeners).length, 0);
    assert.equal(intervals.size, 0);
    assert.equal(timeouts.size, 0);
    const reopened = context.setupForumPresence(board, '/presence');
    input.fire('input');
    assert.deepEqual(requests[4], { token: 'two', typing: true, sequence: 2 });
    reopened.close();
    assert.deepEqual(requests[5], { token: 'two', typing: false, sequence: 3 });
});

test('composer uses full messages without animation when reduced motion is requested', () => {
    const input = { value: '', placeholder: 'Write here', addEventListener() {}, removeEventListener() {} };
    const indicator = { dataset: { one: 'one', many: '{count} people', chatbot: 'chat', painter: 'image', painting: 'painting' } };
    const context = {
        window: { matchMedia: () => ({ matches: true }), addEventListener() {}, removeEventListener() {} },
        console, Date, clearTimeout() {}, clearInterval() {}
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-presence.js'), 'utf8'), context);
    context.setBoardEventsConnected(true);
    const presence = context.setupForumPresence({ querySelector: key => key === '#postInput' ? input : indicator }, '/presence');
    context.setForumPresenceState(JSON.stringify({ id: 'one', others: 1, chatbot: true, painter: false, painterMode: null }));
    assert.equal(input.placeholder, 'one · chat');
    context.setBoardEventsConnected(false);
    assert.equal(input.placeholder, 'Write here');
    context.setBoardEventsConnected(true);
    presence.close();
    assert.equal(input.placeholder, 'Write here');
});
