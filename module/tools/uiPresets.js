// Named presets of design settings. Values are always captured from the live settings;
// clients only choose names and groups.
const crypto = require('node:crypto');
const fs = require('fs');
const path = require('path');
const shopThemes = require('../../public/js/theme-presets');
const themeScenes = require('./themeScenes');

const maxPresets = 60;
const group = (id, label, hint, keys = themeScenes.configParts[id]) => ({ id, label, hint, keys });
const qrTexts = ['Title', 'Invalid', 'Paused', 'Closed', 'Full', 'Busy', 'Failed', 'Offline']
    .flatMap(name => [`qrLogin${name}He`, `qrLogin${name}En`]);

// Sorted by the management page each setting is edited on. Keys are config keys unless
// the group has its own `source`.
const pages = [
    { id: 'shopTheme', label: 'עיצוב חנות', groups: [
        group('look', 'צבעים, גופנים ופריסה', 'הערכה הפעילה והעריכות שלה', []),
        group('themes', 'שלוש ערכות התצוגה', 'כל הערכות, מה שמקושר אליהן ומה זמין למשתמשים',
            ['themeOverrides', 'themeScenes', 'userThemesHidden']),
        group('background', 'רקע', 'תמונה, תבנית, שכבת צבע ורקע אקראי'),
        group('header', 'אנימציית כותרת', 'האנימציה והתגובה למגע'),
        group('forum', 'מראה הפורום', 'עיצוב הפורום וזמן סגירה אוטומטית', ['forumLook', 'forumAutoCloseSeconds']),
        group('loader', 'מסך טעינה', 'סצנה, תמונה, תנועה ומהירות'),
        group('invite', 'שדה השם החי', 'אפקט, בועה, אייקון וצבע'),
        group('cards', 'כרטיסי מוצרים', 'העיצוב הנוכחי והעיצובים השמורים', ['productCards', 'productCardSets']),
        group('userWindow', 'חלון המשתמש', 'מראה ותוכן החלון'),
        group('coach', 'הדרכה למשתמש', 'טיפים, מראה והנפשה'),
        group('elements', 'סמלים ועיצוב', 'סמלים, קישוטים וכפתורים'),
        group('text', 'טקסטים בחנות', 'הטקסטים בשדה השם ובהזמנה', ['shopText']),
        group('games', 'משחקים', 'המשחק והגדרותיו', ['gaming']),
        group('power', 'חיסכון בחשמל', 'מצב וזמן המתנה', ['power']),
        { ...group('sounds', 'צלילים', 'הצליל של כל אירוע', []), source: 'sounds' }
    ] },
    { id: 'messages', label: 'הודעות', groups: [
        group('ticker', 'הודעות רצות', 'תצוגה, תנועה, צבעים ומסגרת')
    ] },
    { id: 'qrLogin', label: 'כניסה בקוד QR', groups: [
        group('qrText', 'טקסטים בדף הכניסה', 'הכותרת וההודעות שרואים אחרי סריקה', qrTexts)
    ] },
    { id: 'personalSettings', label: 'אפליקציה אישית', groups: [
        { ...group('personalColors', 'צבעים אישיים', 'צבע ראשי וצבע רקע',
            ['useCustomColors', 'primaryColor', 'backgroundColor']), source: 'personal' },
        { ...group('personalText', 'טקסטים', 'ברכות, כותרות והודעה קבועה',
            ['welcomeHeadingHe', 'welcomeHeadingEn', 'welcomeTitleHe', 'welcomeTitleEn',
                'welcomeHe', 'welcomeEn', 'announcementHe', 'announcementEn']), source: 'personal' }
    ] }
];
const groups = new Map(pages.flatMap(page => page.groups).map(item => [item.id, item]));

const validGroups = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= groups.size &&
    ids.every(id => groups.has(id)) && new Set(ids).size === ids.length;
const validName = name => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 60 &&
    !/[\u0000-\u001f\u007f]/.test(name);
const usesSource = (ids, source) => ids.some(id => groups.get(id).source === source);

const pick = (object, keys) => structuredClone(Object.fromEntries(keys
    .filter(key => object?.[key] !== undefined).map(key => [key, object[key]])));

