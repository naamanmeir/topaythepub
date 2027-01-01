//-----------------DEVELOPE PARAMS-----------------//
const timerRefreshMainDivsTime = 9995000;
const mainDivsAutoRefreshIntervalTime = 600000;
const timerRefreshContentTime = 9995000;
const timerRefreshElementsTime = 9995000;
const timerRefreshCssTime = 9995000;
// const logOutTime = 60000;
const closeSideMenuTimeoutTime = 10000;
const sideMenuSlideTime = "0.6s";
const windowFadeTime = 800;

let autoLogoutTime = 90000;
let closeAppAttempt = 6;

//-----------------RUNTIME PARAMS-----------------//
const timerClearLoggedUSerTIme = 999999;
let currentUserLogged;
let messageUi;
let messageClient;
let messageError;
let regexBlock;

var fs = false;

const divFullPage = document.getElementById("divFullPage");
const divHeader = document.getElementById("divHeader");
const divTopMenu = document.getElementById("divTopMenu");
const divSideMenu = document.getElementById("divSideMenu");
const divFloatMenu = document.getElementById("divFloatMenu");
const divContent = document.getElementById("divContent");
const divMessageBoard = document.getElementById("divMessageBoard");
const divAbout = document.getElementById("divAbout");
const divFooter = document.getElementById("divFooter");

divFullPage.style.opacity = "1";

const openSideMenu = document.getElementById("openSideMenu");

let appendedScriptObjectContent;

window.addEventListener('load', loadUtiliti, true);
function loadUtiliti() {
    window.history.pushState({}, '');
    window.addEventListener('popstate', function() {
        // console.log(closeAppAttempt);
        if(closeAppAttempt>0){
            window.history.pushState({}, '');
            closeAppAttempt--;
        };
    });
    populateUtilities();
    loadTheme();
    loadUiConfig();
    mainDivsAutoRefreshInterval();
    // populateMainDivs();
    // populateElements();
};

function loadTheme() {
    var req = new XMLHttpRequest();
    req.open("GET", "./app/theme", true);
    req.send();
    req.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            if (window.latestUiConfig) return;
            try {
                const response = JSON.parse(this.response);
                applyTheme(response.theme || 'default');
                applyBackgroundMode(response.backgroundMode || 'none');
            } catch (error) {
                applyTheme('default');
                applyBackgroundMode('none');
            }
        }
    };
}

function loadUiConfig() {
    var req = new XMLHttpRequest();
    req.open("GET", "./app/ui-config", true);
    req.send();
    req.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            try {
                const response = JSON.parse(this.response);
                applyTheme(response.theme || 'default');
                applyBackgroundMode(response.backgroundMode || 'none');
                applyUiConfig(response);
                setForumAutoCloseSeconds(response.forumAutoCloseSeconds);
            } catch (error) {
                console.error('Unable to apply UI settings:', error);
            }
        } else if (this.readyState == 4) {
            console.error('Unable to load UI settings:', this.status);
        }
    };
}

function populateUtilities(){
    getRequest("./app/messages", buildMessage);
    return;
};

// Parts the server already rendered are not fetched again, so they stay put while the page loads.
function populateMainDivs() {
    const rendered = element => element?.childElementCount > 0;
    if (!rendered(divHeader)) getRequest("./app/header", displayHeader);
    if (rendered(divTopMenu)) window.pubSound?.updateButtons();
    else getRequest("./app/topMenu", displayTopMenu);
    getRequest("./app/sideMenu", displaySideMenu);
    getRequest("./app/floatMenu", displayFloatMenu);
    if (rendered(divContent)) appendScriptContent();
    else getRequest("./app/content", displayContent);
    if (rendered(divFooter)) connectEventSource();
    else getRequest("./app/footer", displayFooter);
    return;
};

function mainDivsAutoRefreshInterval(){
    setInterval(mainDivsRefreshAction,mainDivsAutoRefreshIntervalTime);
};

function mainDivsRefreshAction(){
    getRequest("./app/header", displayHeader);
};

function populateContent() {
    getRequest("./app/content", displayContent);
    return;
};

function populateElements() {
    populateProducts();
    return;
};

function buildMessage(content) {
    messageUi = JSON.parse(content).ui[0];
    messageClient = JSON.parse(content).client[0];
    messageError = JSON.parse(content).error[0];
    regexBlock = new RegExp(messageUi.regexBlock, "g");
    return populateMainDivs();
};

