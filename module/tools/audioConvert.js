const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const maxInput = 10 * 1024 * 1024;
let active = 0;

function decode(data, filename, maxDuration) {
    return new Promise((resolve, reject) => {
        const input = filename
            ? ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov', '-enable_drefs', '0', '-i', filename]
            : ['-protocol_whitelist', 'pipe', '-i', 'pipe:0'];
        const child = spawn('ffmpeg', [
            '-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1',
            ...input, '-map', '0:a:0',
            '-vn', '-sn', '-dn', '-t', String(maxDuration + 0.02), '-ac', '1', '-ar', '16000',
            '-f', 's16le', 'pipe:1'
        ], { stdio: [filename ? 'ignore' : 'pipe', 'pipe', 'ignore'] });
        const chunks = [];
        let size = 0;
        let failure;
        const timer = setTimeout(() => {
            failure = new Error('audio_timeout');
            failure.code = 'AUDIO_TIMEOUT';
            child.kill();
        }, 20000);
        child.on('error', error => { failure = error; });
        if (child.stdin) {
            child.stdin.on('error', error => {
                if (error.code !== 'EPIPE') failure = error;
            });
            child.stdin.end(data);
        }
        child.stdout.on('data', chunk => {
            size += chunk.length;
            if (size > 16000 * maxDuration * 2) {
                failure = new RangeError('audio_duration');
                child.kill();
            } else {
                chunks.push(chunk);
            }
        });
        child.on('close', code => {
            clearTimeout(timer);
            if (failure) return reject(failure);
            if (code !== 0 || !size || size % 2) return reject(new TypeError('audio_format'));
            resolve(Buffer.concat(chunks, size));
        });
    });
}

async function decodeMov(data, maxDuration) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-'));
    const filename = path.join(directory, 'input');
    try {
        await fs.writeFile(filename, data, { mode: 0o600 });
        return await decode(data, filename, maxDuration);
    } finally {
        await fs.rm(filename, { force: true });
        await fs.rmdir(directory);
    }
}

async function convertAudio(data, maxDuration = 10) {
    if (!Buffer.isBuffer(data) || !data.length || data.length > maxInput) throw new TypeError('audio_size');
    if (!Number.isInteger(maxDuration) || maxDuration < 1 || maxDuration > 300) throw new TypeError('audio_duration');
    if (active >= 2) {
        const error = new Error('audio_busy');
        error.code = 'AUDIO_BUSY';
        throw error;
    }
    active++;
    try {
        let pcm;
        try {
            pcm = await decode(data, undefined, maxDuration);
        } catch (error) {
            if (!(error instanceof TypeError) || error.message !== 'audio_format' ||
                data.subarray(0, 64).indexOf('ftyp') < 4) throw error;
            pcm = await decodeMov(data, maxDuration);
        }
        const header = Buffer.alloc(44);
        header.write('RIFF', 0);
        header.writeUInt32LE(36 + pcm.length, 4);
        header.write('WAVEfmt ', 8);
        header.writeUInt32LE(16, 16);
        header.writeUInt16LE(1, 20);
        header.writeUInt16LE(1, 22);
        header.writeUInt32LE(16000, 24);
        header.writeUInt32LE(32000, 28);
        header.writeUInt16LE(2, 32);
        header.writeUInt16LE(16, 34);
        header.write('data', 36);
        header.writeUInt32LE(pcm.length, 40);
        return Buffer.concat([header, pcm]).toString('base64');
    } finally {
        active--;
    }
}

module.exports = { convertAudio };
