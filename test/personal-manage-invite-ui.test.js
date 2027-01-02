const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
    const elements = new Map();
    function element() {
        const item = {
            value: '', textContent: '', disabled: false, children: [], handlers: {},
            addEventListener(type, handler) { this.handlers[type] = handler; },
            replaceChildren(...children) { this.children = children; this.textContent = ''; },
            append(...children) { this.children.push(...children); },
            insertBefore(child, reference) {
                const index = this.children.indexOf(reference);
                this.children.splice(index < 0 ? this.children.length : index, 0, child);
            },
            setAttribute(name, value) { this[name] = value; },
            reportValidity() { return true; },
            select() {}, focus() {}
        };
        Object.defineProperty(item, 'id', { set(id) { elements.set(id, item); } });
        return item;
    }
    const get = id => {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
    };
    const requests = [];
    const timers = new Map();
    let timerId = 0;
    let copy;
    const context = {
        window: {},
        document: { getElementById: get, createElement: element },
        location: { origin: 'https://pub.example' },
        navigator: { clipboard: { writeText: async text => { copy = text; } } },
        console,
        setTimeout: fn => { timers.set(++timerId, fn); return timerId; },
        clearTimeout: id => timers.delete(id),
        fetch: async (url, options) => {
            if (url.includes('customers?q=')) {
                return { ok: true, json: async () => [{ id: 1, name: 'Alice', nick: 'Ali' }, { id: 2, name: 'Bob', nick: '' }] };
            }
            if (url.includes('/customer/')) return new Promise(() => {});
            return new Promise(resolve => requests.push({ url, body: JSON.parse(options.body), resolve }));
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/customer-picker.js'), 'utf8'), context);
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/personal-manage.js'), 'utf8'), context);
    return {
        get, requests,
        runTimers: async () => {
            const pending = [...timers.values()];
            timers.clear();
            await Promise.all(pending.map(fn => fn()));
        },
        copied: () => copy,
        selectCustomer: id => context.selectPersonalCustomer(id)
    };
}

test('link creation is first, before customer options and general settings', () => {
    const html = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const personal = html.split('id="personalSettings"')[1].split('id="chatbot"')[0];
    assert.ok(personal.indexOf('id="personalInviteSection"') < personal.indexOf('id="personalCustomerSection"'));
    assert.ok(personal.indexOf('id="personalCustomerSection"') < personal.indexOf('id="personalSettingsForm"'));
    assert.match(personal, /id="personalInviteSection" open/);
});

test('manager selects a customer and creates and copies a link independently of customer settings', async () => {
    const { get, requests, runTimers, copied } = setup();
    const search = get('personalInviteSearch');
    search.value = 'Al';
    search.handlers.input();
    await runTimers();
    get('personalInviteResults').children[0].onclick();
    assert.equal(search.value, 'Alice (Ali)');
    assert.equal(get('personalInvite').disabled, false);
    get('personalCustomerSearch').value = 'Bob';
    get('personalCustomerSearch').handlers.input();
    get('personalInviteHours').value = '48';
    const pending = get('personalInvite').handlers.click();
    assert.deepEqual(requests[0].body, { clientId: 1, hours: 48 });
    assert.equal(get('personalInvite').disabled, true);
    requests[0].resolve({ ok: true, json: async () => ({ token: 'secret' }) });
    await pending;
    assert.equal(get('personalInviteLink').value, 'https://pub.example/personal/#invite=secret');
    await get('personalCopyInvite').handlers.click();
    assert.equal(copied(), 'https://pub.example/personal/#invite=secret');
    get('personalInviteHours').value = '72';
    get('personalInviteHours').handlers.input();
    assert.equal(get('personalInviteLink').value, '');
});

test('changing the selected customer clears the link and ignores stale creation responses', async () => {
    const { get, requests, runTimers } = setup();
    const search = get('personalInviteSearch');
    search.value = 'Al';
    search.handlers.input();
    await runTimers();
    get('personalInviteResults').children[0].onclick();
    get('personalInviteHours').value = '24';
    const pending = get('personalInvite').handlers.click();
    search.value = 'Bo';
    search.handlers.input();
    assert.equal(get('personalInvite').disabled, true);
    assert.equal(get('personalInviteLink').value, '');
    await runTimers();
    get('personalInviteResults').children[1].onclick();
    requests[0].resolve({ ok: true, json: async () => ({ token: 'old' }) });
    await pending;
    assert.equal(get('personalInviteLink').value, '');
    assert.equal(get('personalInvite').disabled, false);
    const next = get('personalInvite').handlers.click();
    assert.equal(requests[1].body.clientId, 2);
    requests[1].resolve({ ok: true, json: async () => ({ token: 'new' }) });
    await next;
    assert.match(get('personalInviteLink').value, /#invite=new$/);
});

test('selected customer can create and copy a fresh single-use link', async () => {
    const { get, requests, copied, selectCustomer } = setup();
    selectCustomer(2);
    get('personalCustomerInviteHours').value = '48';
    const pending = get('personalCustomerInvite').handlers.click();
    assert.deepEqual(requests[0].body, { clientId: 2, hours: 48 });
    requests[0].resolve({ ok: true, json: async () => ({ token: 'new-link' }) });
    await pending;
    assert.equal(get('personalCustomerInviteLink').value, 'https://pub.example/personal/#invite=new-link');
    await get('personalCustomerCopyInvite').handlers.click();
    assert.equal(copied(), 'https://pub.example/personal/#invite=new-link');
    get('personalCustomerInviteHours').handlers.input();
    assert.equal(get('personalCustomerInviteLink').value, '');
});

test('customer link is cleared on search and stale invitation responses cannot appear for another customer', async () => {
    const { get, requests, selectCustomer } = setup();
    selectCustomer(1);
    const pending = get('personalCustomerInvite').handlers.click();
    get('personalCustomerSearch').handlers.input();
    assert.equal(get('personalCustomerInvite').disabled, true);
    assert.equal(get('personalCustomerPanel').hidden, true);
    selectCustomer(2);
    requests[0].resolve({ ok: true, json: async () => ({ token: 'old-link' }) });
    await pending;
    assert.equal(get('personalCustomerInviteLink').value, '');
    assert.equal(get('personalCustomerInvite').disabled, false);
    const next = get('personalCustomerInvite').handlers.click();
    assert.equal(requests[1].body.clientId, 2);
    requests[1].resolve({ ok: false, status: 403 });
    await next;
    assert.match(get('personalCustomerInviteStatus').textContent, /נכשלה/);
});