async function refreshShopMessages() {
    try {
        const response = await fetch('./app/messages', { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const messages = await response.json();
        messageClient = messages.client[0];
        messageError = messages.error[0];
        if (typeof updateSearchPlaceholder === 'function') updateSearchPlaceholder();
    } catch (error) {
        console.error('Unable to refresh shop text:', error);
    }
}
function displayHeader(content) {
    divHeader.innerHTML = (content);

};
function displayTopMenu(content) {
    divTopMenu.innerHTML = (content);
    window.pubSound?.updateButtons();
};
function displaySideMenu(content) {
    divSideMenu.innerHTML = (content);
    divSideMenu.className = "sideMenu";
    divSideMenu.inert = true;
    window.viewPrefs?.mount();
    openSideMenu.addEventListener("click",openSideMenuFunc);
};

function openSideMenuFunc(){    
    divSideMenu.inert = false;
    openSideMenu.setAttribute('aria-expanded', 'true');
    divSideMenu.style.transition = `all ${sideMenuSlideTime}`;
    divSideMenu.style.width = "10rem";
    divSideMenu.style.borderWidth = "2px";
    let closeSideMenu = document.getElementById("closeSideMenu");
    closeSideMenu.addEventListener("click",closeSideMenuFunc);
    openSideMenu.removeEventListener("click",openSideMenuFunc);
    openSideMenu.addEventListener("click",closeSideMenuFunc);
    divContent.addEventListener('click',() =>{
        closeSideMenuFunc();
    });
    setTimeout(closeSideMenuFunc,closeSideMenuTimeoutTime);
};

function closeSideMenuFunc(){    
    if (divSideMenu.contains(document.activeElement)) {
        openSideMenu.focus();
    }
    divSideMenu.inert = true;
    openSideMenu.setAttribute('aria-expanded', 'false');
    divSideMenu.style.width = "0px";
    divSideMenu.style.borderWidth = "0px";
    openSideMenu.removeEventListener("click",closeSideMenuFunc);
    openSideMenu.addEventListener("click",openSideMenuFunc);
    divContent.removeEventListener('click',() =>{
        closeSideMenuFunc();
    });
};

function displayFloatMenu(content) {
    divFloatMenu.innerHTML = (content);
};

function displayContent(content) {
    divContent.innerHTML = (content);
    appendScriptContent();
};
function appendScriptContent() {
    let scriptSrc = document.getElementById("contentScript");
    var script = document.createElement("script");
    script.src = (scriptSrc?.src || 'js/script_content.js') + '?id=' + randomNumberGen();
    script.addEventListener('load', function () {
        if (window.latestUiConfig && typeof window.applyScrollConfig === 'function') {
            window.applyScrollConfig(window.latestUiConfig);
        }
    });
    scriptSrc?.remove();
    divContent.append(script);
    populateProducts();
};

function displayFooter(content) {
    divFooter.innerHTML = (content);
    connectEventSource();
};

function populateProducts() {
    getRequest("./app/getProducts", displayProducts);
};
function displayProducts(content) {
    if (divContent.innerHTML == "" || divContent.innerHTML == null) { return };
    let productsDiv = document.getElementById("productsDiv");
    productsDiv.innerHTML = '';
    productsDiv.className = "items";
    productsDiv.innerHTML = content;
};

function populateAbout() {
    getRequest("./app/about", displayAbout);
};
function displayAbout(content) {
    closeSideMenuFunc();  
    divAbout.className = "divAbout";
    divAbout.innerHTML = content;
    divFullPage.addEventListener('click',() =>{
        closeAbout();
    });
    window.addEventListener('popstate', function() {
        closeAbout();
    });
};
function closeAbout(){
    divAbout.className = "divAboutClose";
    divAbout.innerHTML = "";
    closeAppAttempt = 6;
    divFullPage.removeEventListener('click',() =>{
        closeAbout();
})};


//------------------------SEND GET REQUEST TO: url WITH -> callback function AND APPENDED data----------------
async function getRequest(url, callback, data) {
    var xhttp = new XMLHttpRequest();
    // console.log("SENDING GET REQUEST TO: " + url);
    if (data != null) { xhttp.open("GET", url + data, true); }
    if (data == null) { xhttp.open("GET", url, true); }
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            // console.log("RESPONSE: " + this.response);
            if (this.response.errorClient){
                window.parent.openMessageWindow(this.response.errorClient)
            };
            if (callback != null) { callback(this.response); }            
            return this.response;
        };
    };

};
//------------------------SEND POST REQUEST TO: url WITH -> callback function AND APPENDED data----------------
async function postRequest(url, callback, data) {
    if (data == null) { return; }
    var xhttp = new XMLHttpRequest();
    // console.log("SENDING POST REQUEST TO: " + url);
    xhttp.open("POST", url, true);
    xhttp.setRequestHeader("Content-Type", "application/json");
    // console.log("SENDING DATA AS JSON: " + data);
    xhttp.send(data);
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {            
            // console.log("RESPONSE: ");
            // console.log(this.response);
            if(isJson(this.response)){
                let parsedReponse = JSON.parse(this.response);
                // console.log(parsedReponse);            
                if (parsedReponse.errorClient && url !== './client/searchName/'){ // the name field shows its own bubble
                    window.parent.openMessageWindow(parsedReponse.errorClient)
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
    // console.log("testing for JSON input:");
    // console.log(input);
    try {        
        JSON.parse(input);
    } catch (e) {
        // console.log("false");
        // console.log(e);
        return false;
    }
    // console.log("true");
    return true;
};

async function postRequest_bk(url, callback, data) {
    var xhttp = new XMLHttpRequest();
    // console.log("SENDING POST REQUEST TO: " + url);
    if (data != null || data == " ") { xhttp.open("POST", url + data, true); }
    if (data == null) { xhttp.open("POST", url, true); }
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            // console.log("RESPONSE: " + this.response);
            if (this.response.errorClient){
                window.parent.openMessageWindow(this.response.errorClient)
            };
            if (callback != null) { callback(this.response); }
            return this.response;
        };
    };

};

//------------------------ UI ELEMENTS----------------//

function closeWindows(){
    userPageButton.setAttribute('userPageButtonEnableListener', 0);
    enableUserPageButton();
    userPageButton.style.pointerEvents = "auto";
    const windows = document.querySelectorAll('.window');
    var seconds = windowFadeTime/1000;
    if (!isMessageBoardOpen()) {
        divContent.classList.remove("hidden");
        keyboardFocusMain();
    }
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
    closeAppAttempt = 6;
    return;
};

function hideWindows(except){
    userPageButton.setAttribute('userPageButtonEnableListener', 0);
    enableUserPageButton();
    userPageButton.style.pointerEvents = "auto";
    const windows = Array.from(document.querySelectorAll('.windowConstant')).filter(window => window !== except);
    var seconds = windowFadeTime/1000;
    if (!except) {
        divContent.classList.remove("hidden");
        keyboardFocusMain();
    }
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
    closeAppAttempt = 6;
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
    closeAppAttempt = 6;
    return;
};


function fullScreenOn() {
    if (!fs) {
        // Fullscreen the whole page: a fullscreen <body> is painted over black.
        document.documentElement.requestFullscreen();
        setTimeout(function () {
            // document.getElementById("fs_mark").style.backgroundImage = "url(img/ui/fs1.png)";
            // document.getElementById("fs_mark").innerText = ("חלון");
            // window.scrollTo(0,1);
            closeSideMenuFunc();
            fs = true;
        }, 300);
    }
    if (fs) {
        setTimeout(function () {
            // document.getElementById("fs_mark").style.backgroundImage = "url(img/ui/fs2.png)";
            // document.getElementById("fs_mark").innerText = ("מסך מלא");
            document.exitFullscreen();
            // window.scrollTo(0,200);
            closeSideMenuFunc();
            fs = false;
        }, 300);
    }
};

function fullScreenOff() {
    window.addEventListener("click", function () {
        setTimeout(function () {
            document.documentElement.requestFullscreen();
            window.scrollTo(0, 200);
        }, 100);
        setTimeout(function () {
            window.scrollTo(0, 1);
        }, 200);
    });
};

//------------------------FAKE FUNCTION TO NULL RESPONSES----------------
async function responseToNull(res) {
    // console.log("response went to null");
    // console.log(res);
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
            // console.log(newHref)
            links[i].setAttribute('href', newHref);
        }
    }
};

