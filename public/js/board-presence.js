let boardEventsConnected = false;
let boardPresenceUpdateEvents;
let latestForumPresence;
let forumSequenceId;
let forumSequence = 0;

function setBoardEventsConnected(connected) {
    boardEventsConnected = connected;
    if (!connected) latestForumPresence = undefined;
    if (boardPresenceUpdateEvents) boardPresenceUpdateEvents(latestForumPresence);
}

function setForumPresenceState(data) {
    latestForumPresence = data;
    if (boardPresenceUpdateEvents) boardPresenceUpdateEvents(data);
}

function setupForumPresence(board, url) {
    const input = board.querySelector('#postInput');
    const indicator = board.querySelector('.boardPresence');
    const defaultPlaceholder = input.placeholder;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let id;
    let lastInput = 0;
    let active = false;
    let renewTimer;
    let idleTimer;
    let closed = false;
    let state = null;
    let animationTimer;
    let renderedMessages;
    let messages = [];
    let currentMessage;
    let position = 0;

    function animate() {
        const characters = Array.from(currentMessage);
        if (position < characters.length) {
            input.placeholder = characters.slice(0, ++position).join('');
            animationTimer = setTimeout(animate, 90 + Math.random() * 110);
        } else {
            animationTimer = setTimeout(() => {
                currentMessage = messages[(messages.indexOf(currentMessage) + 1) % messages.length];
                position = 0;
                animate();
            }, 1200);
        }
    }

    function render() {
        const parts = [];
        if (state?.others === 1) parts.push(indicator.dataset.one);
        else if (state?.others > 1) parts.push(indicator.dataset.many.replace('{count}', state.others));
        if (state?.chatbot) parts.push(indicator.dataset.chatbot);
        if (state?.painter) parts.push(state.painterMode === 2 ? indicator.dataset.painting : indicator.dataset.painter);
        const key = JSON.stringify(parts);
        if (key === renderedMessages) return;
        renderedMessages = key;
        indicator.textContent = parts.join(' · ');
        messages = parts;
        if (!parts.length) {
            clearTimeout(animationTimer);
            currentMessage = undefined;
            input.placeholder = defaultPlaceholder;
            return;
        }
        if (reducedMotion) {
            input.placeholder = parts.join(' · ');
            return;
        }
        if (parts.includes(currentMessage)) return;
        clearTimeout(animationTimer);
        currentMessage = parts[0];
        position = 0;
        animate();
    }

    async function send(typing) {
        if (!id || closed) return;
        const requestId = id;
        try {
            const response = await fetch(`${url}/typing`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: id, typing, sequence: forumSequence++ })
            });
            if (!response.ok) throw new Error(`Forum typing update failed (${response.status})`);
        } catch (error) {
            if (!closed && requestId === id) {
                console.warn('Unable to update forum typing status', error);
            }
        }
    }

    function stop() {
        clearTimeout(idleTimer);
        clearInterval(renewTimer);
        if (active) {
            active = false;
            send(false);
        }
    }

    function onInput() {
        if (!input.value) return stop();
        lastInput = Date.now();
        clearTimeout(idleTimer);
        idleTimer = setTimeout(stop, 3000);
        if (!active) {
            active = true;
            send(true);
            renewTimer = setInterval(() => send(true), 5000);
        }
    }
    input.addEventListener('input', onInput);
    input.addEventListener('blur', stop);
    window.addEventListener('pagehide', stop);
    function receive(data) {
        if (!boardEventsConnected || !data) {
            id = null;
            state = null;
            render();
            return;
        }
        try {
            const next = JSON.parse(data);
            if (typeof next.id !== 'string' || !Number.isSafeInteger(next.others) ||
                typeof next.chatbot !== 'boolean' || typeof next.painter !== 'boolean' ||
                (next.painter ? ![1, 2].includes(next.painterMode) : next.painterMode !== null)) {
                throw new Error('Invalid forum presence state');
            }
            const reconnected = id !== next.id;
            if (forumSequenceId !== next.id) {
                forumSequenceId = next.id;
                forumSequence = 0;
            }
            id = next.id;
            state = next;
            if (reconnected) {
                if (active && Date.now() - lastInput < 3000) send(true);
            }
            render();
        } catch (error) {
            console.warn('Unable to read forum presence', error);
            id = null;
            state = null;
            render();
        }
    }
    boardPresenceUpdateEvents = receive;
    receive(latestForumPresence);

    return {
        stop,
        close() {
            stop();
            closed = true;
            clearTimeout(animationTimer);
            input.placeholder = defaultPlaceholder;
            if (boardPresenceUpdateEvents === receive) boardPresenceUpdateEvents = null;
            input.removeEventListener('input', onInput);
            input.removeEventListener('blur', stop);
            window.removeEventListener('pagehide', stop);
        }
    };
}
