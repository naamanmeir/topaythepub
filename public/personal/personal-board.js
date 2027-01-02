'use strict';

let personalBoardPresence;
let personalBoardEvents;
let personalBoardUpload;
let personalBoardKeyboard;
let personalBoardRefreshTimer;
let personalBoardSequence = 0;
let personalBoardLastHtml;
let personalBoardActions;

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
    personalBoardActions?.close();
    personalBoardActions = null;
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

async function personalPostAction(action, postid) {
    await api(`board/${action}`, { method: 'POST', body: JSON.stringify({ postid }) });
    window.requestDisplayInfoRefresh?.();
    await refreshPersonalBoard();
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
        personalBoardActions = setupBoardActions(board, posts, {
            pin: id => personalPostAction('pinPost', id),
            remove: id => personalPostAction('deletePost', id),
            shareUrl: '/personal/api/board-share'
        });
        await refreshPersonalBoard(true);
        personalBoardRefreshTimer = setInterval(() => { if (!document.hidden) refreshPersonalBoard(); }, 5000);
    } catch (error) {
        console.error('Unable to open personal forum:', error);
        closePersonalBoard();
        showNotice(t('boardError'));
    }
}

async function postSend() {
    const board = $('divMessageBoard');
    const input = board.querySelector('#postInput');
    if (!input.value.trim() && !personalBoardUpload.hasImage()) return;
    personalBoardPresence.stop();
    if (personalBoardUpload.hasImage()) {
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
