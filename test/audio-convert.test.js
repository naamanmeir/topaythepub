const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { convertAudio } = require('../module/tools/audioConvert');
const { decodeWav } = require('../module/tools/audioClips');

function encode(codec, format, duration = 1, extra = []) {
    const result = spawnSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
        `sine=frequency=440:duration=${duration}`, '-c:a', codec, ...extra, '-f', format, 'pipe:1'
    ]);
    assert.equal(result.status, 0, String(result.stderr));
    return result.stdout;
}

test('converts common formats into compatible WAV without relying on filename or browser codecs', async () => {
    for (const [codec, format, extra] of [
        ['libmp3lame', 'mp3', []], ['aac', 'adts', []],
        ['aac', 'mp4', ['-movflags', 'frag_keyframe+empty_moov']],
        ['flac', 'flac', []], ['libopus', 'ogg', []], ['pcm_s16le', 'wav', []]
    ]) {
        const wav = decodeWav(await convertAudio(encode(codec, format, 1, extra)));
        assert.equal(wav.readUInt32LE(24), 16000, format);
        assert.ok(wav.length > 44, format);
    }
});

test('rejects invalid, oversized and overlong audio', async () => {
    await assert.rejects(convertAudio(Buffer.from('not audio')), /audio_format/);
    await assert.rejects(convertAudio(Buffer.alloc(10 * 1024 * 1024 + 1)), /audio_size/);
    await assert.rejects(convertAudio(encode('pcm_s16le', 'wav', 11)), /audio_duration/);
});

test('server conversion respects a configured duration longer than the original limit', async () => {
    const source = encode('pcm_s16le', 'wav', 11);
    const wav = decodeWav(await convertAudio(source, 11), { maxDuration: 11, maxSize: 10 * 1024 * 1024 });
    assert.equal((wav.length - 44) / 32000, 11);
    await assert.rejects(convertAudio(source, 10), /audio_duration/);
});

test('converts an ordinary M4A with metadata after the audio data', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-audio-test-'));
    const filename = path.join(directory, 'audio.m4a');
    try {
        const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
            'anoisesrc=duration=8', '-c:a', 'aac', '-b:a', '320k', filename]);
        assert.equal(result.status, 0, String(result.stderr));
        const wav = decodeWav(await convertAudio(fs.readFileSync(filename)));
        assert.ok(wav.length >= 8 * 32000);
    } finally {
        fs.rmSync(filename, { force: true });
        fs.rmdirSync(directory);
    }
});
