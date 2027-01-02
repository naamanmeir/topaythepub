const test = require('node:test');
const assert = require('node:assert/strict');
const { editSamples, wavBlob, rate } = require('../public/js/audio-editor');
const { processEffect, processRack, processRegions } = require('../public/js/audio-effects');
const { waveform } = require('../public/js/audio-waveform');
const { decodeWav } = require('../module/tools/audioClips');
const fs = require('node:fs');
const vm = require('node:vm');

const editorControls = ['meter', 'time', 'wave', 'start', 'end', 'all', 'play', 'play-selection',
    'stop', 'cut', 'trim', 'fade-in', 'fade-out', 'undo', 'save', 'save-as', 'close', 'status',
    'pan-left', 'pan-right', 'zoom-in', 'zoom-out', 'viewport', 'effect', 'pitch', 'amount',
    'pitch-label', 'amount-label', 'speed', 'speed-label', 'mix', 'mode', 'rack', 'add-effect',
    'preview-effect', 'apply-effect', 'playhead', 'touch-mode', 'add-range', 'clear-ranges', 'range-count'];

function installPlayhead(window, document) {
    window.addEventListener ||= () => {};
    window.requestAnimationFrame ||= () => 1;
    window.cancelAnimationFrame ||= () => {};
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-playhead.js'), 'utf8'), { window, document });
}

test('playheads share a power-aware animation loop and resume after visibility changes', () => {
    const listeners = {};
    const document = { hidden: false, addEventListener(type, handler) { listeners[`document:${type}`] = handler; } };
    const frames = new Map();
    let id = 0;
    const window = {
        addEventListener(type, handler) { listeners[type] = handler; },
        requestAnimationFrame(handler) { frames.set(++id, handler); return id; },
        cancelAnimationFrame(key) { frames.delete(key); },
        powerSaver: { resting: false, limits: () => ({ fps: 12 }) }
    };
    const tick = time => {
        const [key, handler] = frames.entries().next().value;
        frames.delete(key);
        handler(time);
    };
    installPlayhead(window, document);
    const first = { style: {} };
    const second = { style: {} };
    let a = 0;
    let b = 0;
    const one = window.createAudioPlayhead(first, () => a, () => true);
    const two = window.createAudioPlayhead(second, () => b, () => true);
    one.start();
    two.start();
    assert.equal(frames.size, 1);
    a = 0.25;
    b = 0.5;
    tick(50);
    assert.equal(first.style.left, '0%');
    tick(100);
    assert.equal(first.style.left, '25%');
    assert.equal(second.style.left, '50%');
    window.powerSaver.resting = true;
    tick(200);
    assert.equal(frames.size, 0);
    window.powerSaver.resting = false;
    listeners.pointerdown();
    assert.equal(frames.size, 1);
    a = 0.75;
    tick(300);
    assert.equal(first.style.left, '75%');
    document.hidden = true;
    listeners['document:visibilitychange']();
    assert.equal(frames.size, 0);
    document.hidden = false;
    listeners['document:visibilitychange']();
    b = 1;
    tick(500);
    assert.equal(second.style.left, '100%');
    a = null;
    one.stop();
    assert.equal(first.hidden, true);
    two.dispose();
    assert.equal(frames.size, 0);
});

test('library waveforms reflect PCM audio including stereo and reject invalid files', async () => {
    const samples = Float32Array.from([-1, 0.5, 0, 1]);
    const mono = await wavBlob(samples).arrayBuffer();
    const result = waveform(mono, 4);
    assert.equal(result.duration, 4 / rate);
    assert.deepEqual(Array.from(result.peaks), [-1, 0, 0, 16383 / 32768, 0, 0, 0, 32767 / 32768]);
    const stereo = new ArrayBuffer(52);
    const view = new DataView(stereo);
    const write = (offset, text) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
    write(0, 'RIFF'); view.setUint32(4, 44, true); write(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
    view.setUint32(24, 8000, true); view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 8, true);
    write(36, 'data'); view.setUint32(40, 8, true);
    new Uint8Array(stereo, 44).set([0, 255, 128, 128, 64, 192, 128, 128]);
    assert.deepEqual(Array.from(waveform(stereo, 4).peaks), [-1, 127 / 128, 0, 0, -0.5, 0.5, 0, 0]);
    assert.throws(() => waveform(new ArrayBuffer(44)), /invalid_wave/);
});

