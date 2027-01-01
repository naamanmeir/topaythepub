const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const hub = require('./deviceHub');
const auditLog = require('../tools/auditLog');
const { normalizeOutput, outputTime, outputPins } = require('./outputActions');
const spotifyControl = require('../tools/spotifyControl');
const { nextSchedule } = require('../tools/personalAutomations');
const systemTime = require('../tools/systemTime');
const rgbStrips = require('./rgbStrips');
const rgbPresence = require('./rgbPresence');

const positive = value => Number.isSafeInteger(value) && value > 0;
const queueLimit = 20;
const queueAge = 120000;
const orderTriggers = new Set(['order', 'order_total', 'order_count']);
const customerTriggers = new Set([...orderTriggers, 'kiosk_login', 'kiosk_logout', 'first_registration', 'manager_personal', 'order_delete']);
const sourceTriggers = new Set([...orderTriggers, 'order_delete', 'kiosk_login', 'kiosk_logout']);
const audioTargets = new Set(['all', 'kiosk', 'source', 'customers']);
const messageTriggers = new Set(['manager_personal', 'manager_board', 'manager_broadcast']);
const triggerTypes = new Set([...customerTriggers, 'schedule', 'low_stock', 'manager_board', 'manager_broadcast']);

function validate(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
        typeof rule.name !== 'string' || !rule.name.trim() || rule.name.length > 80 ||
        typeof rule.enabled !== 'boolean' || !triggerTypes.has(rule.trigger) ||
        !rule.filters || typeof rule.filters !== 'object' || Array.isArray(rule.filters) ||
        (rule.filters.customerId !== null && !positive(rule.filters.customerId)) ||
        (rule.filters.productId !== null && !positive(rule.filters.productId))) {
        throw new Error('invalid-rule');
    }
    if ((!customerTriggers.has(rule.trigger) && rule.filters.customerId !== null) ||
        (!orderTriggers.has(rule.trigger) && rule.trigger !== 'low_stock' && rule.filters.productId !== null)) {
        throw new Error('invalid-rule');
    }
    let triggerConfig;
    if (['order_total', 'order_count', 'low_stock'].includes(rule.trigger)) {
        const threshold = rule.triggerConfig?.threshold;
        if (!Number.isSafeInteger(threshold) || threshold < (rule.trigger === 'order_count' ? 1 : 0) || threshold > 2147483647) {
            throw new Error('invalid-rule');
        }
        triggerConfig = { threshold };
    } else if (rule.trigger === 'schedule') {
        const { time, days } = rule.triggerConfig || {};
        if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
            !Array.isArray(days) || !days.length || days.some(day => !Number.isInteger(day) || day < 0 || day > 6) ||
            new Set(days).size !== days.length) throw new Error('invalid-rule');
        triggerConfig = { time, days: [...days].sort((a, b) => a - b) };
    } else if (messageTriggers.has(rule.trigger)) {
        const { text = '', audience = 'any' } = rule.triggerConfig || {};
        const limit = rule.trigger === 'manager_board' ? 400 : rule.trigger === 'manager_personal' ? 1000 : 2000;
        if (typeof text !== 'string' || text.length > limit ||
            (rule.trigger === 'manager_broadcast' && !['any', 'loggedIn', 'selected'].includes(audience)) ||
            (rule.trigger !== 'manager_broadcast' && audience !== 'any')) throw new Error('invalid-rule');
        triggerConfig = { text: text.trim(), ...(rule.trigger === 'manager_broadcast' ? { audience } : {}) };
    }
    let total = 0;
    const normalize = step => {
        try {
            const output = normalizeOutput(step);
            if (output.mode === 'set' || output.type === 'rgb-release') throw new Error('invalid-output');
            return output;
        } catch (error) {
            if (error.message !== 'invalid-output') throw error;
            throw new Error('invalid-rule');
        }
    };
    const common = { name: rule.name.trim(), enabled: rule.enabled, trigger: rule.trigger,
        filters: { customerId: rule.filters.customerId, productId: rule.filters.productId },
        ...(triggerConfig ? { triggerConfig } : {}) };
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
            } else if (item.kind === 'customer-rgb' && positive(item.stripId) && customerTriggers.has(rule.trigger)) {
                if (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 80)) throw new Error('invalid-rule');
                resource = `rgb:${item.stripId}`;
                action = { kind: 'customer-rgb', stripId: item.stripId, ...(item.name?.trim() ? { name: item.name.trim() } : {}) };
            } else if (item.kind === 'spotify' && item.control && typeof item.control === 'object' &&
                !Array.isArray(item.control)) {
                resource = 'spotify';
                const { action: operation, value, deviceId, timing } = item.control;
                if (['customer-track', 'customer-preference'].includes(operation) && !customerTriggers.has(rule.trigger)) {
                    throw new Error('invalid-rule');
                }
                const hasValue = ['volume', 'seek', 'shuffle', 'repeat', 'context', 'queue'].includes(operation);
                if (hasValue && typeof value === 'string' && value.length > 500) throw new Error('invalid-rule');
                if (['customer-track', 'customer-preference'].includes(operation) && (value !== undefined || deviceId !== undefined)) throw new Error('invalid-rule');
                if (timing !== undefined && (operation !== 'customer-track' || !['next', 'instant'].includes(timing))) {
                    throw new Error('invalid-rule');
                }
                const control = { action: operation, ...(hasValue ? { value } : {}),
                    ...(deviceId === undefined ? {} : { deviceId }), ...(timing === undefined ? {} : { timing }) };
                if (!['customer-track', 'customer-preference'].includes(operation)) {
                    try { spotifyControl.command(control); } catch (error) {
                        if (error.code !== 'INVALID_CONTROL') throw error;
                        throw new Error('invalid-rule');
                    }
                }
                if (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 80)) {
                    throw new Error('invalid-rule');
                }
                action = { kind: 'spotify', ...(item.name?.trim() ? { name: item.name.trim() } : {}), control };
            } else if (item.kind === 'message') {
                if (!['board', 'broadcast', 'ticker'].includes(item.destination) || typeof item.text !== 'string' ||
                    !item.text.trim() || item.text.length > (item.destination === 'broadcast' ? 2000 : 400) ||
                    (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 80))) {
                    throw new Error('invalid-rule');
                }
                resource = `message:${item.destination}`;
                action = { kind: 'message', destination: item.destination, text: item.text.trim(),
                    ...(item.name?.trim() ? { name: item.name.trim() } : {}) };
            } else if (item.kind === 'audio') {
                const { audioId, target, customerIds, name } = item;
                if (typeof audioId !== 'string' || !/^[0-9a-f-]{36}$/i.test(audioId) || !audioTargets.has(target) ||
                    (target === 'source' && !sourceTriggers.has(rule.trigger)) ||
                    (target === 'customers' && (!Array.isArray(customerIds) || !customerIds.length ||
                        customerIds.length > 100 || !customerIds.every(positive))) ||
                    (name !== undefined && (typeof name !== 'string' || name.length > 80))) {
                    throw new Error('invalid-rule');
                }
                resource = 'audio';
                action = { kind: 'audio', audioId, target,
                    ...(target === 'customers' ? { customerIds: [...new Set(customerIds)] } : {}),
                    ...(name?.trim() ? { name: name.trim() } : {}) };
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
        action.kind === 'device' ? `device:${action.deviceRef}` :
            action.kind === 'customer-rgb' ? `rgb:${action.stripId}` :
                action.kind === 'spotify' ? 'spotify' :
                    action.kind === 'audio' ? 'audio' : `message:${action.destination}`))];
}

