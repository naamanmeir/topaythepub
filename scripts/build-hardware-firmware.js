const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const source = path.join(root, 'hardware/esp32');
const destination = path.join(root, 'hardware/firmware');
const files = ['esp32.ino', 'wifiCredentials.h', 'publicCaBundle.h', 'config.example.h', 'platformio.ini'];
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'topay-hardware-build-'));

try {
    for (const file of files) fs.copyFileSync(path.join(source, file), path.join(temp, file));
    const executable = process.env.PLATFORMIO || 'platformio';
    const build = spawnSync(executable, ['run', '-d', temp, '-e', 'esp32dev', '-e', 'esp32s3'], { stdio: 'inherit' });
    if (build.error) throw build.error;
    if (build.status !== 0) throw new Error(`PlatformIO build failed (${build.status})`);
    const core = process.env.PLATFORMIO_CORE_DIR || path.join(os.homedir(), '.platformio');
    const bootApp = path.join(core, 'packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin');
    const manifest = { sources: {}, boards: {} };
    for (const file of files) manifest.sources[file] = hash(fs.readFileSync(path.join(temp, file)));
    for (const [board, family, bootOffset, appLimit] of [
        ['esp32dev', 'ESP32', 0x1000, 0x140000],
        ['esp32s3', 'ESP32-S3', 0, 0x330000]
    ]) {
        const buildDir = path.join(temp, '.pio/build', board);
        const parts = [
            ['bootloader.bin', path.join(buildDir, 'bootloader.bin'), bootOffset, 0x8000],
            ['partitions.bin', path.join(buildDir, 'partitions.bin'), 0x8000, 0x9000],
            ['boot_app0.bin', bootApp, 0xe000, 0x10000],
            ['firmware.bin', path.join(buildDir, 'firmware.bin'), 0x10000, 0x10000 + appLimit - 0x1000]
        ];
        manifest.boards[board] = { family, parts: [] };
        for (const [name, file, offset, end] of parts) {
            const bytes = fs.readFileSync(file);
            if (!bytes.length || offset + Math.ceil(bytes.length / 4096) * 4096 > end) {
                throw new Error(`Invalid image size for ${board}/${name}`);
            }
            const target = path.join(temp, 'output', board, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, bytes);
            manifest.boards[board].parts.push({ name, offset, size: bytes.length, sha256: hash(bytes) });
        }
    }
    fs.writeFileSync(path.join(temp, 'output/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    fs.mkdirSync(destination, { recursive: true });
    for (const board of Object.keys(manifest.boards)) {
        fs.mkdirSync(path.join(destination, board), { recursive: true });
        for (const part of manifest.boards[board].parts) {
            fs.copyFileSync(path.join(temp, 'output', board, part.name), path.join(destination, board, part.name));
        }
    }
    fs.copyFileSync(path.join(temp, 'output/manifest.json'), path.join(destination, 'manifest.json'));
    console.log('Hardware firmware prepared successfully.');
} finally {
    fs.rmSync(temp, { recursive: true, force: true });
}
