const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function element(tag = 'div') {
    return {
        tag, children: [], style: {}, attributes: {}, listeners: {},
        classList: { values: new Set(), add(name) { this.values.add(name); } },
        append(...items) { this.children.push(...items); },
        appendChild(item) { this.children.push(item); },
        replaceChildren(...items) { this.children = items; },
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, callback) { this.listeners[name] = callback; },
        focus() { this.focused = true; },
        remove() { this.removed = true; }
    };
}

test('a received message opens a persistent plain-text popup and leaves existing SSE events working', () => {
    const root = element();
    const timers = [];
    let refreshes = 0;
    const context = {
        window: {},
        document: { createElement: element, body: root },
        messageUi: {},
        messageTimeoutTime: 3000,
        setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; },
        clearTimeout() {},
        refreshPage: () => { refreshes++; }
    };
    const content = fs.readFileSync(require.resolve('../public/js/message-window.js'), 'utf8');
    const main = fs.readFileSync(require.resolve('../public/js/script_main.js'), 'utf8');
    vm.runInNewContext(
        content +
        main.slice(main.indexOf('function showServerMessage')),
        context
    );

    const text = '<img src=x onerror=alert(1)>\nLong message';
    context.eventHandler({ data: JSON.stringify({ type: 'message', text }) });
    const popup = root.children[0];
    assert.equal(popup.children[0].textContent, text);
    assert.equal(popup.children[0].innerHTML, undefined);
    assert.ok(popup.classList.values.has('sticky'));
    assert.equal(popup.children[1].focused, true);
    assert.equal(timers.length, 0);
    popup.children[1].onclick();
    assert.equal(timers[0].delay, 600);
    timers[0].callback();
    assert.equal(popup.removed, true);
    context.eventHandler({ data: JSON.stringify('refresh') });
    assert.equal(refreshes, 1);
});

test('management form loads recipients and submits selected targets', async () => {
    const ids = ['broadcastForm', 'broadcastText', 'broadcastCount', 'broadcastPicker', 'broadcastTargets',
        'broadcastStatus', 'broadcastSend', 'broadcastReload', 'broadcastAll', 'broadcastNone'];
    const elements = Object.fromEntries(ids.map(id => [id, element()]));
    const radios = [element('input'), element('input')];
    radios[0].value = 'loggedIn';
    radios[1].value = 'selected';
    let audience = radios[1];
    elements.broadcastForm.querySelector = () => audience;
    elements.broadcastForm.querySelectorAll = () => radios;
    elements.broadcastTargets.querySelectorAll = () =>
        elements.broadcastTargets.children.flatMap(item => item.children.flatMap(label => label.children.filter(child => child.tag === 'input')));
    const requests = [];
    const context = {
        document: { getElementById: id => elements[id], createElement: element },
        fetch: async (url, options) => {
            requests.push({ url, options });
            return { ok: true, json: async () => url.endsWith('/recipients')
                ? { recipients: [
                    { id: 'terminal-1', user: 'shop', customer: null, personal: false },
                    { id: 'terminal-2', user: 'Personal', customer: 'Alice', personal: true }
                ] }
                : { sent: 1 } };
        },
        console
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/broadcast.js'), 'utf8'), context);
    radios[1].listeners.change();
    await new Promise(resolve => setImmediate(resolve));
    const boxes = elements.broadcastTargets.querySelectorAll();
    assert.equal(boxes.length, 2);
    assert.match(elements.broadcastTargets.children[0].children[0].children[1], /חנות/);
    assert.match(elements.broadcastTargets.children[1].children[0].children[1], /אישי.*Alice/);
    boxes[0].checked = true;
    elements.broadcastText.value = 'hello';
    await elements.broadcastForm.listeners.submit({ preventDefault() {} });
    assert.equal(requests[0].url, '/manage/status/message/recipients');
    assert.deepEqual(JSON.parse(requests[1].options.body), {
        message: 'hello', audience: 'selected', ids: ['terminal-1']
    });
    assert.match(elements.broadcastStatus.textContent, /1/);
    assert.equal(elements.broadcastText.value, '');
});
