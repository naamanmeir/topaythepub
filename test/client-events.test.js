const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
mock('../module/session/sessionClass', () => (req, res, next) => next());
mock('../module/database/db', {});
mock('../module/logger', {
    clientLogger: { clientRegistered() {}, clientUnregistered() {} },
    errorLogger: { error() {} }
});
const events = require('../routes/router_client_events');
const app = express();
app.use('/events', events);

test('disconnecting one live-events client leaves the others connected', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/events`;
    const controllers = Array.from({ length: 3 }, () => new AbortController());
    try {
        const responses = await Promise.all(controllers.map(controller => fetch(base, { signal: controller.signal })));
        const readers = responses.map(response => response.body.getReader());
        await Promise.all(readers.map(reader => reader.read()));
        assert.equal((await (await fetch(`${base}/status`)).json()).clients, 3);
        controllers[0].abort();
        for (let i = 0; i < 100; i++) {
            if ((await (await fetch(`${base}/status`)).json()).clients === 2) break;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal((await (await fetch(`${base}/status`)).json()).clients, 2);
        events.sendEvents('reloadPosts');
        for (const reader of readers.slice(1)) {
            let content = '';
            while (!content.includes('reloadPosts')) {
                const message = await reader.read();
                content += new TextDecoder().decode(message.value);
            }
        }
    } finally {
        controllers.forEach(controller => controller.abort());
        server.close();
    }
});
