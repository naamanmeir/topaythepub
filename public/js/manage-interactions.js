(function () {
    const page = document.getElementById('interactions');
    const list = document.getElementById('interactionList');
    const status = document.getElementById('interactionStatus');
    const form = document.getElementById('interactionForm');
    const title = document.getElementById('interactionTitle');
    const name = document.getElementById('interactionName');
    const hardwareDestination = document.getElementById('interactionHardware');
    const spotifyDestination = document.getElementById('interactionSpotify');
    const messageDestination = document.getElementById('interactionMessage');
    const audioDestination = document.getElementById('interactionAudio');
    const device = document.getElementById('interactionDevice');
    const trigger = document.getElementById('interactionTrigger');
    const threshold = document.getElementById('interactionThreshold');
    const messageMatch = document.getElementById('interactionMessageMatch');
    const messageAudience = document.getElementById('interactionMessageAudience');
    const schedule = document.getElementById('interactionSchedule');
    const scheduleTime = document.getElementById('interactionScheduleTime');
    const scheduleDays = document.getElementById('interactionScheduleDays');
    const customer = document.getElementById('interactionCustomer');
    const customerPicker = window.createCustomerPicker({ input: customer,
        results: document.getElementById('interactionCustomerResults'), status });
    const product = document.getElementById('interactionProduct');
    const enabled = document.getElementById('interactionEnabled');
    const steps = document.getElementById('interactionSteps');
    const template = document.getElementById('interactionStepTemplate');
    let editing;
    let rules = [];
    let devices = [];
    let rgbStrips = [];
    let audioClips = [];
    let audioUsersRequest;
    const sourceTriggers = ['order', 'order_total', 'order_count', 'order_delete', 'kiosk_login', 'kiosk_logout'];
    let testCustomers = [];
    const ruleLabels = new Map();
    let pendingLoad = null;
    const orderTriggers = ['order', 'order_total', 'order_count'];
    const customerTriggers = [...orderTriggers, 'kiosk_login', 'kiosk_logout', 'first_registration', 'manager_personal', 'order_delete'];
    const messageTriggers = ['manager_personal', 'manager_board', 'manager_broadcast'];

    function updateTriggerFields() {
        const hasCustomer = customerTriggers.includes(trigger.value);
        const hasProduct = orderTriggers.includes(trigger.value) || trigger.value === 'low_stock';
        const hasThreshold = ['order_total', 'order_count', 'low_stock'].includes(trigger.value);
        document.getElementById('interactionCustomerField').hidden = !hasCustomer;
        customer.disabled = !hasCustomer;
        document.getElementById('interactionProductField').hidden = !hasProduct;
        product.disabled = !hasProduct;
        document.getElementById('interactionThresholdField').hidden = !hasThreshold;
        threshold.disabled = !hasThreshold;
        threshold.required = hasThreshold;
        threshold.min = trigger.value === 'order_count' ? '1' : '0';
        document.getElementById('interactionThresholdLabel').textContent =
            trigger.value === 'order_total' ? 'סכום מינימלי' :
                trigger.value === 'order_count' ? 'כל כמה הזמנות' : 'סף מלאי';
        const hasMessage = messageTriggers.includes(trigger.value);
        document.getElementById('interactionMessageMatchField').hidden = !hasMessage;
        messageMatch.disabled = !hasMessage;
        messageMatch.maxLength = trigger.value === 'manager_board' ? 400 : trigger.value === 'manager_personal' ? 1000 : 2000;
        document.getElementById('interactionMessageAudienceField').hidden = trigger.value !== 'manager_broadcast';
        messageAudience.disabled = trigger.value !== 'manager_broadcast';
        schedule.hidden = trigger.value !== 'schedule';
        schedule.disabled = schedule.hidden;
        scheduleTime.required = !schedule.hidden;
        for (const step of steps.children) {
            const source = Array.from(step.querySelector('[name="audioTarget"]')?.options || [])
                .find(option => option.value === 'source');
            if (source) source.disabled = !sourceTriggers.includes(trigger.value);
            for (const option of step.querySelector('[name="spotifyAction"]').options || []) {
                if (['customer-track', 'customer-preference'].includes(option.value)) option.disabled = !hasCustomer;
            }
        }
    }

    function updateDestinations() {
        document.getElementById('interactionDeviceField').hidden = !hardwareDestination.checked;
        device.disabled = !hardwareDestination.checked;
        document.getElementById('interactionAddHardware').hidden = !hardwareDestination.checked;
        document.getElementById('interactionAddSpotify').hidden = !spotifyDestination.checked;
        document.getElementById('interactionAddMessage').hidden = !messageDestination.checked;
        document.getElementById('interactionSpotifyHelp').hidden = !spotifyDestination.checked;
        document.getElementById('interactionMessageHelp').hidden = !messageDestination.checked;
        document.getElementById('interactionAddAudio').hidden = !audioDestination.checked;
        document.getElementById('interactionAudioHelp').hidden = !audioDestination.checked;
    }

    function audioUsers() {
        audioUsersRequest ||= (async () => {
            const response = await fetch('/manage/status/audio/users', { cache: 'no-store' });
            if (!response.ok) throw new Error('Unable to load audio users');
            return (await response.json()).users;
        })().catch(error => {
            audioUsersRequest = undefined;
            throw error;
        });
        return audioUsersRequest;
    }

    function setupAudioCustomers(element, ids) {
        const input = element.querySelector('[name="audioCustomer"]');
        const chosen = element.querySelector('[data-audio-selected]');
        const selected = new Map(ids.map(id => [id, 'טוען...']));
        const draw = () => chosen.replaceChildren(...Array.from(selected, ([id, label]) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.textContent = `${label} ✕`;
            chip.addEventListener('click', () => { selected.delete(id); draw(); });
            return chip;
        }));
        const label = user => user.name + (user.nick && user.nick !== user.name ? ` (${user.nick})` : '');
        const picker = window.createCustomerPicker({ input, results: element.querySelector('[data-audio-results]'), status,
            search: async query => (await audioUsers()).filter(user =>
                label(user).toLocaleLowerCase().includes(query.toLocaleLowerCase())),
            onSelect: async id => {
                picker.setCustomer(null);
                try {
                    const user = (await audioUsers()).find(item => item.id === id);
                    selected.set(id, label(user));
                    draw();
                } catch (error) {
                    status.textContent = 'לא ניתן להוסיף את הלקוח.';
                }
            } });
        element.audioCustomers = selected;
        draw();
        if (ids.length) audioUsers().then(users => {
            for (const id of selected.keys()) {
                const user = users.find(item => item.id === id);
                selected.set(id, user ? label(user) : 'לקוח שאינו רשום עוד');
            }
            draw();
        }).catch(() => { status.textContent = 'לא ניתן לטעון את שמות הלקוחות.'; });
    }

    function removeSteps(removed) {
        let group = 0;
        let previousGroup = -1;
        Array.from(steps.children).forEach((step, index) => {
            const parallel = step.querySelector('[name="parallel"]');
            if (index && parallel.value !== 'yes') group++;
            if (removed.includes(step)) step.remove();
            else {
                parallel.value = group === previousGroup ? 'yes' : 'no';
                previousGroup = group;
            }
        });
    }

    function addStep(value = {}, target = '', parallel = false) {
        if (steps.children.length >= 10) {
            status.textContent = 'אפשר להוסיף עד 10 שלבים.';
            return false;
        }
        const element = template.content.firstElementChild.cloneNode(true);
        const type = element.querySelector('[name="type"]');
        const isSpotify = value.type === 'spotify';
        const isMessage = value.type === 'message';
        const isAudio = value.type === 'audio';
        element.querySelector('[data-step-legend]').textContent = isSpotify ? 'פעולת Spotify' : isMessage ? 'הודעה' :
            isAudio ? 'קטע שמע' : 'פעולת חומרה';
        for (const option of type.options) {
            if (option.value === 'speaker') continue;
            const allowed = isSpotify ? option.value === 'spotify' : isMessage ? option.value === 'message' :
                isAudio ? option.value === 'audio' : !['spotify', 'message', 'audio'].includes(option.value);
            option.hidden = !allowed;
            option.disabled = !allowed;
        }
        const targetSelect = element.querySelector('[name="deviceRef"]');
        targetSelect.add(new Option('בקר ברירת המחדל', ''));
        for (const unit of devices) {
            targetSelect.add(new Option(`${unit.id}${unit.connected ? ' (מחובר)' : ' (לא מחובר)'}`, String(unit.reference)));
        }
        const stripSelect = element.querySelector('[name="rgbStrip"]');
        if (stripSelect) {
            stripSelect.add(new Option('בחרו פס', ''));
            for (const strip of rgbStrips) stripSelect.add(new Option(strip.name, String(strip.id)));
        }
        const audioSelect = element.querySelector('[name="audioClip"]');
        if (audioSelect) {
            audioSelect.add(new Option('בחרו קטע', ''));
            for (const clip of audioClips) audioSelect.add(new Option(clip.name, clip.id));
            if (value.audioClip && !audioClips.some(clip => clip.id === value.audioClip)) value.audioClip = '';
        }
        targetSelect.value = target ? String(target) : '';
        element.querySelector('[name="parallel"]').value = parallel ? 'yes' : 'no';
        const defaults = { type: isSpotify ? 'spotify' : isMessage ? 'message' : isAudio ? 'audio' : 'digital-output',
            audioTarget: 'all',
            pin: 18, greenPin: '', bluePin: '', activeLevel: 1,
            duration: 3000, repeats: 4, pause: 1000, mode: 'pulse', ledCount: 30, color: '#00ff00', fade: 0,
            spotifyTiming: 'next' };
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
        const mode = element.querySelector('[name="mode"]');
        const spotifyAction = element.querySelector('[name="spotifyAction"]');
        const spotifyChoice = element.querySelector('[name="spotifyChoice"]');
        const spotifyValue = element.querySelector('[name="spotifyValue"]');
        const spotifyDevice = element.querySelector('[name="spotifyDevice"]');
        const audioTarget = element.querySelector('[name="audioTarget"]');
        if (isAudio && audioTarget) setupAudioCustomers(element, value.audioCustomers || []);
        if (value.spotifyValue !== undefined) spotifyChoice.value = String(value.spotifyValue);
        const valueLabel = element.querySelector('[data-spotify-value-label]');
        const updateFields = () => {
            for (const option of spotifyChoice.options) {
                const allowed = spotifyAction.value === 'shuffle' ?
                    ['true', 'false'].includes(option.value) : ['off', 'track', 'context'].includes(option.value);
                option.hidden = !allowed;
                option.disabled = !allowed;
            }
            if (['shuffle', 'repeat'].includes(spotifyAction.value) &&
                !Array.from(spotifyChoice.options).some(option => option.value === spotifyChoice.value && !option.disabled)) {
                spotifyChoice.value = spotifyAction.value === 'shuffle' ? 'true' : 'off';
            }
            const labels = { volume: 'עוצמה (0–100)', seek: 'מיקום במילישניות',
                context: 'קישור או מזהה פלייליסט', queue: 'URI של שיר' };
            valueLabel.textContent = labels[spotifyAction.value] || 'ערך הפקודה';
            spotifyValue.type = ['volume', 'seek'].includes(spotifyAction.value) ? 'number' : 'text';
            spotifyValue.min = '0';
            spotifyValue.max = spotifyAction.value === 'volume' ? '100' : '';
            spotifyValue.step = '1';
            spotifyDevice.required = type.value === 'spotify' && spotifyAction.value === 'transfer';
            for (const field of element.querySelectorAll('[data-output-types], [data-timed], [data-spotify-value], [data-spotify-choice]')) {
                const types = field.getAttribute('data-output-types');
                const visible = types ? types.split(' ').includes(type.value) ||
                    (types === 'audio-customers' && type.value === 'audio' && audioTarget.value === 'customers') ||
                    (types === 'spotify-control' && type.value === 'spotify' && !['customer-track', 'customer-preference'].includes(spotifyAction.value)) ||
                    (types === 'spotify-customer-track' && type.value === 'spotify' && spotifyAction.value === 'customer-track') : field.hasAttribute('data-spotify-value') ?
                    type.value === 'spotify' && ['volume', 'seek', 'context', 'queue'].includes(spotifyAction.value) :
                    field.hasAttribute('data-spotify-choice') ?
                    type.value === 'spotify' && ['shuffle', 'repeat'].includes(spotifyAction.value) :
                    !['spotify', 'message', 'audio', 'customer-rgb'].includes(type.value) && (type.value !== 'relay' || mode.value === 'pulse');
                field.hidden = !visible;
                field.querySelector('input, select, textarea').disabled = !visible;
            }
        };
        type.addEventListener('change', updateFields);
        mode.addEventListener('change', updateFields);
        spotifyAction.addEventListener('change', updateFields);
        audioTarget?.addEventListener('change', updateFields);
        updateFields();
        element.querySelector('[data-remove-step]').addEventListener('click', () => {
            removeSteps([element]);
        });
        steps.append(element);
        updateTriggerFields();
        return true;
    }

    function edit(rule) {
        editing = rule?.id;
        title.textContent = rule ? 'עריכת אינטראקציה' : 'אינטראקציה חדשה';
        name.value = rule?.name || '';
        device.value = rule?.deviceRef ? String(rule.deviceRef) : '';
        trigger.value = rule?.trigger || 'order';
        customerPicker.load(rule?.filters.customerId);
        product.value = rule?.filters.productId ?? '';
        threshold.value = rule?.triggerConfig?.threshold ?? '';
        messageMatch.value = rule?.triggerConfig?.text || '';
        messageAudience.value = rule?.triggerConfig?.audience || 'any';
        scheduleTime.value = rule?.triggerConfig?.time || '';
        for (const day of scheduleDays.querySelectorAll('input')) {
            day.checked = rule?.triggerConfig?.days ? rule.triggerConfig.days.includes(Number(day.value)) : true;
        }
        updateTriggerFields();
        enabled.checked = rule ? rule.enabled : false;
        steps.replaceChildren();
        const actions = rule ? (rule.groups ? rule.groups.flat() : [{ kind: 'device' }]) : [];
        const kinds = new Set(actions.map(action => action.kind));
        hardwareDestination.checked = kinds.has('device') || kinds.has('customer-rgb');
        spotifyDestination.checked = kinds.has('spotify');
        messageDestination.checked = kinds.has('message');
        audioDestination.checked = kinds.has('audio');
        updateDestinations();
        if (rule?.groups) {
            rule.groups.forEach(group => group.forEach((action, index) => {
                if (action.kind === 'device') addStep(action.output, action.deviceRef, index > 0);
                else if (action.kind === 'customer-rgb') addStep({ type: 'customer-rgb', rgbStrip: action.stripId, name: action.name || '' }, '', index > 0);
                else if (action.kind === 'spotify') addStep({ type: 'spotify', name: action.name || '', spotifyAction: action.control.action,
                    spotifyValue: action.control.value ?? '', spotifyDevice: action.control.deviceId || '',
                    spotifyTiming: action.control.timing || 'next' }, '', index > 0);
                else if (action.kind === 'audio') addStep({ type: 'audio', name: action.name || '', audioClip: action.audioId,
                    audioTarget: action.target, audioCustomers: action.customerIds }, '', index > 0);
                else addStep({ type: 'message', name: action.name || '', messageDestination: action.destination,
                    messageText: action.text }, '', index > 0);
            }));
        } else if (rule) rule.steps.forEach(step => addStep(step));
        form.hidden = false;
        status.textContent = '';
        (rule ? name : hardwareDestination).focus();
    }

    function updateRuleLabel(label, rule) {
        const states = { running: 'פועל', succeeded: 'הושלם', failed: 'נכשל' };
        const errors = {
            'device-offline': 'הבקר אינו מחובר', 'device-busy': 'הבקר תפוס',
            'device-send-failed': 'שליחת הפקודה נכשלה', 'device-timeout': 'לא התקבל אישור מהבקר',
            'device-rejected': 'הבקר דחה את הפין או את ההגדרות', 'device-disconnected': 'הבקר נותק',
            'device-unsupported': 'נדרש עדכון קושחה לבקר',
            'missing-strip': 'פס התאורה שונה או נמחק',
            'invalid-output': 'הגדרות היציאה אינן תקינות', expired: 'זמן ההמתנה הסתיים',
            disabled: 'האינטראקציה שונתה או כובתה', 'queue-full': 'התור מלא', 'audit-failed': 'רישום הפעולה נכשל',
            'device-stopped': 'נעצרה', 'safety-stop-failed': 'עצירת הבקר אחרי כשל לא אושרה',
            'spotify-busy': 'ספוטיפיי תפוס', 'spotify-unavailable': 'ספוטיפיי אינו מחובר',
            'spotify-queue-failed': 'לא ניתן לשמור את הבקשה בתור ספוטיפיי',
            'spotify-volume-limit': 'עוצמת השמע חורגת מהמותר',
            'message-delivery-failed': 'שליחת ההודעה נכשלה או שאין מסכים מחוברים',
            'missing-audio': 'קטע השמע נמחק מהספרייה', 'audio-delivery-failed': 'ניגון קטע השמע נכשל',
            'spotify-order-or-playlist-missing': 'ההזמנה אינה קיימת או שללקוח אין פלייליסט מועדף'
        };
        const state = rule.status ? ` — ${states[rule.status.state] || 'לא ידוע'}${rule.status.error ? ` (${errors[rule.status.error] || 'שגיאת שרת'})` : ''}` : '';
        const warning = rule.status?.warning === 'audio-no-recipients' ? ' (לא נמצא מכשיר מחובר לניגון)' : '';
        const queued = rule.queued ? ` — ממתינות: ${rule.queued}` : '';
        label.textContent = `${rule.name} — ${rule.enabled ? 'פעיל' : 'כבוי'}${state}${warning}${queued} `;
    }

    function render() {
        list.replaceChildren();
        ruleLabels.clear();
        for (const rule of rules) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            updateRuleLabel(label, rule);
            ruleLabels.set(rule.id, label);
            const editButton = document.createElement('button');
            editButton.type = 'button';
            editButton.textContent = 'עריכה';
            editButton.addEventListener('click', () => edit(rule));
            const testButton = document.createElement('button');
            testButton.type = 'button';
            testButton.textContent = 'בדיקה';
            const requiresPlaylist = rule.groups?.flat().some(action => action.kind === 'spotify' && ['customer-track', 'customer-preference'].includes(action.control.action));
            const requiresCustomer = requiresPlaylist || rule.groups?.flat().some(action => action.kind === 'customer-rgb');
            let testCustomer;
            let testCustomerPicker;
            if (requiresCustomer) {
                testCustomer = document.createElement('div');
                testCustomer.className = 'floatingPick';
                const search = document.createElement('input');
                search.type = 'search';
                search.placeholder = 'שם לקוח לבדיקה';
                search.ariaLabel = requiresPlaylist ? 'לקוח לבדיקת שיר' : 'לקוח לבדיקה';
                search.maxLength = 99;
                search.autocomplete = 'off';
                const results = document.createElement('div');
                results.className = 'floatingResults';
                testCustomer.append(search, results);
                testCustomerPicker = window.createCustomerPicker({ input: search, results, status,
                    ...(requiresPlaylist ? { search: async query => testCustomers.filter(customer =>
                        `${customer.name} ${customer.nick || ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())) } : {}) });
            }
            testButton.addEventListener('click', async () => {
                const customerId = requiresCustomer ? testCustomerPicker.getSelected() : undefined;
                if (requiresCustomer && !customerId) {
                    status.textContent = requiresPlaylist ? 'בחרו לקוח עם פלייליסט מועדף לבדיקה.' : 'בחרו לקוח לבדיקה.';
                    return;
                }
                const sendsMessage = rule.groups?.flat().some(action => action.kind === 'message');
                if (!window.confirm(`להפעיל לבדיקה את ${rule.name}?${sendsMessage ? ' הבדיקה תשלח הודעות בפועל.' : ''}`)) return;
                testButton.disabled = true;
                try {
                    await post('test', { id: rule.id, ...(requiresCustomer ? { customerId } : {}) });
                    if (await load(true)) status.textContent = 'הבדיקה נוספה לתור.';
                } catch (error) {
                    status.textContent = error.code === 'playlist-required' ?
                        'ללקוח שנבחר כבר אין פלייליסט מועדף. רעננו ובחרו לקוח אחר.' :
                        'לא ניתן להוסיף בדיקה לתור.';
                } finally {
                    testButton.disabled = false;
                }
            });
            const references = rule.groups ? [...new Set(rule.groups.flat().flatMap(action =>
                action.kind === 'device' ? [action.deviceRef] : action.kind === 'customer-rgb' ?
                    rgbStrips.filter(strip => strip.id === action.stripId).map(strip => strip.deviceRef) : []))] : [rule.deviceRef];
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
                    if (editing === rule.id) edit(null);
                    await load(true);
                    render();
                } catch (error) {
                    status.textContent = 'לא ניתן למחוק את האינטראקציה.';
                }
            });
            item.append(label, editButton);
            if (requiresCustomer) item.append(testCustomer);
            item.append(testButton, ...stopButtons, remove);
            if (requiresPlaylist) {
                const hint = document.createElement('span');
                hint.textContent = ' הבדיקה תנגן ללא יצירת הזמנה, לפי מועד הניגון שנבחר.';
                item.append(hint);
            }
            list.append(item);
        }
    }

    async function post(action, body) {
        const response = await fetch(`/manage/interactions/${action}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        if (!response.ok) {
            const error = new Error('Interaction request failed');
            if ((response.headers.get('content-type') || '').includes('application/json')) {
                error.code = (await response.json()).error;
            }
            throw error;
        }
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
            rgbStrips = data.strips || [];
            audioClips = data.audio || [];
            audioUsersRequest = undefined;
            if (rules.some(rule => rule.groups?.flat().some(action =>
                action.kind === 'spotify' && ['customer-track', 'customer-preference'].includes(action.control.action)))) {
                const customers = await fetch('/manage/interactions/test-customers', { cache: 'no-store' });
                if (!customers.ok || !(customers.headers.get('content-type') || '').includes('application/json')) {
                    throw new Error('Unable to load test customers');
                }
                testCustomers = await customers.json();
                if (!Array.isArray(testCustomers)) throw new Error('Invalid test customers');
            } else testCustomers = [];
            const selected = device.value;
            device.replaceChildren(new Option('בחרו בקר', ''));
            for (const unit of devices) {
                const version = unit.firmware ? `, ${unit.firmware.board} ${unit.firmware.version}` : '';
                device.add(new Option(`${unit.id}${unit.connected ? ` (מחובר${version})` : ' (לא מחובר)'}`, String(unit.reference)));
            }
            device.value = selected;
            if (!list.contains(document.activeElement)) render();
            else rules.forEach(rule => {
                const label = ruleLabels.get(rule.id);
                if (label) updateRuleLabel(label, rule);
            });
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
        if (!customer.disabled && customer.value.trim() && !customerPicker.getSelected()) {
            status.textContent = 'בחרו לקוח מתוצאות החיפוש או נקו את השדה לכל הלקוחות.';
            return;
        }
        const values = Array.from(steps.children, step => {
            const value = field => step.querySelector(`[name="${field}"]`).value;
            const type = value('type');
            const parallel = value('parallel') === 'yes';
            const target = Number(value('deviceRef') || device.value);
            if (type === 'customer-rgb') {
                return { parallel, action: { kind: 'customer-rgb', stripId: Number(value('rgbStrip')),
                    ...(value('name').trim() ? { name: value('name').trim() } : {}) } };
            }
            if (type === 'audio') {
                const target = value('audioTarget');
                return { parallel, action: { kind: 'audio', audioId: value('audioClip'), target,
                    ...(target === 'customers' ? { customerIds: Array.from(step.audioCustomers.keys()) } : {}),
                    ...(value('name').trim() ? { name: value('name').trim() } : {}) } };
            }
            if (type === 'message') {
                return { parallel, action: { kind: 'message', destination: value('messageDestination'),
                    text: value('messageText').trim(), ...(value('name').trim() ? { name: value('name').trim() } : {}) } };
            }
            if (type === 'spotify') {
                const action = value('spotifyAction');
                const raw = value('spotifyValue').trim();
                let argument;
                if (['volume', 'seek'].includes(action)) argument = raw === '' ? NaN : Number(raw);
                else if (action === 'shuffle') argument = value('spotifyChoice') === 'true';
                else if (action === 'repeat') argument = value('spotifyChoice');
                else if (['context', 'queue'].includes(action)) argument = raw;
                return { parallel, action: { kind: 'spotify', ...(value('name').trim() ? { name: value('name').trim() } : {}),
                    control: { action, ...(argument === undefined ? {} : { value: argument }),
                        ...(action === 'customer-track' ? { timing: value('spotifyTiming') } : {}),
                        ...(!['customer-track', 'customer-preference'].includes(action) && value('spotifyDevice').trim() ? { deviceId: value('spotifyDevice').trim() } : {}) } } };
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
        if (!customerTriggers.includes(trigger.value) && values.some(value =>
            value.action.kind === 'customer-rgb' ||
            (value.action.kind === 'spotify' && ['customer-track', 'customer-preference'].includes(value.action.control.action)))) {
            status.textContent = 'אירוע זה אינו מזהה לקוח. בחרו פעולת Spotify אחרת.';
            return;
        }
        let triggerConfig;
        if (['order_total', 'order_count', 'low_stock'].includes(trigger.value)) {
            const amount = Number(threshold.value);
            if (threshold.value === '' || !Number.isSafeInteger(amount) ||
                amount < (trigger.value === 'order_count' ? 1 : 0) || amount > 2147483647) {
                status.textContent = 'יש להזין סף תקין לאירוע.';
                return;
            }
            triggerConfig = { threshold: amount };
        } else if (trigger.value === 'schedule') {
            const days = Array.from(scheduleDays.querySelectorAll('input')).filter(day => day.checked).map(day => Number(day.value));
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduleTime.value) || !days.length) {
                status.textContent = 'יש לבחור שעה ולפחות יום אחד.';
                return;
            }
            triggerConfig = { time: scheduleTime.value, days };
        } else if (messageTriggers.includes(trigger.value)) {
            if (messageMatch.value.length > messageMatch.maxLength) {
                status.textContent = 'טקסט הסינון ארוך מדי.';
                return;
            }
            triggerConfig = { text: messageMatch.value.trim(),
                ...(trigger.value === 'manager_broadcast' ? { audience: messageAudience.value } : {}) };
        }
        if (!values.length) {
            status.textContent = 'יש להוסיף לפחות שלב אחד.';
            return;
        }
        if (values.some(value => value.action.kind === 'message' &&
            (!value.action.text || value.action.text.length > (value.action.destination === 'board' ? 400 : 2000)))) {
            status.textContent = 'יש להזין טקסט הודעה תקין ליעד שנבחר.';
            return;
        }
        for (const { action } of values.filter(value => value.action.kind === 'audio')) {
            const error = !action.audioId ? 'יש לבחור קטע שמע.' :
                action.target === 'customers' && !action.customerIds.length ? 'יש לבחור לפחות לקוח אחד לניגון.' :
                    action.target === 'source' && !sourceTriggers.includes(trigger.value) ?
                        'לאירוע זה אין מכשיר מפעיל. בחרו יעד ניגון אחר.' : '';
            if (error) {
                status.textContent = error;
                return;
            }
        }
        if ((!hardwareDestination.checked && !spotifyDestination.checked && !messageDestination.checked && !audioDestination.checked) ||
            values.some(value => ['device', 'customer-rgb'].includes(value.action.kind) ? !hardwareDestination.checked :
                value.action.kind === 'spotify' ? !spotifyDestination.checked :
                    value.action.kind === 'audio' ? !audioDestination.checked : !messageDestination.checked) ||
            (audioDestination.checked && !values.some(value => value.action.kind === 'audio')) ||
            (hardwareDestination.checked && !values.some(value => ['device', 'customer-rgb'].includes(value.action.kind))) ||
            (spotifyDestination.checked && !values.some(value => value.action.kind === 'spotify')) ||
            (messageDestination.checked && !values.some(value => value.action.kind === 'message'))) {
            status.textContent = 'יש להוסיף פעולה לכל יעד שנבחר.';
            return;
        }
        const advanced = values.some((value, index) => value.action.kind !== 'device' || value.explicit || (index > 0 && value.parallel));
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
                const target = action.kind === 'device' ? `device:${action.deviceRef}` :
                    action.kind === 'customer-rgb' ? `device:${rgbStrips.find(strip => strip.id === action.stripId)?.deviceRef}` :
                        action.kind === 'spotify' ? 'spotify' :
                            action.kind === 'audio' ? 'audio' : `message:${action.destination}`;
                if (targets.has(target)) {
                    status.textContent = 'באותה קבוצה אפשר לבחור כל בקר, ספוטיפיי ויעד הודעות פעם אחת בלבד.';
                    return;
                }
                targets.add(target);
            }
        }
        const controls = [document.getElementById('interactionNew'), ...form.querySelectorAll('input, select, textarea, button')];
        const disabled = controls.map(control => control.disabled);
        controls.forEach(control => { control.disabled = true; });
        try {
            await post('save', { ...(editing === undefined ? {} : { id: editing }), rule: {
                name: name.value, enabled: enabled.checked, trigger: trigger.value,
                filters: { customerId: customer.disabled ? null : customerPicker.getSelected(),
                    productId: !product.disabled && product.value ? Number(product.value) : null },
                ...(triggerConfig ? { triggerConfig } : {}),
                ...(advanced ? { groups } : { deviceRef: Number(device.value), steps: values.map(value => value.action.output) })
            } });
            edit(null);
            if (await load(true)) status.textContent = 'האינטראקציה נשמרה.';
        } catch (error) {
            status.textContent = 'לא ניתן לשמור. בדקו את השדות, הפין, משך השלבים והבקר.';
        } finally {
            controls.forEach((control, index) => { control.disabled = disabled[index]; });
            updateTriggerFields();
            updateDestinations();
        }
    });
    document.getElementById('interactionNew').addEventListener('click', () => edit(null));
    trigger.addEventListener('change', updateTriggerFields);
    for (const [checkbox, kind] of [[hardwareDestination, 'device'], [spotifyDestination, 'spotify'],
        [messageDestination, 'message'], [audioDestination, 'audio']]) {
        checkbox.addEventListener('change', () => {
            const matching = Array.from(steps.children).filter(step =>
                kind === 'device' ? !['spotify', 'message', 'audio'].includes(step.querySelector('[name="type"]').value) :
                    step.querySelector('[name="type"]').value === kind);
            if (!checkbox.checked && matching.length) {
                if (!window.confirm('ביטול היעד יסיר את הפעולות שלו. להמשיך?')) {
                    checkbox.checked = true;
                    return;
                }
                removeSteps(matching);
            } else if (checkbox.checked && !matching.length &&
                !addStep(kind === 'device' ? {} : { type: kind })) {
                checkbox.checked = false;
            }
            updateDestinations();
        });
    }
    document.getElementById('interactionCancel').addEventListener('click', () => edit(null));
    document.getElementById('interactionAddHardware').addEventListener('click', () => addStep());
    document.getElementById('interactionAddSpotify').addEventListener('click', () => addStep({ type: 'spotify' }));
    document.getElementById('interactionAddMessage').addEventListener('click', () => addStep({ type: 'message' }));
    document.getElementById('interactionAddAudio').addEventListener('click', () => addStep({ type: 'audio' }));
    document.getElementById('interactionRefresh').addEventListener('click', load);
    window.setInterval(() => {
        if (!document.hidden && page.style.display === 'block' && !form.contains(document.activeElement)) load();
    }, 5000);
    window.loadInteractions = load;
    updateDestinations();
}());
