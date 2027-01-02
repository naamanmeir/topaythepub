(function () {
    const hardware = document.getElementById('hardware');
    const refresh = document.getElementById('hardwareRefresh');
    const search = document.getElementById('hardwareSearch');
    const status = document.getElementById('hardwareStatus');
    const list = document.getElementById('hardwareDevices');
    const editor = document.getElementById('hardwareAccountEditor');
    const editorTitle = document.getElementById('hardwareAccountTitle');
    const form = document.getElementById('hardwareAccountForm');
    const username = document.getElementById('hardwareAccountUsername');
    const password = document.getElementById('hardwareAccountPassword');
    const save = document.getElementById('hardwareAccountSave');
    const cancel = document.getElementById('hardwareAccountCancel');
    const add = document.getElementById('hardwareAccountNew');
    const accountStatus = document.getElementById('hardwareAccountStatus');
    const flashUsername = document.getElementById('hardwareFlashId');
    const flashPassword = document.getElementById('hardwareFlashToken');
    const activityPanel = document.getElementById('hardwareActivityPanel');
    const activityTitle = document.getElementById('hardwareActivityTitle');
    const activityStatus = document.getElementById('hardwareActivityStatus');
    const activityList = document.getElementById('hardwareActivityList');
    const activityMore = document.getElementById('hardwareActivityMore');
    const activityClose = document.getElementById('hardwareActivityClose');
    const revealed = new Map();
    const revealRequests = new Map();
    let devices = [];
    let pendingLoad = null;
    let editing = null;
    let activityReference = null;
    let activityCursor = null;
    let activityRequest = 0;

    function formatTime(value) {
        return value ? new Date(value).toLocaleString('he-IL', { timeZone: globalThis.systemTimeZone }) : 'לא ידוע';
    }

    function makeButton(text, label, handler) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.setAttribute('aria-label', label);
        button.addEventListener('click', handler);
        return button;
    }

    function openEditor(device) {
        editing = device ? { id: device.id, reference: device.reference } : null;
        username.value = device ? device.id : '';
        password.value = '';
        editorTitle.textContent = device ? `עריכת יחידה: ${device.id}` : 'הוספת יחידה';
        accountStatus.textContent = '';
        editor.hidden = false;
        username.focus();
    }

    function closeEditor() {
        editing = null;
        password.value = '';
        editor.hidden = true;
    }

    function renderDevices() {
        list.replaceChildren();
        const filter = search.value.toLowerCase();
        const visible = devices.filter(device => device.id.toLowerCase().includes(filter));
        if (!visible.length && devices.length) {
            const empty = document.createElement('li');
            empty.textContent = 'לא נמצאו יחידות התואמות לחיפוש.';
            list.append(empty);
        }
        for (const device of visible) {
            const row = document.createElement('li');
            row.className = 'hardwareUnit';
            const header = document.createElement('div');
            header.className = 'hardwareUnitHeader';
            const name = document.createElement('span');
            name.className = 'hardwareUnitName';
            name.dir = 'auto';
            name.textContent = device.id;
            const connection = document.createElement('span');
            connection.className = device.connected ? 'hardwareUnitState is-connected' : 'hardwareUnitState';
            connection.textContent = device.connected ? 'מחוברת' : 'לא מחוברת';
            header.append(name, connection);
            if (device.needsPassword) {
                const warning = document.createElement('span');
                warning.textContent = 'נדרשת סיסמה חדשה';
                header.append(warning);
            }
            row.append(header);
            const details = document.createElement('div');
            details.className = 'hardwareUnitDetails';
            for (const text of [
                `נראתה לאחרונה: ${formatTime(device.lastSeen)}`,
                `חיבור אחרון: ${formatTime(device.lastConnectedAt)}`,
                `ניתוק אחרון: ${formatTime(device.lastDisconnectedAt)}`,
                device.firmware ? `קושחה: ${device.firmware.version} (${device.firmware.board}); יכולות: ${
                    device.firmware.capabilities.length ? device.firmware.capabilities.join(', ') : 'לא דווחו'}` :
                    device.connected ? 'גרסת קושחה לא ידועה; ייתכן שנדרש עדכון.' : 'גרסת קושחה: לא ידועה',
                `נוצרה: ${formatTime(device.createdAt)}`,
                `חיבורים מוצלחים: ${device.connectionCount}`
            ]) {
                const item = document.createElement('span');
                item.textContent = text;
                details.append(item);
            }
            row.append(details);
            const controls = document.createElement('div');
            controls.className = 'staff-actions';
            controls.append(makeButton('עריכה', `עריכת יחידה ${device.id}`, () => openEditor(device)));
            if (device.canRevealPassword) {
                const shown = revealed.get(device.reference);
                controls.append(makeButton(shown ? 'הסתרת סיסמה' : 'הצגת סיסמה',
                    `${shown ? 'הסתרת' : 'הצגת'} סיסמה של ${device.id}`,
                    () => shown ? hidePassword(device.reference) : revealPassword(device)));
                if (shown) {
                    const value = document.createElement('span');
                    value.className = 'hardwareUnitPassword';
                    value.dir = 'ltr';
                    value.textContent = shown.value;
                    controls.append(value);
                }
            } else {
                const unavailable = document.createElement('span');
                unavailable.textContent = 'הסיסמה הישנה אינה זמינה להצגה; יש להגדיר סיסמה חדשה.';
                controls.append(unavailable);
            }
            controls.append(makeButton('פעילות', `פעילות היחידה ${device.id}`, () => openActivity(device)));
            controls.append(makeButton('מחיקה', `מחיקת יחידה ${device.id}`, () => deleteAccount(device)));
            const stop = makeButton('עצירה וניקוי התור', `עצירת היחידה ${device.id}`, async () => {
                if (!await window.uiConfirm(`לעצור את ${device.id} ולנקות את כל הפעולות הממתינות לה?`, { danger: true })) return;
                stop.disabled = true;
                try {
                    const response = await fetch('/manage/interactions/stop', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ id: device.reference })
                    });
                    if (!response.ok) throw new Error('Unable to stop controller');
                    status.textContent = 'הבקר אישר עצירה והתור נוקה.';
                } catch (error) {
                    status.textContent = 'העצירה לא אושרה. בדקו חיבור וגרסת קושחה.';
                } finally {
                    stop.disabled = !device.connected;
                }
            });
            stop.disabled = !device.connected;
            controls.append(stop);
            row.append(controls);
            list.append(row);
        }
    }

    async function loadHardwareDevices(silent = false, afterCurrent = false) {
        if (pendingLoad) {
            await pendingLoad;
            if (afterCurrent) return loadHardwareDevices(silent);
            return;
        }
        let finishLoad;
        pendingLoad = new Promise(resolve => { finishLoad = resolve; });
        refresh.disabled = true;
        if (!silent) status.textContent = 'טוען יחידות...';
        try {
            const response = await fetch('/manage/hardware/devices', { cache: 'no-store' });
            if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) {
                throw new Error('Unable to load hardware devices');
            }
            const data = await response.json();
            devices = data.devices;
            for (const reference of revealed.keys()) {
                if (!devices.some(device => device.reference === reference)) revealed.delete(reference);
            }
            if (activityReference !== null && !devices.some(device => device.reference === activityReference)) closeActivity();
            if (!list.contains(document.activeElement)) renderDevices();
            if (!data.enabled) {
                status.textContent = 'חיבור חומרה אינו מוגדר בשרת.';
            } else if (!devices.length) {
                status.textContent = 'לא הוגדרו יחידות חומרה.';
            } else {
                const connected = devices.filter(device => device.connected).length;
                status.textContent = `${connected} מתוך ${devices.length} יחידות מחוברות.`;
            }
            if (data.persistenceError) status.textContent += ' לא ניתן לשמור את פרטי החיבור; בדקו את השרת.';
        } catch (error) {
            console.error('Unable to load hardware devices:', error);
            devices = [];
            revealed.clear();
            revealRequests.clear();
            list.replaceChildren();
            status.textContent = 'לא ניתן לטעון יחידות חומרה. נסו לרענן.';
        } finally {
            refresh.disabled = false;
            pendingLoad = null;
            finishLoad();
        }
    }

    async function saveAccount(event) {
        event.preventDefault();
        const current = editing;
        const name = username.value;
        const secret = password.value;
        if (!/^[a-zA-Z0-9_-]{1,32}$/.test(name)) {
            accountStatus.textContent = 'שם המשתמש חייב להכיל 1–32 אותיות באנגלית, ספרות, מקף או קו תחתון.';
            return;
        }
        if ((!current || secret) && (!/^[\x20-\x7e]{4,64}$/.test(secret) || !secret.trim())) {
            accountStatus.textContent = 'הסיסמה חייבת להכיל 4–64 תווים באנגלית, ספרות או סימנים.';
            return;
        }
        if (current && (name !== current.id || secret) &&
            !await window.uiConfirm('שינוי שם המשתמש או הסיסמה ינתק את היחידה. יש לעדכן את הפרטים גם ביחידה. להמשיך?')) return;
        const controls = [add, save, cancel, username, password];
        controls.forEach(control => { control.disabled = true; });
        accountStatus.textContent = 'שומר...';
        try {
            const body = current
                ? { username: current.id, newUsername: name, ...(secret ? { password: secret } : {}) }
                : { username: name, password: secret };
            const response = await fetch(`/manage/hardware/account-${current ? 'update' : 'create'}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            if (!response.ok) {
                const messages = { 400: 'שם המשתמש או הסיסמה אינם תקינים.', 403: 'אין הרשאה לשנות יחידות.',
                    404: 'היחידה לא נמצאה.', 409: 'שם המשתמש כבר קיים או שמספר היחידות המרבי הושג.',
                    503: 'ניהול היחידות אינו זמין או שמפתח הסיסמאות חסר.' };
                accountStatus.textContent = messages[response.status] || 'לא ניתן לשמור את היחידה.';
                return;
            }
            if (current) {
                revealed.delete(current.reference);
                revealRequests.delete(current.reference);
            }
            if (secret) {
                flashUsername.value = name;
                flashPassword.value = secret;
                accountStatus.textContent = 'היחידה נשמרה והפרטים הועתקו לשדות ההתקנה. עדכנו גם את היחידה.';
            } else {
                if (current && current.id !== name && flashUsername.value === current.id) {
                    flashUsername.value = name;
                    flashPassword.value = '';
                }
                accountStatus.textContent = 'היחידה נשמרה.';
            }
            closeEditor();
            await loadHardwareDevices(false, true);
        } catch (error) {
            console.error('Unable to save hardware account');
            accountStatus.textContent = 'לא ניתן לשמור את היחידה. נסו שוב.';
        } finally {
            controls.forEach(control => { control.disabled = false; });
        }
    }

    async function deleteAccount(device) {
        if (!await window.uiConfirm(`מחיקת היחידה ${device.id} תנתק אותה ותמנע ממנה להתחבר. להמשיך?`, { danger: true })) return;
        try {
            const response = await fetch('/manage/hardware/account-delete', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: device.id })
            });
            if (!response.ok) throw new Error('Unable to delete hardware account');
            revealed.delete(device.reference);
            revealRequests.delete(device.reference);
            if (flashUsername.value === device.id) {
                flashUsername.value = '';
                flashPassword.value = '';
            }
            if (editing?.reference === device.reference) closeEditor();
            accountStatus.textContent = 'היחידה נמחקה.';
            await loadHardwareDevices(false, true);
            renderDevices();
        } catch (error) {
            console.error('Unable to delete hardware account');
            accountStatus.textContent = 'לא ניתן למחוק את היחידה. נסו שוב.';
        }
    }

    function hidePassword(reference) {
        revealed.delete(reference);
        renderDevices();
    }

    async function revealPassword(device) {
        const request = {};
        revealRequests.set(device.reference, request);
        try {
            const response = await fetch('/manage/hardware/account-reveal', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: device.id }), cache: 'no-store'
            });
            if (!response.ok) throw new Error('Unable to reveal hardware password');
            const result = await response.json();
            if (document.hidden || revealRequests.get(device.reference) !== request ||
                !devices.some(item => item.reference === device.reference && item.id === device.id)) return;
            const shown = { value: result.password };
            revealed.set(device.reference, shown);
            renderDevices();
            window.setTimeout(() => {
                if (revealed.get(device.reference) === shown) hidePassword(device.reference);
            }, 30000);
        } catch (error) {
            console.error('Unable to reveal hardware password');
            accountStatus.textContent = 'לא ניתן להציג את הסיסמה. אם היא הוגדרה בעבר, יש להגדיר אותה מחדש.';
        } finally {
            if (revealRequests.get(device.reference) === request) revealRequests.delete(device.reference);
        }
    }

    function closeActivity() {
        activityRequest++;
        activityReference = null;
        activityCursor = null;
        activityPanel.hidden = true;
    }

    function openActivity(device) {
        activityReference = device.reference;
        activityCursor = null;
        activityTitle.textContent = `פעילות היחידה: ${device.id}`;
        activityList.replaceChildren();
        activityMore.hidden = true;
        activityPanel.hidden = false;
        loadActivity(false);
    }

    async function loadActivity(append) {
        const request = ++activityRequest;
        const reference = activityReference;
        const cursor = append ? `/${activityCursor}` : '';
        activityMore.disabled = true;
        activityStatus.textContent = 'טוען פעילות...';
        try {
            const response = await fetch(`/manage/hardware/activity/${reference}${cursor}`, { cache: 'no-store' });
            if (!response.ok) throw new Error('Unable to load hardware activity');
            const data = await response.json();
            if (request !== activityRequest) return;
            if (!append) activityList.replaceChildren();
            const labels = { authenticated: 'התחברות', denied: 'ניסיון חיבור נדחה', connection_closed: 'החיבור נסגר' };
            for (const event of data.events) {
                const item = document.createElement('li');
                item.textContent = `${formatTime(event.time)} — ${labels[event.outcome] || 'פעילות'}`;
                activityList.append(item);
            }
            activityCursor = data.nextBefore;
            activityMore.hidden = !activityCursor;
            activityStatus.textContent = activityList.children.length ? '' :
                (activityCursor ? 'לא נמצאה פעילות בדף זה; אפשר לטעון פעילות קודמת.' : 'אין פעילות מתועדת ליחידה.');
        } catch (error) {
            if (request !== activityRequest) return;
            console.error('Unable to load hardware activity');
            activityStatus.textContent = 'לא ניתן לטעון את הפעילות. נסו שוב.';
        } finally {
            if (request === activityRequest) activityMore.disabled = false;
        }
    }

    add.addEventListener('click', () => openEditor(null));
    cancel.addEventListener('click', closeEditor);
    form.addEventListener('submit', saveAccount);
    search.addEventListener('input', renderDevices);
    list.addEventListener('focusout', () => window.setTimeout(() => {
        if (!list.contains(document.activeElement)) renderDevices();
    }, 0));
    activityMore.addEventListener('click', () => loadActivity(true));
    activityClose.addEventListener('click', closeActivity);
    refresh.addEventListener('click', () => loadHardwareDevices());
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            revealed.clear();
            revealRequests.clear();
            renderDevices();
        }
    });
    window.setInterval(() => {
        if (!document.hidden && hardware.style.display === 'block') loadHardwareDevices(true);
    }, 5000);
    window.loadHardwareDevices = loadHardwareDevices;
}());
