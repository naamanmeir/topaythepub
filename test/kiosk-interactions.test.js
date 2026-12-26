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
        return { insertId: 42n };
    }
});
mock('../module/hardware/interactions', { triggerOrder: async event => {
    if (failInteraction) throw new Error('test interaction failure');
    events.push(event);
} });
mock('../module/localization/LocalizationService', {
    getMessages: () => ({ client: [{}] })
});
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.session = {}; next(); });
app.use('/client', require('../routes/router_client'));

test('kiosk orders trigger only after a successful commit without affecting the order response', async t => {
    t.mock.method(console, 'error', () => {});
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const endpoint = `http://127.0.0.1:${server.address().port}/client/placeOrder`;
    const post = () => fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 3, order: { 5: 2, 6: 1 } }) });
    assert.equal((await post()).status, 200);
    assert.deepEqual(events, [{ orderId: 42, customerId: 3, productIds: [5, 6] }]);
    failOrder = true;
    assert.equal((await post()).status, 500);
    assert.equal(events.length, 1);
    failOrder = false;
    failInteraction = true;
    assert.equal((await post()).status, 200);
});
