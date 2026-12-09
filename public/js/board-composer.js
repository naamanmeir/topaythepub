function resizeBoardComposer(input) {
    input.style.height = 'auto';
    const style = window.getComputedStyle(input);
    const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    input.style.height = `${input.scrollHeight + border}px`;
}

function setupBoardKeyboardViewport(input) {
    const viewport = window.visualViewport;
    if (!viewport || !window.matchMedia('(pointer: coarse)').matches) return () => {};
    const board = input.closest('.messageBoardWindow, .remoteMboardPage');
    if (!board) return () => {};
    const container = board.classList.contains('remoteMboardPage') ? document.body : board;
    const send = board.querySelector('#mboardSend');
    let initialHeight;
    let keyboardWasOpen = false;

    function reset() {
        container.classList.remove('boardKeyboardOpen');
        container.style.removeProperty('--board-viewport-height');
        container.style.removeProperty('--board-viewport-top');
    }

    function update() {
        if (viewport.scale !== 1 || !Number.isFinite(viewport.height) || viewport.height <= 0) {
            reset();
            return;
        }
        if (viewport.height < initialHeight - 1) {
            keyboardWasOpen = true;
        } else if (keyboardWasOpen) {
            reset();
            return;
        }
        container.style.setProperty('--board-viewport-height', `${viewport.height}px`);
        container.style.setProperty('--board-viewport-top', `${Math.max(0, viewport.offsetTop)}px`);
        container.classList.add('boardKeyboardOpen');
    }

    function blur() {
        viewport.removeEventListener('resize', update);
        viewport.removeEventListener('scroll', update);
        reset();
    }

    function focus() {
        initialHeight = viewport.height;
        keyboardWasOpen = false;
        viewport.addEventListener('resize', update);
        viewport.addEventListener('scroll', update);
        update();
    }

    function keepFocusOnSend(event) {
        if (event.pointerType === 'touch' && document.activeElement === input) {
            event.preventDefault();
        }
    }

    input.addEventListener('focus', focus);
    input.addEventListener('blur', blur);
    if (send) send.addEventListener('pointerdown', keepFocusOnSend);
    window.addEventListener('pagehide', blur);
    return () => {
        blur();
        input.removeEventListener('focus', focus);
        input.removeEventListener('blur', blur);
        if (send) send.removeEventListener('pointerdown', keepFocusOnSend);
        window.removeEventListener('pagehide', blur);
    };
}

function setupBoardComposer(input) {
    resizeBoardComposer(input);
    const cleanupKeyboardViewport = setupBoardKeyboardViewport(input);
    input.addEventListener('input', () => resizeBoardComposer(input));
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing &&
            !event.ctrlKey && !event.altKey && !event.metaKey &&
            !window.matchMedia('(pointer: coarse)').matches) {
            event.preventDefault();
            document.getElementById('mboardSend').click();
        }
    });
    if (typeof ResizeObserver !== 'undefined') {
        let width = input.clientWidth;
        const observer = new ResizeObserver(() => {
            if (!input.isConnected) {
                observer.disconnect();
            } else if (input.clientWidth !== width) {
                width = input.clientWidth;
                resizeBoardComposer(input);
            }
        });
        observer.observe(input);
    }
    return cleanupKeyboardViewport;
}
