const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const posts = [];
const events = [];
const calls = [];
const errors = [];
let imageFails = false;
let chatFails = false;
let chatGate;
let photoGate;
let chatCalls = 0;
let photoCalls = 0;
let blockedInsert;
let busySettings = { chatbotBusy: { mode: 'during', delaySeconds: 5 }, painterBusy: { mode: 'during', delaySeconds: 5 } };
let boardOverrides = {};
let enabled = { chatbotEnabled: true, painterEnabled: true };
let instructions = { enabled: true, helpTitle: 'Help', items: [{ command: '!wifi', message: 'Wifi is free' }, { command: '!wifi pass', message: 'Password is 1234' }, { command: '!hours', message: 'Open 9-5', send: false }] };
mock('../module/tools/botConfigStore', {
    getBoardSettings: ui => ({ ui: { ...ui, ...boardOverrides }, ...enabled, ...busySettings, lang: 'he', instructions }),
    getSettings: () => ({ instructions }),
    redactSecrets: text => String(text)
});
mock('../module/logger', {
    errorLogger: { error: message => errors.push(message) },
    messageBoardLogger: { clientMessageBoard: () => {} },
    actionsLogger: {}
});
mock('../module/database/db', {
    dbInsertPost: async (post, user, img) => {
        if (blockedInsert && post.endsWith(' rejected')) {
            blockedInsert.entered = true;
            await blockedInsert.promise;
        }
        posts.push({ post, user, img });
    },
    dbGetAllPosts: async () => [],
    dbInsertFact: async fact => { calls.push(['fact', fact]); },
    dbRemoveFact: async () => {},
    dbRemoveAllFacts: async () => {}
});
mock('../routes/router_client_events', { sendEvents: event => events.push(event) });
const chatbot = {
    chatbotIsBusy: 0,
    rewriteAsDavid: async message => {
        if (chatFails) throw new Error('rewrite failure');
        calls.push(['rewrite', message]);
        return `David: ${message}`;
    },
    talkToDavid: async () => {
        chatCalls++;
        if (chatGate) await chatGate.promise;
        if (chatFails) throw new Error('chat failure');
        return 'reply';
    }
};
const photobot = {
    photobotIsBusy: 0,
    askForPhoto: async (mode, input, item) => {
        calls.push(['image', mode, input, item]);
        photoCalls++;
        if (photoGate) await photoGate.promise;
        if (imageFails) throw new Error('image failure');
        return '../photobot/test.png';
    }
};
mock('../module/outsource/chatbot', chatbot);
mock('../module/outsource/photobot', photobot);

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.session = { lang: 'he' }; next(); });
app.use('/local', require('../routes/router_messageBoard'));
app.use('/remote', require('../routes/router_messageRemote'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function submit(route, post) {
    const response = await fetch(`${base}/${route}/insertPost/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ post, user: 1 })
    });
    assert.equal(response.status, 200);
    for (let i = 0; i < 50 && (chatbot.chatbotIsBusy || photobot.photobotIsBusy); i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(chatbot.chatbotIsBusy, 0);
    assert.equal(photobot.photobotIsBusy, 0);
}

for (const route of ['local', 'remote']) {
    test(`${route} board handles picture, painting and product commands`, async () => {
        calls.length = 0;
        const presence = require('../module/html/messageBoard/presence');
        const original = presence.setBotTyping;
        const painterModes = [];
        presence.setBotTyping = (bot, active, mode) => {
            if (bot === 'painter' && active) painterModes.push(mode);
            original(bot, active, mode);
        };
        try {
            await submit(route, 'צייר תמונה של חתול');
            await submit(route, 'צייר ציור של כלב');
            await submit(route, 'צייר מוצר שנראה כמו ציור של בירה');
        } finally {
            presence.setBotTyping = original;
        }
        assert.deepEqual(painterModes, [1, 2, 2]);
        assert.deepEqual(calls, [
            ['image', 1, 'חתול', undefined],
            ['image', 2, 'כלב', undefined],
            ['image', 2, 'ציור של בירה', 1]
        ]);
        assert.ok(posts.some(post => post.user === 76 && post.img === '"../photobot/test.png"'));
    });

    test(`${route} board reports failures and accepts later requests`, async () => {
        posts.length = 0;
        events.length = 0;
        imageFails = true;
        await submit(route, 'צייר ציור של כלב');
        imageFails = false;
        assert.ok(posts.some(post => post.user === 76 && post.post.includes('לא הצלחנו')));
        assert.ok(events.includes('photobotIsNotPainting'));
        chatFails = true;
        await submit(route, 'דייויד שלום');
        chatFails = false;
        assert.ok(posts.some(post => post.user === 75 && post.post.includes('לא הצליח')));
        assert.ok(events.includes('chatbotIsNotTyping'));
        await submit(route, 'דייויד תזכור משהו');
        assert.ok(calls.some(call => call[0] === 'fact' && call[1].trim() === 'משהו'));
        assert.ok(posts.some(post => post.user === 75 && post.post === 'reply'));
        await submit(route, 'צייר תמונה של חתול');
        assert.ok(posts.some(post => post.user === 76 && post.img === '"../photobot/test.png"'));
    });

    test(`${route} board uses configured commands and enable switches`, async () => {
        calls.length = 0;
        boardOverrides = {
            photobotCodeActivate: 'DRAW [', photobotCodeActivatePainting: 'DRAW [ painting',
            chatbotName1Variations: ['BOT?'], chatbotError: 'Custom chat error', photobotError: 'Custom image error'
        };
        await submit(route, 'DRAW [ cat');
        assert.deepEqual(calls[0], ['image', 1, 'cat', undefined]);
        await submit(route, 'DRAW [ painting dog');
        assert.deepEqual(calls[1], ['image', 2, 'dog', undefined]);
        imageFails = true;
        chatFails = true;
        await submit(route, 'DRAW [ cat');
        await submit(route, 'BOT? hello');
        assert.ok(posts.some(post => post.user === 76 && post.post === 'Custom image error'));
        assert.ok(posts.some(post => post.user === 75 && post.post === 'Custom chat error'));
        imageFails = false;
        chatFails = false;
        enabled = { chatbotEnabled: false, painterEnabled: false };
        posts.length = 0;
        await submit(route, 'BOT? DRAW [ cat');
        assert.equal(posts.some(post => post.user === 75 || post.user === 76), false);
        boardOverrides = {};
        enabled = { chatbotEnabled: true, painterEnabled: true };
    });

    test(`${route} board reports when a bot is already busy`, async () => {
        posts.length = 0;
        errors.length = 0;
        chatbot.chatbotIsBusy = 1;
        const response = await fetch(`${base}/${route}/insertPost/`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ post: 'דייויד שלום', user: 1 })
        });
        assert.equal(response.status, 200);
        chatbot.chatbotIsBusy = 0;
        assert.ok(posts.some(post => post.user === 75 && post.post.includes('בזמן שהייתי עסוק')));
        assert.equal(errors.some(message => message.includes('Chatbot is busy')), false);
    });
}

function gate() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise, release };
}

async function waitFor(predicate) {
    for (let i = 0; i < 200; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Timed out waiting for bot activity');
}

async function send(route, post) {
    const response = await fetch(`${base}/${route}/insertPost/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ post, user: 1 })
    });
    assert.equal(response.status, 200);
}

