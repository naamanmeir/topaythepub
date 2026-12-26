const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const hub = require('./deviceHub');
const auditLog = require('../tools/auditLog');
const { normalizeOutput, outputTime } = require('./outputActions');
const spotifyControl = require('../tools/spotifyControl');

const positive = value => Number.isSafeInteger(value) && value > 0;
const limit = 100;
const queueLimit = 20;
const queueAge = 120000;

function validate(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
        typeof rule.name !== 'string' || !rule.name.trim() || rule.name.length > 80 ||
        typeof rule.enabled !== 'boolean' || rule.trigger !== 'order' ||
        !rule.filters || typeof rule.filters !== 'object' || Array.isArray(rule.filters) ||
        (rule.filters.customerId !== null && !positive(rule.filters.customerId)) ||
        (rule.filters.productId !== null && !positive(rule.filters.productId))) {
        throw new Error('invalid-rule');
    }
    let total = 0;
    const normalize = step => {
        try {
            return normalizeOutput(step);
        } catch (error) {
            if (error.message !== 'invalid-output') throw error;
            throw new Error('invalid-rule');
        }
    };
    const common = { name: rule.name.trim(), enabled: rule.enabled, trigger: rule.trigger,
        filters: { customerId: rule.filters.customerId, productId: rule.filters.productId } };
    if (rule.groups === undefined) {
        if (!positive(rule.deviceRef) || !Array.isArray(rule.steps) || rule.steps.length < 1 || rule.steps.length > 10) {
            throw new Error('invalid-rule');
        }
        const steps = rule.steps.map(normalize);
        total = steps.reduce((sum, step) => sum + outputTime(step), 0);
        if (total > 600000) throw new Error('invalid-rule');
        return { ...common, deviceRef: rule.deviceRef, steps };
    }
    if (!Array.isArray(rule.groups) || !rule.groups.length || rule.groups.length > 10) throw new Error('invalid-rule');
    let count = 0;
    const groups = rule.groups.map(group => {
        if (!Array.isArray(group) || !group.length || (count += group.length) > 10) throw new Error('invalid-rule');
        const resources = new Set();
        let duration = 0;
        const actions = group.map(item => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid-rule');
            let resource;
            let action;
            if (item.kind === 'device' && positive(item.deviceRef)) {
                resource = `device:${item.deviceRef}`;
                const output = normalize(item.output);
                duration = Math.max(duration, outputTime(output));
                action = { kind: 'device', deviceRef: item.deviceRef, output };
            } else if (item.kind === 'spotify' && item.control && typeof item.control === 'object' &&
                !Array.isArray(item.control)) {
                resource = 'spotify';
                const { action: operation, value, deviceId } = item.control;
                const hasValue = ['volume', 'seek', 'shuffle', 'repeat', 'context', 'queue'].includes(operation);
                if (hasValue && typeof value === 'string' && value.length > 500) throw new Error('invalid-rule');
                const control = { action: operation, ...(hasValue ? { value } : {}),
                    ...(deviceId === undefined ? {} : { deviceId }) };
                try { spotifyControl.command(control); } catch (error) {
                    if (error.code !== 'INVALID_CONTROL') throw error;
                    throw new Error('invalid-rule');
                }
                if (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 80)) {
                    throw new Error('invalid-rule');
                }
                action = { kind: 'spotify', ...(item.name?.trim() ? { name: item.name.trim() } : {}), control };
            } else throw new Error('invalid-rule');
            if (resources.has(resource)) throw new Error('invalid-rule');
            resources.add(resource);
            return action;
        });
        total += duration;
        return actions;
    });
    if (total > 600000) throw new Error('invalid-rule');
    return { ...common, groups };
}

function groupsFor(rule) {
    return rule.groups || rule.steps.map(output => [{ kind: 'device', deviceRef: rule.deviceRef, output }]);
}

function resourcesFor(rule) {
    return [...new Set(groupsFor(rule).flat().map(action =>
        action.kind === 'device' ? `device:${action.deviceRef}` : 'spotify'))];
}

function outputsFor(rule) {
    return rule ? groupsFor(rule).flat().filter(action => action.kind === 'device').map(action => action.output) : [];
}

