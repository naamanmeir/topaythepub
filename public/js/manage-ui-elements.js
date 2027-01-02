// The design page's picker for the elements pack, with a small sample of what it brings.
(function () {
    const panel = document.getElementById('uiElementsPanel');
    if (!panel) return;
    const { defaults, choices, resolve } = window.uiElements;
    const log = document.getElementById('uiElementsLog');
    const preview = document.getElementById('uiElementsPreview');
    const fields = Array.from(panel.querySelectorAll('[data-element]'));
    let loaded = false;

    fields.filter(field => field.tagName === 'SELECT').forEach(field => {
        field.append(...choices[field.dataset.element].map(([value, text]) => new Option(text, value)));
    });

    const read = () => Object.fromEntries(fields.map(field => [field.dataset.element, field.value]));

    function show() {
        const look = resolve(read());
        // The other previews on the page follow the pack that is chosen here.
        window.uiElements.current = look;
        preview.dataset.uiTone = look.tone;
        const chip = (icon, text) => {
            const node = document.createElement('span');
            node.className = 'elementsChip';
            node.textContent = [icon, text].filter(Boolean).join(' ');
            return node;
        };
        preview.replaceChildren(chip(look.icons.order, 'הזמנה'), chip(look.icons.cancel, 'ביטול'),
            chip(look.icons.yes, 'אישור'), chip(look.menu.refresh, 'רענון'),
            chip(look.decorations ? '🌿' : '', look.decorations ? 'עם קישוטים' : 'בלי קישוטים'));
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const saved = { ...defaults, ...(await response.json()).uiElements };
            fields.forEach(field => { field.value = saved[field.dataset.element]; });
            show();
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load the elements pack:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return false;
        try {
            const current = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!current.ok) throw new Error('HTTP ' + current.status);
            const saved = (await current.json()).uiElements || {};
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ uiElements: { ...saved, ...read() } })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר ומוצג בחנות';
            return response.json();
        } catch (error) {
            console.error('Unable to save the elements pack:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
            return false;
        }
    }

    async function saveWithTheme() {
        const config = await save();
        if (!config) return;
        try {
            log.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'elements')}"`;
        } catch (error) {
            console.error('Unable to add the elements pack to the theme:', error);
            log.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    panel.addEventListener('input', show);
    document.getElementById('uiElementsSave').addEventListener('click', save);
    document.getElementById('uiElementsSaveTheme').addEventListener('click', saveWithTheme);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    load();

    const borderPanel = document.createElement('details');
    borderPanel.className = 'editorSection staff-section';
    borderPanel.id = 'borderAnimationPanel';
    const summary = document.createElement('summary');
    summary.textContent = 'מסגרות';
    const borderPreview = document.createElement('div');
    borderPreview.className = 'elementsPreview borderPreview';
    ['מוצר', 'כפתור', 'חלון'].forEach(text => {
        const sample = document.createElement('span');
        sample.className = 'elementsChip borderSample';
        sample.textContent = text;
        borderPreview.append(sample);
    });
    const controls = document.createElement('div');
    controls.className = 'backgroundFields';
    const borderFields = {};
    function select(key, title, options) {
        const label = document.createElement('label');
        label.className = 'backgroundField';
        const caption = document.createElement('span');
        caption.textContent = title;
        const field = document.createElement('select');
        field.className = 'select';
        field.append(...options.map(([value, text]) => new Option(text, value)));
        label.append(caption, field);
        controls.append(label);
        borderFields[key] = field;
    }
    select('preset', 'עיצוב מוכן', [['custom', 'מותאם אישית'],
        ...Object.entries(window.uiElements.borderPresets).map(([key, value]) => [key, value.label])]);
    [['borderEffect', 'תנועה'], ['borderColor', 'צבע'], ['borderWidth', 'עובי'],
        ['borderSpeed', 'מהירות'], ['borderDirection', 'כיוון']].forEach(([key, title]) => select(key, title, choices[key]));
    const borderActions = document.createElement('div');
    borderActions.className = 'backgroundSave';
    const borderSave = document.createElement('button');
    borderSave.type = 'button';
    borderSave.className = 'green';
    borderSave.textContent = 'שמירה';
    const borderTheme = document.createElement('button');
    borderTheme.type = 'button';
    borderTheme.textContent = 'שמירה עם הערכה הפעילה';
    const borderLog = document.createElement('span');
    borderLog.setAttribute('role', 'status');
    borderLog.setAttribute('aria-live', 'polite');
    borderActions.append(borderSave, borderTheme, borderLog);
    borderPanel.append(summary, borderPreview, controls, borderActions);
    panel.after(borderPanel);
    window.buildManageTabs?.(panel.closest('.page'));

    const borderKeys = Object.keys(window.uiElements.borderSettings());
    const readBorder = () => Object.fromEntries(borderKeys.map(key => [key, borderFields[key].value]));
    const showBorder = () => window.uiElements.applyBorder(borderPreview, readBorder());
    let borderLoaded = false;
    function fillBorder(settings) {
        const values = window.uiElements.borderSettings(settings);
        borderKeys.forEach(key => { borderFields[key].value = values[key]; });
        const match = Object.entries(window.uiElements.borderPresets).find(([, preset]) =>
            borderKeys.every(key => preset[key] === values[key]));
        borderFields.preset.value = match ? match[0] : 'custom';
        showBorder();
    }
    borderFields.preset.addEventListener('change', () => {
        const preset = window.uiElements.borderPresets[borderFields.preset.value];
        if (preset) fillBorder(preset);
    });
    borderKeys.forEach(key => borderFields[key].addEventListener('change', () => fillBorder(readBorder())));
    async function loadBorder() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            fillBorder((await response.json()).uiElements);
            borderLoaded = true;
            borderLog.textContent = '';
        } catch (error) {
            console.error('Unable to load border settings:', error);
            borderLog.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }
    async function saveBorder(linkTheme) {
        if (!borderLoaded) return;
        try {
            const current = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!current.ok) throw new Error('HTTP ' + current.status);
            const saved = (await current.json()).uiElements || {};
            const response = await fetch('/manage/ui-config', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ uiElements: { ...saved, ...readBorder() } })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const config = await response.json();
            borderLog.textContent = 'נשמר ומוצג בחנות';
            if (linkTheme) {
                try {
                    borderLog.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'elements')}"`;
                } catch (error) {
                    console.error('Unable to add borders to the theme:', error);
                    borderLog.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
                }
            }
        } catch (error) {
            console.error('Unable to save border settings:', error);
            borderLog.textContent = 'לא ניתן לשמור. נסו שוב.';
        }
    }
    borderSave.addEventListener('click', () => saveBorder(false));
    borderTheme.addEventListener('click', () => saveBorder(true));
    borderPanel.addEventListener('toggle', () => { if (borderPanel.open) loadBorder(); });
    loadBorder();
}());
