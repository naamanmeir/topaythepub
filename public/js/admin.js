(function () {
    const base = '/secretadminpanel';
    const statusEl = document.getElementById('adminStatus');
    const tbody = document.getElementById('userRows');
    const createForm = document.getElementById('createUserForm');
    const restartButton = document.getElementById('restartApp');
    const restartStatus = document.getElementById('restartStatus');
    const forumForm = document.getElementById('forumSettingsForm');
    const forumSeconds = document.getElementById('forumAutoCloseSeconds');
    const forumStatus = document.getElementById('forumSettingsStatus');
    const portForm = document.getElementById('portSettingsForm');
    const mainPort = document.getElementById('mainPort');
    const agentPort = document.getElementById('agentPort');
    const portStatus = document.getElementById('portSettingsStatus');
    const activePortStatus = document.getElementById('activePortStatus');
    const classes = JSON.parse(document.getElementById('classData').textContent);

    function show(message, ok) {
        statusEl.textContent = message;
        statusEl.className = 'admin-status ' + (ok ? 'ok' : 'err');
    }

    async function api(path, body) {
        const opts = body === undefined
            ? { credentials: 'same-origin' }
            : {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            };
        try {
            const res = await fetch(base + path, opts);
            return await res.json();
        } catch (e) {
            return { ok: false, error: 'Network or server error' };
        }
    }

    function classSelect(current) {
        const sel = document.createElement('select');
        sel.className = 'f-class';
        const known = classes.some(c => c.value === current);
        const list = known ? classes : classes.concat({ value: current, name: 'Custom' });
        list.forEach(c => {
            const o = document.createElement('option');
            o.value = c.value;
            o.textContent = c.value + ' - ' + c.name;
            if (c.value === current) o.selected = true;
            sel.appendChild(o);
        });
        return sel;
    }

    function cell(child) {
        const td = document.createElement('td');
        td.appendChild(child);
        return td;
    }

    function input(cls, type, value, placeholder) {
        const i = document.createElement('input');
        i.className = cls;
        i.type = type;
        if (value !== undefined) i.value = value;
        if (placeholder) i.placeholder = placeholder;
        if (type === 'password') i.autocomplete = 'new-password';
        return i;
    }

    function button(label, cls, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.className = cls;
        b.addEventListener('click', onClick);
        return b;
    }

    function renderRow(u) {
        const tr = document.createElement('tr');
        const idTd = document.createElement('td');
        idTd.textContent = u.userId;
        const name = input('f-user', 'text', u.user);
        name.maxLength = 45;
        const pass = input('f-pass', 'password', '', 'New password (leave blank to keep)');
        const cls = classSelect(u.class);
        const actions = document.createElement('td');
        actions.className = 'admin-actions';

        actions.appendChild(button('Save', 'green', async () => {
            const r = await api('/users/' + u.userId + '/update', {
                username: name.value, class: cls.value, password: pass.value
            });
            show(r.ok ? r.message : r.error, r.ok);
            if (r.ok) loadUsers(true);
        }));
        actions.appendChild(button('Delete', 'danger', async () => {
            if (!await window.uiConfirm('Delete user "' + u.user + '"?', { danger: true })) return;
            const r = await api('/users/' + u.userId + '/delete', {});
            show(r.ok ? r.message : r.error, r.ok);
            if (r.ok) loadUsers(true);
        }));

        tr.append(idTd, cell(name), cell(pass), cell(cls), actions);
        return tr;
    }

    async function loadUsers(keepStatus) {
        const r = await api('/users');
        if (!r.ok) return show(r.error, false);
        tbody.replaceChildren(...r.users.map(renderRow));
        if (keepStatus !== true) statusEl.textContent = '';
    }

    createForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = {
            username: createForm.username.value,
            password: createForm.password.value,
            class: createForm.class.value
        };
        const r = await api('/createUser', data);
        show(r.ok ? r.message : r.error, r.ok);
        if (r.ok) {
            createForm.reset();
            loadUsers(true);
        }
    });

    restartButton.addEventListener('click', async () => {
        if (!await window.uiConfirm('Restart the application now? Active connections will be interrupted.', { danger: true })) return;
        restartButton.disabled = true;
        restartStatus.textContent = 'Requesting restart...';
        const result = await api('/restart', {});
        restartStatus.textContent = result.ok ? 'Restart requested. Reload this page after the application restarts.' : result.error;
        if (!result.ok) restartButton.disabled = false;
    });

    async function loadForumSettings() {
        const result = await api('/forum-settings');
        if (!result.ok) {
            forumStatus.textContent = result.error;
            return;
        }
        forumSeconds.value = result.autoCloseSeconds;
        forumStatus.textContent = '';
    }

    forumForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!forumForm.reportValidity()) return;
        const result = await api('/forum-settings', { autoCloseSeconds: Number(forumSeconds.value) });
        forumStatus.textContent = result.ok ? 'Saved.' : result.error;
    });

    async function loadPortSettings() {
        const result = await api('/port-settings');
        if (!result.ok) {
            portStatus.textContent = result.error;
            return;
        }
        mainPort.value = result.mainPort;
        agentPort.value = result.agentPort;
        activePortStatus.textContent = `This instance: ${result.activeRole} port ${result.activePort}.`;
        portStatus.textContent = '';
    }

    portForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!portForm.reportValidity()) return;
        const result = await api('/port-settings', {
            mainPort: Number(mainPort.value), agentPort: Number(agentPort.value)
        });
        portStatus.textContent = result.ok ? 'Saved. Restart each instance to apply.' : result.error;
    });

    const timeForm = document.getElementById('systemTimeForm');
    const timeZoneSelect = document.getElementById('systemTimeZone');
    const timeStatus = document.getElementById('systemTimeStatus');
    const systemClock = document.getElementById('systemClock');
    let serverOffset = 0;
    let clockTimer;

    // Shows the selected zone, so it can be checked before saving.
    function showClock() {
        if (!timeZoneSelect.value) return;
        systemClock.textContent = new Date(Date.now() + serverOffset).toLocaleString('en-GB', {
            timeZone: timeZoneSelect.value, dateStyle: 'medium', timeStyle: 'medium'
        });
    }

    async function loadSystemTime() {
        const result = await api('/system-time');
        if (!result.ok) {
            timeStatus.textContent = result.error;
            return;
        }
        serverOffset = result.now - Date.now();
        timeZoneSelect.replaceChildren(...result.zones.map(zone => {
            const option = document.createElement('option');
            option.value = option.textContent = zone;
            return option;
        }));
        timeZoneSelect.value = result.timeZone;
        timeStatus.textContent = '';
        showClock();
        if (!clockTimer) clockTimer = setInterval(() => { if (!document.hidden) showClock(); }, 1000);
    }

    timeZoneSelect.addEventListener('change', () => {
        timeStatus.textContent = 'Not saved yet.';
        showClock();
    });

    timeForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!timeForm.reportValidity()) return;
        const result = await api('/system-time', { timeZone: timeZoneSelect.value });
        if (result.ok) window.systemTimeZone = result.timeZone;
        timeStatus.textContent = result.ok ? 'Saved.' : result.error;
    });

    const tabs = document.querySelectorAll('button.admin-tab');
    function openTab(name) {
        if (!document.getElementById('tab-' + name)) name = 'users';
        tabs.forEach(t => t.classList.toggle('is-active', t.dataset.tab === name));
        document.querySelectorAll('.admin-page').forEach(p => { p.hidden = p.id !== 'tab-' + name; });
        if (typeof setManageStatusActive === 'function') setManageStatusActive(name === 'stats');
        if (name === 'stats' && typeof loadUsageStatus === 'function') {
            loadUsageStatus();
            loadSystemStatus();
        }
        if (name === 'info') {
            const frame = document.getElementById('infoFrame');
            if (!frame.getAttribute('src')) frame.src = frame.dataset.src;
        }
        if (name === 'users') loadUsers(true);
        if (name === 'forum') loadForumSettings();
        if (name === 'ports') loadPortSettings();
        if (name === 'time') loadSystemTime();
        history.replaceState(null, '', '#' + name);
    }
    tabs.forEach(t => t.addEventListener('click', () => openTab(t.dataset.tab)));

    loadUsers();
    window.addEventListener('load', () => openTab(location.hash.slice(1)));
})();
