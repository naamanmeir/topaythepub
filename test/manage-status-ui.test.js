const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(responses) {
    const elements = {};
    function element() {
        return {
            disabled: false, textContent: '', children: [],
            addEventListener() {},
            append(...children) { this.children.push(...children); },
            replaceChildren(...children) { this.children = children; }
        };
    }
    for (const id of ['usageRefresh', 'usageStatus', 'clientMetrics', 'usageMetrics', 'connectedTerminals', 'connectedShopTerminals', 'messageTerminals', 'systemRefresh', 'systemStatus', 'systemMetrics', 'currentRefresh', 'currentStatus', 'currentStaff', 'currentCustomers', 'currentApps']) {
        elements[id] = element();
    }
    const context = {
        document: { getElementById: id => elements[id], createElement: element },
        fetch: async url => {
            const value = responses[url];
            if (value instanceof Error) throw value;
            return { ok: true, headers: { get: () => 'application/json' }, json: async () => value };
        },
        console: { error() {} },
        Intl, Date
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-status.js'), 'utf8'), context);
    return { context, elements };
}

test('management tab contains foldable store and technical sections and loads status', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.match(template, /data-target="manage"/);
    assert.doesNotMatch(template, /data-target="usage"/);
    assert.doesNotMatch(template, /data-target="systemInfo"/);
    const panel = template.split('id="manage">')[1].split('<!-- shop theme editor -->')[0];
    assert.match(panel, /<details class="staff-section" open>\s*<summary>לקוחות וכספים<\/summary>/);
    assert.match(panel, /<details class="staff-section" open data-default-tab>\s*<summary>מסופים וחיבורים — <span id="connectedShopTerminals"/);
    assert.match(panel, /<details class="staff-section">\s*<summary>מצב ומידע מערכת<\/summary>/);
    assert.ok(panel.indexOf('id="connectedTerminals"') < panel.indexOf('id="clientMetrics"'));
    assert.ok(panel.indexOf('id="connectedTerminals"') < panel.indexOf('id="systemMetrics"'));
    assert.match(panel, /id="liveClients"/);
    assert.match(panel, /id="usageMetrics"/);

    const messages = template.split('id="messages">')[1].split('<!-- clients -->')[0];
    assert.match(messages, /id="messageTerminals"/);
    assert.match(messages, /<details class="staff-section" id="broadcastSection">\s*<summary>הודעה ללקוחות<\/summary>/);
    assert.match(messages, /<details class="staff-section" id="forumMessagesSection" open>\s*<summary>הודעות פורום<\/summary>/);
    assert.ok(messages.indexOf('id="forumMessagesSection"') < messages.indexOf('id="displayMessagesTable"'));
    assert.doesNotMatch(panel, /id="broadcastForm"/);

    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    const nav = script.slice(script.indexOf('function navtab('), script.indexOf('function initBackToTop('));
    const page = { style: {} };
    const calls = [];
    const context = {
        window: {},
        document: {
            getElementsByClassName: () => [page],
            getElementById: () => page,
            querySelectorAll: () => [],
            querySelector: () => null
        },
        setManageStatusActive: (active, details) => calls.push([active, details]),
        loadUsageStatus: () => calls.push('usage'),
        loadSystemStatus: () => calls.push('system')
    };
    vm.runInNewContext(nav, context);
    context.navtab('manage');
    assert.deepEqual(calls, [[true, true], 'usage', 'system']);
    assert.equal(page.style.display, 'block');
    calls.length = 0;
    context.navtab('products');
    assert.deepEqual(calls, [[false, true]]);
    calls.length = 0;
    context.navtab('messages');
    assert.deepEqual(calls, [[true, false]]);
});

test('data actions are grouped under the management tab', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.doesNotMatch(template, /data-target="data"|id="data"/);
    const panel = template.split('id="manage">')[1].split('<!-- shop theme editor -->')[0];
    assert.ok(panel.indexOf('<summary>נתונים</summary>') < panel.indexOf('<summary>מסופים וחיבורים'));
    const data = panel.split('<summary>נתונים</summary>')[1].split('<summary>מסופים וחיבורים')[0];
    assert.match(data, /<details class="archive staff-section">[\s\S]*?requestReportArchive\(\)/);
    for (const action of ['getAllData(1)', 'getAllData(2)', 'getAllData(3)', 'getAllData(4)',
        'backupTable()', 'resetAfterReport()']) {
        assert.ok(data.includes(`onclick="${action}"`), `Missing ${action}`);
    }
    assert.ok(data.indexOf('id="resetDbData"') < data.lastIndexOf('</details>'));
});