function refreshPage() {
    location.reload();
};

function gotoManagePage(){
    window.location.href = './manage';

    // getRequest('./manage',null,null);    
    return;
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
        var source = new EventSource('/events?channel=shop')

        source.addEventListener('message', function (event) {
            // console.log(event.data);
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

function showServerMessage(text, attempt) {
    if (typeof openMessageWindow === 'function') {
        openMessageWindow(text, 'serverMessage', { text: true, sticky: true });
    } else if ((attempt || 0) < 20) {
        setTimeout(() => showServerMessage(text, (attempt || 0) + 1), 500);
    }
}

function eventHandler(event) {
    let data = event.data;
    try {
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === 'object') {
            if (parsed.type === 'message' && typeof parsed.text === 'string') {
                window.pubSound?.play('messageReceived');
                showServerMessage(parsed.text);
            } else if (parsed.type === 'ticker') {
                window.showDisplayAnnouncement?.(parsed.text);
            } else window.pubSound?.handleEvent(parsed);
            return;
        }
    } catch (error) { return; }
    if (JSON.parse(data) == "refresh") {
        refreshPage();
    };
    if (JSON.parse(data) == "reloadItems") {
        populateProducts();
    };
    if (JSON.parse(data) == "reloadPosts") {
        window.requestDisplayInfoRefresh();
        messageBoardRefreshPosts();
    };
    if (JSON.parse(data) == "reloadPostsNoScroll") {
        window.requestDisplayInfoRefresh();
        messageBoardRefreshPostsNoScroll();
    };
    if (JSON.parse(data) == "uiConfig") {
        loadUiConfig();
        refreshShopMessages();
    };
    if (JSON.parse(data) == "soundConfig") {
        window.pubSound?.refresh();
    };
    if (JSON.parse(data) == "0") {
        data = data.replace(/^"(.*)"$/, '$1');
        let conIndic = document.getElementById("conIndic");
        conIndic.style.opacity = data;
    };
    if (JSON.parse(data) == "1") {
        data = data.replace(/^"(.*)"$/, '$1');
        let conIndic = document.getElementById("conIndic");
        conIndic.style.opacity = data;
    };
};