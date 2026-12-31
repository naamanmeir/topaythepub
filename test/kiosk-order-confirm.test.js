const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture() {
    const source = fs.readFileSync(require.resolve('../public/js/script_content'), 'utf8');
    let resolveReview;
    let resolveOrder;
    const requests = [];
    const controls = {};
    function element() {
        return {
            disabled: false, style: {}, handlers: {},
            addEventListener(name, callback, options) { this.handlers[name] = { callback, once: options?.once }; },
            fire(name, event = {}) {
                const handler = this.handlers[name];
                if (!handler) return;
                if (handler.once) delete this.handlers[name];
                return handler.callback(event);
            },
            focus() {}, setAttribute() {}, appendChild(child) { this.notice = child; }
        };
    }
    const dialog = Object.assign(element(), {
        querySelector(selector) { return controls[selector] ||= element(); },
        showModal() { this.modal = true; }, close() { this.modal = false; }, remove() { this.removed = true; }
    });
    const messages = [];
    const hints = [];
    const context = {
        showFieldHint: (...args) => hints.push(args),
        buttonOrder: element(), divFullPage: { inert: false },
        document: { createElement: tag => tag === 'dialog' ? dialog : element(), body: { appendChild() {} },
            getElementsByClassName: () => [] },
        currentUserLogged: { id: 1 },
        messageError: { orderNoOrderData: 'configured empty', orderNoLoggedUSer: 'login',
            orderPrepareFailed: 'preparation failed', orderSubmitUncertain: 'ask staff' },
        messageUi: { orderConfirmTitle: 'Confirm' },
        fetch: (url, options) => {
            requests.push({ url, options });
            return new Promise(resolve => {
                if (url.includes('requestOrderPage')) resolveReview = resolve;
                else resolveOrder = resolve;
            });
        },
        getRequest() {}, resetAutoLogout() {},
        openMessageWindow: (...args) => messages.push(args),
        window: {}, console: { error() {} },
        orderComplete: result => { context.completed = result; }
    };
    vm.runInNewContext('let orderData = {}; let orderBusy = false; let orderConfirmWindow;', context);
    vm.runInNewContext(source.slice(source.indexOf('function orderManage('), source.indexOf('function orderClear()')), context);
    vm.runInNewContext(source.slice(source.indexOf('function orderClear()'), source.indexOf('function orderComplete(')), context);
    vm.runInNewContext(source.slice(source.indexOf('function buttonOrderClick()'), source.indexOf('//---------------------- LOGIN INTERACTIONS')), context);
    return { context, dialog, controls, messages, hints, requests,
        setCart: () => vm.runInNewContext('orderData = { 7: 1 }', context),
        review: response => resolveReview(response), order: response => resolveOrder(response) };
}
const response = data => ({ ok: true, json: async () => data });
const flush = () => new Promise(resolve => setImmediate(resolve));

test('missing name or items points at the field instead of opening a popup', () => {
    const f = fixture();
    f.context.buttonOrderClick();
    f.context.currentUserLogged = null;
    f.context.buttonOrderClick();
    assert.deepEqual(f.hints, [['configured empty', 'items'], ['login', 'name']]);
    assert.equal(f.messages.length, 0);
    assert.equal(f.requests.length, 0);
});

test('repeated order clicks and confirmations create only one order; cancellation unlocks', async () => {
    const f = fixture();
    f.setCart();
    f.context.buttonOrderClick();
    f.context.buttonOrderClick();
    assert.equal(f.requests.length, 1);
    assert.equal(f.context.divFullPage.inert, true);
    const order = JSON.parse(f.requests[0].options.body);
    f.review(response({ html: '<div>review</div>', orderData: order }));
    await flush();
    assert.equal(f.dialog.modal, true);
    let prevented = false;
    f.dialog.fire('cancel', { preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    f.context.buttonOrderClick();
    assert.equal(f.requests.length, 1);
    f.controls['#orderConfirmButtonNo'].fire('click');
    assert.equal(f.context.divFullPage.inert, false);
    f.setCart();
    f.context.buttonOrderClick();
    f.review(response({ html: '<div>review</div>', orderData: order }));
    await flush();
    const yes = f.controls['#orderConfirmButtonYes'];
    const submission = yes.fire('click');
    yes.fire('click');
    f.controls['#orderConfirmButtonNo'].fire('click');
    f.controls['#orderConfirmCloseButton'].fire('click');
    f.context.buttonOrderClick();
    assert.equal(f.context.divFullPage.inert, true);
    assert.equal(f.requests.filter(request => request.url.includes('placeOrder')).length, 1);
    f.order(response('done'));
    await submission;
    assert.equal(f.context.completed, 'done');
    assert.equal(f.context.divFullPage.inert, false);
});

test('uncertain submission remains locked rather than retrying the order', async () => {
    const f = fixture();
    f.setCart();
    f.context.buttonOrderClick();
    const order = JSON.parse(f.requests[0].options.body);
    f.review(response({ html: 'review', orderData: order }));
    await flush();
    const yes = f.controls['#orderConfirmButtonYes'];
    const submission = yes.fire('click');
    f.order({ ok: false, status: 500 });
    await submission;
    assert.equal(f.dialog.notice.textContent, 'ask staff');
    assert.equal(f.context.divFullPage.inert, true);
    assert.equal(yes.disabled, true);
    f.context.buttonOrderClick();
    assert.equal(f.requests.filter(request => request.url.includes('placeOrder')).length, 1);
});

test('the order success card escapes customer and product names', () => {
    const { buildHtml } = require('../module/html/content/orderComplete');
    const html = buildHtml({}, {}, { name: '<b>Eve</b>', items: [{ name: '<img>', quantity: 2 }], total: 10 });
    assert.doesNotMatch(html, /<b>|<img>/);
    assert.match(html, /&lt;b&gt;Eve/);
});

test('failed confirmation preparation unlocks the cart and displays the error', async () => {
    const f = fixture();
    f.setCart();
    f.context.buttonOrderClick();
    f.review(response({ errorClient: 'quantity error' }));
    await flush();
    assert.equal(f.messages[0][0], 'quantity error');
    assert.equal(f.context.divFullPage.inert, false);
    assert.equal(f.context.buttonOrder.disabled, false);
    f.context.buttonOrderClick();
    assert.equal(f.requests.length, 2);
});
