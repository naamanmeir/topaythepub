// Design page section for the kiosk loading spinner.
(function () {
    const section = document.getElementById('loaderDesignSection');
    if (!section) return;
    const field = id => document.getElementById(id);
    const imageUrl = path => '/img/' + path.split('/').map(encodeURIComponent).join('/');
    const defaults = { style: 'tree', image: '', animation: 'sway', speed: 'normal', size: 96,
        color: '', showText: true, textHe: '', textEn: '' };
    let image = '';
    let loaded = false;
    let folderRequest = 0;
    let folderImages = [];
    // The scene the preview shows while "random" is chosen.
    let sample = '';
    const pickSample = () => {
        const scenes = [...section.querySelectorAll('template[id^="loaderArt-"]')];
        const others = scenes.filter(scene => scene.id !== sample);
        sample = others[Math.floor(Math.random() * others.length)]?.id || '';
    };
    // Drawn for the loading screen, in public/img/loaders.
    const builtIn = ['tree', 'pine', 'beer', 'coffee', 'cocktail', 'pizza', 'bear', 'mushroom', 'flower', 'leaf', 'sun',
        'campfire'].map(name => ({ path: `loaders/${name}.svg`, url: `/img/loaders/${name}.svg` }));

    function read() {
        return {
            style: field('loaderStyle').value,
            image,
            animation: field('loaderAnimation').value,
            speed: field('loaderSpeed').value,
            size: Number(field('loaderSize').value),
            color: field('loaderColorCustom').checked ? field('loaderColor').value : '',
            showText: field('loaderShowText').checked,
            textHe: field('loaderTextHe').value.trim(),
            textEn: field('loaderTextEn').value.trim()
        };
    }

    function preview() {
        const settings = read();
        field('loaderSizeValue').textContent = settings.size;
        section.querySelector('[data-loader-image]').hidden = settings.style !== 'image';
        section.querySelectorAll('[data-loader-color]').forEach(item => { item.hidden = settings.style === 'image'; });
        field('loaderRandom').setAttribute('aria-pressed', String(settings.style === 'random'));
        const loader = document.createElement('div');
        loader.className = 'pageLoader';
        Object.assign(loader.dataset, { style: settings.style, animation: settings.animation, speed: settings.speed });
        loader.style.setProperty('--loader-size', settings.size + 'px');
        if (settings.color) loader.style.setProperty('--loader-color', settings.color);
        const art = document.createElement('span');
        art.className = 'pageLoaderArt';
        if (settings.style === 'image' && image) {
            const picture = document.createElement('img');
            picture.src = imageUrl(image);
            picture.alt = '';
            art.append(picture);
        }
        if (settings.style === 'random' && !sample) pickSample();
        const scene = field(settings.style === 'random' ? sample : 'loaderArt-' + settings.style);
        if (scene) art.append(scene.content.cloneNode(true));
        loader.append(art);
        if (settings.showText) {
            const text = document.createElement('span');
            // The preview shows the line being edited.
            const english = document.activeElement === field('loaderTextEn');
            const box = field(english ? 'loaderTextEn' : 'loaderTextHe');
            const lines = box.value.split('\n');
            const current = box.value.slice(0, box.selectionStart).split('\n').length - 1;
            const line = document.activeElement === box && lines[current].trim();
            text.textContent = line || lines.find(item => item.trim())?.trim() || (english ? 'Loading…' : 'טוען…');
            loader.append(text);
        }
        const bar = document.createElement('span');
        bar.className = 'pageLoaderBar';
        bar.style.setProperty('--loader-progress', 0.6);
        loader.append(bar);
        field('loaderPreview').replaceChildren(loader);
    }

    function renderImages() {
        field('loaderImages').replaceChildren(...folderImages.map(item => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'imgSelector';
            button.title = item.path;
            button.setAttribute('aria-label', item.path);
            button.classList.toggle('selected', item.path === image);
            button.setAttribute('aria-pressed', String(item.path === image));
            const picture = document.createElement('img');
            picture.src = item.url;
            picture.alt = '';
            picture.loading = 'lazy';
            button.append(picture);
            button.addEventListener('click', () => {
                image = item.path;
                renderImages();
                preview();
            });
            return button;
        }));
    }

    async function loadFolder() {
        const sequence = ++folderRequest;
        try {
            const folder = field('loaderImageFolder').value;
            const images = folder === 'loaders' ? builtIn : await fetchFolderImages(folder);
            if (sequence !== folderRequest) return;
            folderImages = images;
            renderImages();
        } catch (error) {
            console.error('Unable to load loader images:', error);
            field('loaderLog').textContent = 'לא ניתן לטעון את התמונות. נסו שוב.';
        }
    }

    async function load() {
        try {
            const response = await fetch('/manage/ui-config', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const settings = { ...defaults, ...(await response.json()).loader };
            // Removed styles and motions show as the defaults, like on the kiosk.
            for (const [id, key] of [['loaderStyle', 'style'], ['loaderAnimation', 'animation']]) {
                if (![...field(id).options].some(option => option.value === settings[key])) settings[key] = defaults[key];
            }
            image = settings.image;
            for (const [id, key] of [['loaderStyle', 'style'], ['loaderAnimation', 'animation'], ['loaderSpeed', 'speed'],
                ['loaderSize', 'size'], ['loaderTextHe', 'textHe'], ['loaderTextEn', 'textEn']]) {
                field(id).value = settings[key];
            }
            field('loaderColorCustom').checked = Boolean(settings.color);
            if (settings.color) field('loaderColor').value = settings.color;
            field('loaderShowText').checked = settings.showText;
            loaded = true;
            field('loaderLog').textContent = '';
            preview();
        } catch (error) {
            console.error('Unable to load loader settings:', error);
            field('loaderLog').textContent = 'לא ניתן לטעון את ההגדרות. סגרו ופתחו את האזור לניסיון נוסף.';
        }
    }

    async function save() {
        // Saving before the current settings arrive would overwrite them with blank fields.
        if (!loaded) return;
        const settings = read();
        const log = field('loaderLog');
        if ([settings.textHe, settings.textEn].some(text => text.split('\n').some(line => line.length > 60))) {
            log.textContent = 'כל טקסט יכול להכיל עד 60 תווים';
            return;
        }
        if (settings.style === 'image' && !settings.image) {
            log.textContent = 'בחרו תמונה לפני השמירה';
            return;
        }
        try {
            const response = await fetch('/manage/ui-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ loader: settings })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            log.textContent = 'נשמר. יופיע בטעינה הבאה של החנות.';
        } catch (error) {
            log.textContent = 'לא ניתן לשמור. נסו שוב.';
        }
    }

    field('loaderImageFolder').replaceChildren(...[['loaders', 'תמונות טעינה'], ...productImageFolders]
        .map(([value, label]) => new Option(label, value)));
    field('loaderImageFolder').value = 'loaders';
    field('loaderImageFolder').addEventListener('change', loadFolder);
    for (const id of ['loaderStyle', 'loaderAnimation', 'loaderSpeed', 'loaderSize', 'loaderColorCustom',
        'loaderColor', 'loaderShowText', 'loaderTextHe', 'loaderTextEn']) {
        field(id).addEventListener('input', preview);
    }
    for (const id of ['loaderTextHe', 'loaderTextEn']) {
        field(id).addEventListener('click', preview);
        field(id).addEventListener('keyup', preview);
    }
    window.reloadLoaderSettings = () => { if (loaded) load(); };
    field('loaderSave').addEventListener('click', save);
    field('loaderRandom').addEventListener('click', () => {
        field('loaderStyle').value = 'random';
        pickSample();
        preview();
    });
    section.addEventListener('toggle', () => {
        if (!section.open) return;
        load();
        loadFolder();
    });
}());
