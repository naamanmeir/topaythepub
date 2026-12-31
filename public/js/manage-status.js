function statusNumber(value) {
    return new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 }).format(value);
}

function statusBytes(value) {
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${statusNumber(value)} ${units[unit]}`;
}

function statusDuration(seconds) {
    const minutes = Math.floor(seconds / 60);
    return `${statusNumber(Math.floor(minutes / 1440))} ימים, ${Math.floor(minutes % 1440 / 60)} שעות, ${minutes % 60} דקות`;
}

function renderStatusMetrics(id, entries) {
    const grid = document.getElementById(id);
    grid.replaceChildren();
    entries.forEach(([label, value]) => {
        const item = document.createElement('div');
        const term = document.createElement('dt');
        const description = document.createElement('dd');
        term.textContent = label;
        description.textContent = value;
        item.append(term, description);
        grid.append(item);
    });
}

async function statusFetch(url) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) {
        throw new Error(`Request failed (${response.status})`);
    }
    return response.json();
}

function renderCurrentActivity(id, items, describe) {
    const list = document.getElementById(id);
    if (!list) return;
    list.replaceChildren();
    if (!items.length) {
        const empty = document.createElement('li');
        empty.textContent = 'אין פעילות כרגע';
        list.append(empty);
        return;
    }
    items.forEach(item => {
        const row = document.createElement('li');
        row.textContent = describe(item);
        list.append(row);
    });
}

function currentTime(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('he-IL', { timeZone: globalThis.systemTimeZone });
}

async function loadCurrentStatus() {
    const button = document.getElementById('currentRefresh');
    const status = document.getElementById('currentStatus');
    if (!button || button.disabled) return;
    button.disabled = true;
    status.textContent = 'טוען פעילות נוכחית...';
    try {
        const data = await statusFetch('/manage/status/current');
        renderCurrentActivity('currentStaff', data.staff, user =>
            `${user.username} (class ${user.userClass})${user.loggedInAt ? ` — ${currentTime(user.loggedInAt)}` : ''}`);
        renderCurrentActivity('currentCustomers', data.customers, user =>
            `${user.name}${user.nick ? ` (${user.nick})` : ''} — ${user.id}`);
        renderCurrentActivity('currentApps', data.apps, app =>
            `${app.personal ? 'אישי' : app.shop ? 'חנות' : 'אחר'} — ${app.user || 'משתמש לא ידוע'} — ${app.page || 'App'}${app.connectedAt ? ` — ${currentTime(app.connectedAt)}` : ''}`);
        status.textContent = `עודכן: ${currentTime(data.capturedAt)}`;
    } catch (error) {
        console.error('Unable to load current activity:', error);
        status.textContent = 'לא ניתן לטעון פעילות נוכחית. נסו לרענן.';
    } finally {
        button.disabled = false;
    }
}

async function loadUsageStatus() {
    const button = document.getElementById('usageRefresh');
    const status = document.getElementById('usageStatus');
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'טוען נתונים...';
    renderStatusMetrics('clientMetrics', []);
    renderStatusMetrics('usageMetrics', []);
    try {
        const usage = await statusFetch('/manage/status/usage');
        const data = usage.statistics;
        renderStatusMetrics('clientMetrics', [
            ['לקוחות', statusNumber(data.clients)],
            ['לקוחות שהזמינו היום', statusNumber(data.clientsOrderedToday)],
            ['לקוחות עם יתרה חיובית', statusNumber(data.clientsWithBalance)],
            ['יתרת חשבונות נוכחית', `${statusNumber(data.balance)} ₪`],
            ['ערך הזמנות היום', `${statusNumber(data.orderValueToday)} ₪`],
            ['ערך הזמנות שטרם דווחו', `${statusNumber(data.unreportedOrderValue)} ₪`],
            ['חשבונות צוות', statusNumber(data.staff)]
        ]);
        renderStatusMetrics('usageMetrics', [
            ['הזמנות שנשמרו', statusNumber(data.orders)],
            ['הזמנות היום', statusNumber(data.ordersToday)],
            ['הזמנות שטרם דווחו', statusNumber(data.unreportedOrders)],
            ['מוצרים', statusNumber(data.products)],
            ['מוצרים בתפריט', statusNumber(data.availableProducts)],
            ['מוצרים שלא בתפריט', statusNumber(data.products - data.availableProducts)],
            ['הודעות בלוח', statusNumber(data.posts)]
        ]);
        status.textContent = `עודכן: ${new Date(usage.capturedAt).toLocaleString('he-IL', { timeZone: globalThis.systemTimeZone })}`;
    } catch (error) {
        console.error('Unable to load usage statistics:', error);
        status.textContent = 'לא ניתן לטעון סטטיסטיקה. נסו לרענן.';
    } finally {
        button.disabled = false;
    }
}

let terminalsTimer = null;
let terminalsLoading = false;

async function connectedTerminalsStatus() {
    if (terminalsLoading) return;
    terminalsLoading = true;
    const terminals = document.getElementById('connectedTerminals');
    const shopCounts = ['connectedShopTerminals', 'messageTerminals']
        .map(id => document.getElementById(id)).filter(Boolean);
    try {
        await Promise.all([
            (async () => {
                if (!terminals) return;
                try {
                    const data = await statusFetch('/events/status');
                    terminals.textContent = `חיבורי אירועים פעילים: ${statusNumber(data.clients)}`;
                } catch (error) {
                    console.error('Unable to load event connections:', error);
                    terminals.textContent = 'לא ניתן לטעון את מספר החיבורים.';
                }
            })(),
            (async () => {
                if (!shopCounts.length) return;
                try {
                    const data = await statusFetch('/manage/status/message/recipients');
                    const personal = data.recipients.filter(client => client.personal).length;
                    const storefront = data.recipients.length - personal;
                    shopCounts.forEach(element => {
                        element.textContent = `חנות מחוברת: ${statusNumber(storefront)} | אישי מחובר: ${statusNumber(personal)}`;
                    });
                } catch (error) {
                    console.error('Unable to load connected terminals:', error);
                    shopCounts.forEach(element => {
                        element.textContent = 'לא ניתן לטעון את מספר החיבורים.';
                    });
                }
            })()
        ]);
    } finally {
        terminalsLoading = false;
    }
}

function setManageStatusActive(active, showDetails = true) {
    if (terminalsTimer !== null) clearInterval(terminalsTimer);
    terminalsTimer = null;
    globalThis.setLiveClientsActive?.(active && showDetails);
    if (active) {
        connectedTerminalsStatus();
        if (showDetails) loadCurrentStatus();
        terminalsTimer = setInterval(() => {
            if (!document.hidden) {
                connectedTerminalsStatus();
                if (showDetails) loadCurrentStatus();
            }
        }, 20000);
    }
}

async function loadSystemStatus() {
    const button = document.getElementById('systemRefresh');
    const status = document.getElementById('systemStatus');
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'טוען נתונים...';
    renderStatusMetrics('systemMetrics', []);
    try {
        const data = await statusFetch('/manage/status/system');
        const system = data.system;
        const memoryUsed = system.totalMemory - system.freeMemory;
        renderStatusMetrics('systemMetrics', [
            ['מצב שרת', 'פעיל'],
            ['מסד נתונים', data.database.available ? `מחובר (${data.database.version})` : 'לא זמין'],
            ['זמן מענה מסד נתונים', data.database.available ? `${statusNumber(data.database.latencyMs)} ms` : 'לא זמין'],
            ['גרסת אפליקציה', data.app.version],
            ['גרסת Node.js', data.app.node],
            ['זמן פעילות אפליקציה', statusDuration(data.app.uptime)],
            ['מערכת הפעלה', `${system.type} ${system.release} (${system.arch})`],
            ['זמן פעילות מערכת', statusDuration(system.uptime)],
            ['מעבדים לוגיים', statusNumber(system.cpus)],
            ['דגם מעבד', system.cpuModel || 'לא זמין'],
            ['עומס מערכת (1 / 5 / 15 דקות)', system.load.map(statusNumber).join(' / ')],
            ['זיכרון מערכת בשימוש', `${statusBytes(memoryUsed)} / ${statusBytes(system.totalMemory)} (${statusNumber(memoryUsed / system.totalMemory * 100)}%)`],
            ['זיכרון מערכת פנוי', statusBytes(system.freeMemory)],
            ['זיכרון תהליך (RSS)', statusBytes(data.process.rss)],
            ['זיכרון JavaScript בשימוש', `${statusBytes(data.process.heapUsed)} / ${statusBytes(data.process.heapTotal)}`],
            ['זיכרון חיצוני של התהליך', statusBytes(data.process.external)],
            ['זיכרון ArrayBuffer', statusBytes(data.process.arrayBuffers)],
            ['שטח דיסק זמין', data.disk ? `${statusBytes(data.disk.available)} / ${statusBytes(data.disk.total)} (${statusNumber(data.disk.total ? data.disk.available / data.disk.total * 100 : 0)}%)` : 'לא זמין']
        ]);
        status.textContent = `עודכן: ${currentTime(data.capturedAt)}`;
    } catch (error) {
        console.error('Unable to load system status:', error);
        status.textContent = 'לא ניתן לטעון מידע מערכת. נסו לרענן.';
    } finally {
        button.disabled = false;
    }
}

document.getElementById('usageRefresh').addEventListener('click', loadUsageStatus);
document.getElementById('systemRefresh').addEventListener('click', loadSystemStatus);
document.getElementById('currentRefresh')?.addEventListener('click', loadCurrentStatus);
