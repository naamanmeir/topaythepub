// Theme cards for the design page: preview, activate, edit and choose what each theme brings with it.
(function () {
    const root = document.getElementById('themeGallery');
    const select = document.getElementById('themeSelect');
    if (!root || !select) return;
    const partLabels = { background: 'רקע', header: 'אנימציית כותרת', forum: 'מראה הפורום', ticker: 'הודעות רצות', loader: 'מסך טעינה',
        invite: 'אנימציית שם המשתמש', cards: 'כרטיסי מוצרים', userWindow: 'חלון המשתמש', coach: 'הדרכה למשתמש', elements: 'סמלים ועיצוב',
        sounds: 'צלילים' };
    const status = document.getElementById('themeGalleryStatus');
    const themes = Array.from(select.options, option => ({
        name: option.value, label: option.textContent.trim()
    }));
    const open = new Set();
    let config = {};
    let busy = false;

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function button(text, className, action) {
        const node = element('button', className, text);
        node.type = 'button';
        node.addEventListener('click', action);
        return node;
    }

    function preview(name) {
        const saved = config.themeOverrides?.[name];
        const values = window.shopThemes.validEdit(saved) ? saved : window.shopThemes.defaults(name);
        const frame = element('div', 'themeCardPreview');
        frame.style.background = values.background;
        frame.style.fontFamily = window.shopThemes.fonts[values.font] || 'inherit';
        frame.setAttribute('aria-hidden', 'true');
        const card = element('div', 'themeCardSample');
        Object.assign(card.style, { background: values.surface, color: values.text,
            borderColor: values.border, borderRadius: values.radius + 'px' });
        const price = element('b', '', '₪12');
        price.style.color = values.accent;
        const chips = [['positive', '✓'], ['negative', '✕']].map(([key, text]) => {
            const chip = element('span', 'themeCardChip', text);
            chip.style.background = values[key];
            chip.style.color = values[key + 'Text'];
            return chip;
        });
        card.append(element('span', '', 'אבגד Aa'), price, ...chips);
        frame.append(card);
        return frame;
    }

    async function post(url, body, message) {
        if (busy) return;
        busy = true;
        status.textContent = 'שומר…';
        try {
            const response = await fetch(url, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            config = await response.json();
            status.textContent = message;
            render();
            return config;
        } catch (error) {
            console.error('Unable to update theme:', error);
            status.textContent = 'הפעולה נכשלה. נסו שוב.';
            render();
        } finally {
            busy = false;
        }
    }

    // Reloads the editor forms, which hold the previous theme's values.
    function reloadForms() {
        window.loadThemeSelection();
        window.reloadLoaderSettings?.();
        window.reloadTouchSettings?.();
        window.refreshAudioManager?.();
    }

    function hasUnsavedEdit() {
        try {
            return window.themeEditor.edit() !== undefined;
        } catch {
            return true;
        }
    }

    function mayDiscard() {
        return !hasUnsavedEdit() || window.uiConfirm('יש שינויים שלא נשמרו בעורך. להמשיך ולבטל אותם?');
    }

    async function activate(theme) {
        if (!await mayDiscard()) return;
        if (await post('/manage/ui-config', { theme: theme.name }, `"${theme.label}" פעילה עכשיו.`)) reloadForms();
    }

    function edit(theme) {
        select.value = theme.name;
        select.dispatchEvent(new Event('change'));
        if (select.value !== theme.name) return;
        const editor = document.getElementById('themeEditorSection');
        window.showManageSection?.(editor);
        editor.open = true;
    }

    function options(theme, linked) {
        const details = element('details', 'themeCardOptions');
        details.open = open.has(theme.name);
        details.addEventListener('toggle', () => open[details.open ? 'add' : 'delete'](theme.name));
        const hidden = config.userThemesHidden || [];
        const offer = element('label', 'themeCardPart');
        const offered = element('input');
        offered.type = 'checkbox';
        offered.checked = !hidden.includes(theme.name);
        offered.addEventListener('change', () => post('/manage/ui-config', {
            userThemesHidden: offered.checked ? hidden.filter(name => name !== theme.name) : [...hidden, theme.name]
        }, offered.checked ? `משתמשים יכולים לבחור את "${theme.label}".` : `"${theme.label}" הוסתרה ממשתמשים.`));
        offer.append(offered, element('span', '', 'משתמשים יכולים לבחור'));
        details.append(element('summary', '', 'אפשרויות'), offer, element('p', 'hintText', 'הפעלת הערכה תחיל גם:'));
        for (const [part, text] of Object.entries(partLabels)) {
            const label = element('label', 'themeCardPart');
            const box = element('input');
            box.type = 'checkbox';
            box.checked = linked.includes(part);
            box.addEventListener('change', () => post('/manage/theme-scene', {
                theme: theme.name,
                parts: Object.keys(partLabels).filter(key => key === part ? box.checked : linked.includes(key))
            }, box.checked ? `${text} נשמר עם "${theme.label}".` : `${text} הוסר מ"${theme.label}".`));
            label.append(box, element('span', '', text));
            details.append(label);
        }
        if (linked.length && theme.name !== config.theme) {
            details.append(button('עדכון מההגדרות הנוכחיות', '', async () => {
                if (!await window.uiConfirm(`להחליף את מה ששמור עם "${theme.label}" בהגדרות הנוכחיות?`)) return;
                post('/manage/theme-scene', { theme: theme.name, parts: linked, refresh: true }, 'ההגדרות עודכנו.');
            }));
        }
        if (config.themeOverrides?.[theme.name]) {
            details.append(button('איפוס צבעים וגדלים', 'red', async () => {
                if (!await window.uiConfirm(`לאפס את העיצוב של "${theme.label}" לברירת המחדל?`, { danger: true }) || !await mayDiscard()) return;
                if (await post('/manage/ui-config', { themeEdit: { theme: theme.name, values: null } }, 'העיצוב אופס.')) {
                    reloadForms();
                }
            }));
        }
        return details;
    }

    function card(theme) {
        const active = theme.name === config.theme;
        const linked = Object.keys(config.themeScenes?.[theme.name] || {});
        const item = element('article', active ? 'themeCard is-active' : 'themeCard');
        const title = element('h4', '', theme.label);
        const badges = element('p', 'themeCardBadges');
        badges.append(...[
            active && 'פעילה',
            config.themeOverrides?.[theme.name] && 'מותאמת',
            ...linked.map(part => partLabels[part])
        ].filter(Boolean).map(text => element('span', '', text)));
        const actions = element('div', 'themeCardActions');
        const use = button(active ? 'פעילה ✓' : 'הפעלה', 'green', () => activate(theme));
        use.disabled = active;
        actions.append(use, button('עריכה', '', () => edit(theme)));
        item.append(preview(theme.name), title, badges, actions, options(theme, linked));
        return item;
    }

    function render() {
        root.replaceChildren(...themes.map(card));
    }

    window.themeGallery = {
        load(data) {
            config = data;
            render();
        },
        // Makes the active theme of `saved` bring `part` too, and returns the theme's name.
        async link(saved, part) {
            const theme = saved.theme || 'main';
            const parts = [...new Set([...Object.keys(saved.themeScenes?.[theme] || {}), part])];
            const response = await fetch('/manage/theme-scene', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ theme, parts })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            this.load(await response.json());
            const option = [...document.getElementById('themeSelect').options].find(item => item.value === theme);
            return option?.textContent.trim() || theme;
        }
    };
}());
