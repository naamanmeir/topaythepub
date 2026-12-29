const express = require('express');
const routerAdmin = express.Router();
const db = require('../module/database/db');
const bcrypt = require("bcrypt");
const { getNodemonParentPid, requestRestartAfterResponse } = require('../module/tools/nodemonRestart');
const uiConfigStore = require('../module/tools/uiConfigStore');
const portConfig = require('../module/tools/portConfig');
const systemTime = require('../module/tools/systemTime');
const clientEvents = require('./router_client_events');

const USER_CLASSES = [
    { value: 0, name: 'Admin', description: 'Full access, including this admin panel' },
    { value: 50, name: 'Manager', description: 'Products, clients and shop management (/manage)' },
    { value: 75, name: 'Accountant', description: 'Reports and accounting (/accountant)' },
    { value: 100, name: 'Staff', description: 'Order taking, clients and message board (/app, /client, /mboard)' }
];

function parseClass(value) {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

function cleanName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    return name.length >= 1 && name.length <= 45 ? name : null;
}

function validPassword(value) {
    return typeof value === 'string' && value.length >= 1 && value.length <= 72;
}

function fail(res, status, error) {
    return res.status(status).json({ ok: false, error });
}

routerAdmin.get('/', (req, res) => {
    res.render('admin', { username: req.session.userid, classes: USER_CLASSES });
});

routerAdmin.get('/port-settings', (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json({
            ok: true, ...portConfig.getConfig(),
            activeRole: req.app.locals.portRole,
            activePort: req.app.locals.configuredPort
        });
    } catch (error) {
        console.error('Unable to load port settings:', error);
        fail(res, 500, 'Could not load port settings');
    }
});

routerAdmin.post('/port-settings', (req, res) => {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return fail(res, 403, 'Invalid request origin');
    }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.get('host') || !req.is('application/json')) {
        return fail(res, 403, 'Invalid request origin');
    }
    const { mainPort, agentPort } = req.body || {};
    if (!Number.isInteger(mainPort) || mainPort < 1 || mainPort > 65535 ||
        !Number.isInteger(agentPort) || agentPort < 1 || agentPort > 65535 || mainPort === agentPort) {
        return fail(res, 400, 'Ports must be distinct whole numbers from 1 to 65535');
    }
    try {
        return res.json({ ok: true, ...portConfig.setConfig({ mainPort, agentPort }) });
    } catch (error) {
        console.error('Unable to save port settings:', error);
        return fail(res, 500, 'Could not save port settings');
    }
});

routerAdmin.get('/system-time', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
        ok: true,
        timeZone: systemTime.getTimeZone(),
        now: Date.now(),
        zones: systemTime.listTimeZones()
    });
});

routerAdmin.post('/system-time', async (req, res) => {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return fail(res, 403, 'Invalid request origin');
    }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.get('host') || !req.is('application/json')) {
        return fail(res, 403, 'Invalid request origin');
    }
    const { timeZone } = req.body || {};
    if (!systemTime.listTimeZones().includes(timeZone)) return fail(res, 400, 'Unknown time zone');
    try {
        systemTime.setTimeZone(timeZone);
    } catch (error) {
        console.error('Unable to save system time settings:', error);
        return fail(res, 500, 'Could not save the time zone');
    }
    try {
        await db.dbRescheduleAutomations();
    } catch (error) {
        console.error('Unable to reschedule automations:', error);
        return fail(res, 500, 'Time zone saved, but scheduled messages could not be recalculated. Save again to retry.');
    }
    return res.json({ ok: true, timeZone: systemTime.getTimeZone(), now: Date.now() });
});

routerAdmin.get('/forum-settings', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ ok: true, autoCloseSeconds: uiConfigStore.getConfig().forumAutoCloseSeconds });
});

routerAdmin.post('/forum-settings', (req, res) => {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return fail(res, 403, 'Invalid request origin');
    }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.get('host') || !req.is('application/json')) {
        return fail(res, 403, 'Invalid request origin');
    }
    const seconds = req.body?.autoCloseSeconds;
    if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 7200) {
        return fail(res, 400, 'Auto-close must be a whole number from 0 to 7200 seconds');
    }
    try {
        uiConfigStore.setConfig({ ...uiConfigStore.getConfig(), forumAutoCloseSeconds: seconds });
        clientEvents.sendEvents('uiConfig');
        return res.json({ ok: true, autoCloseSeconds: seconds });
    } catch (error) {
        console.error('Unable to save forum settings:', error);
        return fail(res, 500, 'Could not save forum settings');
    }
});

