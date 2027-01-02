// Media library tab: how much space the system uses and whether its files are in order.
(function () {
    const $ = id => document.getElementById(id);
    const section = $('storageSection');
    if (!section) return;

    const names = {
        painter: 'תמונות מצייר ה-AI', posts: 'תמונות שהועלו לפורום', items: 'תמונות מוצרים',
        library: 'ספריית התמונות', design: 'תמונות עיצוב ו-QR', audio: 'הקלטות וצלילים', shared: 'תמונות ששותפו',
        database: 'בסיס הנתונים', cache: 'מטמון תמונות', logs: 'קובצי יומן', reports: 'דוחות וגיבויי חשבונות',
        settings: 'קובצי הגדרות ומידע', dependencies: 'ספריות תוכנה', history: 'היסטוריית גרסאות', app: 'קוד המערכת'
    };
    const groups = [['media', 'מדיה'], ['data', 'נתונים'], ['system', 'מערכת']];
    const imageFolders = { painter: 'photobot', posts: 'posts', items: 'items', library: 'library' };
    const checkNames = {
        missingProductImages: 'תמונות מוצרים שחסרות בדיסק', missingPostImages: 'תמונות הודעות שחסרות בדיסק',
        missingAudio: 'צלילים שחסרים בדיסק', orphanAudio: 'קובצי שמע שאינם בספרייה',
        unusedImages: 'תמונות שאינן בשימוש', removedAudio: 'צלילים שהוסרו ועדיין שמורים',
        temporaryFiles: 'קבצים זמניים שנשארו'
    };
    const sources = {
        disk: 'הדיסק', media: 'ספריית התמונות', audio: 'ספריית הצלילים',
        database: 'בסיס הנתונים', references: 'הפניות לתמונות'
    };
    const open = new Set();
    let loading = false;

    // Isolated so right-to-left text does not put the unit before the number.
    function size(bytes) {
        const text = bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + ' GB' :
            bytes >= 1024 ** 2 ? (bytes / 1024 ** 2).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB';
        return '\u2066' + text + '\u2069';
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function button(text, action) {
        const node = element('button', 'outline', text);
        node.type = 'button';
        node.addEventListener('click', action);
        return node;
    }

    function say(text, bad) {
        $('storageMessage').textContent = text || '';
        $('storageMessage').classList.toggle('is-error', Boolean(bad));
    }

    function showImages(options) {
        window.showManageSection($('mediaGrid').closest('details.staff-section'));
        window.showMediaFiles(options);
    }

    async function clearCache() {
        try {
            const response = await fetch('/manage/image-delivery/clear-cache', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
            });
            if (!response.ok) throw new Error();
            await load();
            say('המטמון נוקה');
        } catch (error) {
            say('לא ניתן לנקות את המטמון', true);
        }
    }

    function actionFor(id) {
        if (imageFolders[id]) return button('פתח בספריית התמונות', () => showImages({ folder: imageFolders[id] }));
        if (id === 'audio') return button('פתח ספריית צלילים', () => window.showManageSection($('mediaAudioSection')));
        if (id === 'cache') return button('ניקוי מטמון', clearCache);
        return null;
    }

    function renderTotals(data) {
        const media = data.categories.filter(category => category.group === 'media')
            .reduce((sum, category) => sum + category.bytes, 0);
        const totals = [['המערכת כולה', size(data.totalBytes)], ['מדיה', size(media)]];
        if (data.disk) totals.push(['פנוי בדיסק', size(data.disk.free) + ' מתוך ' + size(data.disk.total)]);
        $('storageTotals').replaceChildren(...totals.map(([label, value]) => {
            const card = element('div', 'storageTotal');
            card.append(element('span', '', label), element('strong', '', value));
            return card;
        }));
        $('storageDisk').hidden = !data.disk;
        if (data.disk) $('storageDisk').value = 1 - data.disk.free / data.disk.total;
    }

    function renderChecks(data) {
        const rows = [];
        const warn = (text, extra) => {
            const row = element('div', 'storageCheck');
            row.append(element('span', '', text));
            if (extra) row.append(extra);
            rows.push(row);
        };
        if (data.disk && data.disk.free / data.disk.total < 0.1) {
            warn('הדיסק כמעט מלא: נשארו ' + size(data.disk.free));
        }
        if (data.failed.length) warn('לא ניתן לבדוק: ' + data.failed.map(name => sources[name]).join(', '));
        if (data.unreadable) warn('קבצים או תיקיות שלא ניתן לקרוא: ' + data.unreadable);
        for (const [key, label] of Object.entries(checkNames)) {
            const check = data.checks[key];
            if (!check || !check.count) continue;
            const text = label + ': ' + check.count + (check.bytes ? ' · ' + size(check.bytes) : '');
            if (key === 'unusedImages') {
                warn(text, button('הצג', () => showImages({ unused: true })));
                continue;
            }
            const details = element('details');
            const list = element('ul');
            list.append(...check.examples.map(path => element('li', '', path)));
            details.append(element('summary', '', 'פירוט'), list);
            warn(text, details);
        }
        if (!rows.length) rows.push(element('p', 'hintText', 'כל הקבצים תקינים'));
        $('storageChecks').replaceChildren(element('h3', '', 'בדיקות תקינות'), ...rows);
    }

    function renderCategory(category, total) {
        const details = element('details', 'storageCategory');
        details.open = open.has(category.id);
        details.addEventListener('toggle', () => open[details.open ? 'add' : 'delete'](category.id));
        const summary = element('summary');
        const meter = element('meter');
        meter.max = total || 1;
        meter.value = category.bytes;
        meter.setAttribute('aria-hidden', 'true');
        const count = category.files + (category.id === 'database' ? ' טבלאות' : ' קבצים');
        summary.append(element('span', 'storageName', names[category.id]), meter,
            element('span', 'hintText', count), element('strong', '', size(category.bytes)));
        details.append(summary);
        const action = actionFor(category.id);
        if (action) details.append(action);
        const list = element('ul', 'storageFiles');
        list.append(...category.largest.map(file => {
            const item = element('li');
            const name = element('bdi', '', file.path);
            const extra = file.rows === undefined ?
                new Date(file.modified).toLocaleDateString('he-IL', { timeZone: globalThis.systemTimeZone }) :
                '~' + file.rows + ' שורות';
            item.append(name, element('span', 'hintText', extra), element('span', '', size(file.bytes)));
            return item;
        }));
        details.append(list);
        return details;
    }

    function render(data) {
        renderTotals(data);
        renderChecks(data);
        $('storageCategories').replaceChildren(...groups.flatMap(([group, title]) => [
            element('h3', '', title),
            ...data.categories.filter(category => category.group === group)
                .map(category => renderCategory(category, data.totalBytes))
        ]));
        $('storageTime').textContent = 'נבדק: ' +
            new Date(data.generated).toLocaleString('he-IL', { timeZone: globalThis.systemTimeZone });
    }

    async function load() {
        if (loading) return;
        loading = true;
        $('storageRefresh').disabled = true;
        say('בודק את הקבצים...');
        try {
            const response = await fetch('/manage/media/storage', { cache: 'no-store' });
            const data = await response.json();
            if (!response.ok || !data.ok) throw new Error();
            render(data);
            say('');
        } catch (error) {
            say('לא ניתן לבדוק את נפח האחסון', true);
        } finally {
            loading = false;
            $('storageRefresh').disabled = false;
        }
    }

    // The scan reads every file, so it runs only when the tab comes into view.
    let shown = false;
    new MutationObserver(() => {
        const visible = section.open && !section.classList.contains('is-tab-hidden');
        if (visible && !shown) load();
        shown = visible;
    }).observe(section, { attributes: true, attributeFilter: ['open', 'class'] });
    $('storageRefresh').addEventListener('click', load);
}());
