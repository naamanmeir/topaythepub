// The side menu's "style" window: each device picks one of the managers' themes for itself.
(function () {
    // An empty choice follows the pub's own theme again.
    function remember(choice) {
        document.cookie = `shopStyle=${choice}; path=/; max-age=${choice ? 31536000 : 0}; SameSite=Lax`;
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function preview(config, name) {
        const saved = config.themeOverrides?.[name];
        const values = window.shopThemes.validEdit(saved) ? saved : window.shopThemes.defaults(name);
        const frame = element('span', 'stylePreview');
        frame.setAttribute('aria-hidden', 'true');
        Object.assign(frame.style, { background: values.background,
            fontFamily: window.shopThemes.fonts[values.font] || 'inherit' });
        const sample = element('span', 'styleSample', 'אבג Aa');
        Object.assign(sample.style, { background: values.surface, color: values.text, borderColor: values.border,
            borderRadius: values.radius + 'px' });
        const dots = element('span', 'styleDots');
        for (const key of ['accent', 'positive', 'negative']) {
            const dot = element('span', '');
            dot.style.background = values[key];
            dots.append(dot);
        }
        frame.append(sample, dots);
        return frame;
    }

    window.openStylePicker = function () {
        const config = window.latestUiConfig || {};
        const text = (typeof messageUi !== 'undefined' && messageUi) || {};
        window.closeSideMenuFunc?.();
        document.querySelector('.styleWindow')?.remove();

        const dialog = element('dialog', 'uiDialog styleWindow');
        dialog.dir = document.documentElement.dir || 'rtl';
        const panel = element('div', 'uiDialogPanel');
        const grid = element('div', 'styleGrid');
        let selected = config.userTheme || '';

        const choices = [{ value: '', theme: config.pubTheme || config.theme || 'main', label: text.stylePub }];
        for (const name of Object.keys(window.shopThemes.presets)) {
            if (config.userThemesHidden?.includes(name)) continue;
            choices.push({ value: name, theme: name,
                label: text.themeNames?.[name] || window.shopThemes.presets[name].label });
        }
        for (const choice of choices) {
            const card = element('button', 'styleCard');
            card.type = 'button';
            card.dataset.style = choice.value;
            card.setAttribute('aria-pressed', String(choice.value === selected));
            card.append(preview(config, choice.theme), element('span', 'styleName', choice.label));
            card.addEventListener('click', () => {
                if (choice.value === selected) return;
                selected = choice.value;
                remember(selected);
                grid.querySelectorAll('.styleCard').forEach(node =>
                    node.setAttribute('aria-pressed', String(node === card)));
                // A random background picked for the previous style must not stay.
                window.currentBackgroundImage = '';
                loadUiConfig();
            });
            grid.append(card);
        }

        const close = element('button', 'uiDialogButton is-main', text.close);
        close.type = 'button';
        close.addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        dialog.addEventListener('close', () => dialog.remove());
        panel.append(element('h3', 'styleTitle', text.styleTitle), element('p', 'styleHint', text.styleHint), grid, close);
        dialog.append(panel);
        document.body.append(dialog);
        dialog.showModal();
        grid.querySelector('[aria-pressed="true"]')?.focus();
    };
}());
