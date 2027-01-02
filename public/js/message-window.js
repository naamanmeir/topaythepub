let messageWindow;
let messageCloseTimer;

function openMessageWindow(message, className, options) {
    options = options || {};
    clearTimeout(messageCloseTimer);
    if (messageWindow) messageWindow.remove();
    const windowElement = document.createElement('div');
    messageWindow = windowElement;
    windowElement.className = 'messageWindow';
    windowElement.setAttribute('role', 'alert');
    windowElement.messageOnClose = options.onClose;
    const text = document.createElement(options.card ? 'div' : 'p');
    if (options.card) {
        windowElement.classList.add('card');
        const openedAt = Date.now();
        // The second tap of a double tap must not dismiss the card it just opened.
        windowElement.onclick = () => { if (Date.now() - openedAt > 500) closeMessageWindow(); };
    }
    text.className = className || '';
    if (options.text) {
        text.textContent = message;
        text.classList.add('plain');
    } else {
        text.innerHTML = message;
    }
    windowElement.appendChild(text);
    if (options.audio) {
        const play = document.createElement('button');
        play.type = 'button';
        play.className = 'messageWindowAudio';
        play.textContent = options.audio.label;
        const status = document.createElement('span');
        status.setAttribute('role', 'status');
        play.onclick = () => {
            status.textContent = '';
            if (!options.audio.play(() => { status.textContent = options.audio.errorText; })) {
                status.textContent = options.audio.mutedText;
            }
        };
        windowElement.appendChild(play);
        windowElement.appendChild(status);
    }
    if (options.sticky) {
        windowElement.classList.add('sticky');
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'messageWindowClose';
        const closeLabel = options.closeText || (typeof messageUi !== 'undefined' && messageUi && messageUi.close) || 'Close';
        close.textContent = '✕';
        close.setAttribute('aria-label', closeLabel);
        close.title = closeLabel;
        close.onclick = async () => {
            if (options.onDismiss) {
                close.disabled = true;
                try {
                    if (await options.onDismiss() === false) return;
                } catch (error) {
                    console.error('Unable to dismiss message:', error);
                    return;
                } finally {
                    close.disabled = false;
                }
            }
            if (messageWindow === windowElement) closeMessageWindow();
        };
        windowElement.appendChild(close);
        // Messages from the managers are a small card over a full-screen backdrop; tapping outside closes it.
        if (className === 'serverMessage') {
            windowElement.classList.add('manager');
            const openedAt = Date.now();
            windowElement.onclick = event => {
                // A tap already under way when the message arrives must not dismiss it.
                if (event.target === windowElement && !close.disabled && Date.now() - openedAt > 500) close.onclick();
            };
        }
        document.body.appendChild(windowElement);
        close.focus();
    } else {
        document.body.appendChild(windowElement);
        messageCloseTimer = setTimeout(closeMessageWindow, options.duration || 3000);
    }
}

function closeMessageWindow() {
    clearTimeout(messageCloseTimer);
    const closing = messageWindow;
    if (!closing) return;
    closing.style.transition = 'opacity 0.5s ease';
    closing.style.opacity = '0';
    setTimeout(() => {
        closing.remove();
        if (messageWindow === closing) {
            messageWindow = undefined;
            closing.messageOnClose?.();
        }
    }, 600);
}
