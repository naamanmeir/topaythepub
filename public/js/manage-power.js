(function () {
    const panel = document.getElementById('powerPanel');
    if (!panel) return;
    const log = document.getElementById('powerLog');
    const mode = document.getElementById('powerMode');
    const idle = document.getElementById('powerIdle');
    const idleValue = document.getElementById('powerIdleValue');
    let loaded = false;
    mode.append(...window.powerSaver.modes.map(([value, text]) => new Option(text, value)));

    const show = () => { idleValue.textContent = idle.value; };

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const saved = { ...window.powerSaver.defaults, ...(await response.json()).power };
            mode.value = saved.mode;
            idle.value = saved.idle;
            show();
            window.powerSaver.configure(saved);
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load the power settings:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return;
        const power = { mode: mode.value, idle: Number(idle.value) };
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ power })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            window.powerSaver.configure(power);
            log.textContent = 'נשמר';
        } catch (error) {
            console.error('Unable to save the power settings:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
        }
    }

    idle.addEventListener('input', show);
    document.getElementById('powerSave').addEventListener('click', save);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    load();
}());
