'use strict';

(() => {
    const element = id => document.getElementById(id);
    const base = '/accountant/reports';
    const kinds = { saved: 'רשימה שמורה', backup: 'גיבוי', closed: 'תקופה סגורה' };
    const money = value => Number(value).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let report;
    let list = 'orders';
    let busy = false;
    let initialized = false;
    function status(message, error = false) {
        for (const id of ['reportStatus', 'reportDialogStatus']) {
            element(id).textContent = message;
            element(id).dataset.error = String(error);
        }
    }
    // The popup stays quiet: only the page keeps routine progress messages.
    function quietStatus(message) {
        status(message);
        element('reportDialogStatus').textContent = '';
    }
    async function request(url, body) {
        const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
            ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
        if (!response.ok) {
            const content = await response.text();
            const message = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(content).error : '';
            throw new Error(message || `הבקשה נכשלה (${response.status})`);
        }
        return response.json();
    }
    function controls() {
        for (const id of ['reportOrdersButton', 'reportBuyersButton', 'reportBackup', 'historyRefresh', 'reportPrepareClose', 'reportDismiss']) element(id).disabled = busy;
        for (const id of ['reportDetails', 'reportSort']) element(id).disabled = busy;
        for (const id of ['reportPdf', 'reportCsv', 'reportExport', 'reportPrint', 'reportReopen']) element(id).disabled = busy || !report;
        element('reportClose').disabled = busy || !report || Boolean(report.id) || report.filters.mode !== 'open' || !element('closeConfirm').checked;
        document.querySelectorAll('#reportRangeForm input, #reportRangeForm button').forEach(input => { input.disabled = busy; });
    }
    async function action(fn) {
        if (busy) return;
        busy = true;
        controls();
        quietStatus('מעבד...');
        try { await fn(); }
        catch (error) { status(error.message, true); }
        finally { busy = false; controls(); }
    }
    function cells(row, values, tag = 'td') {
        for (const value of values) {
            const cell = document.createElement(tag);
            cell.textContent = value ?? '';
            row.appendChild(cell);
        }
    }
    function rows(table, values) {
        const body = table.querySelector('tbody');
        body.replaceChildren();
        for (const valuesRow of values) {
            const row = document.createElement('tr');
            cells(row, valuesRow);
            body.appendChild(row);
        }
    }
    function metrics(id, values) {
        element(id).replaceChildren();
        for (const [title, value] of values) {
            const group = document.createElement('div');
            const label = document.createElement('dt');
            label.textContent = title;
            const total = document.createElement('dd');
            total.textContent = value;
            group.append(label, total);
            element(id).appendChild(group);
        }
    }
    function renderRows() {
        if (!report) return;
        const direction = element('reportSort').value === 'oldest' ? 1 : -1;
        const query = element('reportSearch').value.trim().toLocaleLowerCase('he');
        const detailed = list === 'orders' && element('reportDetails').checked;
        const columns = list === 'buyers' ? ['שם מלא', 'פעילות אחרונה', 'סך החוב ₪', 'מספר משתמש'] :
            ['תאריך ושעה', 'שם מלא', 'סכום ₪', 'מספר משתמש', ...(detailed ? ['מזהה עסקה', 'פרטים', 'מצב דיווח', 'מקור'] : [])];
        const head = document.createElement('tr');
        cells(head, columns, 'th');
        element('reportTableHead').replaceChildren(head);
        const data = list === 'buyers' ? [...report.clients] : [...report.orders];
        const time = row => list === 'buyers' ? row.lastAction || '' : row.date;
        data.sort((a, b) => direction * (time(a).localeCompare(time(b)) || (a.orderid || a.id) - (b.orderid || b.id)));
        const filtered = data.filter(row => `${row.account} ${row.name ?? row.accountName ?? row.client}`.toLocaleLowerCase('he').includes(query));
        rows(element('reportTable'), filtered.map(row => list === 'buyers'
            ? [row.name, row.lastAction ? row.lastAction.slice(0, 16) : 'זמן מדויק אינו קיים בדוח הישן', money(row.sum), row.account]
            : [row.date.slice(0, 16), row.accountName ?? row.client, money(row.sum), row.account,
                ...(detailed ? [row.orderid, row.info, row.sign === 0 ? 'פתוחה' : 'מדווחת', row.source === 'archive' ? 'ארכיון בלבד' : report.snapshotView ? 'גיבוי' : 'נוכחי'] : [])]));
        element('reportEmpty').textContent = filtered.length ? '' : 'אין רשומות להצגה.';
        element('reportDetailsLabel').hidden = list === 'buyers';
    }
    function show(data, type = list) {
        report = data;
        list = type;
        element('reportTitle').textContent = type === 'buyers' ? 'חיובים פתוחים' : 'הזמנות לפי זמן';
        const period = ['dates', 'history'].includes(data.filters.mode) ? `${data.filters.from} — ${data.filters.to}` :
            data.filters.mode === 'open' ? 'חיובים פתוחים ויתרות חוב נוכחיות' : 'כל הנתונים במועד הרשימה';
        element('reportMeta').textContent = `${kinds[data.kind] || 'נתונים נוכחיים'} · ${period} · ${data.createdAt} · ${data.timeZone}`;
        element('reportSearch').value = '';
        element('closeConfirm').checked = false;
        metrics('reportTotals', data.coverage ? [['הזמנות', data.orders.length], ['נוכחי ₪', money(data.coverage.currentAmount)],
            ['ארכיון בלבד ₪', money(data.coverage.archivedOnlyAmount)]] : type === 'buyers' ? [['קונים', data.clients.length], ['חוב ₪', money(data.total)]] :
            [['הזמנות', data.orders.length], ['סה״כ ₪', money(data.orderTotal)]]);
        element('reportWarnings').replaceChildren();
        for (const warning of data.warnings) {
            const item = document.createElement('li');
            item.textContent = warning;
            element('reportWarnings').appendChild(item);
        }
        element('reportWarningsBox').hidden = !data.warnings.length;
        element('reportWarningsBox').open = false;
        element('reportWarningsCount').textContent = `⚠ ${data.warnings.length}`;
        element('closeScope').textContent = `איפוס ${data.closeScope.clients} לקוחות ו־${data.closeScope.orders} הזמנות פתוחות.`;
        if (data.coverage) {
            element('reportAnalysis').hidden = false;
            element('reportAnalysisPeriod').textContent = `${data.filters.from} — ${data.filters.to} · ${data.timeZone}`;
            metrics('reportCoverage', [['הזמנות נוכחיות', data.coverage.currentOrders], ['סכום נוכחי ₪', money(data.coverage.currentAmount)],
                ['הזמנות ארכיון בלבד', data.coverage.archivedOnlyOrders], ['סכום ארכיון בלבד ₪', money(data.coverage.archivedOnlyAmount)], ['גיבויים שנבדקו', data.coverage.backupCount]]);
            rows(element('reportDaily'), data.daily.map(row => [row.date, row.orders, money(row.currentAmount), money(row.archivedOnlyAmount)]));
        }
        renderRows();
        if (!element('reportPreview').open) element('reportPreview').showModal();
        controls();
    }
    async function history() {
        const entries = await request(base + '/history');
        element('reportHistory').replaceChildren();
        for (const entry of entries) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = `${kinds[entry.kind]} · ${entry.createdAt}`;
            item.appendChild(label);
            const backup = ['backup', 'closed'].includes(entry.kind);
            for (const type of ['orders', 'buyers']) {
                const button = document.createElement('button');
                button.textContent = type === 'orders' ? 'טעינת הזמנות' : 'טעינת חיובים';
                button.addEventListener('click', () => action(async () => {
                    show(await request(`${base}/${entry.id}${backup ? '?snapshot=1' : ''}`), type);
                    quietStatus('הרשימה נטענה לצפייה בלבד.');
                }));
                item.appendChild(button);
            }
            if (backup) {
                const link = document.createElement('a');
                link.className = 'report-link';
                link.textContent = 'גיבוי JSON';
                link.href = `${base}/${entry.id}/backup`;
                item.appendChild(link);
            }
            element('reportHistory').appendChild(item);
        }
        if (!entries.length) element('reportHistory').textContent = 'עדיין אין גיבויים או רשימות שמורות.';
    }
    async function saved() {
        if (!report.id) {
            const result = await request(base + '/save', { ...report.filters, token: report.token });
            show(result);
            await history();
        }
        return report;
    }
    const csvType = () => list === 'buyers' ? 'buyers' : element('reportDetails').checked ? 'order-details' : 'order-list';
    for (const [id, type] of [['reportOrdersButton', 'orders'], ['reportBuyersButton', 'buyers']]) {
        element(id).addEventListener('click', () => action(async () => {
            show(await request(base + '/preview?mode=open'), type);
            quietStatus('הרשימה מוכנה.');
        }));
    }
    element('reportRangeForm').addEventListener('submit', event => {
        event.preventDefault();
        action(async () => {
            element('reportAnalysis').hidden = true;
            show(await request(base + '/preview?' + new URLSearchParams({ mode: 'history', from: element('reportFrom').value, to: element('reportTo').value })), 'orders');
            quietStatus('הטווח המשולב נטען. סיכום המקורות והפעילות היומית מוצג בדף החשבונאות.');
        });
    });
    element('reportBackup').addEventListener('click', () => action(async () => {
        const backup = await request(base + '/backup', {});
        await history();
        status(`גיבוי ${backup.id} אומת ונשמר. פתחו את ההזמנות או החיובים מההיסטוריה.`);
    }));
    element('historyRefresh').addEventListener('click', () => action(async () => { await history(); status('ההיסטוריה עודכנה.'); }));
    function download(path) {
        const link = document.createElement('a');
        link.href = `${base}/${report.id}/${path}${report.snapshotView ? '&snapshot=1' : ''}`;
        link.download = '';
        document.body.appendChild(link);
        try { link.click(); } finally { link.remove(); }
        quietStatus('קישור ההורדה נפתח. הרשימה השמורה זמינה בהיסטוריה.');
    }
    element('reportCsv').addEventListener('click', () => action(async () => {
        await saved();
        download(`download?type=${csvType()}`);
    }));
    element('reportPdf').addEventListener('click', () => action(async () => {
        await saved();
        download(`pdf?type=${csvType()}&sort=${element('reportSort').value}`);
    }));
    element('reportExport').addEventListener('click', () => action(async () => {
        await saved();
        const result = await request(`${base}/${report.id}/export`, { type: csvType(), snapshot: report.snapshotView === true });
        status('נשמר לסנכרון. העלאה ל־Google Drive לא אומתה.');
    }));
    function print() {
        element('reportSearch').value = '';
        renderRows();
        document.body.classList.add('accounting-print');
        // Browsers suggest the page title as the PDF filename.
        const title = document.title;
        const dates = report.orders.map(row => row.date);
        if (!dates.length && list === 'buyers') dates.push(...report.clients.map(row => row.lastAction).filter(Boolean));
        const days = dates.map(date => date.slice(2, 10).replace(/-/g, '')).sort();
        document.title = `pub_${csvType()}_${days.length ? `${days[0]}-${days[days.length - 1]}` : 'empty'}`;
        try { window.print(); } finally {
            document.title = title;
            document.body.classList.remove('accounting-print');
        }
    }
    element('reportPrint').addEventListener('click', print);
    for (const id of ['reportSearch', 'reportSort', 'reportDetails']) element(id).addEventListener(id === 'reportSearch' ? 'input' : 'change', renderRows);
    element('reportDismiss').addEventListener('click', () => element('reportPreview').close());
    element('reportPreview').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    element('reportReopen').addEventListener('click', () => { if (report) show(report); });
    element('reportPrepareClose').addEventListener('click', () => action(async () => { show(await request(base + '/preview?mode=open'), 'buyers'); status('סגרו את התצוגה ובדקו את היקף האיפוס לפני האישור.'); }));
    element('closeConfirm').addEventListener('change', controls);
    element('reportClose').addEventListener('click', async () => {
        if (!await window.uiConfirm('לגבות ולאפס את כל היתרות וההזמנות הפתוחות? זו אינה רישום תשלום.', { danger: true })) return;
        action(async () => {
            const token = report.token;
            report = undefined;
            element('closeConfirm').checked = false;
            await request(base + '/close', { token, confirm: true });
            await history();
            status('התקופה נסגרה והגיבוי זמין בהיסטוריה.');
        });
    });
    element('legacyOpen').addEventListener('click', () => action(async () => {
        const name = element('accountingArchive').value;
        if (!name) throw new Error('בחרו גיבוי לקוחות ישן.');
        show(await request(base + '/legacy', { archive: name }), 'buyers');
        status('ארכיון הלקוחות נטען לצפייה בלבד.');
    }));
    controls();
    window.loadAccounting = () => action(async () => {
        if (initialized) return status('בחרו הזמנות, חיובים פתוחים או טווח תאריכים.');
        await history();
        const response = await fetch('/accountant/getListOfArchiveReport/', { cache: 'no-store' });
        if (!response.ok) throw new Error('טעינת הארכיון נכשלה.');
        element('accountingArchive').replaceChildren();
        for (const name of await response.json()) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            element('accountingArchive').appendChild(option);
        }
        initialized = true;
        status('בחרו הזמנות, חיובים פתוחים או טווח תאריכים.');
    });
    if (!element('accounting')) window.loadAccounting();
})();
