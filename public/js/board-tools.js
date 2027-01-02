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

const boardPlaceStorageKey = 'forumReadPlace';

const boardPosts = posts => Array.from(posts.children).filter(post => post.className !== 'boardNewLine');
const boardPostNumber = post => Number(/\d+$/.exec(post.id || '')?.[0]) || 0;

// Where the reader is: at the bottom, or on the message at the top of the list.
function boardPlace(posts) {
    if (posts.scrollHeight - posts.scrollTop - posts.clientHeight < 8) return { bottom: true };
    const element = boardPosts(posts).find(post => post.getBoundingClientRect().bottom > posts.getBoundingClientRect().top);
    if (!element) return { bottom: true };
    const rect = element.getBoundingClientRect();
    const top = posts.getBoundingClientRect().top;
    return { element, id: element.id, number: boardPostNumber(element), offset: rect.top - top, height: rect.height };
}

function goToBoardPlace(posts, place) {
    const list = place.bottom ? [] : boardPosts(posts);
    const same = list.includes(place.element) ? place.element : list.find(post => place.id && post.id === place.id);
    // A deleted message is replaced by the one that followed it.
    const anchor = same || list.find(post => boardPostNumber(post) >= place.number);
    if (!anchor) {
        posts.scrollTop = posts.scrollHeight;
        return;
    }
    const rect = anchor.getBoundingClientRect();
    let wanted = same ? place.offset : 0;
    if (wanted < 0) wanted *= rect.height / place.height;
    posts.scrollTop += rect.top - posts.getBoundingClientRect().top - wanted;
}

// Keeps the reader on the same message while a text size change reflows the list.
function keepBoardPlace(posts, change) {
    if (!posts) return change();
    const place = boardPlace(posts);
    change();
    goToBoardPlace(posts, place);
}

// Remembers the reading place on this device, across live updates and reopening.
function createBoardReader(posts) {
    const english = document.documentElement.lang === 'en';
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'boardNewPosts';
    jump.hidden = true;
    posts.after(jump);

    let saved = null;
    try {
        saved = JSON.parse(localStorage.getItem(boardPlaceStorageKey));
    } catch (error) {
        console.warn('Unable to read the forum reading place', error);
    }
    let seen = Number(saved?.seen) || 0;
    let opened = false;
    let newFrom = '';
    // Re-applied as images load, until the reader takes over.
    let holding = null;
    let timer;

    function note() {
        if (!opened || !posts.isConnected) return;
        const list = boardPosts(posts);
        const edge = posts.getBoundingClientRect().bottom - 8;
        for (const post of list) {
            if (post.getBoundingClientRect().top < edge) seen = Math.max(seen, boardPostNumber(post));
        }
        const unseen = new Set(list.map(boardPostNumber).filter(number => number > seen)).size;
        jump.hidden = !unseen;
        jump.textContent = `${english ? 'New messages' : 'הודעות חדשות'} (${unseen}) ↓`;
        const { element, ...place } = boardPlace(posts);
        try {
            localStorage.setItem(boardPlaceStorageKey, JSON.stringify({ ...place, seen }));
        } catch (error) {
            console.warn('Unable to save the forum reading place', error);
        }
    }

    function noteSoon() {
        clearTimeout(timer);
        timer = setTimeout(note, 150);
    }

    function toBottom() {
        holding = { bottom: true };
        goToBoardPlace(posts, holding);
        noteSoon();
    }

    function render(html) {
        let place = opened ? boardPlace(posts) : null;
        posts.innerHTML = html;
        const list = boardPosts(posts);
        if (!list.length) return;
        if (!opened) {
            opened = true;
            const first = seen ? list.find(post => boardPostNumber(post) > seen) : null;
            newFrom = first?.id || '';
            place = saved && !saved.bottom ? saved : { bottom: true };
            // Caught up last time: start from the first message that arrived since.
            if (saved?.bottom && first) {
                place = { id: first.id, number: boardPostNumber(first), offset: 40, height: 1 };
            }
        }
        const firstNew = newFrom && list.find(post => post.id === newFrom);
        if (firstNew) {
            const line = document.createElement('div');
            line.className = 'boardNewLine';
            line.textContent = english ? 'New' : 'חדש';
            posts.insertBefore(line, firstNew);
        }
        holding = place;
        goToBoardPlace(posts, place);
        noteSoon();
    }

    posts.addEventListener('scroll', noteSoon);
    posts.addEventListener('load', () => {
        if (holding) goToBoardPlace(posts, holding);
        noteSoon();
    }, true);
    ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach(type =>
        posts.addEventListener(type, () => { holding = null; }, { passive: true }));
    jump.addEventListener('click', toBottom);

    return { render, toBottom };
}