test('data is the first management subtab without changing the default or rebuilt selection', () => {
    const classes = () => ({
        values: new Set(),
        toggle(name, enabled) { if (enabled) this.values.add(name); else this.values.delete(name); },
        remove(name) { this.values.delete(name); }
    });
    const page = {
        nav: null,
        hasAttribute: () => false,
        querySelector(selector) {
            if (selector === '[data-personal-tab]') return null;
            return this.nav?.children.find(button => button.classList.values.has('is-active')) || null;
        },
        querySelectorAll(selector) {
            if (selector === '.pageSubnav') return this.nav ? [this.nav] : [];
            if (selector === '.is-tab-hidden') return this.sections.filter(section => section.classList.values.has('is-tab-hidden'));
            if (selector === 'details.staff-section') return this.sections;
        },
        insertBefore(nav) { this.nav = nav; }
    };
    page.sections = ['נתונים', 'מסופים וחיבורים'].map((text, index) => ({
        parentElement: page,
        classList: classes(),
        querySelector: () => ({ childNodes: [{ nodeType: 3, textContent: text }] }),
        closest: () => null,
        hasAttribute: name => name === 'data-default-tab' && index === 1
    }));
    page.closest = () => null;
    const context = {
        window: {},
        document: {
            querySelectorAll: () => [],
            createElement: tag => ({
                children: [], classList: classes(),
                setAttribute() {},
                append(child) { this.children.push(child); },
                addEventListener(type, handler) { this[type] = handler; },
                remove() { if (tag === 'nav') page.nav = null; }
            })
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-tabs.js'), 'utf8'), context);
    context.window.buildManageTabs(page);
    assert.deepEqual(page.nav.children.map(button => button.textContent), ['נתונים', 'מסופים וחיבורים']);
    assert.equal(page.nav.children[1].classList.values.has('is-active'), true);
    context.window.showManageSection(page.sections[0]);
    assert.equal(page.sections[0].open, true);
    assert.equal(page.nav.children[0].classList.values.has('is-active'), true);
    context.window.buildManageTabs(page);
    assert.equal(page.nav.children[0].classList.values.has('is-active'), true);
});

test('messages subtab opens ticker sections without creating tabs for their nested controls', () => {
    function node(tag) {
        return {
            children: [], classList: {
                values: new Set(),
                toggle(name, enabled) { if (enabled) this.values.add(name); else this.values.delete(name); },
                remove(name) { this.values.delete(name); }
            },
            setAttribute() {},
            append(...children) { this.children.push(...children); },
            addEventListener(type, handler) { this[type] = handler; }
        };
    }
    const page = {
        id: 'messages', closest: () => null, hasAttribute: () => false,
        querySelector: () => null,
        querySelectorAll(selector) { return selector === 'details.staff-section' ? this.sections : []; },
        insertBefore(nav) { this.nav = nav; }
    };
    function section(text, parent) {
        return {
            parentElement: parent, classList: node('section').classList,
            querySelector: () => ({ childNodes: [{ nodeType: 3, textContent: text }] }),
            closest: () => null, hasAttribute: () => false
        };
    }
    const broadcast = section('הודעה ללקוחות', page);
    const ticker = section('הודעות רצות', page);
    ticker.closest = selector => selector === 'details.staff-section' ? ticker : null;
    const forum = section('הודעות פורום', page);
    const design = section('עיצוב ותצוגה', ticker);
    page.sections = [broadcast, ticker, forum, design];
    const context = { window: {}, document: { querySelectorAll: () => [], createElement: node } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-tabs.js'), 'utf8'), context);
    context.window.buildManageTabs(page);
    assert.deepEqual(page.nav.children.map(button => button.textContent), ['הודעה ללקוחות', 'הודעות רצות', 'הודעות פורום']);
    page.nav.children[1].click();
    assert.equal(ticker.open, true);
    assert.equal(ticker.classList.values.has('is-tab-hidden'), false);
    assert.equal(broadcast.classList.values.has('is-tab-hidden'), true);
    assert.equal(forum.classList.values.has('is-tab-hidden'), true);
    assert.equal(design.classList.values.has('is-tab-hidden'), false);
    page.nav.children[2].click();
    assert.equal(forum.classList.values.has('is-tab-hidden'), false);
    assert.equal(ticker.classList.values.has('is-tab-hidden'), true);
});

test('robot menus combine related sections and restore the active group after rebuilding', () => {
    function node(tag) {
        return {
            children: [], classList: {
                values: new Set(),
                toggle(name, enabled) { if (enabled) this.values.add(name); else this.values.delete(name); },
                remove(name) { this.values.delete(name); }
            },
            setAttribute(name, value) { this[name] = value; },
            append(...children) { this.children.push(...children); },
            addEventListener(type, handler) { this[type] = handler; },
            remove() { if (tag === 'nav') page.nav = null; }
        };
    }
    const page = {
        id: 'chatbot', nav: null, closest: () => null, hasAttribute: () => false,
        querySelector(selector) {
            if (selector === '[data-personal-tab]') return null;
            return this.nav?.children.find(button => button.classList.values.has('is-active')) || null;
        },
        querySelectorAll(selector) {
            if (selector === '.pageSubnav') return this.nav ? [this.nav] : [];
            if (selector === '.is-tab-hidden') return this.sections.filter(section => section.classList.values.has('is-tab-hidden'));
            if (selector === 'details.staff-section') return this.sections;
            return [];
        },
        insertBefore(nav) { this.nav = nav; }
    };
    const definitions = [
        ['chatbot', '', 'Chat'], ['relevance', '', 'Relevance'], ['webSearch', '', 'Web'],
        ['forum', '', 'Forum'], ['instructions', '', 'Instructions'], ['painter', '', 'Painter'],
        ['alerts', '', 'Alerts'], ['commands_he', '', 'Hebrew'], ['commands_en', '', 'English'],
        ['', '', 'מפתחות API'], ['', 'botTestSection', 'Test'],
        ['', 'botFactsSection', 'Facts'], ['', 'botErrorsSection', 'Errors']
    ];
    page.sections = definitions.map(([key, id, text]) => ({
        dataset: { section: key }, id, parentElement: page, classList: node('section').classList,
        querySelector: () => ({ childNodes: [{ nodeType: 3, textContent: text }] }),
        closest: () => null
    }));
    const context = { window: {}, document: { querySelectorAll: () => [], createElement: node } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-tabs.js'), 'utf8'), context);
    context.window.buildManageTabs(page);
    assert.deepEqual(page.nav.children.map(button => button.textContent),
        ['צ׳אטבוט', 'רובוט התמונות', 'פקודות והוראות', 'שירות ותחזוקה']);
    const visible = () => page.sections.filter(section => !section.classList.values.has('is-tab-hidden'))
        .map(section => section.dataset.section || section.id || 'credentials');
    assert.deepEqual(visible(), ['chatbot', 'relevance', 'webSearch', 'forum', 'botTestSection', 'botFactsSection']);
    page.nav.children[1].click();
    assert.deepEqual(visible(), ['painter']);
    page.nav.children[2].click();
    assert.deepEqual(visible(), ['instructions', 'commands_he', 'commands_en']);
    page.nav.children[3].click();
    assert.deepEqual(visible(), ['alerts', 'credentials', 'botErrorsSection']);
    assert.equal(page.nav.children[3]['aria-pressed'], 'true');
    context.window.buildManageTabs(page);
    assert.equal(page.nav.children[3].classList.values.has('is-active'), true);
    context.window.showManageSection(page.sections[1]);
    assert.equal(page.nav.children[0].classList.values.has('is-active'), true);
    assert.equal(page.sections[1].open, true);
    assert.equal(page.sections[1].classList.values.has('is-tab-hidden'), false);
});

test('main menu keeps the active group visible after direct or category navigation', () => {
    let update;
    let height;
    const groups = ['products', 'clients', 'media'].map(id => ({
        id,
        active: id === 'products',
        classList: {
            current: false,
            toggle(name, value) { if (name === 'is-current') this.current = value; },
            contains(name) { return name === 'is-current' && this.current; }
        },
        category: {
            setAttribute(name, value) { this[name] = value; },
            addEventListener(name, callback) { this[name] = callback; }
        },
        querySelector(selector) {
            if (selector === '.manageNavBtn.is-active') return this.active ? this.button : null;
            if (selector === '.manageNavCategory') return this.category;
            return this.button;
        }
    }));
    for (const group of groups) group.button = { click() {
        for (const item of groups) item.active = item === group;
        update();
    } };
    const nav = { querySelectorAll: () => groups, getBoundingClientRect: () => ({ height: 110 }) };
    const context = {
        document: { getElementById: () => nav, documentElement: { style: { setProperty: (name, value) => { height = value; } } } },
        window: { addEventListener() {} },
        MutationObserver: class { constructor(callback) { update = callback; } observe() {} }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-nav.js'), 'utf8'), context);
    assert.equal(groups[0].category['aria-pressed'], 'true');
    groups[2].category.click();
    assert.equal(groups[2].classList.current, true);
    assert.equal(groups[0].category['aria-pressed'], 'false');
    groups[1].button.click();
    assert.equal(groups[1].classList.current, true);
    assert.equal(height, '110px');
});

test('design categories sort related sections, remember selections and restore them when rebuilt', () => {
    function node(tag) {
        return {
            tag, children: [], classList: {
                values: new Set(),
                toggle(name, enabled) { if (enabled) this.values.add(name); else this.values.delete(name); },
                remove(name) { this.values.delete(name); }
            },
            setAttribute() {},
            append(...children) { this.children.push(...children); },
            addEventListener(type, handler) { this[type] = handler; },
            remove() { if (tag === 'nav') page.nav = null; }
        };
    }
    const page = {
        id: 'shopTheme', nav: null,
        hasAttribute: () => false, closest: () => null,
        querySelector(selector) {
            if (selector === '[data-personal-tab]') return null;
            return this.nav?.children.flatMap(group => group.children[1].children)
                .find(button => button.classList.values.has('is-active')) || null;
        },
        querySelectorAll(selector) {
            if (selector === '.pageSubnav') return this.nav ? [this.nav] : [];
            if (selector === '.is-tab-hidden') return this.sections.filter(section => section.classList.values.has('is-tab-hidden'));
            if (selector === 'details.staff-section') return this.sections;
        },
        insertBefore(nav) { this.nav = nav; }
    };
    page.sections = [
        ['ערכת תצוגה', 'themeGallerySection'], ['רקע', 'backgroundSettingsSection'],
        ['הדרכה', 'usageCoachPanel'], ['אנימציית שם המשתמש', 'nameInvitePanel'],
        ['משחקים', 'gamesPanel'], ['כותרת', 'touchAnimationPanel'],
        ['טעינה', 'loaderDesignSection'], ['צלילים', 'audioDesignSection'],
        ['פס גלילה', 'productScrollbarPanel'], ['חלון משתמש', 'userWindowPanel'], ['כרטיסי מוצרים', 'productCardsPanel']
    ].map(([text, id]) => ({
        id,
        parentElement: page, classList: node('section').classList,
        querySelector: () => ({ childNodes: [{ nodeType: 3, textContent: text }] }),
        closest: () => null, hasAttribute: () => false
    }));
    const context = { window: {}, document: { querySelectorAll: () => [], createElement: node } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-tabs.js'), 'utf8'), context);
    context.window.buildManageTabs(page);
    assert.deepEqual(page.nav.children.map(group => group.children[0].textContent),
        ['ערכת עיצוב', 'רקע', 'רכיבי החנות', 'אנימציות', 'מגע ומשחקים', 'צלילים וטעינה']);
    assert.deepEqual(page.nav.children[2].children[1].children.map(button => button.textContent), ['כרטיסי מוצרים', 'פס גלילה', 'חלון משתמש']);
    page.nav.children[2].children[1].children[1].click();
    assert.equal(page.sections[8].open, true);
    assert.equal(page.sections[8].classList.values.has('is-tab-hidden'), false);
    assert.deepEqual(page.nav.children[3].children[1].children.map(button => button.textContent), ['אנימציית שם המשתמש', 'הדרכה']);
    assert.deepEqual(page.nav.children[4].children[1].children.map(button => button.textContent), ['כותרת', 'משחקים']);
    assert.deepEqual(page.nav.children[5].children[1].children.map(button => button.textContent), ['צלילים', 'טעינה']);
    page.nav.children[3].children[0].click();
    assert.equal(page.sections[3].open, true);
    assert.equal(page.sections[3].classList.values.has('is-tab-hidden'), false);
    page.nav.children[3].children[1].children[1].click();
    page.nav.children[4].children[0].click();
    assert.equal(page.sections[5].classList.values.has('is-tab-hidden'), false);
    page.nav.children[3].children[0].click();
    assert.equal(page.sections[2].classList.values.has('is-tab-hidden'), false);
    assert.equal(page.nav.children.filter(group => group.classList.values.has('is-current')).length, 1);
    page.nav.children[1].children[1].children[0].click();
    assert.equal(page.sections[1].open, true);
    context.window.buildManageTabs(page);
    assert.equal(page.nav.children[1].children[1].children[0].classList.values.has('is-active'), true);
    page.nav.children[0].children[1].children[0].click();
    const imageSection = { parentElement: { closest: () => page.sections[1] } };
    context.window.showManageSection(imageSection);
    assert.equal(page.nav.children[1].children[1].children[0].classList.values.has('is-active'), true);
    assert.equal(page.sections[1].open, true);
    assert.equal(imageSection.open, true);
});

test('background options are grouped as separately foldable sections', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const background = template.split('id="backgroundSettingsSection">')[1].split('id="loaderDesignSection"')[0];
    assert.match(background, /<summary>רקע<\/summary>/);
    assert.match(background, /<summary>רקע עדין<\/summary>[\s\S]*id="backgroundSelect"/);
    assert.match(background, /id="backgroundImageSection">[\s\S]*<summary>רקע תמונה<\/summary>/);
    assert.match(background, /<summary>שכבות רקע<\/summary>[\s\S]*id="backgroundImageOpacity"/);
});

test('message filters and bulk save stay above the only section scroll area', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const forum = template.split('id="forumMessagesSection"')[1].split('<!-- clients -->')[0];
    const filters = forum.indexOf('id="messageTypeFilter"');
    const save = forum.indexOf('onclick="saveAllDisplayMessages()"');
    const list = forum.indexOf('id="displayMessagesTable"');
    assert.ok(filters >= 0 && filters < save && save < list);
    const styles = fs.readFileSync(require.resolve('../public/css/staff.css'), 'utf8');
    assert.match(styles, /#forumMessagesSection\[open\][^{]*\{[^}]*max-height:\s*none;[^}]*overflow:\s*visible;/);
    assert.match(styles, /\.staff-panel \.messageTable\s*\{[^}]*max-height:\s*55vh;[^}]*overflow:\s*auto;/);
});

test('usage renders finance, customer and order metrics', async () => {
    const { context, elements } = setup({
        '/manage/status/usage': { capturedAt: '2026-01-01T00:00:00Z', statistics: {
            clients: 3, balance: 12, clientsOrderedToday: 1, clientsWithBalance: 2,
            orderValueToday: 8, unreportedOrderValue: 9, orders: 10, ordersToday: 2, unreportedOrders: 4,
            products: 5, availableProducts: 3, posts: 7, staff: 2
        } }
    });
    await context.loadUsageStatus();
    assert.equal(elements.clientMetrics.children.length, 7);
    assert.equal(elements.clientMetrics.children[0].children[1].textContent, '3');
    assert.equal(elements.clientMetrics.children[4].children[1].textContent, '8 ₪');
    assert.equal(elements.usageMetrics.children.length, 7);
    assert.equal(elements.usageMetrics.children[5].children[1].textContent, '2');
    assert.equal(elements.usageRefresh.disabled, false);
});

test('current activity renders staff, customer and connected app details', async () => {
    const { context, elements } = setup({
        '/manage/status/current': {
            capturedAt: '2026-12-09T10:00:00Z',
            staff: [{ username: 'manager', userClass: 50, loggedInAt: '2026-12-09T09:00:00Z' }],
            customers: [{ id: 12, name: 'Customer', nick: 'C' }],
            apps: [
                { user: 'manager', shop: true, page: '/app', connectedAt: '2026-12-09T09:30:00Z' },
                { user: 'Alice', personal: true, shop: true, page: '/personal/' },
                { user: 'manager', shop: false, page: '/manage' }
            ]
        }
    });
    await context.loadCurrentStatus();
    assert.match(elements.currentStaff.children[0].textContent, /manager/);
    assert.match(elements.currentCustomers.children[0].textContent, /Customer/);
    assert.match(elements.currentApps.children[0].textContent, /\/app/);
    assert.match(elements.currentApps.children[0].textContent, /חנות/);
    assert.match(elements.currentApps.children[1].textContent, /אישי.*Alice/);
    assert.match(elements.currentApps.children[2].textContent, /אחר/);
    assert.equal(elements.currentRefresh.disabled, false);
});

test('management connection details work without the admin-only staff and customer lists', async () => {
    const { context, elements } = setup({
        '/manage/status/current': {
            capturedAt: '2026-12-09T10:00:00Z',
            staff: [], customers: [], apps: [{ user: 'shop', page: '/app' }]
        }
    });
    delete elements.currentStaff;
    delete elements.currentCustomers;
    await context.loadCurrentStatus();
    assert.match(elements.currentApps.children[0].textContent, /shop/);
    assert.match(elements.currentStatus.textContent, /עודכן/);
});

test('terminal counts update on management and messages tabs and report failures independently', async () => {
    const responses = {
        '/events/status': { clients: 4 },
        '/manage/status/message/recipients': { recipients: [{ personal: false }, { personal: true }, { personal: true }] }
    };
    const { context, elements } = setup(responses);
    let detailLoads = 0;
    context.loadCurrentStatus = () => { detailLoads++; };
    let timer;
    let cleared = false;
    context.setInterval = (callback, delay) => { assert.equal(delay, 20000); timer = callback; return 123; };
    context.clearInterval = id => { assert.equal(id, 123); cleared = true; };
    context.setManageStatusActive(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.connectedTerminals.textContent, /4/);
    assert.match(elements.connectedShopTerminals.textContent, /חנות מחוברת: 1 \| אישי מחובר: 2/);
    assert.equal(elements.messageTerminals.textContent, elements.connectedShopTerminals.textContent);
    assert.equal(detailLoads, 1);
    responses['/events/status'] = new Error('offline');
    responses['/manage/status/message/recipients'] = { recipients: [{}] };
    timer();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.connectedTerminals.textContent, /לא ניתן/);
    assert.match(elements.messageTerminals.textContent, /1/);
    assert.match(elements.messageTerminals.textContent, /אישי מחובר: 0/);
    assert.equal(detailLoads, 2);
    context.setManageStatusActive(false);
    assert.equal(cleared, true);
    context.setManageStatusActive(true, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(detailLoads, 2);
    responses['/manage/status/message/recipients'] = new Error('offline');
    timer();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.messageTerminals.textContent, /לא ניתן/);
    context.setManageStatusActive(false);
});

test('system displays partial failures and clears stale values on refresh failure', async () => {
    const responses = {
        '/manage/status/system': {
            capturedAt: '2026-01-01T00:00:00Z',
            app: { version: '1', node: 'v22', uptime: 100 },
            system: { type: 'Linux', release: '1', arch: 'x64', cpus: 2, uptime: 200, load: [0, 1, 2], totalMemory: 2048, freeMemory: 1024 },
            process: { rss: 100, heapUsed: 50, heapTotal: 80, external: 10, arrayBuffers: 5 },
            database: { available: false }, disk: null
        }
    };
    const { context, elements } = setup(responses);
    await context.loadSystemStatus();
    assert.equal(elements.systemMetrics.children[1].children[1].textContent, 'לא זמין');
    assert.equal(elements.systemMetrics.children.at(-1).children[1].textContent, 'לא זמין');
    responses['/manage/status/system'] = new Error('offline');
    await context.loadSystemStatus();
    assert.equal(elements.systemMetrics.children.length, 0);
    assert.match(elements.systemStatus.textContent, /לא ניתן/);
    assert.equal(elements.systemRefresh.disabled, false);
});
