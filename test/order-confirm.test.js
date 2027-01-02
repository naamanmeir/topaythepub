const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const shared = require('../public/js/order-confirm');
const kiosk = require('../module/html/content/orderConfirm');
const ui = require('../module/localization/LocalizationService').getMessages('en').ui[0];

test('kiosk and personal confirmation share item, account and button markup with escaped customer data', () => {
    const profile = { name: '<b>Alice</b>', nick: '"Ali"', account: 10 };
    const item = { quantity: 2, name: '<Tea>', price: 7, sum: 14, image: null };
    const html = shared.buildHtml(ui, profile, [item], 14);
    assert.equal(kiosk.buildHtml(ui, profile, [[2, '<Tea>', 7, 14, 'missing.png']], 14), html);
    assert.match(html, /2 × &lt;Tea&gt;/);
    assert.match(html, /&lt;b&gt;Alice&lt;\/b&gt;/);
    assert.match(html, /&quot;Ali&quot;/);
    assert.match(html, /<b>10<\/b>/);
    assert.match(html, /₪14/);
    assert.ok(html.indexOf('id="orderConfirmButtonYes"') < html.indexOf('id="orderConfirmButtonNo"'));
    const image = shared.buildHtml(ui, profile, [{ ...item, image: '/personal/api/product-image/5' }], 14);
    assert.match(image, /<img src="\/personal\/api\/product-image\/5" alt="">/);
});

test('refreshing confirmation updates labels and rows without replacing focused controls', () => {
    const nodes = {};
    const dialog = { querySelector: selector => nodes[selector] ||= {
        setAttribute(name, value) { this[name] = value; }
    } };
    const yes = dialog.querySelector('#orderConfirmButtonYes');
    const handler = () => {};
    yes.onclick = handler;
    shared.update(dialog, ui, { name: 'Alice', nick: 'Ali', account: 10 }, [], 0);
    const he = require('../module/localization/LocalizationService').getMessages('he').ui[0];
    shared.update(dialog, he, { name: 'Alice', nick: 'Ali', account: 10 },
        [{ quantity: 3, name: 'Tea', price: 7, sum: 21 }], 21);
    assert.equal(dialog.querySelector('#orderConfirmButtonYes'), yes);
    assert.equal(yes.onclick, handler);
    assert.equal(yes.textContent, he.orderConfirmButtonYes);
    assert.equal(nodes['#orderConfirmCloseButton']['aria-label'], he.orderConfirmButtonNo);
    assert.match(nodes['.orderConfirmItems'].innerHTML, /3 × Tea/);
    assert.match(nodes['.orderConfirmTotal'].innerHTML, /₪21/);
});