function schedulingResources(rule, hardware) {
    const devices = hardware.list().devices;
    return [...new Set(groupsFor(rule).flat().flatMap(action => {
        // Playback is fire-and-forget, so it never delays or blocks other sequences.
        if (action.kind === 'audio') return [];
        if (action.kind === 'spotify') return ['spotify'];
        if (action.kind === 'message') return [`message:${action.destination}`];
        const base = `device:${action.deviceRef}`;
        const device = devices.find(item => item.reference === action.deviceRef);
        if (!device?.firmware?.capabilities?.includes('parallel-outputs')) return [base];
        return [...outputPins(action.output).map(pin => `${base}:pin:${pin}`),
            ...(action.output.type === 'analog-rgb' ? [`${base}:analog`] : [])];
    }))];
}

function deviceResource(resource) {
    return /^device:\d+/.exec(resource)?.[0];
}

function conflicts(first, second) {
    if (first === second) return true;
    const device = deviceResource(first);
    return Boolean(device && device === deviceResource(second) && (first === device || second === device));
}

function outputsFor(rule) {
    return rule ? groupsFor(rule).flat().filter(action => action.kind === 'device').map(action => action.output) : [];
}

function createInteractions({ file, hardware = hub, audit = auditLog, now = Date.now,
    database, spotify, sendMessage, playAudio, strips = rgbStrips } = {}) {
    let rules = [];
    const waiting = [];
    const running = new Set();
    const stopping = new Set();
    const physicalStops = new Map();
    const statuses = new Map();
    const schedules = new Map();
    systemTime.onChange(() => schedules.clear());
    let scheduling = false;
    if (file) {
        try {
            const stat = fs.lstatSync(file);
            if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
                (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
                throw new Error('Interaction configuration must be private');
            }
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!data || !Array.isArray(data.rules)) throw new Error('Invalid interaction configuration');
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
        if (resourcesFor(rule).some(resource => resource.startsWith('device:') && !devices.has(resource))) throw new Error('missing-device');
        if (groupsFor(rule).flat().some(action => action.kind === 'customer-rgb' && !strips.get(action.stripId))) throw new Error('missing-strip');
        for (const group of groupsFor(rule)) {
            const targets = group.flatMap(action => action.kind === 'device' ? [action.deviceRef] :
                action.kind === 'customer-rgb' ? [strips.get(action.stripId).deviceRef] : []);
            if (new Set(targets).size !== targets.length) throw new Error('invalid-rule');
        }
        if (id !== undefined && !rules.some(item => item.id === id)) throw new Error('missing-rule');
        if (id === undefined) {
            do { id = randomBytes(6).readUIntBE(0, 6) + 1; } while (rules.some(item => item.id === id));
        }
        const next = { id, ...rule };
        save([...rules.filter(item => item.id !== id), next]);
        schedules.delete(id);
        statuses.delete(id);
        return next;
    }

    function remove(id) {
        if (!positive(id) || !rules.some(rule => rule.id === id)) throw new Error('missing-rule');
        save(rules.filter(rule => rule.id !== id));
        schedules.delete(id);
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
        const resource = `device:${reference}`;
        let operation = physicalStops.get(reference);
        if (!operation) {
            let settle;
            operation = new Promise(resolve => { settle = resolve; }).finally(() => {
                physicalStops.delete(reference);
                pump();
            });
            physicalStops.set(reference, operation);
            (async () => {
                let error;
                let auditError;
                try { await hardware.stopOutput(reference); } catch (caught) { error = caught; }
                if (log) {
                    try { await record(job, '/jobs/interaction-safety-stop', error ? 'failed' : 'succeeded', reference); }
                    catch (caught) { auditError = caught; }
                }
                settle({ error, auditError });
            })();
            for (const other of running) {
                if (other !== job && other.resources.some(item => deviceResource(item) === resource)) {
                    other.cancelled = true;
                    other.stops.set(reference, operation);
                    stopTouched(other);
                }
            }
        }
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
            if (action.rgbSnapshot) {
                const color = await (database || require('../database/db')).dbCustomerRgbColor(job.customerId);
                if (JSON.stringify(strips.get(action.rgbSnapshot.id)) !== JSON.stringify(action.rgbSnapshot)) throw new Error('missing-strip');
                action.output.color = color || action.rgbSnapshot.defaultColor;
                check(job);
            }
            job.touched.add(action.deviceRef);
            await hardware.runOutput(action.deviceRef, action.output);
            if (action.rgbSnapshot) rgbPresence.invalidate(action.rgbSnapshot.id);
        } else if (action.kind === 'message') {
            try {
                if (!sendMessage) throw new Error('message-service-unavailable');
                await sendMessage(action);
            } catch (error) {
                await record(job, '/jobs/interaction-message', 'failed');
                throw Object.assign(new Error('message-delivery-failed', { cause: error }), { code: 'MESSAGE_FAILED' });
            }
            await record(job, '/jobs/interaction-message', 'succeeded');
        } else if (action.kind === 'audio') {
            let sent;
            try {
                if (!playAudio) throw new Error('audio-service-unavailable');
                sent = await playAudio(action, { sessionId: job.sessionId, manual: job.manual });
            } catch (error) {
                await record(job, '/jobs/interaction-audio', 'failed');
                throw Object.assign(new Error('audio-delivery-failed', { cause: error }),
                    { code: error.code === 'MISSING_AUDIO' ? 'MISSING_AUDIO' : 'AUDIO_FAILED' });
            }
            // Nobody listening is reported, but must not stop the rest of the sequence.
            if (!sent) job.warning = 'audio-no-recipients';
            await record(job, '/jobs/interaction-audio', sent ? 'succeeded' : 'failed');
        } else {
            try {
                if (['customer-track', 'customer-preference'].includes(action.control.action)) {
                    let queued;
                    try {
                        const db = database || require('../database/db');
                        const timing = action.control.action === 'customer-preference' ? 'customer' : action.control.timing || 'next';
                        queued = job.manual ? await db.dbSpotifyQueueTest(job.customerId, timing) :
                            job.orderId ? await db.dbSpotifyQueueInteraction(job.orderId, job.customerId, timing) :
                                await db.dbSpotifyQueueCustomer(job.customerId, timing);
                    } catch (error) {
                        console.error('Unable to queue Spotify interaction:', error.code || 'database error');
                        throw Object.assign(new Error('Spotify queue failed', { cause: error }), { code: 'SPOTIFY_QUEUE_FAILED' });
                    }
                    if (!queued) throw new Error('spotify-order-or-playlist-missing');
                } else {
                    await spotifyControl.execute(action.control, { database: database || require('../database/db'),
                        service: spotify || require('../tools/spotifyService'), audit,
                        refresh: true, check: () => check(job) });
                }
            } catch (error) {
                await record(job, '/jobs/interaction-spotify', 'failed');
                if (!['AUDIT_FAILED', 'SPOTIFY_BUSY', 'SPOTIFY_QUEUE_FAILED', 'VOLUME_LIMIT', 'NOT_CONNECTED', 'TOKEN_EXPIRED'].includes(error.code) &&
                    !['disabled', 'device-stopped', 'spotify-order-or-playlist-missing'].includes(error.message)) {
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
            for (const group of groupsFor(job.executionRule)) {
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
            setStatus(job, { state: 'succeeded', ...(job.warning ? { warning: job.warning } : {}) });
        } catch (error) {
            const known = ['expired', 'disabled', 'device-offline', 'device-busy', 'device-send-failed',
                'device-timeout', 'device-rejected', 'device-disconnected', 'device-stopped',
                'device-unsupported', 'invalid-output', 'missing-strip', 'spotify-order-or-playlist-missing'];
            let code = error.code === 'AUDIT_FAILED' ? 'audit-failed' :
                error.code === 'SPOTIFY_BUSY' ? 'spotify-busy' :
                error.code === 'SPOTIFY_QUEUE_FAILED' ? 'spotify-queue-failed' :
                error.code === 'MESSAGE_FAILED' ? 'message-delivery-failed' :
                error.code === 'MISSING_AUDIO' ? 'missing-audio' :
                error.code === 'AUDIO_FAILED' ? 'audio-delivery-failed' :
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
        const blocked = [];
        for (let index = 0; index < waiting.length;) {
            const job = waiting[index];
            job.resources = schedulingResources(job.executionRule, hardware);
            const activeResources = [...running].flatMap(item => item.resources);
            const unavailable = job.resources.some(resource => {
                const device = deviceResource(resource);
                if (device && (stopping.has(device) || physicalStops.has(Number(device.slice(7))))) return true;
                if (blocked.some(item => conflicts(resource, item))) return true;
                if (resource.endsWith(':analog')) {
                    return activeResources.filter(item => item === resource).length >= 2 ||
                        activeResources.some(item => item === device);
                }
                return activeResources.some(item => conflicts(resource, item));
            });
            if (unavailable) {
                blocked.push(...job.resources);
                index++;
                continue;
            }
            waiting.splice(index, 1);
            running.add(job);
            job.done = runJob(job).catch(() => {
                setStatus(job, { state: 'failed', error: 'internal-error' });
                console.error('Interaction queue failed');
            }).finally(() => {
                running.delete(job);
                pump();
            });
        }
    }

    async function enqueue(rule, orderId, manual = false, customerId, sessionId) {
        const groups = groupsFor(rule).map(group => group.map(action => {
            if (action.kind !== 'customer-rgb') return action;
            const strip = strips.get(action.stripId);
            if (!strip) throw new Error('missing-strip');
            const { id, deviceRef, name, defaultColor, ...wiring } = strip;
            return { kind: 'device', deviceRef, output: { ...wiring, mode: 'set', color: defaultColor }, rgbSnapshot: strip };
        }));
        const executionRule = { ...rule, groups };
        for (const group of groups) {
            const targets = group.filter(action => action.kind === 'device').map(action => action.deviceRef);
            if (new Set(targets).size !== targets.length) throw new Error('invalid-rule');
        }
        const resources = schedulingResources(executionRule, hardware);
        const job = { rule, executionRule, orderId, customerId, sessionId, manual, resources, queuedAt: now(), cancelled: false,
            touched: new Set(), stops: new Map() };
        if (resources.some(resource => {
            const device = deviceResource(resource);
            return device && (stopping.has(device) || physicalStops.has(Number(device.slice(7))));
        })) {
            setStatus(job, { state: 'failed', error: 'device-stopped' });
            await record(job, '/jobs/interaction-finish', 'failed');
            throw new Error('device-stopping');
        }
        if (resources.some(resource => waiting.filter(item =>
            schedulingResources(item.executionRule, hardware).some(other => conflicts(resource, other))).length >= queueLimit)) {
            statuses.set(rule.id, { state: 'failed', error: 'queue-full' });
            await record(job, '/jobs/interaction-finish', 'failed');
            throw new Error('queue-full');
        }
        waiting.push(job);
        pump();
    }

    async function trigger(type, event = {}) {
        if (!file) return;
        if (!triggerTypes.has(type) || ['schedule', 'order_total', 'order_count'].includes(type) ||
            (type === 'order' && (!positive(event.orderId) || !positive(event.customerId) ||
                !Array.isArray(event.productIds) || event.productIds.some(id => !positive(id)))) ||
            (customerTriggers.has(type) && type !== 'order' && !positive(event.customerId)) ||
            (type === 'low_stock' && (!positive(event.productId) || !Number.isSafeInteger(event.stock)))) {
            throw new Error('invalid-interaction-event');
        }
        for (const rule of rules) {
            if (!rule.enabled || !(rule.trigger === type || (type === 'order' && orderTriggers.has(rule.trigger))) ||
                (type === 'order' && event.source === 'whatsapp' && rule.trigger === 'order') ||
                (rule.filters.customerId !== null && rule.filters.customerId !== event.customerId) ||
                (rule.filters.productId !== null && !(type === 'low_stock' ?
                    event.productId === rule.filters.productId : event.productIds?.includes(rule.filters.productId)))) continue;
            if (rule.trigger === 'order_total' && (!Number.isSafeInteger(event.total) || event.total < 0)) throw new Error('invalid-order-total');
            if (rule.trigger === 'order_count' && !positive(event.orderCount)) throw new Error('invalid-order-count');
            if ((rule.trigger === 'order_total' && event.total < rule.triggerConfig.threshold) ||
                (rule.trigger === 'order_count' && event.orderCount % rule.triggerConfig.threshold !== 0) ||
                (rule.trigger === 'low_stock' && event.stock > rule.triggerConfig.threshold)) continue;
            if (messageTriggers.has(type) &&
                ((rule.triggerConfig.text && event.text !== rule.triggerConfig.text) ||
                (type === 'manager_broadcast' && rule.triggerConfig.audience !== 'any' &&
                    event.audience !== rule.triggerConfig.audience))) continue;
            try {
                await enqueue(rule, event.orderId, false, event.customerId, event.sessionId);
            } catch (error) {
                if (!['queue-full', 'device-stopping'].includes(error.message)) throw error;
                console.error('Interaction queue unavailable:', error.message);
            }
        }
    }

    async function runSchedules() {
        if (!file || scheduling) return;
        scheduling = true;
        try {
            const timestamp = now();
            for (const rule of rules) {
                if (!rule.enabled || rule.trigger !== 'schedule') continue;
                const due = schedules.get(rule.id);
                if (due === undefined) {
                    schedules.set(rule.id, nextSchedule(new Date(timestamp), rule.triggerConfig.time, rule.triggerConfig.days).getTime());
                    continue;
                }
                if (due > timestamp) continue;
                schedules.set(rule.id, nextSchedule(new Date(timestamp), rule.triggerConfig.time, rule.triggerConfig.days, new Date(due)).getTime());
                if (timestamp - due >= 60000) continue;
                try {
                    await enqueue(rule, undefined, false, undefined);
                } catch (error) {
                    if (!['queue-full', 'device-stopping'].includes(error.message)) throw error;
                    console.error('Scheduled interaction queue unavailable:', error.message);
                }
            }
        } finally {
            scheduling = false;
        }
    }

    function startScheduler() {
        const tick = () => runSchedules().catch(() => console.error('Interaction scheduler failed'));
        tick();
        const timer = setInterval(tick, 10000);
        timer.unref();
        return timer;
    }

    return {
        list: () => ({ enabled: Boolean(file), rules: rules.map(rule => ({ ...rule,
            status: statuses.get(rule.id) || null,
            queued: waiting.filter(job => job.rule.id === rule.id).length })) }),
        upsert, remove, triggerOrder: event => trigger('order', event), triggerEvent: trigger,
        runSchedules, startScheduler,
        setMessageSender: sender => { sendMessage = sender; },
        setAudioPlayer: player => { playAudio = player; },
        testCustomers: () => (database || require('../database/db')).dbSpotifyTestCustomers(),
        testRule: async (id, customerId) => {
            const rule = rules.find(item => item.id === id);
            if (!rule) throw new Error('missing-rule');
            if (groupsFor(rule).flat().some(action => action.kind === 'customer-rgb') && !positive(customerId)) throw new Error('customer-required');
            if (groupsFor(rule).flat().some(action => action.kind === 'spotify' && ['customer-track', 'customer-preference'].includes(action.control.action))) {
                if (!positive(customerId)) throw new Error('customer-required');
                if (!await (database || require('../database/db')).dbSpotifyPlaylist(customerId)) throw new Error('playlist-required');
            }
            await enqueue(rule, undefined, true, customerId);
        },
        stop: async reference => {
            if (!positive(reference) || !hardware.list().devices.some(device => device.reference === reference)) {
                throw new Error('missing-device');
            }
            const resource = `device:${reference}`;
            if (stopping.has(resource)) throw new Error('device-stopping');
            stopping.add(resource);
            const cancelled = waiting.filter(job => job.resources.some(item => deviceResource(item) === resource));
            for (const job of cancelled) waiting.splice(waiting.indexOf(job), 1);
            const active = [...running].filter(job => job.resources.some(item => deviceResource(item) === resource));
            try {
                active.forEach(job => { job.cancelled = true; });
                const stopPromise = active.length ? stopDevice(active[0], reference, false) :
                    Promise.resolve().then(() => hardware.stopOutput(reference)).then(() => ({}), error => ({ error }));
                active.forEach(stopTouched);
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
                await Promise.all(active.map(job => job.done));
                const results = (await Promise.all(active.map(job => Promise.all(job.stops.values())))).flat();
                if (results.some(result => result.auditError)) throw new Error('audit-failed');
                if (results.some(result => result.error)) throw new Error('safety-stop-failed');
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
