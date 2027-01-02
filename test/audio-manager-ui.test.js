const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { decodeWav } = require('../module/tools/audioClips');

test('all audio libraries and interaction settings stay synchronized across management pages', async () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const partial = fs.readFileSync(require.resolve('../views/partials/audio-library.ejs'), 'utf8');
    const script = fs.readFileSync(require.resolve('../public/js/audio-manager.js'), 'utf8');
    assert.equal((template.match(/include\('\.\/partials\/audio-library'/g) || []).length, 3);
    assert.equal((template.match(/include\('\.\/partials\/audio-settings'/g) || []).length, 2);
    assert.match(template, /\/js\/audio-playhead\.js/);
    assert.ok(template.indexOf('/js/audio-playhead.js') < template.indexOf('/js/audio-editor.js'));
    const ids = [...script.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]);
    let failRowPlay = false;
    class Element {
        constructor(tag = 'div') {
            this.tag = tag;
            this.children = [];
            this.listeners = {};
            this.dataset = {};
            this.style = {};
            this.value = '';
            this.files = [];
            if (tag === 'audio') { this.paused = true; this.ended = false; this.currentTime = 0; }
            this.classList = { toggle() {} };
        }
        addEventListener(name, callback) { this.listeners[name] = callback; }
        emit(name, event = {}) { return this.listeners[name]?.(event); }
        append(...children) { for (const child of children) this.insertBefore(child, null); }
        insertBefore(child, before) {
            if (child.parent) child.remove();
            const index = before ? this.children.indexOf(before) : this.children.length;
            this.children.splice(index, 0, child);
            child.parent = this;
        }
        remove() {
            if (!this.parent) return;
            const index = this.parent.children.indexOf(this);
            if (index >= 0) this.parent.children.splice(index, 1);
            this.parent = null;
            this.parent = null;
        }
        get parentElement() { return this.parent || null; }
        replaceChildren(...children) {
            for (const child of this.children) child.parent = null;
            this.children = [];
            this.append(...children);
        }
        setAttribute(name, value) { this[name] = value; }
        querySelectorAll(selector) {
            if (selector === 'select[data-audio-event]') {
                return this.children.flatMap(child => child.children.filter(item => item.tag === 'select'));
            }
            if (selector === 'input[type="checkbox"]') {
                return this.children.flatMap(child => child.children.flatMap(label => label.children.filter(item => item.type === 'checkbox')));
            }
            return [];
        }
        play() {
            this.plays = (this.plays || 0) + 1;
            if (this.tag === 'audio' && failRowPlay) return Promise.reject(new Error('playback failed'));
            this.paused = false;
            this.ended = false;
            this.emit('play');
            return Promise.resolve();
        }
        pause() { this.pauses = (this.pauses || 0) + 1; this.paused = true; this.emit('pause'); }
        load() {}
        removeAttribute() {}
        closest() { return null; }
        getBoundingClientRect() { return { left: 0, width: 1000 }; }
        getClientRects() { return [{}]; }
        getContext() { return { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }; }
        scrollIntoView() {}
        click() { this.emit('click'); }
    }
    const elements = Object.fromEntries(ids.map(id => {
        assert.ok(template.includes(`id="${id}"`), `Missing management element ${id}`);
        return [id, new Element()];
    }));
    function createPanel(recorderOnly = false) {
        const fields = Object.fromEntries(['name', 'file', 'upload', 'record', 'pause', 'duration', 'duration-save', 'editor', 'editor-home', 'sort', 'status', 'list', 'organize',
            'search', 'count', 'refresh', 'select-all', 'clear-selection', 'selection-bar', 'selected-count',
            'bulk-name', 'bulk-rename', 'bulk-delete']
            .map(name => {
                assert.ok(partial.includes(`data-audio-${name}`));
                return [name, new Element()];
            }));
        fields.sort.value = 'manual';
        fields.editor.hidden = true;
        fields['editor-home'].append(fields.editor);
        const root = new Element();
        if (recorderOnly) {
            root.dataset.audioSendRecorder = '';
            fields.sort = null;
            fields.list = null;
            fields.organize = null;
            fields.search = null;
        }
        root.querySelector = selector => fields[selector.slice('[data-audio-'.length, -1)];
        return { root, ...fields };
    }
    const panels = [createPanel(), createPanel(), createPanel(true)];
    function createSettingsPanel() {
        const fields = { rows: new Element(), save: new Element(), status: new Element() };
        const root = new Element();
        root.querySelector = selector => fields[selector.slice('[data-audio-settings-'.length, -1)];
        return { root, ...fields };
    }
    const settings = [createSettingsPanel(), createSettingsPanel()];
    const form = elements.audioBroadcastForm;
    const radios = {
        audioDelivery: [Object.assign(new Element(), { value: 'live', checked: true }),
            Object.assign(new Element(), { value: 'saved', checked: false })],
        audioAudience: [Object.assign(new Element(), { value: 'all', checked: true }),
            Object.assign(new Element(), { value: 'selected', checked: false })]
    };
    form.querySelector = selector => radios[selector.includes('audioDelivery') ? 'audioDelivery' : 'audioAudience'].find(radio => radio.checked);
    form.querySelectorAll = selector => radios[selector.includes('audioDelivery') ? 'audioDelivery' : 'audioAudience'];
    const document = {
        getElementById: id => elements[id],
        querySelectorAll: selector => selector === '[data-audio-library]' ? panels.map(panel => panel.root) :
            selector === '[data-audio-settings]' ? settings.map(panel => panel.root) : [],
        createElement: tag => new Element(tag),
        createTextNode: text => ({ textContent: text })
    };
    document.listeners = {};
    document.addEventListener = (name, callback) => {
        const previous = document.listeners[name];
        document.listeners[name] = (...args) => { previous?.(...args); callback(...args); };
    };
    let duration = 1;
    let failDecode = false;
    const oscillators = [];
    class AudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
        createOscillator() {
            const oscillator = { frequency: {}, connect() {}, start() {}, stop() {} };
            oscillators.push(oscillator);
            return oscillator;
        }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
        async decodeAudioData() { if (failDecode) throw new Error('unsupported'); return { duration }; }
        async close() {}
    }
    let failPreview = false;
    const previewClips = [];
    class Audio {
        constructor(src) { this.src = src; previewClips.push(this); }
        play() { return failPreview ? Promise.reject(new Error('playback failed')) : Promise.resolve(); }
        pause() { this.paused = true; }
    }
    class OfflineAudioContext {
        constructor(channels, frames, rate) { this.frames = frames; assert.equal(rate, 16000); }
        createBufferSource() { return { connect() {}, start() {} }; }
        async startRendering() { return { getChannelData: () => new Float32Array(this.frames) }; }
    }
    let trackStopped = false;
    class MediaRecorder {
        constructor() { this.listeners = {}; this.state = 'inactive'; this.mimeType = 'audio/webm'; }
        addEventListener(name, callback) { this.listeners[name] = callback; }
        start() { this.state = 'recording'; }
        pause() { this.state = 'paused'; }
        resume() { this.state = 'recording'; }
        stop() {
            this.state = 'inactive';
            this.listeners.dataavailable({ data: new Blob(['recording']) });
            this.listeners.stop();
        }
    }
    const requests = [];
    const files = [
        { id: '12345678-1234-4234-8234-123456789abc', name: 'Zulu', uploadedOrder: 0 },
        { id: '32345678-1234-4234-8234-123456789abc', name: 'Alpha', uploadedOrder: 1 }
    ];
    const defaults = { interaction: 'tone:interaction', order: 'tone:order', postSent: 'tone:message',
        postReceived: 'tone:message', messageReceived: 'tone:message' };
    let serverEvents = { ...defaults };
    let failSaved = true;
    let failSettings = false;
    let orderConflict = true;
    let failUpload = false;
    let failNextLoad = false;
    let failOrganize = false;
    let failedRenameId;
    let failedDeleteId;
    const errors = [];
    let legacyFiles = 2;
    let holdNextLoad = false;
    let releaseLoad;
    const fetch = async (url, options) => {
        const body = options.body && !(options.body instanceof Blob) ? JSON.parse(options.body) : undefined;
        requests.push({ url, body, headers: options.headers });
        if (url === '/manage/audio' && !body) {
            if (failNextLoad) {
                failNextLoad = false;
                return { ok: false, status: 502, json: async () => { throw new SyntaxError('HTML response'); } };
            }
            const snapshot = { files: files.map(file => ({ ...file })), events: { ...serverEvents }, legacyFiles };
            if (holdNextLoad) {
                holdNextLoad = false;
                return new Promise(resolve => { releaseLoad = () => resolve({ ok: true, json: async () => snapshot }); });
            }
            return { ok: true, json: async () => snapshot };
        }
        if (url === '/manage/audio/settings') {
            if (failSettings) return { ok: false, status: 500, json: async () => ({ error: 'failed' }) };
            serverEvents = body.events;
            return { ok: true, json: async () => ({ events: serverEvents }) };
        }
        if (url.startsWith('/manage/audio/file/')) {
            return { ok: true, headers: { get: () => 'original-revision' }, blob: async () => new Blob(['fixture']) };
        }
        if (url === '/manage/audio/replace') {
            const file = files.find(item => item.id === options.headers['X-Audio-Id']);
            return { ok: true, headers: { get: () => 'replacement-revision' }, json: async () => ({ file }) };
        }
        if (url === '/manage/audio/upload') {
            if (options.body instanceof Blob) {
                assert.equal(options.headers['Content-Type'], 'application/octet-stream');
                const file = { id: `${files.length + 4}2345678-1234-4234-8234-123456789abc`,
                    name: decodeURIComponent(options.headers['X-Audio-Name']), uploadedOrder: files.length + 2 };
                files.push(file);
                return { ok: true, headers: { get: () => 'revision' }, json: async () => ({ file }) };
            }
            decodeWav(body.wav);
            if (failUpload) return { ok: false, status: 500, json: async () => ({ error: 'failed' }) };
            const file = { id: `${files.length + 4}2345678-1234-4234-8234-123456789abc`,
                name: body.name, uploadedOrder: files.length + 2 };
            files.push(file);
            return { ok: true, json: async () => ({ file }) };
        }
        if (url === '/manage/audio/rename') {
            if (body.id === failedRenameId) return { ok: false, status: 500 };
            files.find(file => file.id === body.id).name = body.name;
            return { ok: true, json: async () => ({}) };
        }
        if (url === '/manage/audio/order') {
            assert.deepEqual(body.expected, files.map(file => file.id));
            if (orderConflict) {
                orderConflict = false;
                return { ok: false, status: 409, json: async () => ({ error: 'audio_order_changed' }) };
            }
            const ordered = body.ids.map(id => files.find(file => file.id === id));
            files.splice(0, files.length, ...ordered);
            return { ok: true, json: async () => ({}) };
        }
        if (url === '/manage/audio/delete') {
            if (body.id === failedDeleteId) return { ok: false, status: 500 };
            files.splice(files.findIndex(file => file.id === body.id), 1);
            return { ok: true, json: async () => ({}) };
        }
        if (url === '/manage/audio/organize') {
            if (failOrganize) return { ok: false, status: 405, json: async () => { throw new SyntaxError('HTML response'); } };
            legacyFiles = 0;
            return { ok: true, json: async () => ({ organized: 2 }) };
        }
        if (url === '/manage/status/audio/users') return { ok: true, json: async () => ({
            users: failSaved ? [{ id: 7 }, { id: 8 }] : [{ id: 7 }, { id: 8 }, { id: 9 }]
        }) };
        if (url === '/manage/status/audio/saved') {
            if (failSaved) { failSaved = false; throw new Error('network'); }
            return { ok: true, json: async () => ({ saved: 2, live: 1, liveError: false }) };
        }
        throw new Error(`Unexpected request ${url}`);
    };
    let confirmRemoval = true;
    const editors = [];
    let observer;
    class IntersectionObserver {
        constructor(callback) { this.callback = callback; observer = this; }
        observe() {}
        unobserve() {}
        enter(target) { this.callback([{ target, isIntersecting: true }]); }
        leave(target) { this.callback([{ target, isIntersecting: false }]); }
    }
    const workers = [];
    class Worker {
        constructor(path) { assert.equal(path, '/js/audio-waveform.js'); workers.push(this); }
        postMessage(message) { this.message = message; }
        terminate() { this.terminated = true; }
        finish() { this.onmessage({ data: { peaks: new Float32Array(640).buffer, duration: 2 } }); }
    }
    const frames = new Map();
    let frameId = 0;
    const window = { AudioContext, OfflineAudioContext, MediaRecorder, IntersectionObserver, Worker,
        addEventListener() {},
        requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId; },
        cancelAnimationFrame(id) { frames.delete(id); },
        powerSaver: { resting: false, limits: () => ({ fps: 12 }) },
        uiConfirm: () => confirmRemoval,
        createAudioEditor(root, options) {
            const editor = {
                hasDraft: () => false, isBusy: () => false, stopPlayback() {},
                monitor: async () => {}, stopMonitor: async () => {}, dispose: async () => {},
                load: async (blob, info) => { editor.blob = blob; editor.info = info; root.hidden = false; },
                close: () => { root.hidden = true; options.onClose(); },
                save: async () => options.save(editor.blob, editor.info, true),
                replace: async () => options.save(editor.blob, editor.info, false),
                saveAs: async () => options.save(editor.blob, editor.info, true, true)
            };
            editors.push(editor);
            return editor;
        }
    };
    let denyMicrophone = false;
    const navigator = { mediaDevices: { getUserMedia: async () => {
        if (denyMicrophone) throw new Error('microphone denied');
        return { getTracks: () => [{ stop: () => { trackStopped = true; } }] };
    } } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-playhead.js'), 'utf8'), { window, document });
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-tone.js'), 'utf8'), { window });
    vm.runInNewContext(script, {
        window, document, navigator, MediaRecorder, Audio, Blob, Uint8Array, Float32Array, ArrayBuffer, DataView,
        crypto: webcrypto, btoa: value => Buffer.from(value, 'binary').toString('base64'),
        fetch, setTimeout: () => 1, clearTimeout() {}, console: { error: (...args) => errors.push(args) }
    });

    const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
    await window.loadAudioManager();
    const firstItem = panels[0].list.children[0];
    const playback = firstItem.children[8];
    const [rowPlay, firstWave] = playback.children;
    assert.equal(playback.className, 'audioLibraryPlayback');
    assert.equal(playback.dir, 'ltr');
    assert.equal(rowPlay.className, 'audioClipPlay audioIconButton');
    assert.equal(firstWave.className, 'audioLibraryWave');
    observer.enter(firstWave);
    observer.enter(panels[0].list.children[1].children[8].children[1]);
    assert.equal(workers.length, 1);
    assert.equal(workers[0].message.id, files[0].id);
    workers[0].finish();
    assert.equal(firstWave.children[1].textContent, '2.0s');
    assert.equal(workers.length, 2);
    document.hidden = true;
    document.listeners.visibilitychange();
    assert.equal(workers[1].terminated, true);
    document.hidden = false;
    document.listeners.visibilitychange();
    assert.equal(workers.length, 3);
    workers[2].onmessage({ data: { error: 'HTTP 500' } });
    const secondWave = panels[0].list.children[1].children[8].children[1];
    assert.equal(secondWave.children[1].textContent, 'טעינת הגל נכשלה');
    observer.enter(secondWave);
    assert.equal(workers.length, 3);
    secondWave.emit('click', { detail: 0 });
    assert.equal(workers.length, 4);
    workers[3].finish();
    const secondAudio = panels[0].list.children[1].children[1];
    secondAudio.duration = 4;
    secondAudio.emit('loadedmetadata');
    assert.equal(secondWave.children[2].style.left, '0%');
    secondAudio.pause();
    firstItem.children[1].duration = 2;
    await firstWave.emit('click', { detail: 1, clientX: 250 });
    assert.equal(firstItem.children[1].currentTime, 0.5);
    assert.equal(firstItem.children[1].plays, 1);
    const marker = firstWave.children[2];
    assert.equal(marker.hidden, false);
    assert.equal(marker.style.left, '25%');
    firstItem.children[1].currentTime = 1.5;
    const [frame, callback] = frames.entries().next().value;
    frames.delete(frame);
    callback(100);
    assert.equal(marker.style.left, '75%');
    observer.leave(firstWave);
    assert.equal(frames.size, 0);
    firstItem.children[1].currentTime = 0.75;
    observer.enter(firstWave);
    assert.equal(marker.style.left, '37.5%');
    assert.equal(frames.size, 1);
    assert.equal(rowPlay.textContent, '⏸');
    assert.match(rowPlay['aria-label'], /השהיית Zulu/);
    assert.equal(rowPlay.title, rowPlay['aria-label']);
    for (const index of [2, 3, 4, 5, 7]) {
        const button = firstItem.children[index];
        assert.match(button['aria-label'], /Zulu/);
        assert.equal(button.title, button['aria-label']);
        assert.doesNotMatch(button.textContent, /[\u0590-\u05ff]/);
    }
    rowPlay.emit('click');
    assert.equal(firstItem.children[1].paused, true);
    assert.equal(rowPlay.textContent, '▶');
    assert.equal(frames.size, 0);
    firstItem.children[1].currentTime = 0.25;
    firstItem.children[1].emit('seeked');
    assert.equal(marker.style.left, '12.5%');
    await rowPlay.emit('click');
    assert.equal(rowPlay.textContent, '⏸');
    firstItem.children[1].pause();
    failRowPlay = true;
    await rowPlay.emit('click');
    assert.equal(rowPlay.textContent, '▶');
    assert.match(panels[0].status.textContent, /לא ניתן להשמיע/);
    failRowPlay = false;
    await rowPlay.emit('click');
    firstItem.children[1].currentTime = 2;
    firstItem.children[1].ended = true;
    firstItem.children[1].emit('ended');
    assert.equal(rowPlay.textContent, '▶');
    assert.equal(marker.style.left, '100%');
    await firstItem.children[7].emit('click');
    assert.equal(editors[0].info.id, files[0].id);
    assert.equal(editors[0].info.revision, 'original-revision');
    assert.equal(panels[0].editor.parentElement, firstItem.children[9]);
    confirmRemoval = false;
    await editors[0].replace();
    assert.equal(requests.filter(request => request.url === '/manage/audio/replace').length, 0);
    confirmRemoval = true;
    await editors[0].replace();
    const replaceRequest = requests.find(request => request.url === '/manage/audio/replace');
    assert.equal(replaceRequest.headers['X-Audio-Id'], files[0].id);
    assert.equal(replaceRequest.headers['X-Audio-Revision'], 'original-revision');
    let promptShown = false;
    window.uiPrompt = async () => { promptShown = true; return null; };
    assert.equal(await editors[0].saveAs(), null);
    assert.equal(promptShown, true);
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 0);
    editors[0].close();
    panels[0].name.value = '';
    assert.equal(panels[0].organize.hidden, false);
    assert.equal(settings[0].rows.children.length, 5);
    assert.equal(settings[1].rows.children.length, 5);
    for (const panel of settings) {
        for (const row of panel.rows.children) {
            assert.equal(row.children[2].tag, 'button');
            assert.equal(row.children[0].htmlFor, row.children[1].id);
            assert.match(row.children[2]['aria-label'], /השמעת צליל/);
            assert.equal(row.children[2].title, row.children[2]['aria-label']);
        }
    }
    const designInteraction = settings[0].rows.children[0].children[1];
    const designPreview = settings[0].rows.children[0].children[2];
    await designPreview.emit('click');
    assert.equal(oscillators[0].frequency.value, 440);
    designInteraction.value = 'tone:order';
    designInteraction.emit('change');
    await designPreview.emit('click');
    assert.equal(oscillators[1].frequency.value, 660);
    designInteraction.value = 'tone:message';
    designInteraction.emit('change');
    await designPreview.emit('click');
    assert.equal(oscillators[2].frequency.value, 520);
    designInteraction.value = `file:${files[0].id}`;
    designInteraction.emit('change');
    await designPreview.emit('click');
    assert.equal(previewClips[0].src, `/manage/audio/file/${files[0].id}`);
    assert.equal(requests.filter(request => request.url === '/manage/audio/settings').length, 0);
    failPreview = true;
    await designPreview.emit('click');
    assert.equal(previewClips[0].paused, true);
    assert.match(settings[0].status.textContent, /לא ניתן להשמיע/);
    assert.equal(designInteraction.value, `file:${files[0].id}`);
    failPreview = false;
    designInteraction.value = 'off';
    designInteraction.emit('change');
    assert.equal(designPreview.disabled, true);
    assert.equal(settings[1].rows.children[0].children[2].disabled, true);
    assert.equal(settings[1].rows.children[0].children[1].value, 'off');
    await window.loadAudioManager();
    assert.equal(settings[1].rows.children[0].children[1].value, 'off');
    await settings[1].save.emit('click');
    assert.equal(requests.find(request => request.url === '/manage/audio/settings').body.events.interaction, 'off');
    assert.equal(settings[0].status.textContent, 'הצלילים נשמרו.');
    const mediaInteraction = settings[1].rows.children[0].children[1];
    mediaInteraction.value = 'tone:order';
    mediaInteraction.emit('change');
    holdNextLoad = true;
    const staleLoad = window.loadAudioManager();
    await settings[1].save.emit('click');
    releaseLoad();
    await staleLoad;
    assert.equal(settings[0].rows.children[0].children[1].value, 'tone:order');
    const draftOrder = settings[0].rows.children[1].children[1];
    draftOrder.value = 'off';
    draftOrder.emit('change');
    serverEvents = { ...serverEvents, order: 'tone:message', postSent: 'off' };
    await window.loadAudioManager();
    assert.equal(settings[1].rows.children[1].children[1].value, 'off');
    assert.equal(settings[1].rows.children[2].children[1].value, 'off');
    failSettings = true;
    await settings[1].save.emit('click');
    assert.equal(settings[0].status.textContent, 'שמירת הצלילים נכשלה.');
    assert.equal(settings[0].rows.children[1].children[1].value, 'off');
    failSettings = false;
    await settings[0].save.emit('click');
    assert.equal(serverEvents.order, 'off');
    assert.equal(panels[0].list.children.length, 2);
    assert.equal(panels[1].list.children.length, 2);
    panels[1].sort.value = 'name';
    panels[1].sort.emit('change');
    assert.equal(panels[1].list.children[0].children[0].value, 'Alpha');
    assert.equal(panels[1].list.children[0].children[4].disabled, true);
    const sortedItem = panels[1].list.children[0];
    await sortedItem.children[7].emit('click');
    assert.equal(panels[1].editor.parentElement, sortedItem.children[9]);
    panels[1].search.value = 'Zulu';
    panels[1].search.emit('input');
    assert.equal(sortedItem.hidden, false);
    assert.equal(panels[1].count.textContent, '2 מתוך 2 צלילים');
    editors[1].close();
    assert.equal(sortedItem.hidden, true);
    panels[1].search.value = '';
    panels[1].search.emit('input');
    panels[1].sort.value = 'name-desc';
    panels[1].sort.emit('change');
    assert.equal(panels[1].list.children[0].children[0].value, 'Zulu');
    panels[1].sort.value = 'newest';
    panels[1].sort.emit('change');
    assert.equal(panels[1].list.children[0].children[0].value, 'Alpha');
    panels[1].sort.value = 'oldest';
    panels[1].sort.emit('change');
    assert.equal(panels[1].list.children[0].children[0].value, 'Zulu');
    panels[1].sort.value = 'manual';
    panels[1].sort.emit('change');
    panels[1].list.children[1].children[4].emit('click');
    await flush();
    assert.match(panels[1].status.textContent, /רועננה/);
    panels[1].list.children[1].children[4].emit('click');
    await flush();
    assert.equal(panels[0].list.children[0].children[0].value, 'Alpha');
    assert.equal(panels[1].list.children[0].children[4].disabled, true);
    const renameItem = panels[1].list.children[0];
    renameItem.children[0].value = 'Renamed';
    renameItem.children[2].emit('click');
    await flush();
    assert.equal(panels[0].list.children[0].children[0].value, 'Renamed');
    assert.ok(settings[1].rows.children[1].children[1].children.some(option => option.textContent === 'Renamed'));
    panels[1].list.children[0].children[3].emit('click');
    await flush();
    assert.equal(panels[0].list.children.length, 1);
    assert.equal(panels[1].list.children.length, 1);
    const file = new Blob(['source']);
    file.name = 'Upload';
    panels[1].file.files = [file];
    panels[1].file.emit('change');
    await flush();
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 1);
    assert.equal(panels[1].status.textContent, 'קובץ השמע נשמר.');
    assert.equal(panels[0].list.children.length, 2);
    await panels[1].record.emit('click');
    assert.equal(panels[1].pause.hidden, false);
    assert.equal(panels[1].record.textContent, '⏹');
    assert.equal(panels[1].record['aria-label'], 'עצירת הקלטה ועריכה');
    assert.equal(panels[1].record.title, panels[1].record['aria-label']);
    assert.equal(panels[1].pause.textContent, '⏸');
    assert.equal(panels[1].pause['aria-label'], 'השהיית הקלטה');
    panels[1].pause.emit('click');
    assert.match(panels[1].status.textContent, /מושהית/);
    assert.equal(panels[1].pause.textContent, '▶');
    assert.equal(panels[1].pause['aria-label'], 'המשך הקלטה');
    assert.equal(panels[1].pause.title, panels[1].pause['aria-label']);
    panels[1].pause.emit('click');
    assert.match(panels[1].status.textContent, /מקליט/);
    assert.equal(panels[1].pause['aria-label'], 'השהיית הקלטה');
    await panels[1].record.emit('click');
    await flush();
    assert.equal(panels[1].record.textContent, '⏺');
    assert.equal(panels[1].record['aria-label'], 'התחלת הקלטה');
    assert.equal(panels[1].pause.hidden, true);
    assert.equal(trackStopped, true);
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 1);
    await editors[1].save();
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 2);
    duration = 61;
    panels[1].file.emit('change');
    await flush();
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 2);
    duration = 1;
    panels[2].name.value = 'Direct recording';
    await panels[2].record.emit('click');
    assert.equal(elements.audioBroadcastSend.disabled, true);
    await form.emit('submit', { preventDefault() {} });
    assert.equal(requests.filter(request => request.url === '/manage/status/audio/saved').length, 0);
    await panels[2].record.emit('click');
    await flush();
    await editors[2].save();
    const recorded = files.find(file => file.name === 'Direct recording');
    assert.ok(recorded);
    assert.equal(elements.audioBroadcastFile.value, recorded.id);
    assert.equal(elements.audioBroadcastPreview.src, `/manage/audio/file/${recorded.id}`);
    assert.equal(elements.audioBroadcastPlay.disabled, false);
    assert.equal(elements.audioBroadcastEdit.disabled, false);
    assert.match(panels[2].status.textContent, /נבחר לשליחה/);
    elements.audioBroadcastEdit.emit('click');
    await flush();
    assert.equal(editors[2].info.id, recorded.id);
    await elements.audioBroadcastPlay.emit('click');
    assert.equal(elements.audioBroadcastPreview.plays, 1);
    assert.equal(elements.audioBroadcastSend.disabled, false);
    radios.audioDelivery[0].checked = false;
    radios.audioDelivery[1].checked = true;
    await form.emit('submit', { preventDefault() {} });
    await form.emit('submit', { preventDefault() {} });
    const sends = requests.filter(request => request.url === '/manage/status/audio/saved');
    assert.equal(sends.length, 2);
    assert.equal(sends[0].body.audioId, recorded.id);
    assert.deepEqual(sends[0].body.ids, [7, 8]);
    assert.equal(sends[0].body.requestId, sends[1].body.requestId);
    assert.deepEqual(sends[1].body.ids, [7, 8]);
    duration = 1;
    denyMicrophone = true;
    await panels[2].record.emit('click');
    assert.match(panels[2].status.textContent, /מיקרופון/);
    assert.equal(elements.audioBroadcastSend.disabled, false);
    failUpload = true;
    panels[2].file.files = [file];
    panels[2].file.emit('change');
    await flush();
    assert.match(panels[2].status.textContent, /לא ניתן לשמור/);
    assert.equal(elements.audioBroadcastFile.value, recorded.id);

    const draftInput = panels[0].list.children[0].children[0];
    draftInput.value = 'Unsaved name';
    const keptSelect = settings[0].rows.children[0].children[1];
    const pauses = elements.audioBroadcastPreview.pauses;
    const existing = files[0];
    existing.name = 'Changed elsewhere';
    files.push({ id: 'a2345678-1234-4234-8234-123456789abc', name: 'Added elsewhere', uploadedOrder: 20 });
    await window.refreshAudioManager();
    assert.equal(panels[0].list.children[0].children[0], draftInput);
    assert.equal(draftInput.value, 'Unsaved name');
    assert.equal(settings[0].rows.children[0].children[1], keptSelect);
    assert.ok(keptSelect.children.some(item => item.textContent === 'Added elsewhere'));
    assert.ok(elements.audioBroadcastFile.children.some(item => item.textContent === 'Changed elsewhere'));
    assert.equal(elements.audioBroadcastFile.value, recorded.id);
    assert.equal(elements.audioBroadcastPreview.pauses, pauses);
    assert.match(settings[0].status.textContent, /עודכנה/);
    keptSelect.value = `file:${recorded.id}`;
    keptSelect.emit('change');
    holdNextLoad = true;
    const oldLoad = window.loadAudioManager();
    files.splice(files.findIndex(entry => entry.id === recorded.id), 1);
    const eventRefresh = window.refreshAudioManager();
    releaseLoad();
    await Promise.all([oldLoad, eventRefresh]);
    assert.equal(elements.audioBroadcastFile.value, '');
    assert.equal(elements.audioBroadcastPlay.disabled, true);
    assert.match(elements.audioBroadcastStatus.textContent, /הוסר/);
    assert.match(settings[0].status.textContent, /הוסר/);
    failNextLoad = true;
    await window.refreshAudioManager();
    assert.match(panels[0].status.textContent, /לא ניתן לטעון/);
    assert.ok(errors.some(args => args[1]?.status === 502 && args[1].message === 'HTTP 502'));
    await window.refreshAudioManager();
    assert.match(panels[0].status.textContent, /עודכנה/);
    failOrganize = true;
    await panels[0].organize.emit('click');
    await flush();
    assert.ok(errors.some(args => args[1]?.status === 405 && args[1].message === 'HTTP 405'));
    assert.equal(panels[0].organize.hidden, false);
    failOrganize = false;
    await panels[0].organize.emit('click');
    await flush();
    assert.equal(panels[0].organize.hidden, true);
    assert.equal(panels[1].organize.hidden, true);
    failUpload = false;
    const firstUpload = new Blob(['one']);
    const invalidUpload = new Blob([]);
    const secondUpload = new Blob(['two']);
    firstUpload.name = 'First.mp3';
    invalidUpload.name = 'Bad.wav';
    secondUpload.name = 'Second.wav';
    panels[1].name.value = 'Ignored for bulk';
    panels[1].file.files = [firstUpload, invalidUpload, secondUpload];
    panels[1].file.emit('change');
    await flush();
    const bulk = requests.filter(request => request.url === '/manage/audio/upload').slice(-2);
    assert.deepEqual(bulk.map(request => request.body.name), ['First', 'Second']);
    assert.match(panels[1].status.textContent, /נשמרו 2/);
    assert.match(panels[1].status.textContent, /Bad/);
    assert.ok(panels[0].list.children.some(item => item.children[0].value === 'Second'));
    assert.ok(settings[0].rows.children[0].children[1].children.some(option => option.textContent === 'First'));
    assert.ok(elements.audioBroadcastFile.children.some(option => option.textContent === 'Second'));
    failDecode = true;
    const fallbackFile = new Blob(['unknown encoding']);
    fallbackFile.name = 'Fallback.aac';
    panels[1].file.files = [fallbackFile];
    panels[1].name.value = '';
    panels[1].file.emit('change');
    await flush();
    assert.ok(files.some(entry => entry.name === 'Fallback'));
    assert.match(panels[1].status.textContent, /נשמר/);
    failDecode = false;
    editors[1].close();
    const soundPanel = panels[1];
    soundPanel.search.value = 'First';
    soundPanel.search.emit('input');
    soundPanel['select-all'].emit('click');
    assert.equal(soundPanel['selected-count'].textContent, '1 נבחרו');
    assert.equal(soundPanel.list.children.find(item => item.children[0].value === 'Second').hidden, true);
    await window.refreshAudioManager();
    assert.equal(soundPanel['selected-count'].textContent, '1 נבחרו');
    assert.equal(soundPanel.list.children.find(item => item.children[0].value === 'First').children[4].disabled, true);
    soundPanel['clear-selection'].emit('click');
    assert.equal(soundPanel['selection-bar'].hidden, true);
    soundPanel.search.value = '';
    soundPanel.search.emit('input');
    soundPanel['select-all'].emit('click');
    const selectedBefore = [...files];
    const unsavedInput = soundPanel.list.children.find(item => item.children[0].value === selectedBefore[0].name).children[0];
    unsavedInput.value = 'Unsaved bulk draft';
    soundPanel['bulk-name'].value = 'Group';
    failedRenameId = selectedBefore[1].id;
    await soundPanel['bulk-rename'].emit('click');
    await flush();
    assert.equal(files.find(entry => entry.id === selectedBefore[0].id).name, 'Group 1');
    assert.equal(unsavedInput.value, 'Unsaved bulk draft');
    assert.equal(files.find(entry => entry.id === selectedBefore[1].id).name, selectedBefore[1].name);
    assert.equal(soundPanel['selected-count'].textContent, '1 נבחרו');
    assert.match(soundPanel.status.textContent, /לא אושרה/);
    assert.ok(settings[0].rows.children[0].children[1].children.some(option => option.textContent === 'Group 1'));
    confirmRemoval = false;
    const deleteCount = requests.filter(request => request.url === '/manage/audio/delete').length;
    await soundPanel['bulk-delete'].emit('click');
    assert.equal(requests.filter(request => request.url === '/manage/audio/delete').length, deleteCount);
    confirmRemoval = true;
    failedDeleteId = selectedBefore[1].id;
    soundPanel['select-all'].emit('click');
    await soundPanel['bulk-delete'].emit('click');
    assert.equal(soundPanel['selected-count'].textContent, '1 נבחרו');
    assert.match(soundPanel.status.textContent, /לא אושרה/);
    assert.equal(files.length, 1);
    failedDeleteId = null;
    await soundPanel['bulk-delete'].emit('click');
    assert.equal(soundPanel['selection-bar'].hidden, true);
    assert.ok(!files.some(entry => entry.id === selectedBefore[1].id));

    const removable = { id: 'b2345678-1234-4234-8234-123456789abc', name: 'External removal', uploadedOrder: 50 };
    files.push(removable);
    await window.loadAudioManager();
    const removableRow = soundPanel.list.children[0];
    await removableRow.children[7].emit('click');
    assert.equal(soundPanel.editor.parentElement, removableRow.children[9]);
    files.splice(files.indexOf(removable), 1);
    await window.refreshAudioManager();
    assert.equal(soundPanel.editor.parentElement, soundPanel['editor-home']);
    assert.equal(soundPanel.editor.hidden, false);
    assert.match(soundPanel.status.textContent, /הוסר מהספרייה/);
    window.uiPrompt = async () => 'Recovered';
    await editors[1].saveAs();
    const recovered = files.find(item => item.name === 'Recovered');
    assert.ok(recovered);
    const recoveredRow = soundPanel.list.children.find(item => item.children[0].value === 'Recovered');
    assert.equal(soundPanel.editor.parentElement, recoveredRow.children[9]);
});

