function applyUiConfig(config) {
    window.latestUiConfig = config || {};
    applyThemeSettings(config);
    const keepCurrentBackground = Boolean(
        config && config.backgroundRandomEnabled && !config.backgroundImage && window.currentBackgroundImage
    );
    window.shopUiConfig = {
        scrollEnabled: config.scrollEnabled !== false,
        scrollSpeed: config.scrollSpeed || 'medium',
        scrollTextColor: config.scrollTextColor || 'default',
        scrollTextColorCustom: config.scrollTextColorCustom || '',
        scrollTextSizePx: config.scrollTextSizePx,
        scrollTextWeight: config.scrollTextWeight,
        scrollTextSpacing: config.scrollTextSpacing,
        scrollOrderMode: config.scrollOrderMode || 'random',
        scrollLocation: config.scrollLocation || 'top',
        scrollDelayMs: config.scrollDelayMs,
        scrollEffect: config.scrollEffect,
        scrollDirection: config.scrollDirection,
        scrollFadeMs: config.scrollFadeMs,
        scrollHoldSec: config.scrollHoldSec,
        scrollGapMs: config.scrollGapMs,
        scrollPriorityMode: config.scrollPriorityMode,
        scrollEventsEnabled: config.scrollEventsEnabled,
        scrollEventEffect: config.scrollEventEffect,
        scrollEventSeconds: config.scrollEventSeconds,
        scrollBorder: config.scrollBorder,
        backgroundImage: config.backgroundImage || '',
        backgroundImageOpacity: normalizeOpacityValue(config.backgroundImageOpacity),
        backgroundOverlayColor: config.backgroundOverlayColor || '',
        backgroundPattern: config.backgroundPattern || 'none',
        backgroundRandomEnabled: Boolean(config.backgroundRandomEnabled),
        backgroundRandomIntervalMin: config.backgroundRandomIntervalMin,
        backgroundRandomPool: Array.isArray(config.backgroundRandomPool) ? config.backgroundRandomPool : [],
        backgroundFolderAllowList: Array.isArray(config.backgroundFolderAllowList) ? config.backgroundFolderAllowList : []
    };
    if (!keepCurrentBackground) {
        applyBackgroundImage(window.shopUiConfig.backgroundImage);
    }
    applyBackgroundImageOpacity(window.shopUiConfig.backgroundImageOpacity);
    applyBackgroundOverlayColor(window.shopUiConfig.backgroundOverlayColor);
    applyBackgroundPattern(window.shopUiConfig.backgroundPattern);
    startBackgroundRotation(window.shopUiConfig);
    if (typeof window.applyScrollConfig === 'function') {
        window.applyScrollConfig(window.shopUiConfig);
    }
}

