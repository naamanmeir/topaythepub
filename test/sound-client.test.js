const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ejs = require('ejs');

test('the kiosk audio toggle stays outside the refreshed message and greeting row', () => {
    const render = ejs.compile(fs.readFileSync(require.resolve('../views/index.ejs'), 'utf8'), { client: true });
    const topMenuHtml = require('../module/html/main/topMenu').buildHtml({});
    for (const lang of ['he', 'en']) {
        const html = render({ lang, uiConfigJson: '{}', headerHtml: '', footerHtml: '', topMenuHtml,
            labels: { muteMessages: 'Hide messages', showMessages: 'Show messages',
                messageMuteLoadError: 'Load failed', messageMuteSaveError: 'Save failed' } },
        undefined, () => '');
        const topRow = html.match(/id="divFullPage">([\s\S]*?)<div class="messageGreetingRow"/)?.[1];
        assert.match(topRow, /<button type="button" data-sound-toggle><\/button>/);
        assert.equal((html.match(/data-sound-toggle/g) || []).length, 1);
        assert.doesNotMatch(topMenuHtml, /data-sound-toggle/);
    }
});

function setup(initial = null, path = '/personal/', fetchSettings) {
    const listeners = {};
    const windowListeners = {};
    const stored = new Map(initial ? [['pub-sound-enabled', initial]] : []);
    const button = {
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        closest() { return this; }
    };
    const oscillators = [];
    const clips = [];
    const buffers = [];
    const sources = [];
    class AudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
        createBuffer(channels, length, sampleRate) {
            const samples = new Float32Array(length);
            const buffer = { duration: length / sampleRate, getChannelData: () => samples };
            buffers.push(buffer);
            return buffer;
        }
        createBufferSource() {
            const source = { connect() {}, start() { this.started = true; },
                stop(at) { this.stops = (this.stops || 0) + 1; this.stopAt = at; } };
            sources.push(source);
            return source;
        }
        createBiquadFilter() { return { frequency: {}, connect() {} }; }
        createOscillator() {
            const oscillator = { frequency: {}, connect() {}, start() { this.started = true; }, stop() { this.stops = (this.stops || 0) + 1; } };
            oscillators.push(oscillator);
            return oscillator;
        }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    }
    class Audio {
        constructor(src) { this.src = src; clips.push(this); }
        play() { this.played = true; return Promise.resolve(); }
        pause() { this.paused = true; }
        removeAttribute() {}
        load() {}
    }
    const document = {
        documentElement: { lang: 'en' },
        querySelectorAll: () => [button],
        addEventListener: (name, callback) => { listeners[name] = callback; }
    };
    const window = { AudioContext, addEventListener: (name, callback) => { windowListeners[name] = callback; } };
    const localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-tone.js'), 'utf8'), { window });
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/sound.js'), 'utf8'), {
        window, document, localStorage, Audio, location: { pathname: path }, console,
        fetch: fetchSettings || (async () => ({ ok: true, json: async () => ({
            interaction: 'tone:interaction', order: 'tone:order', postSent: 'tone:message',
            postReceived: 'tone:message', messageReceived: 'tone:message'
        }) }))
    });

    return { window, listeners, windowListeners, stored, button, oscillators, clips, buffers, sources };
}

test('sound toggle persists, mutes active playback and blocks further sounds', () => {
    const env = setup();
    assert.equal(env.button.textContent, 'Sound On');
    env.window.pubSound.play('order');
    assert.equal(env.oscillators.length, 0);
    env.listeners.pointerdown();
    env.window.pubSound.play('order');
    assert.equal(env.oscillators.length, 1);
    const id = '12345678-1234-1234-1234-123456789abc';
    env.window.pubSound.handleEvent({ type: 'sound', clip: id });
    assert.equal(env.clips[0].src, '/personal/api/audio/' + id);
    assert.equal(env.clips[0].played, true);
    env.listeners.click({ target: env.button });
    assert.equal(env.clips[0].paused, true);
    assert.equal(env.stored.get('pub-sound-enabled'), 'off');
    assert.equal(env.button.attributes['aria-pressed'], 'false');
    env.window.pubSound.handleEvent({ type: 'sound', clip: id });
    env.window.pubSound.play('message');
    assert.equal(env.clips.length, 1);
    assert.equal(env.oscillators.length, 1);
    assert.equal(setup('off').button.textContent, 'Sound Off');
    env.windowListeners.storage({ key: 'pub-sound-enabled', newValue: 'on' });
    assert.equal(env.button.textContent, 'Sound On');
});

