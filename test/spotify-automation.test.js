const test = require('node:test');
const assert = require('node:assert/strict');
const { createAutomation } = require('../module/tools/spotifyAutomation');
const { playlistId, randomTrack } = require('../module/tools/spotifyPlaylists');
test.after(() => require('../module/database/db').dbClose());

const playlist = 'A'.repeat(22);
const original = `spotify:track:${'B'.repeat(22)}`;
const chosen = `spotify:track:${'C'.repeat(22)}`;
const next = `spotify:track:${'D'.repeat(22)}`;
const context = `spotify:playlist:${playlist}`;

function fixture() {
    let time = 100000;
    let job = { orderId: '42', clientId: 1, playlistId: playlist, source: 'interaction', status: 'pending', createdMs: time, orderExists: true };
    let playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: original, duration_ms: 60000 }, progress_ms: 12345 };
    const calls = [];
    const audits = [];
    let failPlay = false;
    let failPlayAfter = false;
    let failPlayback = false;
    let failRestoreAfter = false;
    let failRestoreStatus = 0;
    let failPauseAfter = false;
    let queue = [];
    let queueErrorStatus = 0;
    let onPlaylist = () => {};
    let devices = [{ id: 'speaker', is_active: true, is_restricted: false }];
    let settings = { deviceId: 'speaker', normalPlaylist: playlist };
    const store = {
        next: async () => ['pending', 'waiting', 'starting', 'playing', 'restoring'].includes(job.status) ? structuredClone(job) : null,
        update: async (before, status, values = {}) => {
            if (job.status !== before.status) return false;
            job = { ...job, ...values, status };
            return true;
        }
    };
    const database = {
        dbSpotifyWithLock: async callback => { await callback(store); return true; },
        dbSpotifySettings: async () => settings
    };
    const service = {
        status: async () => ({ configured: true, connected: true, expired: false }),
        request: async (url, options) => {
            calls.push([url, options]);
            if (url.startsWith('/playlists/')) {
                onPlaylist();
                return { items: [{ item: { type: 'track', uri: chosen, duration_ms: 30000 } }], next: null };
            }
            if (url === '/me/player') {
                if (failPlayback) throw new Error('connection lost');
                return structuredClone(playback);
            }
            if (url === '/me/player/devices') return { devices: structuredClone(devices) };
            if (url === '/me/player/queue') {
                if (queueErrorStatus) throw Object.assign(new Error('queue unavailable'), { status: queueErrorStatus });
                return { queue: structuredClone(queue) };
            }
            if (url.startsWith('/me/player/pause')) {
                if (playback) playback.is_playing = false;
                if (failPauseAfter) throw new Error('connection lost');
                return null;
            }
            if (url.startsWith('/me/player/play')) {
                const body = JSON.parse(options.body);
                const selecting = body.uris?.[0] === chosen || (body.context_uri === context && body.offset?.uri === chosen);
                if (selecting && failPlay) throw new Error('connection lost');
                if (!selecting && failRestoreStatus) {
                    const status = failRestoreStatus;
                    failRestoreStatus = 0;
                    throw Object.assign(new Error('Spotify rejected restore'), { status });
                }
                if (body.uris) playback = { is_playing: true, device: { id: 'speaker' }, context: null,
                    item: { uri: body.uris[0] }, progress_ms: body.position_ms || 0 };
                else playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: body.context_uri },
                    item: { uri: body.offset && body.offset.uri }, progress_ms: body.position_ms };
                if (selecting && failPlayAfter) throw new Error('connection lost');
                if (!selecting && failRestoreAfter) throw new Error('connection lost');
                return null;
            }
            throw new Error('Unexpected request');
        }
    };
    const makeAutomation = () => createAutomation({ database, service, audit: { recordAction: async entry => audits.push(entry) }, now: () => time, random: () => 0 });
    const automation = makeAutomation();
    return { automation, makeAutomation, calls, audits, get job() { return job; }, get playback() { return playback; },
        set playback(value) { playback = value; }, set failPlay(value) { failPlay = value; },
        set failPlayAfter(value) { failPlayAfter = value; }, set devices(value) { devices = value; },
        set failPlayback(value) { failPlayback = value; }, set failRestoreAfter(value) { failRestoreAfter = value; },
        set failRestoreStatus(value) { failRestoreStatus = value; }, set failPauseAfter(value) { failPauseAfter = value; },
        set queue(value) { queue = value; },
        set queueErrorStatus(value) { queueErrorStatus = value; },
        set settings(value) { settings = value; }, set source(value) { job.source = value; },
        set timing(value) { job.timing = value; },
        set policy(value) { job.policy = value; },
        set clientExists(value) { job.clientExists = value; },
        set orderExists(value) { job.orderExists = value; if (!value) job.orderId = null; },
        set onPlaylist(value) { onPlaylist = value; },
        set time(value) { time = value; }, get time() { return time; } };
}

