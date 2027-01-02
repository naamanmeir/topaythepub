const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const receipt = require('../public/js/order-receipt');
const messages = require('../module/localization/LocalizationService').getMessages('en');
const ui = messages.ui[0];
const labels = messages.client[0];

test('kiosk and personal receipts share escaped customer data, totals and comma-containing products', () => {
    const order = { name: '<Alice>', items: [{ name: '<Tea>', quantity: 2 }], total: 14 };
    const completed = receipt.complete(labels, ui, order);
    assert.equal(require('../module/html/content/orderComplete').buildHtml(labels, ui, order), completed);
    assert.match(completed, /&lt;Alice&gt;/);
    assert.match(completed, /&lt;Tea&gt;/);
    assert.match(completed, /₪14/);
    const deleted = { name: '<Alice>', clientId: 3, info: 'Tea, green - 2, <Coffee> - 1, ', total: 21 };
    const html = receipt.deleted(labels, ui, deleted);
    assert.equal(require('../module/html/content/orderDeleted').buildHtml(labels, ui, deleted), html);
    assert.equal([...html.matchAll(/<li>/g)].length, 2);
    assert.match(html, /Tea, green/);
    assert.match(html, /&lt;Coffee&gt;/);
    assert.match(html, /&lt;Alice&gt; \(3\)/);
});

test('shared deletion review preserves kiosk paid-order restrictions and personal deletion permissions', () => {
    const customer = { name: '<Alice>', account: 10 };
    const order = { orderId: 44, info: '<Tea>', sum: 7, time: '2027-01-02', sign: 1 };
    const kiosk = require('../module/html/content/orderDeleteConfirm');
    assert.doesNotMatch(kiosk.buildHtml(labels, ui, customer, order), /id="deleteOrderConfirmButtonYes"/);
    const personal = receipt.deleteConfirm(labels, ui, customer, order, true);
    assert.match(personal, /id="deleteOrderConfirmButtonYes"/);
    assert.doesNotMatch(personal, /already paid, so it cannot be deleted/);
    assert.match(personal, /&lt;Tea&gt;/);
    assert.match(personal, /&lt;Alice&gt;/);
    assert.match(personal, /2027-01-02/);
    assert.match(personal, /₪7/);
    assert.match(personal, /id="deleteOrderConfirmTitle">Delete last order/);
    assert.match(personal, /class="orderConfirmItems deleteConfirmItems"/);
    assert.match(personal, /id="deleteOrderConfirmCloseButton"/);
    assert.equal(receipt.deleteConfirm(labels, ui, customer, { ...order, sign: 0 }),
        kiosk.buildHtml(labels, ui, customer, { ...order, sign: 0 }));
    assert.doesNotMatch(receipt.deleteConfirm(labels, ui, customer, {}), /id="deleteOrderConfirmButtonYes"/);
});

function personalDeletion() {
    const source = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const controls = {};
    const $ = id => controls[id] ||= {
        hidden: true, handlers: {}, focus() {}, setAttribute() {},
        addEventListener(name, callback) { this.handlers[name] = callback; },
        querySelector(selector) { return selector.startsWith('#') ? $(selector.slice(1)) : this.status; },
        append(status) { this.status = status; }
    };
    const dialog = $('deleteReview');
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    const context = {
        $, client: { id: 1, name: 'Alice', account: 10 }, pending: null, deletingPersonalOrder: false,
        accountOrders: [{ id: 44, info: 'Old item', sum: 7, sign: 1, time: '2027-01-02' }],
        personalConfig: { ui, client: labels }, window: { orderReceipt: receipt },
        t: key => key, console: { error() {} }, showNotice() {}, renderShop() {},
        document: { createElement: () => ({ setAttribute() {} }) },
        showPersonalReceipt: html => { context.receipt = html; },
        showRegistration: async () => { context.client = null; },
        loadPersonalAccount: async () => { $('deleteLastOrder').disabled = false; }
    };
    context.api = async path => path === 'session' ? { client: context.client } :
        { ok: true, orderId: 44, info: 'Actual tea - 2, ', total: 14 };
    vm.runInNewContext(source.slice(source.indexOf("$('deleteLastOrder').onclick"), source.lastIndexOf('start();')), context);
    return { context, controls, dialog };
}