routerAdmin.post('/restart', (req, res) => {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return fail(res, 403, 'Invalid request origin');
    }
    if (origin.host !== req.get('host') || !req.is('application/json')) {
        return fail(res, 403, 'Invalid request origin');
    }

    let nodemonPid;
    try {
        nodemonPid = getNodemonParentPid();
    } catch (error) {
        console.error('Unable to verify Nodemon process:', error);
        return fail(res, 500, 'Could not verify the application process');
    }
    if (!nodemonPid) return fail(res, 503, 'Restart is available only when started with npm start under Nodemon');

    requestRestartAfterResponse(res, nodemonPid);
    return res.status(202).json({ ok: true, message: 'Restart requested' });
});

routerAdmin.get('/users', async (req, res) => {
    try {
        res.json({ ok: true, users: await db.listUsers(), classes: USER_CLASSES });
    } catch (err) {
        console.error('list users failed:', err);
        fail(res, 500, 'Could not load users');
    }
});

routerAdmin.post('/createUser', async (req, res) => {
    try {
        const username = cleanName(req.body.username);
        const userclass = parseClass(req.body.class);
        if (!username) return fail(res, 400, 'Username is required (max 45 characters)');
        if (!validPassword(req.body.password)) return fail(res, 400, 'Password is required (max 72 characters)');
        if (userclass === null) return fail(res, 400, 'User class must be a whole number from 0 to 100');

        const hash = await bcrypt.hash(req.body.password, 10);
        const dbResponse = await db.createUser(username, hash, userclass);
        if (dbResponse[0] !== 1) return fail(res, 409, `Username "${username}" already exists`);
        res.json({ ok: true, message: `User ${username} created` });
    } catch (err) {
        console.error('create user failed:', err);
        fail(res, 500, 'Could not create user');
    }
});

routerAdmin.post('/users/:id/update', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const existing = Number.isInteger(id) ? await db.getUserById(id) : null;
        if (!existing) return fail(res, 404, 'User not found');

        const fields = {};
        if (req.body.username !== undefined && req.body.username !== existing.user) {
            const name = cleanName(req.body.username);
            if (!name) return fail(res, 400, 'Username is required (max 45 characters)');
            fields.user = name;
        }
        if (req.body.class !== undefined && parseClass(req.body.class) !== existing.class) {
            const userclass = parseClass(req.body.class);
            if (userclass === null) return fail(res, 400, 'User class must be a whole number from 0 to 100');
            if (existing.class === 0 && await db.countUsersInClass(0) <= 1) {
                return fail(res, 400, 'Cannot change the class of the last admin');
            }
            fields.class = userclass;
        }
        if (req.body.password) {
            if (!validPassword(req.body.password)) return fail(res, 400, 'Password must be 1-72 characters');
            fields.password = await bcrypt.hash(req.body.password, 10);
        }
        if (!Object.keys(fields).length) return res.json({ ok: true, message: 'No changes' });

        const result = await db.updateUser(id, fields);
        if (!result.ok) return fail(res, 409, result.error);
        res.json({ ok: true, message: `User ${fields.user || existing.user} updated` });
    } catch (err) {
        console.error('update user failed:', err);
        fail(res, 500, 'Could not update user');
    }
});

routerAdmin.post('/users/:id/delete', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const existing = Number.isInteger(id) ? await db.getUserById(id) : null;
        if (!existing) return fail(res, 404, 'User not found');
        if (existing.user === req.session.userid) return fail(res, 400, 'You cannot delete your own account');
        if (existing.class === 0 && await db.countUsersInClass(0) <= 1) {
            return fail(res, 400, 'Cannot delete the last admin');
        }
        await db.deleteUser(id);
        res.json({ ok: true, message: `User ${existing.user} deleted` });
    } catch (err) {
        console.error('delete user failed:', err);
        fail(res, 500, 'Could not delete user');
    }
});

module.exports = routerAdmin;
