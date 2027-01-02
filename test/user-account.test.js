const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const account = require('../public/js/user-account');
const look = require('../module/tools/userWindowConfig').defaults;
const labels = require('../ui/en.json').ui[0];

test('shared account history preserves kiosk layouts and escapes customer data', () => {
    const orders = [{ id: 44, sum: 7, sign: 1, info: '<img src=x>, ', time: '2027-01-02 10:30' }];
    const rows = account.historyTable(labels, orders, look);
    assert.match(rows, /&lt;img src=x&gt;<small class="orderWhen">02\.01\.2027, 10:30/);
    assert.doesNotMatch(rows, /<img|orderNumber/);
    const table = account.historyTable(labels, orders, { ...look, history: 'table', showOrderId: true });
    assert.match(table, /class="orderNumber">44/);
    assert.doesNotMatch(table, /class="orderWhen"/);
    const card = account.infoCard(labels, { id: 9, name: '<script>', account: 10 }, { ...look, showId: false });
    assert.match(card, /class="userAvatar"|&lt;script&gt;/);
    assert.doesNotMatch(card, /<script>|ID Number/);
});

test('order filters combine search with inclusive system-date boundaries and summarize only displayed orders', () => {
    const orders = [
        { id: 1, info: 'Tea', sum: 0.1, time: '2027-01-01 23:59' },
        { id: 2, info: 'TEA', sum: 0.2, time: '2027-01-02 00:00' },
        { id: 3, info: 'Tea', sum: -5, time: '2027-01-02 23:59' },
        { id: 4, info: 'Coffee', sum: 10, time: '2027-01-03 00:00' },
        { id: 5, info: 'Tea', sum: 20, time: '' }
    ];
    const displayed = account.filterOrders(orders, { search: ' tea ', from: '2027-01-01', to: '2027-01-02' });
    assert.deepEqual(displayed.map(order => order.id), [1, 2, 3]);
    assert.deepEqual(account.summary(displayed), { count: 3, spent: 0.3, credits: 5 });
    assert.deepEqual(account.filterOrders(orders, { search: '4' }).map(order => order.id), [4]);
    assert.deepEqual(account.filterOrders(orders, { from: '2027-01-03' }).map(order => order.id), [4]);
    assert.deepEqual(account.summary(account.filterOrders(orders, { search: 'missing' })), { count: 0, spent: 0, credits: 0 });
});

function personalAccount() {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const ids = ['nickname', 'accountIdentity', 'accountSearch', 'accountFrom', 'accountTo', 'accountHistory',
        'accountBalance', 'accountCount', 'accountSpent', 'accountCredits', 'accountHistoryStatus', 'deleteLastOrder',
        'audioHistory', 'audioHistoryList', 'audioHistoryStatus', 'audioHistoryMore'];
    const elements = Object.fromEntries(ids.map(id => [id, { value: '', hidden: false, textContent: '',
        replaceChildren() {} }]));
    elements.nickname.value = 'Unsaved nick';
    const context = { window: { userAccount: account }, client: { id: 1, name: 'Old', nick: 'Old', balance: 10 },
        personalAccount: null, accountOrders: [], accountLoadSequence: 0, pending: null, language: 'en',
        audioHistoryGeneration: 0, audioHistoryLoading: false, audioHistoryLoaded: false, audioHistoryBefore: null,
        renderShop() {}, loadAudioHistory() {}, $: id => elements[id], t: key => key, money: String,
        api: async () => ({ account: 10, client: { id: 1, name: 'Fresh', nick: 'Fresh', balance: 12 },
            orders: [{ id: 44, info: 'Tea', sum: 7, time: '2027-01-02' }], labels, windowSettings: look }) };
    const start = script.indexOf('function renderPersonalAccount()');
    vm.runInNewContext(script.slice(start, script.indexOf("for (const id of ['accountSearch'", start)), context);
    return { context, elements };
}

function personalScores() {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const display = { innerHTML: '<span>Known scores</span>', hidden: false };
    const context = { window: {}, client: { id: 1 }, language: 'en', scoreLoadSequence: 0,
        $: () => display, api: async () => ({ html: '<span>Fresh scores</span>' }) };
    vm.runInNewContext(script.slice(script.indexOf('async function loadPersonalScores()'),
        script.indexOf('async function loadShop()')), context);
    return { context, display };
}

test('account scores refresh without accepting stale replies for another customer or language', async () => {
    const { context, display } = personalScores();
    let older;
    context.api = () => new Promise(resolve => { older = resolve; });
    const oldRequest = context.loadPersonalScores();
    context.api = async () => ({ html: '<span>New scores</span>' });
    assert.equal(await context.loadPersonalScores(), true);
    older({ html: '<span>Old scores</span>' });
    assert.equal(await oldRequest, false);
    assert.equal(display.innerHTML, '<span>New scores</span>');
    for (const change of [() => { context.client = { id: 2 }; }, () => { context.language = 'he'; },
        () => { context.client = null; }]) {
        context.api = () => new Promise(resolve => { older = resolve; });
        const request = context.loadPersonalScores();
        change();
        older({ html: '<span>Stale scores</span>' });
        assert.equal(await request, false);
        assert.equal(display.innerHTML, '<span>New scores</span>');
    }
});