test('waveform worker fetches and reports failures explicitly', async () => {
    const buffer = await wavBlob(Float32Array.from([0.5, -0.5])).arrayBuffer();
    let response;
    let transfer;
    let ok = true;
    const self = { postMessage(data, buffers) { response = data; transfer = buffers; } };
    const fetch = async url => {
        assert.equal(url, '/manage/audio/file/example');
        return { ok, status: 500, arrayBuffer: async () => buffer };
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-waveform.js'), 'utf8'),
        { self, fetch, DataView, Float32Array, Array, Math, String, Error });
    await self.onmessage({ data: { id: 'example' } });
    assert.equal(response.duration, 2 / rate);
    assert.equal(transfer[0], response.peaks);
    ok = false;
    await self.onmessage({ data: { id: 'example' } });
    assert.equal(response.error, 'HTTP 500');
});

test('effects process selected buffers without mutating their source and bound their output', () => {
    const source = Float32Array.from({ length: rate }, (_, i) => 0.6 * Math.sin(2 * Math.PI * 220 * i / rate));
    const original = source.slice();
    for (const effect of ['pitch', 'pitch-soft', 'reverb', 'delay', 'send-delay', 'double',
        'reverse', 'loop', 'random', 'stutter', 'robot', 'distort', 'tremolo', 'lowpass', 'bitcrush']) {
        const output = processEffect(source, effect, 7, 0.7, rate * 2);
        assert.equal(output.length, source.length, effect);
        assert.ok(output.some((value, i) => Math.abs(value - source[i]) > 0.01), effect);
        assert.ok(output.every(value => Number.isFinite(value) && Math.abs(value) <= 1), effect);
        assert.equal(output[0], source[0], effect);
        assert.equal(output.at(-1), source.at(-1), effect);
    }
    assert.deepEqual(source, original);
    assert.equal(processEffect(source, 'speed', 12, 0.5, rate * 2).length, rate / 2);
    assert.equal(processEffect(source, 'speed', -12, 0.5, rate * 2).length, rate * 2);
    assert.throws(() => processEffect(source, 'speed', -12, 0.5, rate), /audio_duration/);
    assert.throws(() => processEffect(source.subarray(0, 100), 'pitch', 5, 0.5, rate), /selection_too_short/);
    assert.throws(() => processEffect(source, 'unknown', 0, 0.5, rate), /invalid_effect/);
});

test('pitch modes change frequency without changing duration and speed mode changes both', () => {
    const source = Float32Array.from({ length: rate * 2 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 220 * i / rate));
    for (const effect of ['pitch', 'pitch-soft', 'speed']) {
        const output = processEffect(source, effect, 12, 0.5, rate * 4);
        assert.equal(output.length, effect === 'speed' ? rate : rate * 2);
        let crossings = 0;
        for (let i = rate / 4; i < rate; i++) if (output[i - 1] < 0 && output[i] >= 0) crossings++;
        const frequency = crossings / 0.75;
        assert.ok(frequency > 400 && frequency < 500, `${effect}: ${frequency} Hz`);
    }
});

