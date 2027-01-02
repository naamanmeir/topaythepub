// Design page settings for the header animations.
(function () {
    const panel = document.getElementById('touchAnimationPanel');
    if (!panel) return;
    const field = id => document.getElementById(id);
    const nagFields = window.touchNag.fields;
    const nagGroups = [
        ['הופעה ותזמון', ['nag', 'nagText', 'nagFingers', 'nagSeconds', 'nagShow', 'nagCatch', 'nagPause', 'nagMix', 'nagPlace']],
        ['מראה ההודעה', []],
        ['תנועה ואפקטים', ['nagEnter', 'nagSpin', 'nagLoop', 'nagSpeed', 'nagPower', 'nagWords', 'nagExit', 'nagScreen']],
        ['אימוג׳ים ואנימציות', ['nagEmojiSet', 'nagEmojis', 'nagEmojiCount', 'nagEmojiMove', 'nagBursts', 'nagBurstCount']],
        ['צליל ורטט', ['nagSound', 'nagVibrate']],
        ['התכווצות', ['nagShrink', 'nagShrinkSize', 'nagShrinkFade']],
        ['משחק במגע', []],
        ['שלבי הסיבוב', []]
    ].map(([name, keys]) => {
        const section = document.createElement('details');
        section.className = 'backgroundPanel';
        const summary = document.createElement('summary');
        summary.textContent = name;
        const controls = document.createElement('div');
        controls.className = 'backgroundFields';
        section.append(summary, controls);
        return { name, keys, section, controls };
    });
    // The message's controls are built from its own list of settings.
    nagFields.forEach(spec => {
        const label = document.createElement('label');
        label.className = spec.type === 'range' ? 'rangeGroup' : 'backgroundField';
        const title = document.createElement('span');
        title.textContent = spec.label;
        const control = document.createElement(spec.type === 'select' ? 'select'
            : spec.type === 'text' && spec.rows > 1 ? 'textarea' : 'input');
        control.id = 'touch-' + spec.key;
        if (spec.type === 'select') {
            control.className = 'select';
            const extra = spec.key === 'nagBursts' ? [...panel.querySelectorAll('[data-touch-style]')]
                .map(box => [box.value, box.parentElement.textContent.trim()]) : [];
            control.append(...[...spec.options, ...extra].map(([value, text]) => new Option(text, value)));
        } else if (spec.type === 'text') {
            control.className = 'textbox';
            control.maxLength = spec.length;
            control.dir = 'auto';
            if (spec.rows > 1) control.rows = spec.rows;
        } else {
            if (spec.type === 'range') Object.assign(control, { min: spec.min, max: spec.max, step: spec.step });
            control.type = spec.type;
        }
        label.append(title, control);
        if (spec.type === 'range') {
            const value = document.createElement('span');
            value.className = 'rangeValue';
            label.append(value);
        }
        const name = spec.group ? spec.group === 'משחק במגע' ? 'משחק במגע' : 'שלבי הסיבוב'
            : nagGroups.find(group => group.keys.includes(spec.key))?.name || 'מראה ההודעה';
        nagGroups.find(group => group.name === name).controls.append(label);
    });
    field('touchNagFields').replaceChildren(...nagGroups.map(group => group.section));
    const boxes = [...panel.querySelectorAll('[data-touch-style]')];
    const ranges = ['fadeIn', 'duration', 'fadeOut', 'pressTime', 'spring', 'springTime', 'react', 'dragGap', 'dragLife',
        'dragSpeed', 'dragReach', 'followCount', 'followLag', 'dragSize', 'dragScatter', 'maxFingers', 'multiBoost',
        ...nagFields.filter(spec => spec.type === 'range').map(spec => spec.key)];
    const choices = ['dragMode', 'dragStyle', 'dragMotion', 'releaseAt', 'multiStyle',
        ...nagFields.filter(spec => spec.type === 'select').map(spec => spec.key)];
    const texts = nagFields.filter(spec => spec.type === 'text' || spec.type === 'color').map(spec => spec.key);
    // Fields that only matter for one drag mode, or for any dragging at all.
    const dragFields = { trail: ['dragGap', 'dragLife', 'dragSpeed', 'dragMotion'], follow: ['followCount', 'followLag'],
        any: ['dragStyle', 'dragSize', 'dragScatter', 'releaseAt', 'dragReach'] };
    const log = field('touchLog');
    let loaded = false;

    const read = () => ({
        off: boxes.filter(box => !box.checked).map(box => box.value),
        spread: field('touchSpread').value,
        ...Object.fromEntries([...choices, ...texts].map(key => [key, field('touch-' + key).value])),
        ...Object.fromEntries(ranges.map(key => [key, Number(field('touch-' + key).value)]))
    });

    function showValues() {
        ranges.forEach(key => { field('touch-' + key).nextElementSibling.textContent = field('touch-' + key).value; });
        const mode = field('touch-dragMode').value;
        panel.querySelectorAll('[data-drag]').forEach(group => {
            const key = group.dataset.drag;
            const used = key === 'dragMode' || (mode !== 'off' &&
                (dragFields.any.includes(key) || dragFields[mode]?.includes(key)));
            group.style.display = used ? '' : 'none';
        });
        const single = field('touch-maxFingers').value === '1';
        panel.querySelectorAll('[data-multi]').forEach(group => { group.style.display = single ? 'none' : ''; });
    }

    function fill(settings) {
        boxes.forEach(box => { box.checked = !settings.off.includes(box.value); });
        field('touchSpread').value = settings.spread;
        [...choices, ...texts, ...ranges].forEach(key => { field('touch-' + key).value = settings[key]; });
        showValues();
    }

    // Marks the preset the form currently matches, if any.
    function markPreset() {
        const current = read();
        const same = (a, b) => Array.isArray(a) ? a.length === b.length && a.every(item => b.includes(item)) : a === b;
        window.headerBloom.presets.forEach((preset, index) => {
            const match = Object.entries(current).every(([key, value]) => same(value, preset.settings[key]));
            field('touchPresets').children[index]?.setAttribute('aria-pressed', String(match));
        });
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            fill({ ...window.headerBloom.defaults, ...(await response.json()).touchAnimation });
            markPreset();
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load animation settings:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        // Saving before the current settings arrive would overwrite them with blank fields.
        if (!loaded) return false;
        const settings = read();
        if (settings.off.length === boxes.length) {
            log.textContent = 'בחרו לפחות אנימציה אחת';
            return false;
        }
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ touchAnimation: settings })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר';
            return response.json();
        } catch (error) {
            console.error('Unable to save animation settings:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
            return false;
        }
    }

    // Saves, and makes the active theme bring these animations whenever it is switched on.
    async function saveWithTheme() {
        const config = await save();
        if (!config) return;
        try {
            log.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'header')}"`;
        } catch (error) {
            console.error('Unable to add animations to the theme:', error);
            log.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    field('touchPresets').replaceChildren(...window.headerBloom.presets.map(preset => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = preset.label;
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
            if (!loaded) return;
            fill(preset.settings);
            markPreset();
            log.textContent = 'נסו עם "ניסיון" ושמרו';
        });
        return button;
    }));
    panel.addEventListener('input', markPreset);
    field('touchSaveTheme').addEventListener('click', saveWithTheme);

    ranges.forEach(key => field('touch-' + key).addEventListener('input', showValues));
    field('touch-dragMode').addEventListener('change', showValues);
    // Pressing and dragging from ניסיון works like the header; a keyboard click gives a medium one.
    const pad = field('touchTry');
    pad.bloomSettings = read;
    pad.style.touchAction = 'none';
    pad.addEventListener('click', event => {
        if (event.detail) return;
        const box = pad.getBoundingClientRect();
        window.headerBloom.play(box.left + box.width / 2, box.top, read());
    });
    field('touchSave').addEventListener('click', save);
    // A custom colour only counts once the colour choice is "custom".
    ['nagBg', 'nagInk', 'nagEdge'].forEach(key => field('touch-' + key).addEventListener('input', () => {
        field('touch-nagColors').value = 'custom';
    }));
    // The preview has no held finger, so its levels can be played through with one hand.
    const tryNag = () => window.touchNag.show(read(), {
        held: () => true,
        closable: true,
        bloom: (style, x, y) => {
            const settings = read();
            const off = boxes.some(box => box.value === style)
                ? boxes.map(box => box.value).filter(value => value !== style) : settings.off;
            window.headerBloom.play(x, y, { ...settings, off, spread: 'near' }, 1);
        }
    });
    field('touchNagTry').addEventListener('click', tryNag);
    // Shuffles only the look; who sees the message, when and what it says stay as they are.
    field('touchNagRandom').addEventListener('click', () => {
        if (!loaded) return;
        const keep = ['nag', 'nagMix', 'nagText', 'nagFingers', 'nagSeconds', 'nagShow', 'nagCatch', 'nagPause', 'nagEmojis', 'nagSound', 'nagVibrate'];
        nagFields.filter(spec => !spec.group && !keep.includes(spec.key)).forEach(spec => {
            const control = field('touch-' + spec.key);
            if (spec.type === 'select') {
                control.selectedIndex = Math.floor(Math.random() * control.options.length);
            } else if (spec.type === 'range') {
                control.value = spec.min + Math.random() * (spec.max - spec.min);
            } else if (spec.type === 'color') {
                control.value = '#' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0');
            }
        });
        showValues();
        markPreset();
        tryNag();
        log.textContent = 'אהבתם? שמרו';
    });
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    window.reloadTouchSettings = () => { if (loaded) load(); };
}());
