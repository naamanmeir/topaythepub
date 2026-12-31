const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('shop text editor loads, saves and reports failures', async () => {
    const keys = ['placeholderHe', 'placeholderFocusHe', 'emptyOrderHe', 'unknownNameHe',
        'placeholderEn', 'placeholderFocusEn', 'emptyOrderEn', 'unknownNameEn'];
    const form = {
        elements: Object.fromEntries(keys.map(key => [key, { value: '' }])),
        addEventListener(name, callback) { this[name] = callback; }
    };
    const fields = { disabled: true };
    const status = { textContent: '' };
    const reload = { addEventListener(name, callback) { this[name] = callback; } };
    const initial = Object.fromEntries(keys.map(key => [key, '']));
    let fail = false;
    let saved;
    const context = {
        document: { getElementById: id => ({ shopTextForm: form, shopTextFields: fields,
            shopTextStatus: status, shopTextReload: reload })[id] },
        window: { confirm: () => true }, console: { error() {} },
        fetch: async (url, options) => {
            if (fail) return { ok: false, status: 500 };
            if (options.method === 'POST') saved = JSON.parse(options.body);
            return { ok: true, json: async () => saved || initial };
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/shop-text-editor'), 'utf8'), context);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fields.disabled, false);
    form.elements.emptyOrderHe.value = 'בחרו מוצרים';
    await form.submit({ preventDefault() {} });
    assert.equal(saved.emptyOrderHe, 'בחרו מוצרים');
    assert.match(status.textContent, /נשמר/);
    fail = true;
    await form.submit({ preventDefault() {} });
    assert.match(status.textContent, /נכשל/);
    assert.equal(fields.disabled, false);
});
