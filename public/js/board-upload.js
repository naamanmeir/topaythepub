// Attaching a picture to a forum message: choose, shrink on the device, preview, upload.
function setupBoardImageUpload(board, url, onSuccess, onResume) {
    const input = board.querySelector('#postInput');
    const selector = board.querySelector('#imageSelector');
    const camera = board.querySelector('#imageCamera');
    const card = board.querySelector('#boardAttach');
    const preview = board.querySelector('#postImgPreview');
    const sizeLabel = board.querySelector('.boardAttachSize');
    const add = board.querySelector('#imageAddButton');
    const rotate = board.querySelector('#imageRotateButton');
    const remove = board.querySelector('#imageRemoveButton');
    const send = board.querySelector('#mboardSend');
    const progress = board.querySelector('#progBar');
    const status = board.querySelector('.boardUploadStatus');
    const maxBytes = 20 * 1024 * 1024;
    const removeLabel = remove.value;
    let previewUrl;
    let original = null; // what the user picked
    let payload = null; // what gets sent
    let turns = 0;
    let job = 0;
    let preparing = false;
    let sendQueued = false;
    let request = null;
    let busy = false;

    function refreshOnReturn() {
        if (document.visibilityState !== 'hidden') onResume();
    }

    function releasePreview() {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
    }

    function clear() {
        job++;
        preparing = false;
        sendQueued = false;
        original = null;
        payload = null;
        releasePreview();
        preview.onload = null;
        preview.onerror = null;
        preview.removeAttribute('src');
        card.hidden = true;
        selector.value = '';
        camera.value = '';
    }

    function reject(message) {
        clear();
        status.textContent = message;
    }

    function show(file) {
        payload = file;
        releasePreview();
        previewUrl = URL.createObjectURL(file);
        preview.onload = releasePreview;
        preview.onerror = () => reject(status.dataset.unsupported);
        preview.src = previewUrl;
        sizeLabel.textContent = file.size >= 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`;
        card.hidden = false;
    }

    // The server keeps at most 2048px, so sending more only wastes time and data.
    async function editImage(file, quarterTurns) {
        const bitmap = await window.createImageBitmap(file, { imageOrientation: 'from-image' });
        const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
        const width = Math.round(bitmap.width * scale);
        const height = Math.round(bitmap.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = quarterTurns % 2 ? height : width;
        canvas.height = quarterTurns % 2 ? width : height;
        const context = canvas.getContext('2d');
        context.translate(canvas.width / 2, canvas.height / 2);
        context.rotate(quarterTurns * Math.PI / 2);
        context.drawImage(bitmap, -width / 2, -height / 2, width, height);
        bitmap.close();
        const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
        const blob = await new Promise(resolve => canvas.toBlob(resolve, type, 0.85));
        if (!blob || (!quarterTurns && blob.size >= file.size)) return file;
        return blob;
    }

    async function prepare() {
        const current = ++job;
        preparing = true;
        status.textContent = status.dataset.preparing;
        let result = original;
        try {
            result = await editImage(original, turns);
        } catch (error) {
            console.warn('Forum image could not be prepared, sending it as it is', error);
        }
        if (current !== job) return;
        preparing = false;
        status.textContent = '';
        if (result.size > maxBytes) {
            reject(status.dataset.tooLarge);
            return;
        }
        show(result);
        if (sendQueued) {
            sendQueued = false;
            upload();
        }
    }

    function choose(file) {
        if (busy) return;
        status.textContent = '';
        if (!file) {
            clear();
            return;
        }
        if (file.type && !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
            reject(status.dataset.unsupported);
            return;
        }
        // GIF and WebP may be animated, so only still formats are redrawn.
        const editable = /^image\/(jpeg|png)$/.test(file.type) && typeof window.createImageBitmap === 'function';
        if (!editable && file.size > maxBytes) {
            reject(status.dataset.tooLarge);
            return;
        }
        job++;
        preparing = false;
        original = file;
        turns = 0;
        rotate.hidden = !editable;
        if (editable && file.size > 300 * 1024) prepare();
        else show(file);
    }

    function onSelectionChange(event) {
        refreshOnReturn();
        choose((event?.target || selector).files[0]);
    }

    function browse(chooser) {
        chooser.value = '';
        chooser.click();
    }

    async function pasteFromClipboard() {
        try {
            for (const item of await navigator.clipboard.read()) {
                const type = item.types.find(name => name.startsWith('image/'));
                if (type) {
                    choose(await item.getType(type));
                    return;
                }
            }
            status.textContent = status.dataset.noClipboard;
        } catch (error) {
            console.warn('Clipboard was not read', error);
            status.textContent = status.dataset.noClipboard;
        }
    }

    function onAdd() {
        if (!window.uiChoose || !window.matchMedia?.('(pointer: coarse)').matches) {
            browse(selector);
            return;
        }
        const items = [
            { label: `📷 ${card.dataset.camera}`, run: () => browse(camera) },
            { label: `🖼️ ${card.dataset.gallery}`, run: () => browse(selector) }
        ];
        if (navigator.clipboard?.read) items.push({ label: `📋 ${card.dataset.paste}`, run: pasteFromClipboard });
        window.uiChoose(items);
    }

    function onRotate() {
        if (busy || !original) return;
        turns = (turns + 1) % 4;
        prepare();
    }

    function onRemove() {
        if (busy) {
            request.abort();
            return;
        }
        clear();
        status.textContent = '';
    }

    function onPaste(event) {
        const file = Array.from(event.clipboardData?.files || []).find(item => item.type.startsWith('image/'));
        if (!file) return;
        event.preventDefault();
        choose(file);
    }

    function onDrag(event) {
        if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
        event.preventDefault();
        if (event.type === 'drop') choose(event.dataTransfer.files[0]);
    }

    selector.addEventListener('change', onSelectionChange);
    selector.addEventListener('cancel', refreshOnReturn);
    camera.addEventListener('change', onSelectionChange);
    camera.addEventListener('cancel', refreshOnReturn);
    add.addEventListener('click', onAdd);
    rotate.addEventListener('click', onRotate);
    remove.addEventListener('click', onRemove);
    input.addEventListener('paste', onPaste);
    board.addEventListener?.('dragover', onDrag);
    board.addEventListener?.('drop', onDrag);
    window.addEventListener('focus', refreshOnReturn);
    window.addEventListener('pageshow', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    clear();

    function setBusy(value) {
        busy = value;
        input.disabled = value;
        selector.disabled = value;
        add.disabled = value;
        rotate.disabled = value;
        remove.disabled = false;
        remove.value = value ? card.dataset.cancel : removeLabel;
        send.disabled = value;
    }

    function upload() {
        const form = new FormData();
        form.append('img', payload, original.name || 'image');
        form.append('post', input.value);
        const current = new XMLHttpRequest();
        request = current;
        setBusy(true);
        progress.style.width = '0%';
        status.textContent = status.dataset.uploading;
        current.upload.addEventListener('progress', event => {
            if (!event.lengthComputable) return;
            progress.style.width = `${event.loaded / event.total * 100}%`;
            // Once everything was sent the server will post it, so cancelling is too late.
            if (event.loaded >= event.total) remove.disabled = true;
        });
        const finished = message => {
            setBusy(false);
            progress.style.width = '0%';
            status.textContent = message;
        };
        current.addEventListener('load', () => {
            if (current.status >= 200 && current.status < 300 && current.response?.ok === true) {
                finished('');
                input.value = '';
                resizeBoardComposer(input);
                clear();
                onSuccess();
            } else {
                const messages = {
                    invalid: status.dataset.invalid,
                    unsupported: status.dataset.unsupported,
                    too_large: status.dataset.tooLarge,
                    busy: status.dataset.busy
                };
                finished(messages[current.response?.error] || status.dataset.failed);
            }
        });
        current.addEventListener('error', () => finished(status.dataset.failed));
        current.addEventListener('abort', () => finished(''));
        try {
            current.open('POST', url);
            current.responseType = 'json';
            current.send(form);
        } catch (error) {
            console.warn('Forum image upload could not be started', error);
            finished(status.dataset.failed);
        }
    }

    return {
        hasImage: () => Boolean(original),
        send() {
            if (busy || !original) return;
            if (preparing) sendQueued = true;
            else upload();
        },
        close() {
            job++;
            selector.removeEventListener('change', onSelectionChange);
            selector.removeEventListener('cancel', refreshOnReturn);
            input.removeEventListener('paste', onPaste);
            board.removeEventListener?.('dragover', onDrag);
            board.removeEventListener?.('drop', onDrag);
            window.removeEventListener('focus', refreshOnReturn);
            window.removeEventListener('pageshow', refreshOnReturn);
            document.removeEventListener('visibilitychange', refreshOnReturn);
        }
    };
}
