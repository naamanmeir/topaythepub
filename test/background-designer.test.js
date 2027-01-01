'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('background preview follows controls and safely encodes selected images', () => {
    function element(value = '') {
        return { value, style: {}, dataset: {}, events: {},
            addEventListener(type, handler) { this.events[type] = handler; },
            removeAttribute(name) { delete this[name]; } };
    }
    const nodes = {
        backgroundSettingsSection: element(), backgroundPreviewImage: element(),
        backgroundPreviewOverlay: element(), backgroundSelect: element('static'),
        backgroundImageOpacity: element('20'), backgroundOverlayColor: element('#0f172a'),
        backgroundPattern: element('dots')
    };
    const context = { window: {}, document: { getElementById: id => nodes[id] } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/background-designer.js'), 'utf8'), context);
    context.window.refreshBackgroundPreview("img/library/a #.png");
    assert.equal(nodes.backgroundPreviewImage.src, '/img/library/a%20%23.png');
    assert.equal(nodes.backgroundPreviewImage.hidden, false);
    assert.equal(nodes.backgroundPreviewImage.style.opacity, '0.2');
    assert.equal(nodes.backgroundPreviewOverlay.style.backgroundColor, '#0f172a');
    assert.equal(nodes.backgroundPreviewOverlay.dataset.pattern, 'dots');
    nodes.backgroundSelect.value = 'none';
    nodes.backgroundSelect.events.change();
    assert.equal(nodes.backgroundPreviewImage.hidden, true);
    nodes.backgroundSelect.value = 'animated';
    nodes.backgroundImageOpacity.value = '80';
    nodes.backgroundPattern.value = 'grid';
    nodes.backgroundPattern.events.change();
    assert.equal(nodes.backgroundPreviewImage.style.opacity, '0.8');
    assert.equal(nodes.backgroundPreviewOverlay.dataset.pattern, 'grid');
    context.window.refreshBackgroundPreview('img/../private.png');
    assert.equal(nodes.backgroundPreviewImage.hidden, true);
    assert.equal(nodes.backgroundPreviewImage.src, undefined);
});
