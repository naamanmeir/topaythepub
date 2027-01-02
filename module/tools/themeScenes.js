// A theme's linked parts: switching to the theme applies them, and saving them
// while the theme is active keeps the theme's copy up to date.
const shopThemes = require('../../public/js/theme-presets');

const configParts = {
    background: ['backgroundMode', 'backgroundImage', 'backgroundImageOpacity', 'backgroundOverlayColor',
        'backgroundPattern', 'backgroundRandomEnabled', 'backgroundRandomAll', 'backgroundRandomIntervalMin',
        'backgroundRandomPool', 'backgroundFolderAllowList'],
    header: ['touchAnimation'],
    forum: ['forumLook'],
    ticker: ['scrollEnabled', 'scrollSpeed', 'scrollTextColor', 'scrollTextColorCustom', 'scrollTextSizePx',
        'scrollTextWeight', 'scrollTextSpacing', 'scrollLocation', 'scrollDelayMs', 'scrollOrderMode',
        'scrollEffect', 'scrollDirection', 'scrollFadeMs', 'scrollHoldSec', 'scrollGapMs', 'scrollPriorityMode',
        'scrollLongPxPerSec', 'scrollLongStartSec',
        'scrollEventsEnabled', 'scrollEventEffect', 'scrollEventSeconds', 'scrollBorder'],
    loader: ['loader'],
    invite: ['nameInvite'],
    cards: ['productCards'],
    userWindow: ['userWindow'],
    coach: ['usageCoach'],
    elements: ['uiElements']
};
const parts = [...Object.keys(configParts), 'sounds'];

function capture(config, part, sounds) {
    if (part === 'sounds') return { ...sounds };
    return structuredClone(Object.fromEntries(configParts[part]
        .filter(key => config[key] !== undefined).map(key => [key, config[key]])));
}

// Returns the theme map with `wanted` parts linked; existing copies are kept unless `refresh`.
function link(config, theme, wanted, sounds, refresh = false) {
    const scenes = { ...config.themeScenes };
    const previous = scenes[theme] || {};
    const scene = Object.fromEntries(parts.filter(part => wanted.includes(part))
        .map(part => [part, !refresh && previous[part] ? previous[part] : capture(config, part, sounds)]));
    if (Object.keys(scene).length) scenes[theme] = scene;
    else delete scenes[theme];
    return scenes;
}

// The config keys a theme brings with it.
function patch(scene) {
    return structuredClone(Object.assign({}, ...Object.keys(configParts).map(part => scene?.[part])));
}

// Copies the live settings into the active theme's linked parts.
function sync(config, sounds) {
    const scene = config.themeScenes?.[config.theme];
    if (!scene) return config;
    const linked = Object.keys(scene).filter(part => part !== 'sounds' || sounds);
    const updated = Object.fromEntries(linked.map(part => [part, capture(config, part, sounds)]));
    return { ...config, themeScenes: { ...config.themeScenes, [config.theme]: { ...scene, ...updated } } };
}

// The config as one visitor sees it: their chosen theme, unless the managers no longer offer it.
function forUser(config, choice) {
    const offered = Object.hasOwn(shopThemes.presets, choice || '') && !config.userThemesHidden?.includes(choice);
    const userTheme = offered ? choice : '';
    const own = userTheme && userTheme !== config.theme
        ? { ...patch(config.themeScenes?.[userTheme]), theme: userTheme } : {};
    return { ...config, ...own, userTheme, pubTheme: config.theme };
}

// Library paths are relative to public/img, without the "img/" prefix.
function images(scenes) {
    return Object.values(scenes || {}).flatMap(scene => [
        scene.background?.backgroundImage, ...(scene.background?.backgroundRandomPool || []),
        scene.loader?.loader?.image && 'img/' + scene.loader.loader.image
    ]).filter(Boolean);
}

// `map` receives a relative path and returns its new path, or '' when the image is removed.
function mapImages(scenes, map) {
    const result = structuredClone(scenes || {});
    const prefixed = value => {
        const match = typeof value === 'string' && /^(\/?img\/)(.+)$/.exec(value);
        if (!match) return value;
        const next = map(match[2]);
        return next && match[1] + next;
    };
    for (const scene of Object.values(result)) {
        const background = scene.background;
        if (background) {
            if (background.backgroundImage) background.backgroundImage = prefixed(background.backgroundImage);
            if (background.backgroundRandomPool) {
                background.backgroundRandomPool = background.backgroundRandomPool.map(prefixed).filter(Boolean);
            }
        }
        const loader = scene.loader?.loader;
        if (loader?.image) loader.image = map(loader.image);
    }
    return result;
}

module.exports = { parts, configParts, link, patch, sync, forUser, images, mapImages };