test('manager event stream refreshes audio changes and reconnects', () => {
    const listeners = {};
    let refreshes = 0;
    function EventSource(url) {
        assert.equal(url, '/events');
        this.addEventListener = (name, callback) => { listeners[name] = callback; };
    }
    const timers = [];
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/admin-live.js'), 'utf8'), {
        window: { EventSource, refreshAudioManager: () => { refreshes++; } },
        EventSource,
        document: { querySelector: () => null, getElementById: () => null, activeElement: null },
        setTimeout: callback => { timers.push(callback); return timers.length; },
        clearTimeout() {},
        console
    });
    listeners.open();
    assert.equal(refreshes, 1);
    for (const name of ['audioLibraryChanged', 'soundConfig']) {
        listeners.message({ data: JSON.stringify(name) });
        timers.shift()();
    }
    assert.equal(refreshes, 3);
    listeners.message({ data: JSON.stringify('unrelated') });
    assert.equal(timers.length, 0);
});

test('opening the media page loads its audio management controls', async () => {
    const ejs = require('ejs');
    const html = await ejs.renderFile(require.resolve('../views/manage.ejs'), { appVersion: '' });
    assert.match(html, /class="audioEditorPlayback">\s*<div class="audioEditorTransport" dir="ltr">[\s\S]*?data-editor-play[\s\S]*?data-editor-play-selection[\s\S]*?data-editor-stop[\s\S]*?<\/div>\s*<div class="audioEditorWave">/);
    const iconButtons = [...html.matchAll(/<button\b([^>]*\bclass="[^"]*\baudioIconButton\b[^"]*"[^>]*)>([^<]*)<\/button>/g)];
    assert.ok(iconButtons.length > 0);
    for (const [, attributes, icon] of iconButtons) {
        assert.match(attributes, /aria-label="[^"]+"/);
        assert.match(attributes, /title="[^"]+"/);
        assert.doesNotMatch(icon, /[\u0590-\u05ff]/);
    }
    const media = html.slice(html.indexOf('id="media"'), html.indexOf('<dialog class="mediaViewer"'));
    assert.equal((media.match(/<details class="staff-section/g) || []).length, 4);
    assert.match(media, /<summary>ספריית תמונות<\/summary>\s*<details class="mediaUpload">[\s\S]*id="mediaFile"/);
    assert.match(media, /<summary>ספריית צלילים<\/summary>[\s\S]*<summary>הגדרות מסירה<\/summary>/);
    const section = html.slice(html.indexOf('id="mediaAudioSection"'), html.indexOf('<dialog class="mediaViewer"'));
    assert.match(section, /data-audio-library/);
    assert.match(section, /data-audio-settings/);
    assert.match(section, /id="media-audio-name"/);
    const sendSection = html.slice(html.indexOf('id="audioBroadcastSection"'), html.indexOf('id="personalAutomationsSection"'));
    assert.doesNotMatch(html, /id="audioMessageLibrarySection"|message-audio-name/);
    const designSection = html.slice(html.indexOf('id="audioDesignSection"'));
    assert.match(designSection, /id="design-audio-name"/);
    assert.match(designSection, /data-audio-list/);
    assert.match(sendSection, /data-audio-send-recorder/);
    assert.match(sendSection, /id="send-audio-name"/);
    assert.match(sendSection, /data-audio-record/);
    assert.match(sendSection, /data-audio-file[^>]*multiple/);
    assert.match(sendSection, /id="audioBroadcastPlay"[^>]*disabled/);
    assert.match(sendSection, /id="audioBroadcastEdit" aria-label="עריכת השמע" title="עריכת השמע" disabled>✎<\/button>/);
    assert.doesNotMatch(sendSection, /data-audio-sort|data-audio-list/);
    assert.match(html, /role="region" aria-label="ספריית הצלילים" tabindex="0"><div class="mediaGrid audioGrid" data-audio-list/);
    const css = fs.readFileSync(require.resolve('../public/css/staff.css'), 'utf8');
    assert.match(css, /\.mediaScroll\.audioScroll\s*\{[^}]*max-height:/s);
    assert.match(css, /\.audioLibraryItem\[hidden\][^{]*\[data-audio-selection-bar\]\[hidden\]\s*\{\s*display:\s*none/);
    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    let audioLoads = 0;
    let mediaLoads = 0;
    const page = { style: {} };
    const context = {
        document: {
            getElementsByClassName: () => [page],
            getElementById: () => page,
            querySelectorAll: () => [],
            querySelector: () => null
        },
        window: { loadAudioManager: () => { audioLoads++; }, loadMediaLibrary: () => { mediaLoads++; } },
        setManageStatusActive() {}
    };
    vm.runInNewContext(script.slice(script.indexOf('function navtab('), script.indexOf('let auditBefore')), context);
    context.navtab('media');
    assert.equal(audioLoads, 1);
    assert.equal(mediaLoads, 1);
    context.navtab('products');
    assert.equal(audioLoads, 1);
});

