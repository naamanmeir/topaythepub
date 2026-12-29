const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAudioPlayer } = require('../module/tools/interactionAudio');
const { createInteractions } = require('../module/hardware/interactions');
const clips = require('../module/tools/audioClips');

const audioId = '11111111-1111-4111-8111-111111111111';
const connections = [
    { id: 'bar', sessionId: 'bar-session' },
    { id: 'phone', sessionId: 'phone-session', personal: true, customerId: 3 },
    { id: 'other', sessionId: 'other-session', personal: true, customerId: 4 },
    { id: 'revoked', sessionId: 'revoked-session', personal: true, customerId: 3 }
];

test('interaction audio reaches only the chosen eligible devices', async () => {
    let reached;
    let clip;
    const play = createAudioPlayer({}, {
        library: { read: async id => id === audioId ? Buffer.from('clip') : null },
        recipients: async () => connections.filter(client => client.id !== 'revoked'),
        events: { getConnectedClients: () => connections,
            sendEventTo: async (event, filter) => {
                clip = event.clip;
                reached = connections.filter(filter).map(client => client.id);
                return reached.length;
            } }
    });
    const send = async (target, context, extra) => {
        reached = [];
        await play({ audioId, target, ...extra }, context);
        return reached;
    };
    assert.deepEqual(await send('all'), ['bar', 'phone', 'other']);
    assert.deepEqual(await send('kiosk'), ['bar']);
    assert.deepEqual(await send('customers', {}, { customerIds: [3] }), ['phone']);
    assert.deepEqual(await send('source', { sessionId: 'phone-session' }), ['phone']);
    const first = clip;
    assert.deepEqual(await send('source', { sessionId: 'other-session' }), ['other']);
    assert.equal(clip, first, 'identical audio shares one temporary clip');
    assert.ok(clips.read(clip, 'personal:phone-session'));
    assert.equal(clips.read(clip, 'staff:bar-session')?.toString(), 'clip');
    assert.deepEqual(await send('source', {}), []);
    assert.deepEqual(await send('source', { manual: true }), ['bar']);
    await assert.rejects(play({ audioId: '22222222-2222-4222-8222-222222222222', target: 'all' }), { code: 'MISSING_AUDIO' });
});

test('audio actions validate, run without a controller and report an empty audience', async t => {
    t.mock.method(console, 'error', () => {});
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interaction-audio-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const played = [];
    const audits = [];
    let sent = 1;
    const engine = createInteractions({
        file: path.join(directory, 'rules.json'),
        hardware: { list: () => ({ devices: [] }) },
        audit: { recordAction: async record => audits.push(record) },
        playAudio: async (action, context) => { played.push([action.target, context.sessionId]); return sent; }
    });
    const rule = (trigger, action) => ({ name: 'Sound', enabled: true, trigger,
        filters: { customerId: null, productId: null }, groups: [[{ kind: 'audio', audioId, ...action }]] });
    assert.throws(() => engine.upsert(rule('manager_board', { target: 'source' })), /invalid-rule/);
    assert.throws(() => engine.upsert(rule('order', { target: 'customers', customerIds: [] })), /invalid-rule/);
    engine.upsert(rule('order_delete', { target: 'source' }));
    const run = async () => {
        await engine.triggerEvent('order_delete', { customerId: 3, sessionId: 'phone-session' });
        await new Promise(resolve => setImmediate(resolve));
        return engine.list().rules[0].status;
    };
    assert.deepEqual(await run(), { state: 'succeeded' });
    assert.deepEqual(played, [['source', 'phone-session']]);
    sent = 0;
    assert.deepEqual(await run(), { state: 'succeeded', warning: 'audio-no-recipients' });
    assert.ok(audits.some(record => record.action === '/jobs/interaction-audio' && record.outcome === 'failed'));
    assert.doesNotMatch(JSON.stringify(audits), /phone-session|11111111/);
});