for (const bot of ['chatbot', 'painter']) {
    for (const mode of ['during', 'after', 'delay', 'ignore']) {
        test(`${bot} ${mode} busy notices work across local and remote boards without queuing requests`, async () => {
            posts.length = 0;
            const current = gate();
            const isChat = bot === 'chatbot';
            const command = isChat ? 'דייויד שלום' : 'צייר תמונה של חתול';
            const user = isChat ? 75 : 76;
            const initialCalls = isChat ? chatCalls : photoCalls;
            busySettings = {
                chatbotBusy: { mode, delaySeconds: 1 },
                painterBusy: { mode, delaySeconds: 1 }
            };
            if (isChat) chatGate = current;
            else photoGate = current;
            try {
                await send('local', command);
                await waitFor(() => isChat ? chatbot.chatbotIsBusy : photobot.photobotIsBusy);
                await send('remote', command);
                assert.equal(isChat ? chatCalls : photoCalls, initialCalls + 1);
                const notices = () => posts.filter(entry => entry.user === user && entry.post.includes('בזמן שהייתי עסוק'));
                if (mode === 'during') await waitFor(() => notices().length === 1);
                else assert.equal(notices().length, 0);
                assert.deepEqual(posts.slice(0, 2).map(entry => entry.post), [command, command]);
                current.release();
                await waitFor(() => !(isChat ? chatbot.chatbotIsBusy : photobot.photobotIsBusy));
                if (mode === 'after' || mode === 'delay') await waitFor(() => notices().length === 1);
                if (mode === 'ignore') assert.equal(notices().length, 0);
                if (mode === 'after') assert.ok(posts.indexOf(notices()[0]) > posts.findIndex(entry => entry.user === user && !entry.post.includes('בזמן שהייתי עסוק')));
                assert.equal(isChat ? chatCalls : photoCalls, initialCalls + 1);
            } finally {
                current.release();
                chatGate = undefined;
                photoGate = undefined;
                busySettings = { chatbotBusy: { mode: 'during', delaySeconds: 5 }, painterBusy: { mode: 'during', delaySeconds: 5 } };
            }
        });
    }
}

