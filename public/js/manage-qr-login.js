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
    const states = { active: 'פעיל', paused: 'מושהה', closed: 'סגור כעת', full: 'מלא', expired: 'פג תוקף', revoked: 'בוטל' };
    const settings = byId('qrSettingsForm');
    let link = null;
    let image = '';
    let picture = null;
    let blob = null;
    let drawing = 0;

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
        byId('qrLinkList').replaceChildren(...links.map(item => {
            const row = document.createElement('li');
            const text = document.createElement('span');
            text.textContent = `${item.label} · ${states[item.status]} · בתוקף עד ${item.expiresAt} · ` +
                `${item.uses} כניסות · ${item.online} מחוברים · ${item.orders} הזמנות · נוצר על ידי ${item.createdBy}`;
            row.append(text, button('ניהול', () => run(() => open(item.id))));
            return row;
        }));
    }

    function cell(row, content) {
        const element = document.createElement('td');
        element.append(content);
        row.append(element);
    }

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
            const state = !entered ? `נחסם: ${states[visit.result] || visit.result}` :
                visit.endedAt ? 'נותק' : visit.online ? 'מחובר' : 'לא פעיל';
            [visit.enteredAt, entered ? visit.lastSeenAt : '', visit.device, visit.ip || '',
                visit.orders, visit.total, state].forEach(value => cell(row, String(value)));
            cell(row, entered && !visit.endedAt ? button('ניתוק', () => run(() =>
                change('disconnect', { visitId: visit.id }))) : '');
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
        byId('qrEditorTitle').textContent = `${link.label} · ${states[link.status]}`;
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
        if (question && !confirm(question)) return;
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

    async function setImage(source) {
        picture = source ? await loadImage(source) : null;
        image = source;
    }

    function readDesign() {
        const design = { image };
        textFields.forEach(name => { design[name] = form.elements[name].value; });
        flags.forEach(name => { design[name] = form.elements[name].checked; });
        return design;
    }

    async function open(id) {
        const base = encodeURIComponent(baseInput.value.trim());
        link = await api(`/links/${id}?base=${base}`);
        byId('qrImage').value = '';
        const design = link.design || { title: 'סרקו והזמינו', subtitle: 'כוונו את מצלמת הטלפון אל הקוד',
            footer: '', icon: '🍻', background: '#fff8e8', color: '#25352e', showExpiry: true, showLink: true };
        textFields.forEach(name => { form.elements[name].value = design[name] || ''; });
        flags.forEach(name => { form.elements[name].checked = Boolean(design[name]); });
        await setImage(design.image || '');
        fillSettings();
        showLink();
        byId('qrEditor').hidden = false;
        await Promise.all([draw(), loadVisits()]);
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

    async function draw() {
        const current = ++drawing;
        const design = readDesign();
        const context = canvas.getContext('2d');
        const { width, height } = canvas;
        const center = width / 2;
        blob = null;
        actions.forEach(element => { element.disabled = true; });
        context.fillStyle = design.background;
        context.fillRect(0, 0, width, height);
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
        if (picture) {
            const scale = Math.min((width - 200) / picture.width, 320 / picture.height);
            context.drawImage(picture, center - picture.width * scale / 2, top,
                picture.width * scale, picture.height * scale);
            top += picture.height * scale + 30;
        }
        if (link.qr) {
            const size = Math.max(420, Math.min(700, height - top - 330));
            const quiet = 4;
            const cell = Math.floor(size / (link.qr.size + quiet * 2));
            const side = cell * (link.qr.size + quiet * 2);
            const left = Math.round(center - side / 2);
            context.fillStyle = '#ffffff';
            context.fillRect(left, top, side, side);
            context.fillStyle = '#000000';
            for (let index = 0; index < link.qr.data.length; index++) {
                if (link.qr.data[index] !== '1') continue;
                context.fillRect(left + (index % link.qr.size + quiet) * cell,
                    top + (Math.floor(index / link.qr.size) + quiet) * cell, cell, cell);
            }
            if (design.iconInCode && design.icon) {
                // Kept small so the high error correction level can recover the covered cells.
                const badge = side * 0.18;
                context.fillStyle = '#ffffff';
                context.fillRect(center - badge / 2, top + (side - badge) / 2, badge, badge);
                context.font = `${badge * 0.75}px sans-serif`;
                context.fillStyle = '#000000';
                context.textBaseline = 'middle';
                context.fillText(design.icon, center, top + side / 2);
                context.textBaseline = 'top';
            }
            top += side + 30;
        } else {
            write('הקוד אינו פעיל', 70, true);
        }
        write(design.footer, 42);
        if (design.showLink && link.url) write(link.url, 30, false, 'ltr');
        if (design.showExpiry) write(`בתוקף עד ${link.expiresAt}`, 30);

        const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (current !== drawing || !result) return;
        blob = result;
        actions.forEach(element => { element.disabled = !link.url; });
    }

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
            status.textContent = 'הקוד נוצר';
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
        await setImage(await shrink(file));
        await draw();
    }));
    byId('qrImageRemove').addEventListener('click', () => run(async () => {
        byId('qrImage').value = '';
        await setImage('');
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
    byId('qrDelete').addEventListener('click', () => run(async () => {
        if (!confirm('למחוק את הקוד ואת היסטוריית הכניסות שלו?')) return;
        await api('/delete', { id: link.id });
        link = null;
        byId('qrEditor').hidden = true;
        await loadList();
    }));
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
    byId('qrPrint').addEventListener('click', () => run(async () => {
        const root = document.createElement('div');
        root.id = 'qrPrintRoot';
        const poster = await loadImage(canvas.toDataURL('image/png'));
        root.append(poster);
        document.body.append(root);
        document.body.classList.add('qr-printing');
        window.addEventListener('afterprint', () => {
            document.body.classList.remove('qr-printing');
            root.remove();
        }, { once: true });
        window.print();
    }));

    window.loadQrLogins = () => run(loadList);
}());
