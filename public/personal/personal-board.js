'use strict';

let personalBoardPresence;
let personalBoardEvents;
let personalBoardUpload;
let personalBoardKeyboard;
let personalBoardRefreshTimer;
let personalBoardSequence = 0;
let personalBoardLastHtml;

function closePersonalBoard() {
    clearInterval(personalBoardRefreshTimer);
    if (personalBoardPresence) personalBoardPresence.close();
    if (personalBoardEvents) personalBoardEvents.close();
    if (personalBoardUpload) personalBoardUpload.close();
    if (personalBoardKeyboard) personalBoardKeyboard();
    personalBoardPresence = null;
    personalBoardEvents = null;
    personalBoardUpload = null;
    personalBoardKeyboard = null;
    setBoardEventsConnected(false);
    personalBoardSequence++;
    personalBoardLastHtml = null;
    $('divMessageBoard').replaceChildren();
    $('divMessageBoard').hidden = true;
}

async function refreshPersonalBoard(scroll = false) {
    const board = $('divMessageBoard');
    const posts = board.querySelector('#messageBoardDivPosts');
    if (!posts || document.hidden) return;
    const sequence = ++personalBoardSequence;
    try {
        const html = await api('board/reloadPosts');
        if (!posts.isConnected || sequence !== personalBoardSequence) return;
        if (html === personalBoardLastHtml) return;
        personalBoardLastHtml = html;
        const nearBottom = posts.scrollHeight - posts.scrollTop - posts.clientHeight < 60;
        posts.innerHTML = html;
        posts.querySelectorAll('img[src^="/img/"]').forEach(image => {
            image.src = '/personal/api/board-images/' + image.getAttribute('src').slice('/img/'.length);
        });
        posts.querySelectorAll('.postDisplay:not([id^="postImg"])').forEach(post => {
            post.tabIndex = 0;
        });
        board.querySelector('#personalBoardStatus').textContent = '';
        if (scroll || nearBottom) posts.scrollTop = posts.scrollHeight;
    } catch (error) {
        console.error('Unable to refresh personal forum:', error);
        if (error.status === 401 || error.message === 'personal_blocked') {
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
            return;
        }
        if (posts.isConnected) board.querySelector('#personalBoardStatus').textContent = t('boardError');
    }
}

function showPersonalPostActions(board, post) {
    board.querySelector('#contextMenu')?.remove();
    const imagePost = post.id.startsWith('postImg');
    const id = Number(post.id.slice(imagePost ? 7 : 4));
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const menu = document.createElement('div');
    menu.id = 'contextMenu';
    menu.className = 'contextMenu';
    menu.setAttribute('aria-label', t('boardActions'));
    const action = (label, icon, handler) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cmenuItems';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.style.backgroundImage = `url('/personal/board-icon/${icon}')`;
        button.onclick = async event => {
            event.stopPropagation();
            try { await handler(); } catch (error) {
                console.error('Forum action failed:', error);
                board.querySelector('#personalBoardStatus').textContent = t('boardError');
            }
        };
        menu.append(button);
    };
    if (!imagePost) {
        action(t('boardPin'), 'pin', async () => {
            await api('board/pinPost', { method: 'POST', body: JSON.stringify({ postid: String(id) }) });
            await refreshPersonalBoard();
        });
        action(t('boardCopy'), 'copy', async () => {
            await navigator.clipboard.writeText(post.querySelector('p').textContent);
            menu.remove();
        });
    } else {
        action(t('boardOpenImage'), 'resize', async () => {
            openBoardImage(board, post.querySelector('img').src);
        });
    }
    action(t('boardDelete'), 'erase', async () => {
        if (!window.confirm(t('boardDeleteConfirm'))) return;
        await api('board/deletePost', { method: 'POST', body: JSON.stringify({ postid: String(id) }) });
        await refreshPersonalBoard();
    });
    if (imagePost && !post.classList.contains('systemPost')) {
        addBoardShareAction(menu, board, id, post.querySelector('img').src, '/personal/api/board-share');
    }
    post.append(menu);
}

