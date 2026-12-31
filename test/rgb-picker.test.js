const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('touch picker loads a color, saves a palette choice and resets to default', async () => {
    function element(tag = 'div') {
        return {
            tag, children: [], style: { setProperty(name, value) { this[name] = value; } }, handlers: {}, value: '', textContent: '', hidden: false,
            append(...items) { this.children.push(...items); },
            prepend(...items) { this.children.unshift(...items); },
            replaceChildren(...items) { this.children = items; },
            contains(item) { return this.children.includes(item); },
            addEventListener(name, callback) { this.handlers[name] = callback; },
            setAttribute(name, value) { this[name] = value; },
            querySelectorAll(selector) { return selector === 'button' ? this.children.filter(child => child.tag === 'button') : []; }
        };
    }
    const requests = [];
    const context = {
        document: { createElement: element },
        window: {},
        fetch: async (url, options) => {
            requests.push({ url, options });
            return { ok: true, json: async () => ({ color: '#123456' }) };
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/rgb-picker.js'), 'utf8'), context);
    const container = element();
    context.window.createRgbPicker({ container, endpoint: '/client/rgb-color', customerId: 7, active: () => true,
        text: { title: 'Color', save: 'Save', default: 'Default', saved: 'Saved', error: 'Error' } });
    await new Promise(resolve => setImmediate(resolve));
    const [toggle, panel] = container.children;
    const [preview, palette, red, green, blue, actions, status] = panel.children;
    assert.equal(preview.textContent, '#123456');
    assert.deepEqual([red.children[1].value, green.children[1].value, blue.children[1].value], [18, 52, 86]);
    toggle.handlers.click();
    assert.equal(panel.hidden, false);
    palette.children[0].handlers.click();
    actions.children[0].handlers.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(JSON.parse(requests.at(-1).options.body), { color: '#ff1744', customerId: 7 });
    assert.equal(status.textContent, 'Saved');
    actions.children[1].handlers.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(JSON.parse(requests.at(-1).options.body), { color: null, customerId: 7 });
    assert.equal(preview.textContent, 'Default');
});
