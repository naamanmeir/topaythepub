(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.shopThemes = factory();
}(typeof window === 'undefined' ? globalThis : window, function () {
    const presets = {
        'default':     { label: 'Default', colors: ['#f7f5ed', '#ffffff', '#25352e', '#26765e', '#216f5c', '#f6e4d7', '#dce8df'] },
        'aurora':      { label: 'Aurora', colors: ['#f6f3ea', '#fefcf7', '#0f2f2f', '#1b6f5a', '#1f8a70', '#c4532d', '#a8d1c5'] },
        'dark-night':  { label: 'Dark Night Disco', colors: ['#0b0f1a', '#162035', '#e6f6ff', '#00f5d4', '#00c2a8', '#ff5b6b', '#537b93'] },
        'earth-bound': { label: 'Earth Bound', colors: ['#ded2bf', '#f7efe2', '#3e2e1d', '#9b5a2d', '#7a6a43', '#c65a3d', '#b99f74'] },
        'forest-mist': { label: 'Forest Mist', colors: ['#eef3ea', '#fbfdf9', '#173021', '#2e7d57', '#3c8d67', '#b65c4a', '#b3d2bc'] },
        'midnight':    { label: 'Midnight', colors: ['#101421', '#20283c', '#f3f5ff', '#a7c7ff', '#a7c7ff', '#ef9eaa', '#53617a'], font: 'sans', fontScale: 1.1 },
        'sunshine':    { label: 'Sunshine', colors: ['#fff4c4', '#fffdf1', '#493414', '#a43e20', '#ffc846', '#f6aa9d', '#e5c76a'], font: 'rounded', fontScale: 1.1 },
        'ocean':       { label: 'Ocean', colors: ['#dceef0', '#f5ffff', '#163d4a', '#126a78', '#58b5bd', '#f2b5a4', '#a3cfd2'], font: 'sans' },
        'candy':       { label: 'Candy Pop', colors: ['#ffe2f2', '#fff8fd', '#4b1f53', '#a22b84', '#ef83c0', '#a9e3ed', '#db9ac9'], font: 'rounded', fontScale: 1.15, radius: 28 },
        'cosmic':      { label: 'Cosmic Circus', colors: ['#25104a', '#3e216a', '#fff4ff', '#ffdb69', '#61e5d3', '#ff87ad', '#a988d7'], font: 'rounded', fontScale: 1.1, radius: 24 }
    };
    const fields = ['background', 'surface', 'text', 'accent', 'positive', 'negative', 'border'];
    const colorFields = [...fields, 'positiveText', 'negativeText'];
    const fonts = {
        preset: '',
        sans: 'Arial, sans-serif',
        rounded: '"Trebuchet MS", Arial, sans-serif',
        serif: 'Georgia, serif',
        mono: '"Courier New", monospace'
    };
    const layoutNumbers = {
        searchHeight: [40, 180], searchTextSize: [14, 80], itemWidth: [110, 600],
        itemHeight: [80, 600], imageHeight: [40, 500], imageWidth: [10, 100], itemTextSize: [12, 36],
        buttonHeight: [44, 110], buttonTextSize: [14, 36], headerTextSize: [16, 48],
        scrollTextSize: [12, 48], suggestionTextSize: [12, 48]
    };
    // Added after layouts were already saved, so saved layouts may omit them.
    const optionalLayout = { suggestionTextSize: 0, imageMode: 'standard', imageFit: 'preset', inputColor: '', placeholderColor: '',
        userButtonColor: '', userButtonTextColor: '', loginBadgeColor: '', loginBadgeTextColor: '', touchEffect: 'forest' };
    // An empty colour keeps the theme's own.
    const layoutColors = ['scrollColor', 'inputColor', 'placeholderColor',
        'userButtonColor', 'userButtonTextColor', 'loginBadgeColor', 'loginBadgeTextColor'];
    const layoutFonts = ['searchFont', 'headerFont', 'scrollFont'];
    function layoutDefaults() {
        return { ...Object.fromEntries(Object.keys(layoutNumbers).map(key => [key, 0])),
            ...Object.fromEntries(layoutFonts.map(key => [key, 'preset'])), itemLayout: 'grid', scrollColor: '', ...optionalLayout };
    }
    function validLayout(layout) {
        const defaults = layoutDefaults();
        if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return false;
        const complete = { ...optionalLayout, ...layout };
        return Object.keys(complete).length === Object.keys(defaults).length &&
            Object.keys(defaults).every(key => Object.hasOwn(complete, key)) &&
            Object.entries(layoutNumbers).every(([key, [min, max]]) =>
                Number.isInteger(complete[key]) && (complete[key] === 0 || (complete[key] >= min && complete[key] <= max))) &&
            layoutFonts.every(key => Object.hasOwn(fonts, layout[key])) &&
            ['grid', 'full'].includes(complete.itemLayout) &&
            ['standard', 'background'].includes(complete.imageMode) &&
            ['preset', 'contain', 'cover'].includes(complete.imageFit) &&
            ['forest', 'off'].includes(complete.touchEffect) &&
            layoutColors.every(key => typeof complete[key] === 'string' && (complete[key] === '' || /^#[0-9a-f]{6}$/i.test(complete[key])));
    }
    function defaults(name) {
        const preset = presets[name] || presets.default;
        const values = {};
        fields.forEach((field, index) => { values[field] = preset.colors[index]; });
        const textFor = color => {
            const red = parseInt(color.slice(1, 3), 16);
            const green = parseInt(color.slice(3, 5), 16);
            const blue = parseInt(color.slice(5, 7), 16);
            return (red * 299 + green * 587 + blue * 114) / 1000 >= 145 ? '#17212b' : '#ffffff';
        };
        return { ...values, positiveText: textFor(values.positive), negativeText: textFor(values.negative),
            font: preset.font || 'preset', fontScale: preset.fontScale || 1, radius: preset.radius || 20, gap: 14,
            motion: 'normal' };
    }
    function validEdit(edit) {
        if (!edit || typeof edit !== 'object' || Array.isArray(edit)) return false;
        const keys = [...colorFields, 'font', 'fontScale', 'radius', 'gap'];
        if (Object.keys(edit).some(key => !keys.includes(key) && !['motion', 'layout'].includes(key)) ||
            keys.some(key => !Object.hasOwn(edit, key)) ||
            (edit.motion !== undefined && !['normal', 'off'].includes(edit.motion)) ||
            (edit.layout !== undefined && !validLayout(edit.layout))) return false;
        return colorFields.every(key => typeof edit[key] === 'string' && /^#[0-9a-f]{6}$/i.test(edit[key])) &&
            Object.hasOwn(fonts, edit.font) && typeof edit.fontScale === 'number' && edit.fontScale >= 0.85 && edit.fontScale <= 1.5 &&
            Number.isInteger(edit.radius) && edit.radius >= 0 && edit.radius <= 40 &&
            Number.isInteger(edit.gap) && edit.gap >= 4 && edit.gap <= 30;
    }
    // The border of the scrolling-messages bar; the `default` style leaves the theme's own.
    const borderDefaults = { style: 'default', sides: 'all', animation: 'none', color: '#f09e06', color2: '#2fa36b',
        width: 3, radius: 12, glow: 0, margin: 0, speed: 3 };
    const borderChoices = {
        style: ['default', 'none', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset', 'gradient'],
        sides: ['all', 'block', 'top', 'bottom', 'inline'],
        animation: ['none', 'pulse', 'blink', 'colors', 'run']
    };
    const borderNumbers = { width: [1, 20], radius: [0, 40], glow: [0, 40], margin: [0, 60], speed: [0.5, 10] };
    function validBorder(border) {
        if (!border || typeof border !== 'object' || Array.isArray(border)) return false;
        return Object.entries(border).every(([key, value]) => {
            if (Object.hasOwn(borderChoices, key)) return borderChoices[key].includes(value);
            if (Object.hasOwn(borderNumbers, key)) {
                return typeof value === 'number' && value >= borderNumbers[key][0] && value <= borderNumbers[key][1];
            }
            return ['color', 'color2'].includes(key) && /^#[0-9a-f]{6}$/i.test(value);
        });
    }
    function applyBorder(element, saved) {
        const border = { ...borderDefaults, ...(saved && validBorder(saved) ? saved : {}) };
        const custom = border.style !== 'default';
        element.classList.toggle('customBorder', custom);
        if (!custom) return;
        element.dataset.borderStyle = border.style;
        element.dataset.borderAnimation = border.style === 'none' ? 'none' : border.animation;
        const width = border.style === 'none' ? 0 : border.width;
        const px = used => (used ? width : 0) + 'px';
        const properties = {
            style: border.style === 'gradient' ? 'solid' : border.style,
            color: border.color, color2: border.color2,
            top: px(['all', 'block', 'top'].includes(border.sides)),
            bottom: px(['all', 'block', 'bottom'].includes(border.sides)),
            side: px(['all', 'inline'].includes(border.sides)),
            radius: border.radius + 'px', glow: border.glow + 'px', margin: border.margin + 'px',
            speed: border.speed + 's'
        };
        Object.entries(properties).forEach(([name, value]) => element.style.setProperty('--sb-' + name, value));
    }
    return { presets, fonts, defaults, validEdit, layoutNumbers, layoutFonts, layoutColors, layoutDefaults,
        borderDefaults, validBorder, applyBorder };
}));
