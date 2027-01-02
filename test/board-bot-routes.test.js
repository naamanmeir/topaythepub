const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const posts = [];
const events = [];
const soundEvents = [];
const calls = [];
const errors = [];
let imageFails = false;
let chatFails = false;
let chatGate;
let photoGate;
let chatCalls = 0;
const chatInputs = [];
let photoCalls = 0;
let blockedInsert;
let busySettings = { chatbotBusy: { mode: 'during', delaySeconds: 5 }, painterBusy: { mode: 'during', delaySeconds: 5 } };
let boardOverrides = {};
let enabled = { chatbotEnabled: true, painterEnabled: true };
let followUp = { enabled: false, scope: 'session', posts: 5, minutes: 10 };
let painterSettings = { enabled: false, scope: 'all', posts: 5, minutes: 10, prompt: 'Apply the added request.' };
let nextPostId = 0;
let instructions = { enabled: true, helpTitle: 'Help', items: [{ command: '!wifi', message: 'Wifi is free' }, { command: '!wifi pass', message: 'Password is 1234' }, { command: '!hours', message: 'Open 9-5', send: false }] };
mock('../module/tools/botConfigStore', {
    getBoardSettings: ui => ({ ui: { ...ui, ...boardOverrides }, ...enabled, ...busySettings, chatbotFollowUp: followUp, painterFollowUp: painterSettings, lang: 'he', instructions }),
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
        const postid = ++nextPostId;
        posts.push({ post, user, img, postid });
        return { insertId: postid };
    },
    dbGetRecentPostIdsBefore: async (id, limit) => posts.filter(row => row.postid < id).slice(-limit).reverse(),
    dbGetAllPosts: async () => [],
    dbInsertFact: async fact => { calls.push(['fact', fact]); },
    dbRemoveFact: async () => {},
    dbRemoveAllFacts: async () => {}
});
mock('../routes/router_client_events', {
    sendEvents: event => events.push(event),
    sendEventTo: (event, filter) => soundEvents.push({ event, filter })
});
const chatbot = {
    chatbotIsBusy: 0,
    rewriteAsDavid: async message => {
        if (chatFails) throw new Error('rewrite failure');
        calls.push(['rewrite', message]);
        return `David: ${message}`;
    },
    talkToDavid: async (post, options) => {
        chatCalls++;
        chatInputs.push({ post, ...options });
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
app.use((req, res, next) => { req.session = { lang: 'he' }; req.sessionID = req.get('x-session') || 'session-a'; next(); });
app.use('/local', require('../routes/router_messageBoard'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function submit(route, post, session = 'session-a') {
    const response = await fetch(`${base}/${route}/insertPost/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-session': session },
        body: JSON.stringify({ post, user: 1 })
    });
    assert.equal(response.status, 200);
    for (let i = 0; i < 50 && (chatbot.chatbotIsBusy || photobot.photobotIsBusy); i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(chatbot.chatbotIsBusy, 0);
    assert.equal(photobot.photobotIsBusy, 0);
}

test('new text posts notify other sessions with a sound on the board', async () => {
    for (const route of ['local']) {
        await submit(route, 'hello', 'sender');
        const sound = soundEvents.at(-1);
        assert.deepEqual(sound.event, { type: 'sound', cue: 'postReceived' });
        assert.equal(sound.filter({ sessionId: 'sender' }), false);
        assert.equal(sound.filter({ sessionId: 'another' }), true);
    }
});

test('staff-only forum posts do not sound on personal sessions', async () => {
    const response = await fetch(`${base}/local/insertPost/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-session': 'sender' },
        body: JSON.stringify({ post: 'staff post', user: 77 })
    });
    assert.equal(response.status, 200);
    const sound = soundEvents.at(-1);
    assert.equal(sound.filter({ sessionId: 'other', personal: true }), false);
    assert.equal(sound.filter({ sessionId: 'other', personal: false }), true);
});

test('follow-up conversations respect scope, rolling time, post limit and painter triggers on the board', async () => {
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    followUp = { enabled: true, scope: 'session', posts: 1, minutes: 1 };
    try {
        let count = chatCalls;
        await submit('local', 'דייויד שלום', 'follow-a');
        assert.equal(chatCalls, ++count);
        assert.equal(chatInputs.at(-1).followUp, false);
        await submit('local', 'unrelated', 'follow-b');
        assert.equal(chatCalls, count);
        // The unrelated post displaced the last bot reply from the one-post window.
        await submit('local', 'continue', 'follow-a');
        assert.equal(chatCalls, count);

        await submit('local', 'דייויד שלום', 'follow-a');
        assert.equal(chatCalls, ++count);
        now += 59000;
        await submit('local', 'continue', 'follow-a');
        assert.equal(chatCalls, ++count);
        assert.equal(chatInputs.at(-1).followUp, true);
        assert.equal(chatInputs.at(-1).postId, posts.findLast(row => row.post === 'continue').postid);
        now += 59000;
        await submit('local', 'continue again', 'follow-a');
        assert.equal(chatCalls, ++count);
        assert.equal(chatInputs.at(-1).followUp, true);
        now += 60001;
        await submit('local', 'too late', 'follow-a');
        assert.equal(chatCalls, count);

        followUp = { enabled: true, scope: 'all', posts: 2, minutes: 10 };
        await submit('local', 'דייויד שלום', 'follow-a');
        assert.equal(chatCalls, ++count);
        const images = photoCalls;
        await submit('local', 'continue from another session', 'follow-b');
        assert.equal(chatCalls, ++count);
        assert.equal(photoCalls, images);
        await submit('local', 'צייר תמונה של חתול', 'follow-b');
        assert.equal(photoCalls, images + 1);
        assert.equal(chatCalls, count);
        await submit('local', 'not recent', 'follow-b');
        assert.equal(chatCalls, count);
    } finally {
        Date.now = realNow;
        followUp = { enabled: false, scope: 'session', posts: 5, minutes: 10 };
    }
});

test('follow-up eligibility includes exact maximum time and recent-post boundaries', async () => {
    const followUps = require('../module/html/messageBoard/chatFollowUp');
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    try {
        const anchor = ++nextPostId;
        posts.push({ postid: anchor });
        followUps.recordReply('boundary-session', anchor);
        for (let i = 0; i < 19; i++) posts.push({ postid: ++nextPostId });
        const settings = { enabled: true, scope: 'session', posts: 20, minutes: 120 };
        now += 120 * 60000;
        assert.equal(await followUps.shouldReply('boundary-session', nextPostId + 1, settings), true);
        now++;
        assert.equal(await followUps.shouldReply('boundary-session', nextPostId + 1, settings), false);
        now--;
        followUps.recordReply('boundary-session', anchor);
        posts.push({ postid: ++nextPostId });
        assert.equal(await followUps.shouldReply('boundary-session', nextPostId + 1, settings), false);
    } finally {
        Date.now = realNow;
    }
});

test('painter follow-ups combine requests from any user and take priority over implicit chat', async () => {
    const initialChatCalls = chatCalls;
    const initialPhotoCalls = photoCalls;
    try {
        await submit('local', 'דייויד שלום', 'painter-a');
        await submit('local', 'צייר ציור של חתול', 'painter-a');
        // Enabling follow-ups also applies to a recently delivered painting.
        painterSettings = { ...painterSettings, enabled: true, prompt: 'Keep the previous scene.' };
        followUp = { enabled: true, scope: 'all', posts: 20, minutes: 10 };
        await submit('local', 'make it blue', 'painter-b');
        assert.deepEqual(calls.at(-1), [
            'image', 2, 'Keep the previous scene.\n\nPrevious image description:\nחתול\n\nAdditional request:\nmake it blue', undefined
        ]);
        await submit('local', 'add a hat', 'painter-c');
        assert.deepEqual(calls.at(-1), [
            'image', 2, 'Keep the previous scene.\n\nPrevious image description:\nחתול\n\nAdditional request:\nmake it blue\n\nAdditional request:\nadd a hat', undefined
        ]);
        assert.equal(chatCalls, initialChatCalls + 1);
        await submit('local', 'דייויד hello', 'painter-c');
        assert.equal(chatCalls, initialChatCalls + 2);
        assert.equal(photoCalls, initialPhotoCalls + 3);
        await submit('local', '!wifi', 'painter-c');
        await waitFor(() => posts.some(row => row.post === 'David: Wifi is free'));
        assert.equal(photoCalls, initialPhotoCalls + 3);
        await submit('local', 'צייר מוצר שנראה כמו ציור של בירה', 'painter-c');
        await submit('local', 'add foam', 'painter-b');
        assert.deepEqual(calls.at(-1), [
            'image', 2, 'Keep the previous scene.\n\nPrevious image description:\nציור של בירה\n\nAdditional request:\nadd foam', 1
        ]);
        enabled = { chatbotEnabled: true, painterEnabled: false };
        await submit('local', 'do not paint', 'painter-b');
        assert.equal(photoCalls, initialPhotoCalls + 5);
    } finally {
        enabled = { chatbotEnabled: true, painterEnabled: true };
        painterSettings = { enabled: false, scope: 'all', posts: 5, minutes: 10, prompt: 'Apply the added request.' };
        followUp = { enabled: false, scope: 'session', posts: 5, minutes: 10 };
    }
});

test('painter follow-ups honor session, exact time and post boundaries without renewing on failure', async () => {
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    painterSettings = { enabled: true, scope: 'session', posts: 20, minutes: 1, prompt: 'Apply the added request.' };
    try {
        let count = photoCalls;
        await submit('local', 'unrequested image', 'fresh-painter-session');
        assert.equal(photoCalls, count);
        await submit('local', 'צייר תמונה של חתול', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        await submit('local', 'another user', 'other-painter-session');
        assert.equal(photoCalls, count);
        now += 60000;
        await submit('local', 'at the limit', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        now += 60001;
        await submit('local', 'too late', 'painter-boundary');
        assert.equal(photoCalls, count);

        painterSettings.posts = 1;
        await submit('local', 'צייר תמונה של חתול', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        await submit('local', 'displace reply', 'other-painter-session');
        await submit('local', 'outside post window', 'painter-boundary');
        assert.equal(photoCalls, count);
        painterSettings.posts = 20;
        await submit('local', 'צייר תמונה של חתול', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        now += 59000;
        imageFails = true;
        await submit('local', 'failed addition', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        imageFails = false;
        await submit('local', 'successful addition', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        assert.match(calls.at(-1)[2], /חתול\n\nAdditional request:\nsuccessful addition$/);
        assert.doesNotMatch(calls.at(-1)[2], /failed addition/);
        now += 59000;
        imageFails = true;
        await submit('local', 'another failed addition', 'painter-boundary');
        assert.equal(photoCalls, ++count);
        imageFails = false;
        now += 2000;
        await submit('local', 'failure did not renew', 'painter-boundary');
        assert.equal(photoCalls, count);
    } finally {
        Date.now = realNow;
        imageFails = false;
        painterSettings = { enabled: false, scope: 'all', posts: 5, minutes: 10, prompt: 'Apply the added request.' };
    }
});

test('painter follow-ups received while busy are not queued or added to the next description', async () => {
    const current = gate();
    const insert = gate();
    painterSettings = { enabled: true, scope: 'all', posts: 20, minutes: 10, prompt: 'Apply the added request.' };
    busySettings.painterBusy = { mode: 'ignore', delaySeconds: 5 };
    try {
        await submit('local', 'צייר תמונה של חתול', 'busy-painter');
        const count = photoCalls;
        photoGate = current;
        await send('local', 'make it blue');
        await waitFor(() => photobot.photobotIsBusy);
        blockedInsert = insert;
        const pending = send('local', 'add a hat rejected');
        await waitFor(() => insert.entered);
        current.release();
        await waitFor(() => !photobot.photobotIsBusy);
        insert.release();
        await pending;
        assert.equal(photoCalls, count + 1);
        photoGate = undefined;
        await submit('local', 'add a scarf');
        assert.match(calls.at(-1)[2], /make it blue\n\nAdditional request:\nadd a scarf$/);
        assert.doesNotMatch(calls.at(-1)[2], /hat/);
    } finally {
        current.release();
        insert.release();
        blockedInsert = undefined;
        photoGate = undefined;
        painterSettings = { enabled: false, scope: 'all', posts: 5, minutes: 10, prompt: 'Apply the added request.' };
        busySettings.painterBusy = { mode: 'during', delaySeconds: 5 };
    }
});

test('failed and busy chatbot requests do not renew follow-up windows', async () => {
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    followUp = { enabled: true, scope: 'session', posts: 20, minutes: 1 };
    busySettings = { chatbotBusy: { mode: 'ignore', delaySeconds: 5 }, painterBusy: { mode: 'during', delaySeconds: 5 } };
    try {
        await submit('local', 'דייויד שלום', 'failure-session');
        now += 59000;
        chatFails = true;
        await submit('local', 'דייויד retry', 'failure-session');
        chatFails = false;
        const afterFailure = chatCalls;
        now += 2000;
        await submit('local', 'late follow-up', 'failure-session');
        assert.equal(chatCalls, afterFailure);

        await submit('local', 'דייויד שלום', 'busy-session');
        now += 59000;
        chatbot.chatbotIsBusy = 1;
        const response = await fetch(`${base}/local/insertPost/`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-session': 'busy-session' },
            body: JSON.stringify({ post: 'דייויד retry', user: 1 })
        });
        assert.equal(response.status, 200);
        chatbot.chatbotIsBusy = 0;
        const afterBusy = chatCalls;
        now += 2000;
        await submit('local', 'late follow-up', 'busy-session');
        assert.equal(chatCalls, afterBusy);
    } finally {
        Date.now = realNow;
        chatFails = false;
        chatbot.chatbotIsBusy = 0;
        followUp = { enabled: false, scope: 'session', posts: 5, minutes: 10 };
        busySettings = { chatbotBusy: { mode: 'during', delaySeconds: 5 }, painterBusy: { mode: 'during', delaySeconds: 5 } };
    }
});

for (const route of ['local']) {
    test(`${route} board handles picture, painting and product commands`, async () => {
        calls.length = 0;
        let imageEvents = 0;
        require('../module/tools/adminEvents').onChange(name => {
            if (name === 'painterImageCreated') imageEvents++;
        });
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
        assert.equal(imageEvents, 3);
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

    test(`${route} board says when a bot is out of credit`, async () => {
        posts.length = 0;
        const original = chatbot.talkToDavid;
        chatbot.talkToDavid = async () => { throw new Error('Google Gemini request failed (402): depleted'); };
        try {
            await submit(route, 'דייויד שלום');
        } finally {
            chatbot.talkToDavid = original;
        }
        assert.ok(posts.some(post => post.user === 75 && post.post.includes('נגמר לי הקרדיט')));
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
        test(`${bot} ${mode} busy notices work on the board without queuing requests`, async () => {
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
                await send('local', command);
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
            const pending = send('local', `${command} rejected`);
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
