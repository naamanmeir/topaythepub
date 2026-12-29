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
            append(...children) { children.forEach(child => { child.parent = this; }); this.children.push(...children); },
            add(child) { this.children.push(child); },
            contains() { return false; },
            focus() {},
            remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); }
        };
    }
    function stepElement() {
        const row = element();
        const fields = Object.fromEntries(['name', 'type', 'pin', 'greenPin', 'bluePin', 'activeLevel', 'duration',
            'repeats', 'pause', 'mode', 'ledCount', 'color', 'fade', 'parallel', 'deviceRef',
            'spotifyAction', 'spotifyValue', 'spotifyChoice', 'spotifyDevice', 'spotifyTiming',
            'messageDestination', 'messageText', 'rgbStrip', 'audioClip', 'audioTarget', 'audioCustomer'].map(key => [key, element()]));
        fields.type.value = 'digital-output';
        fields.type.options = ['digital-output', 'analog-rgb', 'addressable-rgb', 'customer-rgb', 'relay', 'spotify', 'message', 'audio', 'speaker']
            .map(value => ({ value, disabled: value === 'speaker', hidden: false }));
        fields.spotifyChoice.options = ['true', 'false', 'off', 'track', 'context'].map(value => ({ value }));
        fields.activeLevel.value = '1';
        fields.spotifyAction.value = 'play';
        fields.messageDestination.value = 'board';
        const remove = element();
        const groups = [
            ['greenPin', 'analog-rgb'], ['bluePin', 'analog-rgb'],
            ['activeLevel', 'digital-output analog-rgb relay'], ['ledCount', 'addressable-rgb'],
            ['color', 'analog-rgb addressable-rgb'], ['fade', 'analog-rgb addressable-rgb'],
            ['mode', 'relay'], ['duration', null], ['repeats', null], ['pause', null],
            ['deviceRef', 'digital-output analog-rgb addressable-rgb relay'], ['pin', 'digital-output analog-rgb addressable-rgb relay'],
            ['spotifyAction', 'spotify'], ['spotifyDevice', 'spotify-control'], ['spotifyTiming', 'spotify-customer-track'],
            ['spotifyValue', 'value'], ['spotifyChoice', 'choice'], ['messageDestination', 'message'], ['messageText', 'message'],
            ['rgbStrip', 'customer-rgb'], ['audioClip', 'audio'], ['audioTarget', 'audio'],
            ['audioCustomer', 'audio-customers']
        ].map(([field, types]) => ({
            hidden: false,
            getAttribute: name => name === 'data-output-types' && !['value', 'choice'].includes(types) ? types : null,
            hasAttribute: name => (name === 'data-spotify-value' && types === 'value') ||
                (name === 'data-spotify-choice' && types === 'choice'),
            querySelector: () => fields[field]
        }));
        const valueLabel = element();
        const legend = element();
        const audioChosen = element();
        const audioResults = element();
        row.querySelector = selector => selector === '[data-remove-step]' ? remove :
            selector === '[data-audio-selected]' ? audioChosen :
            selector === '[data-audio-results]' ? audioResults :
            selector === '[data-spotify-value-label]' ? valueLabel :
            selector === '[data-step-legend]' ? legend :
            fields[selector.match(/^\[name="(.+)"\]$/)[1]];
        row.querySelectorAll = () => groups;
        row.inputs = Object.values(fields);
        return row;
    }
    const ids = ['interactions', 'interactionList', 'interactionStatus', 'interactionForm', 'interactionTitle',
        'interactionName', 'interactionHardware', 'interactionSpotify', 'interactionSpotifyHelp', 'interactionMessage',
        'interactionMessageHelp', 'interactionMessageMatch', 'interactionMessageMatchField', 'interactionMessageAudience',
        'interactionMessageAudienceField', 'interactionAddMessage',
        'interactionDevice', 'interactionDeviceField', 'interactionTrigger', 'interactionCustomer', 'interactionCustomerResults',
        'interactionCustomerField', 'interactionProduct', 'interactionProductField', 'interactionThreshold', 'interactionThresholdField',
        'interactionThresholdLabel', 'interactionSchedule', 'interactionScheduleTime', 'interactionScheduleDays', 'interactionEnabled',
        'interactionSteps', 'interactionStepTemplate', 'interactionSave', 'interactionNew', 'interactionCancel',
        'interactionAddHardware', 'interactionAddSpotify', 'interactionRefresh',
        'interactionAudio', 'interactionAudioHelp', 'interactionAddAudio'];
    const elements = Object.fromEntries(ids.map(id => [id, element()]));
    const days = Array.from({ length: 7 }, (_, index) => {
        const day = element();
        day.value = String(index);
        return day;
    });
    elements.interactionScheduleDays.querySelectorAll = () => days;
    elements.interactions.style = { display: 'block' };
    elements.interactionForm.querySelectorAll = () => [elements.interactionSave,
        ...elements.interactionSteps.children.flatMap(row => row.inputs)];
    elements.interactionStepTemplate.content = { firstElementChild: { cloneNode: stepElement } };
    let saved;
    let serverRules = [];
    let releaseLoad;
    let holdLoad = false;
    let confirmChange = true;
    const timers = new Map();
    let timerId = 0;
    const context = {
        document: { getElementById: id => elements[id], createElement: element, activeElement: null },
        window: { setInterval() {}, confirm: () => confirmChange },
        Option: function (text, value) { this.text = text; this.value = value; },
        setTimeout: fn => { timers.set(++timerId, fn); return timerId; },
        clearTimeout: id => timers.delete(id),
        fetch: async (url, options) => {
            if (options?.method === 'POST') {
                if (url.endsWith('/delete')) serverRules = [];
                else saved = JSON.parse(options.body);
                return { ok: true };
            }
            if (url.endsWith('/audio/users')) {
                return { ok: true, json: async () => ({ users: [{ id: 3, name: 'Customer' }] }) };
            }
            if (url.endsWith('/test-customers')) {
                return { ok: true, headers: { get: () => 'application/json' },
                    json: async () => [{ id: 3, name: 'Customer' }] };
            }
            if (url.includes('/manage/personal/customers')) {
                return { ok: true, json: async () => url.includes('?') ?
                    [{ id: 3, name: 'Customer' }] : { id: 3, name: 'Customer' } };
            }
            const snapshot = serverRules.slice();
            if (holdLoad) {
                holdLoad = false;
                await new Promise(resolve => { releaseLoad = resolve; });
            }
            return { ok: true, headers: { get: () => 'application/json' },
                json: async () => ({ enabled: true, rules: snapshot, devices: [{ reference: 7, id: 'bar' }],
                    strips: [{ id: 8, deviceRef: 7, name: 'Bar' }],
                    audio: [{ id: 'clip-1', name: 'Horn' }] }) };
        },
        console
    };
    const runTimers = async () => {
        const pending = [...timers.values()];
        timers.clear();
        await Promise.all(pending.map(fn => fn()));
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/customer-picker.js'), 'utf8'), context);
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-interactions.js'), 'utf8'), context);
    await context.window.loadInteractions();
    elements.interactionNew.handlers.click();
    assert.equal(elements.interactionForm.hidden, false);
    assert.equal(elements.interactionSteps.children.length, 0);
    assert.equal(elements.interactionAddHardware.hidden, true);
    elements.interactionHardware.checked = true;
    elements.interactionHardware.handlers.change();
    assert.equal(elements.interactionAddHardware.hidden, false);
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="type"]').options.find(option => option.value === 'spotify').disabled, true);
    confirmChange = false;
    elements.interactionHardware.checked = false;
    elements.interactionHardware.handlers.change();
    assert.equal(elements.interactionHardware.checked, true);
    assert.equal(elements.interactionSteps.children.length, 1);
    confirmChange = true;
    elements.interactionName.value = 'Order light';
    elements.interactionDevice.value = '7';
    elements.interactionCustomer.value = 'Cu';
    elements.interactionCustomer.handlers.input();
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.match(elements.interactionStatus.textContent, /בחרו לקוח/);
    assert.equal(saved, undefined);
    await runTimers();
    elements.interactionCustomerResults.children[0].onclick();
    assert.equal(elements.interactionCustomer.value, 'Customer');
    elements.interactionProduct.value = '5';
    elements.interactionEnabled.checked = true;
    elements.interactionAddHardware.handlers.click();
    assert.equal(elements.interactionSteps.children.length, 2);
    elements.interactionSteps.children[1].querySelector('[name="pin"]').value = '19';
    elements.interactionSteps.children[1].querySelector('[name="name"]').value = 'Second light';
    elements.interactionAddHardware.handlers.click();
    const rgb = elements.interactionSteps.children[2];
    rgb.querySelector('[name="type"]').value = 'analog-rgb';
    rgb.querySelector('[name="type"]').handlers.change();
    assert.equal(rgb.querySelector('[name="greenPin"]').disabled, false);
    assert.equal(rgb.querySelector('[name="ledCount"]').disabled, true);
    rgb.querySelector('[name="greenPin"]').value = '19';
    rgb.querySelector('[name="bluePin"]').value = '21';
    rgb.querySelector('[name="color"]').value = '#123456';
    rgb.querySelector('[name="fade"]').value = '0.5';
    elements.interactionAddHardware.handlers.click();
    const strip = elements.interactionSteps.children[3];
    strip.querySelector('[name="type"]').value = 'addressable-rgb';
    strip.querySelector('[name="type"]').handlers.change();
    assert.equal(strip.querySelector('[name="greenPin"]').disabled, true);
    assert.equal(strip.querySelector('[name="ledCount"]').disabled, false);
    strip.querySelector('[name="ledCount"]').value = '12';
    elements.interactionAddHardware.handlers.click();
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
    assert.equal(elements.interactionForm.hidden, false);

    serverRules = [{ id: 1, ...saved.rule, queued: 2, status: { state: 'failed', error: 'device-offline' } }];
    await context.window.loadInteractions();
    assert.match(elements.interactionList.children[0].children[0].textContent, /הבקר אינו מחובר.*ממתינות: 2/);
    elements.interactionList.contains = () => true;
    serverRules[0] = { ...serverRules[0], queued: 0, status: { state: 'succeeded' } };
    await context.window.loadInteractions();
    assert.match(elements.interactionList.children[0].children[0].textContent, /הושלם/);
    elements.interactionList.contains = () => false;
    elements.interactionList.children[0].children[1].handlers.click();
    await new Promise(resolve => setImmediate(resolve));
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
    await new Promise(resolve => setImmediate(resolve));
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
    elements.interactionHardware.checked = true;
    elements.interactionHardware.handlers.change();
    elements.interactionName.value = 'Macro';
    elements.interactionDevice.value = '7';
    elements.interactionSpotify.checked = true;
    elements.interactionSpotify.handlers.change();
    assert.equal(elements.interactionSpotifyHelp.hidden, false);
    const spotify = elements.interactionSteps.children[1];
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
    assert.equal(elements.interactionHardware.checked, true);
    assert.equal(elements.interactionSpotify.checked, true);
    elements.interactionAddSpotify.handlers.click();
    const duplicate = elements.interactionSteps.children[2];
    duplicate.querySelector('[name="parallel"]').value = 'yes';
    const before = saved;
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved, before);
    assert.match(elements.interactionStatus.textContent, /פעם אחת בלבד/);

    elements.interactionList.children[0].children[1].handlers.click();
    const firstHardware = elements.interactionSteps.children[0];
    firstHardware.querySelector('[name="pin"]').value = '23';
    elements.interactionSteps.children[1].querySelector('[name="parallel"]').value = 'no';
    elements.interactionAddHardware.handlers.click();
    elements.interactionSteps.children[2].querySelector('[name="parallel"]').value = 'yes';
    elements.interactionSpotify.checked = false;
    elements.interactionSpotify.handlers.change();
    assert.equal(elements.interactionSteps.children.length, 2);
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="pin"]').value, '23');
    assert.equal(elements.interactionSteps.children[1].querySelector('[name="parallel"]').value, 'no');
    assert.equal(elements.interactionSpotifyHelp.hidden, true);

    elements.interactionNew.handlers.click();
    elements.interactionAudio.checked = true;
    elements.interactionAudio.handlers.change();
    elements.interactionName.value = 'Horn';
    const audio = elements.interactionSteps.children[0];
    audio.querySelector('[name="audioClip"]').value = 'clip-1';
    audio.querySelector('[name="audioTarget"]').value = 'customers';
    audio.querySelector('[name="audioTarget"]').handlers.change();
    assert.equal(audio.querySelector('[name="audioCustomer"]').disabled, false);
    audio.querySelector('[name="audioCustomer"]').value = 'Cu';
    audio.querySelector('[name="audioCustomer"]').handlers.input();
    await runTimers();
    audio.querySelector('[data-audio-results]').children.at(-1).onclick();
    await new Promise(resolve => setImmediate(resolve));
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups, [[{ kind: 'audio', audioId: 'clip-1', target: 'customers', customerIds: [3] }]]);
    serverRules = [{ id: 9, ...saved.rule }];
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.interactionAudio.checked, true);
    assert.equal(elements.interactionSteps.children[0].querySelector('[data-audio-selected]').children[0].textContent, 'Customer ✕');

    elements.interactionNew.handlers.click();
    elements.interactionSpotify.checked = true;
    elements.interactionSpotify.handlers.change();
    elements.interactionName.value = 'Customer song';
    const customerSong = elements.interactionSteps.children[0];
    assert.equal(customerSong.querySelector('[name="type"]').value, 'spotify');
    assert.equal(customerSong.querySelector('[name="type"]').options.find(option => option.value === 'relay').disabled, true);
    customerSong.querySelector('[name="spotifyAction"]').value = 'shuffle';
    customerSong.querySelector('[name="spotifyAction"]').handlers.change();
    assert.equal(customerSong.querySelector('[name="spotifyValue"]').disabled, true);
    assert.equal(customerSong.querySelector('[name="spotifyChoice"]').disabled, false);
    customerSong.querySelector('[name="spotifyChoice"]').value = 'false';
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'shuffle', value: false });
    serverRules = [{ id: 5, ...saved.rule }];
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionSpotify.checked, true);
    assert.equal(elements.interactionHardware.checked, false);
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="spotifyChoice"]').value, 'false');
    const editedSpotify = elements.interactionSteps.children[0];
    editedSpotify.querySelector('[name="spotifyAction"]').value = 'transfer';
    editedSpotify.querySelector('[name="spotifyAction"]').handlers.change();
    assert.equal(editedSpotify.querySelector('[name="spotifyDevice"]').required, true);
    editedSpotify.querySelector('[name="spotifyAction"]').value = 'play';
    editedSpotify.querySelector('[name="spotifyAction"]').handlers.change();
    assert.equal(editedSpotify.querySelector('[name="spotifyDevice"]').required, false);
    editedSpotify.querySelector('[name="spotifyAction"]').value = 'repeat';
    editedSpotify.querySelector('[name="spotifyAction"]').handlers.change();
    assert.equal(editedSpotify.querySelector('[name="spotifyChoice"]').value, 'off');
    editedSpotify.querySelector('[name="spotifyChoice"]').value = 'context';
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'repeat', value: 'context' });
    elements.interactionNew.handlers.click();
    elements.interactionSpotify.checked = true;
    elements.interactionSpotify.handlers.change();
    elements.interactionName.value = 'Customer song';
    const customerTrack = elements.interactionSteps.children[0];
    customerTrack.querySelector('[name="type"]').handlers.change();
    assert.equal(elements.interactionDeviceField.hidden, true);
    assert.equal(elements.interactionDevice.disabled, true);
    customerTrack.querySelector('[name="spotifyDevice"]').value = 'ignored';
    customerTrack.querySelector('[name="spotifyAction"]').value = 'customer-track';
    customerTrack.querySelector('[name="type"]').handlers.change();
    assert.equal(customerTrack.querySelector('[name="spotifyDevice"]').disabled, true);
    assert.equal(customerTrack.querySelector('[name="spotifyValue"]').disabled, true);
    assert.equal(customerTrack.querySelector('[name="spotifyTiming"]').disabled, false);
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved.rule.enabled, false);
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'customer-track', timing: 'next' });
    serverRules = [{ id: 4, ...saved.rule }];
    await context.window.loadInteractions();
    const customerRow = elements.interactionList.children[0];
    assert.match(customerRow.children.at(-1).textContent, /ללא יצירת הזמנה/);
    const testCustomer = customerRow.children[2].children[0];
    const testResults = customerRow.children[2].children[1];
    const testButton = customerRow.children[3];
    await testButton.handlers.click();
    assert.match(elements.interactionStatus.textContent, /בחרו לקוח/);
    testCustomer.value = 'Cu';
    testCustomer.handlers.input();
    await runTimers();
    testResults.children[0].onclick();
    await testButton.handlers.click();
    assert.deepEqual(saved, { id: 4, customerId: 3 });
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="spotifyAction"]').value, 'customer-track');
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="spotifyTiming"]').value, 'next');
    elements.interactionSteps.children[0].querySelector('[name="spotifyTiming"]').value = 'instant';
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'customer-track', timing: 'instant' });
    serverRules = [{ id: 4, ...saved.rule }];
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="spotifyTiming"]').value, 'instant');
    const preferenceAction = elements.interactionSteps.children[0];
    preferenceAction.querySelector('[name="spotifyAction"]').value = 'customer-preference';
    preferenceAction.querySelector('[name="spotifyAction"]').handlers.change();
    assert.equal(preferenceAction.querySelector('[name="spotifyTiming"]').disabled, true);
    assert.equal(preferenceAction.querySelector('[name="spotifyDevice"]').disabled, true);
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups[0][0].control, { action: 'customer-preference' });
    serverRules = [{ id: 4, ...saved.rule }];
    await context.window.loadInteractions();
    assert.ok(elements.interactionList.children[0].children[2]);
    elements.interactionList.children[0].children[1].handlers.click();
    elements.interactionTrigger.value = 'schedule';
    elements.interactionTrigger.handlers.change();
    assert.equal(elements.interactionCustomer.disabled, true);
    assert.equal(elements.interactionProduct.disabled, true);
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.match(elements.interactionStatus.textContent, /אינו מזהה לקוח/);
    elements.interactionSteps.children[0].querySelector('[name="spotifyAction"]').value = 'pause';
    elements.interactionSteps.children[0].querySelector('[name="spotifyAction"]').handlers.change();
    elements.interactionScheduleTime.value = '21:30';
    days.forEach((day, index) => { day.checked = index === 1 || index === 5; });
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.equal(saved.rule.trigger, 'schedule');
    assert.deepEqual(saved.rule.triggerConfig, { time: '21:30', days: [1, 5] });
    assert.deepEqual(saved.rule.filters, { customerId: null, productId: null });
    serverRules = [{ id: 5, ...saved.rule }];
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionScheduleTime.value, '21:30');
    assert.deepEqual(days.filter(day => day.checked).map(day => Number(day.value)), [1, 5]);
    elements.interactionTrigger.value = 'low_stock';
    elements.interactionTrigger.handlers.change();
    elements.interactionThreshold.value = '2';
    elements.interactionProduct.value = '5';
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.triggerConfig, { threshold: 2 });
    assert.deepEqual(saved.rule.filters, { customerId: null, productId: 5 });
    elements.interactionNew.handlers.click();
    elements.interactionMessage.checked = true;
    elements.interactionMessage.handlers.change();
    elements.interactionName.value = 'Message response';
    elements.interactionTrigger.value = 'manager_broadcast';
    elements.interactionTrigger.handlers.change();
    assert.equal(elements.interactionThresholdField.hidden, true);
    assert.equal(elements.interactionThreshold.disabled, true);
    assert.equal(elements.interactionMessageMatchField.hidden, false);
    assert.equal(elements.interactionMessageAudienceField.hidden, false);
    elements.interactionMessageMatch.value = 'Hello';
    elements.interactionMessageAudience.value = 'selected';
    const message = elements.interactionSteps.children[0];
    message.querySelector('[name="messageDestination"]').value = 'broadcast';
    message.querySelector('[name="messageText"]').value = 'Reply';
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.triggerConfig, { text: 'Hello', audience: 'selected' });
    assert.deepEqual(saved.rule.groups, [[{ kind: 'message', destination: 'broadcast', text: 'Reply' }]]);
    serverRules = [{ id: 8, ...saved.rule }];
    await context.window.loadInteractions();
    elements.interactionList.children[0].children[1].handlers.click();
    assert.equal(elements.interactionMessage.checked, true);
    assert.equal(elements.interactionMessageMatch.value, 'Hello');
    assert.equal(elements.interactionMessageAudience.value, 'selected');
    assert.equal(elements.interactionSteps.children[0].querySelector('[name="messageText"]').value, 'Reply');
    elements.interactionTrigger.value = 'manager_board';
    elements.interactionTrigger.handlers.change();
    assert.equal(elements.interactionMessageAudienceField.hidden, true);
    assert.equal(elements.interactionThresholdField.hidden, true);
    elements.interactionNew.handlers.click();
    elements.interactionHardware.checked = true;
    elements.interactionHardware.handlers.change();
    elements.interactionName.value = 'Customer color';
    const customerColor = elements.interactionSteps.children[0];
    customerColor.querySelector('[name="type"]').value = 'customer-rgb';
    customerColor.querySelector('[name="type"]').handlers.change();
    customerColor.querySelector('[name="rgbStrip"]').value = '8';
    assert.equal(customerColor.querySelector('[name="duration"]').disabled, true);
    await elements.interactionForm.handlers.submit({ preventDefault() {} });
    assert.deepEqual(saved.rule.groups, [[{ kind: 'customer-rgb', stripId: 8 }]]);
});

test('interaction timing inputs use tenths of a second', () => {
    const view = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const css = fs.readFileSync(require.resolve('../public/css/staff.css'), 'utf8');
    assert.match(css, /#interactionForm\s+\[hidden\]\s*\{\s*display:\s*none\s*!important/);
    assert.match(view, /<section class="staff-section">\s*<h3>אינטראקציות לבקרים ולספוטיפיי<\/h3>/);
    assert.match(view, /<form id="interactionForm" class="hardwarePanel">/);
    assert.match(view, /id="interactionHardware" type="checkbox"/);
    assert.match(view, /id="interactionSpotify" type="checkbox"/);
    assert.match(view, /<summary>הגדרות Spotify<\/summary>/);
    for (const field of ['duration', 'pause', 'fade']) {
        assert.match(view, new RegExp(`<input name="${field}"[^>]*step="0\\.1"`));
    }
});
