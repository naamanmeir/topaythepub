(function () {
    const $ = id => document.getElementById(id);
    const grid = $('mediaGrid');
    if (!grid) return;
    const errors = {
        too_large: 'התמונה גדולה מדי', unsupported: 'סוג קובץ לא נתמך', invalid: 'בקשה לא תקינה',
        invalid_name: 'שם לא תקין', invalid_folder: 'תיקייה לא תקינה', invalid_edit: 'עריכה לא תקינה',
        not_found: 'התמונה לא נמצאה', exists: 'כבר קיימת תמונה בשם הזה',
        animated_unsupported: 'לא ניתן לערוך תמונה מונפשת', busy: 'המערכת עסוקה, נסו שוב',
        invalid_origin: 'הבקשה נדחתה', protected: 'התמונה בשימוש בקוד האתר ולכן מוגנת',
        in_use: 'התמונה בשימוש ולא ניתן להעביר אותה לשם'
    };
    let images = [];
    let folders = [];
    let view = [];
    let viewerIndex = -1;
    let loadSequence = 0;
    let refreshPending = false;
    const selected = new Set();

    // Editor state: `current` is the image being edited, `workingCopy` is true once edits go to a copy.
    let current = null;
    let workingCopy = false;
    let cropSelection = null;

    function say(text, bad) {
        $('mediaMessage').textContent = text || '';
        $('mediaMessage').classList.toggle('is-error', Boolean(bad));
    }

    async function request(url, body) {
        const options = body === undefined ? {} : body instanceof FormData ? { method: 'POST', body } : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        };
        const response = await fetch(url, options);
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
            const error = new Error(errors[data.error] || 'הפעולה נכשלה');
            error.code = data.error;
            error.usage = data.usage;
            throw error;
        }
        return data;
    }

    function describeUsage(usage) {
        if (!usage) return '';
        return [usage.products && 'מוצרים: ' + usage.products, usage.posts && 'הודעות: ' + usage.posts,
            usage.background && 'רקעים: ' + usage.background, usage.posters && 'דפי QR: ' + usage.posters,
            usage.loader && 'מסך טעינה',
            usage.code && 'קוד האתר'].filter(Boolean).join(', ');
    }

    function fillFolders() {
        const filter = $('mediaFolder');
        const keep = filter.value || '';
        filter.replaceChildren(new Option('כל התיקיות', ''), ...folders.map(folder => new Option(folder, folder)));
        filter.value = folders.includes(keep) ? keep : '';
        for (const id of ['mediaMoveTarget', 'mediaViewerMove']) {
            const select = $(id);
            const value = select.value;
            select.replaceChildren(...folders.map(folder => new Option('אל ' + folder, folder)));
            if (folders.includes(value)) select.value = value;
        }
    }

    function applyView() {
        const folder = $('mediaFolder').value;
        const unused = $('mediaUsage').value === 'unused';
        const candidates = images.filter(image => !folder || image.path.startsWith(folder + '/'))
            .filter(image => !unused || !describeUsage(image.usage))
            .map(image => ({ ...image, modified: Date.parse(image.modified), source: image }));
        view = window.filterAndSortImages(candidates, window.readImageFilters('media')).map(image => image.source);
        $('mediaCount').textContent = view.length + ' מתוך ' + images.length + ' תמונות';
        render();
    }

    function render() {
        grid.replaceChildren();
        if (!view.length) {
            const empty = document.createElement('p');
            empty.textContent = 'אין תמונות להצגה';
            grid.append(empty);
        }
        view.forEach((image, index) => {
            const card = document.createElement('figure');
            card.className = 'mediaCard' + (selected.has(image.path) ? ' is-selected' : '');
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.className = 'mediaCheck';
            check.checked = selected.has(image.path);
            check.setAttribute('aria-label', 'בחירת ' + image.name);
            check.addEventListener('change', () => {
                if (check.checked) selected.add(image.path); else selected.delete(image.path);
                card.classList.toggle('is-selected', check.checked);
                updateSelection();
            });
            const open = document.createElement('button');
            open.type = 'button';
            open.className = 'mediaThumb';
            open.setAttribute('aria-label', 'הגדלת ' + image.name);
            const img = document.createElement('img');
            img.loading = 'lazy';
            img.alt = '';
            img.src = image.url + '?w=320&v=' + encodeURIComponent(image.modified);
            open.append(img);
            open.addEventListener('click', () => openViewer(index));
            const caption = document.createElement('figcaption');
            const name = document.createElement('span');
            name.className = 'mediaName';
            name.textContent = image.name;
            name.title = image.name;
            const meta = document.createElement('span');
            meta.className = 'mediaMeta';
            meta.textContent = image.folder + ' · ' + Math.max(1, Math.round(image.bytes / 1024)) + 'KB';
            caption.append(name, meta);
            const used = describeUsage(image.usage);
            if (used) {
                const badge = document.createElement('span');
                badge.className = 'mediaBadge';
                badge.textContent = 'בשימוש · ' + used;
                caption.append(badge);
            }
            card.append(check, open, caption);
            grid.append(card);
        });
        updateSelection();
    }

    function updateSelection() {
        $('mediaSelectionBar').hidden = selected.size === 0;
        $('mediaSelectedCount').textContent = selected.size + ' נבחרו';
    }

    async function load(keepMessage) {
        const sequence = ++loadSequence;
        if (!keepMessage) say('טוען תמונות...');
        try {
            const data = await request('/manage/media');
            if (sequence !== loadSequence) return;
            images = data.images;
            folders = data.folders;
            const known = new Set(images.map(image => image.path));
            for (const path of Array.from(selected)) if (!known.has(path)) selected.delete(path);
            fillFolders();
            applyView();
            if (!keepMessage) say('');
        } catch (error) {
            if (sequence !== loadSequence) return;
            say(error.message, true);
        }
    }

    // Asks for confirmation when an image is in use, then repeats the request with force.
    async function removeImage(path, name) {
        try {
            await request('/manage/media/remove', { path });
        } catch (error) {
            if (error.code !== 'in_use') throw error;
            if (!await window.uiConfirm('התמונה ' + name + ' בשימוש (' + describeUsage(error.usage) +
                '). מחיקה תסיר אותה מהמקומות האלה. להמשיך?', { danger: true })) return false;
            await request('/manage/media/remove', { path, force: true });
        }
        return true;
    }

    // Viewer

    function currentImage() {
        return view[viewerIndex];
    }

    function openViewer(index) {
        viewerIndex = index;
        showViewer();
        if (!$('mediaViewer').open) $('mediaViewer').showModal();
    }

    function showViewer() {
        const image = currentImage();
        if (!image) return $('mediaViewer').close();
        $('mediaViewerTitle').textContent = image.name;
        $('mediaLarge').src = image.url + '?original=1&v=' + encodeURIComponent(image.modified);
        const used = describeUsage(image.usage);
        $('mediaViewerInfo').textContent = image.folder + ' · ' + Math.round(image.bytes / 1024) + 'KB' +
            ' · ' + new Date(image.modified).toLocaleDateString('he-IL', { timeZone: globalThis.systemTimeZone }) + (used ? ' · בשימוש: ' + used : '');
        $('mediaRenameInput').value = image.name.replace(/\.[^.]+$/, '');
        $('mediaViewerMove').value = image.path.split('/')[0];
        $('mediaViewerError').textContent = '';
        $('mediaPrev').disabled = viewerIndex <= 0;
        $('mediaNext').disabled = viewerIndex >= view.length - 1;
    }

    async function viewerAction(action, success) {
        $('mediaViewerError').textContent = '';
        const path = currentImage().path;
        try {
            const result = await action();
            say(success);
            await load(true);
            const target = result && result.path ? result.path : path;
            viewerIndex = view.findIndex(image => image.path === target);
            if (viewerIndex < 0) return $('mediaViewer').close();
            showViewer();
        } catch (error) {
            $('mediaViewerError').textContent = error.message;
        }
    }

    $('mediaPrev').addEventListener('click', () => { viewerIndex--; showViewer(); });
    $('mediaNext').addEventListener('click', () => { viewerIndex++; showViewer(); });
    $('mediaViewerClose').addEventListener('click', () => $('mediaViewer').close());
    $('mediaViewer').addEventListener('keydown', event => {
        if (event.target.tagName === 'INPUT') return;
        if (event.key === 'ArrowLeft' && viewerIndex < view.length - 1) { viewerIndex++; showViewer(); }
        if (event.key === 'ArrowRight' && viewerIndex > 0) { viewerIndex--; showViewer(); }
    });
    $('mediaRenameButton').addEventListener('click', () => viewerAction(
        () => request('/manage/media/rename', { path: currentImage().path, name: $('mediaRenameInput').value }).then(data => data.image),
        'השם עודכן'));
    $('mediaViewerMoveButton').addEventListener('click', () => viewerAction(
        () => request('/manage/media/move', { path: currentImage().path, folder: $('mediaViewerMove').value }).then(data => data.image),
        'התמונה הועברה'));
    $('mediaViewerCopyButton').addEventListener('click', () => viewerAction(
        () => request('/manage/media/duplicate', { path: currentImage().path, folder: $('mediaViewerMove').value }).then(data => data.image),
        'התמונה הועתקה'));
    $('mediaViewerDuplicate').addEventListener('click', () => viewerAction(
        () => request('/manage/media/duplicate', { path: currentImage().path }).then(data => data.image), 'התמונה שוכפלה'));
    $('mediaUseBackground').addEventListener('click', () => {
        selectMediaBackground(currentImage().path);
        $('mediaViewer').close();
    });
    $('mediaCopyProduct').addEventListener('click', async event => {
        const button = event.currentTarget;
        const image = currentImage();
        button.disabled = true;
        $('mediaViewerError').textContent = '';
        try {
            const result = await request('/manage/media/duplicate', { path: image.path, folder: 'items' });
            $('mediaViewer').close();
            selectNewProductImage(result.image.path.slice('items/'.length));
        } catch (error) {
            $('mediaViewerError').textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
    $('mediaViewerDelete').addEventListener('click', async () => {
        const image = currentImage();
        if (!await window.uiConfirm('למחוק את ' + image.name + '?', { danger: true })) return;
        try {
            if (!(await removeImage(image.path, image.name))) return;
            say('התמונה נמחקה');
            await load(true);
            viewerIndex = Math.min(viewerIndex, view.length - 1);
            if (viewerIndex < 0) $('mediaViewer').close(); else showViewer();
        } catch (error) {
            $('mediaViewerError').textContent = error.message;
        }
    });
    $('mediaViewerEdit').addEventListener('click', () => {
        const path = currentImage().path;
        $('mediaViewer').close();
        openEditor(path);
    });

    // Selection and filters

    $('mediaSelectAll').addEventListener('click', () => { view.forEach(image => selected.add(image.path)); render(); });
    $('mediaClearSelection').addEventListener('click', () => { selected.clear(); render(); });
    // Moves or copies the selected images to the chosen folder, keeping failed ones selected.
    async function transferSelected(url, done) {
        const folder = $('mediaMoveTarget').value;
        let count = 0;
        const failed = [];
        for (const path of Array.from(selected)) {
            try {
                await request(url, { path, folder });
                selected.delete(path);
                count++;
            } catch (error) {
                failed.push(path.split('/').pop() + ': ' + error.message);
            }
        }
        say(done + ' ' + count + (failed.length ? ' · נכשלו: ' + failed.join(' | ') : ''), failed.length > 0);
        await load(true);
    }

    $('mediaMoveSelected').addEventListener('click', () => transferSelected('/manage/media/move', 'הועברו'));
    $('mediaCopySelected').addEventListener('click', () => transferSelected('/manage/media/duplicate', 'הועתקו'));
    $('mediaDeleteSelected').addEventListener('click', async () => {
        if (!await window.uiConfirm('למחוק ' + selected.size + ' תמונות?', { danger: true })) return;
        let removed = 0;
        const failed = [];
        for (const path of Array.from(selected)) {
            const name = path.split('/').pop();
            try {
                if (await removeImage(path, name)) {
                    selected.delete(path);
                    removed++;
                }
            } catch (error) {
                failed.push(name + ': ' + error.message);
            }
        }
        say('נמחקו ' + removed + (failed.length ? ' · נכשלו: ' + failed.join(' | ') : ''), failed.length > 0);
        await load(true);
    });
    $('mediaSearch').addEventListener('input', applyView);
    for (const id of ['mediaFolder', 'mediaType', 'mediaSort']) $(id).addEventListener('change', applyView);
    // A hidden selection must never reach the bulk delete after switching what is shown.
    $('mediaUsage').addEventListener('change', () => { selected.clear(); applyView(); });
    window.showMediaFiles = async ({ folder = '', unused = false } = {}) => {
        selected.clear();
        $('mediaSearch').value = '';
        $('mediaType').value = '';
        $('mediaSort').value = 'size-desc';
        $('mediaUsage').value = unused ? 'unused' : '';
        await load();
        $('mediaFolder').value = folder;
        applyView();
    };
    $('mediaRefreshButton').addEventListener('click', () => load());
    $('mediaUploadButton').addEventListener('click', () => $('mediaFile').click());
    $('mediaFile').addEventListener('change', async () => {
        const files = Array.from($('mediaFile').files);
        $('mediaFile').value = '';
        let added = 0;
        const failed = [];
        for (const file of files) {
            const form = new FormData();
            form.append('file', file);
            try {
                await request('/manage/media/upload', form);
                added++;
            } catch (error) {
                failed.push(file.name + ': ' + error.message);
            }
        }
        say('נוספו ' + added + (failed.length ? ' · נכשלו: ' + failed.join(' | ') : ''), failed.length > 0);
        await load(true);
    });

    // Editor

    const preview = $('mediaPreview');
    const stage = $('mediaStage');
    const cropBox = $('mediaCrop');
    const cropButton = $('mediaCropApply');
    const editor = $('mediaEditor');

    async function openEditor(path) {
        current = path;
        workingCopy = false;
        $('mediaEditorError').textContent = '';
        await showCurrent();
        if (!editor.open) editor.showModal();
    }

    async function showCurrent() {
        clearCrop();
        try {
            const { image } = await request('/manage/media/info?path=' + encodeURIComponent(current));
            // The crop and resize tools measure the picture, so they need the stored file.
            preview.src = image.url + '?original=1&v=' + Date.now();
            $('mediaEditorTitle').textContent = image.name;
            $('mediaDims').textContent = image.width + '×' + image.height + ' px' + (workingCopy ? ' · עריכת עותק' : '');
            $('mediaResizeW').value = image.width;
            $('mediaResizeH').value = image.height;
            $('mediaBrightness').value = 1;
            $('mediaSaturation').value = 1;
            for (const tool of editor.querySelectorAll('[data-edit]')) tool.disabled = image.animated;
            if (image.animated) $('mediaEditorError').textContent = errors.animated_unsupported;
            cropButton.disabled = true;
        } catch (error) {
            $('mediaEditorError').textContent = error.message;
        }
    }

    function clearCrop() {
        cropSelection = null;
        cropBox.hidden = true;
        cropButton.disabled = true;
    }

    async function applyEdit(edits) {
        $('mediaEditorError').textContent = '';
        const mode = $('mediaKeepOriginal').checked && !workingCopy ? 'copy' : 'replace';
        try {
            const { image } = await request('/manage/media/edit', { path: current, edits, mode });
            current = image.path;
            if (mode === 'copy') workingCopy = true;
            await showCurrent();
            await load(true);
        } catch (error) {
            $('mediaEditorError').textContent = error.message;
        }
    }

    const tools = {
        'rotate-left': () => ({ rotate: 270 }),
        'rotate-right': () => ({ rotate: 90 }),
        flip: () => ({ flip: true }),
        flop: () => ({ flop: true }),
        trim: () => ({ trim: true }),
        grayscale: () => ({ grayscale: true }),
        crop: () => {
            const scale = preview.naturalWidth / preview.clientWidth;
            return { crop: {
                left: Math.round(cropSelection.x * scale), top: Math.round(cropSelection.y * scale),
                width: Math.max(1, Math.round(cropSelection.w * scale)), height: Math.max(1, Math.round(cropSelection.h * scale))
            } };
        },
        resize: () => ({ resize: { width: Number($('mediaResizeW').value), height: Number($('mediaResizeH').value), fit: 'fill' } }),
        tone: () => ({ brightness: Number($('mediaBrightness').value), saturation: Number($('mediaSaturation').value) })
    };
    editor.addEventListener('click', event => {
        const tool = event.target.closest('[data-edit]');
        if (tool && tools[tool.dataset.edit]) applyEdit(tools[tool.dataset.edit]());
    });
    $('mediaEditorClose').addEventListener('click', () => editor.close());

    // Keep the aspect ratio when one resize dimension changes.
    for (const [from, to] of [['mediaResizeW', 'mediaResizeH'], ['mediaResizeH', 'mediaResizeW']]) {
        $(from).addEventListener('input', event => {
            if (!preview.naturalWidth || !event.target.value) return;
            const ratio = preview.naturalWidth / preview.naturalHeight;
            $(to).value = Math.max(1, Math.round(from === 'mediaResizeW' ? event.target.value / ratio : event.target.value * ratio));
        });
    }

    let origin = null;
    stage.addEventListener('pointerdown', event => {
        if (event.target !== preview) return;
        const box = preview.getBoundingClientRect();
        origin = { x: event.clientX - box.left, y: event.clientY - box.top };
        stage.setPointerCapture(event.pointerId);
        event.preventDefault();
    });
    stage.addEventListener('pointermove', event => {
        if (!origin) return;
        const box = preview.getBoundingClientRect();
        const x = Math.min(Math.max(event.clientX - box.left, 0), box.width);
        const y = Math.min(Math.max(event.clientY - box.top, 0), box.height);
        cropSelection = { x: Math.min(origin.x, x), y: Math.min(origin.y, y), w: Math.abs(x - origin.x), h: Math.abs(y - origin.y) };
        Object.assign(cropBox.style, {
            left: cropSelection.x + preview.offsetLeft + 'px', top: cropSelection.y + preview.offsetTop + 'px',
            width: cropSelection.w + 'px', height: cropSelection.h + 'px'
        });
        cropBox.hidden = false;
    });
    stage.addEventListener('pointerup', () => {
        origin = null;
        cropButton.disabled = !cropSelection || cropSelection.w < 4 || cropSelection.h < 4;
    });

    window.loadMediaLibrary = () => load();
    window.refreshVisibleMediaLibrary = () => {
        if ($('media').style.display !== 'block') return;
        if ($('mediaViewer').open || $('mediaEditor').open) {
            refreshPending = true;
            return;
        }
        refreshPending = false;
        load();
    };
    for (const id of ['mediaViewer', 'mediaEditor']) {
        $(id).addEventListener('close', () => {
            if (refreshPending) window.refreshVisibleMediaLibrary();
        });
    }
}());