async function beginSong(f) {
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
}

test('playlist links are restricted to Spotify and random selection skips unplayable entries across pages', async () => {
    assert.equal(playlistId(`https://open.spotify.com/playlist/${playlist}?si=abc`), playlist);
    assert.equal(playlistId(`spotify:playlist:${playlist}`), playlist);
    assert.equal(playlistId(`https://evil.example/playlist/${playlist}`), null);
    const seen = [];
    const track = await randomTrack(async endpoint => {
        seen.push(endpoint);
        return seen.length === 1 ? { items: [{ is_local: true, item: { type: 'track', uri: original, duration_ms: 1 } }], next: 'more' } :
            { items: [{ item: { type: 'track', uri: chosen, duration_ms: 30000 } }], next: null };
    }, playlist, () => 0);
    assert.equal(track.uri, chosen);
    assert.match(seen[1], /offset=1/);
    await assert.rejects(randomTrack(async () => ({ items: [], next: null }), playlist), { code: 'EMPTY_PLAYLIST' });
});

test('only interaction requests play; retired automatic requests are skipped', async () => {
    const interaction = fixture();
    await beginSong(interaction);
    assert.equal(interaction.job.status, 'playing');
    interaction.time += 30000;
    interaction.playback.progress_ms = 30000;
    await interaction.automation.run();
    assert.equal(interaction.job.status, 'done');
    const automatic = fixture();
    automatic.source = 'automatic';
    await automatic.automation.run();
    assert.equal(automatic.job.status, 'skipped');
    assert.equal(automatic.job.error, 'automatic_retired');
    assert.equal(automatic.calls.length, 0);
});

test('a customer test without an order uses the same song and restore flow', async () => {
    const f = fixture();
    f.source = 'test';
    f.orderExists = false;
    await beginSong(f);
    assert.equal(f.job.status, 'playing');
    f.time += 30000;
    f.playback.progress_ms = 30000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 2);
    assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-done' && !('orderId' in entry)));
});

test('non-order customer events use the same playback flow and require an existing customer', async () => {
    const f = fixture();
    f.source = 'event';
    f.orderExists = false;
    f.clientExists = true;
    f.policy = 'takeover';
    f.timing = 'instant';
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
    const removed = fixture();
    removed.source = 'event';
    removed.orderExists = false;
    removed.clientExists = false;
    await removed.automation.run();
    assert.equal(removed.job.error, 'customer_removed');
    assert.equal(removed.calls.length, 0);
});

test('instant timing plays immediately and resumes the interrupted track and position', async () => {
    for (const source of ['interaction', 'test']) {
        const f = fixture();
        f.source = source;
        if (source === 'test') f.orderExists = false;
        f.timing = 'instant';
        await f.automation.run();
        assert.equal(f.job.status, 'playing');
        let plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
        assert.equal(plays.length, 1);
        assert.deepEqual(JSON.parse(plays[0][1].body), { context_uri: context, offset: { uri: chosen } });
        f.time += 30000;
        f.playback.progress_ms = 30000;
        await f.automation.run();
        assert.equal(f.job.status, 'done');
        plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
        assert.deepEqual(JSON.parse(plays[1][1].body),
            { context_uri: context, position_ms: 12345, offset: { uri: original } });
        assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-play' && entry.outcome === 'succeeded'));
    }
});

