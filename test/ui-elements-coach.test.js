const test = require('node:test');
const assert = require('node:assert/strict');

const elements = require('../public/js/ui-elements');
const coach = require('../public/js/usage-coach');
const elementsConfig = require('../module/tools/uiElementsConfig');
const scenes = require('../module/tools/themeScenes');

test('an elements pack replaces every icon, and single ones can be changed or removed', () => {
    const pub = elements.resolve({ pack: 'pub', order: '🥤', cancel: '-', menuIcons: 'off' });
    assert.equal(pub.icons.order, '🥤');
    assert.equal(pub.icons.cancel, '');
    assert.equal(pub.icons.yes, '🍻');
    assert.equal(pub.menu.refresh, '');
    assert.equal(elements.resolve({}).pack, 'simple');

    const style = new Map();
    const target = { dataset: {}, style: {
        setProperty: (name, value) => style.set(name, value), removeProperty: name => style.delete(name) } };
    elements.apply(target, { pack: 'pub' });
    assert.equal(style.get('--ui-corner-a'), '"🍺"');
    elements.apply(target, { pack: 'nature' });
    // Left to the name field's own frame again.
    assert.equal(style.has('--ui-corner-a'), false);
    elements.apply(target, { pack: 'simple' });
    assert.equal(style.get('--ui-order'), 'none');
    assert.equal(target.dataset.uiDecor, 'off');
});

test('border presets validate and apply safely, including disabling and invalid saved values', () => {
    const style = new Map();
    const target = { dataset: {}, style: {
        setProperty: (name, value) => style.set(name, value), removeProperty: name => style.delete(name) } };
    for (const { label, ...settings } of Object.values(elements.borderPresets)) {
        assert.ok(elementsConfig.valid(settings), label);
        assert.deepEqual(elements.applyBorder(target, settings), settings);
        assert.equal(target.dataset.borderEffect, settings.borderEffect);
        assert.equal(style.get('--ui-border-speed'), settings.borderSpeed + 's');
    }
    assert.equal(elementsConfig.valid({ borderColor: 'red; color: red' }), false);
    assert.equal(elementsConfig.valid({ borderSpeed: '0' }), false);
    elements.applyBorder(target, { borderEffect: 'invalid', borderColor: 'invalid' });
    assert.equal(target.dataset.borderEffect, 'none');
    assert.equal(style.get('--ui-border-color'), elements.defaults.borderColor);
    const config = { theme: 'main', uiElements: { pack: 'pub', ...elements.borderPresets.ocean } };
    delete config.uiElements.label;
    const linked = scenes.link(config, 'main', ['elements']);
    assert.deepEqual(scenes.patch(linked.main).uiElements, config.uiElements);
});

test('the usage guide follows the visitor and drops tips already followed', () => {
    assert.equal(coach.stepFor({ typed: false }), 'name');
    assert.equal(coach.stepFor({ typed: true }), 'choose');
    assert.equal(coach.stepFor({ logged: true, items: 0 }), 'pick');
    assert.equal(coach.stepFor({ logged: true, items: 2 }), 'order');

    assert.equal(coach.reactionFor({ logged: false }, { logged: true, items: 0 }), 'welcome');
    assert.equal(coach.reactionFor({ logged: true, items: 1 }, { logged: true, items: 2 }), 'added');
    assert.equal(coach.reactionFor({ logged: true, items: 2 }, { logged: true, items: 1 }), 'removed');

    const look = coach.resolve({});
    const targets = (state, learned) => coach.linesFor('order', state, learned, look, 'he').map(line => line.target);
    assert.ok(targets({ minus: true }, {}).includes('minus'));
    assert.ok(!targets({ minus: true }, { minus: true }).includes('minus'));
    assert.deepEqual(coach.linesFor('name', {}, {}, { nameLines: ' שלום \n\n' }, 'he'),
        [{ text: 'שלום', target: 'name' }]);

    const lines = [{ text: 'a' }, { text: 'b' }];
    assert.equal(coach.chooseLine(lines, '').text, 'a');
    assert.equal(coach.chooseLine(lines, 'b', () => 0.99).text, 'a');
});
