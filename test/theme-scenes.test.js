const test = require('node:test');
const assert = require('node:assert/strict');
const scenes = require('../module/tools/themeScenes');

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