test('customer takeover immediately continues the customer playlist without restoring', async () => {
    const f = fixture();
    f.timing = 'instant';
    f.policy = 'takeover';
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.deepEqual(JSON.parse(f.calls.find(([url]) => url.startsWith('/me/player/play'))[1].body),
        { context_uri: context, offset: { uri: chosen } });
});

test('customer share restores the actual next track without a playlist context after manual changes', async () => {
    const f = fixture();
    f.timing = 'next';
    f.policy = 'share';
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: null,
        item: { uri: next, duration_ms: 60000 }, progress_ms: 1000 };
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    f.playback = { is_playing: true, device: { id: 'another' }, context: null, item: { uri: original }, progress_ms: 0 };
    f.time += 1000;
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    f.time += 29000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    const plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
    assert.deepEqual(JSON.parse(plays[1][1].body), { uris: [next], position_ms: 1000 });
});

test('customer share stops when there is no previous next song', async () => {
    for (const state of ['idle', 'paused', 'ended']) {
        const f = fixture();
        f.timing = 'next';
        f.policy = 'share';
        if (state === 'idle') {
            f.playback = null;
            await f.automation.run();
        } else if (state === 'paused') {
            f.playback.is_playing = false;
            await f.automation.run();
        } else {
            await f.automation.run();
            f.time += 47655;
            f.playback.is_playing = false;
            f.playback.progress_ms = 60000;
            await f.automation.run();
        }
        assert.equal(f.job.status, 'playing');
        f.time += 30000;
        await f.automation.run();
        assert.equal(f.job.status, 'done');
        assert.equal(f.playback.is_playing, false);
        assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/pause')).length, 1);
    }
});

test('customer share plays immediately when paused even if the previous queue cannot be restored', async () => {
    for (const reason of ['unsupported', 'forbidden', 'missing', 'invalid']) {
        const f = fixture();
        f.timing = 'next';
        f.policy = 'share';
        f.playback.is_playing = false;
        if (reason === 'unsupported') f.queue = [{ uri: 'spotify:local:unsupported' }];
        if (reason === 'forbidden') f.queueErrorStatus = 403;
        if (reason === 'missing') f.queueErrorStatus = 404;
        if (reason === 'invalid') f.queue = null;
        await f.automation.run();
        assert.equal(f.job.status, 'playing', reason);
        assert.deepEqual(JSON.parse(f.calls.find(([url]) => url.startsWith('/me/player/play'))[1].body), { uris: [chosen] });
        f.time += 30000;
        await f.automation.run();
        assert.equal(f.job.status, 'failed');
        assert.equal(f.job.error, 'restore_unavailable');
        assert.equal(f.playback.is_playing, false);
        assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-failed' && entry.outcome === 'failed'));
    }
});

test('customer share saves the next queued song when playback is paused', async () => {
    const f = fixture();
    f.timing = 'next';
    f.policy = 'share';
    f.playback.is_playing = false;
    f.queue = [{ uri: next }];
    await f.automation.run();
    assert.equal(f.job.snapshot.item, next);
    f.time += 30000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.deepEqual(JSON.parse(f.calls.filter(([url]) => url.startsWith('/me/player/play'))[1][1].body),
        { uris: [next], position_ms: 0 });
});

test('customer share reports unavailable restoration after an uncertain pause', async () => {
    const f = fixture();
    f.timing = 'next';
    f.policy = 'share';
    f.playback.is_playing = false;
    f.queue = [{ uri: 'spotify:local:unsupported' }];
    await f.automation.run();
    f.time += 30000;
    f.failPauseAfter = true;
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'restoring');
    f.failPauseAfter = false;
    f.time += 30000;
    await f.makeAutomation().run();
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'restore_unavailable');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/pause')).length, 1);
});

