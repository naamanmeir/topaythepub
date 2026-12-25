const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');

process.env.DB_TABLE_USERS = 'staff_test';
const calls = [];
let account;
let failLookup = false;
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: {
        createPool: () => ({
            query: async (sql, values) => {
                calls.push({ sql, values });
                if (sql.startsWith('SELECT * FROM')) return account ? [{ ...account }] : [];
                if (sql.startsWith('SELECT userId FROM')) return [];
                if (sql.startsWith('SELECT userId, user, class, session_version')) {
                    if (failLookup) throw new Error('lookup failed');
                    return account ? [{ ...account }] : [];
                }
                if (sql.startsWith('UPDATE')) {
                    if (!account) return { affectedRows: 0 };
                    assert.match(sql, /session_version = session_version \+ 1/);
                    if (sql.includes('class = ?')) account.class = values[0];
                    account.session_version++;
                    return { affectedRows: 1 };
                }
                if (sql.startsWith('DELETE')) {
                    account = null;
                    return { affectedRows: 1 };
                }
                throw new Error('Unexpected database query');
            }
        })
    }
};
const db = require('../module/database/db');
const staffSession = require('../module/session/staffSession');

test('staff authentication captures the account version and updates revoke it atomically', async () => {
    account = { userId: 7, user: 'staff', class: 50, password: await bcrypt.hash('valid', 4), session_version: 3 };
    const reply = await db.userLogin('staff', 'valid');
    assert.deepEqual(reply[3], { userId: 7, userclass: 50, sessionVersion: 3 });
    assert.equal((await db.userLogin('staff', 'wrong'))[0], 1);
    calls.length = 0;
    assert.deepEqual(await db.updateUser(7, { class: 75 }), { ok: true });
    assert.equal(calls.length, 1);
    assert.equal((await db.getStaffSessionState(7)).session_version, 4);
    assert.equal((await db.getStaffSessionState(7)).class, 75);
    await db.updateUser(7, { user: 'renamed' });
    await db.updateUser(7, { password: 'new-hash' });
    assert.equal((await db.getStaffSessionState(7)).session_version, 6);
    await db.deleteUser(7);
    assert.equal(await db.getStaffSessionState(7), null);
    assert.deepEqual(await db.updateUser(7, { class: 50 }), { ok: false, error: 'User not found' });
});

test('staff event streams stop delivering when their account is changed or lookup fails', async () => {
    account = { userId: 7, user: 'staff', class: 50, session_version: 3 };
    const sent = [];
    const res = {
        destroyed: false, writableEnded: false,
        write: value => sent.push(value),
        end() { this.writableEnded = true; },
        destroy() { this.destroyed = true; }
    };
    const identity = { staffUserId: 7, staffSessionVersion: 3, userid: 'staff', userclass: 50 };
    let stored = identity;
    const req = { session: identity, sessionID: 'test', sessionStore: { get: (id, callback) => callback(null, stored) } };
    const write = staffSession.streamWriter(req, res);
    assert.equal(await write('permitted'), true);
    await db.updateUser(7, { class: 75 });
    assert.equal(await write('revoked'), false);
    assert.deepEqual(sent, ['permitted']);
    assert.equal(res.writableEnded, true);

    res.writableEnded = false;
    failLookup = true;
    try {
        await assert.rejects(staffSession.streamWriter(req, res)('unavailable'), /lookup failed/);
        assert.equal(res.destroyed, true);
    } finally {
        failLookup = false;
    }
    res.destroyed = false;
    stored = null;
    assert.equal(await staffSession.streamWriter(req, res)('logged out'), false);
    assert.equal(res.writableEnded, true);
});
