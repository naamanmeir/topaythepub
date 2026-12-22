const test = require('node:test');
const assert = require('node:assert/strict');
const clips = require('../module/tools/audioClips');

function wav(seconds = 1) {
    const size = seconds * 8000;
    const buffer = Buffer.alloc(44 + size);
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(buffer.length - 8, 4);
    buffer.write('WAVEfmt ', 8);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(8000, 24);
    buffer.writeUInt32LE(8000, 28);
    buffer.writeUInt16LE(1, 32);
    buffer.writeUInt16LE(8, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(size, 40);
    return buffer;
}

test('WAV validation enforces format, size and duration', () => {
    assert.deepEqual(clips.decodeWav(wav(10).toString('base64')), wav(10));
    assert.throws(() => clips.decodeWav(wav(11).toString('base64')), /10 seconds/);
    assert.throws(() => clips.decodeWav('not base64!'), /Invalid/);
    const invalid = wav();
    invalid.writeUInt16LE(3, 20);
    assert.throws(() => clips.decodeWav(invalid.toString('base64')), /Invalid/);
    assert.throws(() => clips.decodeWav(Buffer.alloc(401 * 1024).toString('base64')), /Invalid/);
});

test('clips are restricted to the intended session and expire', () => {
    const data = wav();
    const now = Date.now;
    try {
        Date.now = () => 1000;
        const id = clips.store(data, ['personal:one', 'staff:two']);
        assert.deepEqual(clips.read(id, 'personal:one'), data);
        assert.equal(clips.read(id, 'staff:one'), null);
        assert.equal(clips.read(id, 'personal:other'), null);
        Date.now = () => 121001;
        assert.equal(clips.read(id, 'personal:one'), null);
    } finally {
        Date.now = now;
    }
});
