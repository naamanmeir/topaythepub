// Live list of connected clients: one foldable line each, updated as the server pushes changes.
(function () {
    const list = document.getElementById('liveClients');
    const status = document.getElementById('liveStatus');
    if (!list || !window.EventSource) return;
    const rows = new Map();
    let source = null;

    const labels = {
        'GET /app': 'פתח את החנות', 'GET /app/about': 'צפה בעמוד אודות', 'GET /manage': 'פתח את ממשק הניהול',
        'GET /accountant': 'פתח את הנהלת החשבונות', 'GET /mboard/openBoard': 'פתח את לוח ההודעות',
        'GET /mboard/instructions': 'צפה בהוראות הלוח', 'GET /lang': 'החליף שפה', 'GET /personal': 'פתח את האפליקציה האישית',
        'GET /personal/api/account': 'צפה בחשבון', 'GET /personal/api/messages': 'צפה בהודעות',
        'GET /personal/api/products': 'צפה במוצרים',
        'POST /login': 'התחברות', 'POST /q/login': 'התחברות QR',
        'POST /client/searchName': 'חיפש לקוח', 'POST /client/userLogin': 'בחר לקוח',
        'POST /client/userLogout': 'יציאת לקוח', 'POST /client/userAutoLogout': 'יציאת לקוח אוטומטית',
        'POST /client/getUserPage': 'צפה בדף לקוח', 'POST /client/requestOrderPage': 'בדק סיכום הזמנה',
        'POST /client/placeOrder': 'ביצע הזמנה', 'POST /client/deleteLastOrderConfirm': 'ביקש לבטל הזמנה',
        'POST /client/deleteLastOrder': 'ביטל הזמנה', 'POST /client/changeNick': 'שינה כינוי',
        'POST /mboard/insertPost': 'פרסם הודעה בלוח', 'POST /mboard/insertImage': 'העלה תמונה ללוח',
        'POST /mboard/deletePost': 'מחק הודעה מהלוח', 'POST /mboard/pinPost': 'נעץ הודעה בלוח',
        'POST /personal/api/order': 'ביצע הזמנה', 'POST /personal/api/delete-last-order': 'ביטל הזמנה',
        'POST /personal/api/nickname': 'שינה כינוי'
    };

    function node(tag, text, className) {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        if (className) element.className = className;
        return element;
    }

    const describe = action => [
        currentTime(action.time),
        labels[`${action.method} ${action.path}`] || `${action.method} ${action.path}`,
        action.customer, action.items.join(', '),
        action.status >= 400 ? `נכשל (${action.status})` : ''
    ].filter(Boolean).join(' — ');

    const kind = client => client.qr ? 'QR' : client.personal ? 'אישי' : client.shop ? 'חנות' :
        client.userClass <= 50 ? 'ניהול' : 'אחר';

    function summaryText(client) {
        return [
            `${client.connected ? '🟢' : '⚪'} ${client.user || 'משתמש לא ידוע'}`, kind(client),
            client.customer && `לקוח: ${client.customer}`, client.qr?.label, client.device, client.ip,
            client.actions[0] && (labels[`${client.actions[0].method} ${client.actions[0].path}`] || client.actions[0].path)
        ].filter(Boolean).join(' · ');
    }

    function facts(client) {
        const qr = client.qr;
        return [
            ['מצב', client.connected ? 'מחובר' : 'פעיל לאחרונה, ללא חיבור חי'],
            ['משתמש', client.user], ['הרשאה', client.userClass ?? ''], ['סוג', kind(client)],
            ['לקוח נבחר', client.customer], ['כתובת IP', client.ip], ['הועבר דרך', client.forwardedFor === client.ip ? '' : client.forwardedFor],
            ['מכשיר', client.device], ['דפדפן', client.userAgent], ['שפה', client.language],
            ['דפים פתוחים', client.connections.map(item => `${item.page} (מאז ${currentTime(item.connectedAt)})`).join(', ')],
            ['נראה לראשונה', currentTime(client.firstSeen)], ['בקשה אחרונה', currentTime(client.lastSeen)],
            ['מספר בקשות', client.requests],
            ...(qr ? [
                ['קוד QR', qr.label], ['כניסה מס׳', `#${qr.visitId}`], ['כניסה ב-', currentTime(qr.enteredAt)],
                ['הזמנות בביקור', `${qr.orders} (${qr.total} ₪)`], ['מזהה מכשיר', qr.deviceId],
                ...Object.entries(qr.details)
            ] : [])
        ].filter(([, value]) => value !== undefined && value !== null && value !== '');
    }

    function update(row, client) {
        const data = JSON.stringify(client);
        if (row.data === data) return;
        row.data = data;
        row.summary.textContent = summaryText(client);
        const details = node('dl', undefined, 'liveFacts');
        facts(client).forEach(([label, value]) => details.append(node('dt', label), node('dd', String(value))));
        const actions = node('ol', undefined, 'liveActions');
        client.actions.forEach(action => actions.append(node('li', describe(action))));
        if (!client.actions.length) actions.append(node('li', 'אין פעולות עדיין'));
        row.body.replaceChildren(details, node('h4', 'פעולות אחרונות'), actions);
    }

    function render(data) {
        const seen = new Set();
        data.clients.forEach((client, index) => {
            seen.add(client.key);
            let row = rows.get(client.key);
            if (!row) {
                row = { element: node('details', undefined, 'liveClient'), summary: node('summary'), body: node('div') };
                row.element.append(row.summary, row.body);
                rows.set(client.key, row);
            }
            update(row, client);
            // Moving only misplaced rows keeps focus and the reader's place.
            if (list.children[index] !== row.element) list.insertBefore(row.element, list.children[index] || null);
        });
        for (const [key, row] of rows) {
            if (seen.has(key)) continue;
            row.element.remove();
            rows.delete(key);
        }
        const connected = data.clients.filter(client => client.connected).length;
        status.textContent = `${connected} מחוברים מתוך ${data.clients.length} — עודכן: ${currentTime(data.capturedAt)}`;
    }

    window.setLiveClientsActive = active => {
        if (!active) {
            source?.close();
            source = null;
            return;
        }
        if (source) return;
        status.textContent = 'מתחבר...';
        source = new EventSource('/manage/status/live');
        source.addEventListener('message', event => {
            try { render(JSON.parse(event.data)); }
            catch (error) { console.error('Unable to show live activity:', error); }
        });
        source.addEventListener('error', () => { status.textContent = 'החיבור החי נותק. מנסה שוב...'; });
    };
})();
