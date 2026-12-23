const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const presence = require('../module/html/messageBoard/presence');

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.sessionID = req.get('x-session'); next(); });
app.use('/local/presence', presence.router);
app.use('/personal/presence', presence.router);
let server;
let base;
const connections = [];

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
    for (const connection of connections) connection.abort();
    server.close();
});

async function connect(route, session) {
    const controller = new AbortController();
    connections.push(controller);
    const response = await fetch(`${base}/${route}/presence`, {
        headers: { 'x-session': session }, signal: controller.signal
    });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    async function read() {
        while (true) {
            const index = buffer.indexOf('\n\n');
            if (index >= 0) {
                const frame = buffer.slice(0, index);
                buffer = buffer.slice(index + 2);
                if (frame.startsWith('data: ')) return JSON.parse(frame.slice(6));
            } else {
                const result = await reader.read();
                if (result.done) throw new Error('Presence stream closed');
                buffer += decoder.decode(result.value, { stream: true });
            }
        }
    }
    return { controller, read, initial: await read() };
}

async function typing(route, session, token, active, sequence, origin = base) {
    return fetch(`${base}/${route}/presence/typing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-session': session, Origin: origin },
        body: JSON.stringify({ token, typing: active, sequence })
    });
}

test('presence counts other tabs across boards, rejects forged updates and handles disconnect and reconnect', async () => {
    const a = await connect('local', 'same-session');
    const b = await connect('personal', 'same-session');
    assert.notEqual(a.initial.id, b.initial.id);
    assert.equal((await typing('local', 'same-session', a.initial.id, true, 0)).status, 204);
    assert.equal((await a.read()).others, 0);
    assert.equal((await b.read()).others, 1);
    const c = await connect('personal', 'another-session');
    assert.equal(c.initial.others, 1);
    assert.equal((await typing('local', 'another-session', a.initial.id, false, 1)).status, 404);
    assert.equal((await typing('local', 'same-session', a.initial.id, false, 1, 'https://other.invalid')).status, 403);
    assert.equal((await typing('personal', 'same-session', b.initial.id, true, 0)).status, 204);
    assert.equal((await a.read()).others, 1);
    assert.equal((await b.read()).others, 1);
    assert.equal((await c.read()).others, 2);
    assert.equal((await typing('local', 'same-session', a.initial.id, false, 0)).status, 204);
    b.controller.abort();
    assert.equal((await a.read()).others, 0);
    assert.equal((await c.read()).others, 1);
    const reconnected = await connect('personal', 'same-session');
    assert.equal(reconnected.initial.others, 1);
    assert.notEqual(reconnected.initial.id, b.initial.id);
    a.controller.abort();
    assert.equal((await c.read()).others, 0);
    assert.equal((await reconnected.read()).others, 0);
    c.controller.abort();
    reconnected.controller.abort();
});

test('new clients see independent bot activity and stale typing expires', { timeout: 18000 }, async () => {
    const a = await connect('local', 'a');
    presence.setBotTyping('chatbot', true);
    presence.setBotTyping('painter', true, 2);
    assert.equal((await a.read()).chatbot, true);
    assert.equal((await a.read()).painter, true);
    const b = await connect('personal', 'b');
    assert.equal(b.initial.chatbot, true);
    assert.equal(b.initial.painter, true);
    assert.equal(b.initial.painterMode, 2);
    presence.setBotTyping('chatbot', false);
    const changed = await b.read();
    assert.equal(changed.chatbot, false);
    assert.equal(changed.painter, true);
    await a.read();
    assert.equal((await typing('local', 'a', a.initial.id, true, 0)).status, 204);
    await a.read();
    assert.equal((await b.read()).others, 1);
    assert.equal((await b.read()).others, 0);
    await a.read();
    presence.setBotTyping('painter', false);
    await a.read();
    await b.read();
    a.controller.abort();
    b.controller.abort();
});