test('effect racks mix serial and parallel effects across separate ranges with bounded slow-down', () => {
    const source = Float32Array.from({ length: 2400 }, (_, i) => 0.4 * Math.sin(i / 13));
    const slow = { effect: 'speed', semitones: 0, amount: 0.5, speed: 0.125, mix: 1 };
    const reverse = { effect: 'reverse', semitones: 0, amount: 0.5, mix: 1 };
    const distortion = { effect: 'distort', semitones: 0, amount: 0.5, mix: 0.5 };
    assert.equal(processRack(source, [slow], 'serial', source.length * 8).length, source.length * 8);
    assert.throws(() => processRack(source, [slow], 'serial', source.length * 8 - 1), /audio_duration/);
    const serial = processRack(source, [reverse, distortion], 'serial', source.length);
    const parallel = processRack(source, [reverse, distortion], 'parallel', source.length);
    assert.ok(serial.some((value, i) => Math.abs(value - parallel[i]) > 0.01));
    const reversed = processEffect(source, 'reverse', 0, 0.5, source.length);
    const distorted = processEffect(source, 'distort', 0, 0.5, source.length);
    assert.ok(Math.abs(parallel[800] - (reversed[800] + (source[800] + distorted[800]) / 2) / 2) < 1e-6);
    const hybrid = processRack(source, [
        { ...reverse, branch: 'a' }, { ...distortion, branch: 'a' }, { ...reverse, branch: 'b' }
    ], 'hybrid', source.length);
    assert.ok(Math.abs(hybrid[800] - (serial[800] + reversed[800]) / 2) < 1e-6);
    const dry = processRack(source, [{ ...reverse, mix: 0 }], 'serial', source.length);
    assert.deepEqual(dry, source);
    const result = processRegions(source, [{ start: 200, end: 400 }, { start: 1000, end: 1200 }],
        [slow], 'serial', 6000);
    assert.equal(result.samples.length, 5200);
    assert.deepEqual(Array.from(result.samples.subarray(0, 200)), Array.from(source.subarray(0, 200)));
    assert.deepEqual(Array.from(result.samples.subarray(1800, 2400)), Array.from(source.subarray(400, 1000)));
    assert.deepEqual(Array.from(result.samples.subarray(4000)), Array.from(source.subarray(1200)));
    assert.deepEqual(result.mapping, [
        { start: 200, end: 400, outputStart: 200, outputEnd: 1800 },
        { start: 1000, end: 1200, outputStart: 2400, outputEnd: 4000 }
    ]);
    assert.throws(() => processRegions(source, [{ start: 200, end: 500 }, { start: 400, end: 600 }],
        [reverse], 'serial', 6000), /invalid_selection/);
    assert.throws(() => processRegions(source, [{ start: 200, end: 400 }, { start: 1000, end: 1200 }],
        [slow], 'serial', 5000), /audio_duration/);
});

test('effect worker returns transferable samples or an explicit error', () => {
    let response;
    let transfers;
    const self = { postMessage(data, buffers) { response = data; transfers = buffers; } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-effects.js'), 'utf8'),
        { self, Float32Array, Math, Number, Error });
    const samples = Float32Array.from({ length: 400 }, (_, i) => i / 400);
    self.onmessage({ data: { samples: samples.buffer, effect: 'reverse', semitones: 0, amount: 0.5, maxLength: 400 } });
    assert.ok(response.samples instanceof ArrayBuffer);
    assert.equal(transfers[0], response.samples);
    assert.ok(new Float32Array(response.samples)[180] > samples[180]);
    self.onmessage({ data: { samples: samples.buffer, effect: 'no-such-effect', semitones: 0, amount: 0.5, maxLength: 400 } });
    assert.equal(response.error, 'invalid_effect');
    self.onmessage({ data: {
        samples: samples.buffer, regions: [{ start: 10, end: 30 }],
        effects: [{ effect: 'speed', semitones: 0, amount: 0.5, speed: 0.125, mix: 1, branch: 'a' }],
        mode: 'hybrid', maxLength: 600
    } });
    assert.equal(new Float32Array(response.samples).length, 540);
    assert.equal(response.mapping[0].outputStart, 10);
    assert.equal(response.mapping[0].outputEnd, 170);
});

test('cut and trim operate on the selected range without changing the source', () => {
    const source = Float32Array.from([1, 2, 3, 4, 5]);
    assert.deepEqual(Array.from(editSamples(source, 1, 3, 'cut')), [1, 4, 5]);
    assert.deepEqual(Array.from(editSamples(source, 1, 3, 'trim')), [2, 3]);
    assert.deepEqual(Array.from(source), [1, 2, 3, 4, 5]);
    assert.throws(() => editSamples(source, 0, 5, 'cut'), /empty_audio/);
    assert.throws(() => editSamples(source, 2, 2, 'trim'), /empty_selection/);
});

test('fades affect only the selection and reach the correct endpoints', () => {
    const source = Float32Array.from([1, 1, 1, 1, 1]);
    assert.deepEqual(Array.from(editSamples(source, 1, 4, 'fadeIn')), [1, 0, 0.5, 1, 1]);
    assert.deepEqual(Array.from(editSamples(source, 1, 4, 'fadeOut')), [1, 1, 0.5, 0, 1]);
    assert.deepEqual(Array.from(source), [1, 1, 1, 1, 1]);
});

