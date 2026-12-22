const PostLengthMax = 400;
const pressTimerTime = 700;
const pressTimerDelete = 1000;
const pressTimerPost = 600;
const pressTimerPin = 600;

let postInput;
let postsDiv;
let imageSelector;
let boardImageUpload;
let boardPresence;
let cleanupBoardKeyboard;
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
    postsDiv.scrollTop = postsDiv.scrollHeight;
    setTimeout(() => {
        postsDiv.scrollTop = postsDiv.scrollHeight;
        postsDiv.style = "scroll-behavior: auto";
    }, 500);
};

function closeMessageBoard(){
    messageBoardOpen = false;
    clearTimeout(boardAutoCloseTimer);
    divMessageBoard.removeEventListener('pointerdown', resetBoardAutoClose);
    divMessageBoard.removeEventListener('keydown', resetBoardAutoClose);
    divMessageBoard.removeEventListener('wheel', resetBoardAutoClose);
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
    boardPresence = setupForumPresence(divMessageBoard, './mboard/presence');
    messageBoardRefreshPosts();
    boardImageUpload = setupBoardImageUpload(divMessageBoard, './mboard/insertImage', () => {
        window.pubSound?.play('postSent');
        messageBoardRefreshPosts();
    }, messageBoardRefreshPostsNoScroll);
    cleanupBoardKeyboard = setupBoardComposer(postInput);
    preventAutoCloseOnTyping();
    postsDiv.addEventListener('touchstart', (e) => {postContextMenu(e)});
    postsDiv.addEventListener('mousedown', (e) => {postContextMenu(e)});
    postInput.maxLength = PostLengthMax;
    window.addEventListener('popstate', function() {
        divMessageBoard.innerHTML = null;
        closeMessageBoard();
      });
};

function postContextMenu(e){
    let target;
    let postid;
    let postdiv;
    let imgSrc;
    let menu;

    if (e.target.closest('#contextMenu')) return;
    if(document.getElementById("contextMenu")){
        document.getElementById("contextMenu").remove();
    };

    postsDiv.addEventListener('touchend',()=>{        
        clearTimeout(pressTimer);
        return;
    });
    
    postsDiv.addEventListener('mouseup',()=>{        
        clearTimeout(pressTimer);
        return;
    });

    let pressTimer = setTimeout(function(){
        let mode = 1;
        const postElement = e.target.closest('.postDisplay');
        if(postElement && postElement.id.startsWith("post")){
            target = postElement.id;
            if(postElement.id.substring(4).startsWith("Img")){
                postid = postElement.id.substring(7);
                imgSrc = postElement.getElementsByTagName('img')[0].src;
                mode = 2;
            }else{                
                postid = postElement.id.substring(4);
                postdiv = postElement.id;
            }
            target = document.getElementById(target);
            if(!document.getElementById("contextMenu")){
                menu = document.createElement("div");
                menu.setAttribute('id','contextMenu');
                menu.setAttribute('class','contextMenu');
                menu.innerHTML = ''
                if(mode!=2){
                    menu.innerHTML += `<div class="cmenuItems" id="cmenuPin"></div>`;
                    menu.innerHTML += `<div class="cmenuItems" id="cmenuCopy"></div>`;
                };
                if(mode==2){
                    menu.innerHTML += `<div class="cmenuItems" id="cmenuImgFull"></div>`;
                };
                menu.innerHTML += `<div class="cmenuItems" id="cmenuErase"></div>`;                
                target.appendChild(menu);
                if (mode == 2 && !postElement.classList.contains('systemPost')) {
                    addBoardShareAction(menu, divMessageBoard, postid, imgSrc);
                }
                const cmenuErase = menu.querySelector("#cmenuErase");
                if(mode!=2){
                    var cmenuCopy = menu.querySelector("#cmenuCopy");
                    var cmenuPin = menu.querySelector("#cmenuPin");
                }
                const cmenuImgFull = menu.querySelector("#cmenuImgFull");
                cmenuErase.style.backgroundImage="url(./img/ui/cmenu_erase.png)";
                if(mode!=2){                
                    cmenuCopy.style.backgroundImage="url(./img/ui/cmenu_copy.png)";
                    cmenuPin.style.backgroundImage="url(./img/ui/cmenu_pin.png)";
                };
                if(mode==2){
                    cmenuImgFull.style.backgroundImage="url(./img/ui/cmenu_resize.png)";
                };
                cmenuErase.addEventListener('touchstart',()=>{
                    postDelete(postid)
                });
                cmenuErase.addEventListener('mousedown',()=>{
                    postDelete(postid)
                });
                if(mode!=2){
                    cmenuCopy.addEventListener('touchstart',()=>{
                        postCopy(postdiv)
                    });
                    cmenuPin.addEventListener('touchstart',()=>{
                        postPin(postid)
                    });
                    cmenuCopy.addEventListener('mousedown',()=>{
                        postCopy(postdiv)
                    });
                    cmenuPin.addEventListener('mousedown',()=>{
                        postPin(postid)
                    });
                };
                if(mode==2){
                    cmenuImgFull.addEventListener('touchstart',()=>{
                        postImgFull(imgSrc)
                    });
                    cmenuImgFull.addEventListener('mousedown',()=>{
                        postImgFull(imgSrc)
                    });
                }
                document.getElementById("contextMenu").scrollIntoView(
                    { behavior: "smooth", block: "start", inline: "center" }
                );
            }else{
                document.getElementById("contextMenu").remove();
            };
        };
    },pressTimerTime);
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

function postDelete(postid){   
    
    let panel = document.getElementById("contextMenu");
    let preColor = panel.style.backgroundColor;
    panel.style.transition =  "all 3s";
    panel.style.backgroundColor = "red";

    postsDiv.addEventListener('mouseup',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });

    postsDiv.addEventListener('touchend',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });
    
    let pressTimer = setTimeout(function(){
        postid = JSON.stringify({'postid':postid});
        postRequest('./mboard/deletePost', window.parent.messageBoardRefreshPostsNoScroll, postid);
        return;
    },pressTimerDelete);
};

