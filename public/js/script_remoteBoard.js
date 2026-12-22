const PostLengthMax = 400;
const pressTimerTime = 700;
const pressTimerDelete = 1000;
const pressTimerPost = 500;
const pressTimerPin = 500;

window.addEventListener('load', loadUtiliti, true);
function loadUtiliti() {
    imageSelector = document.getElementById("imageSelector");

    messageBoardRefreshPosts();
    mBoardUtilities();
    connectEventSource();
    scrollPosts();
};

let postInput; 
let postsDiv;
let imageSelector;
let boardImageUpload;
let boardPresence;

function callMessageBoard(){
    getRequest("./openBoard", displayMessageBoard);
    return;
};

function closeMessageBoard(){
    hideWindows();
    return;
};

function mBoardUtilities(){
    postsDiv = document.getElementById("divPosts");
    setupBoardTools(document.querySelector(".remoteMboardPage"), postsDiv);
    postsDiv.addEventListener('touchstart', (e) => {postContextMenu(e)});
    postsDiv.addEventListener('mousedown', (e) => {postContextMenu(e)});
    postInput = document.getElementById("postInput");
    boardPresence = setupForumPresence(document.querySelector(".remoteMboardPage"), './presence');
    boardImageUpload = setupBoardImageUpload(document.querySelector(".remoteMboardPage"), './insertImage', () => {
        window.pubSound?.play('postSent');
        messageBoardRefreshPosts();
    }, messageBoardRefreshPostsNoScroll);
    postInput.maxLength = PostLengthMax;
    setupBoardComposer(postInput);
    scrollPosts();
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
                    addBoardShareAction(menu, document.querySelector(".remoteMboardPage"), postid, imgSrc);
                }
                const cmenuErase = menu.querySelector("#cmenuErase");
                if(mode!=2){
                    var cmenuCopy = menu.querySelector("#cmenuCopy");
                    var cmenuPin = menu.querySelector("#cmenuPin");
                }
                const cmenuImgFull = menu.querySelector("#cmenuImgFull");
                cmenuErase.style.backgroundImage="url(../img/ui/cmenu_erase.png)";
                if(mode!=2){                
                    cmenuCopy.style.backgroundImage="url(../img/ui/cmenu_copy.png)";
                    cmenuPin.style.backgroundImage="url(../img/ui/cmenu_pin.png)";
                };
                if(mode==2){
                    cmenuImgFull.style.backgroundImage="url(../img/ui/cmenu_resize.png)";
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

function resetAutoLogoutMboard(){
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
        postRequest('./deletePost', messageBoardRefreshPosts, postid);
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
        postRequest('./pinPost', afterPostPind, postid);
        return;
    },pressTimerPin);
};

function afterPostPind(content){
    // requestDisplayInfoRefresh(1);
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
        openBoardImage(document.querySelector(".remoteMboardPage"), imgSrc);
        return;
    },pressTimerPin);
};

function postSend(){
    if (postInput.value == "" && imageSelector.files[0]==null){return;}; 
    boardPresence.stop();
    if(imageSelector.files[0]!=null){
        boardImageUpload.send();
        return;
    }
    let post = postInput.value;
    let postJSON = JSON.stringify({
        'post': post
    });    
    postInput.value = "";
    resizeBoardComposer(postInput);
    postRequest('./insertPost', () => {
        window.pubSound?.play('postSent');
        messageBoardRefreshPosts();
    }, postJSON);
    return;    
};

function messageBoardRefreshPosts(){
    refreshBoardPosts(document.getElementById("divPosts"), "./reloadPosts", displayPostsInDiv);
    return;
};

function messageBoardRefreshPostsNoScroll(){
        // if(document.getElementById("messageBoardDivPosts") != null){
    refreshBoardPosts(document.getElementById("divPosts"), "./reloadPosts", displayPostsInDivNoScroll);
        // return;
        // }else{        
    return;
        // }
};

function displayPostsInDiv(content){
    content = JSON.parse(content);
    postsDiv.innerHTML = content;
    scrollPosts();
    return;
};

function displayPostsInDivNoScroll(content){
    content = JSON.parse(content);
        // console.log("tete");
        // if(document.getElementById("messageBoardDivPosts") != null){
    // postsDiv = document.getElementById("divPosts");
    postsDiv.innerHTML = content;
        // requestDisplayInfoRefresh(1);
    return;
        // }else{
        // return;
        // }
};

function scrollPosts(){
    postsDiv.scrollHeight;postsDiv.style = "scroll-behavior: smooth";
    postsDiv.scrollTop = postsDiv.scrollHeight;
    setTimeout(() => {postsDiv.scrollTop = postsDiv.scrollHeight;postsDiv.style = "scroll-behavior: auto";}, 500);
};

//------------------------ UTILS REQUEST SEND----------------//

async function getRequest(url, callback, data) {
    var xhttp = new XMLHttpRequest();    
    if (data != null) { xhttp.open("GET", url + data, true); }
    if (data == null) { xhttp.open("GET", url, true); }
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            if (this.response.errorClient){
                openMessageWindow(this.response.errorClient)
            };
            if (callback != null) { callback(this.response); }            
            return this.response;
        };
    };

};