test('editor exports a full five-minute mono PCM WAV within the upload limit', async () => {
    const samples = new Float32Array(rate * 300);
    samples[0] = -1;
    samples[1] = 1;
    const blob = wavBlob(samples);
    const data = Buffer.from(await blob.arrayBuffer());
    assert.deepEqual(decodeWav(data, { maxDuration: 300, maxSize: 10 * 1024 * 1024 }), data);
    assert.equal(data.readUInt32LE(24), rate);
    assert.equal(data.readUInt32LE(40), rate * 300 * 2);
    assert.equal(data.readInt16LE(44), -32768);
    assert.equal(data.readInt16LE(46), 32767);
});

test('selected playback loops, pauses and resumes, and follows range changes', async () => {
    const controls = Object.fromEntries(editorControls.map(name => [name, {
        handlers: {}, value: '', style: {}, addEventListener(type, handler) { this.handlers[type] = handler; },
        setAttribute(name, value) { this[name] = value; }, querySelectorAll() { return []; }
    }]));
    controls.effect.value = 'pitch';
    controls.mode.value = 'serial';
    controls.speed.value = '0.5';
    controls.mix.value = '100';
    controls.wave.width = 1000;
    controls.wave.height = 160;
    controls.wave.getBoundingClientRect = () => ({ left: 0, width: 1000 });
    controls.wave.getClientRects = () => [{}];
    controls.wave.setPointerCapture = () => {};
    controls.wave.getContext = () => ({ clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} });
    const element = { hidden: true, querySelector: selector => controls[selector.match(/data-editor-([^\]]+)/)[1]] };
    const document = { hidden: false, addEventListener() {} };
    const contexts = [];
    class AudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; this.sources = []; contexts.push(this); }
        async decodeAudioData() { return { duration: 2 }; }
        async close() { this.state = 'closed'; }
        createBuffer() { this.buffers = (this.buffers || 0) + 1; return { copyToChannel() {} }; }
        createBufferSource() {
            const node = {
                connect() {},
                start(...args) { this.args = args; },
                stop() { this.stopped = true; }
            };
            this.sources.push(node);
            return node;
        }
    }
    class OfflineAudioContext {
        constructor(channels, frames) { this.frames = frames; }
        createBufferSource() { return { connect() {}, start() {} }; }
        async startRendering() { return { getChannelData: () => new Float32Array(this.frames) }; }
    }
    const frames = new Map();
    let frameId = 0;
    let observer;
    class IntersectionObserver {
        constructor(callback) { this.callback = callback; observer = this; }
        observe(target) { this.target = target; this.observations = (this.observations || 0) + 1; }
        disconnect() { this.disconnected = true; }
        setVisible(visible) { this.callback([{ target: this.target, isIntersecting: visible }]); }
    }
    const listeners = {};
    const window = { AudioContext, OfflineAudioContext, uiConfirm: async () => true,
        IntersectionObserver,
        addEventListener(type, handler) { (listeners[type] ||= []).push(handler); },
        requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId; },
        cancelAnimationFrame(id) { frames.delete(id); } };
    const tick = time => {
        const [id, callback] = frames.entries().next().value;
        frames.delete(id);
        callback(time);
    };
    installPlayhead(window, document);
    const errors = [];
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-editor.js'), 'utf8'),
        { window, document, Blob, Float32Array, Uint8Array, ArrayBuffer, DataView,
            console: { ...console, error: (...args) => errors.push(args) } });
    const editor = window.createAudioEditor(element, { save() {}, getMaxDuration: () => 60 });
    await editor.load(new Blob(['fixture']), { id: 'existing' });
    observer.setVisible(true);
    controls.start.value = '0.5';
    controls.end.value = '1.5';
    controls.start.handlers.input();
    assert.equal(contexts.length, 1);
    await controls['play-selection'].handlers.click();
    const playback = contexts[1];
    assert.equal(controls.playhead.style.left, '25%');
    assert.equal(controls.playhead.hidden, false);
    assert.equal(playback.sources[0].loop, true);
    assert.equal(playback.sources[0].loopStart, 0.5);
    assert.equal(playback.sources[0].loopEnd, 1.5);
    assert.deepEqual(Array.from(playback.sources[0].args), [0, 0.5]);
    assert.equal(controls['play-selection'].textContent, '⏸');
    assert.equal(controls['play-selection']['aria-label'], 'השהיית הבחירה');
    assert.equal(controls['play-selection'].title, 'השהיית הבחירה');
    playback.currentTime = 0.25;
    tick(100);
    assert.equal(controls.playhead.style.left, '37.5%');
    controls['zoom-in'].handlers.click();
    assert.equal(controls.playhead.style.left, '25%');
    controls['pan-right'].handlers.click();
    assert.equal(controls.playhead.hidden, true);
    controls['pan-left'].handlers.click();
    assert.equal(controls.playhead.hidden, false);
    controls['zoom-out'].handlers.click();
    playback.currentTime = 1.25;
    tick(200);
    assert.equal(controls.playhead.style.left, '37.5%');
    observer.setVisible(false);
    assert.equal(frames.size, 0);
    playback.currentTime = 1.5;
    observer.setVisible(true);
    assert.equal(controls.playhead.style.left, '50%');
    assert.equal(frames.size, 1);
    playback.currentTime = 2.3;
    controls['play-selection'].handlers.click();
    assert.equal(playback.sources[0].stopped, true);
    assert.equal(controls['play-selection'].textContent, '↻▶');
    assert.equal(controls['play-selection']['aria-label'], 'השמעת הבחירה');
    assert.equal(controls['play-selection'].title, 'השמעת הבחירה');
    assert.ok(Math.abs(parseFloat(controls.playhead.style.left) - 40) < 1e-10);
    assert.equal(frames.size, 0);
    await controls['play-selection'].handlers.click();
    assert.ok(Math.abs(playback.sources[1].args[1] - 0.8) < 1e-10);
    assert.equal(playback.buffers, 1);
    controls.start.value = '1';
    controls.start.handlers.input();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(playback.sources[1].stopped, true);
    assert.equal(playback.sources[2].loopStart, 1);
    assert.equal(playback.sources[2].loopEnd, 1.5);
    assert.deepEqual(Array.from(playback.sources[2].args), [0, 1]);
    assert.equal(controls.playhead.style.left, '50%');
    controls.wave.handlers.pointerdown({ clientX: 100, pointerId: 1 });
    controls.wave.handlers.pointermove({ clientX: 300, pointerId: 1 });
    controls.wave.handlers.pointerup({ pointerId: 1 });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(playback.sources[2].stopped, true);
    assert.equal(playback.sources[3].loopStart, 0.2);
    assert.equal(playback.sources[3].loopEnd, 0.6);
    await controls.play.handlers.click();
    assert.equal(playback.sources[3].stopped, true);
    assert.deepEqual(Array.from(playback.sources[4].args), [0, 0, 2]);
    assert.equal(controls['play-selection']['aria-label'], 'השמעת הבחירה');
    controls.stop.handlers.click();
    assert.equal(playback.sources[4].stopped, true);
    assert.equal(controls.playhead.style.left, '0%');
    assert.equal(controls['play-selection']['aria-label'], 'השמעת הבחירה');
    controls.start.value = '1';
    controls.end.value = '1';
    controls.end.handlers.input();
    controls['play-selection'].handlers.click();
    assert.equal(controls.status.textContent, 'יש לבחור טווח שמע.');
    assert.equal(playback.sources.length, 5);

    controls.end.value = '1.5';
    playback.state = 'suspended';
    let resume;
    playback.resume = () => new Promise(resolve => { resume = () => { playback.state = 'running'; resolve(); }; });
    const pending = controls['play-selection'].handlers.click();
    controls['play-selection'].handlers.click();
    resume();
    await pending;
    assert.equal(playback.sources.length, 5);
    assert.equal(controls['play-selection']['aria-label'], 'השמעת הבחירה');
    playback.state = 'suspended';
    playback.resume = async () => { throw new Error('resume failed'); };
    await controls['play-selection'].handlers.click();
    assert.equal(controls.status.textContent, 'לא ניתן להשמיע את הבחירה.');
    assert.equal(controls['play-selection']['aria-label'], 'השמעת הבחירה');
    assert.ok(errors.some(args => args[1]?.message === 'resume failed'));
    await editor.dispose();
    assert.equal(observer.disconnected, true);
    for (const listener of listeners.pageshow) listener();
    assert.equal(observer.observations, 2);
});