test('customer share falls back to the exact track if Spotify rejects the prior context', async () => {
    const f = fixture();
    f.timing = 'next';
    f.policy = 'share';
    await beginSong(f);
    f.failRestoreStatus = 404;
    f.time += 30000;
    await f.automation.run();
    const plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
    assert.equal(f.job.status, 'done');
    assert.deepEqual(JSON.parse(plays.at(-1)[1].body), { uris: [next], position_ms: 0 });
});

test('customer share reconciles an uncertain stop without repeating it', async () => {
    const f = fixture();
    f.timing = 'next';
    f.policy = 'share';
    f.playback = null;
    await f.automation.run();
    f.failPauseAfter = true;
    f.time += 30000;
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'restoring');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/pause')).length, 1);
});

test('customer share reconciles an uncertain next-track restore without replaying it', async () => {
    const f = fixture();
    f.timing = 'next';
    f.policy = 'share';
    await f.automation.run();
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: null,
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
    f.failRestoreAfter = true;
    f.time += 30000;
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'restoring');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 2);
});

test('instant timing starts the customer playlist when paused or no playlist is playing', async () => {
    for (const paused of [true, false]) {
        const f = fixture();
        f.timing = 'instant';
        if (paused) f.playback.is_playing = false;
        else f.playback.context = null;
        await f.automation.run();
        assert.equal(f.job.status, 'done');
        const plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
        assert.equal(plays.length, 1);
        assert.deepEqual(JSON.parse(plays[0][1].body), { context_uri: context, offset: { uri: chosen } });
    }
});

test('instant timing does not interrupt after playback changes or with invalid timing', async () => {
    const changed = fixture();
    changed.timing = 'instant';
    changed.onPlaylist = () => { changed.playback.item.uri = next; };
    await changed.automation.run();
    assert.equal(changed.job.error, 'manual_change');
    assert.equal(changed.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);

    const invalid = fixture();
    invalid.timing = 'invalid';
    await invalid.automation.run();
    assert.equal(invalid.job.error, 'invalid_state');
    assert.equal(invalid.calls.length, 0);
});

test('an uncertain instant switch is reconciled only in the customer playlist', async () => {
    for (const changed of [false, true]) {
        const f = fixture();
        f.timing = 'instant';
        f.failPlayAfter = true;
        await assert.rejects(f.automation.run(), /connection lost/);
        assert.equal(f.job.status, 'starting');
        if (changed) f.playback.context.uri = `spotify:playlist:${'Z'.repeat(22)}`;
        f.time += 31000;
        await f.automation.run();
        assert.equal(f.job.status, changed ? 'failed' : 'playing');
        assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
    }
});

test('orders and customer tests use the active device and current playlist without saved settings', async () => {
    for (const source of ['interaction', 'test']) {
        const f = fixture();
        f.source = source;
        if (source === 'test') f.orderExists = false;
        f.settings = { deviceId: null, normalPlaylist: null };
        await beginSong(f);
        assert.equal(f.job.status, 'playing');
        assert.equal(f.job.snapshot.deviceId, 'speaker');
        f.time += 30000;
        f.playback.progress_ms = 30000;
        await f.automation.run();
        assert.equal(f.job.status, 'done');
        const restore = f.calls.filter(([url]) => url.startsWith('/me/player/play'))[1];
        assert.deepEqual(JSON.parse(restore[1].body), { context_uri: context, position_ms: 0, offset: { uri: next } });
    }
});

test('an active playlist provides a fallback when the next queued track has no context', async () => {
    const f = fixture();
    f.settings = { deviceId: null, normalPlaylist: null };
    await f.automation.run();
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: null,
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.snapshot.context, context);
    f.time += 30000;
    f.playback.progress_ms = 30000;
    await f.automation.run();
    const restore = f.calls.filter(([url]) => url.startsWith('/me/player/play'))[1];
    assert.deepEqual(JSON.parse(restore[1].body), { context_uri: context, position_ms: 0 });
});

