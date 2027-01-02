(function () {
    const byId = id => document.getElementById(id);
    const page = byId('qrLogin');
    if (!page) return;
    const form = byId('qrDesignForm');
    const canvas = byId('qrPoster');
    const status = byId('qrStatusLine');
    const baseInput = byId('qrBase');
    const actions = ['qrCopy', 'qrOpen', 'qrShare', 'qrDownload', 'qrPrint'].map(byId);
    const textFields = ['title', 'subtitle', 'footer', 'icon', 'background', 'color'];
    const flags = ['iconInCode', 'showLink', 'showExpiry'];
    const sizes = ['codeIconSize', 'backgroundStrength'];
    const states = { active: 'פעיל', paused: 'מושהה', closed: 'סגור כעת', full: 'מלא', expired: 'פג תוקף', revoked: 'בוטל' };
    const settings = byId('qrSettingsForm');
    const editor = byId('qrEditor');
    const deleteQuestion = 'למחוק את הקוד? היסטוריית הכניסות וההזמנות שלו תישמר ביומן.';
    let link = null;
    let images = [];
    let backgroundImage = '';
    let codeImage = '';
    let selected = null;
    let dragging = null;
    let blob = null;
    let drawing = 0;
    let codeArea = null;
    let pickTarget = '';
    let library = [];
    const loaded = new Map();
    const picker = byId('qrPicker');
    const maxImages = 12;

    baseInput.value = localStorage.getItem('qrBase') || location.origin;

    async function api(path, body) {
        const response = await fetch(`/manage/qr-login${path}`, body ? {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        } : { credentials: 'same-origin' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || response.status);
        return result;
    }

    const run = task => task().catch(error => { status.textContent = `הפעולה נכשלה: ${error.message}`; });

    function button(text, handler) {
        const element = document.createElement('button');
        element.type = 'button';
        element.textContent = text;
        element.addEventListener('click', handler);
        return element;
    }

    async function loadList() {
        const links = await api('/links');
        const filter = byId('qrLogForm').elements.link;
        const chosen = filter.value;
        filter.replaceChildren(new Option('כל הקודים', ''), ...links.map(item => new Option(item.label, item.id)));
        filter.value = links.some(item => String(item.id) === chosen) ? chosen : '';
        // Keep the editor in the document while the rows are rebuilt.
        page.append(editor);
        byId('qrLinkList').replaceChildren(...links.map(codeRow));
        if (link && !links.some(item => item.id === link.id)) link = null;
        placeEditor();
        byId('qrNone').hidden = links.length > 0;
    }

    function codeRow(item) {
        const element = (tag, className, text = '') => {
            const node = document.createElement(tag);
            node.className = className;
            node.textContent = text;
            return node;
        };
        const over = item.status === 'revoked' || item.status === 'expired';
        const row = element('li', 'qrCode');
        row.dataset.id = String(item.id);
        const toggle = button('', () => run(async () => {
            if (link && link.id === item.id) closeEditor();
            else await open(item.id);
        }));
        toggle.className = 'qrToggle';
        toggle.append(element('strong', '', item.label), element('span', `qrBadge ${item.status}`, states[item.status]));
        const meta = element('span', 'qrMeta',
            `עד ${item.expiresAt} · ${item.online} מחוברים · ${item.uses} כניסות · ${item.orders} הזמנות`);
        meta.title = `סה"כ ${item.total} ₪ · נוצר על ידי ${item.createdBy}`;
        const quick = element('div', 'qrQuick');
        if (over) {
            quick.append(button('מחיקה', () => run(() => act(item.id, 'delete', deleteQuestion))));
        } else {
            quick.append(
                button(item.paused ? 'המשך' : 'השהיה', () => run(() => act(item.id, item.paused ? 'resume' : 'pause'))),
                button('העתקת קישור', () => run(() => copyLink(item.id))),
                button('הדפסה', () => run(async () => {
                    if (!link || link.id !== item.id) await open(item.id);
                    await printPoster();
                })));
            if (item.online) {
                quick.append(button('ניתוק', () => run(() =>
                    act(item.id, 'disconnect', 'לנתק את כל מי שנכנס בקוד הזה?'))));
            }
        }
        const head = element('div', 'qrCodeHead');
        head.append(toggle, meta, quick);
        row.append(head, element('div', 'qrCodeBody'));
        return row;
    }

    // An action on any code, whether it is unfolded or not.
    async function act(id, action, question) {
        if (question && !await window.uiConfirm(question)) return;
        await api(`/${action}`, { id });
        status.textContent = 'בוצע';
        if (action === 'delete' && link && link.id === id) closeEditor();
        if (link && link.id === id) await refresh();
        else await loadList();
    }

    async function copyLink(id) {
        const { url } = await api(`/links/${id}?base=${encodeURIComponent(baseInput.value.trim())}`);
        if (!navigator.clipboard) {
            await window.uiPrompt('העתיקו את הקישור', url);
            return;
        }
        await navigator.clipboard.writeText(url);
        status.textContent = 'הקישור הועתק';
    }

    function cell(row, content) {
        const element = document.createElement('td');
        element.append(content);
        row.append(element);
    }

    function tableRow(values) {
        const row = document.createElement('tr');
        values.forEach(value => cell(row, value instanceof Node ? value : String(value ?? '')));
        return row;
    }

    function ipAddress(value) {
        const element = document.createElement('bdi');
        element.dir = 'ltr';
        element.textContent = value || '';
        return element;
    }

    const visitState = visit => visit.result !== 'entered' ? `נחסם: ${states[visit.result] || visit.result}` :
        visit.endedAt ? 'נותק' : visit.online ? 'מחובר' : 'לא פעיל';
    const orderStates = { open: 'טרם שולם', paid: 'שולם', removed: 'נמחקה או הועברה לארכיון' };
    const detailsButton = id => button('פרטים', () => run(() => showVisit(id)));

    function logQuery(before) {
        const query = new URLSearchParams(new FormData(byId('qrLogForm')));
        if (before) query.set('before', before);
        return query;
    }

    // Both logs are newest first and load older rows on request.
    async function loadPage(path, listId, moreId, toRow, before, live = false) {
        const query = String(logQuery(before));
        const items = await api(`${path}?${query}`);
        if (!before && query !== String(logQuery())) return;
        const list = byId(listId);
        if (!before && !live) list.replaceChildren();
        for (const item of items) {
            const row = toRow(item);
            row.dataset.id = item.id;
            const old = Array.from(list.children).find(child => child.dataset.id === String(item.id));
            if (old) old.replaceWith(row);
            else list.append(row);
        }
        if (live) {
            list.replaceChildren(...Array.from(list.children).sort((a, b) => Number(b.dataset.id) - Number(a.dataset.id)));
            const more = byId(moreId);
            if (items.length === 100) more.hidden = false;
            if (!more.hidden && list.lastElementChild) more.dataset.before = list.lastElementChild.dataset.id;
            return;
        }
        const more = byId(moreId);
        more.hidden = items.length < 100;
        more.dataset.before = items.length ? items[items.length - 1].id : '';
    }

    const orderRow = order => tableRow([order.time, `#${order.visitId}`, order.client, order.info,
        order.total, orderStates[order.state], order.label, order.device, ipAddress(order.ip), detailsButton(order.visitId)]);
    const loadOrders = (before, live) => loadPage('/orders', 'qrOrderList', 'qrOrdersMore', orderRow, before, live);
    const visitRow = visit => tableRow([`#${visit.id}`, visit.enteredAt, visit.label, visit.device, ipAddress(visit.ip),
        visit.orders, visit.total, visitState(visit), detailsButton(visit.id)]);
    const loadLog = (before, live) => loadPage('/visits', 'qrLogList', 'qrVisitsMore', visitRow, before, live);

    const actionNames = { '/q/login': 'כניסה בקוד', '/client/placeOrder': 'הזמנה',
        '/client/deleteLastOrder': 'מחיקת הזמנה אחרונה', '/client/searchName': 'חיפוש',
        '/client/userLogin': 'בחירת לקוח', '/client/userLogout': 'יציאה מהלקוח',
        '/client/userAutoLogout': 'יציאה אוטומטית מהלקוח', '/client/changeNick': 'שינוי כינוי',
        '/logout': 'יציאה', '/lang': 'החלפת שפה' };
    async function loadActions() {
        const query = String(logQuery());
        const actions = await api(`/actions?${query}`);
        if (query !== String(logQuery())) return;
        byId('qrActionList').replaceChildren(...actions.map(action =>
            tableRow([action.time, `#${action.visitId}`, actionNames[action.action] || action.action,
                action.customer || action.customerId, action.items, action.orderId, action.status,
                action.label, action.device, ipAddress(action.ip), detailsButton(action.visitId)])));
        byId('qrActionsNone').hidden = actions.length > 0;
    }
    const detailNames = { model: 'דגם', platform: 'מערכת', platformVersion: 'גרסת מערכת', browsers: 'דפדפנים',
        vendor: 'יצרן הדפדפן', mobile: 'נייד', language: 'שפה', languages: 'שפות', timeZone: 'אזור זמן במכשיר',
        screen: 'מסך', viewport: 'גודל חלון', pixelRatio: 'צפיפות מסך', orientation: 'כיוון', touchPoints: 'נקודות מגע',
        cores: 'ליבות מעבד', memory: 'זיכרון (GB)', connection: 'סוג חיבור', downlink: 'מהירות (Mbps)',
        colorScheme: 'ערכת צבעים', standalone: 'נפתח כאפליקציה', cookies: 'עוגיות', acceptLanguage: 'Accept-Language',
        forwardedFor: 'X-Forwarded-For', clientHints: 'Client hints', clientPlatform: 'Client platform' };

    function heading(text, level = 'h3') {
        const element = document.createElement(level);
        element.textContent = text;
        return element;
    }

    function table(headers, rows) {
        const element = document.createElement('table');
        element.className = 'qrVisits';
        const head = document.createElement('tr');
        headers.forEach(text => {
            const item = document.createElement('th');
            item.textContent = text;
            head.append(item);
        });
        element.append(head, ...rows.map(tableRow));
        return element;
    }

    let detailId = null;
    async function showVisit(id, live = false) {
        if (!live) detailId = id;
        const visit = await api(`/visits/${id}`);
        if (detailId !== id || (live && !byId('qrDetail').open)) return;
        const list = document.createElement('dl');
        const facts = [['קוד', visit.label], ['כניסה', visit.enteredAt], ['פעילות אחרונה', visit.lastSeenAt],
            ['ניתוק', visit.endedAt], ['מצב', visitState(visit)], ['כתובת IP', visit.ip], ['מכשיר', visit.device],
            ['מזהה מכשיר', visit.deviceId], ['User agent', visit.userAgent],
            ...Object.entries(visit.details).map(([key, value]) =>
                [detailNames[key] || key, typeof value === 'boolean' ? (value ? 'כן' : 'לא') : value])];
        for (const [name, value] of facts) {
            if (value === null || value === undefined || value === '') continue;
            const term = document.createElement('dt');
            const description = document.createElement('dd');
            term.textContent = name;
            const isolated = document.createElement('bdi');
            if (name === 'כתובת IP') isolated.dir = 'ltr';
            isolated.textContent = value;
            description.append(isolated);
            list.append(term, description);
        }
        const sameDevice = visit.deviceId ? button('כל הכניסות של המכשיר הזה', () => run(async () => {
            byId('qrDetail').close();
            byId('qrLogForm').reset();
            byId('qrLogForm').elements.q.value = visit.deviceId;
            window.showManageSection?.(byId('qrLogSection'));
            await Promise.all([loadOrders(), loadLog(), loadActions()]);
        })) : '';
        byId('qrDetailBody').replaceChildren(heading(`כניסה #${visit.id}`, 'h2'), list, sameDevice,
            heading('הזמנות'), table(['זמן', 'לקוח', 'פרטים', 'סכום', 'מצב'], visit.orderList.map(order =>
                [order.time, order.client, order.info, order.total, orderStates[order.state]])),
            heading('כל הפעולות'), table(['זמן', 'פעולה', 'לקוח', 'פריטים', 'הזמנה', 'תשובת שרת'],
                visit.activity.map(entry => [entry.time, actionNames[entry.action] || entry.action,
                    entry.customer || entry.customerId, entry.items, entry.orderId, entry.status])));
        if (!byId('qrDetail').open) byId('qrDetail').showModal();
    }

    byId('qrDetailClose').addEventListener('click', () => byId('qrDetail').close());
    byId('qrDetail').addEventListener('close', () => { detailId = null; });
    byId('qrLogForm').addEventListener('submit', event => {
        event.preventDefault();
        run(() => Promise.all([loadOrders(), loadLog(), loadActions()]));
    });
    byId('qrOrdersMore').addEventListener('click', event => run(() => loadOrders(event.target.dataset.before)));
    byId('qrVisitsMore').addEventListener('click', event => run(() => loadLog(event.target.dataset.before)));

    async function loadVisits() {
        const id = link.id;
        const { stats, visits } = await api(`/links/${id}/visits`);
        if (!link || link.id !== id) return;
        byId('qrStats').textContent = `כניסות: ${stats.entries} · היום: ${stats.today} · ` +
            `מכשירים שונים: ${stats.devices} · מחוברים עכשיו: ${link.online} · ` +
            `הזמנות: ${link.orders} (${link.total} ₪) · ניסיונות שנחסמו: ${stats.blocked}`;
        byId('qrVisitList').replaceChildren(...visits.map(visit => {
            const row = document.createElement('tr');
            const entered = visit.result === 'entered';
            [visit.enteredAt, entered ? visit.lastSeenAt : '', visit.device, ipAddress(visit.ip),
                visit.orders, visit.total, visitState(visit)].forEach(value =>
                cell(row, value instanceof Node ? value : String(value)));
            cell(row, detailsButton(visit.id));
            if (entered && !visit.endedAt) row.lastChild.append(button('ניתוק', () => run(() =>
                change('disconnect', { visitId: visit.id }))));
            return row;
        }));
    }

    // Settings and status are reloaded without discarding unsaved poster edits.
    async function refresh() {
        const design = readDesign();
        link = { ...await api(`/links/${link.id}?base=${encodeURIComponent(baseInput.value.trim())}`), design };
        showLink();
        await Promise.all([draw(), loadVisits(), loadList()]);
    }

    function showLink() {
        byId('qrUrl').value = link.url || '';
        byId('qrBaseWarning').hidden = !/\/\/(localhost|127\.)/.test(baseInput.value);
        const over = link.status === 'revoked' || link.status === 'expired';
        byId('qrPause').textContent = link.paused ? 'המשך כניסות' : 'השהיה';
        ['qrPause', 'qrNewCode'].forEach(id => { byId(id).disabled = over; });
        byId('qrRevoke').disabled = link.status === 'revoked';
        byId('qrDelete').disabled = !over;
        // An expired code can be given a new validity; a revoked one cannot return.
        settings.querySelector('[type="submit"]').disabled = link.status === 'revoked';
    }

    function fillSettings() {
        const field = name => settings.elements[name];
        ['label', 'maxEntries', 'sessionMinutes', 'openFrom', 'openTo'].forEach(name => { field(name).value = link[name]; });
        field('duration').value = '';
        settings.querySelectorAll('[name="day"]').forEach(box => { box.checked = link.openDays.includes(box.value); });
    }

    async function change(action, extra, question) {
        if (question && !await window.uiConfirm(question)) return;
        await api(`/${action}`, { id: link.id, ...extra });
        status.textContent = 'בוצע';
        await refresh();
    }

    const loadImage = source => new Promise((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error('לא ניתן לקרוא את התמונה'));
        element.src = source;
    });

    const imageUrl = source => source.startsWith('data:') ? source :
        '/img/' + source.split('/').map(encodeURIComponent).join('/');

    // Pictures that cannot be read are left out of the poster.
    async function preload(sources) {
        await Promise.all(sources.filter(source => source && !loaded.has(source)).map(async source => {
            // Pictures drawn into the exported page come from the stored files.
            const url = imageUrl(source) + (source.startsWith('data:') ? '' : '?original=1');
            try { loaded.set(source, await loadImage(url)); }
            catch (error) { status.textContent = 'אחת התמונות לא נמצאה והושמטה מהדף'; }
        }));
    }

    function readDesign() {
        const design = { backgroundImage, codeImage, images: images.map(item => ({ ...item })) };
        textFields.forEach(name => { design[name] = form.elements[name].value; });
        flags.forEach(name => { design[name] = form.elements[name].checked; });
        sizes.forEach(name => { design[name] = Number(form.elements[name].value); });
        return design;
    }

    function slider(item, name, text, min, max) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        Object.assign(input, { type: 'range', min, max, value: item[name] });
        input.dataset.key = name;
        input.addEventListener('input', () => {
            item[name] = Number(input.value);
            select(item);
        });
        label.append(text, input);
        return label;
    }

    function listImages() {
        byId('qrImageList').replaceChildren(...images.map(item => {
            const row = document.createElement('li');
            const preview = document.createElement('img');
            preview.src = imageUrl(item.src);
            preview.alt = '';
            row.append(preview, slider(item, 'size', 'גודל', 3, 100), slider(item, 'x', 'אופקי', 0, 100),
                slider(item, 'y', 'אנכי', 0, 100),
                button('שכפול', () => run(() => addImage(item.src, { ...item, y: (item.y + 12) % 100 }))),
                button('הסרה', () => {
                    images = images.filter(other => other !== item);
                    selected = null;
                    listImages();
                    run(draw);
                }));
            return row;
        }));
        select(selected);
    }

    function select(item) {
        selected = item;
        Array.from(byId('qrImageList').children).forEach((row, index) => {
            row.classList.toggle('selected', images[index] === item);
        });
    }

    async function addImage(src, place = { x: 50, y: 85, size: 25 }) {
        if (images.length >= maxImages) throw new Error(`אפשר להוסיף עד ${maxImages} תמונות`);
        selected = { src, x: place.x, y: place.y, size: place.size };
        images.push(selected);
        listImages();
        await draw();
    }

    function showLibrary() {
        const folder = byId('qrPickerFolder').value;
        byId('qrPickerGrid').replaceChildren(...library.filter(entry => entry.folder === folder ||
            entry.folder.startsWith(folder + '/')).map(entry => {
            const choice = button('', () => run(async () => {
                picker.close();
                if (pickTarget === 'images') return addImage(entry.path);
                if (pickTarget === 'codeImage') {
                    codeImage = entry.path;
                    form.elements.iconInCode.checked = true;
                } else backgroundImage = entry.path;
                return draw();
            }));
            const preview = document.createElement('img');
            Object.assign(preview, { src: entry.url, alt: entry.name, title: entry.name, loading: 'lazy' });
            choice.append(preview);
            return choice;
        }));
    }

    async function pick(target) {
        pickTarget = target;
        const response = await fetch('/manage/media', { credentials: 'same-origin' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || response.status);
        library = result.images;
        const folders = byId('qrPickerFolder');
        const previous = folders.value;
        folders.replaceChildren(...result.folders.map(name => new Option(name, name)));
        folders.value = result.folders.includes(previous) ? previous : result.folders[0];
        showLibrary();
        picker.showModal();
    }

    async function open(id) {
        const base = encodeURIComponent(baseInput.value.trim());
        link = await api(`/links/${id}?base=${base}`);
        byId('qrImage').value = '';
        const design = link.design || { title: 'סרקו והזמינו', subtitle: 'כוונו את מצלמת הטלפון אל הקוד',
            footer: '', icon: '🍻', background: '#fff8e8', color: '#25352e', showExpiry: true, showLink: true };
        textFields.forEach(name => { form.elements[name].value = design[name] || ''; });
        flags.forEach(name => { form.elements[name].checked = Boolean(design[name]); });
        form.elements.codeIconSize.value = design.codeIconSize || 18;
        form.elements.backgroundStrength.value = design.backgroundStrength || 30;
        backgroundImage = design.backgroundImage || '';
        codeImage = design.codeImage || '';
        // Designs saved before images could be placed had a single uploaded picture.
        images = (design.images || (design.image ? [{ src: design.image, x: 50, y: 85, size: 40 }] : []))
            .map(item => ({ ...item }));
        selected = null;
        listImages();
        fillSettings();
        showLink();
        placeEditor();
        await Promise.all([draw(), loadVisits()]);
    }

    // The single editor lives inside the row of the code that is unfolded.
    function placeEditor() {
        let found = false;
        for (const row of byId('qrLinkList').children) {
            const current = Boolean(link) && Number(row.dataset.id) === link.id;
            row.classList.toggle('isOpen', current);
            row.querySelector('.qrToggle').setAttribute('aria-expanded', String(current));
            if (current) {
                row.querySelector('.qrCodeBody').append(editor);
                found = true;
            }
        }
        editor.hidden = !found;
    }

    function closeEditor() {
        link = null;
        placeEditor();
    }

    function wrapText(context, text, width) {
        const lines = [];
        for (const paragraph of text.split('\n')) {
            let line = '';
            for (const character of paragraph) {
                if (line && context.measureText(line + character).width > width) {
                    const space = line.lastIndexOf(' ');
                    lines.push(space > 0 ? line.slice(0, space) : line);
                    line = space > 0 ? line.slice(space + 1) : '';
                }
                line += character;
            }
            lines.push(line);
        }
        return lines;
    }

    function imageBox(item) {
        const picture = loaded.get(item.src);
        if (!picture) return null;
        const width = canvas.width * item.size / 100;
        const height = width * picture.height / picture.width;
        return { picture, width, height,
            left: canvas.width * item.x / 100 - width / 2, top: canvas.height * item.y / 100 - height / 2 };
    }

    const overlaps = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width &&
        a.top < b.top + b.height && b.top < a.top + a.height;

    async function draw() {
        const current = ++drawing;
        blob = null;
        actions.forEach(element => { element.disabled = true; });
        await preload([backgroundImage, codeImage, ...images.map(item => item.src)]);
        if (current !== drawing || !link) return;
        render(false);
        // toBlob copies the canvas now, so the selection outline added next is not exported.
        const exported = new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        render(true);
        const covered = codeArea && images.some(item => {
            const box = imageBox(item);
            return box && overlaps(box, codeArea);
        });
        byId('qrCoverWarning').hidden = !covered;
        const result = await exported;
        if (current !== drawing || !result) return;
        blob = result;
        actions.forEach(element => { element.disabled = !link.url; });
    }

    function render(outline) {
        const design = readDesign();
        const context = canvas.getContext('2d');
        const { width, height } = canvas;
        const center = width / 2;
        codeArea = null;
        context.fillStyle = design.background;
        context.fillRect(0, 0, width, height);
        const background = loaded.get(design.backgroundImage);
        if (background) {
            const scale = Math.max(width / background.width, height / background.height);
            context.globalAlpha = design.backgroundStrength / 100;
            context.drawImage(background, (width - background.width * scale) / 2,
                (height - background.height * scale) / 2, background.width * scale, background.height * scale);
            context.globalAlpha = 1;
        }
        context.textAlign = 'center';
        context.textBaseline = 'top';
        let top = 70;

        const write = (text, size, bold, direction) => {
            if (!text) return;
            context.fillStyle = design.color;
            context.font = `${bold ? 'bold ' : ''}${size}px "Segoe UI", Arial, sans-serif`;
            context.direction = direction || (/[\u0590-\u05ff]/.test(text) ? 'rtl' : 'ltr');
            for (const line of wrapText(context, text, width - 140).slice(0, 4)) {
                context.fillText(line, center, top);
                top += size * 1.25;
            }
            top += 16;
        };

        write(design.icon, 110);
        write(design.title, 84, true);
        write(design.subtitle, 46);
        if (link.qr) {
            const size = Math.max(420, Math.min(700, height - top - 330));
            const quiet = 4;
            const cell = Math.floor(size / (link.qr.size + quiet * 2));
            const side = cell * (link.qr.size + quiet * 2);
            const left = Math.round(center - side / 2);
            codeArea = { left, top, width: side, height: side };
            context.fillStyle = '#ffffff';
            context.fillRect(left, top, side, side);
            context.fillStyle = '#000000';
            for (let index = 0; index < link.qr.data.length; index++) {
                if (link.qr.data[index] !== '1') continue;
                context.fillRect(left + (index % link.qr.size + quiet) * cell,
                    top + (Math.floor(index / link.qr.size) + quiet) * cell, cell, cell);
            }
            const centerImage = loaded.get(design.codeImage);
            if (design.iconInCode && (centerImage || design.icon)) {
                // The size limit lets the high error correction level recover the covered cells.
                const badge = side * design.codeIconSize / 100;
                const middle = top + side / 2;
                context.fillStyle = '#ffffff';
                context.fillRect(center - badge / 2, middle - badge / 2, badge, badge);
                if (centerImage) {
                    const scale = badge * 0.9 / Math.max(centerImage.width, centerImage.height);
                    context.drawImage(centerImage, center - centerImage.width * scale / 2,
                        middle - centerImage.height * scale / 2, centerImage.width * scale, centerImage.height * scale);
                } else {
                    context.font = `${badge * 0.75}px sans-serif`;
                    context.fillStyle = '#000000';
                    context.textBaseline = 'middle';
                    context.fillText(design.icon, center, middle);
                    context.textBaseline = 'top';
                }
            }
            top += side + 30;
        } else {
            write('הקוד אינו פעיל', 70, true);
        }
        write(design.footer, 42);
        if (design.showLink && link.url) write(link.url, 30, false, 'ltr');
        if (design.showExpiry) write(`בתוקף עד ${link.expiresAt}`, 30);

        for (const item of images) {
            const box = imageBox(item);
            if (!box) continue;
            context.drawImage(box.picture, box.left, box.top, box.width, box.height);
            if (outline && item === selected) {
                context.save();
                context.strokeStyle = '#1f7a63';
                context.lineWidth = 5;
                context.setLineDash([16, 10]);
                context.strokeRect(box.left, box.top, box.width, box.height);
                context.restore();
            }
        }
    }

    const pointOnPoster = event => {
        const rect = canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) * canvas.width / rect.width,
            y: (event.clientY - rect.top) * canvas.height / rect.height };
    };

    function hit(event) {
        const { x, y } = pointOnPoster(event);
        return images.slice().reverse().find(item => {
            const box = imageBox(item);
            return box && x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
        });
    }

    canvas.addEventListener('pointerdown', event => {
        const item = hit(event);
        if (!item) return;
        const point = pointOnPoster(event);
        dragging = { item, dx: point.x - canvas.width * item.x / 100, dy: point.y - canvas.height * item.y / 100 };
        canvas.setPointerCapture(event.pointerId);
        select(item);
        render(true);
    });
    canvas.addEventListener('pointermove', event => {
        if (!dragging) return;
        const point = pointOnPoster(event);
        const clamp = value => Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
        dragging.item.x = clamp((point.x - dragging.dx) * 100 / canvas.width);
        dragging.item.y = clamp((point.y - dragging.dy) * 100 / canvas.height);
        render(true);
    });
    ['pointerup', 'pointercancel'].forEach(type => canvas.addEventListener(type, () => {
        if (!dragging) return;
        dragging = null;
        listImages();
        run(draw);
    }));
    // Touching a picture drags it; touching anywhere else still scrolls the page.
    canvas.addEventListener('touchstart', event => {
        if (hit(event.touches[0])) event.preventDefault();
    }, { passive: false });

    // Large photos are shrunk so the saved design stays within the request limit.
    async function shrink(file) {
        const source = URL.createObjectURL(file);
        try {
            const original = await loadImage(source);
            const scale = Math.min(1, 800 / Math.max(original.width, original.height));
            const small = document.createElement('canvas');
            small.width = Math.max(1, Math.round(original.width * scale));
            small.height = Math.max(1, Math.round(original.height * scale));
            small.getContext('2d').drawImage(original, 0, 0, small.width, small.height);
            const png = small.toDataURL('image/png');
            return png.length <= 700 * 1024 ? png : small.toDataURL('image/webp', 0.85);
        } finally {
            URL.revokeObjectURL(source);
        }
    }

    const fileName = () => `qr-login-${link.id}.png`;

    function download() {
        const anchor = document.createElement('a');
        anchor.href = URL.createObjectURL(blob);
        anchor.download = fileName();
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(anchor.href), 60000);
    }

    async function copy() {
        const field = byId('qrUrl');
        if (navigator.clipboard) await navigator.clipboard.writeText(field.value);
        else { field.select(); document.execCommand('copy'); }
        status.textContent = 'הקישור הועתק';
    }

    byId('qrCreateForm').addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            const hours = Number(byId('qrDuration').value) * Number(byId('qrDurationUnit').value);
            const { id } = await api('/links', { label: byId('qrNewLabel').value.trim(), hours });
            byId('qrNewLabel').value = '';
            byId('qrNew').open = false;
            status.textContent = 'הקוד נוצר';
            window.showManageSection?.(byId('qrCodesSection'));
            await loadList();
            await open(id);
        });
    });
    form.addEventListener('input', event => {
        if (event.target !== baseInput && event.target.type !== 'file') run(draw);
    });
    baseInput.addEventListener('change', () => run(async () => {
        localStorage.setItem('qrBase', baseInput.value.trim());
        if (!link) return;
        // Keep unsaved design edits while the code is rebuilt for the new address.
        const design = readDesign();
        const updated = await api(`/links/${link.id}?base=${encodeURIComponent(baseInput.value.trim())}`);
        link = { ...updated, design };
        byId('qrUrl').value = link.url || '';
        byId('qrBaseWarning').hidden = !/\/\/(localhost|127\.)/.test(baseInput.value);
        await draw();
    }));
    byId('qrImage').addEventListener('change', event => run(async () => {
        const file = event.target.files[0];
        if (!file) return;
        const picture = await shrink(file);
        event.target.value = '';
        await addImage(picture);
    }));
    document.querySelectorAll('[data-qr-pick]').forEach(element => {
        element.addEventListener('click', () => run(() => pick(element.dataset.qrPick)));
    });
    byId('qrPickerFolder').addEventListener('change', showLibrary);
    byId('qrPickerClose').addEventListener('click', () => picker.close());
    byId('qrCodeImageRemove').addEventListener('click', () => run(async () => {
        codeImage = '';
        await draw();
    }));
    byId('qrBackgroundRemove').addEventListener('click', () => run(async () => {
        backgroundImage = '';
        await draw();
    }));
    form.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            await api('/design', { id: link.id, design: readDesign() });
            status.textContent = 'העיצוב נשמר';
        });
    });
    settings.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            const value = name => settings.elements[name].value;
            await change('settings', {
                label: value('label').trim(),
                hours: value('duration') ? Number(value('duration')) * Number(value('unit')) : null,
                maxEntries: Number(value('maxEntries')), sessionMinutes: Number(value('sessionMinutes')),
                openFrom: value('openFrom'), openTo: value('openTo'),
                openDays: Array.from(settings.querySelectorAll('[name="day"]:checked'), box => box.value).join('')
            });
            fillSettings();
        });
    });
    byId('qrPause').addEventListener('click', () => run(() => change(link.paused ? 'resume' : 'pause')));
    byId('qrDisconnect').addEventListener('click', () => run(() =>
        change('disconnect', {}, 'לנתק את כל מי שנכנס בקוד הזה?')));
    byId('qrNewCode').addEventListener('click', () => run(() =>
        change('new-code', {}, 'להחליף את הקוד? דפים שהודפסו יפסיקו לעבוד וכל המבקרים ינותקו.')));
    byId('qrRevoke').addEventListener('click', () => run(() =>
        change('revoke', {}, 'לבטל את הקוד לצמיתות? כל מי שנכנס באמצעותו ינותק.')));
    byId('qrDelete').addEventListener('click', () => run(() => act(link.id, 'delete', deleteQuestion)));
    byId('qrRefresh').addEventListener('click', () => run(refresh));
    byId('qrCopy').addEventListener('click', () => run(copy));
    byId('qrDownload').addEventListener('click', download);
    byId('qrOpen').addEventListener('click', () => {
        window.open(URL.createObjectURL(blob), '_blank');
    });
    byId('qrShare').addEventListener('click', () => run(async () => {
        const file = new File([blob], fileName(), { type: 'image/png' });
        const data = { files: [file], title: form.elements.title.value, text: link.url };
        if (!navigator.canShare || !navigator.canShare(data)) {
            download();
            await copy();
            status.textContent = 'הדפדפן לא תומך בשיתוף. התמונה הורדה והקישור הועתק';
            return;
        }
        try { await navigator.share(data); }
        catch (error) { if (error.name !== 'AbortError') throw error; }
    }));
    async function printPoster() {
        const root = document.createElement('div');
        root.id = 'qrPrintRoot';
        const poster = await loadImage(URL.createObjectURL(blob));
        root.append(poster);
        document.body.append(root);
        document.body.classList.add('qr-printing');
        window.addEventListener('afterprint', () => {
            document.body.classList.remove('qr-printing');
            root.remove();
        }, { once: true });
        window.print();
    }
    byId('qrPrint').addEventListener('click', () => run(printPoster));

    let liveStream = null;
    let updatingLive = false;
    let liveDirty = false;
    const liveStatus = byId('qrLiveStatus');
    async function updateLive() {
        liveDirty = true;
        if (updatingLive) return;
        updatingLive = true;
        try {
            while (liveDirty && liveStream) {
                liveDirty = false;
                const id = link?.id;
                await loadList();
                if (id && link?.id === id) {
                    const updated = await api(`/links/${id}?base=${encodeURIComponent(baseInput.value.trim())}`);
                    if (link?.id === id) {
                        link = { ...updated, design: link.design };
                        showLink();
                        await loadVisits();
                    }
                }
                await Promise.all([loadOrders(undefined, true), loadLog(undefined, true), loadActions(),
                    detailId && byId('qrDetail').open ? showVisit(detailId, true) : Promise.resolve()]);
                liveStatus.textContent = 'עדכון חי פעיל';
            }
        } catch (error) {
            console.error('Unable to refresh live QR usage:', error);
            liveStatus.textContent = `עדכון הנתונים נכשל: ${error.message}`;
        } finally {
            updatingLive = false;
        }
    }
    window.setQrLiveActive = active => {
        if (!active || document.hidden) {
            if (liveStream) liveStream.close();
            liveStream = null;
            liveStatus.textContent = 'עדכון חי מושהה';
            return;
        }
        if (liveStream) return;
        liveStatus.textContent = 'מתחבר לעדכון חי...';
        liveStream = new EventSource('/manage/qr-login/live');
        liveStream.onmessage = updateLive;
        liveStream.onerror = () => { liveStatus.textContent = 'החיבור לעדכון חי נותק. מתחבר מחדש...'; };
    };
    document.addEventListener('visibilitychange', () =>
        window.setQrLiveActive(page.style.display === 'block'));
    window.addEventListener('pagehide', () => window.setQrLiveActive(false));

    const pageTitleForm = byId('qrPageTitleForm');
    const entryTextFields = ['invalid', 'paused', 'closed', 'full', 'busy', 'failed', 'offline']
        .flatMap(key => ['He', 'En'].map(lang => key + lang));
    const pageTitleStatus = byId('qrPageTitleStatus');
    let pageTitleLoaded = false;
    pageTitleForm.addEventListener('submit', async event => {
        event.preventDefault();
        const save = pageTitleForm.querySelector('button[type="submit"]');
        save.disabled = true;
        try {
            const result = await api('/page-title', { he: pageTitleForm.elements.he.value, en: pageTitleForm.elements.en.value,
                ...Object.fromEntries(entryTextFields.map(key => [key, pageTitleForm.elements[key].value])) });
            pageTitleForm.elements.he.value = result.he;
            pageTitleForm.elements.en.value = result.en;
            entryTextFields.forEach(key => { pageTitleForm.elements[key].value = result[key]; });
            pageTitleLoaded = true;
            pageTitleStatus.textContent = 'ההגדרות נשמרו.';
        } catch (error) {
            console.error('Unable to save QR page title:', error);
            pageTitleStatus.textContent = 'שמירת ההגדרות נכשלה.';
        } finally {
            save.disabled = false;
        }
    });
    window.loadQrLogins = () => run(async () => {
        if (!pageTitleLoaded) {
            try {
                const title = await api('/page-title');
                pageTitleForm.elements.he.value = title.he;
                pageTitleForm.elements.en.value = title.en;
                entryTextFields.forEach(key => { pageTitleForm.elements[key].value = title[key]; });
                pageTitleLoaded = true;
                byId('qrPageTitleFields').disabled = false;
                pageTitleStatus.textContent = '';
            } catch (error) {
                console.error('Unable to load QR page title:', error);
                pageTitleStatus.textContent = 'לא ניתן לטעון את ההגדרות.';
            }
        }
        await loadList();
        await Promise.all([loadOrders(), loadLog(), loadActions()]);
    });
}());
