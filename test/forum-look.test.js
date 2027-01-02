const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const config = require('../module/tools/forumLookConfig');

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/forum-look.js'), 'utf8'), context);
const { defaults, apply } = context.window.forumLook;

test('forum look accepts only known choices and ranges', () => {
    assert.equal(config.valid({ ...defaults }), true);
    assert.equal(config.valid({}), true);
    for (const bad of [null, [], { style: 'neon' }, { radius: 99 }, { gap: '10' }, { other: 1 }]) {
        assert.equal(config.valid(bad), false, JSON.stringify(bad));
    }
});

test('choosing theme colors drops the palette but keeps shape settings', () => {
    const element = { dataset: {}, style: { setProperty(name, value) { this[name] = value; } } };
    apply(element, { style: 'honey' });
    assert.equal(element.dataset.forumLook, 'honey');
    apply(element, { style: 'theme', radius: 4 });
    assert.equal('forumLook' in element.dataset, false);
    assert.equal(element.dataset.forumLayout, 'start');
    assert.equal(element.style['--forum-radius'], '4px');
});
