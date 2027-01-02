const PostLengthMax = 400;

let boardActions;
let postInput;
let postsDiv;
let imageSelector;
let boardImageUpload;
let boardPresence;
let cleanupBoardKeyboard;
let boardReader;
let boardAutoCloseTimer;
let forumAutoCloseSeconds = 90;
let messageBoardOpen = false;

function isMessageBoardOpen() {
    return messageBoardOpen && divMessageBoard.classList.contains('windowConstant');
}

function resetBoardAutoClose() {
    clearTimeout(boardAutoCloseTimer);
    if (isMessageBoardOpen() && forumAutoCloseSeconds > 0) {
        boardAutoCloseTimer = setTimeout(closeMessageBoard, forumAutoCloseSeconds * 1000);
    }
}

function setForumAutoCloseSeconds(seconds) {
    if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 7200) {
        console.error('Invalid forum auto-close setting');
        return;
    }
    if (seconds === forumAutoCloseSeconds) return;
    forumAutoCloseSeconds = seconds;
    resetBoardAutoClose();
}

function callMessageBoard(){
    getRequest("./mboard/openBoard", displayMessageBoard);
    return;
};

function displayMessageBoard(content){    
    if (boardPresence) boardPresence.close();
    if (cleanupBoardKeyboard) cleanupBoardKeyboard();
    if (boardImageUpload) boardImageUpload.close();
    divMessageBoard.innerHTML = null;
    divMessageBoard.innerHTML = content;
    openWindows(divMessageBoard);
    messageBoardOpen = true;
    divMessageBoard.removeEventListener('pointerdown', resetBoardAutoClose);
    divMessageBoard.addEventListener('pointerdown', resetBoardAutoClose);
    divMessageBoard.removeEventListener('keydown', resetBoardAutoClose);
    divMessageBoard.addEventListener('keydown', resetBoardAutoClose);
    divMessageBoard.removeEventListener('wheel', resetBoardAutoClose);
    divMessageBoard.addEventListener('wheel', resetBoardAutoClose);
    resetBoardAutoClose();
    let closeButtonLeft = document.getElementById("messageBoardCloseButtonLeft");
    closeButtonLeft.addEventListener('click',() =>{
        divMessageBoard.innerHTML = null;
        closeMessageBoard();
    });
    let closeButtonRight = document.getElementById("messageBoardCloseButtonRight");
    closeButtonRight.addEventListener('click',() =>{
        divMessageBoard.innerHTML = null;
        closeMessageBoard();
    });
    mBoardUtilities();
    postsDiv = document.getElementById("messageBoardDivPosts");
    postsDiv.addEventListener("scroll",resetAutoLogout);
};

function closeMessageBoard(){
    messageBoardOpen = false;
    boardReader = null;
    clearTimeout(boardAutoCloseTimer);
    divMessageBoard.removeEventListener('pointerdown', resetBoardAutoClose);
    divMessageBoard.removeEventListener('keydown', resetBoardAutoClose);
    divMessageBoard.removeEventListener('wheel', resetBoardAutoClose);
    boardActions?.close();
    if (boardImageUpload) {
        boardImageUpload.close();
        boardImageUpload = null;
    }
    if (cleanupBoardKeyboard) {
        cleanupBoardKeyboard();
        cleanupBoardKeyboard = null;
    }
    if (boardPresence) {
        boardPresence.close();
        boardPresence = null;
    }
    hideWindows();
    return;
};

function mBoardUtilities(){
    window.onkeydown = null;
    postInput = document.getElementById("postInput");    
    postInput.addEventListener("input",resetAutoLogoutMboard);
    imageSelector = document.getElementById("imageSelector");
    postsDiv = document.getElementById("messageBoardDivPosts");
    setupBoardTools(divMessageBoard, postsDiv, resetAutoLogoutMboard, './mboard/instructions');
    boardReader = createBoardReader(postsDiv);
    boardPresence = setupForumPresence(divMessageBoard, './mboard/presence');
    messageBoardRefreshPosts();
    boardImageUpload = setupBoardImageUpload(divMessageBoard, './mboard/insertImage', () => {
        window.pubSound?.play('postSent');
        boardReader?.toBottom();
        messageBoardRefreshPosts();
    }, messageBoardRefreshPosts);
    cleanupBoardKeyboard = setupBoardComposer(postInput);
    preventAutoCloseOnTyping();
    boardActions = setupBoardActions(divMessageBoard, postsDiv, {
        pin: id => boardPostAction('pinPost', id),
        remove: id => boardPostAction('deletePost', id)
    });
    postInput.maxLength = PostLengthMax;
    window.addEventListener('popstate', function() {
        divMessageBoard.innerHTML = null;
        closeMessageBoard();
      });
};

function preventAutoCloseOnTyping(){
    postInput.addEventListener("keypress", function(event) {        
        window.parent.resetAutoLogout();
    });
}

function resetAutoLogoutMboard(){    
    resetBoardAutoClose();
    resetAutoLogout();
};

// Pin and delete for the action sheet.
async function boardPostAction(action, postid) {
    const response = await fetch(`./mboard/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postid })
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json().catch(() => null);
    if (result?.errorClient) {
        openMessageWindow(result.errorClient);
        throw new Error('The terminal is not allowed to change posts');
    }
    requestDisplayInfoRefresh(1);
    messageBoardRefreshPostsNoScroll();
}

function postSend(){
    if (postInput.value == "" && !boardImageUpload.hasImage()){return;};
    boardPresence.stop();
    let post = postInput.value;
    if(boardImageUpload.hasImage()){
        boardImageUpload.send();
        return;
    }
    let postJSON = JSON.stringify({
        'post': post
    });    
    postInput.value = "";
    resizeBoardComposer(postInput);
    postRequest('./mboard/insertPost', () => {
        window.pubSound?.play('postSent');
        window.parent.messageBoardRefreshPosts();
    }, postJSON);
    boardReader?.toBottom();
    return;    
};

function messageBoardRefreshPosts(){
    const posts = document.getElementById("messageBoardDivPosts");
    if(posts != null){
        refreshBoardPosts(posts, "./mboard/reloadPosts", displayPostsInDiv);
        return;
    }else{        
        return;
    }
};

// Every refresh keeps the reading place; only your own post jumps to the end.
function messageBoardRefreshPostsNoScroll(){
    messageBoardRefreshPosts();
};

function displayPostsInDiv(content){
    content = JSON.parse(content);
    if(document.getElementById("messageBoardDivPosts") != null){
        postsDiv = document.getElementById("messageBoardDivPosts");
        if (boardReader) boardReader.render(content);
        else postsDiv.innerHTML = content;
        window.parent.requestDisplayInfoRefresh(1);    
        return;
    }else{
        return;
    }
};
