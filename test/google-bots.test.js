const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const settings = {
    chatbot: { provider: 'google', googleModel: 'test-flash', googleMaxTokens: 500, systemPrompt: 'Be kind', factsLimit: 6000 },
    painter: { provider: 'google', googleModel: 'test-image', googleAspectRatio: '3:2', paintingStyle: 'watercolor', translateEnabled: false }
};
let apiKey = 'google-test-key';
let disabledFacts = new Set();
mock('../module/tools/botConfigStore', {
    getSettings: () => settings,
    getDisabledFactIds: () => disabledFacts,
    getSecret: key => key === 'google' ? apiKey : 'huggingface-test-key'
});
mock('../module/database/db', { dbGetFactsList: async () => [{ id: 1, fact: 'The pub is open' }] });
let hugRequest;
mock('@huggingface/inference', {
    InferenceClient: class {
        async textToImage(options) {
            hugRequest = options;
            return new Blob(['hug image'], { type: 'image/png' });
        }
    }
});
let translationCalls = [];
mock('../module/outsource/gpt_translate', {
    askForTranslation: async input => {
        translationCalls.push(input);
        return 'translated prompt';
    }
});

const chatbot = require('../module/outsource/chatbot');
const painter = require('../module/outsource/photobot');
const google = require('../module/outsource/google');
const originalFetch = global.fetch;
const originalMkdir = fs.mkdir;
const originalWrite = fs.writeFile;
test.after(() => { global.fetch = originalFetch; fs.mkdir = originalMkdir; fs.writeFile = originalWrite; });

test('Gemini Flash chat sends system facts and maintains conversation', async () => {
    const requests = [];
    global.fetch = async (url, options) => {
        requests.push({ url, options, body: JSON.parse(options.body) });
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'private reasoning', thought: true }, { text: 'שלום!' }] }, finishReason: 'STOP' }]
        }));
    };
    assert.equal(await chatbot.talkToDavid('היי'), 'שלום!');
    assert.equal(await chatbot.talkToDavid('עוד'), 'שלום!');
    assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/test-flash:generateContent');
    assert.equal(requests[0].options.headers['x-goog-api-key'], 'google-test-key');
    const instructions = requests[0].body.systemInstruction.parts[0].text;
    assert.match(instructions, /^Be kind\n\nPriority 50 is neutral/);
    assert.match(instructions, /\[priority 50\/100\] The pub is open/);
    assert.equal(requests[0].body.generationConfig.maxOutputTokens, 500);
    assert.deepEqual(requests[1].body.contents, [
        { role: 'user', parts: [{ text: 'היי' }] },
        { role: 'model', parts: [{ text: 'שלום!' }] },
        { role: 'user', parts: [{ text: 'עוד' }] }
    ]);
});

test('Nano Banana receives original language and saves returned image for products', async () => {
    let request;
    global.fetch = async (url, options) => {
        request = { url, body: JSON.parse(options.body) };
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [
                { text: 'Image' },
                { inlineData: { mimeType: 'image/png', data: Buffer.from('png bytes').toString('base64') } }
            ] }, finishReason: 'STOP' }]
        }));
    };
    const writes = [];
    fs.mkdir = async () => {};
    fs.writeFile = async (...args) => { writes.push(args); };
    translationCalls = [];
    const imagePath = await painter.askForPhoto(2, 'חתול בפאב', 1);
    assert.equal(request.url, 'https://generativelanguage.googleapis.com/v1beta/models/test-image:generateContent');
    assert.equal(request.body.contents[0].parts[0].text, 'חתול בפאב watercolor');
    assert.deepEqual(request.body.generationConfig, { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '3:2' } });
    assert.deepEqual(translationCalls, []);
    assert.match(imagePath, /^\.\.\/photobot\/[a-f0-9-]+\.png$/);
    assert.equal(writes.length, 2);
    assert.equal(writes[0][1].toString(), 'png bytes');
});

test('translation is optional and existing Hugging Face provider remains usable', async () => {
    settings.painter.provider = 'huggingface';
    settings.painter.translateEnabled = true;
    settings.painter.model = 'test-hf-model';
    translationCalls = [];
    await painter.askForPhoto(1, 'בירה');
    assert.deepEqual(translationCalls, ['בירה']);
    assert.equal(hugRequest.inputs, 'translated prompt');
    assert.equal(hugRequest.model, 'test-hf-model');
    settings.painter.translateEnabled = false;
    translationCalls = [];
    await painter.askForPhoto(1, 'בירה');
    assert.deepEqual(translationCalls, []);
    assert.equal(hugRequest.inputs, 'בירה');
    settings.painter.provider = 'google';
    settings.painter.translateEnabled = true;
    global.fetch = async (url, options) => {
        assert.equal(JSON.parse(options.body).contents[0].parts[0].text, 'translated prompt');
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }] }));
    };
    await painter.askForPhoto(1, 'בירה');
    settings.painter.translateEnabled = false;
});

