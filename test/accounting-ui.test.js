'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ejs = require('ejs');

class Element {
    constructor() { this.children = []; this.events = {}; this.dataset = {}; this.value = ''; this.checked = false; }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.append(child); }
    replaceChildren(...children) { this.children = children; }
    querySelector() { return this.body; }
    addEventListener(name, callback) { this.events[name] = callback; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    click() { this.clicked = true; }
    remove() { this.removed = true; }
}

function setup(manager = true) {
    const template = fs.readFileSync(require.resolve('../views/partials/accounting-workspace.ejs'), 'utf8');
    const elements = Object.fromEntries([...template.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, Object.assign(new Element(), { id })]));
    for (const id of ['reportTable', 'reportDaily']) elements[id].body = new Element();
    elements.reportSort.value = 'newest';
    if (manager) elements.accounting = new Element();
    const report = () => ({ filters: { mode: 'current', from: '', to: '' },
        token: 'a'.repeat(64), timeZone: 'UTC', createdAt: '2027-01-01T10:00:00Z',
        clients: [{ id: 1, account: 50, name: '<script>name</script>', lastAction: '2026-12-31 10:05:59', sum: 20 },
            { id: 2, account: 51, name: 'Buyer Two', lastAction: '2027-01-01 09:12:01', sum: 7 }],
        orders: [{ orderid: 1, account: 50, client: '<script>name</script>', date: '2026-12-31 10:05:59', info: 'Beer', sum: 20, sign: 0 },
            { orderid: 2, account: 51, accountName: 'Buyer Two', client: 'Old name', date: '2027-01-01 09:12:01', info: 'Tea', sum: 7, sign: 1 }],
        total: 27, orderTotal: 27, warnings: [], closeScope: { clients: 2, orders: 1 } });
    const view = filters => {
        const data = { ...report(), filters };
        if (filters.mode === 'open') {
            data.orders = data.orders.filter(row => row.sign === 0);
            data.orderTotal = data.orders.reduce((sum, row) => sum + row.sum, 0);
        }
        return data;
    };
    const calls = [];
    const links = [];
    const history = [{ id: 'b'.repeat(36), kind: 'backup', createdAt: '2027-01-01' }];
    const flags = { failClose: false, prints: 0 };
    const response = (value, ok = true) => ({ ok, status: ok ? 200 : 409,
        json: async () => value, text: async () => JSON.stringify(value), headers: { get: () => 'application/json' } });
    const context = {
        document: { getElementById: id => elements[id], createElement: () => new Element(),
            querySelectorAll: () => [elements.reportFrom, elements.reportTo],
            body: { classList: { add() {}, remove() {} }, appendChild: link => links.push(link) } },
        window: { uiConfirm: () => true, print: () => flags.prints++ }, URLSearchParams,
        fetch: async (url, options) => {
            calls.push({ url, options });
            if (url.includes('getListOfArchiveReport')) return response(['clients_2026']);
            if (url.endsWith('/history')) return response(history);
            if (url.includes('/preview')) {
                const filters = Object.fromEntries(new URLSearchParams(url.split('?')[1]));
                if (filters.mode === 'history') return response({ ...report(), filters,
                    coverage: { backupCount: 3, currentOrders: 1, archivedOnlyOrders: 1, currentAmount: 7, archivedOnlyAmount: 20 },
                    daily: [{ date: '2026-12-31', orders: 1, currentAmount: 0, archivedOnlyAmount: 20 }] });
                return response(view(filters));
            }
            if (url.endsWith('/save')) return response({ ...view(JSON.parse(options.body)), id: 'c'.repeat(36), kind: 'saved' });
            if (url.endsWith('/export')) return response({ filename: 'report.csv', status: 'local-only' });
            if (url.endsWith('/backup')) return response({ id: 'b'.repeat(36) });
            if (url.includes('?snapshot=1')) return response({ ...report(), id: 'b'.repeat(36), kind: 'backup', snapshotView: true });
            if (url.endsWith('/legacy')) return response({ ...report(), id: 'd'.repeat(36), legacy: true, orders: [] });
            if (url.endsWith('/close')) return response({ error: 'Data changed' }, !flags.failClose);
            throw new Error('Unexpected request: ' + url);
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/script-accountant.js'), 'utf8'), context);
    return { elements, calls, links, flags, context };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('orders and buyers open only on buttons with exact columns, sorting and independent exports', async () => {
    const { elements: e, calls, links, flags, context } = setup();
    assert.equal(calls.length, 0);
    context.window.loadAccounting();
    await settle();
    assert.equal(Boolean(e.reportPreview.open), false);
    assert.equal(calls.some(call => call.url.includes('/preview')), false);
    e.reportOrdersButton.events.click();
    await settle();
    assert.equal(e.reportPreview.open, true);
    assert.equal(e.reportTableHead.children[0].children.length, 4);
    assert.match(calls.at(-1).url, /mode=open$/);
    assert.equal(e.reportTable.body.children.length, 1);
    assert.deepEqual(e.reportTable.body.children[0].children.map(cell => cell.textContent), ['2026-12-31 10:05', '<script>name</script>', '20.00', 50]);
    e.reportSort.value = 'oldest';
    e.reportSort.events.change();
    assert.equal(e.reportTable.body.children[0].children[1].textContent, '<script>name</script>');
    e.reportDetails.checked = true;
    e.reportDetails.events.change();
    assert.equal(e.reportTableHead.children[0].children.length, 8);
    e.reportCsv.events.click();
    await settle();
    assert.match(links[0].href, /type=order-details/);
    assert.equal(links[0].clicked, true);
    assert.equal(links[0].removed, true);
    assert.equal(JSON.parse(calls.find(call => call.url.endsWith('/save')).options.body).mode, 'open');
    assert.equal(e.reportTable.body.children.length, 1);
    e.reportDismiss.events.click();
    e.reportBuyersButton.events.click();
    await settle();
    assert.match(calls.at(-1).url, /mode=open$/);
    assert.equal(e.reportTableHead.children[0].children.length, 4);
    assert.equal(e.reportDetailsLabel.hidden, true);
    assert.equal(e.reportTable.body.children[0].children[3].textContent, 50);
    assert.equal(e.reportTable.body.children[0].children[1].textContent, '2026-12-31 10:05');
    e.reportSort.value = 'newest';
    e.reportSort.events.change();
    assert.equal(e.reportTable.body.children[0].children[0].textContent, 'Buyer Two');
    e.reportExport.events.click();
    await settle();
    assert.equal(JSON.parse(calls.at(-1).options.body).type, 'buyers');
    assert.match(e.reportStatus.textContent, /Google Drive לא אומתה/);
    e.reportPdf.events.click();
    await settle();
    assert.match(links.at(-1).href, /\/c{36}\/pdf\?type=buyers&sort=newest$/);
    assert.equal(links.at(-1).clicked, true);
    e.reportPrint.events.click();
    assert.equal(flags.prints, 1);
    e.reportDismiss.events.click();
    context.window.loadAccounting();
    await settle();
    assert.equal(e.reportPreview.open, false);
});

test('date exploration shows separate sources and backup history uses the same read-only lists', async () => {
    const { elements: e, calls, context } = setup();
    context.window.loadAccounting();
    await settle();
    e.reportFrom.value = '2026-12-31';
    e.reportTo.value = '2027-01-01';
    e.reportRangeForm.events.submit({ preventDefault() {} });
    await settle();
    assert.match(calls.at(-1).url, /mode=history/);
    assert.equal(e.reportAnalysis.hidden, false);
    assert.equal(e.reportDaily.body.children.length, 1);
    assert.equal(e.reportCoverage.children.length, 5);
    assert.equal(e.reportTotals.children[1].children[0].textContent, 'נוכחי ₪');
    assert.equal(e.reportTotals.children[2].children[0].textContent, 'ארכיון בלבד ₪');
    e.reportDismiss.events.click();
    e.reportHistory.children[0].children[2].events.click();
    await settle();
    assert.match(calls.at(-1).url, /\?snapshot=1$/);
    assert.equal(e.reportTableHead.children[0].children.length, 4);
    e.reportExport.events.click();
    await settle();
    assert.equal(JSON.parse(calls.at(-1).options.body).snapshot, true);
    e.reportBackup.events.click();
    await settle();
    assert.ok(calls.some(call => call.url.endsWith('/backup') && call.options.method === 'POST'));
    e.reportPrepareClose.events.click();
    await settle();
    e.closeConfirm.checked = true;
    e.closeConfirm.events.change();
    assert.equal(e.reportClose.disabled, false);
});

test('accounting-only initialization stays closed and interrupted closing cannot be retried', async () => {
    const { elements: e, flags, context } = setup(false);
    await settle();
    assert.equal(Boolean(e.reportPreview.open), false);
    e.reportPrepareClose.events.click();
    await settle();
    e.closeConfirm.checked = true;
    e.closeConfirm.events.change();
    flags.failClose = true;
    e.reportClose.events.click();
    await settle();
    assert.equal(e.reportClose.disabled, true);
    assert.equal(e.reportStatus.dataset.error, 'true');
    e.reportDismiss.events.click();
    context.window.loadAccounting();
    await settle();
    assert.equal(e.reportPreview.open, false);
});

test('manager embeds one accounting workspace without shared IDs or separate accounting windows', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const html = ejs.render(template, { appVersion: 'test' }, { filename: require.resolve('../views/manage.ejs') });
    assert.match(html, /data-target="accounting"/);
    const workspace = fs.readFileSync(require.resolve('../views/partials/accounting-workspace.ejs'), 'utf8');
    for (const [, id] of workspace.matchAll(/id="([^"]+)"/g)) assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
    assert.doesNotMatch(html, /href="\/accountant" target="_blank"/);
    assert.match(html, /<dialog id="reportPreview"/);
});