async function postRequest(url, callback, data) {
    if (data == null) { return; }
    var xhttp = new XMLHttpRequest();    
    xhttp.open("POST", url, true);    
    xhttp.setRequestHeader("Content-Type", "application/json");    
    xhttp.send(data);
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {                        
            if(isJson(this.response)){
                let parsedReponse = JSON.parse(this.response);                
                if (parsedReponse.errorClient){
                    openMessageWindow(parsedReponse.errorClient)
                };
                if (callback != null) { callback(parsedReponse); }
                return parsedReponse;
            }else{
                return;
            }
            if (callback != null) { callback(this.response); }
            return this.response;
        };
    };
};

async function postRequestNoJson(url, callback, data) {
    if (data == null) { return; }
    var xhttp = new XMLHttpRequest();    
    xhttp.open("POST", url, true);    
    xhttp.setRequestHeader("Content-Type", "application/json");    
    xhttp.send(data);
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            if(isJson(this.response)){
                let parsedReponse = JSON.parse(this.response);                
                if (parsedReponse.errorClient){
                    openMessageWindow(parsedReponse.errorClient)
                };
                if (callback != null) { callback(parsedReponse); }
                return parsedReponse;
            }else{
                return;
            }
            if (callback != null) { callback(this.response); }
            return this.response;
        };
    };
};

function isJson(input) {
    try {        
        JSON.parse(input);
    } catch (e) {
        return false;
    }    
    return true;
};

//------------------------ UI ELEMENTS----------------//


function closeWindows(){
    userPageButton.setAttribute('userPageButtonEnableListener', 0);
    enableUserPageButton();
    userPageButton.style.pointerEvents = "auto";
    const windows = document.querySelectorAll('.window');
    var seconds = windowFadeTime/1000;
    divContent.classList.remove("hidden");
    keyboardFocusMain();
    windows.forEach(window => {
        window.style.transition = "opacity "+seconds+"s ease";
        window.style.opacity = 0;
    });
    setTimeout(()=>{
        windows.forEach(window => {
            window.remove();
        });
        getRequest('./client/windowIsClose/',null,null);
    },windowFadeTime);    
    return;
};

function hideWindows(){
    userPageButton.setAttribute('userPageButtonEnableListener', 0);
    enableUserPageButton();
    userPageButton.style.pointerEvents = "auto";
    const windows = document.querySelectorAll('.windowConstant');
    var seconds = windowFadeTime/1000;
    divContent.classList.remove("hidden");
    keyboardFocusMain();
    windows.forEach(window => {
        window.style.transition = "opacity "+seconds+"s ease";
        window.style.opacity = 0;
    });
    setTimeout(()=>{
        windows.forEach(window => {
            window.className = "hidden";
        });
        getRequest('./client/windowIsClose/',null,null);
    },windowFadeTime);    
    return;
};

function openWindows(openWindow){
    openWindow.classList.remove("hidden");
    openWindow.style.transition = "opacity 0s ease";
    openWindow.style.opacity = 0;
    var seconds = windowFadeTime/1000;
    openWindow.style.transition = "opacity "+seconds+"s ease";
    openWindow.style.opacity = 1;
    openWindow.classList.add("windowConstant");
    openWindow.classList.add("messageBoardWindow");
    divContent.style.transition = "opacity "+seconds+"s ease";
    divContent.classList.add("hidden");
    return;
};

//------------------------FAKE FUNCTION TO NULL RESPONSES----------------

async function responseToNull(res) {
    res = null;
    delete res;
};

function refreshCss() {
    let links = document.getElementsByTagName('link');
    for (let i = 0; i < links.length; i++) {
        if (links[i].getAttribute('rel') == 'stylesheet') {
            let href = links[i].getAttribute('href').split('?')[0];
            let newHref = href + '?version='
                + new Date().getMilliseconds();            
            links[i].setAttribute('href', newHref);
        }
    }
};

function refreshPage() {
    location.reload();
};

function clientLogout(){
    getRequest('/logout',null,null);
    setTimeout(refreshPage,3500)
    return;
};

function randomNumberGen() {
    var val = Math.floor(1000 + Math.random() * 9000);
    return val;
};

function inputSanitize(input) {
    input = input.replace(regexBlock, '');
    input = input.substring(0, 42);    
    return input;
};

//------------------------ SERVER SIDE EVENTS ----------------//

function connectEventSource() {
    if (!!window.EventSource) {
        var source = new EventSource('./events')        
        source.addEventListener('message', function (event) {            
            eventHandler(event);
        }, false)
        source.addEventListener('forum-presence', function (event) {
            setForumPresenceState(event.data);
        }, false)

        source.addEventListener('open', function (e) {
            window.pubSound?.refresh();
            setBoardEventsConnected(true);
            messageBoardRefreshPostsNoScroll();
        }, false)

        source.addEventListener('error', function (e) {
            console.warn("Live events connection interrupted", e);
            setBoardEventsConnected(false);
        }, false)
    } else {
    }
};

function eventHandler(event) {
    let data = event.data;
    try {
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === 'object') {
            window.pubSound?.handleEvent(parsed);
            return;
        }
    } catch (error) {
        console.error('Invalid live event:', error);
        return;
    }
    // console.log("event: " + data);
    if (JSON.parse(data) == "refresh") {
        // console.log("MATCH REFRESH TERMINAL");
        refreshPage();
    };
    if (JSON.parse(data) == "reloadPosts") {
        messageBoardRefreshPosts();
    };
    if (JSON.parse(data) == "reloadPostsNoScroll") {
        messageBoardRefreshPostsNoScroll();
    };
    if (JSON.parse(data) == "soundConfig") window.pubSound?.refresh();
};
