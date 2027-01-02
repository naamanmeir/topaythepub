// The design page's settings for the signed-in customer's window.
(function () {
    const panel = document.getElementById('userWindowPanel');
    if (!panel) return;
    const log = document.getElementById('userWindowLog');
    const fields = Array.from(panel.querySelectorAll('[data-window]'));
    // Mirrors the defaults in module/tools/userWindowConfig.js.
    const defaults = { buttons: 'small', info: 'card', history: 'rows', text: 'normal', showId: true, showOrderId: false,
        showGameScores: true, gameScoreDetails: 'both', showGameRounds: false, showGameLevel: true };
    let loaded = false;

    const read = () => Object.fromEntries(fields.map(field =>
        [field.dataset.window, field.type === 'checkbox' ? field.checked : field.value]));

    async function request(options) {
        const response = await fetch('/manage/ui-config', options);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
    }

    async function load() {
        try {
            const settings = { ...defaults, ...(await request({ cache: 'no-store' })).userWindow };
            fields.forEach(field => {
                field[field.type === 'checkbox' ? 'checked' : 'value'] = settings[field.dataset.window];
            });
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load the user window settings:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return;
        try {
            const config = await request({ method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userWindow: read() }) });
            log.textContent = 'נשמר. יוצג בפתיחה הבאה של החלון';
            return config;
        } catch (error) {
            console.error('Unable to save the user window settings:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
        }
    }

    async function saveWithTheme() {
        const config = await save();
        if (!config) return;
        try {
            log.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'userWindow')}"`;
        } catch (error) {
            console.error('Unable to add the user window to the theme:', error);
            log.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    document.getElementById('userWindowSave').addEventListener('click', save);
    document.getElementById('userWindowSaveTheme').addEventListener('click', saveWithTheme);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    load();
}());