function postCopy(postdiv){
    let panel = document.getElementById("contextMenu");
    let preColor = panel.style.backgroundColor;
    panel.style.transition =  "all 0.4s";
    panel.style.backgroundColor = "green";

    postsDiv.addEventListener('mouseup',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });

    postsDiv.addEventListener('touchend',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });
    
    let pressTimer = setTimeout(function(){        
        let contentDiv = document.getElementById(postdiv);
        let content = contentDiv.getElementsByTagName("p")[0].innerHTML;
        let tempInput = document.createElement("input");
        tempInput.id = 'tempInput';
        tempInput.style.height = 0;
        document.body.appendChild(tempInput);
        tempInput.value = content;
        tempInput.select();        
        navigator.clipboard.writeText(tempInput.value);
        document.body.removeChild(tempInput);
        document.getElementById("contextMenu").remove();
        return;
    },pressTimerPost);
};

function postPin(postid){
    let panel = document.getElementById("contextMenu");
    let preColor = panel.style.backgroundColor;
    panel.style.transition =  "all 0.2s";
    panel.style.backgroundColor = "yellow";

    postsDiv.addEventListener('mouseup',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });

    postsDiv.addEventListener('touchend',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });
    
    let pressTimer = setTimeout(function(){        
        postid = JSON.stringify({'postid':postid});        
        postRequest('./mboard/pinPost', window.parent.afterPostPind, postid);
        return;
    },pressTimerPin);
};

function afterPostPind(content){
    window.parent.requestDisplayInfoRefresh(1);
    messageBoardRefreshPostsNoScroll();
};

function postImgFull(imgSrc){
    let panel = document.getElementById("contextMenu");
    let preColor = panel.style.backgroundColor;
    panel.style.transition =  "all 0.2s";
    panel.style.backgroundColor = "blue";

    postsDiv.addEventListener('mouseup',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });

    postsDiv.addEventListener('touchend',()=>{        
        clearTimeout(pressTimer);
        panel.style.backgroundColor = preColor;
        return;
    });
    
    let pressTimer = setTimeout(function(){
        // let imageWindow = document.createElement('div');
        // let image = document.createElement('img');
        // image.src = imgSrc;
        panel.remove();
        openBoardImage(divMessageBoard, imgSrc);
        return;
    },pressTimerPin);
};

function postSend(){
    if (postInput.value == "" && imageSelector.files[0]==null){return;};
    boardPresence.stop();
    let post = postInput.value;
    if(imageSelector.files[0]!=null){        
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
    scrollPosts();
    return;    
};

function messageBoardRefreshPosts(){
    const posts = document.getElementById("messageBoardDivPosts");
    if(posts != null){
        refreshBoardPosts(posts, "./mboard/reloadPosts", displayPostsInDiv);
        scrollPosts();
        return;
    }else{        
        return;
    }
};

function messageBoardRefreshPostsNoScroll(){
    const posts = document.getElementById("messageBoardDivPosts");
    if(posts != null){
        refreshBoardPosts(posts, "./mboard/reloadPosts", displayPostsInDivNoScroll);
        return;
    }else{        
        return;
    }
};

function displayPostsInDiv(content){
    content = JSON.parse(content);
    if(document.getElementById("messageBoardDivPosts") != null){
        postsDiv = document.getElementById("messageBoardDivPosts");
        postsDiv.innerHTML = content;
        scrollPosts();
        window.parent.requestDisplayInfoRefresh(1);    
        return;
    }else{
        return;
    }
};

function displayPostsInDivNoScroll(content){
    content = JSON.parse(content);
    if(document.getElementById("messageBoardDivPosts") != null){
        postsDiv = document.getElementById("messageBoardDivPosts");
        postsDiv.innerHTML = content;        
        window.parent.requestDisplayInfoRefresh(1);    
        return;
    }else{
        return;
    }
};

function scrollPosts(){
    postsDiv.scrollHeight;postsDiv.style = "scroll-behavior: smooth";
    setTimeout(() => {postsDiv.scrollTop = postsDiv.scrollHeight;},250);    
    setTimeout(() => {postsDiv.scrollTop = postsDiv.scrollHeight;postsDiv.style = "scroll-behavior: auto";}, 500);
};
