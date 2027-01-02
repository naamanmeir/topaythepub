(function () {
    const panel = document.getElementById('nameInvitePanel');
    if (!panel) return;
    const log = document.getElementById('nameInviteLog');
    const host = document.getElementById('nameInvitePreview');
    const input = host.querySelector('input');
    const fields = Array.from(panel.querySelectorAll('[data-invite]'));
    let loaded = false;
    fields.filter(field => field.tagName === 'SELECT').forEach(field => {
        field.append(...window.nameInvite.choices[field.dataset.invite].map(([value, text]) => new Option(text, value)));
    });
    fields.filter(field => field.type === 'range').forEach(field => {
        [field.min, field.max, field.step] = window.nameInvite.ranges[field.dataset.invite];
    });

    const read = () => Object.fromEntries(fields.map(field => [field.dataset.invite,
        field.type === 'checkbox' ? field.checked : field.type === 'range' ? Number(field.value) : field.value]));
    // The preview starts at once; the delay only matters on the kiosk.
    const update = window.nameInvite.attach(host, input, {
        settings: () => ({ ...read(), delay: 0 }),
        idle: () => panel.open && !input.value && document.activeElement !== input
    });

    function show() {
        fields.filter(field => field.type === 'range')
            .forEach(field => { field.nextElementSibling.textContent = field.value; });
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const saved = { ...window.nameInvite.defaults, ...(await response.json()).nameInvite };
            fields.forEach(field => {
                if (field.type === 'checkbox') field.checked = saved[field.dataset.invite];
                else field.value = saved[field.dataset.invite];
            });
            show();
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load the name invitation:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return false;
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nameInvite: read() })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר';
            return response.json();
        } catch (error) {
            console.error('Unable to save the name invitation:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
            return false;
        }
    }

    async function saveWithTheme() {
        const config = await save();
        if (!config) return;
        try {
            log.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'invite')}"`;
        } catch (error) {
            console.error('Unable to add the name invitation to the theme:', error);
            log.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    panel.addEventListener('input', show);
    document.getElementById('nameInviteSave').addEventListener('click', save);
    document.getElementById('nameInviteSaveTheme').addEventListener('click', saveWithTheme);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    setInterval(() => { if (!document.hidden && panel.open) update(); }, 300);
    panel.addEventListener('toggle', () => { if (!panel.open) update(); });
    load();
}());
