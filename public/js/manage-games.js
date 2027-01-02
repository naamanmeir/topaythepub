// The games section of the design page, built from the game registry so a new game brings its own fields.
(function () {
    const panel = document.getElementById('gamesPanel');
    if (!panel) return;
    const { games, settings } = window.gameRegistry;
    const host = document.getElementById('gamesFields');
    const log = document.getElementById('gamesLog');
    let loaded = false;

    function create(tag, properties) {
        return Object.assign(document.createElement(tag), properties);
    }

    function field(parent, label, type, [first, max, step] = []) {
        const row = create('label', { className: { check: 'toggleGroup', range: 'rangeGroup' }[type] || 'backgroundField' });
        const input = type === 'select' ? create('select', { className: 'select' })
            : create('input', { type: type === 'check' ? 'checkbox' : type });
        if (type === 'select') input.append(...first.map(([value, text]) => new Option(text, value)));
        if (type === 'range') Object.assign(input, { min: first, max, step });
        const name = create('span', { textContent: label });
        row.append(...(type === 'check' ? [input, name] : [name, input]));
        if (type === 'range') {
            const shown = create('span', { className: 'rangeValue' });
            input.addEventListener('input', () => { shown.textContent = input.value; });
            row.append(shown);
        }
        parent.append(row);
        return input;
    }

    function fill(input, value) {
        if (input.type === 'checkbox') input.checked = value;
        else input.value = value;
        input.dispatchEvent(new Event('input'));
    }
    const value = input => input.type === 'checkbox' ? input.checked
        : input.type === 'range' ? Number(input.value) : input.value;

    const general = create('div', { className: 'backgroundFields' });
    host.append(general);
    const allGames = field(general, 'משחקים פעילים', 'check');
    const inputs = Object.entries(games).map(([id, game]) => {
        host.append(create('h4', { textContent: game.title }), create('p', { textContent: game.about }));
        const group = create('div', { className: 'backgroundFields' });
        host.append(group);
        return [id, game.fields.map(([key, type, label, , ...options]) => [key, field(group, label, type, options)])];
    });

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const gaming = (await response.json()).gaming;
            fill(allGames, gaming?.enabled !== false);
            for (const [id, fields] of inputs) {
                // Each game shows its own switch, even while all games are off.
                const saved = settings({ ...gaming, enabled: true }, id);
                fields.forEach(([key, input]) => fill(input, saved[key]));
            }
            loaded = true;
            log.textContent = '';
        } catch (error) {
            console.error('Unable to load the game settings:', error);
            log.textContent = 'לא ניתן לטעון את ההגדרות.';
        }
    }

    async function save() {
        if (!loaded) return;
        const gaming = { enabled: allGames.checked, games: Object.fromEntries(inputs.map(([id, fields]) =>
            [id, Object.fromEntries(fields.map(([key, input]) => [key, value(input)]))])) };
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gaming })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר';
        } catch (error) {
            console.error('Unable to save the game settings:', error);
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
        }
    }

    document.getElementById('gamesSave').addEventListener('click', save);
    panel.addEventListener('toggle', () => { if (panel.open) load(); });
}());
