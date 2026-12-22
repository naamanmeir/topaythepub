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
    assert.equal((template.match(/include\('\.\/partials\/audio-library'/g) || []).length, 4);
    assert.equal((template.match(/include\('\.\/partials\/audio-settings'/g) || []).length, 2);
    const ids = [...script.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]);
    class Element {
        constructor(tag = 'div') {
            this.tag = tag;
            this.children = [];
            this.listeners = {};
            this.dataset = {};
            this.value = '';
            this.files = [];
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
        }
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
        play() { this.plays = (this.plays || 0) + 1; return Promise.resolve(); }
        pause() { this.pauses = (this.pauses || 0) + 1; }
        load() {}
        removeAttribute() {}
        click() { this.emit('click'); }
    }
    const elements = Object.fromEntries(ids.map(id => {
        assert.ok(template.includes(`id="${id}"`), `Missing management element ${id}`);
        return [id, new Element()];
    }));
    function createPanel(recorderOnly = false) {
        const fields = Object.fromEntries(['name', 'file', 'upload', 'record', 'sort', 'status', 'list']
            .map(name => {
                assert.ok(partial.includes(`data-audio-${name}`));
                return [name, new Element()];
            }));
        fields.sort.value = 'manual';
        const root = new Element();
        if (recorderOnly) {
            root.dataset.audioSendRecorder = '';
            fields.sort = null;
            fields.list = null;
        }
        root.querySelector = selector => fields[selector.slice('[data-audio-'.length, -1)];
        return { root, ...fields };
    }
    const panels = [createPanel(), createPanel(), createPanel(), createPanel(true)];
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
    let duration = 1;
    const oscillators = [];
    class AudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
        createOscillator() {
            const oscillator = { frequency: {}, connect() {}, start() {}, stop() {} };
            oscillators.push(oscillator);
            return oscillator;
        }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
        async decodeAudioData() { return { duration }; }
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
    let holdNextLoad = false;
    let releaseLoad;
    const fetch = async (url, options) => {
        const body = options.body && JSON.parse(options.body);
        requests.push({ url, body });
        if (url === '/manage/audio' && !body) {
            if (failNextLoad) {
                failNextLoad = false;
                return { ok: false, status: 500, json: async () => ({ error: 'failed' }) };
            }
            const snapshot = { files: files.map(file => ({ ...file })), events: { ...serverEvents } };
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
        if (url === '/manage/audio/upload') {
            decodeWav(body.wav);
            if (failUpload) return { ok: false, status: 500, json: async () => ({ error: 'failed' }) };
            const file = { id: `${files.length + 4}2345678-1234-4234-8234-123456789abc`,
                name: body.name, uploadedOrder: files.length + 2 };
            files.push(file);
            return { ok: true, json: async () => ({ file }) };
        }
        if (url === '/manage/audio/rename') {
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
            files.splice(files.findIndex(file => file.id === body.id), 1);
            return { ok: true, json: async () => ({}) };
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
    const window = { AudioContext, OfflineAudioContext, MediaRecorder, addEventListener() {}, confirm: () => true };
    let denyMicrophone = false;
    const navigator = { mediaDevices: { getUserMedia: async () => {
        if (denyMicrophone) throw new Error('microphone denied');
        return { getTracks: () => [{ stop: () => { trackStopped = true; } }] };
    } } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/audio-tone.js'), 'utf8'), { window });
    vm.runInNewContext(script, {
        window, document, navigator, MediaRecorder, Audio, Blob, Uint8Array, ArrayBuffer, DataView,
        crypto: webcrypto, btoa: value => Buffer.from(value, 'binary').toString('base64'),
        fetch, setTimeout: () => 1, clearTimeout() {}, console: { error() {} }
    });

    const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
    await window.loadAudioManager();
    assert.equal(settings[0].rows.children.length, 5);
    assert.equal(settings[1].rows.children.length, 5);
    for (const panel of settings) {
        for (const row of panel.rows.children) {
            assert.equal(row.children[2].tag, 'button');
            assert.equal(row.children[0].htmlFor, row.children[1].id);
            assert.match(row.children[2]['aria-label'], /השמעת צליל/);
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
    assert.equal(panels[2].list.children.length, 2);
    panels[2].sort.value = 'name';
    panels[2].sort.emit('change');
    assert.equal(panels[2].list.children[0].children[0].value, 'Alpha');
    assert.equal(panels[2].list.children[0].children[4].disabled, true);
    panels[2].sort.value = 'name-desc';
    panels[2].sort.emit('change');
    assert.equal(panels[2].list.children[0].children[0].value, 'Zulu');
    panels[2].sort.value = 'newest';
    panels[2].sort.emit('change');
    assert.equal(panels[2].list.children[0].children[0].value, 'Alpha');
    panels[2].sort.value = 'oldest';
    panels[2].sort.emit('change');
    assert.equal(panels[2].list.children[0].children[0].value, 'Zulu');
    panels[2].sort.value = 'manual';
    panels[2].sort.emit('change');
    panels[2].list.children[1].children[4].emit('click');
    await flush();
    assert.match(panels[2].status.textContent, /רועננה/);
    panels[2].list.children[1].children[4].emit('click');
    await flush();
    assert.equal(panels[1].list.children[0].children[0].value, 'Alpha');
    assert.equal(panels[2].list.children[0].children[4].disabled, true);
    const renameItem = panels[2].list.children[0];
    renameItem.children[0].value = 'Renamed';
    renameItem.children[2].emit('click');
    await flush();
    assert.equal(panels[0].list.children[0].children[0].value, 'Renamed');
    assert.ok(settings[1].rows.children[1].children[1].children.some(option => option.textContent === 'Renamed'));
    panels[2].list.children[0].children[3].emit('click');
    await flush();
    assert.equal(panels[0].list.children.length, 1);
    assert.equal(panels[1].list.children.length, 1);
    assert.equal(panels[2].list.children.length, 1);
    const file = new Blob(['source']);
    file.name = 'Upload';
    panels[2].file.files = [file];
    panels[2].file.emit('change');
    await flush();
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 1);
    assert.equal(panels[2].status.textContent, 'קובץ השמע נשמר.');
    assert.equal(panels[0].list.children.length, 2);
    await panels[2].record.emit('click');
    await panels[1].record.emit('click');
    await flush();
    assert.equal(trackStopped, true);
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 2);
    duration = 11;
    panels[2].file.emit('change');
    await flush();
    assert.equal(requests.filter(request => request.url === '/manage/audio/upload').length, 2);
    duration = 1;
    panels[3].name.value = 'Direct recording';
    await panels[3].record.emit('click');
    assert.equal(elements.audioBroadcastSend.disabled, true);
    await form.emit('submit', { preventDefault() {} });
    assert.equal(requests.filter(request => request.url === '/manage/status/audio/saved').length, 0);
    await panels[3].record.emit('click');
    await flush();
    const recorded = files.find(file => file.name === 'Direct recording');
    assert.ok(recorded);
    assert.equal(elements.audioBroadcastFile.value, recorded.id);
    assert.equal(elements.audioBroadcastPreview.src, `/manage/audio/file/${recorded.id}`);
    assert.equal(elements.audioBroadcastPlay.disabled, false);
    await elements.audioBroadcastPlay.emit('click');
    assert.equal(elements.audioBroadcastPreview.plays, 1);
    assert.equal(elements.audioBroadcastSend.disabled, false);
    assert.match(panels[3].status.textContent, /נבחר לשליחה/);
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
    duration = 12;
    await panels[3].record.emit('click');
    await panels[3].record.emit('click');
    await flush();
    assert.equal(elements.audioBroadcastFile.value, recorded.id);
    assert.match(panels[3].status.textContent, /10 שניות/);
    duration = 1;
    denyMicrophone = true;
    await panels[3].record.emit('click');
    assert.match(panels[3].status.textContent, /מיקרופון/);
    assert.equal(elements.audioBroadcastSend.disabled, false);
    failUpload = true;
    panels[3].file.files = [file];
    panels[3].file.emit('change');
    await flush();
    assert.match(panels[3].status.textContent, /לא ניתן לשמור/);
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
    await window.refreshAudioManager();
    assert.match(panels[0].status.textContent, /עודכנה/);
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
        document: { querySelector: () => null, activeElement: null },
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
    const section = html.slice(html.indexOf('id="mediaAudioSection"'), html.indexOf('<dialog class="mediaViewer"'));
    assert.match(section, /data-audio-library/);
    assert.match(section, /data-audio-settings/);
    assert.match(section, /id="media-audio-name"/);
    const sendSection = html.slice(html.indexOf('id="audioBroadcastSection"'), html.indexOf('id="audioMessageLibrarySection"'));
    assert.match(sendSection, /data-audio-send-recorder/);
    assert.match(sendSection, /id="send-audio-name"/);
    assert.match(sendSection, /data-audio-record/);
    assert.match(sendSection, /id="audioBroadcastPlay"[^>]*disabled/);
    assert.doesNotMatch(sendSection, /data-audio-sort|data-audio-list/);
    assert.match(html, /data-audio-list role="region" aria-label="ספריית הצלילים" tabindex="0"/);
    const css = fs.readFileSync(require.resolve('../public/css/staff.css'), 'utf8');
    assert.match(css, /\[data-audio-list\]\s*\{[^}]*max-height:[^}]*overflow-y:\s*auto/s);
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

