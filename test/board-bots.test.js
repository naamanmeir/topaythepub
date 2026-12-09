const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');

const configPath = require.resolve('../module/tools/botConfigStore');
require.cache[configPath] = {
    id: configPath, filename: configPath, loaded: true,
    exports: {
        getSettings: () => ({
            chatbot: {
                provider: process.env.CHATBOT_PROVIDER || 'openai', factsLimit: 6000,
                openaiModel: 'gpt-6-luna', anthropicModel: 'claude-sonnet-5-5', maxTokens: 800
            },
            painter: { model: 'stabilityai/stable-diffusion-xl-base-1.0', paintingStyle: 'ghibli style', translationPrompt: 'Translate to English' }
        }),
        getDisabledFactIds: () => new Set(),
        getSecret: key => process.env[{ openai: 'OPENAI_API_KEY', anthropic: 'CLAUDE_API_KEY', huggingface: 'HUGGINGFACE_CIRCULUS' }[key]]
    }
};

const dbPath = require.resolve('../module/database/db');
let facts = [{ id: 1, fact: 'Be friendly' }];
let removed = 0;
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbGetFactsList: async () => facts,
        dbRemoveFactById: async id => { facts = facts.filter(row => row.id !== id); removed++; }
    }
};

const sdkPath = require.resolve('@huggingface/inference');
let imageCall;
let imageResult;
require.cache[sdkPath] = {
    id: sdkPath, filename: sdkPath, loaded: true,
    exports: {
        InferenceClient: class {
            async textToImage(options) {
                imageCall = options;
                return imageResult;
            }
        }
    }
};

const chatbot = require('../module/outsource/chatbot');
const translate = require('../module/outsource/gpt_translate');
const photobot = require('../module/outsource/hug_circulus');
const originalFetch = global.fetch;
const originalWriteFile = fs.writeFile;
const originalMkdir = fs.mkdir;

test.after(() => { global.fetch = originalFetch; fs.writeFile = originalWriteFile; fs.mkdir = originalMkdir; });

test('OpenAI chat uses fresh facts and preserves the previous exchange', async () => {
    process.env.CHATBOT_PROVIDER = 'openai';
    process.env.OPENAI_API_KEY = 'test-key';
    const calls = [];
    global.fetch = async (url, options) => {
        calls.push({ url, body: JSON.parse(options.body) });
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Hello!' } }] }));
    };
    assert.equal(await chatbot.talkToDavid('First'), 'Hello!');
    facts = [{ id: 1, fact: 'New fact' }];
    await chatbot.talkToDavid('Second');
    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.deepEqual(calls[1].body.messages, [
        { role: 'system', content: 'New fact' },
        { role: 'user', content: 'First' },
        { role: 'assistant', content: 'Hello!' },
        { role: 'user', content: 'Second' }
    ]);
    await translate.askForTranslation('שלום');
    assert.equal(calls[2].body.messages[1].content, 'שלום');
    await assert.rejects(translate.askForTranslation('  '), /empty/);
});

test('Anthropic uses the Messages API and handles error responses', async () => {
    process.env.CHATBOT_PROVIDER = 'anthropic';
    process.env.CLAUDE_API_KEY = 'test-key';
    facts = [{ id: 2, fact: 'x'.repeat(6001) }, { id: 3, fact: 'Keep this' }];
    global.fetch = async (url, options) => {
        assert.equal(url, 'https://api.anthropic.com/v1/messages');
        assert.equal(options.headers['anthropic-version'], '2023-06-01');
        assert.equal(JSON.parse(options.body).system, 'Keep this');
        return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Hi' }] }));
    };
    assert.equal(await chatbot.talkToDavid('Hello'), 'Hi');
    assert.equal(removed, 1);
    global.fetch = async () => new Response('unavailable', { status: 503 });
    await assert.rejects(chatbot.talkToDavid('Again'), /503/);
});

test('photobot saves the returned image in both locations for products', async () => {
    process.env.HUGGINGFACE_CIRCULUS = 'test-key';
    imageResult = new Blob(['image bytes'], { type: 'image/png' });
    const writes = [];
    const dirs = [];
    fs.mkdir = async dir => { dirs.push(dir); };
    fs.writeFile = async (...args) => { writes.push(args); };
    const result = await photobot.askForPhoto(2, '../cat', 1);
    assert.equal(imageCall.inputs, '../cat ghibli style');
    assert.match(result, /^\.\.\/photobot\/[a-f0-9-]+\.png$/);
    assert.equal(writes.length, 2);
    assert.equal(dirs.length, 2);
    assert.match(writes[0][0], /\/public\/img\/photobot\/[a-f0-9-]+\.png$/);
    assert.match(writes[1][0], /\/public\/img\/items\/[a-f0-9-]+\.png$/);
    assert.equal(writes[0][1].toString(), 'image bytes');
});

test('photobot rejects provider errors and non-image responses without writing', async () => {
    let writes = 0;
    fs.writeFile = async () => { writes++; };
    imageResult = new Blob(['error'], { type: 'application/json' });
    await assert.rejects(photobot.askForPhoto(1, 'cat'), /response type/);
    await assert.rejects(photobot.askForPhoto(1, ' '), /empty/);
    assert.equal(writes, 0);
});
