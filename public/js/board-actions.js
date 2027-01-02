// Long-press (or right-click / Enter) on a forum message opens an action sheet.
// `handlers` does the server work: pin(id), remove(id) and an optional shareUrl.
function setupBoardActions(board, posts, handlers) {
    const labels = board.querySelector('.boardActionLabels').dataset;
    const holdMs = 450;
    let timer;
    let pressed;
    let start;
    let held = false;
    let sheet;
    let toastTimer;

    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };

    function release() {
        clearTimeout(timer);
        pressed?.classList.remove('postPressing');
        pressed = null;
    }

    function toast(text, failed) {
        board.querySelector('.boardToast')?.remove();
        const note = element('div', failed ? 'boardToast is-error' : 'boardToast', text);
        note.setAttribute('role', 'status');
        board.appendChild(note);
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => note.remove(), 2200);
    }

    function close() {
        release();
        sheet?.close();
        sheet?.remove();
        sheet = null;
    }

    async function copy(text) {
        if (navigator.clipboard) return navigator.clipboard.writeText(text);
        // Plain-http kiosks have no clipboard API.
        const field = element('textarea', 'boardCopyField');
        field.value = text;
        sheet.appendChild(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('Copy was refused');
    }

    async function run(task, done) {
        try {
            await task();
            close();
            toast(done);
        } catch (error) {
            console.error('Forum action failed:', error);
            close();
            toast(labels.error, true);
        }
    }

    function open(post) {
        const image = post.id.startsWith('postImg');
        const id = post.id.slice(image ? 7 : 4);
        if (!post.id.startsWith('post') || !/^[1-9]\d*$/.test(id)) return;
        release();
        close();
        sheet = element('dialog', 'boardActionSheet');
        sheet.setAttribute('aria-label', labels.title);
        const panel = element('div', 'boardActionPanel');
        const grip = element('div', 'boardActionGrip');
        const actions = element('div', 'boardActionList');
        const src = image ? post.querySelector('img').src : '';
        const quote = image ? element('img', 'boardActionQuote')
            : element('p', 'boardActionQuote', post.querySelector('p').textContent);
        if (image) {
            quote.src = src;
            quote.alt = '';
        } else {
            quote.setAttribute('dir', 'auto');
        }
        const action = (icon, text, className, handler) => {
            const button = element('button', className);
            button.type = 'button';
            const mark = element('span', 'boardActionIcon', icon);
            mark.setAttribute('aria-hidden', 'true');
            const label = element('span', '', text);
            button.append(mark, label);
            button.addEventListener('click', () => handler(button, label));
            actions.appendChild(button);
        };

        if (image) {
            action('🔍', labels.open, 'boardAction', () => {
                close();
                openBoardImage(board, src);
            });
        } else {
            const text = post.querySelector('p').textContent;
            action('📋', labels.copy, 'boardAction', () => run(() => copy(text), labels.copied));
            const pinned = post.classList.contains('postPind');
            action('📌', pinned ? labels.unpin : labels.pin, 'boardAction',
                () => run(async () => {
                    await handlers.pin(id);
                    post.classList.toggle('postPind', !pinned);
                }, pinned ? labels.unpinned : labels.pinned));
        }
        if (image && !post.classList.contains('systemPost')) {
            addBoardShareAction(actions, board, id, src, handlers.shareUrl);
            actions.lastElementChild.addEventListener('click', close);
        }
        // Deleting takes a second tap on the same button.
        let disarm;
        action('🗑️', labels.delete, 'boardAction is-danger', (button, label) => {
            if (!button.classList.contains('is-armed')) {
                button.classList.add('is-armed');
                label.textContent = labels.confirm;
                disarm = setTimeout(() => {
                    button.classList.remove('is-armed');
                    label.textContent = labels.delete;
                }, 4000);
                return;
            }
            clearTimeout(disarm);
            button.disabled = true;
            run(() => handlers.remove(id), labels.deleted);
        });
        const cancel = element('button', 'boardActionCancel', labels.close);
        cancel.type = 'button';
        cancel.addEventListener('click', close);
        panel.append(grip, quote, actions, cancel);
        sheet.appendChild(panel);

        // The finger that opened the sheet must not also press something in it.
        let startedInside = false;
        let dragFrom = null;
        sheet.addEventListener('pointerdown', event => {
            startedInside = true;
            dragFrom = event.clientY;
        });
        sheet.addEventListener('pointerup', event => {
            if (dragFrom !== null && event.clientY - dragFrom > 70) close();
            dragFrom = null;
        });
        sheet.addEventListener('click', event => {
            if (event.detail && !startedInside) {
                event.preventDefault();
                event.stopPropagation();
            } else if (event.target === sheet) {
                close();
            }
        }, true);
        sheet.addEventListener('contextmenu', event => event.preventDefault());
        sheet.addEventListener('cancel', event => {
            event.preventDefault();
            event.stopPropagation();
            close();
        });
        board.appendChild(sheet);
        sheet.showModal();
    }

    const postOf = event => event.target.closest('.postDisplay');
    posts.addEventListener('pointerdown', event => {
        held = false;
        release();
        const post = postOf(event);
        if (!post || event.button || event.isPrimary === false) return;
        pressed = post;
        start = [event.clientX, event.clientY];
        post.classList.add('postPressing');
        timer = setTimeout(() => {
            held = true;
            navigator.vibrate?.(15);
            open(post);
        }, holdMs);
    });
    posts.addEventListener('pointermove', event => {
        if (pressed && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 10) release();
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'scroll']) {
        posts.addEventListener(type, release);
    }
    // A long press on an image must not open the viewer too.
    posts.addEventListener('click', event => {
        if (!held) return;
        held = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    posts.addEventListener('contextmenu', event => {
        const post = postOf(event);
        if (!post) return;
        event.preventDefault();
        if (!sheet) open(post);
    });
    posts.addEventListener('keydown', event => {
        const post = postOf(event);
        if (event.key !== 'Enter' || !post || event.target.closest('.postDisplayImg')) return;
        event.preventDefault();
        open(post);
    });

    return { open, close };
}
