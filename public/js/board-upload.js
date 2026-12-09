function setupBoardImageUpload(board, url, onSuccess, onResume) {
    const input = board.querySelector('#postInput');
    const selector = board.querySelector('#imageSelector');
    const preview = board.querySelector('#postImgPreview');
    const add = board.querySelector('#imageAddButton');
    const remove = board.querySelector('#imageRemoveButton');
    const send = board.querySelector('#mboardSend');
    const progress = board.querySelector('#progBar');
    const status = board.querySelector('.boardUploadStatus');
    let previewUrl;
    let busy = false;

    function refreshOnReturn() {
        if (document.visibilityState !== 'hidden') onResume();
    }

    function clearPreview() {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        preview.onload = null;
        preview.onerror = null;
        preview.removeAttribute('src');
        preview.style.display = 'none';
        selector.value = '';
        add.style.display = 'block';
        remove.style.display = 'none';
    }

    function onSelectionChange() {
        refreshOnReturn();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        status.textContent = '';
        const file = selector.files[0];
        if (!file) {
            clearPreview();
            return;
        }
        if (file.size > 20 * 1024 * 1024) {
            clearPreview();
            status.textContent = status.dataset.tooLarge;
            return;
        }
        previewUrl = URL.createObjectURL(file);
        preview.onload = () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = null;
            add.style.display = 'none';
            remove.style.display = 'block';
        };
        preview.onerror = () => {
            clearPreview();
            status.textContent = status.dataset.unsupported;
        };
        preview.src = previewUrl;
        preview.style.display = 'block';
    }
    selector.addEventListener('change', onSelectionChange);
    selector.addEventListener('cancel', refreshOnReturn);
    window.addEventListener('focus', refreshOnReturn);
    window.addEventListener('pageshow', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    remove.addEventListener('click', () => {
        clearPreview();
        status.textContent = '';
    });
    clearPreview();

    function setBusy(value) {
        busy = value;
        input.disabled = value;
        selector.disabled = value;
        add.disabled = value;
        remove.disabled = value;
        send.disabled = value;
    }

    return {
        send() {
            if (busy || !selector.files[0]) return;
            const form = new FormData();
            form.append('img', selector.files[0]);
            form.append('post', input.value);
            const request = new XMLHttpRequest();
            setBusy(true);
            progress.style.width = '0%';
            status.textContent = status.dataset.uploading;
            request.upload.addEventListener('progress', event => {
                if (event.lengthComputable) progress.style.width = `${event.loaded / event.total * 100}%`;
            });
            request.addEventListener('load', () => {
                setBusy(false);
                progress.style.width = '0%';
                if (request.status >= 200 && request.status < 300 && request.response?.ok === true) {
                    input.value = '';
                    resizeBoardComposer(input);
                    clearPreview();
                    status.textContent = '';
                    onSuccess();
                } else {
                    const messages = {
                        invalid: status.dataset.invalid,
                        unsupported: status.dataset.unsupported,
                        too_large: status.dataset.tooLarge,
                        busy: status.dataset.busy
                    };
                    status.textContent = messages[request.response?.error] || status.dataset.failed;
                }
            });
            const failed = () => {
                setBusy(false);
                progress.style.width = '0%';
                status.textContent = status.dataset.failed;
            };
            request.addEventListener('error', failed);
            request.addEventListener('abort', failed);
            try {
                request.open('POST', url);
                request.responseType = 'json';
                request.send(form);
            } catch (error) {
                console.warn('Forum image upload could not be started', error);
                failed();
            }
        },
        close() {
            selector.removeEventListener('change', onSelectionChange);
            selector.removeEventListener('cancel', refreshOnReturn);
            window.removeEventListener('focus', refreshOnReturn);
            window.removeEventListener('pageshow', refreshOnReturn);
            document.removeEventListener('visibilitychange', refreshOnReturn);
        }
    };
}
