const boardImageViewers = new WeakMap();
const boardFontStorageKey = 'forumTextSize';
const boardFontSizes = ['small', 'medium', 'large'];
const boardPostRefreshStates = new WeakMap();

function refreshBoardPosts(posts, url, onPosts) {
    if (!posts || !posts.isConnected) return;
    let state = boardPostRefreshStates.get(posts);
    if (!state) {
        state = { requested: 0, applied: 0, failed: 0, retryDelay: 1000, retryTimer: null };
        boardPostRefreshStates.set(posts, state);
    }
    const sequence = ++state.requested;
    fetch(url, { cache: 'no-store' })
        .then(response => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.text();
        })
        .then(content => {
            if (!posts.isConnected || sequence <= state.applied) return;
            onPosts(content);
            state.applied = sequence;
            if (sequence >= state.failed) {
                state.retryDelay = 1000;
                if (state.retryTimer) {
                    clearTimeout(state.retryTimer);
                    state.retryTimer = null;
                }
            }
        })
        .catch(error => {
            if (!posts.isConnected || sequence <= state.applied) return;
            console.warn('Unable to refresh forum posts', error);
            state.failed = Math.max(state.failed, sequence);
            if (!state.retryTimer) {
                state.retryTimer = setTimeout(() => {
                    state.retryTimer = null;
                    refreshBoardPosts(posts, url, onPosts);
                }, state.retryDelay);
                state.retryDelay = Math.min(state.retryDelay * 2, 30000);
            }
        });
}

function setupBoardTools(board, posts, onInteraction, instructionsUrl) {
    const controls = board.querySelector('.boardFontControls');
    const fontSelect = controls.querySelector('select');
    const fontStatus = controls.querySelector('.boardFontStatus');
    const input = board.querySelector('.postInput');
    const dialog = board.querySelector('.boardImageDialog');
    const image = dialog.querySelector('.boardImageViewport img');
    const viewport = dialog.querySelector('.boardImageViewport');
    const status = dialog.querySelector('.boardImageStatus');
    const zoomOut = dialog.querySelector('[data-image-action="zoom-out"]');
    const zoomIn = dialog.querySelector('[data-image-action="zoom-in"]');
    const download = dialog.querySelector('[data-image-action="download"]');
    const sharePanel = dialog.querySelector('.boardSharePanel');
    const shareLink = dialog.querySelector('.boardShareLink');
    const shareLinkButton = dialog.querySelector('[data-image-action="share-link"]');
    let zoom = 1;
    let previousFocus;

    function applyFontSize(size) {
        board.dataset.fontSize = size;
        fontSelect.value = size;
        resizeBoardComposer(input);
    }

    let savedSize;
    try {
        savedSize = sessionStorage.getItem(boardFontStorageKey);
    } catch (error) {
        console.warn('Unable to read forum text size from session storage', error);
        fontStatus.textContent = controls.dataset.saveError;
    }
    applyFontSize(boardFontSizes.includes(savedSize) ? savedSize : 'medium');
    fontSelect.addEventListener('change', () => {
        const size = fontSelect.value;
        if (!boardFontSizes.includes(size)) return;
        if (onInteraction) onInteraction();
        applyFontSize(size);
        try {
            sessionStorage.setItem(boardFontStorageKey, size);
            fontStatus.textContent = '';
        } catch (error) {
            console.warn('Unable to save forum text size in session storage', error);
            fontStatus.textContent = controls.dataset.saveError;
        }
    });
    setupBoardHelp(board, instructionsUrl);

    function updateZoom() {
        if (image.naturalWidth && image.naturalHeight) {
            const fitWidth = Math.min(viewport.clientWidth, viewport.clientHeight * image.naturalWidth / image.naturalHeight);
            image.style.width = `${fitWidth * zoom}px`;
        }
        zoomOut.disabled = zoom <= 1;
        zoomIn.disabled = zoom >= 4;
    }

    function open(src) {
        previousFocus = document.activeElement;
        zoom = 1;
        status.textContent = '';
        sharePanel.hidden = true;
        shareLink.value = '';
        image.style.width = '';
        // The board shows smaller copies; the viewer asks for a large one and downloads keep the original.
        const query = src.includes('?') ? '&' : '?';
        image.src = src + query + 'w=full';
        download.href = src + query + 'original=1';
        if (!dialog.open) dialog.showModal();
        window.addEventListener('resize', updateZoom);
        updateZoom();
    }
    boardImageViewers.set(board, open);

    posts.addEventListener('click', event => {
        const imageButton = event.target.closest('.postDisplayImg');
        if (!imageButton || !posts.contains(imageButton) || imageButton.parentElement.querySelector('#contextMenu')) return;
        open(imageButton.querySelector('img').src);
    });
    if (onInteraction) board.addEventListener('click', onInteraction);
    image.addEventListener('load', updateZoom);
    image.addEventListener('error', () => { status.textContent = dialog.dataset.imageError; });
    zoomIn.addEventListener('click', () => { zoom = Math.min(4, zoom + 0.5); updateZoom(); });
    zoomOut.addEventListener('click', () => { zoom = Math.max(1, zoom - 0.5); updateZoom(); });
    dialog.querySelector('[data-image-action="close"]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        window.removeEventListener('resize', updateZoom);
        if (previousFocus && previousFocus.isConnected) previousFocus.focus();
    });
    dialog.querySelector('[data-image-action="copy"]').addEventListener('click', async () => {
        try {
            if (!navigator.clipboard || !window.ClipboardItem || !image.naturalWidth || !image.naturalHeight) {
                throw new Error('Image clipboard access is unavailable');
            }
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            canvas.getContext('2d').drawImage(image, 0, 0);
            const png = new Promise((resolve, reject) => canvas.toBlob(blob => {
                if (blob) resolve(blob);
                else reject(new Error('Could not encode image'));
            }, 'image/png'));
            await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': png })]);
            status.textContent = dialog.dataset.copySuccess;
        } catch (error) {
            console.warn('Unable to copy forum image', error);
            status.textContent = dialog.dataset.copyError;
        }
    });
    dialog.querySelector('[data-image-action="copy-link"]').addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(shareLink.value);
            status.textContent = dialog.dataset.shareCopied;
        } catch (error) {
            console.warn('Unable to copy public image link', error);
            status.textContent = dialog.dataset.shareCopyError;
            shareLink.focus();
            shareLink.select();
        }
    });
    shareLinkButton.hidden = typeof navigator.share !== 'function';
    shareLinkButton.addEventListener('click', async () => {
        try {
            await navigator.share({ url: shareLink.value });
        } catch (error) {
            if (error.name !== 'AbortError') {
                console.warn('Unable to share public image link', error);
                status.textContent = dialog.dataset.shareCopyError;
            }
        }
    });
}

