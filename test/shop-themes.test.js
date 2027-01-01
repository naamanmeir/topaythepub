const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const themes = require('../public/js/theme-presets');

test('the scrolling-message border is validated and leaves the default look alone', () => {
    assert.equal(themes.validBorder({ style: 'gradient', width: 4, color: '#112233', animation: 'run' }), true);
    for (const bad of [null, { style: 'wavy' }, { width: 50 }, { color: 'red' }, { other: 1 }]) {
        assert.equal(themes.validBorder(bad), false, JSON.stringify(bad));
    }
    const classes = new Set();
    const properties = {};
    const element = { dataset: {}, style: { setProperty: (key, value) => { properties[key] = value; } },
        classList: { toggle: (name, on) => classes[on ? 'add' : 'delete'](name) } };
    themes.applyBorder(element, undefined);
    assert.equal(classes.size, 0);
    themes.applyBorder(element, { style: 'dashed', sides: 'top', width: 5 });
    assert.ok(classes.has('customBorder'));
    assert.deepEqual([properties['--sb-top'], properties['--sb-bottom'], properties['--sb-side']], ['5px', '0px', '0px']);
    themes.applyBorder(element, { style: 'default' });
    assert.equal(classes.size, 0);
});

test('the visitor text size is remembered and limited to the offered presets', () => {
    const properties = {};
    const saved = { shopTextSize: '1.2' };
    const context = {
        document: {
            documentElement: { style: { setProperty: (key, value) => { properties[key] = value; } } },
            querySelector: () => null, querySelectorAll: () => [], addEventListener() {}
        },
        localStorage: { getItem: key => saved[key], setItem: (key, value) => { saved[key] = String(value); } },
        window: {}, console
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/view-prefs'), 'utf8'), context);
    assert.equal(properties['--user-text-scale'], 1.2);
    context.window.viewPrefs.setTextSize(9);
    assert.equal(properties['--user-text-scale'], 1);
    assert.equal(saved.shopTextSize, '1');
});

test('theme palettes, edits and reset apply and clear shop appearance properties', () => {
    const values = new Map();
    const style = {
        setProperty: (key, value) => values.set(key, String(value)),
        removeProperty: key => values.delete(key)
    };
    const attributes = {};
    const link = { dataset: {}, setAttribute: (key, value) => { attributes[key] = value; } };
    const document = { body: { style, dataset: {} }, getElementById: () => link };
    const context = { document, window: { shopThemes: themes }, setInterval, clearInterval, setTimeout, clearTimeout };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/shop-appearance'), 'utf8'), context);

    context.applyTheme('candy');
    context.applyUiConfig({ theme: 'candy' });
    assert.equal(attributes.href, '');
    assert.equal(values.get('--bg03'), themes.defaults('candy').surface);
    assert.equal(values.get('--shop-font-scale'), '1.15');
    const edit = { ...themes.defaults('candy'), text: '#123456', gap: 22, fontScale: 1.4, motion: 'off' };
    context.applyUiConfig({ theme: 'candy', themeOverrides: { candy: edit } });
    assert.equal(values.get('--text01'), '#123456');
    assert.equal(values.get('--shop-gap'), '22px');
    assert.equal(values.get('--shop-font-scale'), '1.4');
    assert.equal(document.body.dataset.shopMotion, 'off');
    context.applyTheme('forest-mist');
    context.applyUiConfig({ theme: 'forest-mist', themeOverrides: { candy: edit } });
    assert.match(attributes.href, /forest-mist\.css/);
    assert.equal(values.has('--text01'), false);
    assert.equal(values.has('--shop-gap'), false);
    assert.equal(document.body.dataset.shopMotion, 'normal');
    const layout = { ...themes.layoutDefaults(), searchHeight: 80, itemLayout: 'full', imageHeight: 140, imageWidth: 75,
        headerFont: 'serif', scrollTextSize: 28, scrollColor: '#112233' };
    context.applyUiConfig({ theme: 'forest-mist', themeOverrides: { 'forest-mist': { ...themes.defaults('forest-mist'), layout } } });
    assert.equal(values.get('--shop-search-height'), '80px');
    assert.equal(values.get('--shop-grid-columns'), '1fr');
    assert.equal(values.get('--shop-image-height'), '140px');
    assert.equal(values.get('--shop-image-width'), '75%');
    assert.equal(values.get('--shop-header-font'), themes.fonts.serif);
    assert.equal(values.get('--shop-scroll-size'), 'calc(28px * var(--user-text-scale, 1))');
    assert.equal(values.get('--shop-scroll-color'), '#112233');
    context.applyUiConfig({ theme: 'candy', themeOverrides: { candy: { ...themes.defaults('candy'),
        layout: { ...themes.layoutDefaults(), placeholderColor: '#123456' } } } });
    assert.equal(values.get('--shop-placeholder-color'), '#123456');
    assert.equal(document.body.dataset.shopPlaceholderColor, 'custom');
    context.applyUiConfig({ theme: 'candy' });
    assert.equal(document.body.dataset.shopPlaceholderColor, undefined);
    context.applyUiConfig({ theme: 'forest-mist' });
    assert.equal(values.has('--shop-search-height'), false);
    assert.equal(values.has('--shop-grid-columns'), false);
    context.applyTheme('default');
    assert.equal(attributes.href, '');
});

test('editor switches saved presets, validates edits and resets only the selected preset', () => {
    const elements = {};
    function element(id) {
        return elements[id] ||= {
            value: '', style: {}, handlers: {},
            addEventListener(event, callback) { this.handlers[event] = callback; }
        };
    }
    const select = element('themeSelect');
    select.value = 'candy';
    const buttons = [{ style: {} }, { style: {} }];
    const preview = element('themePreview');
    preview.querySelector = () => ({ style: {}, children: [{ style: {} }, { style: {} }] });
    preview.querySelectorAll = () => buttons;
    const window = { shopThemes: themes, confirm: () => true };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/theme-editor'), 'utf8'), {
        window, document: { getElementById: element }
    });

    const candy = { ...themes.defaults('candy'), text: '#123456' };
    const forest = { ...themes.defaults('forest-mist'), gap: 20 };
    window.themeEditor.load({ themeOverrides: { candy, 'forest-mist': forest } });
    assert.equal(element('theme-text').value, '#123456');
    element('theme-fontScale').value = '140';
    element('theme-fontScale').handlers.input();
    assert.equal(window.themeEditor.edit().values.fontScale, 1.4);
    element('theme-motion').value = 'off';
    element('theme-motion').handlers.input();
    assert.equal(window.themeEditor.edit().values.motion, 'off');
    element('theme-layout-searchHeight').value = '80';
    element('theme-layout-searchHeight').handlers.input();
    assert.equal(window.themeEditor.edit().values.layout.searchHeight, 80);
    window.confirm = () => false;
    select.value = 'forest-mist';
    select.handlers.change();
    assert.equal(select.value, 'candy');
    window.confirm = () => true;
    select.value = 'forest-mist';
    select.handlers.change();
    assert.equal(element('theme-gap').value, 20);
    element('resetThemeEdit').handlers.click();
    assert.equal(window.themeEditor.edit().values, null);
    assert.equal(element('theme-gap').value, 14);
    select.value = 'candy';
    select.handlers.change();
    assert.equal(element('theme-text').value, '#123456');
    element('theme-gap').value = '99';
    element('theme-gap').handlers.input();
    assert.throws(() => window.themeEditor.edit(), /Invalid theme settings/);
});

