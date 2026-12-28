const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('customer picker requires a selection, ignores stale results and restores saved names', async () => {
    function element() {
        return {
            value: '', textContent: '', children: [], handlers: {},
            addEventListener(name, handler) { this.handlers[name] = handler; },
            replaceChildren() { this.children = []; this.textContent = ''; },
            append(child) { this.children.push(child); }
        };
    }
    const input = element();
    const results = element();
    const status = element();
    const timers = new Map();
    let timerId = 0;
    let resolveFirst;
    let resolveLookup;
    const requests = [];
    const context = {
        window: {}, document: { createElement: element }, console,
        setTimeout: fn => { timers.set(++timerId, fn); return timerId; },
        clearTimeout: id => timers.delete(id),
        fetch: async url => {
            requests.push(url);
            if (url.endsWith('q=Al')) return new Promise(resolve => { resolveFirst = resolve; });
            if (url.endsWith('q=Bo')) return { ok: true, json: async () => [{ id: 2, name: 'Bob', nick: 'B' }] };
            if (url.endsWith('/2')) return { ok: true, json: async () => ({ id: 2, name: 'Bob', nick: 'B' }) };
            if (url.endsWith('/3')) return new Promise(resolve => { resolveLookup = resolve; });
            throw new Error('Unexpected request');
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/customer-picker.js'), 'utf8'), context);
    const picker = context.window.createCustomerPicker({ input, results, status });
    const runTimer = () => {
        const [id, fn] = timers.entries().next().value;
        timers.delete(id);
        return fn();
    };
    input.value = 'A';
    input.handlers.input();
    assert.equal(timers.size, 0);
    input.value = 'Al';
    input.handlers.input();
    const first = runTimer();
    input.value = 'Bo';
    input.handlers.input();
    await runTimer();
    assert.equal(results.children[0].textContent, 'Bob (B)');
    resolveFirst({ ok: true, json: async () => [{ id: 1, name: 'Alice' }] });
    await first;
    assert.equal(results.children[0].textContent, 'Bob (B)');
    results.children[0].onclick();
    assert.equal(picker.getSelected(), 2);
    assert.equal(input.value, 'Bob (B)');
    input.value = 'Bobby';
    input.handlers.input();
    assert.equal(picker.getSelected(), null);
    await picker.load(2);
    assert.equal(input.value, 'Bob (B)');
    assert.equal(picker.getSelected(), 2);
    assert.equal(requests.length, 3);
    const loading = picker.load(3);
    input.value = 'Jo';
    input.handlers.input();
    resolveLookup({ ok: true, json: async () => ({ id: 3, name: 'Jane' }) });
    await loading;
    assert.equal(picker.getSelected(), null);
    assert.equal(input.value, 'Jo');
});