function capture(ids, { config, sounds, personal }) {
    return Object.fromEntries(ids.map(id => {
        const { source, keys } = groups.get(id);
        if (id === 'look') {
            return [id, structuredClone({ theme: config.theme, override: config.themeOverrides?.[config.theme] || null })];
        }
        if (source === 'sounds') return [id, structuredClone(sounds)];
        return [id, pick(source === 'personal' ? personal : config, keys)];
    }));
}

// The settings that loading `ids` from `values` leads to. `sounds` and `personal` are
// null when they stay as they are.
function apply(values, ids, { config, personal }) {
    const chosen = ids.filter(id => values[id]);
    let next = structuredClone(config);
    if (chosen.includes('themes')) Object.assign(next, pick(values.themes, groups.get('themes').keys));
    if (chosen.includes('look') && Object.hasOwn(shopThemes.presets, values.look.theme)) {
        const { theme, override } = values.look;
        const overrides = { ...next.themeOverrides };
        if (override && shopThemes.validEdit(override)) overrides[theme] = structuredClone(override);
        else delete overrides[theme];
        next = { ...next, theme, themeOverrides: overrides };
    }
    // A switched or replaced theme brings its linked parts; chosen groups then win over them.
    const bringsScene = chosen.includes('themes') || next.theme !== config.theme;
    const scene = next.themeScenes?.[next.theme];
    if (bringsScene) Object.assign(next, themeScenes.patch(scene));
    for (const id of chosen) {
        const { source, keys } = groups.get(id);
        if (!source && id !== 'themes' && id !== 'look') Object.assign(next, pick(values[id], keys));
    }
    const sounds = structuredClone((chosen.includes('sounds') ? values.sounds : bringsScene && scene?.sounds) || null);
    const personalValues = chosen.filter(id => groups.get(id).source === 'personal')
        .map(id => pick(values[id], groups.get(id).keys));
    return {
        config: next,
        sounds,
        personal: personalValues.length ? Object.assign({ ...personal }, ...personalValues) : null
    };
}

const presetImages = values => [
    ...themeScenes.images({ preset: values }),
    ...themeScenes.images(values.themes?.themeScenes)
];

function mapPresetImages(values, map) {
    const result = themeScenes.mapImages({ preset: values }, map).preset;
    if (result.themes?.themeScenes) result.themes.themeScenes = themeScenes.mapImages(result.themes.themeScenes, map);
    return result;
}

function createStore(file = path.join(__dirname, '../../config/ui-presets.json')) {
    // Only a missing file means "no presets": a damaged one must not be overwritten.
    function list() {
        try {
            const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!Array.isArray(saved.presets)) throw new Error('Invalid presets file');
            return saved.presets;
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw error;
        }
    }

    function write(presets) {
        fs.writeFileSync(file + '.tmp', JSON.stringify({ presets }, null, 2));
        fs.renameSync(file + '.tmp', file);
    }

    return {
        list,
        get: id => list().find(preset => preset.id === id),
        nameTaken: (name, except) => list().some(preset => preset.id !== except && preset.name === name.trim()),
        create(name, values) {
            const presets = list();
            if (presets.length >= maxPresets) return null;
            const now = new Date().toISOString();
            const preset = { id: crypto.randomUUID(), name: name.trim(), createdAt: now, updatedAt: now, values };
            write([preset, ...presets]);
            return preset;
        },
        update(id, changes) {
            write(list().map(preset => preset.id === id
                ? { ...preset, ...changes, updatedAt: new Date().toISOString() } : preset));
        },
        remove(id) {
            write(list().filter(preset => preset.id !== id));
        },
        images: () => list().flatMap(preset => presetImages(preset.values)),
        // Returns an undo function, or null when no preset used a changed image.
        mapImages(map) {
            const before = list();
            const after = before.map(preset => ({ ...preset, values: mapPresetImages(preset.values, map) }));
            if (JSON.stringify(before) === JSON.stringify(after)) return null;
            write(after);
            return () => write(before);
        }
    };
}

module.exports = { pages, maxPresets, validGroups, validName, usesSource, capture, apply, createStore, ...createStore() };
