const test = require('node:test');
const assert = require('node:assert/strict');
const { createRgbPresence } = require('../module/hardware/rgbPresence');

function fixture() {
    let sessions = {};
    let configs = [{ id: 1, name: 'Bar', deviceRef: 7, type: 'addressable-rgb', pin: 18, ledCount: 12, defaultColor: '#0000ff' }];
    let connected = true;
    let connectionCount = 1;
    let failAudit = false;
    let validStaff = true;
    let blockedId = 0;
    const calls = [];
    const entries = [];
    const hardware = {
        list: () => ({ devices: [{ reference: 7, connected, connectionCount, firmware: { capabilities: ['persistent-rgb'] } }] }),
        runOutput: async (id, output) => { calls.push({ id, output }); }
    };
    const configurations = {
        list: () => configs,
        get: id => configs.find(item => item.id === id),
        prepare: value => value,
        upsert: (value, id) => { configs = [{ id, ...value }]; return configs[0]; },
        remove: id => { configs = configs.filter(item => item.id !== id); }
    };
    const database = {
        dbPersonalSettings: async () => ({ settings: { enabled: true, sessionDays: 1 }, sessionVersion: 0 }),
        dbPersonalProfile: async () => ({ sessionVersion: 0 }),
        dbPersonalDirectoryEntry: async id => ({ blocked: id === blockedId }),
        dbPersonalClient: async id => ({ id }),
        dbCustomerRgbColor: async id => ({ 1: '#ff0000', 2: '#00ff00' })[id]
    };
    const lighting = createRgbPresence({ hardware, configurations, database,
        auditLog: { recordAction: async entry => { if (failAudit) throw new Error('audit failed'); entries.push(entry); } },
        staffValid: async () => validStaff, clock: () => 10000 });
    const store = { all(callback) { callback(null, sessions); } };
    lighting.start(store);
    return { lighting, calls, entries, setSessions: value => { sessions = value; },
        connect: value => { connected = value; }, reconnect: () => { connectionCount++; },
        revokeStaff: () => { validStaff = false; }, block: id => { blockedId = id; },
        failAudit: () => { failAudit = true; } };
}

test('latest valid login wins, logout restores previous color and reconnect reapplies it', async () => {
    const f = fixture();
    try {
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#0000ff');
        f.setSessions({ first: { personalClientId: 1, rgbLoginAt: 100, personalLastActivity: 9000 },
            second: { personalClientId: 2, rgbLoginAt: 200, personalLastActivity: 9000 } });
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#00ff00');
        f.setSessions({ first: { personalClientId: 1, rgbLoginAt: 100, personalLastActivity: 9000 } });
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#ff0000');
        const count = f.calls.length;
        await f.lighting.refresh();
        assert.equal(f.calls.length, count);
        f.connect(false);
        await assert.rejects(f.lighting.refresh(), /device-offline/);
        f.connect(true);
        f.reconnect();
        await f.lighting.refresh();
        assert.equal(f.calls.length, count + 1);
        f.setSessions({});
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#0000ff');
        assert.ok(f.entries.every(entry => entry.action === '/jobs/rgb-output' && entry.outcome === 'succeeded'));
    } finally { f.lighting.stop(); }
});

test('kiosk and personal sessions restore the most recent remaining valid login', async () => {
    const f = fixture();
    try {
        f.setSessions({
            personal: { personalClientId: 1, rgbLoginAt: 100, personalLastActivity: 9000 },
            kiosk: { userid: 'staff', userclass: 100, kioskRgbLogin: f.lighting.kioskLogin(2) }
        });
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#00ff00');
        f.revokeStaff();
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#ff0000');
        f.block(1);
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#0000ff');
    } finally { f.lighting.stop(); }
});

test('refreshing a legacy personal session does not make it the newest login', async () => {
    const f = fixture();
    try {
        const older = { personalClientId: 1, personalLastActivity: 5000 };
        const newer = { personalClientId: 2, personalLastActivity: 6000 };
        f.setSessions({ older, newer });
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#00ff00');
        older.personalLastActivity = 9000;
        await f.lighting.refresh();
        assert.equal(f.calls.at(-1).output.color, '#00ff00');
    } finally { f.lighting.stop(); }
});

test('reconfiguration releases only the old strip and audit failures are surfaced', async () => {
    const f = fixture();
    try {
        await f.lighting.refresh();
        await f.lighting.configure({ action: 'save', id: 1, strip: {
            name: 'Bar', deviceRef: 7, type: 'addressable-rgb', pin: 19, ledCount: 12, defaultColor: '#0000ff'
        } });
        assert.deepEqual(f.calls.slice(-2).map(item => item.output.type), ['rgb-release', 'addressable-rgb']);
        f.failAudit();
        await assert.rejects(f.lighting.configure({ action: 'delete', id: 1 }), /RGB audit failed/);
    } finally { f.lighting.stop(); }
});
