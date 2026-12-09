const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dbPath = require.resolve('../module/database/db');
const eventsPath = require.resolve('../routes/router_client_events');
const functions = require('../module/utils/functions');
const originalImages = functions.itemImgArray;
const updates = [];
const events = [];
let result = { affectedRows: 1 };

functions.itemImgArray = () => ['1.png', 'beer, #1.png'];
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbEditProductImage: async (id, filename) => {
            updates.push([id, filename]);
            if (result instanceof Error) throw result;
            return result;
        }
    }
};
require.cache[eventsPath] = {
    id: eventsPath, filename: eventsPath, loaded: true,
    exports: { sendEvents: event => events.push(event) }
};

const app = express();
app.use(express.json());
app.use('/manage', require('../routes/router_manage'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/manage/product-image/`;
});

test.after(() => {
    functions.itemImgArray = originalImages;
    server.close();
});

async function update(id, filename) {
    return fetch(base + id, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename })
    });
}

test('updates only the selected product image and notifies clients', async () => {
    const response = await update(12, 'beer, #1.png');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
    assert.deepEqual(updates, [[12, 'beer, #1.png']]);
    assert.deepEqual(events, ['reloadItems']);
});

test('rejects invalid products and filenames outside the image pool', async () => {
    for (const [id, filename] of [['0', '1.png'], ['abc', '1.png'], ['1', '../1.png']]) {
        assert.equal((await update(id, filename)).status, 400);
    }
    assert.equal(updates.length, 1);
    assert.equal(events.length, 1);
});

test('reports missing products and database failures without notifying clients', async () => {
    result = { affectedRows: 0 };
    assert.equal((await update(999, '1.png')).status, 404);
    result = new Error('test database failure');
    assert.equal((await update(12, '1.png')).status, 500);
    assert.equal(events.length, 1);
});