test('customer songs honor configured device settings', async () => {
    const mismatch = fixture();
    mismatch.settings = { deviceId: 'other', normalPlaylist: null };
    await mismatch.automation.run();
    assert.equal(mismatch.job.error, 'device_unavailable');

    const changed = fixture();
    changed.settings = { deviceId: null, normalPlaylist: null };
    await changed.automation.run();
    changed.settings = { deviceId: 'other', normalPlaylist: null };
    await changed.automation.run();
    assert.equal(changed.job.error, 'invalid_settings');
});

test('paused playback starts and continues the customer playlist for orders and tests', async () => {
    for (const source of ['interaction', 'test']) {
        const f = fixture();
        f.source = source;
        if (source === 'test') f.orderExists = false;
        f.settings = { deviceId: null, normalPlaylist: null };
        f.playback.is_playing = false;
        await f.automation.run();
        assert.equal(f.job.status, 'done');
        const plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
        assert.equal(plays.length, 1);
        assert.deepEqual(JSON.parse(plays[0][1].body), { context_uri: context, offset: { uri: chosen } });
        await f.automation.run();
        assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
    }
});

test('no playback selects an available device and avoids guessing between devices', async () => {
    const f = fixture();
    f.playback = null;
    f.settings = { deviceId: null, normalPlaylist: null };
    f.devices = [{ id: 'speaker', is_active: false }, { id: 'restricted', is_restricted: true }];
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.match(f.calls.find(([url]) => url.startsWith('/me/player/play'))[0], /device_id=speaker/);

    const ambiguous = fixture();
    ambiguous.playback = null;
    ambiguous.settings = { deviceId: null, normalPlaylist: null };
    ambiguous.devices = [{ id: 'speaker' }, { id: 'other' }];
    await ambiguous.automation.run();
    assert.equal(ambiguous.job.error, 'device_unavailable');
    assert.equal(ambiguous.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);

    const selected = fixture();
    selected.playback = null;
    selected.settings = { deviceId: 'speaker', normalPlaylist: null };
    selected.devices = [{ id: 'speaker' }, { id: 'other' }];
    await selected.automation.run();
    assert.equal(selected.job.status, 'done');
});

test('malformed playback state does not start the customer playlist', async () => {
    const f = fixture();
    f.playback = {};
    await assert.rejects(f.automation.run(), /Invalid Spotify playback response/);
    assert.equal(f.job.error, 'service_unavailable');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
});

test('a playing track without a playlist finishes before the customer playlist continues', async () => {
    for (const naturalStop of [true, false]) {
        const f = fixture();
        f.playback.context = null;
        await f.automation.run();
        assert.equal(f.job.status, 'waiting');
        f.time += 47655;
        if (naturalStop) {
            f.playback.is_playing = false;
            f.playback.progress_ms = 60000;
        } else {
            f.playback.item = { uri: next, duration_ms: 60000 };
            f.playback.progress_ms = 0;
        }
        await f.automation.run();
        assert.equal(f.job.status, 'done');
        const plays = f.calls.filter(([url]) => url.startsWith('/me/player/play'));
        assert.equal(plays.length, 1);
        assert.deepEqual(JSON.parse(plays[0][1].body), { context_uri: context, offset: { uri: chosen } });
    }
});

test('paused playback changes during selection are not overwritten', async () => {
    for (const change of ['resume', 'seek']) {
        const f = fixture();
        f.playback.is_playing = false;
        f.onPlaylist = () => {
            if (change === 'resume') f.playback.is_playing = true;
            else f.playback.progress_ms += 1000;
        };
        await f.automation.run();
        assert.equal(f.job.error, 'manual_change');
        assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
    }
});

