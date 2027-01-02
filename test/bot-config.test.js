const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'topay-bot-config-'));
process.env.BOT_CONFIG_DIR = configDir;
process.env.OPENAI_API_KEY = 'environment-test-key';
process.env.CHATBOT_PROVIDER = '';
const store = require('../module/tools/botConfigStore');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
const posts = [];
let nextPostId = 0;
let factRows = [{ id: 1, fact: 'base', level: 50 }];
mock('../module/database/db', {
    dbGetFacts: async () => [{ fact: 'Be nice' }],
    dbGetFactsList: async () => factRows.map(row => ({ ...row })),
    dbInsertFact: async (fact, level) => { factRows.push({ id: Math.max(0, ...factRows.map(row => row.id)) + 1, fact, level }); },
    dbUpdateFactById: async (id, fact, level) => {
        const row = factRows.find(item => item.id === id);
        row.fact = fact;
        if (level !== undefined) row.level = level;
    },
    dbRemoveFactById: async id => { factRows = factRows.filter(row => row.id !== id || id === 1); },
    dbRemoveEmptyFacts: async () => { factRows = factRows.filter(row => typeof row.fact === 'string' && row.fact.trim()); },
    dbReorderFacts: async ids => { factRows = ids.map(id => factRows.find(row => row.id === id)); },
    dbInsertPost: async (post, user, img) => {
        const postid = ++nextPostId;
        posts.push({ post, user, img, postid });
        return { insertId: postid };
    },
    dbGetRecentPostIdsBefore: async (id, limit) => posts.filter(row => row.postid < id).slice(-limit).reverse(),
    dbGetPostsForBots: async (limit, since, before) => posts.filter(row => before == null || row.postid < before)
        .filter(row => row.post).slice(-limit).reverse().map(row => ({ ...row, date: null })),
    dbGetAllPosts: async () => []
});
mock('../routes/router_client_events', { sendEvents: () => {}, sendEventTo: () => {} });
const app = express();
app.use(express.json());
app.use((req, res, next) => {
    req.session = { userid: 'test', userclass: req.get('x-user-class') || '0' };
    req.sessionID = req.get('x-session') || 'test-session';
    next();
});
app.use('/manage', require('../routes/router_manage'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
    server.close();
    fs.rmSync(configDir, { recursive: true, force: true });
});

