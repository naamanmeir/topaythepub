// Design page settings for the header animations.
(function () {
    const panel = document.getElementById('touchAnimationPanel');
    if (!panel) return;
    const field = id => document.getElementById(id);
    const boxes = [...panel.querySelectorAll('[data-touch-style]')];
    const ranges = ['fadeIn', 'duration', 'fadeOut', 'pressTime', 'spring', 'springTime', 'dragGap', 'dragLife',
        'dragSpeed', 'dragReach', 'followCount', 'followLag', 'dragSize', 'dragScatter'];
    const choices = ['dragMode', 'dragStyle', 'dragMotion', 'releaseAt'];
    // Fields that only matter for one drag mode, or for any dragging at all.
    const dragFields = { trail: ['dragGap', 'dragLife', 'dragSpeed', 'dragMotion'], follow: ['followCount', 'followLag'],
        any: ['dragStyle', 'dragSize', 'dragScatter', 'releaseAt', 'dragReach'] };
    const log = field('touchLog');
    let loaded = false;

    const read = () => ({
        off: boxes.filter(box => !box.checked).map(box => box.value),
        spread: field('touchSpread').value,
        ...Object.fromEntries(choices.map(key => [key, field('touch-' + key).value])),
        ...Object.fromEntries(ranges.map(key => [key, Number(field('touch-' + key).value)]))
    });

    function showValues() {
        ranges.forEach(key => { field('touch-' + key).nextElementSibling.textContent = field('touch-' + key).value; });
        const mode = field('touch-dragMode').value;
        panel.querySelectorAll('[data-drag]').forEach(group => {
            const key = group.dataset.drag;
            const used = key === 'dragMode' || (mode !== 'off' &&
                (dragFields.any.includes(key) || dragFields[mode]?.includes(key)));
            group.style.display = used ? '' : 'none';
        });
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const settings = { ...window.headerBloom.defaults, ...(await response.json()).touchAnimation };
            boxes.forEach(box => { box.checked = !settings.off.includes(box.value); });
            field('touchSpread').value = settings.spread;
            [...choices, ...ranges].forEach(key => { field('touch-' + key).value = settings[key]; });
            showValues();
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load animation settings:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        // Saving before the current settings arrive would overwrite them with blank fields.
        if (!loaded) return;
        const settings = read();
        if (settings.off.length === boxes.length) {
            log.textContent = 'בחרו לפחות אנימציה אחת';
            return;
        }
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ touchAnimation: settings })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר';
        } catch (error) {
            console.error('Unable to save animation settings:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
        }
    }

    ranges.forEach(key => field('touch-' + key).addEventListener('input', showValues));
    field('touch-dragMode').addEventListener('change', showValues);
    // Pressing and dragging from ניסיון works like the header; a keyboard click gives a medium one.
    const pad = field('touchTry');
    pad.bloomSettings = read;
    pad.style.touchAction = 'none';
    pad.addEventListener('click', event => {
        if (event.detail) return;
        const box = pad.getBoundingClientRect();
        window.headerBloom.play(box.left + box.width / 2, box.top, read());
    });
    field('touchSave').addEventListener('click', save);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    window.reloadTouchSettings = () => { if (loaded) load(); };
}());
