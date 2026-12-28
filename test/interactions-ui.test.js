const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('interaction editor saves ordered steps and numeric filters', async () => {
    function element() {
        let value = '';
        return {
            get value() { return value; },
            set value(input) { value = String(input); },
            textContent: '', checked: false, hidden: false, disabled: false, children: [], handlers: {},
            addEventListener(event, callback) { this.handlers[event] = callback; },
            replaceChildren(...children) { this.children = children; },
            append(...children) { this.children.push(...children); },
            add(child) { this.children.push(child); },
            contains() { return false; },
            focus() {},
            remove() {}
        };
    }
    function stepElement() {
        const row = element();
        const fields = Object.fromEntries(['name', 'type', 'pin', 'greenPin', 'bluePin', 'activeLevel', 'duration',
            'repeats', 'pause', 'mode', 'ledCount', 'color', 'fade', 'parallel', 'deviceRef',
            'spotifyAction', 'spotifyValue', 'spotifyDevice'].map(key => [key, element()]));
        fields.type.value = 'digital-output';
        fields.activeLevel.value = '1';
        fields.spotifyAction.value = 'play';
        const remove = element();
        const groups = [
            ['greenPin', 'analog-rgb'], ['bluePin', 'analog-rgb'],
            ['activeLevel', 'digital-output analog-rgb relay'], ['ledCount', 'addressable-rgb'],
            ['color', 'analog-rgb addressable-rgb'], ['fade', 'analog-rgb addressable-rgb'],
            ['mode', 'relay'], ['duration', null], ['repeats', null], ['pause', null],
            ['deviceRef', 'digital-output analog-rgb addressable-rgb relay'], ['pin', 'digital-output analog-rgb addressable-rgb relay'],
            ['spotifyAction', 'spotify'], ['spotifyDevice', 'spotify-control'], ['spotifyValue', 'value']
        ].map(([field, types]) => ({
            hidden: false,
            getAttribute: name => name === 'data-output-types' && types !== 'value' ? types : null,
            hasAttribute: name => name === 'data-spotify-value' && types === 'value',
            querySelector: () => fields[field]
        }));
        row.querySelector = selector => selector === '[data-remove-step]' ? remove :
            fields[selector.match(/^\[name="(.+)"\]$/)[1]];
        row.querySelectorAll = () => groups;
        row.inputs = Object.values(fields);
        return row;
    }
    const ids = ['interactions', 'interactionList', 'interactionStatus', 'interactionForm', 'interactionTitle',
        'interactionName', 'interactionDevice', 'interactionDeviceField', 'interactionTrigger', 'interactionCustomer', 'interactionProduct', 'interactionEnabled',
        'interactionSteps', 'interactionStepTemplate', 'interactionSave', 'interactionNew', 'interactionCancel',
        'interactionAddStep', 'interactionRefresh'];
    const elements = Object.fromEntries(ids.map(id => [id, element()]));
    elements.interactions.style = { display: 'block' };
    elements.interactionForm.querySelectorAll = () => [elements.interactionSave,
        ...elements.interactionSteps.children.flatMap(row => row.inputs)];
    elements.interactionStepTemplate.content = { firstElementChild: { cloneNode: stepElement } };
    let saved;
    let serverRules = [];
    let releaseLoad;
    let holdLoad = false;
    const context = {
        document: { getElementById: id => elements[id], createElement: element, activeElement: null },
        window: { setInterval() {}, confirm: () => true },
        Option: function (text, value) { this.text = text; this.value = value; },
        fetch: async (url, options) => {
            if (options?.method === 'POST') {
                if (url.endsWith('/delete')) serverRules = [];
                else saved = JSON.parse(options.body);
                return { ok: true };
            }
            const snapshot = serverRules.slice();
            if (holdLoad) {
                holdLoad = false;
                await new Promise(resolve => { releaseLoad = resolve; });
            }
            return { ok: true, headers: { get: () => 'application/json' },
                json: async () => ({ enabled: true, rules: snapshot, devices: [{ reference: 7, id: 'bar' }] }) };
        },
        console
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-interactions.js'), 'utf8'), context);
    await context.window.loadInteractions();
    elements.interactionNew.handlers.click();
    elements.interactionName.value = 'Order light';
    elements.interactionDevice.value = '7';
    elements.interactionCustomer.value = '3';
    elements.interactionProduct.value = '5';
    elements.interactionEnabled.checked = true;
    elements.interactionAddStep.handlers.click();
    assert.equal(elements.interactionSteps.children.length, 2);
    elements.interactionSteps.children[1].querySelector('[name="pin"]').value = '19';
    elements.interactionSteps.children[1].querySelector('[name="name"]').value = 'Second light';
    elements.interactionAddStep.handlers.click();
    const rgb = elements.interactionSteps.children[2];
    rgb.querySelector('[name="type"]').value = 'analog-rgb';
    rgb.querySelector('[name="type"]').handlers.change();
    assert.equal(rgb.querySelector('[name="greenPin"]').disabled, false);
    assert.equal(rgb.querySelector('[name="ledCount"]').disabled, true);
    rgb.querySelector('[name="greenPin"]').value = '19';
    rgb.querySelector('[name="bluePin"]').value = '21';
    rgb.querySelector('[name="color"]').value = '#123456';
    rgb.querySelector('[name="fade"]').value = '0.5';
    elements.interactionAddStep.handlers.click();
    const strip = elements.interactionSteps.children[3];
    strip.querySelector('[name="type"]').value = 'addressable-rgb';
    strip.querySelector('[name="type"]').handlers.change();
    assert.equal(strip.querySelector('[name="greenPin"]').disabled, true);
    assert.equal(strip.querySelector('[name="ledCount"]').disabled, false);
    strip.querySelector('[name="ledCount"]').value = '12';
    elements.interactionAddStep.handlers.click();
    const relay = elements.interactionSteps.children[4];
    relay.querySelector('[name="type"]').value = 'relay';
    relay.querySelector('[name="mode"]').value = 'on';
    relay.querySelector('[name="type"]').handlers.change();
    assert.equal(relay.querySelector('[name="duration"]').disabled, true);
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved.rule.deviceRef, 7);
    assert.equal(saved.rule.trigger, 'order');
    assert.deepEqual(saved.rule.filters, { customerId: 3, productId: 5 });
    assert.deepEqual(saved.rule.steps.slice(0, 2).map(step => [step.pin, step.duration, step.repeats, step.pause]),
        [[18, 3000, 4, 1000], [19, 3000, 4, 1000]]);
    assert.equal(saved.rule.steps[1].name, 'Second light');
    assert.deepEqual(saved.rule.steps[2], { type: 'analog-rgb', pin: 18, activeLevel: 1, duration: 3000,
        repeats: 4, pause: 1000, color: '#123456', fade: 500, greenPin: 19, bluePin: 21 });
    assert.deepEqual(saved.rule.steps[3], { type: 'addressable-rgb', pin: 18, duration: 3000, repeats: 4,
        pause: 1000, color: '#00ff00', fade: 0, ledCount: 12 });
    assert.deepEqual(saved.rule.steps[4], { type: 'relay', pin: 18, activeLevel: 1, mode: 'on' });
    assert.equal(relay.querySelector('[name="duration"]').disabled, true);
    assert.equal(elements.interactionForm.hidden, true);

    serverRules = [{ id: 1, ...saved.rule, queued: 2, status: { state: 'failed', error: 'device-offline' } }];
    await context.window.loadInteractions();
    assert.match(elements.interactionList.children[0].children[0].textContent, /הבקר אינו מחובר.*ממתינות: 2/);
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionSteps.children[2].querySelector('[name="type"]').value, 'analog-rgb');
    assert.equal(elements.interactionSteps.children[2].querySelector('[name="fade"]').value, '0.5');
    assert.equal(elements.interactionSteps.children[4].querySelector('[name="duration"]').disabled, true);
    const remove = elements.interactionList.children[0].children[4];
    elements.interactionList.contains = () => true;
    holdLoad = true;
    const staleLoad = context.window.loadInteractions();
    const deletion = remove.handlers.click();
    releaseLoad();
    await Promise.all([staleLoad, deletion]);
    assert.equal(elements.interactionList.children.length, 0);

    serverRules = [{ id: 2, ...saved.rule, steps: [{ ...saved.rule.steps[0], duration: 1234, pause: 125 }] }];
    elements.interactionList.contains = () => false;
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    const legacy = elements.interactionSteps.children[0];
    const duration = legacy.querySelector('[name="duration"]');
    const pause = legacy.querySelector('[name="pause"]');
    assert.equal(duration.step, 'any');
    assert.equal(pause.step, 'any');
    duration.value = '1.3';
    duration.handlers.input();
    assert.equal(duration.step, '0.1');
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved.rule.steps[0].duration, 1300);
    assert.equal(saved.rule.steps[0].pause, 125);

    elements.interactionNew.handlers.click();
    elements.interactionName.value = 'Macro';
    elements.interactionDevice.value = '7';
    elements.interactionAddStep.handlers.click();
    const spotify = elements.interactionSteps.children[1];
    spotify.querySelector('[name="type"]').value = 'spotify';
    spotify.querySelector('[name="type"]').handlers.change();
    spotify.querySelector('[name="parallel"]').value = 'yes';
    spotify.querySelector('[name="spotifyAction"]').value = 'volume';
    spotify.querySelector('[name="spotifyAction"]').handlers.change();
    spotify.querySelector('[name="spotifyValue"]').value = '25';
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved.rule.groups.length, 1);
    assert.equal(saved.rule.groups[0][0].deviceRef, 7);
    assert.deepEqual(saved.rule.groups[0][1].control, { action: 'volume', value: 25 });
    serverRules = [{ id: 3, ...saved.rule }];
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionSteps.children[1].querySelector('[name="type"]').value, 'spotify');
    assert.equal(elements.interactionSteps.children[1].querySelector('[name="parallel"]').value, 'yes');
    assert.equal(elements.interactionSteps.children[1].querySelector('[name="spotifyValue"]').value, '25');
    elements.interactionAddStep.handlers.click();
    const duplicate = elements.interactionSteps.children[2];
    duplicate.querySelector('[name="type"]').value = 'spotify';
    duplicate.querySelector('[name="parallel"]').value = 'yes';
    const before = saved;
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved, before);
    assert.match(elements.interactionStatus.textContent, /פעם אחת בלבד/);

    elements.interactionNew.handlers.click();
    elements.interactionName.value = 'Customer song';
    const customerSong = elements.interactionSteps.children[0];
    customerSong.querySelector('[name="type"]').value = 'spotify';
    customerSong.querySelector('[name="type"]').handlers.change();
    assert.equal(elements.interactionDeviceField.hidden, true);
    assert.equal(elements.interactionDevice.disabled, true);
    customerSong.querySelector('[name="spotifyDevice"]').value = 'ignored';
    customerSong.querySelector('[name="spotifyAction"]').value = 'customer-track';
    customerSong.querySelector('[name="type"]').handlers.change();
    assert.equal(customerSong.querySelector('[name="spotifyDevice"]').disabled, true);
    assert.equal(customerSong.querySelector('[name="spotifyValue"]').disabled, true);
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved.rule.enabled, false);
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'customer-track' });
    serverRules = [{ id: 4, ...saved.rule }];
    await context.window.loadInteractions();
    assert.equal(elements.interactionList.children[0].children[2].disabled, true);
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="spotifyAction"]').value, 'customer-track');
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'customer-track' });
});

test('interaction timing inputs use tenths of a second', () => {
    const view = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    for (const field of ['duration', 'pause', 'fade']) {
        assert.match(view, new RegExp(`<input name="${field}"[^>]*step="0\\.1"`));
    }
});
