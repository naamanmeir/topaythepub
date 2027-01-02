const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('manager can edit, create and delete personal automation rules', async () => {
    const makeElement = () => ({
        textContent: '', children: [], handlers: {},
        addEventListener(type, handler) { this.handlers[type] = handler; },
        append(...children) { this.children.push(...children); },
        replaceChildren(...children) { this.children = children; }
    });
    const elements = new Map();
    const get = id => {
        if (!elements.has(id)) elements.set(id, makeElement());
        return elements.get(id);
    };
    const fields = Object.fromEntries(['name', 'trigger', 'message', 'enabled', 'threshold', 'time'].map(key => [key, {
        ...makeElement(), value: '', checked: false
    }]));
    fields.trigger.replaceChildren = (...options) => { fields.trigger.value = options[0].value; };
    const form = get('personalAutomationForm');
    const button = makeElement();
    form.elements = { namedItem: name => fields[name] };
    form.querySelector = () => button;
    form.querySelectorAll = () => [];
    form.reset = () => {
        for (const field of Object.values(fields)) { field.value = ''; field.checked = false; }
        fields.trigger.value = 'first_login';
        fields.enabled.checked = true;
    };
    let rules = [{ id: 1, name: '<Welcome>', trigger: 'first_login', enabled: true, message: 'Hello {{name}}' }];
    const requests = [];
    const context = {
        document: { getElementById: get, createElement: makeElement },
        personalManageRequest: async (path, body) => {
            if (path === 'automation-options') return {
                triggers: { first_login: { label: 'First login', variables: ['name'] },
                    order_count: { label: 'Order milestone', variables: ['name', 'order_count'] } },
                variables: { name: { label: 'Name' }, order_count: { label: 'Count' } }
            };
            if (path === 'automations') return rules;
            requests.push({ path, body });
            if (path === 'automations/delete') rules = rules.filter(rule => rule.id !== body.id);
        },
        window: { uiConfirm: () => true },
        console
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/personal-automations.js'), 'utf8'), context);
    await context.loadPersonalAutomations();
    fields.trigger.value = 'order_count';
    fields.trigger.handlers.change();
    assert.equal(get('personalAutomationThreshold').hidden, false);
    assert.equal(fields.threshold.required, true);
    assert.equal(get('personalAutomationVariables').children.length, 2);
    assert.match(get('personalAutomationVariables').children[1].textContent, /\{\{order_count\}\}/);
    let row = get('personalAutomationsList').children[0];
    assert.match(row.children[0].textContent, /<Welcome>/);
    row.children[1].onclick();
    assert.equal(fields.message.value, 'Hello {{name}}');
    fields.message.value = 'Welcome {{nick}}';
    await form.handlers.submit({ preventDefault() {} });
    assert.equal(requests[0].body.id, 1);
    assert.equal(requests[0].body.message, 'Welcome {{nick}}');
    fields.name.value = 'Second';
    fields.message.value = 'Hi';
    await form.handlers.submit({ preventDefault() {} });
    assert.equal(requests[1].body.id, null);
    row = get('personalAutomationsList').children[0];
    await row.children[2].onclick();
    assert.equal(requests[2].path, 'automations/delete');
    assert.equal(get('personalAutomationsList').children.length, 0);
});