async function save(body, extraHeaders = {}) {
    return fetch(`${base}/manage/bot-config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base, ...extraHeaders },
        body: JSON.stringify(body)
    });
}

test('only admins may access settings and writes require a same-origin JSON request', async () => {
    assert.equal((await fetch(`${base}/manage/bot-config`, { headers: { 'x-user-class': '50' } })).status, 200);
    assert.equal((await fetch(`${base}/manage/bot-config`, { headers: { 'x-user-class': '51' } })).status, 403);
    assert.equal((await fetch(`${base}/manage/bot-errors`, { headers: { 'x-user-class': '51' } })).status, 403);
    assert.equal((await fetch(`${base}/manage/bot-errors?before=invalid`)).status, 400);
    const settings = store.getSettings();
    assert.equal((await save({ settings, credentials: {}, clearCredentials: [] }, { 'x-user-class': '51' })).status, 403);
    assert.equal((await save({ settings, credentials: {}, clearCredentials: [] }, { Origin: 'https://other.invalid' })).status, 403);
    assert.equal(fs.existsSync(path.join(configDir, 'bots.json')), false);
});

test('new configurations default to Google while older saved providers are preserved', () => {
    const defaults = store.getSettings();
    assert.equal(defaults.chatbot.provider, 'google');
    assert.equal(defaults.chatbot.fastReplies, true);
    assert.equal(defaults.chatbot.huggingfaceModel, 'deepseek-ai/DeepSeek-V4.1-Flash');
    assert.equal(defaults.chatbot.grokModel, 'grok-4.7');
    assert.equal(defaults.webSearch.enabled, false);
    assert.equal(defaults.webSearch.provider, 'brave');
    assert.equal(defaults.webSearch.sources, 'links');
    assert.equal(defaults.painter.provider, 'google');
    assert.equal(defaults.painter.translateEnabled, false);
    const grokSettings = store.getSettings();
    grokSettings.chatbot.provider = 'grok';
    store.save(grokSettings, {}, []);
    assert.equal(store.getSettings().chatbot.provider, 'grok');
    fs.unlinkSync(path.join(configDir, 'bots.json'));

    const previousHuggingFaceKey = process.env.HUGGINGFACE_API_KEY;
    const previousHuggingFaceCirculus = process.env.HUGGINGFACE_CIRCULUS;
    try {
        delete process.env.HUGGINGFACE_API_KEY;
        process.env.HUGGINGFACE_CIRCULUS = 'legacy-huggingface-test-key';
        assert.equal(store.getSecret('huggingface'), 'legacy-huggingface-test-key');
        assert.equal(store.redactSecrets('legacy-huggingface-test-key'), '[REDACTED]');
        process.env.HUGGINGFACE_API_KEY = 'huggingface-test-key';
        assert.equal(store.getSecret('huggingface'), 'huggingface-test-key');
        assert.equal(store.redactSecrets('legacy-huggingface-test-key huggingface-test-key'), '[REDACTED] [REDACTED]');
    } finally {
        if (previousHuggingFaceKey === undefined) delete process.env.HUGGINGFACE_API_KEY;
        else process.env.HUGGINGFACE_API_KEY = previousHuggingFaceKey;
        if (previousHuggingFaceCirculus === undefined) delete process.env.HUGGINGFACE_CIRCULUS;
        else process.env.HUGGINGFACE_CIRCULUS = previousHuggingFaceCirculus;
    }

    fs.writeFileSync(path.join(configDir, 'bots.json'), JSON.stringify({
        settings: { chatbot: { provider: 'anthropic', webSearchEnabled: true }, painter: { model: 'old-model' } },
        secrets: {}
    }), { mode: 0o600 });
    const legacy = store.getSettings();
    assert.equal(legacy.chatbot.provider, 'anthropic');
    assert.equal(legacy.chatbot.fastReplies, true);
    assert.equal(legacy.webSearch.enabled, true);
    assert.equal(legacy.painter.provider, 'huggingface');
    assert.equal(legacy.painter.translateEnabled, false);
    assert.equal(legacy.chatbot.busyNoticeMode, 'during');
    assert.equal(legacy.chatbot.followUpEnabled, false);
    assert.equal(legacy.chatbot.followUpFocusEnabled, true);
    assert.equal(legacy.chatbot.followUpBackgroundPriority, 0);
    assert.equal(legacy.chatbot.followUpForumPriority, 10);
    assert.equal(legacy.painter.busyNoticeDelaySeconds, 5);
    assert.ok(legacy.commands_he.chatbotBusy);
    fs.writeFileSync(path.join(configDir, 'bots.json'), JSON.stringify({
        settings: { chatbot: { webSearchEnabled: true }, webSearch: { enabled: false } }, secrets: {}
    }), { mode: 0o600 });
    assert.equal(store.getSettings().webSearch.enabled, false);
    fs.unlinkSync(path.join(configDir, 'bots.json'));
});

test('bot error history paginates, includes details, and redacts credentials', async () => {
    const botErrors = require('../module/tools/botErrors');
    const logger = require('../module/logger').errorLogger;
    const originalError = logger.error;
    let logged;
    try {
        logger.error = message => { logged = message; };
        const cause = Object.assign(new Error('getaddrinfo failed for environment-test-key'), { code: 'ENOTFOUND' });
        const error = new Error('Rejected Bearer environment-test-key and hf_exampletoken', { cause });
        botErrors.logBotError('chatbot', error);
    } finally {
        logger.error = originalError;
    }
    assert.ok(logged.includes('[BOT_ERROR]'));
    assert.ok(logged.includes('REDACTED'));
    assert.ok(!logged.includes('environment-test-key'));
    assert.ok(!logged.includes('hf_exampletoken'));
    assert.ok(logged.includes('ENOTFOUND'));
    assert.ok(logged.includes('getaddrinfo failed'));

    const logPath = path.join(configDir, 'errors-fixture.log');
    const lines = Array.from({ length: 61 }, (_, i) =>
        `2026-01-01 10:00:00 [ERROR]: [BOT_ERROR] ${JSON.stringify({ bot: 'chatbot', message: `error-${i}`, stack: 'trace' })}`
    );
    lines.push('2026-01-01 10:00:00 [ERROR]: Board bot failed: Bearer environment-test-key');
    fs.writeFileSync(logPath, lines.join('\n') + '\n');
    const first = await botErrors.listBotErrors(undefined, logPath);
    assert.equal(first.errors.length, 50);
    assert.equal(first.errors[0].message, 'Bearer [REDACTED]');
    assert.equal(first.errors[1].message, 'error-60');
    const second = await botErrors.listBotErrors(first.nextBefore, logPath);
    assert.equal(second.errors.length, 12);
    assert.equal(second.errors[0].message, 'error-11');
    assert.equal(second.errors.at(-1).message, 'error-0');
    assert.equal(second.nextBefore, null);
});

test('painter follow-up settings persist, validate limits and reach the board', async () => {
    const settings = store.getSettings();
    assert.equal(settings.painter.followUpEnabled, false);
    assert.equal(settings.painter.followUpScope, 'all');
    settings.painter.followUpEnabled = true;
    settings.painter.followUpPosts = 20;
    settings.painter.followUpMinutes = 120;
    settings.painter.followUpPrompt = 'Preserve the scene and apply the added request.';
    assert.equal((await save({ settings, credentials: {}, clearCredentials: [] })).status, 200);
    assert.deepEqual(store.getBoardSettings({}, 'he').painterFollowUp, {
        enabled: true, scope: 'all', posts: 20, minutes: 120,
        prompt: 'Preserve the scene and apply the added request.'
    });
    for (const [key, value] of [['followUpPosts', 0], ['followUpPosts', 21], ['followUpMinutes', 0],
        ['followUpMinutes', 121], ['followUpScope', 'invalid'], ['followUpPrompt', ''], ['followUpPrompt', 'x'.repeat(2001)]]) {
        const invalid = structuredClone(settings);
        invalid.painter[key] = value;
        assert.equal((await save({ settings: invalid, credentials: {}, clearCredentials: [] })).status, 400);
    }
    settings.painter.followUpEnabled = false;
    store.save(settings, {}, []);
});

test('settings and write-only credentials persist and are applied immediately', async () => {
    const settings = store.getSettings();
    settings.chatbot.provider = 'openai';
    settings.painter.provider = 'huggingface';
    settings.chatbot.openaiModel = 'test-chat-model';
    settings.chatbot.factsLimit = 2000;
    settings.chatbot.systemPrompt = 'Speak briefly';
    settings.webSearch.enabled = true;
    settings.webSearch.provider = 'tavily';
    settings.webSearch.sources = 'names';
    settings.chatbot.openaiMaxTokens = 500;
    settings.painter.model = 'test/image-model';
    settings.painter.paintingStyle = 'watercolor';
    settings.painter.translationPrompt = 'Translate briefly';
    settings.painter.steps = 8;
    settings.painter.guidanceScale = 4.5;
    settings.painter.width = 512;
    settings.painter.height = 768;
    settings.commands_he.photobotCodeActivate = 'draw [';
    settings.chatbot.busyNoticeMode = 'after';
    settings.chatbot.followUpEnabled = true;
    settings.chatbot.followUpScope = 'all';
    settings.chatbot.followUpPosts = 20;
    settings.chatbot.followUpMinutes = 120;
    settings.painter.busyNoticeMode = 'delay';
    settings.painter.busyNoticeDelaySeconds = 12;
    settings.commands_he.chatbotBusy = 'Custom busy notice';
    const response = await save({ settings, credentials: { openai: 'saved-test-key', huggingface: 'image-test-key', google: 'google-test-key', grok: 'grok-test-key', brave: 'brave-test-key', tavily: 'tavily-test-key' }, clearCredentials: [] });
    assert.equal(response.status, 200);
    const json = await response.text();
    assert.equal(json.includes('saved-test-key'), false);
    assert.equal(json.includes('environment-test-key'), false);
    assert.equal(json.includes('google-test-key'), false);
    assert.equal(json.includes('grok-test-key'), false);
    assert.equal(json.includes('brave-test-key'), false);
    assert.equal(json.includes('tavily-test-key'), false);
    assert.equal(JSON.parse(json).credentials.tavily.source, 'saved');
    assert.equal(store.redactSecrets('tavily-test-key'), '[REDACTED]');
    assert.equal(JSON.parse(json).credentials.brave.source, 'saved');
    assert.equal(store.getSecret('brave'), 'brave-test-key');
    assert.equal(store.redactSecrets('brave-test-key'), '[REDACTED]');
    assert.equal(JSON.parse(json).credentials.google.source, 'saved');
    assert.equal(store.redactSecrets('google-test-key'), '[REDACTED]');
    assert.equal(JSON.parse(json).credentials.grok.source, 'saved');
    assert.equal(store.getSecret('grok'), 'grok-test-key');
    assert.equal(store.redactSecrets('grok-test-key'), '[REDACTED]');
    assert.equal(JSON.parse(json).credentials.openai.source, 'saved');
    assert.equal(store.getSecret('openai'), 'saved-test-key');
    assert.equal(store.getSettings().webSearch.enabled, true);
    assert.equal(store.getSettings().webSearch.provider, 'tavily');
    assert.equal(store.getSettings().webSearch.sources, 'names');
    assert.equal(store.getBoardSettings({}, 'he').ui.photobotCodeActivate, 'draw [');
    assert.deepEqual(store.getBoardSettings({}, 'he').chatbotBusy, { mode: 'after', delaySeconds: 5 });
    assert.deepEqual(store.getBoardSettings({}, 'he').chatbotFollowUp, { enabled: true, scope: 'all', posts: 20, minutes: 120 });
    assert.deepEqual(store.getBoardSettings({}, 'he').painterBusy, { mode: 'delay', delaySeconds: 12 });
    assert.equal(store.getBoardSettings({}, 'he').ui.chatbotBusy, 'Custom busy notice');
    assert.equal(fs.statSync(path.join(configDir, 'bots.json')).mode & 0o777, 0o600);
    assert.equal(fs.statSync(configDir).mode & 0o777, 0o700);

    const originalFetch = global.fetch;
    try {
        settings.webSearch.enabled = false;
        store.save(settings, {}, []);
        let body;
        let authorization;
        global.fetch = async (url, options) => {
            authorization = options.headers.Authorization;
            body = JSON.parse(options.body);
            return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
        };
        assert.equal(await require('../module/outsource/gpt_translate').askForTranslation('hello'), 'ok');
        assert.equal(authorization, 'Bearer saved-test-key');
        assert.equal(body.model, 'test-chat-model');
        assert.equal(body.messages[0].content, 'Translate briefly');
        assert.equal(await require('../module/outsource/chatbot').talkToDavid('hello'), 'ok');
        assert.equal(body.max_completion_tokens, 500);
        assert.equal(body.messages[0].content, 'Speak briefly');
    } finally {
        global.fetch = originalFetch;
    }

    let imageRequest;
    mock('@huggingface/inference', {
        InferenceClient: class {
            constructor(key) { assert.equal(key, 'image-test-key'); }
            async textToImage(options) {
                imageRequest = options;
                return new Blob(['image'], { type: 'image/png' });
            }
        }
    });

    const fsPromises = require('fs/promises');
    const originalMkdir = fsPromises.mkdir;
    const originalWriteFile = fsPromises.writeFile;
    try {
        fsPromises.mkdir = async () => {};
        fsPromises.writeFile = async () => {};
        await require('../module/outsource/hug_circulus').askForPhoto(2, 'cat');
        assert.equal(imageRequest.model, 'test/image-model');
        assert.equal(imageRequest.inputs, 'cat watercolor');
        assert.deepEqual(imageRequest.parameters, { num_inference_steps: 8, guidance_scale: 4.5, width: 512, height: 768 });
    } finally {
        fsPromises.mkdir = originalMkdir;
        fsPromises.writeFile = originalWriteFile;
    }

    const cleared = await save({ settings, credentials: {}, clearCredentials: ['openai'] });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).credentials.openai.source, 'environment');
    assert.equal(store.getSecret('openai'), 'environment-test-key');
});

test('relevance rules persist through the automation API and invalid updates do not overwrite them', async () => {
    const originalSettings = store.getSettings();
    const settings = structuredClone(originalSettings);
    settings.relevance = { enabled: true, minLevel: 30, minScore: 40, maxPerSource: 4,
        rules: [{ source: 'facts', match: '#12', tags: ['hours', 'opening'], level: 80 }] };
    try {
        const response = await save({ settings, credentials: {}, clearCredentials: [] });
        assert.equal(response.status, 200);
        assert.deepEqual((await response.json()).settings.relevance, settings.relevance);
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(configDir, 'bots.json'))).settings.relevance, settings.relevance);
        for (const invalid of [
            { ...settings.relevance, minScore: 101 }, { ...settings.relevance, minLevel: -1 },
            { ...settings.relevance, maxPerSource: 0 },
            { ...settings.relevance, rules: [{ ...settings.relevance.rules[0], level: 101 }] },
            { ...settings.relevance, rules: [{ ...settings.relevance.rules[0], tags: ['bad[tag]'] }] }
        ]) {
            assert.equal((await save({ settings: { ...settings, relevance: invalid }, credentials: {}, clearCredentials: [] })).status, 400);
            assert.deepEqual(store.getSettings().relevance, settings.relevance);
        }
    } finally {
        store.save(originalSettings, {}, []);
    }
});

test('invalid input cannot overwrite configuration or expose credentials', async () => {
    const settings = store.getSettings();
    settings.chatbot.factsLimit = -1;
    const response = await save({ settings, credentials: { openai: 'new-test-key' }, clearCredentials: [] });
    assert.equal(response.status, 400);
    assert.equal(store.getSettings().chatbot.factsLimit, 2000);
    assert.equal(store.getSecret('openai'), 'environment-test-key');
    const read = await fetch(`${base}/manage/bot-config`);
    assert.equal(read.headers.get('cache-control'), 'no-store');
    assert.equal((await read.text()).includes('environment-test-key'), false);
});

test('Brave credentials use the environment by default and allow a saved override', async () => {
    const previous = process.env.BRAVE_SEARCH_API_KEY;
    process.env.BRAVE_SEARCH_API_KEY = 'brave-environment-key';
    const settings = store.getSettings();
    try {
        let response = await save({ settings, credentials: {}, clearCredentials: ['brave'] });
        assert.equal((await response.json()).credentials.brave.source, 'environment');
        assert.equal(store.getSecret('brave'), 'brave-environment-key');
        response = await save({ settings, credentials: { brave: 'brave-override-key' }, clearCredentials: [] });
        const body = await response.text();
        assert.equal(JSON.parse(body).credentials.brave.source, 'saved');
        assert.doesNotMatch(body, /brave-(environment|override)-key/);
        assert.equal(store.getSecret('brave'), 'brave-override-key');
        response = await save({ settings, credentials: {}, clearCredentials: ['brave'] });
        assert.equal((await response.json()).credentials.brave.source, 'environment');
        assert.equal(store.getSecret('brave'), 'brave-environment-key');
    } finally {
        if (previous === undefined) delete process.env.BRAVE_SEARCH_API_KEY;
        else process.env.BRAVE_SEARCH_API_KEY = previous;
    }
});

test('follow-up limits and scope are validated', () => {
    for (const [field, value] of [['followUpPosts', 0], ['followUpPosts', 21], ['followUpMinutes', 0], ['followUpMinutes', 121], ['followUpScope', 'invalid'], ['followUpBackgroundPriority', -1], ['followUpForumPriority', 11], ['followUpForumCount', 0], ['followUpForumCount', 21], ['followUpFocusPrompt', '']]) {
        const settings = store.getSettings();
        settings.chatbot[field] = value;
        assert.throws(() => store.save(settings, {}, []), /Invalid setting: chatbot/);
    }
});

test('configured chatbot posts its reply or a generic failure with detailed admin diagnostics', async () => {
    app.use('/board', require('../routes/router_messageBoard'));
    const originalFetch = global.fetch;
    const logger = require('../module/logger').errorLogger;
    const originalError = logger.error;
    const errors = [];
    logger.error = message => errors.push(message);
    let shouldFail = false;
    global.fetch = async (url, options) => {
        assert.equal(url, 'https://api.openai.com/v1/chat/completions');
        return shouldFail
            ? new Response('provider unavailable', { status: 503 })
            : new Response(JSON.stringify({ choices: [{ message: { content: 'Test reply' } }] }));
    };
    async function send() {
        const response = await originalFetch(`${base}/board/insertPost/`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ post: 'דייויד שלום', user: 1 })
        });

        assert.equal(response.status, 200);
        for (let i = 0; i < 50 && require('../module/outsource/chatbot').chatbotIsBusy; i++) {
            await new Promise(resolve => setImmediate(resolve));
        }
    }
    try {
        posts.length = 0;
        await send();
        assert.ok(posts.some(post => post.user === 75 && post.post === 'Test reply'));
        shouldFail = true;
        await send();
        assert.ok(posts.some(post => post.user === 75 && post.post === store.getSettings().commands_he.chatbotError));
        assert.ok(errors.some(message => message.includes('503') && message.includes('provider unavailable')));
    } finally {
        global.fetch = originalFetch;
        logger.error = originalError;
    }
});

test('saved follow-up settings take effect on the next post without restarting', async () => {
    const originalSettings = store.getSettings();
    const originalFetch = global.fetch;
    const realNow = Date.now;
    let now = realNow();
    let calls = 0;
    const requests = [];
    const settings = store.getSettings();
    settings.chatbot.provider = 'openai';
    settings.chatbot.followUpEnabled = false;
    settings.chatbot.followUpScope = 'session';
    settings.chatbot.followUpPosts = 10;
    settings.chatbot.followUpMinutes = 2;
    settings.chatbot.followUpFocusEnabled = true;
    settings.relevance.enabled = false;
    settings.forum.enabled = false;
    Date.now = () => now;
    global.fetch = async (url, options) => {
        if (String(url).startsWith(base)) return originalFetch(url, options);
        calls++;
        requests.push(JSON.parse(options.body));
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Test reply' } }] }));
    };
    async function update() {
        assert.equal((await save({ settings, credentials: {}, clearCredentials: [] })).status, 200);
    }
    async function send(route, post, session) {
        const response = await originalFetch(`${base}/${route}/insertPost/`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-session': session },
            body: JSON.stringify({ post, user: 1 })
        });
        assert.equal(response.status, 200);
        for (let i = 0; i < 50 && require('../module/outsource/chatbot').chatbotIsBusy; i++) {
            await new Promise(resolve => setImmediate(resolve));
        }
        assert.equal(require('../module/outsource/chatbot').chatbotIsBusy, 0);
    }
    try {
        posts.length = 0;
        await update();
        await send('board', 'דייויד שלום', 'live-a');
        assert.equal(calls, 1);
        assert.doesNotMatch(JSON.stringify(requests.at(-1)), /relevance priority/);
        settings.chatbot.followUpEnabled = true;
        await update();
        await send('board', 'continue', 'live-a');
        assert.equal(calls, 2);
        assert.match(JSON.stringify(requests.at(-1)), /relevance priority 10 out of 10/);
        assert.match(JSON.stringify(requests.at(-1)), /Test reply/);

        settings.chatbot.followUpScope = 'all';
        settings.chatbot.followUpFocusPrompt = 'Reply in a concise style unless asked otherwise.';
        settings.chatbot.followUpForumPriority = 3;
        settings.chatbot.followUpBackgroundPriority = 2;
        await update();
        await send('board', 'another user', 'live-b');
        assert.equal(calls, 3);
        assert.match(JSON.stringify(requests.at(-1)), /Reply in a concise style/);
        assert.match(JSON.stringify(requests.at(-1)), /relevance priority 3 out of 10/);
        assert.match(JSON.stringify(requests.at(-1)), /background with priority 2 out of 10/);

        settings.chatbot.followUpEnabled = false;
        await update();
        await send('board', 'disabled', 'live-b');
        assert.equal(calls, 3);
        settings.chatbot.followUpEnabled = true;
        settings.chatbot.followUpPosts = 1;
        await update();
        await send('board', 'outside one-post limit', 'live-b');
        assert.equal(calls, 3);
        settings.chatbot.followUpPosts = 3;
        await update();
        await send('board', 'inside three-post limit', 'live-b');
        assert.equal(calls, 4);

        now += 61000;
        settings.chatbot.followUpMinutes = 1;
        await update();
        await send('board', 'outside one minute', 'live-b');
        assert.equal(calls, 4);
        settings.chatbot.followUpMinutes = 2;
        await update();
        await send('board', 'inside two minutes', 'live-b');
        assert.equal(calls, 5);
    } finally {
        Date.now = realNow;
        global.fetch = originalFetch;
        store.save(originalSettings, {}, []);
    }
});

test('board uses configured Google chat and image providers without translation', async () => {
    const settings = store.getSettings();
    settings.chatbot.provider = 'google';
    settings.chatbot.googleModel = 'test-flash';
    settings.painter.provider = 'google';
    settings.painter.googleModel = 'test-image';
    settings.painter.translateEnabled = false;
    settings.commands_he.photobotCodeActivate = 'צייר תמונה של';
    store.save(settings, { google: 'google-test-key' }, []);

    const originalFetch = global.fetch;
    const fsPromises = require('fs/promises');
    const originalMkdir = fsPromises.mkdir;
    const originalWrite = fsPromises.writeFile;
    const requests = [];
    fsPromises.mkdir = async () => {};
    fsPromises.writeFile = async () => {};
    global.fetch = async (url, options) => {
        requests.push({ url, body: JSON.parse(options.body), key: options.headers['x-goog-api-key'] });
        if (url.includes('/test-flash:')) {
            return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Google reply' }] } }] }));
        }
        assert.ok(url.includes('/test-image:'));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }] }));
    };
    async function send(post) {
        const response = await originalFetch(`${base}/board/insertPost/`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ post, user: 1 })
        });
        assert.equal(response.status, 200);
        for (let i = 0; i < 50 && (require('../module/outsource/chatbot').chatbotIsBusy ||
            require('../module/outsource/photobot').photobotIsBusy); i++) {
            await new Promise(resolve => setImmediate(resolve));
        }
    }
    try {
        posts.length = 0;
        await send('דייויד שלום');
        await send('צייר תמונה של חתול');
        assert.ok(posts.some(post => post.user === 75 && post.post === 'Google reply'));
        assert.ok(posts.some(post => post.user === 76 && JSON.parse(post.img).endsWith('.png')));
        assert.equal(requests.length, 2);
        assert.ok(requests.every(request => request.key === 'google-test-key'));
        assert.equal(requests[1].body.contents[0].parts[0].text, 'חתול');
    } finally {
        global.fetch = originalFetch;
        fsPromises.mkdir = originalMkdir;
        fsPromises.writeFile = originalWrite;
    }
});

test('admin chat test uses the configured bot statelessly and reports failures', async () => {
    const chatbot = require('../module/outsource/chatbot');
    const originalFetch = global.fetch;
    const originalSettings = store.getSettings();
    const requests = [];
    const logger = require('../module/logger').errorLogger;
    const originalError = logger.error;
    const logged = [];
    const post = (body, headers = {}) => fetch(`${base}/manage/bot-test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify(body)
    });
    try {
        logger.error = message => logged.push(message);
        const settings = store.getSettings();
        settings.chatbot.provider = 'openai';
        settings.relevance.enabled = false;
        store.save(settings, {}, []);
        global.fetch = async (url, options) => {
            if (String(url).startsWith(base)) return originalFetch(url, options);
            requests.push(JSON.parse(options.body));
            if (requests.length === 3) throw new TypeError('fetch failed');
            return new Response(JSON.stringify({ choices: [{ message: { content: 'test reply' } }] }));
        };
        assert.equal((await post({ message: 'hi' }, { 'x-user-class': '51' })).status, 403);
        assert.equal((await post({ message: 'hi' }, { Origin: 'https://other.invalid' })).status, 403);
        assert.equal((await post({ message: '' })).status, 400);
        assert.equal((await post({ message: 'hi', history: [{ role: 'system', content: 'x' }] })).status, 400);
        assert.equal(requests.length, 0);

        const first = await (await post({ message: 'hello', history: [{ role: 'user', content: 'before' }, { role: 'assistant', content: 'earlier' }] })).json();
        assert.equal(first.reply, 'test reply');
        assert.equal(first.provider, 'openai');
        const sent = JSON.stringify(requests[0]);
        assert.ok(sent.includes('before') && sent.includes('earlier') && sent.includes('hello'));

        await post({ message: 'second' });
        assert.ok(!JSON.stringify(requests[1]).includes('hello'));

        const failed = await post({ message: 'third' });
        assert.equal(failed.status, 502);
        assert.match((await failed.json()).error, /fetch failed/);
        assert.ok(logged.some(entry => entry.includes('[BOT_ERROR]') && entry.includes('chatbot-test')));
    } finally {
        global.fetch = originalFetch;
        logger.error = originalError;
        store.save(originalSettings, {}, []);
    }
});

