'use strict';

(() => {
    const element = id => document.getElementById(id);
    const base = '/accountant/reports';
    let report;
    let busy = false;
    const kinds = { saved: 'דוח שמור', backup: 'גיבוי מאומת', closed: 'תקופה סגורה' };
    const money = value => Number(value).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const filters = () => ({ mode: element('reportMode').value, from: element('reportFrom').value, to: element('reportTo').value });
    function status(text, error = false) {
        element('reportStatus').textContent = text;
        element('reportStatus').dataset.error = String(error);
    }
    async function request(url, body) {
        const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST',
            headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: 'no-store' });
        if (!response.ok) {
            const content = await response.text();
            let message = `הבקשה נכשלה (${response.status})`;
            if (response.headers.get('content-type')?.includes('application/json')) message = JSON.parse(content).error || message;
            throw new Error(message);
        }
        return response.json();
    }
    function controls() {
        const currentOpen = report && !report.id && report.filters.mode === 'open';
        for (const id of ['reportSave', 'reportPrint']) element(id).disabled = busy || !report;
        element('reportSave').disabled = busy || !report || Boolean(report.id);
        element('reportExport').disabled = busy || !report?.id;
        element('reportClose').disabled = busy || !currentOpen || !element('closeConfirm').checked;
        element('reportBackup').disabled = busy;
        document.querySelectorAll('#reportForm input, #reportForm select, #reportForm button').forEach(input => {
            input.disabled = busy || (['reportFrom', 'reportTo'].includes(input.id) && element('reportMode').value !== 'dates');
        });
    }
    async function action(fn) {
        if (busy) return;
        busy = true;
        controls();
        status('מעבד...');
        try { await fn(); }
        catch (error) { status(error.message, true); }
        finally { busy = false; controls(); }
    }
    function tableRows(table, rows) {
        const body = table.querySelector('tbody');
        body.replaceChildren();
        for (const values of rows) {
            const row = document.createElement('tr');
            for (const value of values) {
                const cell = document.createElement('td');
                cell.textContent = value ?? '';
                row.appendChild(cell);
            }
            body.appendChild(row);
        }
    }
    function renderRows() {
        if (!report) return;
        const query = element('reportSearch').value.trim().toLocaleLowerCase('he');
        const matches = row => `${row.account} ${row.name || row.client}`.toLocaleLowerCase('he').includes(query);
        tableRows(element('reportClients'), report.clients.filter(matches).map(row => [row.account, row.name, row.date, money(row.sum)]));
        tableRows(element('reportOrders'), report.orders.filter(matches).map(row => [row.orderid, row.account, row.client, row.date, row.info, money(row.sum)]));
        element('reportEmpty').textContent = !report.clients.length && !report.orders.length ? 'אין נתונים לדוח זה.' : '';
    }
    function show(data) {
        report = data;
        element('reportPreview').hidden = false;
        element('reportSearch').value = '';
        element('closeConfirm').checked = false;
        element('reportTitle').textContent = data.filters.mode === 'open' ? 'חיובים פתוחים ויתרות' : 'עסקאות לתקופה';
        element('reportMeta').textContent = `${kinds[data.kind] || 'תצוגה מקדימה'} · ${data.filters.mode === 'dates' ? data.filters.from + ' — ' + data.filters.to : 'כל החיובים הפתוחים במועד הדוח'} · ${data.createdAt} · ${data.timeZone}`;
        element('reportTotals').replaceChildren();
        for (const [label, value] of [['סכום לקוחות ₪', money(data.total)], ['סכום עסקאות ₪', money(data.orderTotal)], ['לקוחות בדוח', data.clients.length], ['עסקאות בדוח', data.orders.length]]) {
            const group = document.createElement('div');
            const title = document.createElement('dt');
            title.textContent = label;
            const total = document.createElement('dd');
            total.textContent = value;
            group.append(title, total);
            element('reportTotals').appendChild(group);
        }
        element('reportWarnings').replaceChildren();
        for (const warning of data.warnings) {
            const item = document.createElement('li');
            item.textContent = warning;
            element('reportWarnings').appendChild(item);
        }
        for (const [id, type] of [['clientsDownload', 'clients'], ['ordersDownload', 'orders']]) {
            element(id).hidden = !data.id;
            if (data.id) element(id).href = `${base}/${data.id}/download?type=${type}`;
        }
        element('closeScope').textContent = `היקף האיפוס המלא: ${data.closeScope.clients} לקוחות, ${data.closeScope.orders} הזמנות פתוחות. יתרות חשבונות מתחת ל־50: ${money(data.closeScope.excludedBalance)} ₪. גם הם יאופסו.`;
        renderRows();
        controls();
    }
    async function history() {
        const entries = await request(base + '/history');
        element('reportHistory').replaceChildren();
        for (const entry of entries) {
            const row = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = `${kinds[entry.kind]} · ${entry.createdAt}`;
            const open = document.createElement('button');
            open.textContent = 'פתיחה';
            open.addEventListener('click', () => action(async () => { show(await request(base + '/' + entry.id)); status('הדוח השמור נפתח.'); }));
            row.append(label, open);
            if (['backup', 'closed'].includes(entry.kind)) {
                const download = document.createElement('a');
                download.className = 'report-link';
                download.textContent = 'הורדת גיבוי JSON';
                download.href = `${base}/${entry.id}/backup`;
                row.appendChild(download);
            }
            element('reportHistory').appendChild(row);
        }
        if (!entries.length) element('reportHistory').textContent = 'עדיין אין דוחות שמורים.';
    }
    element('reportMode').addEventListener('change', controls);
    element('reportForm').addEventListener('submit', event => {
        event.preventDefault();
        action(async () => { show(await request(base + '/preview?' + new URLSearchParams(filters()))); status('התצוגה מוכנה. לא שונו יתרות.'); });
    });
    element('reportSearch').addEventListener('input', renderRows);
    element('closeConfirm').addEventListener('change', controls);
    element('reportSave').addEventListener('click', () => action(async () => {
        show(await request(base + '/save', report.filters));
        await history();
        status('הדוח נשמר וניתן להורדה. לא שונו יתרות.');
    }));
    element('reportBackup').addEventListener('click', () => action(async () => {
        const backup = await request(base + '/backup', {});
        show(backup);
        await history();
        status('גיבוי מלא של לקוחות והזמנות אומת ונשמר. מומלץ להורידו גם מחוץ למסד הנתונים.');
    }));
    element('historyRefresh').addEventListener('click', () => action(async () => { await history(); status('ההיסטוריה עודכנה.'); }));
    element('reportPrint').addEventListener('click', () => {
        element('reportSearch').value = '';
        renderRows();
        window.print();
    });
    element('reportExport').addEventListener('click', () => action(async () => {
        const exported = await request(`${base}/${report.id}/export`, { type: 'clients' });
        status(`${exported.filename} נשמר בתיקייה המקומית. העלאה ל־Google Drive לא אומתה.`);
    }));
    element('reportClose').addEventListener('click', () => {
        if (!window.confirm('לשמור גיבוי ולסגור את כל החיובים הפתוחים? כל יתרות הלקוחות יאופסו. זו אינה פעולת תשלום.')) return;
        action(async () => {
            const token = report.token;
            // A failed or interrupted close must be reviewed in history, not blindly retried.
            report = undefined;
            element('closeConfirm').checked = false;
            show(await request(base + '/close', { token, confirm: true }));
            await history();
            status('התקופה נסגרה והגיבוי נשמר. ניתן להוריד את הדוח ואת גיבוי ה־JSON.');
        });
    });
    element('legacyOpen').addEventListener('click', () => action(async () => {
        const name = element('reportArchive').value;
        if (!name) throw new Error('אין ארכיון ישן לבחירה.');
        const response = await fetch('/accountant/requestReportArchive/' + encodeURIComponent(name), { method: 'POST', cache: 'no-store' });
        if (!response.ok) throw new Error('טעינת הארכיון נכשלה.');
        const rows = await response.json();
        const table = document.createElement('table');
        table.appendChild(document.createElement('tbody'));
        tableRows(table, [['מס. לקוח', 'שם', 'פעילות אחרונה', 'סכום ₪'], ...rows.map(row => [row.account, row.name, row.formatted_date, money(row.sum)])]);
        element('legacyPreview').replaceChildren(table);
        status('ארכיון הלקוחות נטען.');
    }));
    controls();
    action(async () => {
        await history();
        const response = await fetch('/accountant/getListOfArchiveReport/', { cache: 'no-store' });
        if (!response.ok) throw new Error('טעינת הארכיון הישן נכשלה.');
        for (const name of await response.json()) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            element('reportArchive').appendChild(option);
        }
        status('בחרו סוג דוח לתצוגה מקדימה.');
    });
})();
