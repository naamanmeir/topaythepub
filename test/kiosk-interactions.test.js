const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');

function mock(file, exports) {
    const id = require.resolve(file);
    require.cache[id] = { id, filename: id, loaded: true, exports };
}
let failOrder = false;
let failInteraction = false;
const events = [];
mock('../module/database/db', {
    dbGetProductDetailsById: async id => [{ itemname: `Item ${id}`, price: 5 }],
    dbGetClientDetailsById: async () => [{ name: 'Customer' }],
    dbPlaceLegacyOrder: async () => {
        if (failOrder) throw new Error('test order failure');
        return { insertId: 42n, orderCount: 2 };
    },
    dbDeleteLastOrderById: async (id, { unpaidOnly, onDeleted }) => {
        if (id === 4) return 'no such order';
        if (id === 5 && unpaidOnly) return 'order already paid';
        onDeleted({ orderid: 41, info: '<Beer> - 2, ', sum: 10 });
        return 'deleted';
    }
});
mock('../module/hardware/interactions', { triggerOrder: async event => {
    if (failInteraction) throw new Error('test interaction failure');
    events.push(event);
}, triggerEvent: async (type, event) => { deletions.push({ type, ...event }); } });
const deletions = [];
mock('../module/localization/LocalizationService', {
    getMessages: () => ({ ui: [{ orderConfirmCurrency: '₪' }],
        client: [{ orderDeleteResponse1: 'Removed', orderDeleteNone: 'Nothing to remove', orderDeletePaid: 'Already paid' }] })
});
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.session = {}; req.sessionID = 'kiosk-session'; next(); });
app.use('/client', require('../routes/router_client'));

test('deleting the last order replies with the configured message and the deleted details', async t => {
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const remove = async id => (await fetch(`http://127.0.0.1:${server.address().port}/client/deleteLastOrder`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })).json();
    const message = await remove(3);
    for (const part of ['orderRemoved', 'Removed', '<span>&lt;Beer&gt;</span><strong>× 2</strong>', '₪10', 'Customer (3)']) {
        assert.ok(message.includes(part), part);
    }
    assert.deepEqual(await remove(4), { notice: 'Nothing to remove' });
    assert.deepEqual(await remove(5), { notice: 'Already paid' });
    assert.deepEqual(deletions, [{ type: 'order_delete', customerId: 3, orderId: 41, sessionId: 'kiosk-session' }]);
});

test('the confirmation window offers no delete button for a paid order', () => {
    const { buildHtml } = require('../module/html/content/orderDeleteConfirm');
    const build = sign => buildHtml({ orderDeletePaid: 'Already paid' }, {}, {}, { orderId: 1, sign });
    assert.match(build(0), /deleteOrderConfirmButtonYes/);
    assert.match(build(1), /Already paid/);
    assert.doesNotMatch(build(1), /deleteOrderConfirmButtonYes/);
});

test('kiosk orders trigger only after a successful commit without affecting the order response', async t => {
    t.mock.method(console, 'error', () => {});
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const endpoint = `http://127.0.0.1:${server.address().port}/client/placeOrder`;
    const post = () => fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 3, order: { 5: 2, 6: 1 } }) });
    assert.equal((await post()).status, 200);
    assert.deepEqual(events, [{ orderId: 42, customerId: 3, total: 15, orderCount: 2, sessionId: 'kiosk-session', productIds: [5, 6] }]);
    failOrder = true;
    assert.equal((await post()).status, 500);
    assert.equal(events.length, 1);
    failOrder = false;
    failInteraction = true;
    assert.equal((await post()).status, 200);
});