test('personal deletion locks the modal and uses committed receipt data even when account refresh fails', async () => {
    const f = personalDeletion();
    let resolve;
    let writes = 0;
    f.context.api = (path, options) => {
        if (path === 'session') return Promise.reject(new Error('refresh failed'));
        writes++;
        assert.deepEqual(JSON.parse(options.body), { orderId: 44 });
        return new Promise(done => { resolve = done; });
    };
    f.controls.deleteLastOrder.onclick();
    assert.equal(f.dialog.open, true);
    const deleting = f.controls.deleteOrderConfirmButtonYes.onclick();
    await f.controls.deleteOrderConfirmButtonYes.onclick();
    f.controls.deleteOrderConfirmButtonNo.onclick();
    f.dialog.oncancel({ preventDefault() {} });
    assert.equal(f.dialog.open, true);
    assert.equal(f.controls.deleteOrderConfirmButtonNo.disabled, true);
    assert.equal(f.controls.deleteOrderConfirmCloseButton.disabled, true);
    f.controls.deleteOrderConfirmCloseButton.onclick();
    assert.equal(f.dialog.open, true);
    assert.equal(writes, 1);
    resolve({ ok: true, info: 'Actual tea - 2, ', total: 14 });
    await deleting;
    assert.equal(f.dialog.open, false);
    assert.match(f.context.receipt, /Actual tea/);
    assert.doesNotMatch(f.context.receipt, /Old item/);
    assert.match(f.context.receipt, /₪14/);
    assert.equal(f.controls.accountStatus.textContent, 'orderDeletedRefresh');
    assert.equal(f.controls.deleteLastOrder.disabled, true);
});

test('stale deletion displays its error inside the modal and remains read-only until refreshed', async () => {
    const f = personalDeletion();
    f.context.api = async () => { throw Object.assign(new Error('changed'), { status: 409 }); };
    f.controls.deleteLastOrder.onclick();
    await f.controls.deleteOrderConfirmButtonYes.onclick();
    assert.equal(f.dialog.open, true);
    assert.equal(f.dialog.status.textContent, 'deleteChanged');
    assert.equal(f.controls.deleteOrderConfirmButtonYes.disabled, true);
    assert.equal(f.controls.deleteOrderConfirmButtonNo.disabled, false);
    assert.equal(f.context.receipt, undefined);
    f.controls.deleteOrderConfirmButtonNo.onclick();
    assert.equal(f.dialog.open, false);
});

test('Escape in deletion leaves the underlying account window open', () => {
    const f = personalDeletion();
    const source = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    let accountClosed = 0;
    f.context.document.addEventListener = (name, handler) => { f.context.keydown = handler; };
    f.context.closePersonalMenu = () => {};
    f.context.closePersonalAccount = () => { accountClosed++; };
    f.context.$('accountWindow').hidden = false;
    vm.runInNewContext(source.slice(source.indexOf("document.addEventListener('keydown', event => {"),
        source.indexOf('function renderPersonalAccount()')), f.context);
    f.controls.deleteLastOrder.onclick();
    f.context.keydown({ key: 'Escape' });
    f.dialog.oncancel({ preventDefault() {} });
    assert.equal(f.dialog.open, false);
    assert.equal(accountClosed, 0);
});

function kioskDeletion() {
    const source = fs.readFileSync(require.resolve('../public/js/script_content'), 'utf8');
    const controls = {};
    let focus;
    let dialog;
    let accountRefreshes = 0;
    const context = {
        window: { orderReceipt: receipt }, currentUserLogged: { id: 1 }, deletingKioskOrder: false,
        deleteOrderWindow: null, console: { error() {} },
        messageError: { deletePrepareFailed: 'prepare failed', deleteSubmitUncertain: 'ask staff' },
        resetAutoLogout() {}, closeWindows() { throw new Error('The account window must stay open'); },
        onWindowBack(handler) { context.back = handler; }, showOrderNotice(message) { context.notice = message; },
        requestUserPage() { accountRefreshes++; }, openMessageWindow(content) { context.receipt = content; }
    };
    const userWindow = { querySelector: () => ({ focus() { focus = 'deleteOrderButton'; } }) };
    context.userWindow = userWindow;
    context.document = {
        contains: element => element === userWindow || (element === dialog && !dialog.removed),
        body: { appendChild() {} },
        createElement(tag) {
            if (tag !== 'dialog') return { setAttribute() {} };
            dialog = {
                isConnected: true,
                setAttribute(name, value) { this[name] = value; },
                set innerHTML(html) {
                    this.html = html;
                    for (const id of ['deleteOrderConfirmButtonNo', 'deleteOrderConfirmCloseButton', 'deleteOrderConfirmButtonYes']) {
                        if (html.includes(`id="${id}"`)) controls[id] = { focus() { focus = id; } };
                    }
                },
                querySelector: selector => controls[selector.slice(1)] || null,
                querySelectorAll: () => Object.values(controls),
                showModal() { this.open = true; }, close() { this.open = false; },
                remove() { this.removed = true; this.isConnected = false; }, appendChild(status) { this.status = status; }
            };
            return dialog;
        }
    };
    vm.runInNewContext(source.slice(source.indexOf('async function deleteLastOrderConfirm('),
        source.indexOf('function buttonOrderClick()')), context);
    const open = (order = { orderId: 44, info: 'Tea, green - 2, Coffee - 1, ', sum: 21, sign: 0 }) =>
        context.openDeleteOrderConfirm(receipt.deleteConfirm(labels, ui, { name: 'Alice', account: 10 }, order));
    return { context, controls, open, dialog: () => dialog, focus: () => focus, refreshes: () => accountRefreshes };
}