test('admins can list, add, edit and delete facts', async () => {
    const call = (method, url, body, headers = {}) => fetch(`${base}/manage/bot-facts${url}`, {
        method, headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
        body: body ? JSON.stringify(body) : undefined
    });
    assert.equal((await call('GET', '', null, { 'x-user-class': '51' })).status, 403);
    assert.equal((await call('POST', '', { fact: 'x' }, { Origin: 'https://other.invalid' })).status, 403);
    assert.equal((await call('POST', '', { fact: '  ' })).status, 400);
    assert.equal((await call('POST', '', { fact: 'x', level: 101 })).status, 400);
    assert.equal((await call('PUT', '/1', { fact: 'x', level: -1 })).status, 400);
    assert.equal((await call('PUT', '/abc', { fact: 'x' })).status, 400);
    const events = [];
    require('../module/tools/adminEvents').onChange(name => events.push(name));
    let result = await (await call('POST', '', { fact: 'likes beer' })).json();
    assert.deepEqual(events, ['factsChanged']);
    assert.deepEqual(result.facts.map(row => row.fact), ['base', 'likes beer']);
    assert.deepEqual(result.facts.map(row => row.level), [50, 50]);
    result = await (await call('PUT', '/2', { fact: 'likes wine', level: 75 })).json();
    assert.equal(result.facts[1].fact, 'likes wine');
    assert.equal(result.facts[1].level, 75);
    assert.equal((await call('PATCH', '/2/enabled', { enabled: 'no' })).status, 400);
    result = await (await call('PATCH', '/2/enabled', { enabled: false })).json();
    assert.deepEqual(result.facts.map(row => row.enabled), [true, false]);
    assert.deepEqual((await require('../module/tools/facts').listActiveFacts()).map(row => row.fact), ['base']);
    result = await (await call('PATCH', '/2/enabled', { enabled: true })).json();
    assert.deepEqual(result.facts.map(row => row.enabled), [true, true]);
    result = await (await call('DELETE', '/2')).json();
    assert.equal(result.facts.length, 1);
    result = await (await call('DELETE', '/1')).json();
    assert.equal(result.facts.length, 1);

    result = await (await call('PUT', '/1', { fact: 'The base behavior is editable', level: 100 })).json();
    assert.equal(result.facts[0].fact, 'The base behavior is editable');
    assert.equal(result.facts[0].level, 100);

    factRows = [{ id: 1, fact: '', level: 50 }, { id: 2, fact: '', level: 50 }, { id: 3, fact: 'last', level: 50 }];
    result = await (await call('GET', '', null)).json();
    assert.deepEqual(result.facts.map(row => row.fact), ['', '', 'last']);
    assert.equal((await call('PUT', '/order', { ids: [3, 1] })).status, 400);
    result = await (await call('PUT', '/order', { ids: [3, 1, 2] })).json();
    assert.deepEqual(result.facts.map(row => row.id), [3, 1, 2]);
    assert.equal((await call('PATCH', '/1/enabled', { enabled: false })).status, 200);
    result = await (await call('POST', '/cleanup-empty', {})).json();
    assert.deepEqual(result.facts.map(row => row.id), [3]);
    assert.equal(store.getDisabledFactIds().has(1), false);
});