function setupBoardTools(board, posts, onInteraction, instructionsUrl) {
    const controls = board.querySelector('.boardFontControls');
    const sizeButtons = [...controls.querySelectorAll('[data-size]')];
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
        sizeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.size === size)));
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
    sizeButtons.forEach(button => button.addEventListener('click', () => {
        const size = button.dataset.size;
        if (!boardFontSizes.includes(size)) return;
        if (onInteraction) onInteraction();
        keepBoardPlace(posts, () => applyFontSize(size));
        try {
            sessionStorage.setItem(boardFontStorageKey, size);
            fontStatus.textContent = '';
        } catch (error) {
            console.warn('Unable to save forum text size in session storage', error);
            fontStatus.textContent = controls.dataset.saveError;
        }
    }));
    setupBoardHelp(board, instructionsUrl);
    controls.querySelector('.boardBloomButton')?.addEventListener('click', () => scatterBlossoms(board));

    function updateZoom() {
        if (image.naturalWidth && image.naturalHeight) {
            const fitWidth = Math.min(viewport.clientWidth, viewport.clientHeight * image.naturalWidth / image.naturalHeight);
            image.style.width = `${fitWidth * zoom}px`;
        }
        zoomOut.disabled = zoom <= 1;
        zoomIn.disabled = zoom >= 4;
        viewport.dataset.zoomed = String(zoom > 1);
    }

    function open(src) {
        previousFocus = document.activeElement;
        zoom = 1;
        status.textContent = '';
        sharePanel.hidden = true;
        shareLink.value = '';
        image.style.width = '';
        image.style.translate = '';
        viewport.dataset.loading = 'true';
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
        if (!imageButton || !posts.contains(imageButton)) return;
        open(imageButton.querySelector('img').src);
    });
    if (onInteraction) board.addEventListener('click', onInteraction);
    image.addEventListener('load', () => {
        viewport.dataset.loading = 'false';
        updateZoom();
    });
    image.addEventListener('error', () => {
        viewport.dataset.loading = 'false';
        status.textContent = dialog.dataset.imageError;
    });
    // The stage shrinks when the share panel appears.
    if (window.ResizeObserver) new window.ResizeObserver(updateZoom).observe(viewport);
    image.addEventListener('dblclick', event => {
        const box = image.getBoundingClientRect();
        const x = (event.clientX - box.left) / box.width;
        const y = (event.clientY - box.top) / box.height;
        zoom = zoom > 1 ? 1 : 2.5;
        updateZoom();
        viewport.scrollLeft = x * image.offsetWidth - viewport.clientWidth / 2;
        viewport.scrollTop = y * image.offsetHeight - viewport.clientHeight / 2;
    });
    let swipe = null;
    const endSwipe = () => {
        swipe = null;
        image.style.translate = '';
    };
    viewport.addEventListener('pointerdown', event => {
        swipe = zoom === 1 && event.isPrimary !== false ? [event.clientX, event.clientY] : null;
    });
    viewport.addEventListener('pointermove', event => {
        if (swipe) image.style.translate = `0 ${Math.max(0, event.clientY - swipe[1])}px`;
    });
    viewport.addEventListener('pointerup', event => {
        if (!swipe) return;
        const down = event.clientY - swipe[1];
        const closes = down > 90 && down > Math.abs(event.clientX - swipe[0]);
        endSwipe();
        if (closes) dialog.close();
    });
    viewport.addEventListener('pointercancel', endSwipe);
    viewport.addEventListener('pointerleave', endSwipe);
    viewport.addEventListener('click', event => {
        if (event.target === viewport) dialog.close();
    });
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

const boardBlossoms = {
    leaves: '🍃🌿🍂', flowers: '🌼🌸🌺', trees: '🌳🍃🌲', hearts: '💗💕❤️', together: '🍻💛🤝',
    happy: '🎈😄✨', disco: '🪩🎶✨', sea: '🐠🐚🫧', stars: '🌟✨🌙'
};

// A short shower of the forum decoration's emojis, seen only on this device.
function scatterBlossoms(board) {
    if (board.querySelector('.boardBloom')) return;
    const emojis = boardBlossoms[board.closest('[data-forum-decor]')?.dataset.forumDecor] || '🌸🌼🍃';
    const list = emojis.match(/\p{Extended_Pictographic}\uFE0F?/gu);
    const saver = window.powerSaver?.level;
    const still = saver === 'saver' || document.body.dataset.shopMotion === 'off' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const layer = document.createElement('div');
    layer.className = 'boardBloom';
    layer.setAttribute('aria-hidden', 'true');
    board.append(layer);
    const count = still || saver === 'eco' ? 8 : 16;
    for (let i = 0; i < count; i++) {
        const item = document.createElement('span');
        item.textContent = list[i % list.length];
        item.style.left = `${(i + Math.random()) * 92 / count}%`;
        if (still) item.style.top = `${15 + Math.random() * 65}%`;
        layer.append(item);
        if (!still) {
            item.animate([
                { transform: 'translateY(-3rem)', opacity: 1 },
                { transform: `translate(${Math.random() * 60 - 30}px, ${board.clientHeight}px) rotate(${Math.random() * 360}deg)`, opacity: 0.2 }
            ], { duration: 1400 + Math.random() * 900, delay: Math.random() * 400, easing: 'ease-in', fill: 'both' });
        }
    }
    setTimeout(() => layer.remove(), still ? 1200 : 2800);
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
        if (button.disabled || !await window.uiConfirm(dialog.dataset.shareConfirm)) return;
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
