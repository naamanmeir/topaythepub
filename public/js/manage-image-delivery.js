// Media library tab: how pictures are shrunk and cached before they are sent.
(function () {
    const section = document.getElementById('imageDeliverySection');
    if (!section) return;
    const field = id => document.getElementById(id);
    const form = field('deliveryForm');
    const log = field('deliveryLog');
    const presets = {
        quality: { quality: 85, productWidth: 640, forumWidth: 1280, backgroundWidth: 1920, fullWidth: 2048, audioBitrate: 96 },
        balanced: { quality: 75, productWidth: 480, forumWidth: 960, backgroundWidth: 1600, fullWidth: 2048, audioBitrate: 48 },
        saver: { quality: 60, productWidth: 320, forumWidth: 640, backgroundWidth: 1280, fullWidth: 1600, audioBitrate: 24 }
    };
    const tierNames = { original: 'מקור', slow: 'חיבור איטי', medium: 'חיבור רגיל', fast: 'חיבור מהיר' };
    const size = bytes => bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + 'MB' :
        Math.ceil(bytes / 1024) + 'KB';
    let loaded = false;
    let sampleSequence = 0;
    let sampleUrls = [];
    let soundSequence = 0;
    let soundUrls = [];

    async function request(url, body) {
        const response = await fetch(url, body === undefined ? { cache: 'no-store' } : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
    }

    function fail(message, error) {
        console.error(message, error);
        log.textContent = message;
    }

    function show() {
        form.querySelectorAll('input[type="range"]').forEach(input => {
            input.previousElementSibling.textContent = input.value;
        });
        document.querySelectorAll('[data-delivery-preset]').forEach(button => {
            const active = Object.entries(presets[button.dataset.deliveryPreset])
                .every(([key, value]) => Number(form.elements[key].value) === value);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    function fill(settings) {
        for (const [key, value] of Object.entries(settings)) {
            const input = form.elements[key];
            if (!input) continue;
            if (input.type === 'checkbox') input.checked = value;
            else input.value = value;
        }
        show();
    }

    function read() {
        return Object.fromEntries(Array.from(form.elements).filter(input => input.name).map(input => [input.name,
            input.type === 'checkbox' ? input.checked : /format$/i.test(input.name) ? input.value : Number(input.value)]));
    }

    function showStats(stats) {
        const saved = stats.originalBytes - stats.deliveredBytes;
        const percent = stats.originalBytes ? Math.round(saved / stats.originalBytes * 100) : 0;
        field('deliveryStats').textContent = `מאז ההפעלה: ${stats.served} תמונות · נשלחו ${size(stats.deliveredBytes)} ` +
            `במקום ${size(stats.originalBytes)} (חיסכון ${percent}%) · מטמון: ${stats.cacheFiles} קבצים, ${size(stats.cacheBytes)}` +
            ` · ${stats.audio.served} צלילים: ${size(stats.audio.deliveredBytes)} במקום ${size(stats.audio.originalBytes)}`;
    }

    async function sampleSound() {
        const sequence = ++soundSequence;
        const id = field('deliverySampleSound').value;
        if (!id) return;
        try {
            const results = await Promise.all(Object.keys(tierNames).map(async tier => {
                const response = await fetch('/manage/image-delivery/audio-sample?' + new URLSearchParams({ id, tier }),
                    { cache: 'no-store' });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return { tier, bytes: Number(response.headers.get('X-Audio-Bytes')), blob: await response.blob() };
            }));
            if (sequence !== soundSequence) return;
            soundUrls.forEach(url => URL.revokeObjectURL(url));
            soundUrls = [];
            field('deliveryAudioSamples').replaceChildren(...results.map(({ tier, bytes, blob }) => {
                const card = document.createElement('figure');
                const player = document.createElement('audio');
                const caption = document.createElement('figcaption');
                const url = URL.createObjectURL(blob);
                soundUrls.push(url);
                player.controls = true;
                player.src = url;
                caption.textContent = `${tierNames[tier]} · ${size(bytes)}`;
                card.append(player, caption);
                return card;
            }));
        } catch (error) {
            fail('לא ניתן להציג את ההשוואה', error);
        }
    }

    async function loadSounds() {
        const { files } = await request('/manage/audio');
        const select = field('deliverySampleSound');
        const previous = select.value;
        select.replaceChildren(...files.map(file => new Option(file.name, file.id)));
        if (previous) select.value = previous;
        if (!select.value) select.selectedIndex = 0;
    }

    async function sample() {
        const sequence = ++sampleSequence;
        const path = field('deliverySampleImage').value;
        if (!path) return;
        try {
            const results = await Promise.all(Object.keys(tierNames).map(async tier => {
                const response = await fetch('/manage/image-delivery/sample?' + new URLSearchParams({ path, tier }),
                    { cache: 'no-store' });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return { tier, bytes: Number(response.headers.get('X-Image-Bytes')), blob: await response.blob() };
            }));
            if (sequence !== sampleSequence) return;
            sampleUrls.forEach(url => URL.revokeObjectURL(url));
            sampleUrls = [];
            field('deliverySamples').replaceChildren(...results.map(({ tier, bytes, blob }) => {
                const card = document.createElement('figure');
                const link = document.createElement('a');
                const picture = document.createElement('img');
                const caption = document.createElement('figcaption');
                const url = URL.createObjectURL(blob);
                sampleUrls.push(url);
                picture.src = link.href = url;
                picture.alt = tierNames[tier];
                link.target = '_blank';
                picture.addEventListener('load', () => {
                    caption.textContent = `${tierNames[tier]} · ${size(bytes)} · ${picture.naturalWidth}×${picture.naturalHeight}`;
                });
                link.append(picture);
                card.append(link, caption);
                return card;
            }));
        } catch (error) {
            fail('לא ניתן להציג את ההשוואה', error);
        }
    }

    async function loadImages() {
        const { images } = await request('/manage/media');
        const select = field('deliverySampleImage');
        const previous = select.value;
        select.replaceChildren(...images
            .filter(image => ['items', 'posts', 'photobot', 'library', 'abirim', 'outro', 'bgAnim'].includes(image.folder))
            .sort((a, b) => b.bytes - a.bytes)
            .map(image => new Option(`${image.folder} / ${image.name} (${size(image.bytes)})`, image.path)));
        if (previous) select.value = previous;
        if (!select.value) select.selectedIndex = 0;
    }

    async function load() {
        try {
            const { settings, stats } = await request('/manage/image-delivery');
            fill(settings);
            showStats(stats);
            loaded = true;
            log.textContent = '';
            await Promise.all([loadImages().then(sample), loadSounds().then(sampleSound)]);
        } catch (error) {
            fail('לא ניתן לטעון את ההגדרות', error);
        }
    }

    form.addEventListener('input', show);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        // Saving before the current settings arrive would overwrite them with blank fields.
        if (!loaded) return;
        const settings = read();
        if (settings.slowMbps >= settings.fastMbps) {
            log.textContent = 'הסף האיטי חייב להיות נמוך מהסף המהיר';
            return;
        }
        try {
            await request('/manage/image-delivery', settings);
            log.textContent = 'נשמר';
            await Promise.all([sample(), sampleSound()]);
        } catch (error) {
            fail('לא ניתן לשמור. נסו שוב.', error);
        }
    });
    document.querySelectorAll('[data-delivery-preset]').forEach(button => {
        button.addEventListener('click', () => {
            fill(presets[button.dataset.deliveryPreset]);
            log.textContent = 'לא נשמר עדיין';
        });
    });
    field('deliverySpeedTest').addEventListener('click', async () => {
        log.textContent = 'בודק…';
        try {
            const mbps = await window.imageDelivery.measure();
            const tier = window.imageDelivery.tierFor(mbps, read());
            log.textContent = `${mbps.toFixed(1)} Mbps · ${tierNames[tier]}`;
        } catch (error) {
            fail('בדיקת המהירות נכשלה', error);
        }
    });
    field('deliveryClearCache').addEventListener('click', async () => {
        try {
            await request('/manage/image-delivery/clear-cache', {});
            await load();
            log.textContent = 'המטמון נוקה';
        } catch (error) {
            fail('לא ניתן לנקות את המטמון', error);
        }
    });
    field('deliverySampleImage').addEventListener('change', sample);
    field('deliverySampleSound').addEventListener('change', sampleSound);
    section.addEventListener('toggle', () => {
        if (section.open) load();
    });
}());