function applyThemeSettings(config) {
    const name = config.theme || 'default';
    const preset = window.shopThemes.presets[name];
    const saved = config.themeOverrides && config.themeOverrides[name];
    const values = window.shopThemes.validEdit(saved) ? saved :
        (preset && preset.font ? window.shopThemes.defaults(name) : null);
    const style = document.body.style;
    document.body.dataset.shopMotion = values?.motion || 'normal';
    const properties = {
        '--bg01': 'background', '--bg02': 'surface', '--bg03': 'surface',
        '--text01': 'text', '--text02': 'text', '--text03': 'text',
        '--text04': 'accent', '--itemName': 'text', '--itemPrice': 'accent',
        '--border01': 'border', '--border02': 'border', '--border03': 'border',
        '--buttonYes': 'positive', '--buttonNo': 'negative',
        '--buttonBgYes': 'positive', '--buttonBgNo': 'negative',
        '--listItemOdd': 'surface', '--listItemEven': 'surface', '--listItemSelected': 'border'
    };
    Object.entries(properties).forEach(([property, key]) => {
        if (values) style.setProperty(property, values[key]);
        else style.removeProperty(property);
    });
    if (values) {
        style.setProperty('--shop-background', values.background);
        style.setProperty('--shop-font-scale', values.fontScale);
        style.setProperty('--shop-radius', values.radius + 'px');
        style.setProperty('--shop-gap', values.gap + 'px');
        style.setProperty('--shop-positive-text', values.positiveText);
        style.setProperty('--shop-negative-text', values.negativeText);
        if (window.shopThemes.fonts[values.font]) style.setProperty('--main-font', window.shopThemes.fonts[values.font]);
        else style.removeProperty('--main-font');
    } else {
        ['--shop-background', '--shop-font-scale', '--shop-radius', '--shop-gap', '--shop-positive-text', '--shop-negative-text', '--main-font']
            .forEach(property => style.removeProperty(property));
    }
    const layout = values?.layout || window.shopThemes.layoutDefaults();
    const numberProperties = {
        searchHeight: '--shop-search-height', searchTextSize: '--shop-search-size',
        itemHeight: '--shop-item-height', imageHeight: '--shop-image-height',
        itemTextSize: '--shop-item-size', buttonHeight: '--shop-button-height',
        buttonTextSize: '--shop-button-size', headerTextSize: '--shop-header-size',
        scrollTextSize: '--shop-scroll-size', suggestionTextSize: '--shop-suggestion-size'
    };
    Object.entries(numberProperties).forEach(([key, property]) => {
        if (!layout[key]) style.removeProperty(property);
        else if (key.endsWith('TextSize')) style.setProperty(property, `calc(${layout[key]}px * var(--user-text-scale, 1))`);
        else style.setProperty(property, layout[key] + 'px');
    });
    if (layout.imageWidth) style.setProperty('--shop-image-width', layout.imageWidth + '%');
    else style.removeProperty('--shop-image-width');
    const grid = layout.itemLayout === 'full' ? '1fr' : layout.itemWidth
        ? `repeat(auto-fill, minmax(min(100%, ${layout.itemWidth}px), 1fr))` : '';
    if (grid) style.setProperty('--shop-grid-columns', grid);
    else style.removeProperty('--shop-grid-columns');
    document.body.dataset.shopItems = layout.itemLayout;
    document.body.dataset.touchEffect = layout.touchEffect || 'forest';
    document.body.dataset.shopImage = layout.imageMode || 'standard';
    if (layout.imageFit && layout.imageFit !== 'preset') style.setProperty('--shop-image-fit', layout.imageFit);
    else style.removeProperty('--shop-image-fit');
    for (const [key, property] of [['searchFont', '--shop-search-font'], ['headerFont', '--shop-header-font'], ['scrollFont', '--shop-scroll-font']]) {
        if (window.shopThemes.fonts[layout[key]]) style.setProperty(property, window.shopThemes.fonts[layout[key]]);
        else style.removeProperty(property);
    }
    if (layout.scrollColor) style.setProperty('--shop-scroll-color', layout.scrollColor);
    else style.removeProperty('--shop-scroll-color');
    for (const [key, property] of [['userButtonColor', '--shop-user-bg'], ['userButtonTextColor', '--shop-user-text'],
        ['loginBadgeColor', '--shop-badge-bg'], ['loginBadgeTextColor', '--shop-badge-text']]) {
        if (layout[key]) style.setProperty(property, layout[key]);
        else style.removeProperty(property);
    }
    for (const [key, property, flag] of [['inputColor', '--shop-input-color', 'shopInputColor'],
        ['placeholderColor', '--shop-placeholder-color', 'shopPlaceholderColor']]) {
        if (layout[key]) {
            style.setProperty(property, layout[key]);
            document.body.dataset[flag] = 'custom';
        } else {
            style.removeProperty(property);
            delete document.body.dataset[flag];
        }
    }
}

function applyBackgroundImage(path) {
    const normalized = normalizeImagePath(path);
    if (!normalized) {
        document.body.style.removeProperty('--bg-image');
        window.currentBackgroundImage = '';
        return;
    }
    document.body.style.setProperty('--bg-image', `url('${normalized}')`);
    window.currentBackgroundImage = normalized;
}