test('only recognized cues and same-origin clip identifiers are played', () => {
    const env = setup(null, '/app');
    env.listeners.pointerdown();
    env.window.pubSound.handleEvent({ type: 'sound', cue: 'message' });
    env.window.pubSound.handleEvent({ type: 'sound', cue: 'unknown' });
    env.window.pubSound.handleEvent({ type: 'sound', clip: 'https://other.invalid/file' });
    assert.equal(env.oscillators.length, 1);
    assert.equal(env.clips.length, 0);
    env.window.pubSound.handleEvent({ type: 'sound', clip: '12345678-1234-1234-1234-123456789abc' });
    assert.match(env.clips[0].src, /^\/events\/audio\//);
});

test('all client pages load the shared tone player before sound playback', () => {
    for (const page of ['../views/index.ejs', '../public/personal/index.html']) {
        const html = fs.readFileSync(require.resolve(page), 'utf8');
        const shared = html.indexOf('/audio-tone.js');
        const sound = html.indexOf('/sound.js');
        assert.ok(shared >= 0 && shared < sound, page);
    }
});

test('newest configuration wins and saved messages respect mute and playback failures', async () => {
    const requests = [];
    const env = setup(null, '/personal/', () => new Promise(resolve => requests.push(resolve)));
    env.listeners.pointerdown();
    const first = env.window.pubSound.refresh();
    const second = env.window.pubSound.refresh();
    const defaults = { interaction: 'tone:interaction', order: 'tone:order', postSent: 'tone:message',
        postReceived: 'tone:message', messageReceived: 'tone:message' };
    const id = '12345678-1234-4234-8234-123456789abc';
    requests[1]({ ok: true, json: async () => ({ ...defaults, interaction: 'off', order: `file:${id}` }) });
    await second;
    requests[0]({ ok: true, json: async () => defaults });
    await first;
    env.window.pubSound.play('interaction');
    assert.equal(env.oscillators.length, 0);
    env.window.pubSound.play('order');
    assert.match(env.clips[0].src, new RegExp(`^/personal/api/sound/${id}\\?v=`));
    let failed = false;
    assert.equal(env.window.pubSound.playSavedMessage(12, () => { failed = true; }), true);
    assert.equal(env.clips[0].paused, true);
    assert.equal(env.clips[1].src, '/personal/api/messages/12/audio');
    env.window.pubSound.play('order');
    assert.equal(env.clips.length, 2);
    env.clips[1].onerror();
    assert.equal(failed, true);
    env.listeners.click({ target: env.button });
    assert.equal(env.window.pubSound.playSavedMessage(12), false);
});

test('the breaking cue uses a short cached crack instead of the order chime and respects mute', () => {
    const env = setup();
    env.listeners.pointerdown();
    env.window.pubSound.play('break');
    assert.equal(env.oscillators.length, 0);
    assert.equal(env.sources.length, 1);
    assert.ok(env.sources[0].started);
    assert.equal(env.sources[0].stopAt, 0.45);
    const samples = env.buffers[0].getChannelData(0);
    const rms = values => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length);
    assert.ok(rms(samples.slice(0, 441)) > 0.1);
    assert.ok(rms(samples.slice(-441)) < rms(samples.slice(0, 441)) * 0.02);
    assert.ok(samples.every(value => Number.isFinite(value) && Math.abs(value) <= 1));
    env.window.pubSound.play('break');
    assert.equal(env.buffers.length, 1);
    assert.equal(env.sources.length, 2);
    env.window.pubSound.play('order');
    assert.equal(env.oscillators[0].frequency.value, 660);
    env.listeners.click({ target: env.button });
    env.window.pubSound.play('break');
    assert.equal(env.sources.length, 2);
});

