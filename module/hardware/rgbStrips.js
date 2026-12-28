const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { normalizeOutput, outputPins } = require('./outputActions');
const hub = require('./deviceHub');

const positive = value => Number.isSafeInteger(value) && value > 0;

function createRgbStrips({ file, hardware = hub } = {}) {
    let strips = [];
    function normalize(value) {
        if (!value || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80 ||
            !positive(value.deviceRef) || !['analog-rgb', 'addressable-rgb'].includes(value.type)) throw new Error('invalid-strip');
        let output;
        try {
            output = normalizeOutput({ ...value, mode: undefined, color: value.defaultColor, duration: 1000, repeats: 1, pause: 0, fade: 0 });
        } catch (error) {
            if (error.message !== 'invalid-output') throw error;
            throw new Error('invalid-strip');
        }
        const { duration, repeats, pause, fade, name, color, ...wiring } = output;
        return { name: value.name.trim(), deviceRef: value.deviceRef, ...wiring, defaultColor: color };
    }
    if (file) {
        try {
            const stat = fs.lstatSync(file);
            if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
                (typeof process.getuid === 'function' && stat.uid !== process.getuid())) throw new Error('RGB configuration must be private');
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!Array.isArray(data.strips)) throw new Error('Invalid RGB configuration');
            const ids = new Set();
            strips = data.strips.map(strip => {
                if (!positive(strip.id) || ids.has(strip.id)) throw new Error('Invalid RGB strip ID');
                ids.add(strip.id);
                return { id: strip.id, ...normalize(strip) };
            });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
    }
    function save(candidate) {
        if (!file) throw new Error('disabled');
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const temp = path.join(path.dirname(file), `.rgb-strips-${randomUUID()}.tmp`);
        try {
            fs.writeFileSync(temp, JSON.stringify({ strips: candidate }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
            fs.renameSync(temp, file);
        } finally {
            if (fs.existsSync(temp)) fs.unlinkSync(temp);
        }
        strips = candidate;
    }
    function prepare(value, id) {
        const strip = normalize(value);
        if (!hardware.list().devices.some(device => device.reference === strip.deviceRef)) throw new Error('missing-device');
        if (id !== undefined && !strips.some(item => item.id === id)) throw new Error('missing-strip');
        if (strips.some(item => item.id !== id && item.deviceRef === strip.deviceRef &&
            outputPins(item).some(pin => outputPins(strip).includes(pin)))) throw new Error('strip-conflict');
        return strip;
    }
    return {
        list: () => strips.map(strip => ({ ...strip })),
        prepare,
        get: id => {
            const strip = strips.find(item => item.id === id);
            return strip ? { ...strip } : null;
        },
        upsert(value, id) {
            const strip = prepare(value, id);
            if (id === undefined) do { id = randomBytes(6).readUIntBE(0, 6) + 1; } while (strips.some(item => item.id === id));
            const result = { id, ...strip };
            save([...strips.filter(item => item.id !== id), result]);
            return result;
        },
        remove(id) {
            if (!strips.some(item => item.id === id)) throw new Error('missing-strip');
            save(strips.filter(item => item.id !== id));
        }
    };
}

const rootId = createHash('sha256').update(path.resolve(__dirname, '../..')).digest('hex').slice(0, 16);
const file = process.env.APP_PORT_ROLE === 'agent' ? undefined :
    (process.env.HARDWARE_RGB_FILE || path.join(os.homedir(), '.config', 'topaythepub', rootId, 'rgb-strips.json'));
module.exports = createRgbStrips({ file });
module.exports.createRgbStrips = createRgbStrips;
