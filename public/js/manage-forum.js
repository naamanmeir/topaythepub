(function () {
    const panel = document.getElementById('forumLookPanel');
    if (!panel) return;
    const preview = document.getElementById('forumLookPreview');
    const log = document.getElementById('forumLookLog');
    const fields = Array.from(panel.querySelectorAll('[data-forum]'));
    let loaded = false;

    const read = () => Object.fromEntries(fields.map(field =>
        [field.dataset.forum, field.type === 'range' ? Number(field.value) : field.value]));

    function show() {
        window.forumLook.apply(preview, read());
        fields.filter(field => field.type === 'range')
            .forEach(field => { field.nextElementSibling.textContent = field.value; });
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const look = { ...window.forumLook.defaults, ...(await response.json()).forumLook };
            fields.forEach(field => { field.value = look[field.dataset.forum]; });
            show();
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load forum look:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return false;
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ forumLook: read() })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר';
            return response.json();
        } catch (error) {
            console.error('Unable to save forum look:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
            return false;
        }
    }

    async function saveWithTheme() {
        const config = await save();
        if (!config) return;
        try {
            log.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'forum')}"`;
        } catch (error) {
            console.error('Unable to add the forum look to the theme:', error);
            log.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    panel.addEventListener('input', show);
    document.getElementById('forumLookSave').addEventListener('click', save);
    document.getElementById('forumLookSaveTheme').addEventListener('click', saveWithTheme);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    load();
}());