test('older theme edits remain valid without a motion setting', () => {
    const edit = themes.defaults('aurora');
    delete edit.motion;
    assert.equal(themes.validEdit(edit), true);
    assert.equal(themes.validEdit({ ...edit, motion: 'invalid' }), false);
    const layout = themes.layoutDefaults();
    assert.equal(themes.validEdit({ ...edit, layout }), true);
    const { suggestionTextSize, ...savedEarlier } = layout;
    assert.equal(themes.validEdit({ ...edit, layout: savedEarlier }), true);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, suggestionTextSize: 11 } }), false);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, imageMode: 'background', imageFit: 'cover' } }), true);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, imageMode: 'tiled' } }), false);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, itemWidth: 109 } }), false);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, searchFont: 'url(evil)' } }), false);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, scrollColor: 'red' } }), false);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, inputColor: '#abcdef', placeholderColor: '#123456' } }), true);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, placeholderColor: 'url(evil)' } }), false);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, touchEffect: 'off' } }), true);
    assert.equal(themes.validEdit({ ...edit, layout: { ...layout, touchEffect: 'fire' } }), false);
});

test('personal color override can be disabled without losing the theme button color', () => {
    const properties = new Map();
    const style = {
        setProperty: (key, value) => properties.set(key, String(value)),
        removeProperty: key => properties.delete(key)
    };
    const element = { textContent: '', hidden: false };
    const edit = themes.defaults('candy');
    const document = {
        body: { style, dataset: {}, classList: { toggle() {} } },
        getElementById: () => ({ dataset: {}, setAttribute() {} })
    };
    const context = {
        document, window: { shopThemes: themes }, setInterval, clearInterval, setTimeout, clearTimeout,
        personalConfig: { ...require('../module/tools/personalSettings').defaults,
            appearance: { theme: 'candy', themeOverrides: { candy: edit } }, scroll: {},
            useCustomColors: true, primaryColor: '#112233', backgroundColor: '#445566' },
        appearanceSignature: '', language: 'en', $: () => element
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/shop-appearance'), 'utf8'), context);
    const personal = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    vm.runInNewContext(personal.slice(personal.indexOf('function applyPersonalConfig()'), personal.indexOf('async function loadPersonalMessages(')), context);
    context.applyPersonalConfig();
    assert.equal(properties.get('--buttonYes'), '#112233');
    context.personalConfig.useCustomColors = false;
    context.applyPersonalConfig();
    assert.equal(properties.get('--buttonYes'), edit.positive);
});