function createInteractions({ file, hardware = hub, audit = auditLog, now = Date.now,
    database, spotify } = {}) {
    let rules = [];
    const waiting = [];
    const running = new Set();
    const reserved = new Set();
    const stopping = new Set();
    const statuses = new Map();
    if (file) {
        try {
            const stat = fs.lstatSync(file);
            if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
                (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
                throw new Error('Interaction configuration must be private');
            }
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!data || !Array.isArray(data.rules) || data.rules.length > limit) throw new Error('Invalid interaction configuration');
            const ids = new Set();
            rules = data.rules.map(rule => {
                if (!positive(rule.id) || ids.has(rule.id)) throw new Error('Invalid interaction ID');
                ids.add(rule.id);
                return { id: rule.id, ...validate(rule) };
            });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
    }

    function save(candidate) {
        if (!file) throw new Error('disabled');
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const temp = path.join(path.dirname(file), `.interactions-${randomUUID()}.tmp`);
        try {
            fs.writeFileSync(temp, JSON.stringify({ rules: candidate }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
            fs.renameSync(temp, file);
        } finally {
            if (fs.existsSync(temp)) fs.unlinkSync(temp);
        }
        rules = candidate;
    }

    function upsert(input, id) {
        if (!file) throw new Error('disabled');
        const rule = validate(input);
        const previous = rules.find(item => item.id === id);
        const legacy = new Map();
        for (const step of outputsFor(previous)) {
            for (const field of ['duration', 'pause', 'fade']) {
                if (step[field] !== undefined && step[field] % 100 !== 0) {
                    const key = `${field}:${step[field]}`;
                    legacy.set(key, (legacy.get(key) || 0) + 1);
                }
            }
        }
        for (const step of outputsFor(rule)) {
            for (const field of ['duration', 'pause', 'fade']) {
                if (step[field] !== undefined && step[field] % 100 !== 0) {
                    const key = `${field}:${step[field]}`;
                    if (!legacy.get(key)) throw new Error('invalid-rule');
                    legacy.set(key, legacy.get(key) - 1);
                }
            }
        }
        const devices = new Set(hardware.list().devices.map(device => `device:${device.reference}`));
        if (resourcesFor(rule).some(resource => resource !== 'spotify' && !devices.has(resource))) throw new Error('missing-device');
        if (id !== undefined && !rules.some(item => item.id === id)) throw new Error('missing-rule');
        if (id === undefined) {
            if (rules.length >= limit) throw new Error('rule-limit');
            do { id = randomBytes(6).readUIntBE(0, 6) + 1; } while (rules.some(item => item.id === id));
        }
        const next = { id, ...rule };
        save([...rules.filter(item => item.id !== id), next]);
        statuses.delete(id);
        return next;
    }

    function remove(id) {
        if (!positive(id) || !rules.some(rule => rule.id === id)) throw new Error('missing-rule');
        save(rules.filter(rule => rule.id !== id));
        statuses.delete(id);
    }

    async function record(job, action, outcome, subjectId = job.rule.deviceRef) {
        try {
            await audit.recordAction({ action, outcome, ...(subjectId ? { subjectId } : {}), orderId: job.orderId });
        } catch (error) {
            console.error('Unable to write interaction audit record');
            throw Object.assign(new Error('Audit write failed', { cause: error }), { code: 'AUDIT_FAILED' });
        }
    }

    function setStatus(job, status) {
        if (rules.includes(job.rule)) statuses.set(job.rule.id, status);
    }

    function check(job) {
        if (job.cancelled) throw new Error('device-stopped');
        if (!rules.includes(job.rule) || (!job.manual && !job.rule.enabled)) throw new Error('disabled');
    }

    function stopDevice(job, reference, log) {
        if (job.stops.has(reference)) return job.stops.get(reference);
        const operation = (async () => {
            let error;
            let auditError;
            try { await hardware.stopOutput(reference); } catch (caught) { error = caught; }
            if (log) {
                try { await record(job, '/jobs/interaction-safety-stop', error ? 'failed' : 'succeeded', reference); }
                catch (caught) { auditError = caught; }
            }
            return { error, auditError };
        })();
        job.stops.set(reference, operation);
        return operation;
    }

    function stopTouched(job) {
        for (const reference of job.touched) {
            const device = hardware.list().devices.find(item => item.reference === reference);
            if (device?.firmware?.capabilities?.includes('stop')) stopDevice(job, reference, true);
        }
    }

    async function runAction(job, action) {
        check(job);
        if (action.kind === 'device') {
            job.touched.add(action.deviceRef);
            await hardware.runOutput(action.deviceRef, action.output);
        } else {
            try {
                await spotifyControl.execute(action.control, { database: database || require('../database/db'),
                    service: spotify || require('../tools/spotifyService'), audit,
                    refresh: true, check: () => check(job) });
            } catch (error) {
                await record(job, '/jobs/interaction-spotify', 'failed');
                if (!['AUDIT_FAILED', 'SPOTIFY_BUSY', 'VOLUME_LIMIT', 'NOT_CONNECTED', 'TOKEN_EXPIRED'].includes(error.code) &&
                    error.message !== 'disabled' && error.message !== 'device-stopped') {
                    throw Object.assign(new Error('Spotify unavailable', { cause: error }), { code: 'SPOTIFY_UNAVAILABLE' });
                }
                throw error;
            }
            await record(job, '/jobs/interaction-spotify', 'succeeded');
        }
    }

    async function runJob(job) {
        try {
            if (now() - job.queuedAt > queueAge) throw new Error('expired');
            check(job);
            await record(job, '/jobs/interaction-start', 'succeeded');
            setStatus(job, { state: 'running' });
            for (const group of groupsFor(job.rule)) {
                check(job);
                const results = await Promise.allSettled(group.map(action => runAction(job, action).catch(error => {
                    if (!job.failure) job.failure = error;
                    job.cancelled = true;
                    stopTouched(job);
                    throw error;
                })));
                if (results.some(result => result.status === 'rejected')) throw job.failure;
            }
            check(job);
            await record(job, '/jobs/interaction-finish', 'succeeded');
            setStatus(job, { state: 'succeeded' });
        } catch (error) {
            const known = ['expired', 'disabled', 'device-offline', 'device-busy', 'device-send-failed',
                'device-timeout', 'device-rejected', 'device-disconnected', 'device-stopped',
                'device-unsupported', 'invalid-output'];
            let code = error.code === 'AUDIT_FAILED' ? 'audit-failed' :
                error.code === 'SPOTIFY_BUSY' ? 'spotify-busy' :
                error.code === 'VOLUME_LIMIT' ? 'spotify-volume-limit' :
                    ['NOT_CONNECTED', 'TOKEN_EXPIRED', 'SPOTIFY_UNAVAILABLE'].includes(error.code) ? 'spotify-unavailable' :
                        known.includes(error.message) ? error.message : 'internal-error';
            stopTouched(job);
            const results = await Promise.all(job.stops.values());
            if (results.some(result => result.error)) code = 'safety-stop-failed';
            if (results.some(result => result.auditError)) code = 'audit-failed';
            setStatus(job, { state: 'failed', error: code });
            console.error('Interaction sequence failed:', code);
            try { await record(job, '/jobs/interaction-finish', 'failed'); } catch (auditError) {
                setStatus(job, { state: 'failed', error: 'audit-failed' });
                console.error('Unable to audit interaction failure');
            }
        }
    }

    function pump() {
        const blocked = new Set();
        for (let index = 0; index < waiting.length;) {
            const job = waiting[index];
            if (job.resources.some(resource => reserved.has(resource) || stopping.has(resource) || blocked.has(resource))) {
                job.resources.forEach(resource => blocked.add(resource));
                index++;
                continue;
            }
            waiting.splice(index, 1);
            job.resources.forEach(resource => reserved.add(resource));
            running.add(job);
            job.done = runJob(job).catch(() => {
                setStatus(job, { state: 'failed', error: 'internal-error' });
                console.error('Interaction queue failed');
            }).finally(() => {
                running.delete(job);
                job.resources.forEach(resource => reserved.delete(resource));
                pump();
            });
        }
    }

    async function enqueue(rule, orderId, manual = false) {
        const resources = resourcesFor(rule);
        const job = { rule, orderId, manual, resources, queuedAt: now(), cancelled: false,
            touched: new Set(), stops: new Map() };
        if (resources.some(resource => stopping.has(resource))) {
            setStatus(job, { state: 'failed', error: 'device-stopped' });
            await record(job, '/jobs/interaction-finish', 'failed');
            throw new Error('device-stopping');
        }
        if (resources.some(resource => waiting.filter(item => item.resources.includes(resource)).length >= queueLimit)) {
            statuses.set(rule.id, { state: 'failed', error: 'queue-full' });
            await record(job, '/jobs/interaction-finish', 'failed');
            throw new Error('queue-full');
        }
        waiting.push(job);
        pump();
    }

    async function trigger(type, event) {
        if (!file) return;
        if (type !== 'order' || !event || !positive(event.orderId) || !positive(event.customerId) ||
            !Array.isArray(event.productIds) || event.productIds.some(id => !positive(id))) throw new Error('invalid-order-event');
        for (const rule of rules) {
            if (!rule.enabled || rule.trigger !== type ||
                (rule.filters.customerId !== null && rule.filters.customerId !== event.customerId) ||
                (rule.filters.productId !== null && !event.productIds.includes(rule.filters.productId))) continue;
            try {
                await enqueue(rule, event.orderId);
            } catch (error) {
                if (!['queue-full', 'device-stopping'].includes(error.message)) throw error;
                console.error('Interaction queue unavailable:', error.message);
            }
        }
    }

    return {
        list: () => ({ enabled: Boolean(file), rules: rules.map(rule => ({ ...rule,
            status: statuses.get(rule.id) || null,
            queued: waiting.filter(job => job.rule.id === rule.id).length })) }),
        upsert, remove, triggerOrder: event => trigger('order', event),
        testRule: async id => {
            const rule = rules.find(item => item.id === id);
            if (!rule) throw new Error('missing-rule');
            await enqueue(rule, undefined, true);
        },
        stop: async reference => {
            if (!positive(reference) || !hardware.list().devices.some(device => device.reference === reference)) {
                throw new Error('missing-device');
            }
            const resource = `device:${reference}`;
            if (stopping.has(resource)) throw new Error('device-stopping');
            stopping.add(resource);
            const cancelled = waiting.filter(job => job.resources.includes(resource));
            for (const job of cancelled) waiting.splice(waiting.indexOf(job), 1);
            const active = [...running].find(job => job.resources.includes(resource));
            try {
                if (active) active.cancelled = true;
                const stopPromise = active ? stopDevice(active, reference, false) :
                    Promise.resolve().then(() => hardware.stopOutput(reference)).then(() => ({}), error => ({ error }));
                if (active) stopTouched(active);
                const records = Promise.allSettled(cancelled.map(async job => {
                    setStatus(job, { state: 'failed', error: 'device-stopped' });
                    await record(job, '/jobs/interaction-finish', 'failed');
                }));
                const [stopResult, auditResults] = await Promise.all([stopPromise, records]);
                if (auditResults.some(result => result.status === 'rejected')) {
                    console.error('Unable to audit stopped interaction');
                    throw new Error('audit-failed');
                }
                if (stopResult.error) throw stopResult.error;
                if (active) await active.done;
                if (active && [...(await Promise.all(active.stops.values()))].some(result => result.auditError)) throw new Error('audit-failed');
                if (active && [...(await Promise.all(active.stops.values()))].some(result => result.error)) throw new Error('safety-stop-failed');
            } finally {
                stopping.delete(resource);
                pump();
            }
        }
    };
}

const rootId = createHash('sha256').update(path.resolve(__dirname, '../..')).digest('hex').slice(0, 16);
const file = process.env.APP_PORT_ROLE === 'agent' ? undefined :
    (process.env.HARDWARE_INTERACTIONS_FILE || path.join(os.homedir(), '.config', 'topaythepub', rootId, 'interactions.json'));
module.exports = createInteractions({ file });
module.exports.createInteractions = createInteractions;
