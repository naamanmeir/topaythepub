import { ESPLoader, Transport } from '/manage/hardware/installer/library.js';

const button = document.getElementById('hardwareFlash');
const boardSelect = document.getElementById('hardwareFlashBoard');
const status = document.getElementById('hardwareFlashStatus');
const progress = document.getElementById('hardwareFlashProgress');
const result = document.getElementById('hardwareFlashResult');
const fields = [
    ['hardwareFlashSsid', 33], ['hardwareFlashPassword', 65], ['hardwareFlashHost', 263],
    ['hardwareFlashPort', 6], ['hardwareFlashId', 33], ['hardwareFlashToken', 65]
].map(([id, length]) => ({ input: document.getElementById(id), length }));
if (window.location.protocol === 'https:') {
    fields[2].input.value = window.location.hostname;
    fields[3].input.value = window.location.port;
}
const layouts = {
    esp32dev: { family: 'ESP32', size: '4MB', offsets: [0x1000, 0x8000, 0xe000, 0x10000], appLimit: 0x140000 },
    esp32s3: { family: 'ESP32-S3', size: '8MB', offsets: [0, 0x8000, 0xe000, 0x10000], appLimit: 0x330000 }
};
const names = ['bootloader.bin', 'partitions.bin', 'boot_app0.bin', 'firmware.bin'];