test('Google errors, blocked responses and malformed images fail explicitly', async () => {
    global.fetch = async () => new Response('quota exhausted', { status: 429 });
    await assert.rejects(chatbot.talkToDavid('hello'), /429.*quota exhausted/);
    global.fetch = async () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }));
    await assert.rejects(google.generateImage('prompt', settings.painter), /SAFETY/);
    global.fetch = async () => new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Image generation unavailable' }] }, finishReason: 'STOP' }]
    }));
    await assert.rejects(google.generateImage('prompt', settings.painter), /Image generation unavailable/);
    global.fetch = async () => new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'invalid!' } }] }, finishReason: 'STOP' }]
    }));
    await assert.rejects(google.generateImage('prompt', settings.painter), /invalid image data/);
    apiKey = '';
    await assert.rejects(chatbot.talkToDavid('hello'), /GEMINI_API_KEY not set/);
});

test('painter adds saved facts to the prompt only when enabled and within the limit', async () => {
    apiKey = 'google-test-key';
    const prompts = [];
    global.fetch = async (url, options) => {
        prompts.push(JSON.parse(options.body).contents[0].parts[0].text);
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }] }));
    };
    const dbModule = require('../module/database/db');
    const originalFacts = dbModule.dbGetFactsList;
    dbModule.dbGetFactsList = async () => [{ id: 1, fact: 'old fact' }, { id: 2, fact: 'The cat is orange' }];
    settings.painter.provider = 'google';
    settings.painter.translateEnabled = false;
    try {
        await painter.askForPhoto(1, 'a cat');
        assert.equal(prompts.at(-1), 'a cat');
        settings.painter.useFacts = true;
        settings.painter.factsPriority = 3;
        settings.painter.factsLimit = 1000;
        await painter.askForPhoto(1, 'a cat');
        assert.equal(prompts.at(-1), 'a cat\n\nOptional background, use only if relevant; the request above takes priority, do not depict it otherwise: old fact; The cat is orange');
        disabledFacts = new Set([1]);
        await painter.askForPhoto(1, 'a cat');
        assert.equal(prompts.at(-1), 'a cat\n\nOptional background, use only if relevant; the request above takes priority, do not depict it otherwise: The cat is orange');
        disabledFacts = new Set();
        settings.painter.factsPriority = 0;
        await painter.askForPhoto(1, 'a cat');
        assert.equal(prompts.at(-1), 'a cat');
        settings.painter.factsPriority = 10;
        await painter.askForPhoto(1, 'a cat');
        assert.match(prompts.at(-1), /^a cat\n\nMandatory: .*The cat is orange$/);
        settings.painter.factsPriority = 3;
        settings.painter.factsLimit = 20;
        await painter.askForPhoto(1, 'a cat');
        assert.equal(prompts.at(-1), 'a cat\n\nOptional background, use only if relevant; the request above takes priority, do not depict it otherwise: The cat is orange');
        settings.painter.factsLimit = 1000;
        settings.painter.summarizeFacts = true;
        settings.chatbot.provider = 'google';
        const fetchImage = global.fetch;
        global.fetch = async (url, options) => String(url).includes('image')
            ? fetchImage(url, options)
            : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'orange cat owner' }] } }] }));
        await painter.askForPhoto(1, 'a cat');
        assert.equal(prompts.at(-1), 'a cat\n\nOptional background, use only if relevant; the request above takes priority, do not depict it otherwise: orange cat owner');
        settings.painter.paintingStyle = '';
        await painter.askForPhoto(2, 'a cat');
        assert.ok(!prompts.at(-1).endsWith(' '));
        settings.painter.stylePreset = 'pixel-art';
        settings.painter.paintingStyle = 'neon';
        await painter.askForPhoto(2, 'a cat');
        assert.match(prompts.at(-1), /a cat.*pixel art style neon$/s);
    } finally {
        settings.painter.summarizeFacts = false;
        delete settings.painter.stylePreset;
        dbModule.dbGetFactsList = originalFacts;
        settings.painter.useFacts = false;
    }
});