test('waveform selection edits, undo and save-as preserve the expected samples', async () => {
    function element(tag = '') {
        return {
            tag, handlers: {}, value: '', hidden: false, style: {}, dataset: {}, children: [],
            addEventListener(type, handler) { this.handlers[type] = handler; },
            setAttribute(name, value) { this[name] = value; },
            append(...items) { this.children.push(...items); },
            replaceChildren(...items) { this.children = items; },
            querySelectorAll() {
                const descendants = item => [item, ...item.children.flatMap(descendants)];
                return this.children.flatMap(descendants).filter(child => ['button', 'input', 'select'].includes(child.tag));
            },
            getBoundingClientRect: () => ({ left: 0, width: 1000 }),
            setPointerCapture() {}
        };
    }
    const controls = Object.fromEntries(editorControls.map(name => [name, element()]));
    controls.effect.value = 'pitch';
    controls.pitch.value = '5';
    controls.amount.value = '50';
    controls.speed.value = '0.5';
    controls.mix.value = '100';
    controls.mode.value = 'serial';
    controls.effect.selectedOptions = [{ textContent: 'אפקט' }];
    controls.wave.width = 1000;
    controls.wave.height = 160;
    controls.wave.getContext = () => ({ clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} });
    controls.wave.getClientRects = () => [{}];
    const editorElement = { hidden: true, querySelector: selector => controls[selector.match(/data-editor-([^\]]+)/)[1]] };
    const document = { hidden: false, addEventListener() {}, createElement: element };
    const audioContexts = [];
    class AudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; this.sources = []; audioContexts.push(this); }
        async decodeAudioData() { return { duration: 2 }; }
        createBuffer(channels, length) {
            return { data: new Float32Array(length), copyToChannel(samples) { this.data.set(samples); } };
        }
        createBufferSource() {
            const source = { connect() {}, start(...args) { this.args = args; }, stop() { this.stopped = true; } };
            this.sources.push(source);
            return source;
        }
        async close() { this.state = 'closed'; }
    }
    class OfflineAudioContext {
        constructor(channels, frames) { this.frames = frames; }
        createBufferSource() { return { connect() {}, start() {} }; }
        async startRendering() { return { getChannelData: () => Float32Array.from({ length: this.frames }, () => 0.5) }; }
    }
    let workerCount = 0;
    class Worker {
        constructor(path) { assert.equal(path, '/js/audio-effects.js'); workerCount++; }
        postMessage(data) {
            queueMicrotask(() => {
                try {
                    const output = processRegions(new Float32Array(data.samples), data.regions, data.effects, data.mode, data.maxLength);
                    this.onmessage({ data: { samples: output.samples.buffer, mapping: output.mapping } });
                } catch (error) { this.onmessage({ data: { error: error.message } }); }
            });
        }
        terminate() {}
    }
    const window = { AudioContext, OfflineAudioContext, Worker, uiConfirm: async () => true };
    installPlayhead(window, document);
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-editor.js'), 'utf8'),
        { window, document, Blob, Float32Array, Uint8Array, ArrayBuffer, DataView, console: { ...console, error() {} } });
    const saved = [];
    let closed = 0;
    const editor = window.createAudioEditor(editorElement, {
        getMaxDuration: () => 60,
        onClose: () => { closed++; },
        save: async (blob, metadata, asNew, promptName) => {
            saved.push({ buffer: Buffer.from(await blob.arrayBuffer()), metadata, asNew, promptName });
            return { id: 'new', name: 'Edited', revision: 'revision' };
        }
    });
    await editor.load(new Blob(['fixture']), { id: 'old', name: 'Original', revision: 'original' });
    assert.equal(editorElement.hidden, false);
    assert.equal(controls['amount-label'].hidden, true);
    controls.start.value = '0.10';
    controls.end.value = '0.30';
    controls['add-range'].handlers.click();
    assert.equal(controls['range-count'].textContent, '+1');
    controls.start.value = '0.20';
    controls.end.value = '0.60';
    await controls['preview-effect'].handlers.click();
    assert.match(controls.status.textContent, /חופפים/);
    assert.equal(workerCount, 0);
    controls['touch-mode'].handlers.click();
    assert.equal(controls['touch-mode']['aria-pressed'], 'true');
    controls.wave.handlers.pointerdown({ clientX: 250, pointerId: 5 });
    controls.wave.handlers.pointerdown({ clientX: 750, pointerId: 6 });
    controls.wave.handlers.pointermove({ clientX: 700, pointerId: 6 });
    assert.equal(controls.end.value, '1.40');
    controls.wave.handlers.pointercancel({ pointerId: 6 });
    controls.wave.handlers.pointerup({ pointerId: 5 });
    assert.equal(controls.start.value, '0.20');
    assert.equal(controls.end.value, '0.60');
    controls.wave.handlers.pointerdown({ clientX: 250, pointerId: 7 });
    controls.wave.handlers.pointerdown({ clientX: 750, pointerId: 8 });
    controls.wave.handlers.pointerup({ pointerId: 8 });
    controls.wave.handlers.pointerup({ pointerId: 7 });
    assert.equal(controls.start.value, '0.50');
    assert.equal(controls.end.value, '1.50');
    assert.equal(controls.viewport.textContent, '0.00–2.00s');
    controls['touch-mode'].handlers.click();
    controls.effect.value = 'distort';
    controls['add-effect'].handlers.click();
    controls.effect.value = 'reverse';
    controls['add-effect'].handlers.click();
    controls.mode.value = 'hybrid';
    controls.mode.handlers.change();
    assert.equal(controls.rack.children[1].children[2].hidden, false);
    const branch = controls.rack.children[1].children[2].children[0];
    branch.value = 'b';
    branch.handlers.change();
    await controls['preview-effect'].handlers.click();
    assert.equal(editor.hasDraft(), false);
    assert.equal(workerCount, 1);
    const previewSource = audioContexts.at(-1).sources[0];
    assert.ok(previewSource.buffer.data[3200] > 0.6);
    assert.equal(previewSource.buffer.data[6000], 0.5);
    await controls['apply-effect'].handlers.click();
    assert.equal(workerCount, 1);
    assert.equal(previewSource.stopped, true);
    assert.equal(editor.hasDraft(), true);
    await controls['save-as'].handlers.click();
    assert.ok(Math.abs(saved[0].buffer.readInt16LE(44 + 3200 * 2) / 32767 - previewSource.buffer.data[3200]) < 0.0001);
    saved.length = 0;
    controls.undo.handlers.click();
    controls.rack.children[0].children[5].handlers.click();
    controls.rack.children[0].children[5].handlers.click();
    controls.mode.value = 'serial';
    controls.all.handlers.click();
    controls.effect.value = 'pitch';
    controls.wave.handlers.pointerdown({ clientX: 250, pointerId: 1 });
    controls.wave.handlers.pointermove({ clientX: 750, pointerId: 1 });
    controls.wave.handlers.pointerup({ pointerId: 1 });
    assert.equal(controls.start.value, '0.50');
    assert.equal(controls.end.value, '1.50');
    controls['fade-in'].handlers.click();
    await controls['save-as'].handlers.click();
    assert.equal(saved[0].asNew, true);
    assert.equal(saved[0].promptName, true);
    assert.equal(saved[0].buffer.readInt16LE(44 + 8000 * 2), 0);
    assert.ok(saved[0].buffer.readInt16LE(44 + 23999 * 2) > 16000);
    controls.cut.handlers.click();
    assert.equal(controls.time.textContent, '1.00 שניות');
    controls.undo.handlers.click();
    assert.equal(controls.time.textContent, '2.00 שניות');
    await controls.save.handlers.click();
    assert.equal(saved[1].asNew, false);
    assert.equal(saved[1].promptName, false);
    assert.equal(saved[1].metadata.id, 'new');
    controls['zoom-in'].handlers.click();
    assert.equal(controls.viewport.textContent, '0.50–1.50s');
    controls['pan-right'].handlers.click();
    assert.equal(controls.viewport.textContent, '1.00–2.00s');
    controls['zoom-out'].handlers.click();
    assert.equal(controls.viewport.textContent, '0.00–2.00s');

    controls.wave.handlers.pointerdown({ clientX: 250, pointerId: 2 });
    controls.wave.handlers.pointerdown({ clientX: 750, pointerId: 3 });
    controls.wave.handlers.pointermove({ clientX: 1000, pointerId: 3 });
    assert.equal(controls.viewport.textContent, '0.17–1.50s');
    assert.equal(controls.start.value, '0.50');
    assert.equal(controls.end.value, '1.50');
    controls.wave.handlers.pointerup({ pointerId: 3 });
    controls.wave.handlers.pointermove({ clientX: 400, pointerId: 2 });
    assert.equal(controls.start.value, '0.50');
    controls.wave.handlers.pointercancel({ pointerId: 2 });
    controls.wave.handlers.pointerdown({ clientX: 500, pointerId: 4 });
    controls.wave.handlers.pointermove({ clientX: 800, pointerId: 4 });
    controls.wave.handlers.pointercancel({ pointerId: 4 });
    assert.equal(controls.start.value, '0.50');
    assert.equal(controls.end.value, '1.50');
    controls.effect.value = 'reverse';
    controls.effect.handlers.change();
    assert.equal(controls['pitch-label'].hidden, true);
    await controls['apply-effect'].handlers.click();
    await controls['save-as'].handlers.click();
    assert.equal(saved[2].asNew, true);
    assert.equal(saved[2].buffer.readInt16LE(44 + 1000 * 2), 16383);
    assert.ok(saved[2].buffer.readInt16LE(44 + 10000 * 2) > 12000);
    assert.ok(saved[2].buffer.readInt16LE(44 + 22000 * 2) < 4000);
    controls.undo.handlers.click();
    await controls['save-as'].handlers.click();
    assert.ok(saved[3].buffer.readInt16LE(44 + 10000 * 2) < 4000);
    controls.effect.value = 'speed';
    controls.speed.value = '2';
    await controls['apply-effect'].handlers.click();
    assert.equal(controls.time.textContent, '1.50 שניות');
    await controls['save-as'].handlers.click();
    assert.equal(saved[4].buffer.length, 44 + rate * 1.5 * 2);
    assert.ok(saved[4].buffer.subarray(44, 44 + 8000 * 2).equals(saved[3].buffer.subarray(44, 44 + 8000 * 2)));
    assert.ok(saved[4].buffer.subarray(44 + 16000 * 2).equals(saved[3].buffer.subarray(44 + 24000 * 2)));
    controls.undo.handlers.click();
    assert.equal(controls.time.textContent, '2.00 שניות');
    controls.speed.value = '0.01';
    await controls['apply-effect'].handlers.click();
    assert.equal(controls.status.textContent, 'לא ניתן לעבד את האפקט.');
    assert.equal(editor.isBusy(), false);
    assert.equal(controls.time.textContent, '2.00 שניות');
    assert.equal(controls.undo.disabled, true);
    await controls.close.handlers.click();
    assert.equal(editorElement.hidden, true);
    assert.equal(closed, 1);
});