test('empty account scores hide their slot; failures preserve known scores and are surfaced', async () => {
    const { context, display } = personalScores();
    context.api = async () => { throw new Error('score storage failed'); };
    await assert.rejects(context.loadPersonalScores(), /score storage failed/);
    assert.equal(display.innerHTML, '<span>Known scores</span>');
    assert.equal(display.hidden, false);
    context.api = async () => ({});
    await assert.rejects(context.loadPersonalScores(), /Invalid game-score response/);
    assert.equal(display.innerHTML, '<span>Known scores</span>');
    context.api = async () => ({ html: '' });
    assert.equal(await context.loadPersonalScores(), true);
    assert.equal(display.innerHTML, '');
    assert.equal(display.hidden, true);
});

test('personal account opens before loading scores and score failures do not hide order history', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const { context, display } = personalScores();
    const elements = { balanceGameScores: display, accountWindow: { hidden: true },
        accountStatus: { textContent: '' }, userPageButton: {}, closeAccount: { focus() {} } };
    const errors = [];
    const requests = [];
    Object.assign(context, {
        $: id => elements[id], t: key => key,
        loadPersonalAccount: async options => {
            assert.equal(options.opening, true);
            return true;
        },
        loadSpotifyPlaylist() {},
        console: { error: (...args) => errors.push(args) },
        showNotice() { assert.fail('Score errors should appear in the open account'); },
        api: async path => {
            assert.equal(elements.accountWindow.hidden, false);
            requests.push(path);
            return { html: '<span>Latest saved score</span>' };
        }
    });
    context.window.createRgbPicker = () => {};
    const start = script.indexOf("$('userPageButton').onclick = async () =>");
    vm.runInNewContext(script.slice(start, script.indexOf('function closePersonalAccount()', start)), context);
    await elements.userPageButton.onclick();
    assert.deepEqual(requests, ['game-scores?lang=en']);
    assert.equal(display.innerHTML, '<span>Latest saved score</span>');
    context.api = async () => { throw new Error('score storage failed'); };
    await elements.userPageButton.onclick();
    assert.equal(elements.accountWindow.hidden, false);
    assert.equal(elements.accountStatus.textContent, 'error');
    assert.equal(display.innerHTML, '<span>Latest saved score</span>');
    assert.equal(errors.length, 1);
    context.loadPersonalAccount = async () => false;
    context.api = async () => { assert.fail('A stale account opening must not fetch scores'); };
    await elements.userPageButton.onclick();
});

test('personal polling only fetches display scores while the account is open', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const elements = { accountWindow: { hidden: true }, accountStatus: { textContent: '' } };
    let reads = 0;
    const errors = [];
    const context = {
        refreshingPersonal: false, document: { hidden: false }, language: 'en', client: { id: 1 },
        personalConfig: { enabled: true }, personalAccount: { language: 'en' }, personalEventsConnected: true,
        $: id => elements[id], t: key => key, api: async () => ({ enabled: true }),
        applyPersonalConfig() {}, loadPersonalMessages() {}, renderShop() {},
        loadPersonalScores: async () => { reads++; },
        console: { error: (...args) => errors.push(args) },
        showNotice() { assert.fail('Open-account errors should appear in that window'); }
    };
    const start = script.indexOf('async function refreshPersonalStatus()');
    vm.runInNewContext(script.slice(start, script.indexOf('setInterval(', start)), context);
    await context.refreshPersonalStatus();
    assert.equal(reads, 0);
    elements.accountWindow.hidden = false;
    await context.refreshPersonalStatus();
    assert.equal(reads, 1);
    context.loadPersonalScores = async () => { throw new Error('score storage failed'); };
    await context.refreshPersonalStatus();
    assert.equal(elements.accountStatus.textContent, 'error');
    assert.equal(errors.length, 1);
});

test('account refresh keeps filters and unsaved nickname edits while using fresh profile and settings', async () => {
    const { context, elements } = personalAccount();
    elements.accountSearch.value = 'tea';
    assert.equal(await context.loadPersonalAccount(), true);
    assert.equal(context.client.balance, 12);
    assert.equal(context.client.account, 10);
    assert.equal(elements.nickname.value, 'Unsaved nick');
    assert.equal(elements.accountSearch.value, 'tea');
    assert.match(elements.accountIdentity.innerHTML, /Fresh/);
    assert.equal(elements.accountCount.textContent, 'displayedOrders 1');
    elements.accountFrom.value = '2027-01-03';
    elements.accountTo.value = '2027-01-02';
    context.renderPersonalAccount();
    assert.equal(elements.accountHistoryStatus.textContent, 'invalidDates');
    assert.equal(elements.accountHistoryStatus.hidden, false);
});

test('late account replies cannot reopen a closed window or overwrite another customer', async () => {
    const { context } = personalAccount();
    let resolve;
    context.api = () => new Promise(done => { resolve = done; });
    const loading = context.loadPersonalAccount();
    context.accountLoadSequence++;
    resolve({});
    assert.equal(await loading, false);
    assert.equal(context.personalAccount, null);
    const second = context.loadPersonalAccount();
    context.client = { id: 2 };
    resolve({});
    assert.equal(await second, false);
    assert.equal(context.personalAccount, null);
});

test('failed account refresh preserves known data and surfaces errors unless the request is stale', async () => {
    const { context } = personalAccount();
    await context.loadPersonalAccount();
    const previous = context.personalAccount;
    context.api = async () => { throw new Error('offline'); };
    await assert.rejects(context.loadPersonalAccount(), /offline/);
    assert.equal(context.personalAccount, previous);
    let reject;
    context.api = () => new Promise((resolve, fail) => { reject = fail; });
    const stale = context.loadPersonalAccount();
    context.accountLoadSequence++;
    reject(new Error('session expired'));
    assert.equal(await stale, false);
    assert.equal(context.personalAccount, previous);
});