async function report(outcome) {
    const response = await fetch(`/manage/hardware/installer-${outcome}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    if (!response.ok) throw new Error('Unable to record installation event');
}

async function imagesFor(board, layout) {
    const response = await fetch('/manage/hardware/installer/manifest', { cache: 'no-store' });
    if (!response.ok) throw new Error('Firmware is unavailable or out of date');
    const entry = (await response.json())[board];
    if (!entry || entry.family !== layout.family || !Array.isArray(entry.parts) || entry.parts.length !== names.length) {
        throw new Error('Invalid firmware manifest');
    }
    return Promise.all(entry.parts.map(async (part, index) => {
        const end = [0x8000, 0x9000, 0x10000, 0x10000 + layout.appLimit - 0x1000][index];
        if (part.name !== names[index] || part.offset !== layout.offsets[index] ||
            !Number.isSafeInteger(part.size) || part.size <= 0 ||
            part.offset + Math.ceil(part.size / 4096) * 4096 > end ||
            !/^[a-f0-9]{64}$/.test(part.sha256)) throw new Error('Invalid firmware layout');
        const image = await fetch(`/manage/hardware/installer/image/${board}/${part.name}`, { cache: 'no-store' });
        if (!image.ok) throw new Error('Unable to download firmware');
        const data = new Uint8Array(await image.arrayBuffer());
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
            byte => byte.toString(16).padStart(2, '0')).join('');
        if (data.length !== part.size || digest !== part.sha256) throw new Error('Firmware verification failed');
        return { data, address: part.offset };
    }));
}

function setupDefaults() {
    const data = new Uint8Array(0x1000);
    data.fill(0xff);
    const values = fields.map(({ input, length }) => {
        const bytes = new TextEncoder().encode(input.value);
        if (bytes.length >= length || /[\x00-\x1f\x7f]/.test(input.value)) {
            throw new Error('Invalid setup field');
        }
        return bytes;
    });
    if (!values.some(value => value.length)) return data;
    data.fill(0, 0, 8 + fields.reduce((sum, field) => sum + field.length, 0));
    data.set(new TextEncoder().encode('TPSET01'), 0);
    let offset = 8;
    for (let i = 0; i < fields.length; i++) {
        data.set(values[i], offset);
        offset += fields[i].length;
    }
    return data;
}

button.addEventListener('click', async () => {
    const board = boardSelect.value;
    if (!Object.hasOwn(layouts, board)) {
        status.textContent = 'בחרו דגם יחידה תחילה.';
        return;
    }
    if (!window.isSecureContext || !navigator.serial || !crypto.subtle) {
        status.textContent = 'נדרש Chrome או Edge במחשב עם חיבור HTTPS ותמיכה ב-Web Serial.';
        return;
    }
    let defaults;
    try {
        defaults = setupDefaults();
    } catch (error) {
        status.textContent = 'אחד משדות ההגדרה ארוך מדי או מכיל תווי בקרה. בדקו את השדות ונסו שוב.';
        return;
    }
    if (!await window.uiConfirm('ההתקנה תחליף את התוכנה וטבלת המחיצות. פרטי ההגדרה, כולל סיסמאות, יהיו גלויים ברשת ההגדרה המקומית. השתמשו רק בדגם שנבחר וללא Secure Boot או Flash Encryption. להמשיך?', { danger: true })) return;
    result.textContent = '';
    button.disabled = true;
    boardSelect.disabled = true;
    fields.forEach(({ input }) => { input.disabled = true; });
    progress.value = 0;
    progress.hidden = false;
    let transport;
    let started = false;
    let flashed = false;
    let completed = false;
    try {
        const port = await navigator.serial.requestPort();
        await report('start');
        started = true;
        status.textContent = 'מוריד ובודק את התוכנה...';
        const layout = layouts[board];
        const images = await imagesFor(board, layout);
        images.push({ data: defaults, address: 0x10000 + layout.appLimit - 0x1000 });
        transport = new Transport(port, false);
        const terminal = { clean() {}, writeLine() {}, write() {} };
        const loader = new ESPLoader({ transport, baudrate: 115200, terminal });
        status.textContent = 'מתחבר ליחידה...';
        await loader.main();
        if (loader.secureDownloadMode || loader.chip.CHIP_NAME !== layout.family) {
            throw new Error('Unsupported or mismatched chip');
        }
        const detected = await loader.detectFlashSize();
        if (!detected || loader.flashSizeBytes(detected) < loader.flashSizeBytes(layout.size)) {
            throw new Error('Insufficient or unknown flash size');
        }
        const total = images.reduce((sum, item) => sum + item.data.length, 0);
        status.textContent = 'מתקין תוכנה. אין לנתק את היחידה...';
        await loader.writeFlash({
            fileArray: images, flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep',
            eraseAll: false, compress: true,
            reportProgress(index, written, length) {
                const done = images.slice(0, index).reduce((sum, item) => sum + item.data.length, 0);
                progress.value = Math.min(100, Math.floor(100 * (done + images[index].data.length * written / length) / total));
            }
        });
        flashed = true;
        await loader.after('hard_reset');
        completed = true;
        progress.value = 100;
        fields[1].input.value = '';
        fields[5].input.value = '';
        status.textContent = 'התוכנה הותקנה והיחידה הופעלה מחדש. יחידה ללא הגדרות תפתח את רשת ToPay להגדרה עם הפרטים שהוזנו.';
    } catch (error) {
        console.error('Hardware installation failed:', error);
        status.textContent = flashed
            ? 'התוכנה נכתבה, אך ההפעלה מחדש נכשלה. נתקו וחברו את היחידה מחדש.'
            : 'ההתקנה לא הושלמה. בדקו דגם, חיבור USB וקושחה ונסו שוב. ייתכן שיש להתקין מחדש.';
    } finally {
        if (transport) {
            try { await transport.disconnect(); } catch (error) {
                console.error('Unable to release hardware port:', error);
                status.textContent += ' לא ניתן לשחרר את החיבור הטורי; סגרו את הלשונית.';
            }
        }
        if (started) {
            try { await report(completed ? 'success' : 'failure'); } catch (error) {
                console.error('Unable to record hardware installation outcome:', error);
                status.textContent += ' לא ניתן לרשום את תוצאת ההתקנה בשרת.';
            }
        }
        button.disabled = false;
        boardSelect.disabled = false;
        fields.forEach(({ input }) => { input.disabled = false; });
    }
    if (completed) {
        result.textContent = `${status.textContent} רשימת היחידות מתעדכנת אוטומטית; החיבור עשוי להימשך מספר רגעים.`;
        document.getElementById('hardwareInstallerSection').open = false;
        const unitsSection = document.getElementById('hardwareUnitsSection');
        window.showManageSection?.(unitsSection);
        unitsSection.open = true;
        document.getElementById('hardwareSearch').value = '';
        result.focus({ preventScroll: true });
        result.scrollIntoView({ block: 'start' });
        await window.loadHardwareDevices(false, true);
    }
});
