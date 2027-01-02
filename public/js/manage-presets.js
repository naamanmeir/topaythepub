// Saved presets page: choose groups of settings, save them under a name and load them back.
(function () {
    const root = document.getElementById('uiPresets');
    if (!root) return;
    const byId = id => document.getElementById(id);
    const status = byId('presetStatus');
    const groupsBox = byId('presetGroups');
    const listBox = byId('presetList');
    const selectionKey = 'uiPresetUnselected';
    const returnKey = 'uiPresetReturn';
    let data = { pages: [], presets: [] };
    // Remembering what was switched off keeps new groups selected by default.
    let unselected = new Set(JSON.parse(localStorage.getItem(selectionKey) || '[]'));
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

    const allGroups = () => data.pages.flatMap(page => page.groups);
    const selected = () => allGroups().map(group => group.id).filter(id => !unselected.has(id));
    const labelOf = id => allGroups().find(group => group.id === id)?.label || id;

    function toggle(ids, on) {
        for (const id of ids) unselected[on ? 'delete' : 'add'](id);
        localStorage.setItem(selectionKey, JSON.stringify([...unselected]));
        renderGroups();
        renderList();
    }

    function check(text, checked, change) {
        const label = element('label', 'presetToggle');
        const box = element('input');
        box.type = 'checkbox';
        box.checked = checked;
        box.addEventListener('change', () => change(box.checked));
        label.append(box, element('span', '', text));
        return label;
    }

    function renderGroups() {
        const query = byId('presetGroupSearch').value.trim();
        groupsBox.replaceChildren(...data.pages.map(page => {
            const shown = page.groups.filter(group => `${page.label} ${group.label} ${group.hint}`.includes(query));
            if (!shown.length) return '';
            const ids = shown.map(group => group.id);
            const on = ids.filter(id => !unselected.has(id)).length;
            const section = element('fieldset', 'presetPage');
            const head = check(page.label, on === ids.length, value => toggle(ids, value));
            head.classList.add('presetPageToggle');
            head.querySelector('input').indeterminate = on > 0 && on < ids.length;
            const chips = element('div', 'presetChips');
            chips.append(...shown.map(group => {
                const chip = check(group.label, !unselected.has(group.id), value => toggle([group.id], value));
                chip.title = group.hint;
                chip.querySelector('span').append(element('small', '', group.hint));
                return chip;
            }));
            section.append(head, chips);
            return section;
        }));
        byId('presetCount').textContent = `נבחרו ${selected().length} מתוך ${allGroups().length}`;
    }

    function card(preset) {
        const item = element('article', 'presetCard');
        const tags = element('p', 'presetTags');
        const usable = preset.groups.filter(id => !unselected.has(id));
        tags.append(...preset.groups.map(id =>
            element('span', unselected.has(id) ? 'is-off' : '', labelOf(id))));
        const actions = element('div', 'presetActions');
        const load = button(`טעינה (${usable.length})`, 'green', () => apply(preset, usable));
        load.disabled = !usable.length;
        actions.append(load,
            button('עדכון', '', () => overwrite(preset)),
            button('שינוי שם', '', () => rename(preset)),
            button('מחיקה', 'red', () => remove(preset)));
        item.append(element('h4', '', preset.name),
            element('p', 'hintText', 'עודכנה ' + new Date(preset.updatedAt).toLocaleString('he-IL')), tags, actions);
        return item;
    }

    function renderList() {
        const query = byId('presetSearch').value.trim().toLowerCase();
        const shown = data.presets.filter(preset => preset.name.toLowerCase().includes(query));
        listBox.replaceChildren(...(shown.length ? shown.map(card)
            : [element('p', 'hintText', data.presets.length ? 'לא נמצאה ערכה.' : 'עדיין אין ערכות שמורות.')]));
    }

    async function request(path, body, message) {
        if (busy) return;
        busy = true;
        status.textContent = body ? 'שומר…' : 'טוען…';
        try {
            const response = await fetch('/manage/presets' + path, body === undefined ? { cache: 'no-store' } : {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            if (!response.ok) {
                status.textContent = response.status === 409 && body.name !== undefined
                    ? 'השם כבר בשימוש או שיש יותר מדי ערכות.' : 'הפעולה נכשלה. נסו שוב.';
                return;
            }
            data = await response.json();
            status.textContent = message || '';
            renderGroups();
            renderList();
            return data;
        } catch (error) {
            console.error('Unable to handle presets:', error);
            status.textContent = 'הפעולה נכשלה. נסו שוב.';
        } finally {
            busy = false;
        }
    }

    function needSelection() {
        if (selected().length) return false;
        status.textContent = 'סמנו לפחות דבר אחד לשמירה.';
        return true;
    }

    async function apply(preset, groups) {
        const names = groups.map(labelOf).join(', ');
        if (!await window.uiConfirm(`לטעון מ"${preset.name}": ${names}?\nההגדרות הנוכחיות האלה יוחלפו, והדף ייטען מחדש.`)) return;
        const result = await request(`/${preset.id}/apply`, { groups });
        if (!result) return;
        // The other pages hold the previous values, so start them over.
        sessionStorage.setItem(returnKey, result.skipped.includes('sounds')
            ? `"${preset.name}" נטענה, בלי הצלילים (אחד מהם נמחק).` : `"${preset.name}" נטענה.`);
        location.reload();
    }

    async function overwrite(preset) {
        if (needSelection() || !await window.uiConfirm(
            `להחליף את "${preset.name}" בהגדרות הנוכחיות של הדברים המסומנים?`)) return;
        request(`/${preset.id}/overwrite`, { groups: selected() }, 'הערכה עודכנה.');
    }

    async function rename(preset) {
        const name = (await window.uiPrompt('שם חדש לערכה', preset.name))?.trim();
        if (name) request(`/${preset.id}/rename`, { name }, 'השם שונה.');
    }

    async function remove(preset) {
        if (!await window.uiConfirm(`למחוק את "${preset.name}"?`, { danger: true })) return;
        request(`/${preset.id}/delete`, {}, 'הערכה נמחקה.');
    }

    byId('presetForm').addEventListener('submit', async event => {
        event.preventDefault();
        const name = byId('presetName').value.trim();
        if (!name || needSelection()) return;
        if (await request('', { name, groups: selected() }, `"${name}" נשמרה.`)) byId('presetName').value = '';
    });
    byId('presetGroupSearch').addEventListener('input', renderGroups);
    byId('presetSearch').addEventListener('input', renderList);
    byId('presetSelectAll').addEventListener('click', () => toggle(allGroups().map(group => group.id), true));
    byId('presetSelectNone').addEventListener('click', () => toggle(allGroups().map(group => group.id), false));

    window.loadUiPresets = () => request('');

    const returned = sessionStorage.getItem(returnKey);
    if (returned) {
        window.addEventListener('load', async () => {
            sessionStorage.removeItem(returnKey);
            window.loadUiPresets = null;
            window.navtab('uiPresets');
            window.loadUiPresets = () => request('');
            await request('', undefined, returned);
        });
    }
}());