for (const bot of ['chatbot', 'painter']) {
    test(`${bot} request received while busy is not processed if its post is saved after completion`, async () => {
        posts.length = 0;
        const current = gate();
        const insert = gate();
        const isChat = bot === 'chatbot';
        const command = isChat ? 'דייויד שלום' : 'צייר תמונה של חתול';
        const user = isChat ? 75 : 76;
        const initialCalls = isChat ? chatCalls : photoCalls;
        busySettings = { chatbotBusy: { mode: 'after', delaySeconds: 5 }, painterBusy: { mode: 'after', delaySeconds: 5 } };
        if (isChat) chatGate = current;
        else photoGate = current;
        try {
            await send('local', command);
            blockedInsert = insert;
            const pending = send('remote', `${command} rejected`);
            await waitFor(() => insert.entered);
            current.release();
            await waitFor(() => !(isChat ? chatbot.chatbotIsBusy : photobot.photobotIsBusy));
            insert.release();
            await pending;
            await waitFor(() => posts.some(entry => entry.user === user && entry.post.includes('בזמן שהייתי עסוק')));
            assert.equal(isChat ? chatCalls : photoCalls, initialCalls + 1);
            assert.ok(posts.findIndex(entry => entry.post.endsWith(' rejected')) <
                posts.findIndex(entry => entry.user === user && entry.post.includes('בזמן שהייתי עסוק')));
        } finally {
            current.release();
            insert.release();
            blockedInsert = undefined;
            chatGate = undefined;
            photoGate = undefined;
            busySettings = { chatbotBusy: { mode: 'during', delaySeconds: 5 }, painterBusy: { mode: 'during', delaySeconds: 5 } };
        }
    });
}

test('board instruction commands make David post the rewritten message and the help list is served', async () => {
    posts.length = 0;
    calls.length = 0;
    const presence = require('../module/html/messageBoard/presence');
    const originalTyping = presence.setBotTyping;
    const typing = [];
    presence.setBotTyping = (bot, active) => typing.push([bot, active]);
    test.after(() => { presence.setBotTyping = originalTyping; });
    await submit('local', 'how? !wifi pass');
    for (let i = 0; i < 300 && posts.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(posts.map(entry => [entry.post, entry.user]), [['how? !wifi pass', 1], ['David: Password is 1234', 75]]);
    assert.deepEqual(calls.filter(call => call[0] === 'rewrite'), [['rewrite', 'Password is 1234']]);
    assert.deepEqual(typing, [['chatbot', true], ['chatbot', false]]);

    chatFails = true;
    posts.length = 0;
    await submit('local', '!WIFI');
    for (let i = 0; i < 300 && posts.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 10));
    chatFails = false;
    assert.deepEqual(posts.map(entry => [entry.post, entry.user]), [['!WIFI', 1], ['Wifi is free', 75]]);

    posts.length = 0;
    await submit('local', '!hours');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.deepEqual(posts.map(entry => entry.post), ['!hours']);

    const help = await (await fetch(`${base}/local/instructions`)).json();
    assert.deepEqual(help, { enabled: true, title: 'Help', commands: [{ command: '!wifi' }, { command: '!wifi pass' }, { command: '!hours', text: 'Open 9-5' }] });
    instructions = { ...instructions, enabled: false };
    posts.length = 0;
    await submit('local', '!wifi');
    assert.equal(posts.length, 1);
    assert.equal((await (await fetch(`${base}/local/instructions`)).json()).enabled, false);
});
