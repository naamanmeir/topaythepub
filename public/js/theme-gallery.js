// Theme cards for the design page: preview, activate, edit and choose what each theme brings with it.
(function () {
    const root = document.getElementById('themeGallery');
    const select = document.getElementById('themeSelect');
    if (!root || !select) return;
    const partLabels = { background: 'רקע', ticker: 'הודעות רצות', loader: 'מסך טעינה', sounds: 'צלילים' };
    const status = document.getElementById('themeGalleryStatus');
    const filters = document.getElementById('themeFilters');
    const themes = Array.from(select.options, option => ({
        name: option.value, label: option.textContent.trim(),
        group: option.parentElement.tagName === 'OPTGROUP' ? option.parentElement.label : ''
    }));
    const open = new Set();
    let config = {};
    let filter = '';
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
        return !hasUnsavedEdit() || window.confirm('יש שינויים שלא נשמרו בעורך. להמשיך ולבטל אותם?');
    }

    async function activate(theme) {
        if (!mayDiscard()) return;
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
        details.append(element('summary', '', 'אפשרויות'), element('p', 'hintText', 'הפעלת הערכה תחיל גם:'));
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
            details.append(button('עדכון מההגדרות הנוכחיות', '', () => {
                if (!window.confirm(`להחליף את מה ששמור עם "${theme.label}" בהגדרות הנוכחיות?`)) return;
                post('/manage/theme-scene', { theme: theme.name, parts: linked, refresh: true }, 'ההגדרות עודכנו.');
            }));
        }
        if (config.themeOverrides?.[theme.name]) {
            details.append(button('איפוס צבעים וגדלים', 'red', async () => {
                if (!window.confirm(`לאפס את העיצוב של "${theme.label}" לברירת המחדל?`) || !mayDiscard()) return;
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

    function matches(theme) {
        if (filter === '*') return Boolean(config.themeScenes?.[theme.name] || config.themeOverrides?.[theme.name]);
        return !filter || theme.group === filter;
    }

    function render() {
        const choices = [['', 'הכל'], ['*', 'שלי'],
            ...Array.from(new Set(themes.map(theme => theme.group).filter(Boolean)), group => [group, group])];
        filters.replaceChildren(...choices.map(([value, text]) => {
            const node = button(text, filter === value ? 'is-active' : '', () => {
                filter = value;
                render();
            });
            node.setAttribute('aria-pressed', String(filter === value));
            return node;
        }));
        const shown = themes.filter(matches)
            .sort((a, b) => Number(b.name === config.theme) - Number(a.name === config.theme));
        root.replaceChildren(...shown.map(card));
        if (!shown.length) root.append(element('p', 'hintText', 'עדיין אין ערכות מותאמות.'));
    }

    window.themeGallery = {
        load(data) {
            config = data;
            render();
        }
    };
}());
