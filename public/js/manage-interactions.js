(function () {
    const page = document.getElementById('interactions');
    const list = document.getElementById('interactionList');
    const status = document.getElementById('interactionStatus');
    const form = document.getElementById('interactionForm');
    const title = document.getElementById('interactionTitle');
    const name = document.getElementById('interactionName');
    const device = document.getElementById('interactionDevice');
    const trigger = document.getElementById('interactionTrigger');
    const customer = document.getElementById('interactionCustomer');
    const product = document.getElementById('interactionProduct');
    const enabled = document.getElementById('interactionEnabled');
    const steps = document.getElementById('interactionSteps');
    const template = document.getElementById('interactionStepTemplate');
    let editing;
    let rules = [];
    let devices = [];
    let pendingLoad = null;

    function updateDeviceField() {
        const hasHardware = Array.from(steps.children).some(step => step.querySelector('[name="type"]').value !== 'spotify');
        document.getElementById('interactionDeviceField').hidden = !hasHardware;
        device.disabled = !hasHardware;
    }

    function addStep(value = {}, target = '', parallel = false) {
        if (steps.children.length >= 10) {
            status.textContent = 'אפשר להוסיף עד 10 שלבים.';
            return;
        }
        const element = template.content.firstElementChild.cloneNode(true);
        const targetSelect = element.querySelector('[name="deviceRef"]');
        targetSelect.add(new Option('בקר ברירת המחדל', ''));
        for (const unit of devices) {
            targetSelect.add(new Option(`${unit.id}${unit.connected ? ' (מחובר)' : ' (לא מחובר)'}`, String(unit.reference)));
        }
        targetSelect.value = target ? String(target) : '';
        element.querySelector('[name="parallel"]').value = parallel ? 'yes' : 'no';
        const defaults = { type: 'digital-output', pin: 18, greenPin: '', bluePin: '', activeLevel: 1,
            duration: 3000, repeats: 4, pause: 1000, mode: 'pulse', ledCount: 30, color: '#00ff00', fade: 0 };
        for (const [field, number] of Object.entries({ ...defaults, ...value })) {
            const input = element.querySelector(`[name="${field}"]`);
            if (input) input.value = ['duration', 'pause', 'fade'].includes(field) ? number / 1000 : number;
        }
        for (const field of ['duration', 'pause', 'fade']) {
            const input = element.querySelector(`[name="${field}"]`);
            const original = value[field];
            const updateStep = () => {
                const unchangedLegacy = Number.isInteger(original) && original % 100 !== 0 &&
                    Number(input.value) === original / 1000;
                input.step = unchangedLegacy ? 'any' : '0.1';
            };
            input.addEventListener('input', updateStep);
            updateStep();
        }
        const type = element.querySelector('[name="type"]');
        const mode = element.querySelector('[name="mode"]');
        const spotifyAction = element.querySelector('[name="spotifyAction"]');
        const updateFields = () => {
            for (const field of element.querySelectorAll('[data-output-types], [data-timed], [data-spotify-value]')) {
                const types = field.getAttribute('data-output-types');
                const visible = types ? types.split(' ').includes(type.value) ||
                    (types === 'spotify-control' && type.value === 'spotify' && spotifyAction.value !== 'customer-track') : field.hasAttribute('data-spotify-value') ?
                    type.value === 'spotify' && ['volume', 'seek', 'shuffle', 'repeat', 'context', 'queue'].includes(spotifyAction.value) :
                    type.value !== 'spotify' && (type.value !== 'relay' || mode.value === 'pulse');
                field.hidden = !visible;
                field.querySelector('input, select').disabled = !visible;
            }
            updateDeviceField();
        };
        type.addEventListener('change', updateFields);
        mode.addEventListener('change', updateFields);
        spotifyAction.addEventListener('change', updateFields);
        updateFields();
        element.querySelector('[data-remove-step]').addEventListener('click', () => {
            element.remove();
            updateDeviceField();
        });
        steps.append(element);
        updateDeviceField();
    }

    function edit(rule) {
        editing = rule?.id;
        title.textContent = rule ? 'עריכת אינטראקציה' : 'אינטראקציה חדשה';
        name.value = rule?.name || '';
        device.value = rule?.deviceRef ? String(rule.deviceRef) : '';
        trigger.value = rule?.trigger || 'order';
        customer.value = rule?.filters.customerId ?? '';
        product.value = rule?.filters.productId ?? '';
        enabled.checked = rule ? rule.enabled : false;
        steps.replaceChildren();
        if (rule?.groups) {
            rule.groups.forEach(group => group.forEach((action, index) => {
                if (action.kind === 'device') addStep(action.output, action.deviceRef, index > 0);
                else addStep({ type: 'spotify', name: action.name || '', spotifyAction: action.control.action,
                    spotifyValue: action.control.value ?? '', spotifyDevice: action.control.deviceId || '' }, '', index > 0);
            }));
        } else if (rule) rule.steps.forEach(step => addStep(step)); else addStep();
        form.hidden = false;
        status.textContent = '';
        name.focus();
    }

    function render() {
        list.replaceChildren();
        for (const rule of rules) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            const states = { running: 'פועל', succeeded: 'הושלם', failed: 'נכשל' };
            const errors = {
                'device-offline': 'הבקר אינו מחובר', 'device-busy': 'הבקר תפוס',
                'device-send-failed': 'שליחת הפקודה נכשלה', 'device-timeout': 'לא התקבל אישור מהבקר',
                'device-rejected': 'הבקר דחה את הפין או את ההגדרות', 'device-disconnected': 'הבקר נותק',
                'device-unsupported': 'נדרש עדכון קושחה לבקר',
                'invalid-output': 'הגדרות היציאה אינן תקינות', expired: 'זמן ההמתנה הסתיים',
                disabled: 'האינטראקציה שונתה או כובתה', 'queue-full': 'התור מלא', 'audit-failed': 'רישום הפעולה נכשל',
                'device-stopped': 'נעצרה', 'safety-stop-failed': 'עצירת הבקר אחרי כשל לא אושרה',
                'spotify-busy': 'ספוטיפיי תפוס', 'spotify-unavailable': 'ספוטיפיי אינו מחובר',
                'spotify-queue-failed': 'לא ניתן לשמור את הבקשה בתור ספוטיפיי',
                'spotify-volume-limit': 'עוצמת השמע חורגת מהמותר',
                'spotify-order-or-playlist-missing': 'ההזמנה אינה קיימת או שללקוח אין פלייליסט מועדף'
            };
            const state = rule.status ? ` — ${states[rule.status.state] || 'לא ידוע'}${rule.status.error ? ` (${errors[rule.status.error] || 'שגיאת שרת'})` : ''}` : '';
            const queued = rule.queued ? ` — ממתינות: ${rule.queued}` : '';
            label.textContent = `${rule.name} — ${rule.enabled ? 'פעיל' : 'כבוי'}${state}${queued} `;
            const editButton = document.createElement('button');
            editButton.type = 'button';
            editButton.textContent = 'עריכה';
            editButton.addEventListener('click', () => edit(rule));
            const testButton = document.createElement('button');
            testButton.type = 'button';
            testButton.textContent = 'בדיקה';
            if (rule.groups?.flat().some(action => action.kind === 'spotify' && action.control.action === 'customer-track')) {
                testButton.disabled = true;
                testButton.title = 'פעולה זו דורשת הזמנה אמיתית של לקוח.';
            }
            testButton.addEventListener('click', async () => {
                if (!window.confirm(`להפעיל לבדיקה את ${rule.name}?`)) return;
                testButton.disabled = true;
                try {
                    await post('test', { id: rule.id });
                    if (await load(true)) status.textContent = 'הבדיקה נוספה לתור.';
                } catch (error) {
                    status.textContent = 'לא ניתן להוסיף בדיקה לתור.';
                } finally {
                    testButton.disabled = false;
                }
            });
            const references = rule.groups ? [...new Set(rule.groups.flat().filter(action => action.kind === 'device')
                .map(action => action.deviceRef))] : [rule.deviceRef];
            const stopButtons = references.map(reference => {
                const stopButton = document.createElement('button');
                stopButton.type = 'button';
                const unit = devices.find(item => item.reference === reference);
                stopButton.textContent = references.length > 1 ? `עצירת בקר ${unit?.id || reference}` : 'עצירת הבקר וניקוי התור';
                stopButton.addEventListener('click', async () => {
                    if (!window.confirm('לעצור את הבקר ולבטל את כל רצפי הפעולות המשתמשים בו?')) return;
                    stopButton.disabled = true;
                    try {
                        await post('stop', { id: reference });
                        if (await load(true)) status.textContent = 'הבקר אישר עצירה והתור נוקה.';
                    } catch (error) {
                        status.textContent = 'העצירה לא אושרה. בדקו חיבור וגרסת קושחה.';
                    } finally {
                        stopButton.disabled = false;
                    }
                });
                return stopButton;
            });
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'מחיקה';
            remove.addEventListener('click', async () => {
                if (!window.confirm(`למחוק את האינטראקציה ${rule.name}?`)) return;
                try {
                    await post('delete', { id: rule.id });
                    if (editing === rule.id) form.hidden = true;
                    await load(true);
                    render();
                } catch (error) {
                    status.textContent = 'לא ניתן למחוק את האינטראקציה.';
                }
            });
            item.append(label, editButton, testButton, ...stopButtons, remove);
            list.append(item);
        }
    }

    async function post(action, body) {
        const response = await fetch(`/manage/interactions/${action}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error('Interaction request failed');
    }

    async function load(afterCurrent = false) {
        if (pendingLoad) {
            await pendingLoad;
            return afterCurrent ? load() : true;
        }
        let finishLoad;
        pendingLoad = new Promise(resolve => { finishLoad = resolve; });
        try {
            const response = await fetch('/manage/interactions/rules', { cache: 'no-store' });
            if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) {
                throw new Error('Unable to load interactions');
            }
            const data = await response.json();
            rules = data.rules;
            devices = data.devices;
            const selected = device.value;
            device.replaceChildren(new Option('בחרו בקר', ''));
            for (const unit of devices) {
                const version = unit.firmware ? `, ${unit.firmware.board} ${unit.firmware.version}` : '';
                device.add(new Option(`${unit.id}${unit.connected ? ` (מחובר${version})` : ' (לא מחובר)'}`, String(unit.reference)));
            }
            device.value = selected;
            if (!list.contains(document.activeElement)) render();
            status.textContent = data.enabled ? (rules.length ? '' : 'עדיין לא הוגדרו אינטראקציות.') : 'אינטראקציות אינן זמינות בשרת.';
            return true;
        } catch (error) {
            console.error('Unable to load interactions');
            rules = [];
            list.replaceChildren();
            status.textContent = 'לא ניתן לטעון אינטראקציות. נסו לרענן.';
            return false;
        } finally {
            pendingLoad = null;
            finishLoad();
        }
    }

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const values = Array.from(steps.children, step => {
            const value = field => step.querySelector(`[name="${field}"]`).value;
            const type = value('type');
            const parallel = value('parallel') === 'yes';
            const target = Number(value('deviceRef') || device.value);
            if (type === 'spotify') {
                const action = value('spotifyAction');
                const raw = value('spotifyValue').trim();
                let argument;
                if (['volume', 'seek'].includes(action)) argument = raw === '' ? NaN : Number(raw);
                else if (action === 'shuffle') argument = raw === 'true' ? true : raw === 'false' ? false : raw;
                else if (['repeat', 'context', 'queue'].includes(action)) argument = raw;
                return { parallel, action: { kind: 'spotify', ...(value('name').trim() ? { name: value('name').trim() } : {}),
                    control: { action, ...(argument === undefined ? {} : { value: argument }),
                        ...(action !== 'customer-track' && value('spotifyDevice').trim() ? { deviceId: value('spotifyDevice').trim() } : {}) } } };
            }
            const mode = value('mode');
            const result = { ...(value('name').trim() ? { name: value('name').trim() } : {}),
                type, pin: Number(value('pin')) };
            if (type !== 'addressable-rgb') result.activeLevel = Number(value('activeLevel'));
            if (type === 'relay') result.mode = mode;
            if (type !== 'relay' || mode === 'pulse') {
                result.duration = Math.round(Number(value('duration')) * 1000);
                result.repeats = Number(value('repeats'));
                result.pause = Math.round(Number(value('pause')) * 1000);
            }
            if (type === 'analog-rgb' || type === 'addressable-rgb') {
                result.color = value('color');
                result.fade = Math.round(Number(value('fade')) * 1000);
            }
            if (type === 'analog-rgb') {
                result.greenPin = Number(value('greenPin'));
                result.bluePin = Number(value('bluePin'));
            }
            if (type === 'addressable-rgb') result.ledCount = Number(value('ledCount'));
            return { parallel, action: { kind: 'device', deviceRef: target, output: result }, explicit: Boolean(value('deviceRef')) };
        });
        if (!values.length) {
            status.textContent = 'יש להוסיף לפחות שלב אחד.';
            return;
        }
        const advanced = values.some((value, index) => value.action.kind === 'spotify' || value.explicit || (index > 0 && value.parallel));
        const groups = [];
        for (const [index, value] of values.entries()) {
            if (!index || !value.parallel) groups.push([]);
            groups[groups.length - 1].push(value.action);
        }
        for (const group of groups) {
            const targets = new Set();
            for (const action of group) {
                if (action.kind === 'device' && !action.deviceRef) {
                    status.textContent = 'בחרו בקר לכל פעולת בקר, או בקר ברירת מחדל.';
                    return;
                }
                const target = action.kind === 'device' ? `device:${action.deviceRef}` : 'spotify';
                if (targets.has(target)) {
                    status.textContent = 'באותה קבוצה אפשר לבחור כל בקר וספוטיפיי פעם אחת בלבד.';
                    return;
                }
                targets.add(target);
            }
        }
        const controls = [document.getElementById('interactionNew'), ...form.querySelectorAll('input, select, button')];
        const disabled = controls.map(control => control.disabled);
        controls.forEach(control => { control.disabled = true; });
        try {
            await post('save', { ...(editing === undefined ? {} : { id: editing }), rule: {
                name: name.value, enabled: enabled.checked, trigger: trigger.value,
                filters: { customerId: customer.value ? Number(customer.value) : null,
                    productId: product.value ? Number(product.value) : null },
                ...(advanced ? { groups } : { deviceRef: Number(device.value), steps: values.map(value => value.action.output) })
            } });
            form.hidden = true;
            if (await load(true)) status.textContent = 'האינטראקציה נשמרה.';
        } catch (error) {
            status.textContent = 'לא ניתן לשמור. בדקו את השדות, הפין, משך השלבים והבקר.';
        } finally {
            controls.forEach((control, index) => { control.disabled = disabled[index]; });
        }
    });
    document.getElementById('interactionNew').addEventListener('click', () => edit(null));
    document.getElementById('interactionCancel').addEventListener('click', () => { form.hidden = true; });
    document.getElementById('interactionAddStep').addEventListener('click', () => addStep());
    document.getElementById('interactionRefresh').addEventListener('click', load);
    window.setInterval(() => {
        if (!document.hidden && page.style.display === 'block' && form.hidden) load();
    }, 5000);
    window.loadInteractions = load;
}());