function personalReview() {
    const source = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const controls = {};
    const calls = [];
    const notices = [];
    const storage = new Map();
    let focused;
    const $ = id => controls[id] ||= {
        hidden: true, handlers: {}, replaceChildren() {},
        setAttribute(name, value) { this[name] = value; },
        focus() { focused = id; },
        addEventListener(name, handler) { this.handlers[name] = handler; }
    };
    const dialog = $('review');
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    const context = {
        $, client: { id: 1, name: 'Alice', nick: 'Ali', account: 10, balance: 12 },
        cart: { 5: 2 }, products: [{ id: 5, name: 'Tea', price: 7, image: '/personal/api/product-image/5' }],
        busy: false, pending: null, personalConfig: { orderingEnabled: true, ui,
            client: require('../module/localization/LocalizationService').getMessages('en').client[0] },
        t: key => key, money: String, pendingKey: () => 'order-1',
        crypto: { randomUUID: () => 'saved-request-id' },
        localStorage: { setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
        window: { orderConfirm: { update: (...args) => calls.push(args) },
            orderReceipt: require('../public/js/order-receipt'), productCard: { render() {} } },
        showPersonalReceipt: html => { context.receipt = html; },
        showNotice: message => notices.push(message), console: { error() {} },
        refreshPersonalProducts: async () => {}, showRegistration: async () => {}
    };
    context.api = async path => path === 'session' ? { client: context.client } : { orderId: 44 };
    vm.runInNewContext(source.slice(source.indexOf('function cartItems()'),
        source.indexOf('async function refreshPersonalProducts()')), context);
    vm.runInNewContext(source.slice(source.indexOf("$('reviewButton').onclick"),
        source.indexOf("$('logout').onclick")), context);
    return { context, controls, dialog, calls, notices, storage, focused: () => focused };
}

test('personal review opens a modal with kiosk rows and payer number and cancellation preserves the cart', () => {
    const f = personalReview();
    f.controls.reviewButton.onclick();
    assert.equal(f.dialog.open, true);
    assert.equal(f.focused(), 'orderConfirmButtonNo');
    const [, labels, profile, items, total] = f.calls.at(-1);
    assert.equal(labels, ui);
    assert.equal(profile.account, 10);
    assert.equal(total, 14);
    assert.equal(items[0].image, '/personal/api/product-image/5');
    assert.equal(items[0].sum, 14);
    f.controls.orderConfirmCloseButton.onclick();
    assert.equal(f.dialog.open, false);
    assert.equal(f.dialog.hidden, true);
    assert.equal(f.context.cart[5], 2);
    assert.equal(f.focused(), 'reviewButton');
});

test('personal quantity and status refreshes do not redraw a closed confirmation', () => {
    const f = personalReview();
    f.context.renderShop();
    assert.equal(f.calls.length, 0);
    f.controls.reviewButton.onclick();
    assert.equal(f.calls.length, 1);
    f.controls.orderConfirmButtonNo.onclick();
    f.context.renderShop();
    assert.equal(f.calls.length, 1);
});

test('personal submission stays modal and locked while busy and retries use the same saved request', async () => {
    const f = personalReview();
    const requests = [];
    let rejectOrder;
    f.context.api = (path, options) => {
        if (path === 'session') return Promise.resolve({ client: f.context.client });
        requests.push(JSON.parse(options.body));
        return new Promise((resolve, reject) => { rejectOrder = reject; });
    };
    f.controls.reviewButton.onclick();
    const submission = f.controls.orderConfirmButtonYes.onclick();
    await f.controls.orderConfirmButtonYes.onclick();
    f.controls.orderConfirmButtonNo.onclick();
    let prevented = false;
    f.dialog.handlers.cancel({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(f.dialog.open, true);
    assert.equal(f.controls.orderConfirmButtonYes.disabled, true);
    assert.equal(f.controls.orderConfirmCloseButton.disabled, true);
    assert.equal(requests.length, 1);
    rejectOrder(new Error('offline'));
    await submission;
    assert.equal(f.notices.at(-1), 'pending');
    assert.equal(f.controls.orderConfirmButtonYes.disabled, false);
    assert.equal(f.controls.orderConfirmButtonNo.disabled, true);
    f.controls.orderConfirmCloseButton.onclick();
    assert.equal(f.dialog.open, true);
    const saved = JSON.parse(f.storage.get('order-1'));
    assert.equal(saved.display[0].image, '/personal/api/product-image/5');
    f.context.api = async (path, options) => {
        if (path === 'session') return { client: f.context.client };
        requests.push(JSON.parse(options.body));
        return { orderId: 44, total: 14 };
    };
    await f.controls.orderConfirmButtonYes.onclick();
    assert.deepEqual(requests[0], requests[1]);
    assert.deepEqual(requests[1].items, [{ id: 5, quantity: 2, expectedPrice: 7 }]);
    assert.equal(f.context.pending, null);
    assert.equal(f.storage.size, 0);
    assert.equal(f.dialog.open, false);
    assert.match(f.context.receipt, /class="orderSuccess"/);
    assert.match(f.context.receipt, /₪14/);
});

test('changed orders close the personal review; storage failures do not submit an unsaved request', async () => {
    const f = personalReview();
    f.controls.reviewButton.onclick();
    f.context.api = async () => { throw Object.assign(new Error('order_changed'), { status: 409 }); };
    await f.controls.orderConfirmButtonYes.onclick();
    assert.equal(f.dialog.open, false);
    assert.equal(f.context.pending, null);
    assert.equal(f.storage.size, 0);
    assert.equal(f.notices.at(-1), 'changed');

    const blocked = personalReview();
    blocked.controls.reviewButton.onclick();
    blocked.context.localStorage.setItem = () => { throw new Error('storage unavailable'); };
    let requests = 0;
    blocked.context.api = async () => { requests++; };
    await blocked.controls.orderConfirmButtonYes.onclick();
    assert.equal(requests, 0);
    assert.equal(blocked.context.pending, null);
    assert.equal(blocked.dialog.open, true);
    assert.equal(blocked.notices.at(-1), 'storage');
});