function addBoardShareAction(menu, board, postid, src, shareUrl = '/forum-image-share') {
    const dialog = board.querySelector('.boardImageDialog');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cmenuShare';
    button.textContent = dialog.dataset.shareLabel;
    menu.appendChild(button);
    button.addEventListener('click', async event => {
        event.stopPropagation();
        if (button.disabled || !window.confirm(dialog.dataset.shareConfirm)) return;
        button.disabled = true;
        openBoardImage(board, src);
        const status = dialog.querySelector('.boardImageStatus');
        status.textContent = dialog.dataset.sharePending;
        try {
            const response = await fetch(shareUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ postid: Number(postid) })
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const result = await response.json();
            if (!/^\/shared-image\/[a-f0-9]{64}\.(jpg|png|webp|gif)$/.test(result.path)) {
                throw new Error('Invalid public image link');
            }
            if (dialog.isConnected && (!dialog.open || !dialog.querySelector('.boardImageViewport img').src.startsWith(src))) {
                openBoardImage(board, src);
            }
            dialog.querySelector('.boardShareLink').value = `${window.location.origin}${result.path}`;
            dialog.querySelector('.boardSharePanel').hidden = false;
            status.textContent = '';
        } catch (error) {
            console.warn('Unable to create public image link', error);
            status.textContent = dialog.dataset.shareError;
        } finally {
            button.disabled = false;
        }
    });
}

async function setupBoardHelp(board, instructionsUrl) {
    const button = board.querySelector('.mBoardHelpButton');
    if (!button) return;
    const panel = board.querySelector('.mBoardHelpPanel');
    const close = panel.querySelector('.mBoardHelpClose');
    const setOpen = open => {
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
    };
    button.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => {
        setOpen(false);
        button.focus();
    });
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            setOpen(false);
            button.focus();
        }
    });

    if (!instructionsUrl) return;
    const status = panel.querySelector('.mBoardHelpStatus');
    try {
        const response = await fetch(instructionsUrl, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const help = await response.json();
        if (!help.enabled) return;
        if (!Array.isArray(help.commands)) throw new Error('Invalid forum instructions');
        if (help.title) panel.querySelector('#mBoardHelpTitle').textContent = help.title;
        const list = panel.querySelector('.mBoardHelpList');
        for (const entry of help.commands) {
            const command = typeof entry === 'string' ? entry : entry.command;
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'mBoardHelpCommand';
            item.textContent = command;
            if (entry.text) {
                const text = document.createElement('span');
                text.className = 'mBoardHelpText';
                text.textContent = entry.text;
                item.append(text);
            }
            item.addEventListener('click', () => {
                const input = board.querySelector('.postInput');
                input.value = command;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                setOpen(false);
                input.focus();
            });
            list.append(item);
        }
    } catch (error) {
        console.error('Unable to load board instructions:', error);
        status.textContent = status.dataset.error;
    }
}

function openBoardImage(board, src) {
    boardImageViewers.get(board)(src);
}
