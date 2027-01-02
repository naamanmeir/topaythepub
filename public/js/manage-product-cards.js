// The design page's product card editor: built-in looks, saved looks and a live preview.
(function () {
    const panel = document.getElementById('productCardsPanel');
    if (!panel) return;
    const scrollbarPanel = document.getElementById('productScrollbarPanel');
    const { defaults, choices, ranges, presets } = window.productCards;
    const log = document.getElementById('productCardsLog');
    const preview = document.getElementById('productCardsPreview');
    const scrollbarPreview = document.getElementById('productScrollbarPreview');
    const scrollbarLog = document.getElementById('productScrollbarLog');
    const builtIn = document.getElementById('productCardsBuiltIn');
    const own = document.getElementById('productCardsOwn');
    const nameField = document.getElementById('productCardsName');
    const fields = [panel, scrollbarPanel].filter(Boolean)
        .flatMap(section => Array.from(section.querySelectorAll('[data-card]')));
    let saved = {};
    let loaded = false;

    fields.filter(field => field.tagName === 'SELECT').forEach(field => {
        field.append(...choices[field.dataset.card].map(([value, text]) => new Option(text, value)));
    });
    fields.filter(field => field.type === 'range').forEach(field => {
        [field.min, field.max, field.step] = ranges[field.dataset.card];
    });

    const read = () => Object.fromEntries(fields.map(field => [field.dataset.card,
        field.type === 'checkbox' ? field.checked : field.type === 'range' ? Number(field.value) : field.value]));
    window.productImageZoom?.attach(preview, () => window.productCards.resolve(read()));

    function write(settings) {
        const look = window.productCards.resolve(settings);
        fields.forEach(field => {
            if (field.type === 'checkbox') field.checked = look[field.dataset.card];
            else field.value = look[field.dataset.card];
        });
        show();
    }

    const matches = settings => {
        const now = read();
        const look = window.productCards.resolve(settings);
        return Object.keys(defaults).every(key => look[key] === now[key]);
    };

    function show() {
        fields.filter(field => field.type === 'range')
            .forEach(field => { field.nextElementSibling.textContent = field.value; });
        window.productCards.apply(preview, read());
        if (scrollbarPreview) window.productCards.apply(scrollbarPreview,
            { ...read(), columns: '1', attention: 'none', tap: 'none', steps: false, add: 'none' });
        panel.querySelectorAll('.cardsPresets button[data-preset]').forEach(button => {
            const set = button.parentElement.parentElement === own ? saved[button.dataset.preset]
                : presets[button.dataset.preset].settings;
            button.setAttribute('aria-pressed', String(matches(set)));
        });
    }

    function button(text, action) {
        const node = document.createElement('button');
        node.type = 'button';
        node.textContent = text;
        node.addEventListener('click', action);
        return node;
    }

    function presetButton(key, label, settings, remove) {
        const wrap = document.createElement('span');
        const load = button(label, () => {
            write(settings);
            if (remove) nameField.value = key;
            log.textContent = `נטען "${label}" – לחצו שמירה כדי להציג בחנות`;
        });
        load.dataset.preset = key;
        wrap.append(load);
        if (remove) {
            const erase = button('✕', remove);
            erase.title = `מחיקת "${label}"`;
            erase.setAttribute('aria-label', erase.title);
            wrap.append(erase);
        }
        return wrap;
    }

    function renderOwn() {
        own.replaceChildren(...Object.entries(saved).map(([name, settings]) =>
            presetButton(name, name, settings, () => remove(name))));
        show();
    }

    async function post(body) {
        const response = await fetch('/manage/ui-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
    }

    async function submit(body, message, status = log) {
        if (!loaded) return false;
        try {
            const config = await post(body);
            status.textContent = message;
            return config;
        } catch (error) {
            console.error('Unable to save the product cards:', error);
            status.textContent = 'לא ניתן לשמור. נסו שוב.';
            return false;
        }
    }

    const save = (status = log) => submit({ productCards: read() }, 'נשמר ומוצג בחנות', status);

    async function saveWithTheme(status = log) {
        const config = await save(status);
        if (!config) return;
        try {
            status.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'cards')}"`;
        } catch (error) {
            console.error('Unable to add the product cards to the theme:', error);
            status.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    async function keep(next, message) {
        if (!await submit({ productCardSets: next }, message)) return;
        saved = next;
        renderOwn();
    }

    function saveAs() {
        const name = nameField.value.trim();
        if (!name) {
            log.textContent = 'תנו שם לסגנון';
            nameField.focus();
            return;
        }
        const next = { ...saved, [name]: read() };
        if (!window.productCards.validPresets(next)) {
            log.textContent = 'אפשר לשמור עד 20 סגנונות';
            return;
        }
        keep(next, `הסגנון "${name}" נשמר`);
    }

    function remove(name) {
        if (!window.confirm(`למחוק את הסגנון "${name}"?`)) return;
        const next = { ...saved };
        delete next[name];
        keep(next, `הסגנון "${name}" נמחק`);
    }

    async function load(status = log) {
        loaded = false;
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const config = await response.json();
            saved = config.productCardSets || {};
            write(config.productCards);
            renderOwn();
            loaded = true;
            status.textContent = '';
        } catch (error) {
            console.error('Unable to load the product cards:', error);
            status.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    // The preview answers taps like the store does.
    preview.addEventListener('click', event => {
        const card = event.target.closest('.item');
        if (!card) return;
        const look = read();
        const count = card.querySelector('.itemCount');
        const { remove, keep } = window.productCards.tapped(event.target, look.steps, look.remove);
        if (keep) return;
        count.textContent = Number(count.textContent) + (remove ? -1 : 1) || '';
        window.productCards.react(card, look.tap, remove, document.getElementById('productCardsTarget'));
    });

    builtIn.append(...Object.entries(presets).map(([key, { label, settings }]) => presetButton(key, label, settings)));
    write(defaults);
    panel.addEventListener('input', show);
    document.getElementById('productCardsSave').addEventListener('click', () => save());
    document.getElementById('productCardsSaveTheme').addEventListener('click', () => saveWithTheme());
    document.getElementById('productCardsSaveAs').addEventListener('click', saveAs);
    // Both sections edit one settings object; switching between them keeps drafts.
    panel.addEventListener('toggle', () => { if (panel.open && (!loaded || !scrollbarPanel?.open)) load(); });
    scrollbarPanel?.addEventListener('input', show);
    scrollbarPanel?.addEventListener('toggle', () => {
        if (scrollbarPanel.open && (!loaded || !panel.open)) load(scrollbarLog);
    });
    document.getElementById('productScrollbarSave')?.addEventListener('click', () => save(scrollbarLog));
    document.getElementById('productScrollbarSaveTheme')?.addEventListener('click', () => saveWithTheme(scrollbarLog));
    load();
}());