test('kiosk deletion opens a native modal over the account and Escape, close and cancel restore its focus', () => {
    for (const action of ['escape', 'close', 'cancel', 'back']) {
        const f = kioskDeletion();
        f.open();
        const dialog = f.dialog();
        assert.equal(dialog.open, true);
        assert.equal(dialog.className, 'window order-confirm-dialog');
        assert.equal(f.focus(), 'deleteOrderConfirmButtonNo');
        assert.equal(dialog['aria-labelledby'], 'deleteOrderConfirmTitle');
        if (action === 'escape') dialog.oncancel({ preventDefault() {} });
        else if (action === 'back') f.context.back();
        else f.controls[action === 'close' ? 'deleteOrderConfirmCloseButton' : 'deleteOrderConfirmButtonNo'].onclick();
        assert.equal(dialog.open, false);
        assert.equal(dialog.removed, true);
        assert.equal(f.focus(), 'deleteOrderButton');
        assert.equal(f.refreshes(), 0);
    }
    const f = kioskDeletion();
    f.open({ orderId: 44, sign: 1 });
    assert.equal(f.controls.deleteOrderConfirmButtonYes, undefined);
    f.controls.deleteOrderConfirmCloseButton.onclick();
    assert.equal(f.dialog().open, false);
});

test('kiosk deletion locks all dismissal paths, submits once and refreshes only after success', async () => {
    const f = kioskDeletion();
    f.open();
    let resolve;
    let requests = 0;
    f.context.fetch = async (url, options) => {
        requests++;
        assert.equal(url, './client/deleteLastOrder/');
        assert.deepEqual(JSON.parse(options.body), { id: 1 });
        return new Promise(done => { resolve = done; });
    };
    const deleting = f.controls.deleteOrderConfirmButtonYes.onclick();
    await f.controls.deleteOrderConfirmButtonYes.onclick();
    f.controls.deleteOrderConfirmButtonNo.onclick();
    f.controls.deleteOrderConfirmCloseButton.onclick();
    f.dialog().oncancel({ preventDefault() {} });
    f.context.back();
    assert.equal(requests, 1);
    assert.equal(f.dialog().open, true);
    assert.ok(Object.values(f.controls).every(button => button.disabled));
    resolve({ ok: true, json: async () => '<div class="orderSuccess orderRemoved">Deleted</div>' });
    await deleting;
    assert.equal(f.dialog().open, false);
    assert.match(f.context.receipt, /orderRemoved/);
    assert.equal(f.refreshes(), 1);
});

test('kiosk deletion surfaces uncertain outcomes without retrying, but known refusals allow cancellation', async () => {
    const uncertain = kioskDeletion();
    uncertain.open();
    uncertain.context.fetch = async () => { throw new Error('offline'); };
    await uncertain.controls.deleteOrderConfirmButtonYes.onclick();
    uncertain.dialog().oncancel({ preventDefault() {} });
    assert.equal(uncertain.dialog().open, true);
    assert.equal(uncertain.dialog().status.textContent, 'ask staff');
    assert.equal(uncertain.controls.deleteOrderConfirmButtonYes.disabled, true);
    const refused = kioskDeletion();
    refused.open();
    refused.context.fetch = async () => ({ ok: true, json: async () => ({ notice: 'already paid' }) });
    await refused.controls.deleteOrderConfirmButtonYes.onclick();
    assert.equal(refused.dialog().status.textContent, 'already paid');
    assert.equal(refused.controls.deleteOrderConfirmButtonYes.disabled, true);
    assert.equal(refused.controls.deleteOrderConfirmCloseButton.disabled, false);
    refused.controls.deleteOrderConfirmCloseButton.onclick();
    assert.equal(refused.dialog().open, false);
    assert.equal(refused.refreshes(), 0);
});

test('kiosk deletion preparation reports errors and ignores replies after the account closes', async () => {
    const f = kioskDeletion();
    f.context.fetch = async () => { throw new Error('offline'); };
    await f.context.deleteLastOrderConfirm(1);
    assert.equal(f.context.notice, 'prepare failed');
    assert.equal(f.dialog(), undefined);
    f.context.document.contains = () => false;
    f.context.fetch = async () => ({ ok: true, json: async () => receipt.deleteConfirm(labels, ui, {}, {}) });
    await f.context.deleteLastOrderConfirm(1);
    assert.equal(f.dialog(), undefined);
});

test('kiosk ignores a deletion reply after logout removes the dialog and permits a fresh review', async () => {
    const f = kioskDeletion();
    f.open();
    let resolve;
    f.context.fetch = () => new Promise(done => { resolve = done; });
    const deleting = f.controls.deleteOrderConfirmButtonYes.onclick();
    f.dialog().remove();
    resolve({ ok: true, json: async () => 'Deleted' });
    await deleting;
    assert.equal(f.context.receipt, undefined);
    assert.equal(f.refreshes(), 0);
    f.open();
    assert.equal(f.dialog().open, true);
    assert.equal(f.context.deletingKioskOrder, false);
});