test('microphone metering pauses rendering when hidden and releases its audio context', async () => {
    const controls = {};
    for (const name of editorControls) {
        controls[name] = { addEventListener() {}, setAttribute() {}, querySelectorAll() { return []; }, value: '', style: {} };
    }
    controls.wave.width = 1000;
    controls.wave.height = 160;
    controls.wave.getContext = () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} });
    controls.wave.getClientRects = () => [{}];
    const editorElement = { querySelector: selector => controls[selector.match(/data-editor-([^\]]+)/)[1]] };
    const document = { hidden: true, listeners: {}, addEventListener(type, handler) { this.listeners[type] = handler; } };
    let frame;
    let scheduled = 0;
    let reads = 0;
    let closed = false;
    class AudioContext {
        constructor() { this.state = 'running'; }
        createAnalyser() { return { fftSize: 0, getByteTimeDomainData(values) { reads++; values.fill(192); } }; }
        createMediaStreamSource() { return { connect() {} }; }
        async close() { closed = true; this.state = 'closed'; }
    }
    const window = { AudioContext, listeners: {}, addEventListener(type, handler) { this.listeners[type] = handler; },
        requestAnimationFrame(fn) { frame = fn; scheduled++; return scheduled; }, cancelAnimationFrame() {},
        powerSaver: { resting: false, limits: () => ({ fps: 12 }) } };
    installPlayhead(window, document);
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-editor.js'), 'utf8'),
        { window, document, Blob, Float32Array, Uint8Array, ArrayBuffer, DataView, console });
    const editor = window.createAudioEditor(editorElement, { save() {}, getMaxDuration: () => 60 });
    await editor.monitor({}, () => 1000);
    assert.equal(scheduled, 0);
    assert.equal(reads, 0);
    document.hidden = false;
    document.listeners.visibilitychange();
    frame(1200);
    assert.equal(reads, 1);
    assert.equal(controls.meter.value, 0.5);
    window.powerSaver.resting = true;
    frame(1400);
    assert.equal(reads, 1);
    const beforeResume = scheduled;
    window.powerSaver.resting = false;
    window.listeners.pointerdown();
    assert.equal(scheduled, beforeResume + 1);
    frame(1600);
    assert.equal(reads, 2);
    await editor.stopMonitor();
    assert.equal(controls.meter.value, 0);
    assert.equal(closed, true);
});
