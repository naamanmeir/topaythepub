(function () {
    const select = document.getElementById('themeSelect');
    const fields = ['background', 'surface', 'text', 'accent', 'positive', 'positiveText', 'negative', 'negativeText', 'border', 'font', 'fontScale', 'radius', 'gap', 'motion'];
    const preview = document.getElementById('themePreview');
    const layoutFields = Object.keys(window.shopThemes.layoutDefaults());
    let overrides = {};
    let pending = undefined;
    let selectedTheme = select.value;

    function contrast(first, second) {
        function luminance(color) {
            const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255)
                .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
            return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        }
        const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
        return (values[0] + 0.05) / (values[1] + 0.05);
    }

    function values() {
        const result = {};
        fields.forEach(key => {
            const value = document.getElementById('theme-' + key).value;
            result[key] = key === 'fontScale' ? Number(value) / 100 :
                ['radius', 'gap'].includes(key) ? Number(value) : value;
        });
        result.layout = {};
        layoutFields.forEach(key => {
            const element = document.getElementById('theme-layout-' + key);
            result.layout[key] = Object.hasOwn(window.shopThemes.layoutNumbers, key) ? Number(element.value) :
                window.shopThemes.layoutColors.includes(key) && !document.getElementById('theme-layout-' + key + 'Enabled').checked ? '' : element.value;
        });
        return result;
    }

    function renderPreview() {
        const edit = values();
        preview.style.background = edit.surface;
        preview.style.color = edit.text;
        preview.style.borderColor = edit.border;
        preview.style.borderRadius = edit.radius + 'px';
        preview.style.fontFamily = window.shopThemes.fonts[edit.font] || 'inherit';
        preview.style.fontSize = edit.fontScale + 'em';
        preview.querySelector('b').style.color = edit.accent;
        const input = preview.querySelector('.themePreviewInput');
        input.style.background = edit.surface;
        input.style.borderColor = edit.border;
        input.children[0].style.color = edit.layout.inputColor || edit.text;
        input.children[1].style.color = edit.layout.placeholderColor || edit.text;
        input.children[1].style.opacity = edit.layout.placeholderColor ? 1 : 0.7;
        const buttons = preview.querySelectorAll('.themePreviewButtons span');
        buttons[0].style.background = edit.positive;
        buttons[0].style.color = edit.positiveText;
        buttons[1].style.background = edit.negative;
        buttons[1].style.color = edit.negativeText;
        preview.style.boxShadow = '0 0 0 8px ' + edit.background;
        const chips = ['userButton', 'loginBadge'].map(name => {
            const colors = [edit.layout[name + 'TextColor'] || edit.text, edit.layout[name + 'Color'] || edit.surface];
            const chip = preview.querySelector('.themePreview-' + name);
            chip.style.color = colors[0];
            chip.style.background = colors[1];
            chip.style.borderColor = edit.border;
            return colors;
        });
        const lowContrast = [
            ...chips,
            [edit.text, edit.surface], [edit.accent, edit.surface],
            [edit.positiveText, edit.positive], [edit.negativeText, edit.negative]
        ].some(([first, second]) => contrast(first, second) < 4.5);
        document.getElementById('themeContrast').textContent = lowContrast
            ? 'שימו לב: חלק מהצבעים עשויים להיות קשים לקריאה. מומלץ להגדיל את הניגודיות.'
            : 'הניגודיות בתצוגה המקדימה תקינה.';
    }

    function showTheme() {
        pending = undefined;
        selectedTheme = select.value;
        const edit = overrides[select.value] || window.shopThemes.defaults(select.value);
        fields.forEach(key => {
            document.getElementById('theme-' + key).value = key === 'fontScale' ? Math.round(edit[key] * 100) : (key === 'motion' ? edit.motion || 'normal' : edit[key]);
        });
        const layout = { ...window.shopThemes.layoutDefaults(), ...edit.layout };
        layoutFields.forEach(key => {
            // A colour picker can't be empty, so an unset colour shows the one it currently inherits.
            const inherited = key === 'scrollColor' ? '#ffffff' : /^(userButton|loginBadge)Color$/.test(key) ? edit.surface : edit.text;
            document.getElementById('theme-layout-' + key).value = window.shopThemes.layoutColors.includes(key) ? layout[key] || inherited : layout[key];
        });
        window.shopThemes.layoutColors.forEach(key => {
            document.getElementById('theme-layout-' + key + 'Enabled').checked = Boolean(layout[key]);
        });
        renderPreview();
    }

    fields.forEach(key => document.getElementById('theme-' + key).addEventListener('input', () => {
        pending = values();
        renderPreview();
    }));
    [...layoutFields, ...window.shopThemes.layoutColors.map(key => key + 'Enabled')].forEach(key =>
        document.getElementById('theme-layout-' + key).addEventListener('input', () => {
            // Picking a colour implies wanting it.
            if (window.shopThemes.layoutColors.includes(key)) document.getElementById('theme-layout-' + key + 'Enabled').checked = true;
            pending = values();
            renderPreview();
        }));
    select.addEventListener('change', async () => {
        if (pending !== undefined && !await window.uiConfirm('יש שינויים שלא נשמרו. לעבור לערכה אחרת?')) {
            select.value = selectedTheme;
            return;
        }
        showTheme();
    });
    document.getElementById('resetThemeEdit').addEventListener('click', () => {
        const saved = overrides[select.value];
        delete overrides[select.value];
        showTheme();
        if (saved) overrides[select.value] = saved;
        pending = null;
    });
    window.themeEditor = {
        load(config) {
            overrides = { ...config.themeOverrides };
            showTheme();
        },
        edit() {
            if (pending === undefined) return undefined;
            if (pending !== null && ['fontScale', 'radius', 'gap'].some(key =>
                document.getElementById('theme-' + key).value === '')) throw new Error('Invalid theme settings');
            if (pending !== null && Object.keys(window.shopThemes.layoutNumbers).some(key =>
                document.getElementById('theme-layout-' + key).value === '')) throw new Error('Invalid theme settings');
            if (pending !== null && !window.shopThemes.validEdit(pending)) throw new Error('Invalid theme settings');
            return { theme: select.value, values: pending };
        },
        saved(config) {
            overrides = { ...config.themeOverrides };
            showTheme();
        }
    };
}());
