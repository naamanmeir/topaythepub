const test = require('node:test');
const assert = require('node:assert/strict');
const scenes = require('../module/tools/themeScenes');
const { migrate } = require('../module/tools/uiConfigStore');

test('a removed preset becomes the main theme with its look copied to all three', () => {
    const edit = { text: '#123456' };
    const old = { theme: 'sunshine', backgroundMode: 'static', themeOverrides: { sunshine: edit, ocean: {} },
        userThemesHidden: ['ocean'] };
    const next = migrate(old);
    assert.equal(next.theme, 'main');
    assert.deepEqual(next.themeOverrides, { main: edit, copy1: edit, copy2: edit });
    assert.equal(next.themeScenes.copy2.background.backgroundMode, 'static');
    assert.equal(next.themeScenes.copy2.sounds, undefined);
    assert.notEqual(next.themeScenes.copy1, next.themeScenes.copy2);
    assert.deepEqual(next.userThemesHidden, []);
    assert.equal(migrate(next), next);
});

const config = {
    theme: 'candy', themeScenes: {},
    backgroundMode: 'none', backgroundImage: 'img/backgrounds/a.png', backgroundRandomPool: ['img/backgrounds/b.png'],
    scrollSpeed: 'fast', loader: { style: 'image', image: 'backgrounds/c.png' }
};

test('linked parts apply on switch and follow later saves of the active theme', () => {
    const linked = { ...config, themeScenes: scenes.link(config, 'candy', ['background', 'sounds'], { order: 'off' }) };
    const patch = scenes.patch(linked.themeScenes.candy);
    assert.equal(patch.backgroundImage, 'img/backgrounds/a.png');
    assert.equal(patch.scrollSpeed, undefined);
    const saved = scenes.sync({ ...linked, backgroundImage: '', scrollSpeed: 'slow' });
    assert.equal(saved.themeScenes.candy.background.backgroundImage, '');
    assert.equal(saved.themeScenes.candy.ticker, undefined);
    assert.deepEqual(saved.themeScenes.candy.sounds, { order: 'off' });
});

test('relinking keeps a stored copy unless refreshed, and no parts removes the theme entry', () => {
    const linked = { ...config, themeScenes: scenes.link(config, 'ocean', ['ticker']) };
    const changed = { ...linked, scrollSpeed: 'slow' };
    assert.equal(scenes.link(changed, 'ocean', ['ticker', 'loader']).ocean.ticker.scrollSpeed, 'fast');
    assert.equal(scenes.link(changed, 'ocean', ['ticker'], undefined, true).ocean.ticker.scrollSpeed, 'slow');
    assert.deepEqual(scenes.link(changed, 'ocean', []), {});
});

test('images kept by themes are tracked and follow library moves and removals', () => {
    const stored = scenes.link(config, 'ocean', ['background', 'loader']);
    assert.deepEqual(scenes.images(stored),
        ['img/backgrounds/a.png', 'img/backgrounds/b.png', 'img/backgrounds/c.png']);
    const moved = scenes.mapImages(stored, rel => rel === 'backgrounds/b.png' ? '' : 'moved/' + rel);
    assert.deepEqual(scenes.images(moved), ['img/moved/backgrounds/a.png', 'img/moved/backgrounds/c.png']);
});

test('a visitor\'s chosen theme applies its linked parts unless managers hid it', () => {
    const saved = { theme: 'main', forumLook: { style: 'honey' }, userThemesHidden: ['copy2'],
        themeScenes: { copy1: { forum: { forumLook: { style: 'ocean' } } } } };
    const own = scenes.forUser(saved, 'copy1');
    assert.deepEqual([own.theme, own.userTheme, own.pubTheme, own.forumLook.style], ['copy1', 'copy1', 'main', 'ocean']);
    for (const choice of ['copy2', 'nope', undefined]) {
        const pub = scenes.forUser(saved, choice);
        assert.deepEqual([pub.theme, pub.userTheme, pub.forumLook.style], ['main', '', 'honey']);
    }
});
