// The design page's editor for the usage guide, with a preview that walks through the steps.
(function () {
    const panel = document.getElementById('usageCoachPanel');
    if (!panel) return;
    const { defaults, choices, ranges, attach, resolve, linesFor } = window.usageCoach;
    const log = document.getElementById('usageCoachLog');
    const fields = Array.from(panel.querySelectorAll('[data-coach-field]'));
    let loaded = false;

    fields.filter(field => field.tagName === 'SELECT').forEach(field => {
        field.append(...choices[field.dataset.coachField].map(([value, text]) => new Option(text, value)));
    });
    fields.filter(field => field.type === 'range').forEach(field => {
        [field.min, field.max, field.step] = ranges[field.dataset.coachField];
    });

    // The built-in lines show in the empty boxes, so it is clear what is being replaced.
    fields.filter(field => field.tagName === 'TEXTAREA').forEach(field => {
        const everything = { scrollable: true, minus: true, lasso: true };
        field.placeholder = linesFor(field.dataset.coachField.replace('Lines', ''), everything, {}, defaults, 'he')
            .map(line => line.text).join('\n');
    });

    const read = () => Object.fromEntries(fields.map(field => [field.dataset.coachField,
        field.type === 'checkbox' ? field.checked : field.type === 'range' ? Number(field.value) : field.value]));

    function write(settings) {
        const look = resolve(settings);
        fields.forEach(field => {
            if (field.type === 'checkbox') field.checked = look[field.dataset.coachField];
            else field.value = look[field.dataset.coachField];
        });
        show();
    }

    // A made-up visitor: arrives, types, signs in, picks two, takes one back.
    const visit = [{}, { typed: true }, { logged: true, name: 'דנה' }, { logged: true, name: 'דנה', items: 1 },
        { logged: true, name: 'דנה', items: 2 }, { logged: true, name: 'דנה', items: 1 }];
    const coach = attach(document.getElementById('usageCoachPreview'), { settings: read });
    let at = 0;
    let moved = 0;
    const tick = () => {
        if (document.hidden || !panel.open) return;
        if (Date.now() - moved >= 3500) {
            moved = Date.now();
            at = (at + 1) % visit.length;
        }
        coach.tick({ items: 0, scrollable: true, minus: true, ...visit[at] });
    };

    function show() {
        fields.filter(field => field.type === 'range')
            .forEach(field => { field.nextElementSibling.textContent = field.value; });
        tick();
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            write((await response.json()).usageCoach);
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load the usage guide:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return false;
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ usageCoach: read() })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר ומוצג בחנות';
            return response.json();
        } catch (error) {
            console.error('Unable to save the usage guide:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
            return false;
        }
    }

    async function saveWithTheme() {
        const config = await save();
        if (!config) return;
        try {
            log.textContent = `נשמר עם הערכה "${await window.themeGallery.link(config, 'coach')}"`;
        } catch (error) {
            console.error('Unable to add the usage guide to the theme:', error);
            log.textContent = 'נשמר, אבל לא נוסף לערכה. נסו שוב.';
        }
    }

    write(defaults);
    // While a name setting is changed, the preview stays on that step.
    panel.addEventListener('input', event => {
        const key = event.target.dataset.coachField || '';
        if (key.startsWith('name') || key === 'chooseLines') {
            at = key === 'chooseLines' ? 1 : 0;
            moved = Date.now();
        }
        show();
    });
    document.getElementById('usageCoachSave').addEventListener('click', save);
    document.getElementById('usageCoachSaveTheme').addEventListener('click', saveWithTheme);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
    setInterval(tick, 400);
    load();
}());
