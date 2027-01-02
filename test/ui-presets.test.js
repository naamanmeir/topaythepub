const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const presets = require('../module/tools/uiPresets');
const uiConfigStore = require('../module/tools/uiConfigStore');
const clientEvents = require('../routes/router_client_events');
const { createRouter } = require('../routes/router_manage_presets');

const config = {
    theme: 'main', themeOverrides: {}, themeScenes: {}, userThemesHidden: [],
    backgroundImage: 'img/backgrounds/a.png', scrollSpeed: 'fast', forumLook: { style: 'honey' }
};

test('loading applies only the chosen groups that a preset holds', () => {
    const values = presets.capture(['background', 'ticker'], { config });
    const live = { ...config, backgroundImage: '', scrollSpeed: 'slow', forumLook: { style: 'ocean' } };
    const result = presets.apply(values, ['ticker', 'forum'], { config: live });
    assert.deepEqual([result.config.scrollSpeed, result.config.backgroundImage, result.config.forumLook.style],
        ['fast', '', 'ocean']);
    assert.equal(result.sounds, null);
    assert.equal(result.personal, null);
});

test('a switched theme brings its linked parts, and chosen groups win over them', () => {
    const values = presets.capture(['look', 'ticker'], { config: { ...config, theme: 'copy1' } });
    const live = { ...config, themeScenes: { copy1: {
        ticker: { scrollSpeed: 'slow' }, forum: { forumLook: { style: 'ocean' } }, sounds: { order: 'off' }
    } } };
    const result = presets.apply(values, ['look', 'ticker'], { config: live });
    assert.deepEqual([result.config.theme, result.config.scrollSpeed, result.config.forumLook.style],
        ['copy1', 'fast', 'ocean']);
    assert.deepEqual(result.sounds, { order: 'off' });
});

test('personal groups change only their own settings', () => {
    const personal = { primaryColor: '#111111', welcomeHe: 'א', enabled: true };
    const values = presets.capture(['personalColors'], { config, personal });
    const result = presets.apply(values, ['personalColors'],
        { config, personal: { primaryColor: '#222222', welcomeHe: 'ב', enabled: false } });
    assert.deepEqual(result.personal, { primaryColor: '#111111', welcomeHe: 'ב', enabled: false });
});

function temporaryStore(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'presets-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return { file: path.join(directory, 'presets.json'), store: presets.createStore(path.join(directory, 'presets.json')) };
}

test('stored images follow library moves, and a damaged file is never treated as empty', t => {
    const { file, store } = temporaryStore(t);
    const themed = { ...config, themeScenes: { main: { background: { backgroundImage: 'img/backgrounds/b.png' } } } };
    store.create('א', presets.capture(['background', 'themes'], { config: themed }));
    assert.deepEqual(store.images(), ['img/backgrounds/a.png', 'img/backgrounds/b.png']);
    const undo = store.mapImages(rel => 'moved/' + rel);
    assert.deepEqual(store.images(), ['img/moved/backgrounds/a.png', 'img/moved/backgrounds/b.png']);
    undo();
    assert.deepEqual(store.images(), ['img/backgrounds/a.png', 'img/backgrounds/b.png']);
    fs.writeFileSync(file, '{');
    assert.throws(() => store.list());
});

test('presets are saved, renamed, loaded and deleted over HTTP', async t => {
    const { store } = temporaryStore(t);
    let saved = structuredClone(config);
    t.mock.method(uiConfigStore, 'getConfig', () => structuredClone(saved));
    t.mock.method(uiConfigStore, 'setConfig', next => (saved = next));
    t.mock.method(clientEvents, 'sendEvents', () => {});
    const app = express();
    app.use(express.json(), createRouter(store));
    const server = app.listen(0);
    t.after(() => server.close());
    const call = async (url, body) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, body && {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        return { status: response.status, body: await response.json() };
    };

    assert.equal((await call('/', { name: 'x', groups: ['nope'] })).status, 400);
    const created = await call('/', { name: 'קיץ', groups: ['ticker'] });
    const [{ id, groups }] = created.body.presets;
    assert.deepEqual(groups, ['ticker']);
    assert.equal((await call('/', { name: 'קיץ', groups: ['ticker'] })).status, 409);
    assert.equal((await call(`/${id}/rename`, { name: 'חורף' })).body.presets[0].name, 'חורף');
    saved.scrollSpeed = 'slow';
    assert.equal((await call(`/${id}/apply`, { groups: ['ticker'] })).status, 200);
    assert.equal(saved.scrollSpeed, 'fast');
    assert.deepEqual((await call(`/${id}/delete`, {})).body.presets, []);
    assert.equal((await call(`/${id}/apply`, { groups: ['ticker'] })).status, 404);
});
