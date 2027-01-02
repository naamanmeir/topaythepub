(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.shopThemes = factory();
}(typeof window === 'undefined' ? globalThis : window, function () {
    // One look and two copies of it for the managers to reshape.
    const base = { colors: ['#fff4c4', '#fffdf1', '#493414', '#a43e20', '#ffc846', '#f6aa9d', '#e5c76a'], font: 'rounded', fontScale: 1.1 };
    const presets = {
        main: { ...base, label: 'Main' },
        copy1: { ...base, label: 'Copy 1' },
        copy2: { ...base, label: 'Copy 2' }
    };
    const fields = ['background', 'surface', 'text', 'accent', 'positive', 'negative', 'border'];
    const colorFields = [...fields, 'positiveText', 'negativeText'];
    const fonts = {
        preset: '',
        sans: 'Arial, sans-serif',
        rounded: '"Trebuchet MS", Arial, sans-serif',
        serif: 'Georgia, serif',
        mono: '"Courier New", monospace',
        suez: '"Suez One", serif',
        karantina: 'Karantina, sans-serif',
        fredoka: 'Fredoka, sans-serif',
        amatic: '"Amatic SC", cursive',
        secular: '"Secular One", sans-serif'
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
        const preset = presets[name] || presets.main;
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
    // The look and border of the scrolling-messages bar; the `default` border style keeps the look's own.
    const borderDefaults = { look: 'nice', icon: 'auto', fill: 'look', fillColor: '#fff8e1',
        style: 'default', sides: 'all', animation: 'none', color: '#f09e06', color2: '#2fa36b',
        width: 3, radius: 12, glow: 0, margin: 0, speed: 3 };
    const barIcons = { none: '', megaphone: '📣', beer: '🍻', leaf: '🌿', star: '⭐', party: '🎉', heart: '❤️', pin: '📌' };
    const lookIcons = { nice: 'megaphone', leaf: 'leaf', chalk: 'beer', candy: 'party', note: 'pin', plain: 'none' };
    const borderChoices = {
        look: Object.keys(lookIcons),
        icon: ['auto', ...Object.keys(barIcons)],
        fill: ['look', 'color'],
        style: ['default', 'none', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset', 'gradient'],
        sides: ['all', 'block', 'top', 'bottom', 'inline'],
        animation: ['none', 'pulse', 'blink', 'colors', 'run', 'heartbeat', 'rainbow', 'disco', 'nature', 'love', 'happy', 'ocean']
    };
    const borderNumbers = { width: [1, 20], radius: [0, 40], glow: [0, 40], margin: [0, 60], speed: [0.5, 10] };
    function validBorder(border) {
        if (!border || typeof border !== 'object' || Array.isArray(border)) return false;
        return Object.entries(border).every(([key, value]) => {
            if (Object.hasOwn(borderChoices, key)) return borderChoices[key].includes(value);
            if (Object.hasOwn(borderNumbers, key)) {
                return typeof value === 'number' && value >= borderNumbers[key][0] && value <= borderNumbers[key][1];
            }
            return ['color', 'color2', 'fillColor'].includes(key) && /^#[0-9a-f]{6}$/i.test(value);
        });
    }
    function applyBorder(element, saved) {
        const border = { ...borderDefaults, ...(saved && validBorder(saved) ? saved : {}) };
        const custom = border.style !== 'default';
        element.dataset.look = border.look;
        const icon = barIcons[border.icon === 'auto' ? lookIcons[border.look] : border.icon];
        if (icon) element.dataset.icon = icon;
        else delete element.dataset.icon;
        element.style.setProperty('--sb-fill', border.fill === 'color' ? border.fillColor : '');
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
