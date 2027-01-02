const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const elements = require('../public/js/ui-elements');

test('border and icon editors preserve each other when saving', async () => {
    class Node {
        constructor(tag = 'div') {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.style = { setProperty() {}, removeProperty() {} };
            this.children = [];
            this.listeners = {};
            this.value = '';
        }
        append(...nodes) { this.children.push(...nodes); }
        replaceChildren(...nodes) { this.children = nodes; }
        setAttribute() {}
        addEventListener(type, handler) { this.listeners[type] = handler; }
        after(node) { this.next = node; }
        closest() { return {}; }
        querySelectorAll() { return this.fields || []; }
    }
    const panel = new Node('details');
    const pack = new Node('select');
    pack.dataset.element = 'pack';
    panel.fields = [pack];
    const nodes = {
        uiElementsPanel: panel, uiElementsPreview: new Node(), uiElementsLog: new Node(),
        uiElementsSave: new Node('button'), uiElementsSaveTheme: new Node('button')
    };
    let saved = { pack: 'pub', order: '🥤' };
    const requests = [];
    const fetch = async (_url, options) => {
        if (options?.method === 'POST') {
            saved = JSON.parse(options.body).uiElements;
            requests.push(saved);
        }
        return { ok: true, json: async () => ({ uiElements: { ...saved } }) };
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-ui-elements'), 'utf8'), {
        document: { getElementById: id => nodes[id], createElement: tag => new Node(tag) },
        window: { uiElements: elements, buildManageTabs() {} },
        Option: class { constructor(text, value) { this.textContent = text; this.value = value; } },
        fetch, console
    });
    await new Promise(resolve => setImmediate(resolve));
    const borderPanel = panel.next;
    const controls = borderPanel.children[2];
    const preset = controls.children[0].children[1];
    preset.value = 'ocean';
    preset.listeners.change();
    await borderPanel.children[3].children[0].listeners.click();
    assert.equal(requests[0].order, '🥤');
    assert.equal(requests[0].borderEffect, 'orbit');
    assert.equal(requests[0].borderDirection, 'reverse');

    pack.value = 'nature';
    await nodes.uiElementsSave.listeners.click();
    assert.equal(requests[1].pack, 'nature');
    assert.equal(requests[1].borderColor, '#36b9ed');
});