test('an uncertain customer-playlist start is reconciled without replaying it', async () => {
    const f = fixture();
    f.playback.is_playing = false;
    f.failPlayAfter = true;
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'starting');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
    const failed = fixture();
    failed.playback.is_playing = false;
    failed.failPlay = true;
    await assert.rejects(failed.automation.run(), /connection lost/);
    failed.time += 31000;
    await failed.automation.run();
    assert.equal(failed.job.error, 'start_uncertain');
    assert.equal(failed.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('a legacy request already playing is still restored', async () => {
    const f = fixture();
    await beginSong(f);
    f.source = 'automatic';
    f.time += 30000;
    f.playback.progress_ms = 30000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 2);
});

test('order plays one selected song then restores the previous context and position', async () => {
    const f = fixture();
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
    f.time += 20000;
    f.playback.progress_ms += 20000;
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    f.time += 27655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.trackUri, chosen);
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
    f.time += 30000;
    f.playback.progress_ms = 30000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    const body = JSON.parse(f.calls.filter(([url]) => url.startsWith('/me/player/play'))[1][1].body);
    assert.deepEqual(body, { context_uri: context, position_ms: 0, offset: { uri: next } });
    assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-play' && entry.outcome === 'succeeded'));
    assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-done' && entry.orderId === 42));
});

test('manual playback changes cancel restoration', async () => {
    const f = fixture();
    await beginSong(f);
    f.time += 3000;
    f.playback = { is_playing: true, device: { id: 'speaker' }, item: { uri: original } };
    await f.automation.run();
    assert.equal(f.job.status, 'skipped');
    assert.equal(f.job.error, 'manual_change');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('playback changes while selecting a track do not get overwritten', async () => {
    const f = fixture();
    f.onPlaylist = () => { f.playback = { is_playing: true, device: { id: 'speaker' }, item: { uri: chosen } }; };
    await f.automation.run();
    assert.equal(f.job.status, 'skipped');
    assert.equal(f.job.error, 'manual_change');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
});

test('a start with an unknown outcome is not blindly repeated', async () => {
    const f = fixture();
    f.failPlay = true;
    await f.automation.run();
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'starting');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'start_uncertain');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('pending service failures stop after three persisted attempts', async () => {
    const f = fixture();
    f.failPlayback = true;
    for (let attempt = 1; attempt <= 3; attempt++) {
        await assert.rejects(f.automation.run(), /connection lost/);
        assert.equal(f.job.attempts, attempt);
        f.time += 31000;
    }
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'service_unavailable');
    await f.automation.run();
    assert.equal(f.calls.length, 3);
});

test('a restore with an uncertain response is recognized without repeating it', async () => {
    const f = fixture();
    await beginSong(f);
    f.time += 30000;
    f.playback.progress_ms = 30000;
    f.failRestoreAfter = true;
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'restoring');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 2);
});

test('an overdue playing request fails without restoring over later playback', async () => {
    const f = fixture();
    await beginSong(f);
    f.time += 150001;
    await f.automation.run();
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'playback_timeout');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('waiting detects an early skip, pause, or seek without starting the requested song', async () => {
    for (const change of ['skip', 'pause', 'seek']) {
        const f = fixture();
        await f.automation.run();
        f.time += 5000;
        if (change === 'skip') f.playback.item.uri = next;
        if (change === 'pause') f.playback.is_playing = false;
        if (change === 'seek') f.playback.progress_ms = 55000;
        await f.automation.run();
        assert.equal(f.job.status, 'skipped', change);
        assert.equal(f.job.error, 'manual_change');
        assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
    }
});

test('a waiting request survives restart and handles a repeated current track', async () => {
    const f = fixture();
    await f.automation.run();
    f.time += 47655;
    f.playback.progress_ms = 0;
    await f.makeAutomation().run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.snapshot.item, original);
});

test('a natural transition to a queued track without context uses the fallback playlist', async () => {
    const f = fixture();
    await f.automation.run();
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: null,
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.snapshot.context, context);
    assert.equal(f.job.snapshot.item, null);
});

test('a missed track transition after a long interruption does not overwrite later playback', async () => {
    const f = fixture();
    await f.automation.run();
    f.time += 70000;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 22345 };
    await f.makeAutomation().run();
    assert.equal(f.job.status, 'skipped');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
});
