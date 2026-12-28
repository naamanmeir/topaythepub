const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const crypto = require('node:crypto');
const defaults = require('../module/tools/personalSettings').defaults;
let settings = { ...defaults };
let saved;
let inviteHash;
let customerBlocked = false;
let automationRules = [];
let reset;
let deleted;
let directory = [];
let sessions = {};
let conflict = false;
let productEvent;
let soundEvent;
const interactionEvents = [];
const interactionsPath = require.resolve('../module/hardware/interactions');
require.cache[interactionsPath] = { id: interactionsPath, filename: interactionsPath, loaded: true,
    exports: { triggerEvent: async (type, event) => { interactionEvents.push({ type, event }); } } };
const eventsPath = require.resolve('../routes/router_client_events');
require.cache[eventsPath] = { id: eventsPath, filename: eventsPath, loaded: true,
    exports: {
        sendPersonalEvent: (...args) => { productEvent = args; },
        sendEventTo: (event, filter) => { soundEvent = { event, filter }; }
    } };
const dbPath = require.resolve('../module/database/db');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbPersonalSettings: async () => ({ settings, sessionVersion: 0 }),
        dbSavePersonalSettings: async value => { settings = value; },
        dbPersonalClient: async id => id === 1 ? { id, name: 'Alice' } : null,
        dbPersonalDirectory: async () => directory,
        dbPersonalDirectoryEntry: async () => ({ blocked: customerBlocked, notes: '' }),
        dbGetClientDetailsById: async () => [{ account: 3 }],
        dbRememberPersonalRegistration: async (id, known) => { saved = [id, known]; },
        dbPersonalCustomerConflict: async () => conflict,
        dbUpdatePersonalCustomer: async (...args) => { saved = args; },
        dbSetPersonalDetails: async (...args) => { saved = args; },
        dbPersonalSearchClients: async () => [{ id: 1, name: 'Alice', nick: '' }],
        dbPersonalProfile: async () => ({ sessionVersion: 0, allowedProducts: null }),
        dbGetProductsAll: async () => [{ itemid: 5, itemname: 'Tea', stock: 1 }],
        dbSetPersonalProducts: async (id, products) => { saved = [id, products]; },
        dbPersonalMessages: async () => [],
        dbPersonalAutomations: async () => automationRules,
        dbSavePersonalAutomation: async (id, rule) => {
            if (id !== null && !automationRules.some(item => item.id === id)) return { affectedRows: 0 };
            const next = { ...rule, id: id === null ? 1 : id };
            automationRules = [next];
            return { affectedRows: 1 };
        },
        dbDeletePersonalAutomation: async id => {
            const previous = automationRules.length;
            automationRules = automationRules.filter(rule => rule.id !== id);
            return { affectedRows: previous - automationRules.length };
        },
        dbCreatePersonalInvite: async (id, hash, hours) => { inviteHash = [id, hash, hours]; },
        dbDeletePersonalUser: async id => { deleted = id; },
        dbResetPersonalSessions: async id => { reset = id; },
        dbSendPersonalMessage: async (id, message) => { saved = [id, message]; },
        dbDeletePersonalMessage: async () => {}
    }
};
const app = express();
app.locals.sessionStore = { all: callback => callback(null, sessions) };
app.use(express.json());
app.use((req, res, next) => {
    req.session = req.get('x-class') ? { userid: 'staff', userclass: req.get('x-class') } : {};
    next();
});
app.use('/manage/personal', require('../routes/router_personal_manage'));
let server;
let base;
test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
function get(path, userClass) {
    return fetch(base + '/manage/personal/' + path, { headers: userClass ? { 'x-class': userClass } : {} });
}
function post(path, body, userClass = '50', origin = base) {
    return fetch(base + '/manage/personal/' + path, {
        method: 'POST', headers: { 'x-class': userClass, origin, 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
}

test('only managers can read and modify valid personal settings', async () => {
    assert.equal((await get('settings')).status, 403);
    assert.equal((await get('settings', '100')).status, 403);
    assert.equal((await post('settings', defaults, '100')).status, 403);
    assert.equal((await post('settings', defaults, '50', 'https://other.example')).status, 403);
    assert.equal((await get('settings', '50')).status, 200);
    assert.equal((await post('settings', { ...defaults, sessionDays: 0 })).status, 400);
    assert.equal((await post('settings', { ...defaults, primaryColor: 'red' })).status, 400);
    assert.equal((await post('settings', { ...defaults, useCustomColors: 'true' })).status, 400);
    assert.equal((await post('settings', { ...defaults, orderingEnabled: false })).status, 200);
    assert.equal(settings.orderingEnabled, false);
});

test('manager customer lookup returns only the selected customer name', async () => {
    assert.equal((await get('customers/1')).status, 403);
    const response = await get('customers/1', '50');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 1, name: 'Alice' });
    assert.equal((await get('customers/0', '50')).status, 400);
    assert.equal((await get('customers/2', '50')).status, 404);
});

test('existing color settings migrate without losing custom choices', () => {
    const { normalize } = require('../module/tools/personalSettings');
    const { useCustomColors, ...legacy } = defaults;
    assert.equal(normalize(legacy).useCustomColors, false);
    assert.equal(normalize({ ...legacy, primaryColor: '#123456' }).useCustomColors, true);
    assert.equal(normalize({ ...legacy, backgroundColor: '#abcdef' }).useCustomColors, true);
    assert.equal(normalize({ ...legacy, primaryColor: '#123456', useCustomColors: false }).useCustomColors, false);
    assert.throws(() => normalize({ ...legacy, backgroundColor: 10 }), /Invalid personal settings/);
    assert.equal(Object.hasOwn(normalize({ ...legacy, registrationEnabled: false }), 'registrationEnabled'), false);
    assert.throws(() => normalize({ ...legacy, registrationEnabled: 'false' }), /Invalid personal settings/);
});

test('registration text settings migrate and managers can save or clear them', async () => {
    const { normalize } = require('../module/tools/personalSettings');
    const { welcomeHeadingHe, welcomeHeadingEn, welcomeTitleHe, welcomeTitleEn, ...legacy } = defaults;
    const migrated = normalize({ ...legacy, welcomeHe: 'Existing introduction' });
    assert.equal(migrated.welcomeHe, 'Existing introduction');
    assert.equal(migrated.welcomeHeadingHe, '');
    assert.equal(migrated.welcomeTitleEn, '');
    assert.throws(() => normalize({ ...legacy, welcomeTitleHe: null }), /Invalid personal settings/);
    const edited = { ...defaults, welcomeHeadingHe: 'שלום', welcomeTitleEn: 'Welcome',
        welcomeHe: 'Intro', welcomeEn: 'English intro' };
    assert.equal((await post('settings', { ...edited, welcomeTitleEn: 'x'.repeat(1001) })).status, 400);
    assert.equal((await post('settings', edited, '100')).status, 403);
    assert.equal((await post('settings', edited)).status, 200);
    assert.deepEqual(await (await get('settings', '50')).json(), edited);
    assert.equal((await post('settings', defaults)).status, 200);
});

test('managers can manage customer product choices, invitations, messages and sessions', async () => {
    assert.equal((await post('products', { clientId: 1, allowedProducts: [999] })).status, 400);
    assert.equal((await post('products', { clientId: 1, allowedProducts: [5] })).status, 200);
    assert.deepEqual(saved, [1, [5]]);
    assert.deepEqual(productEvent, ['reloadItems', 1]);
    assert.equal((await post('products', { clientId: 1, allowedProducts: null })).status, 200);
    assert.deepEqual(saved, [1, null]);
    assert.equal((await post('invite', { clientId: 9 })).status, 404);
    const response = await post('invite', { clientId: 1 });
    const { token } = await response.json();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(inviteHash, [1, crypto.createHash('sha256').update(token).digest('hex'), 24]);
    assert.equal((await post('message', { clientId: 1, message: ' hello ' })).status, 200);
    assert.deepEqual(saved, [1, 'hello']);
    assert.deepEqual(interactionEvents.at(-1), { type: 'manager_personal', event: { customerId: 1, text: 'hello' } });
    assert.deepEqual(productEvent, ['messagesChanged', 1]);
    assert.deepEqual(soundEvent.event, { type: 'sound', cue: 'messageReceived' });
    assert.equal(soundEvent.filter({ personal: true, customerId: 1 }), true);
    assert.equal(soundEvent.filter({ personal: true, customerId: 2 }), false);
    assert.equal((await post('reset-sessions', { clientId: null })).status, 200);
    assert.equal(reset, null);
    assert.equal((await post('reset-sessions', { clientId: 1 })).status, 200);
    assert.equal(reset, 1);
});

test('only managers can delete a personal user for an existing customer', async () => {
    assert.equal((await post('delete-user', { clientId: 1 }, '100')).status, 403);
    assert.equal((await post('delete-user', { clientId: 9 })).status, 404);
    assert.equal(deleted, undefined);
    assert.equal((await post('delete-user', { clientId: 1 })).status, 200);
    assert.equal(deleted, 1);
});

test('only managers can create links with valid lifetimes for unblocked customers', async () => {
    assert.equal((await post('invite', { clientId: 1 }, '100')).status, 403);
    assert.equal((await post('invite', { clientId: 1 }, '50', 'https://other.example')).status, 403);
    for (const hours of [0, 721, 1.5, '24', null]) {
        assert.equal((await post('invite', { clientId: 1, hours })).status, 400);
    }
    for (const hours of [1, 72, 720]) {
        assert.equal((await post('invite', { clientId: 1, hours })).status, 200);
        assert.equal(inviteHash[2], hours);
    }
    customerBlocked = true;
    try {
        assert.equal((await post('invite', { clientId: 1 })).status, 403);
    } finally { customerBlocked = false; }
});

test('managers can manage validated first-login automation rules', async () => {
    const rule = { id: null, name: ' Welcome ', trigger: 'first_login', enabled: true, message: 'Hello {{name}} ({{nick}})' };
    assert.equal((await get('automations', '100')).status, 403);
    assert.equal((await post('automations/save', rule, '100')).status, 403);
    assert.equal((await post('automations/save', rule, '50', 'https://other.example')).status, 403);
    for (const invalid of [
        { ...rule, trigger: 'happy_hour' }, { ...rule, enabled: 'true' },
        { ...rule, message: 'Hello {{unknown}}' }, { ...rule, message: '{{name}}'.repeat(6) },
        { ...rule, name: ' ' }, { ...rule, id: -1 }
    ]) assert.equal((await post('automations/save', invalid)).status, 400);
    assert.equal((await post('automations/save', rule)).status, 200);
    const rules = await (await get('automations', '50')).json();
    assert.equal(rules[0].name, 'Welcome');
    assert.equal(rules[0].enabled, true);
    assert.equal((await post('automations/save', { ...rule, id: 1, enabled: false })).status, 200);
    assert.equal(automationRules[0].enabled, false);
    assert.equal((await post('automations/delete', { id: 1 }, '100')).status, 403);
    assert.equal((await post('automations/delete', { id: 1 })).status, 200);
    assert.equal((await post('automations/delete', { id: 1 })).status, 404);
});

test('registered list recovers valid sessions and reports recent presence without exposing session IDs', async () => {
    directory = [
        { id: 1, name: 'Alice', nick: 'Ali', account: 3, registered: 0, session_version: 0 },
        { id: 2, name: 'Bob', nick: 'Bob', account: 0, registered: 1, session_version: 2 }
    ];
    const now = Date.now();
    sessions = {
        secret1: { personalClientId: 1, personalLastActivity: now, personalPresenceAt: now },
        secret2: { personalClientId: 1, personalLastActivity: now, personalPresenceAt: now - 121000 },
        pending: { personalClientId: 1, personalLastActivity: now, personalPendingRegistration: true },
        revoked: { personalClientId: 2, personalLastActivity: now, personalUserVersion: 1 },
        expired: { personalClientId: 1, personalLastActivity: now - 400 * 86400000 }
    };
    assert.equal((await get('registered', '100')).status, 403);
    const result = await (await get('registered', '50')).json();
    assert.deepEqual(result.map(user => [user.id, user.signedIn, user.recent]), [[1, 2, 1], [2, 0, 0]]);
    assert.deepEqual(saved, [1, false]);
    assert.doesNotMatch(JSON.stringify(result), /secret1|secret2/);
});

test('shared details and personal policies are validated and restricted to managers', async () => {
    assert.equal((await post('customer-details', { clientId: 1, name: 'Alice', nick: 'Ali', account: 2 }, '100')).status, 403);
    assert.equal((await post('customer-details', { clientId: 1, name: '', nick: 'Ali', account: 2 })).status, 400);
    assert.equal((await post('customer-details', { clientId: 1, name: 'Alice', nick: 'Ali', account: -1 })).status, 400);
    conflict = true;
    assert.equal((await post('customer-details', { clientId: 1, name: 'Alice', nick: 'Ali', account: 2 })).status, 409);
    conflict = false;
    assert.equal((await post('customer-details', { clientId: 1, name: ' Alice ', nick: 'Ali', account: 2 })).status, 200);
    assert.deepEqual(saved, [1, 'Alice', 'Ali', 2]);
    assert.equal((await post('customer-policy', { clientId: 1, blocked: 'true', notes: '' })).status, 400);
    assert.equal((await post('customer-policy', { clientId: 1, blocked: true, notes: ' private ' })).status, 200);
    assert.deepEqual(saved, [1, true, 'private']);
});
