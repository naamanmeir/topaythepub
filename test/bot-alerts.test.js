const { describe, test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-alerts-'));
process.env.BOT_CONFIG_DIR = directory;
const store = require('../module/tools/botConfigStore');
const { createBotAlerts, classify } = require('../module/tools/botAlerts');

const depleted = new Error('Google Gemini request failed (402): {"error":{"message":"Your prepayment credits are depleted."}}');

function harness(config = {}) {
    const settings = store.getSettings();
    Object.assign(settings.alerts, config);
    store.save(settings, {}, []);
    const sent = [];
    const audited = [];
    let time = 1000;
    const alerts = createBotAlerts({
        events: { sendEventTo: async (event, filter) => sent.push({ event, filter }) },
        audit: { recordAction: async entry => audited.push(entry) },
        logger: { error() {} }, notify() {}, now: () => time
    });
    return { alerts, sent, audited, advance: minutes => { time += minutes * 60000; } };
}

describe('robot credit alerts', () => {
    beforeEach(() => fs.rmSync(path.join(directory, 'bots.json'), { force: true }));
    after(() => fs.rmSync(directory, { recursive: true, force: true }));

    test('recognizes only billing failures', () => {
        const settings = store.getSettings();
        assert.deepEqual(classify(depleted, 'painter', settings), { provider: 'google', status: 402 });
        assert.equal(classify(new Error('OpenAI request failed (429): {"code":"insufficient_quota"}'), 'chatbot', settings).provider, 'openai');
        assert.equal(classify(new Error('Google Gemini request failed (429): slow down'), 'chatbot', settings), null);
        assert.equal(classify(new Error('Google Gemini did not respond within 60 seconds'), 'chatbot', settings), null);
    });

    test('alerts management once per interval and clears when the robot works again', async () => {
        const { alerts, sent, audited, advance } = harness();
        await alerts.raise('painter', depleted);
        await alerts.raise('painter', depleted);
        assert.equal(alerts.list()[0].count, 2);
        assert.equal(sent.length, 0);
        assert.equal(alerts.dismiss('google'), true);
        assert.deepEqual(alerts.list(), []);
        advance(61);
        await alerts.raise('painter', depleted);
        assert.equal(alerts.list().length, 1);
        await alerts.resolve('chatbot');
        assert.equal(alerts.list().length, 1);
        await alerts.resolve('painter');
        assert.deepEqual(alerts.list(), []);
        assert.deepEqual(audited.map(entry => entry.action), ['/bots/budget-alert', '/bots/budget-alert-cleared']);
    });

    test('sends to the chosen terminals and users only', async () => {
        const { alerts, sent } = harness({ terminals: true, users: 'admins' });
        await alerts.raise('chatbot', depleted);
        const staff = { userClass: 10, shop: false, personal: false };
        const kiosk = { userClass: 100, shop: true, personal: false };
        const customer = { shop: true, personal: true, customer: 'dana' };
        assert.deepEqual(sent.map(({ event, filter }) => [event.type, [staff, kiosk, customer].filter(filter)]),
            [['ticker', [kiosk]], ['message', [staff]]]);
    });
});