async function openPersonalBoard() {
    const board = $('divMessageBoard');
    try {
        const response = await fetch(`/personal/api/board/openBoard?lang=${language}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Forum request failed (${response.status})`);
        const html = await response.text();
        closePersonalBoard();
        board.innerHTML = html;
        board.hidden = false;
        const status = document.createElement('p');
        status.id = 'personalBoardStatus';
        status.setAttribute('role', 'status');
        board.append(status);
        board.querySelector('#messageBoardCloseButtonLeft').onclick = closePersonalBoard;
        board.querySelector('#messageBoardCloseButtonRight').onclick = closePersonalBoard;
        const posts = board.querySelector('#messageBoardDivPosts');
        board.querySelector('#postInput').maxLength = 400;
        setupBoardTools(board, posts, null, '/personal/api/board/instructions');
        personalBoardUpload = setupBoardImageUpload(board, '/personal/api/board/insertImage',
            () => {
                window.pubSound?.play('postSent');
                refreshPersonalBoard(true);
            }, () => refreshPersonalBoard());
        personalBoardKeyboard = setupBoardComposer(board.querySelector('#postInput'));
        personalBoardPresence = setupForumPresence(board, '/personal/api/board/presence');
        personalBoardEvents = new EventSource('/personal/api/board/presence');
        personalBoardEvents.onopen = () => setBoardEventsConnected(true);
        personalBoardEvents.onmessage = event => setForumPresenceState(event.data);
        personalBoardEvents.onerror = () => setBoardEventsConnected(false);
        let holdTimer;
        posts.addEventListener('pointerdown', event => {
            if (event.target.closest('#contextMenu')) return;
            const post = event.target.closest('.postDisplay');
            if (post) holdTimer = setTimeout(() => showPersonalPostActions(board, post), 700);
        });
        for (const event of ['pointerup', 'pointercancel', 'pointermove']) {
            posts.addEventListener(event, () => clearTimeout(holdTimer));
        }
        posts.addEventListener('contextmenu', event => {
            const post = event.target.closest('.postDisplay');
            if (!post) return;
            event.preventDefault();
            showPersonalPostActions(board, post);
        });
        posts.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.target.classList.contains('postDisplayImg')) return;
            const post = event.target.closest('.postDisplay');
            if (!post || event.target.closest('#contextMenu')) return;
            event.preventDefault();
            showPersonalPostActions(board, post);
            post.querySelector('#contextMenu button')?.focus();
        });
        await refreshPersonalBoard(true);
        personalBoardRefreshTimer = setInterval(() => refreshPersonalBoard(), 5000);
    } catch (error) {
        console.error('Unable to open personal forum:', error);
        closePersonalBoard();
        showNotice(t('boardError'));
    }
}

async function postSend() {
    const board = $('divMessageBoard');
    const input = board.querySelector('#postInput');
    const selector = board.querySelector('#imageSelector');
    if (!input.value.trim() && !selector.files[0]) return;
    personalBoardPresence.stop();
    if (selector.files[0]) {
        personalBoardUpload.send();
        return;
    }
    const send = board.querySelector('#mboardSend');
    send.disabled = true;
    try {
        await api('board/insertPost', { method: 'POST', body: JSON.stringify({ post: input.value }) });
        window.pubSound?.play('postSent');
        input.value = '';
        resizeBoardComposer(input);
        await refreshPersonalBoard(true);
    } catch (error) {
        console.error('Unable to send personal forum post:', error);
        if (error.status === 401 || error.message === 'personal_blocked') {
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
        } else {
            board.querySelector('#personalBoardStatus').textContent = t(error.message === 'staff_only' ? 'boardStaffOnly' : 'boardSendError');
        }
    } finally {
        send.disabled = false;
    }
}

$('openMessageBoard').onclick = openPersonalBoard;
window.addEventListener('personal-session-ended', closePersonalBoard);
window.addEventListener('personal-board-refresh', event => refreshPersonalBoard(event.detail));
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('divMessageBoard').hidden &&
        !$('divMessageBoard').querySelector('dialog[open]')) closePersonalBoard();
});
