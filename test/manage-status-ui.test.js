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
    for (const id of ['usageRefresh', 'usageStatus', 'clientMetrics', 'usageMetrics', 'connectedTerminals', 'systemRefresh', 'systemStatus', 'systemMetrics']) {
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
    assert.match(panel, /<details class="staff-section">\s*<summary>מסופים וחיבורים<\/summary>/);
    assert.match(panel, /<details class="staff-section">\s*<summary>מצב ומידע מערכת<\/summary>/);
    assert.ok(panel.indexOf('id="clientMetrics"') < panel.indexOf('id="connectedTerminals"'));
    assert.ok(panel.indexOf('id="connectedTerminals"') < panel.indexOf('id="systemMetrics"'));
    assert.match(panel, /id="usageMetrics"/);

    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    const nav = script.slice(script.indexOf('function navtab('), script.indexOf('function initBackToTop('));
    const page = { style: {} };
    const calls = [];
    const context = {
        document: {
            getElementsByClassName: () => [page],
            getElementById: () => page,
            querySelectorAll: () => [],
            querySelector: () => null
        },
        setManageStatusActive: active => calls.push(active),
        loadUsageStatus: () => calls.push('usage'),
        loadSystemStatus: () => calls.push('system')
    };
    vm.runInNewContext(nav, context);
    context.navtab('manage');
    assert.deepEqual(calls, [true, 'usage', 'system']);
    assert.equal(page.style.display, 'block');
    calls.length = 0;
    context.navtab('products');
    assert.deepEqual(calls, [false]);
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

test('terminal connection polling starts and stops with the management tab', async () => {
    const responses = { '/events/status': { clients: 4 } };
    const { context, elements } = setup(responses);
    let timer;
    let cleared = false;
    context.setInterval = (callback, delay) => { assert.equal(delay, 20000); timer = callback; return 123; };
    context.clearInterval = id => { assert.equal(id, 123); cleared = true; };
    context.setManageStatusActive(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.connectedTerminals.textContent, /4/);
    responses['/events/status'] = new Error('offline');
    timer();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.connectedTerminals.textContent, /לא ניתן/);
    context.setManageStatusActive(false);
    assert.equal(cleared, true);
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
