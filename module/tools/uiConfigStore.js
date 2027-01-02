const fs = require('fs');
const path = require('path');
const shopThemes = require('../../public/js/theme-presets');
const themeScenes = require('./themeScenes');

const configPath = path.join(__dirname, '../../config/ui-config.json');
const defaults = {
    theme: '',
    themeOverrides: {},
    themeScenes: {},
    userThemesHidden: [],
    qrLoginTitleHe: '',
    qrLoginTitleEn: '',
    qrLoginInvalidHe: '',
    qrLoginInvalidEn: '',
    shopText: {},
    backgroundMode: 'none',
    backgroundImage: '',
    backgroundImageOpacity: 0.08,
    backgroundOverlayColor: '',
    backgroundPattern: 'none',
    backgroundRandomEnabled: false,
    backgroundRandomAll: false,
    backgroundRandomIntervalMin: 10,
    backgroundRandomPool: [],
    backgroundFolderAllowList: [],
    forumAutoCloseSeconds: 90,
    loader: {},
    forumLook: {},
    nameInvite: {},
    productCards: {},
    productCardSets: {},
    userWindow: {},
    usageCoach: {},
    uiElements: {},
    gaming: {},
    power: {},
    scrollEnabled: true,
    scrollSpeed: 'medium',
    scrollTextColor: 'default',
    scrollTextColorCustom: '',
    scrollTextSizePx: 18,
    scrollTextWeight: '400',
    scrollTextSpacing: 0,
    scrollLocation: 'bottom',
    scrollDelayMs: 10,
    scrollOrderMode: 'random',
    scrollEffect: 'scroll',
    scrollDirection: 'right',
    scrollFadeMs: 1000,
    scrollHoldSec: 6,
    scrollGapMs: 300,
    scrollLongPxPerSec: 60,
    scrollLongStartSec: 1,
    scrollPriorityMode: 'all',
    scrollEventsEnabled: true,
    scrollEventEffect: 'bounce',
    scrollEventSeconds: 8,
    scrollBorder: {}
};

// A config with no theme, or one of the removed presets: its active look becomes all three
// themes, each with its own linked parts so that editing a copy leaves the others alone.
function migrate(config) {
    if (Object.hasOwn(shopThemes.presets, config.theme)) return config;
    const linkedSounds = config.themeScenes?.[config.theme]?.sounds;
    const parts = themeScenes.parts.filter(part => part !== 'sounds' || linkedSounds);
    const scene = themeScenes.link(config, config.theme, parts)[config.theme];
    const override = config.themeOverrides?.[config.theme];
    const forAll = value => Object.fromEntries(Object.keys(shopThemes.presets)
        .map(name => [name, JSON.parse(JSON.stringify(value))]));
    return { ...config, theme: 'main', themeScenes: forAll(scene),
        themeOverrides: override ? forAll(override) : {}, userThemesHidden: [] };
}

function readConfigFile() {
    try {
        if (!fs.existsSync(configPath)) {
            return migrate({ ...defaults });
        }
        const raw = fs.readFileSync(configPath, 'utf8');
        const parsed = JSON.parse(raw);
        return migrate({ ...defaults, ...parsed });
    } catch (error) {
        return migrate({ ...defaults });
    }
}

function writeConfigFile(config) {
    const payload = { ...defaults, ...config };
    fs.writeFileSync(configPath, JSON.stringify(payload, null, 2));
    return payload;
}

function getConfig() {
    return readConfigFile();
}

function setConfig(config) {
    return writeConfigFile(config);
}

module.exports = {
    getConfig,
    setConfig,
    migrate
};
