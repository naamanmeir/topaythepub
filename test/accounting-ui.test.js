'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ejs = require('ejs');

class Element {
    constructor() {
        this.children = [];
        this.events = {};
        this.dataset = {};
        this.value = '';
        this.checked = false;
        this.hidden = false;
    }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.append(node); }
    replaceChildren(...nodes) { this.children = nodes; }
    querySelector() { return this.body; }
    addEventListener(name, callback) { this.events[name] = callback; }
}

test('manager report UI previews, searches, saves, exports and prevents unsafe close retries', async () => {
    const template = fs.readFileSync(require.resolve('../views/accountant.ejs'), 'utf8');
    const html = ejs.render(template);
    const elements = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(match => [match[1], Object.assign(new Element(), { id: match[1] })]));
    elements.reportMode.value = 'open';
    elements.reportClients.body = new Element();
    elements.reportOrders.body = new Element();
    const calls = [];
    const saved = [];
    let failClose = false;
    let printed = false;
    const report = () => ({
        filters: { mode: 'open', from: '', to: '' }, token: 'a'.repeat(64),
        timeZone: 'UTC', createdAt: '2026-12-31T12:00:00Z', total: 20, orderTotal: 20,
        clients: [{ account: 50, name: '<script>unsafe</script>', date: '31/12/26', sum: 20 }],
        orders: [{ orderid: 1, account: 50, client: '<script>unsafe</script>', date: '2026-12-31', info: 'Beer', sum: 20 }],
        warnings: ['Excluded accounts'], closeScope: { clients: 2, orders: 2, excludedBalance: 5 }
    });
    const response = (data, ok = true) => ({ ok, status: ok ? 200 : 409,
        json: async () => data, text: async () => JSON.stringify(data),
        headers: { get: () => 'application/json' } });
    const context = {
        document: { getElementById: id => elements[id], createElement: () => new Element(),
            querySelectorAll: () => [elements.reportMode, elements.reportFrom, elements.reportTo] },
        window: { confirm: () => true, print: () => { printed = true; } },
        URLSearchParams,
        fetch: async (url, options) => {
            calls.push({ url, options });
            if (url.includes('getListOfArchiveReport')) return response([]);
            if (url.endsWith('/history')) return response(saved);
            if (url.includes('/preview')) return response(report());
            if (url.endsWith('/save')) {
                saved.push({ id: 'b'.repeat(36), kind: 'saved', createdAt: '2026-12-31' });
                return response({ ...report(), ...saved[0] });
            }
            if (url.endsWith('/export')) return response({ filename: 'report.csv', status: 'local-only' });
            if (url.endsWith('/close')) return response({ error: 'Data changed' }, !failClose);
            throw new Error('Unexpected request: ' + url);
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/script-accountant.js'), 'utf8'), context);
    const settle = () => new Promise(resolve => setImmediate(resolve));
    await settle();
    assert.equal(elements.reportClose.disabled, true);
    elements.reportForm.events.submit({ preventDefault() {} });
    await settle();
    assert.equal(elements.reportPreview.hidden, false);
    assert.equal(elements.reportClients.body.children[0].children[1].textContent, '<script>unsafe</script>');
    assert.match(elements.closeScope.textContent, /2 לקוחות/);
    elements.reportSearch.value = 'no match';
    elements.reportSearch.events.input();
    assert.equal(elements.reportClients.body.children.length, 0);
    elements.reportPrint.events.click();
    assert.equal(printed, true);
    assert.equal(elements.reportClients.body.children.length, 1);
    elements.closeConfirm.checked = true;
    elements.closeConfirm.events.change();
    assert.equal(elements.reportClose.disabled, false);
    failClose = true;
    elements.reportClose.events.click();
    await settle();
    assert.equal(elements.reportClose.disabled, true);
    assert.equal(elements.reportSave.disabled, true);
    assert.equal(elements.reportStatus.dataset.error, 'true');
    elements.reportForm.events.submit({ preventDefault() {} });
    await settle();
    elements.reportSave.events.click();
    await settle();
    assert.equal(elements.clientsDownload.hidden, false);
    assert.match(elements.clientsDownload.href, /download\?type=clients/);
    assert.equal(elements.reportClose.disabled, true);
    elements.reportExport.events.click();
    await settle();
    assert.match(elements.reportStatus.textContent, /Google Drive לא אומתה/);
    assert.ok(calls.some(call => call.url.endsWith('/export') && JSON.parse(call.options.body).type === 'clients'));
    elements.reportMode.value = 'dates';
    elements.reportMode.events.change();
    assert.equal(elements.reportFrom.disabled, false);
    assert.equal(elements.reportTo.disabled, false);
});