function normalizeImagePath(path) {
    if (!path) {
        return '';
    }
    if (path.startsWith('http://') || path.startsWith('https://')) {
        return path;
    }
    return '/' + path.replace(/^\/+/, '').split('/')
        .map(part => encodeURIComponent(part).replace(/'/g, '%27')).join('/');
}

function normalizeOpacityValue(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
        return 0.08;
    }
    if (parsed < 0) {
        return 0;
    }
    if (parsed > 1) {
        return 1;
    }
    return parsed;
}

function applyBackgroundImageOpacity(value) {
    const normalized = normalizeOpacityValue(value);
    document.body.style.setProperty('--bg-image-opacity', normalized);
}

function applyBackgroundOverlayColor(value) {
    if (!value) {
        document.body.style.removeProperty('--bg-overlay-color');
        return;
    }
    document.body.style.setProperty('--bg-overlay-color', value);
}

function applyBackgroundPattern(patternKey) {
    const patterns = {
        none: { image: 'none', size: 'auto' },
        dots: {
            image: 'radial-gradient(rgba(255, 255, 255, 0.25) 1px, transparent 1px)',
            size: '14px 14px'
        },
        grid: {
            image: 'linear-gradient(rgba(255, 255, 255, 0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.18) 1px, transparent 1px)',
            size: '18px 18px'
        },
        diagonal: {
            image: 'repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.2) 0 2px, transparent 2px 8px)',
            size: 'auto'
        },
        waves: {
            image: 'repeating-radial-gradient(circle at 0 0, rgba(255, 255, 255, 0.18) 0 2px, transparent 2px 10px)',
            size: '20px 20px'
        }
    };
    const selected = patterns[patternKey] || patterns.none;
    document.body.style.setProperty('--bg-pattern', selected.image);
    document.body.style.setProperty('--bg-pattern-size', selected.size);
}

let backgroundRandomTimer = null;
let backgroundFadeTimeout = null;

function startBackgroundRotation(config) {
    if (backgroundRandomTimer) {
        clearInterval(backgroundRandomTimer);
        backgroundRandomTimer = null;
    }
    if (!config || !config.backgroundRandomEnabled) {
        return;
    }
    const pool = Array.isArray(config.backgroundRandomPool) ? config.backgroundRandomPool : [];
    if (!pool.length) {
        return;
    }
    const intervalMin = Number(config.backgroundRandomIntervalMin) || 10;
    const intervalMs = Math.max(1, intervalMin) * 60 * 1000;
    if (!window.currentBackgroundImage) {
        setRandomBackground(pool);
    }
    backgroundRandomTimer = setInterval(function () {
        setRandomBackground(pool);
    }, intervalMs);
}

function setRandomBackground(pool) {
    if (!pool.length) {
        return;
    }
    const next = pool[Math.floor(Math.random() * pool.length)];
    fadeToBackgroundImage(next);
}

function fadeToBackgroundImage(path) {
    const normalized = normalizeImagePath(path);
    const targetOpacity = normalizeOpacityValue(window.shopUiConfig && window.shopUiConfig.backgroundImageOpacity);
    if (backgroundFadeTimeout) {
        clearTimeout(backgroundFadeTimeout);
        backgroundFadeTimeout = null;
    }
    applyBackgroundImageOpacity(0);
    backgroundFadeTimeout = setTimeout(function () {
        if (!normalized) {
            document.body.style.removeProperty('--bg-image');
            window.currentBackgroundImage = '';
        } else {
            document.body.style.setProperty('--bg-image', `url('${normalized}')`);
            window.currentBackgroundImage = normalized;
        }
        applyBackgroundImageOpacity(targetOpacity);
    }, 700);
}

function applyTheme(theme) {
    const themeLink = document.getElementById("themeStylesheet");
    if (!themeLink) {
        return;
    }
    if (!theme || theme === 'default') {
        themeLink.setAttribute('href', '');
        document.body.dataset.theme = '';
        return;
    }
    const base = themeLink.dataset.themeBase || './css/themes/';
    const customPreset = window.shopThemes.presets[theme] && window.shopThemes.presets[theme].font;
    document.body.dataset.theme = theme;
    // Reloading the same stylesheet would flash the page unstyled.
    if (!customPreset && (themeLink.getAttribute?.('href') || '').startsWith(`${base}${theme}.css`)) return;
    themeLink.setAttribute('href', customPreset ? '' : `${base}${theme}.css?version=${new Date().getTime()}`);
}

function applyBackgroundMode(mode) {
    document.body.dataset.bgMode = mode || 'none';
}

