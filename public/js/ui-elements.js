// The elements pack: icons, decorations, colour tone, scrollbar and guide sign, all replaced at once.
(function (root) {
    'use strict';

    const slots = ['order', 'cancel', 'yes', 'no', 'title', 'cornerA', 'cornerB'];
    const menu = ['style', 'about', 'install', 'full', 'css', 'refresh', 'manage', 'logout'];
    const emojiMenu = { style: '🖌️', about: '📜', install: '📲', full: '🖥️', css: '🎨', refresh: '🔄', manage: '⚙️', logout: '🚪' };

    // A missing icon leaves what the page draws by itself; an empty one removes it.
    const packs = {
        simple: { label: 'פשוט ובהיר', tone: 'soft', decorations: false, scrollbar: 'soft', coach: 'soft', sparks: '',
            icons: { order: '', cancel: '', yes: '', no: '', title: '', cornerA: '', cornerB: '' },
            menu: Object.fromEntries(menu.map(key => [key, ''])) },
        nature: { label: '🌿 טבע', tone: 'vivid', decorations: true, scrollbar: 'vine', coach: 'leaf',
            icons: { order: '🧺', cancel: '🍂', yes: '🍻', no: '↩️', title: '🧺' },
            menu: emojiMenu },
        pub: { label: '🍺 פאב', tone: 'vivid', decorations: true, scrollbar: 'rope', coach: 'wood', sparks: '🍺🥨🍻🍟🎯',
            icons: { order: '🍺', cancel: '✖️', yes: '🍻', no: '↩️', title: '🍻', cornerA: '🍺', cornerB: '🥨' },
            menu: emojiMenu },
        flowers: { label: '🌸 פרחים', tone: 'soft', decorations: true, scrollbar: 'pill', coach: 'bubble', sparks: '🌷🌼🌸🌻',
            icons: { order: '🌷', cancel: '🍃', yes: '🌸', no: '↩️', title: '🌷', cornerA: '🌷', cornerB: '🌼' },
            menu: emojiMenu }
    };
    const borderPresets = {
        none: { label: 'ללא', borderEffect: 'none', borderColor: '#55aa77', borderWidth: '2', borderSpeed: '4', borderDirection: 'normal' },
        firefly: { label: 'גחלילית', borderEffect: 'orbit', borderColor: '#ffd45c', borderWidth: '2', borderSpeed: '4', borderDirection: 'normal' },
        ocean: { label: 'גלי ים', borderEffect: 'orbit', borderColor: '#36b9ed', borderWidth: '3', borderSpeed: '6', borderDirection: 'reverse' },
        forest: { label: 'יער חי', borderEffect: 'breathe', borderColor: '#55aa77', borderWidth: '2', borderSpeed: '5', borderDirection: 'normal' },
        heartbeat: { label: 'דופק', borderEffect: 'heartbeat', borderColor: '#ed5b83', borderWidth: '3', borderSpeed: '2', borderDirection: 'normal' },
        rainbow: { label: 'קשת', borderEffect: 'rainbow', borderColor: '#a46bed', borderWidth: '3', borderSpeed: '5', borderDirection: 'normal' },
        disco: { label: 'דיסקו', borderEffect: 'rainbow', borderColor: '#ed5b83', borderWidth: '4', borderSpeed: '2', borderDirection: 'reverse' },
        candle: { label: 'נר', borderEffect: 'flicker', borderColor: '#ffd45c', borderWidth: '2', borderSpeed: '3', borderDirection: 'normal' },
        moon: { label: 'אור ירח', borderEffect: 'breathe', borderColor: '#a46bed', borderWidth: '1', borderSpeed: '8', borderDirection: 'normal' },
        comet: { label: 'שביט', borderEffect: 'orbit', borderColor: '#ed5b83', borderWidth: '4', borderSpeed: '2', borderDirection: 'normal' }
    };
    const defaults = { pack: 'simple', tone: 'auto', decorations: 'auto', menuIcons: 'auto',
        ...Object.fromEntries(Object.entries(borderPresets.none).filter(([key]) => key !== 'label')),
        ...Object.fromEntries(slots.map(key => [key, ''])) };
    const choices = {
        pack: Object.entries(packs).map(([key, pack]) => [key, pack.label]),
        tone: [['auto', 'לפי החבילה'], ['soft', 'בהיר ועדין'], ['vivid', 'צבעוני']],
        decorations: [['auto', 'לפי החבילה'], ['on', 'עם קישוטים'], ['off', 'בלי קישוטים']],
        menuIcons: [['auto', 'לפי החבילה'], ['on', 'עם סמלים'], ['off', 'בלי סמלים']],
        borderEffect: [['none', 'ללא'], ['orbit', 'אור מסתובב'], ['breathe', 'נשימה'], ['heartbeat', 'דופק'], ['rainbow', 'צבעים'], ['flicker', 'ריצוד']],
        borderColor: [['#55aa77', 'ירוק'], ['#ffd45c', 'זהב'], ['#36b9ed', 'כחול'], ['#ed5b83', 'ורוד'], ['#a46bed', 'סגול'], ['#ffffff', 'לבן']],
        borderWidth: [['1', 'עדין'], ['2', 'רגיל'], ['3', 'בולט'], ['4', 'עבה']],
        borderSpeed: [['2', 'מהיר'], ['3', 'זריז'], ['4', 'רגיל'], ['5', 'רגוע'], ['6', 'איטי'], ['8', 'איטי מאוד']],
        borderDirection: [['normal', 'קדימה'], ['reverse', 'אחורה']]
    };

    function borderSettings(saved = {}) {
        return Object.fromEntries(Object.keys(borderPresets.none).filter(key => key !== 'label').map(key =>
            [key, choices[key].some(([value]) => value === saved[key]) ? saved[key] : defaults[key]]));
    }

    function applyBorder(target, saved) {
        const settings = borderSettings(saved);
        target.dataset.borderEffect = settings.borderEffect;
        target.style.setProperty('--ui-border-color', settings.borderColor);
        target.style.setProperty('--ui-border-width', settings.borderWidth + 'px');
        target.style.setProperty('--ui-border-speed', settings.borderSpeed + 's');
        target.style.setProperty('--ui-border-direction', settings.borderDirection);
        return settings;
    }

    // `none` turns an icon off; an empty field means "as in the pack".
    function resolve(saved) {
        const own = { ...defaults, ...saved };
        const pack = packs[own.pack] || packs[defaults.pack];
        const icons = { ...pack.icons };
        slots.forEach(key => {
            const value = String(own[key] || '').trim();
            if (value) icons[key] = value === '-' ? '' : value;
        });
        const decorations = own.decorations === 'auto' ? pack.decorations : own.decorations === 'on';
        return {
            pack: own.pack, icons, decorations,
            tone: own.tone === 'auto' ? pack.tone : own.tone,
            menu: own.menuIcons === 'auto' ? pack.menu : own.menuIcons === 'on' ? emojiMenu
                : Object.fromEntries(menu.map(key => [key, ''])),
            scrollbar: pack.scrollbar, coach: pack.coach, sparks: pack.sparks
        };
    }

    const css = value => value ? JSON.stringify(value) : 'none';

    function apply(target, saved) {
        const look = resolve(saved);
        Object.assign(target.dataset, { uiPack: look.pack, uiTone: look.tone, uiDecor: look.decorations ? 'on' : 'off' });
        applyBorder(target, saved);
        const set = (name, value) => value === undefined
            ? target.style.removeProperty(name) : target.style.setProperty(name, css(value));
        slots.forEach(key => set('--ui-' + key.replace(/[A-Z]/, letter => '-' + letter.toLowerCase()), look.icons[key]));
        menu.forEach(key => set('--ui-menu-' + key, look.menu[key]));
        api.current = look;
        return look;
    }

    const api = { packs, slots, defaults, choices, borderPresets, borderSettings, applyBorder, resolve, apply, current: null };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.uiElements = api;
}(typeof window === 'undefined' ? {} : window));
