//------------------------ PARAMETERS ------------------------//
const maxAutoCompleteResults = 5;

//------------------------ UI ELEMENTS DECLATE ------------------------//

const searchBox1 = document.getElementById("searchBox");
const buttonsMain = document.getElementById("buttons");
const buttonOrder = document.getElementById("buttonOrder");
const buttonCancel = document.getElementById("buttonCancel");
const errorMessage = document.getElementById("errorMessage");
const autoCompleteDiv = document.getElementById("autoComplete");

const contentDiv = document.getElementById("divContent");
const userPage = document.getElementById("userPage");
const userIndic = document.getElementById("userIndic");

let userWindow;
let deleteOrderWindow;
let orderConfirmWindow;
let orderBusy = false;
let userPageButton = document.getElementById("userPageButton");

//-----------------FUNCTIONAL GLOBALS-----------------//
let orderData = {};
let autoLogoutTimer;

//------------------------ ELEMENTS ------------------------//

searchBox1.placeholder = (messageClient.inputPlaceholder);
searchBox1.setAttribute('aria-label', messageClient.inputPlaceholder);

function updateSearchPlaceholder() {
    searchBox1.placeholder = document.activeElement === searchBox1
        ? messageClient.inputPlaceholderFocus : messageClient.inputPlaceholder;
    searchBox1.setAttribute('aria-label', messageClient.inputPlaceholder);
}

function keyboardFocusMain(){
    if(document.getElementById("postInput") == null){
        window.onkeydown = function (event) {
            if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 ||
                event.target.closest('input, textarea, select, button, [contenteditable="true"]')) {
                return;
            }
            searchBox1.focus();
        };
    }
    return;
};
keyboardFocusMain();

searchBox1.addEventListener('focus', function () {
    // console.log("focus");
    clearFieldHint();
    monitorSwitch(1);
    bumpIndicHint(1.15);
    searchBox1.placeholder = (messageClient.inputPlaceholderFocus);
    if (searchBox1.value.length > 0) { searchBox1.placeholder = (""); };
    if (searchBox1.value.length < 1) { searchBox1.placeholder = (messageClient.inputPlaceholderFocus); };
    let input = searchBox1.value;
    input = inputSanitize(input);
    searchBox1.value = input;
    if (input == '' || input == null) {
        clearAutoComplete(autoCompleteDiv);
        userIndicState(0, null);
        return;
    };
});
searchBox1.addEventListener('blur', function () {
    // console.log("blur");
    monitorSwitch(0);
    // setTimeout(()=>{
        // monitorSwitch(0)},250);
    searchBox1.placeholder = (messageClient.inputPlaceholder);
    let input = searchBox1.value;
    input = inputSanitize(input);
    searchBox1.value = input;
    if (input == '' || input == null) {
        clearAutoComplete(autoCompleteDiv);
        userIndicState(0, null);
        return;
    };
});
searchBox1.addEventListener('input', function () {
    monitorSwitch(1);
    bumpIndicHint(1.07);
    let input = searchBox1.value;
    input = inputSanitize(input);
    searchBox1.value = input;
    if (input == '' || input == null) {
        searchBox1.placeholder = (messageClient.inputPlaceholderFocus);
        clearAutoComplete(autoCompleteDiv);
        userIndicState(0, null);
        return;
    };
    if (searchBox1.value == '') { userIndicMessage('') };
    sendNameSearchQuery(input);
});
const searchClear = document.getElementById('searchClear');
// The button reads "clear" while typing, "disconnect" once logged in and "exit" once items are picked.
function updateClearLabel() {
    if (!searchClear) return;
    const state = !currentUserLogged ? 'clear' : Object.keys(orderData).length ? 'exit' : 'disconnect';
    const [text, label] = (document.documentElement.lang !== 'en'
        ? { clear: ['נקה', 'ניקוי השם'], disconnect: ['נתק', 'ניתוק המשתמש'], exit: ['צא', 'יציאה וביטול ההזמנה'] }
        : { clear: ['Clear', 'Clear name'], disconnect: ['Log out', 'Log out'], exit: ['Exit', 'Exit and discard the order'] })[state];
    searchClear.textContent = text;
    searchClear.setAttribute('aria-label', label);
}
if (searchClear) {
    updateClearLabel();
    // Keeps the on-screen keyboard open while pressing the button.
    searchClear.addEventListener('pointerdown', event => event.preventDefault());
    searchClear.addEventListener('click', clearName);
}
function clearName() {
    clearFieldHint();
    // Removing a logged-in customer's name also ends their session and order.
    if (currentUserLogged) {
        userLogout();
    } else {
        searchBox1.value = '';
        clearAutoComplete(autoCompleteDiv);
        userIndicMessage(messageClient.notUsed);
    }
    searchBox1.focus();
};
buttonOrder.addEventListener('click', function () {
    buttonOrderClick();
});
buttonCancel.addEventListener('click', function () {
    // console.log("button cancel click");
    buttonCancelClick();
});
divFullPage.addEventListener('click',function (){
    resetAutoLogout();
});

//-------------------------AT LOAD CONTENT WINDOW-------------------------//
function loadUtiliti() {    
    userIndicMessage(messageClient.notUsed);
    userPageButton.textContent = stripEmoji(messageUi.userPageLable);
    buttonOrder.innerHTML = messageUi.buttonOrder;
    buttonCancel.innerHTML = messageUi.buttonCancel;
    buttonsMain.className = ("buttons");
    buttonOrder.className = ("placeOrder");
    buttonCancel.className = ("cancel");
    // The tip starts hidden without a fade, and shows once the name field is used.
    userIndic.style.opacity = '0';
};
loadUtiliti();

//-------------------------NAME SEARCH FUNCTIONS-------------------------//

async function sendNameSearchQuery(query) {
    if (query == "" || query == null) { return; };
    query = JSON.stringify({ "name": query });
    await postRequest('./client/searchName/', window.parent.parseNameSearchResponse, query);
    return;
};
function parseNameSearchResponse(data) {    
    if (!data.errorLog && !data.errorClient) { autoComplete(data); return; }
    if (data.errorLog) { console.error(data.errorLog); return; }
    if (data.errorClient) {
        // The only client error from a name search is "not found".
        userIndicMessage(messageClient.notUsed);
        showNameHint(messageClient.notExist || data.errorClient);
        clearAutoComplete(autoCompleteDiv);
        return;
    }
};
function showNameHint(message) {
    const hint = document.createElement('p');
    hint.id = 'nameHint';
    hint.setAttribute('role', 'status');
    hint.textContent = message;
    document.getElementById('searchBoxDiv').append(hint);
};
function searchBoxClear() {
    clearAutoComplete(document.getElementById("autoComplete"));
    if (searchBox1.value.length == 0) { userIndicState(0); };
};
function autoComplete(names) {
    const wasOpen = autoCompleteDiv.className.startsWith('autoCompleteSuggestions');
    clearAutoComplete(autoCompleteDiv);
    if (names.length == 0) { userIndicState(1); return; };
    // The list animates only when it opens, not on every typed letter.
    autoCompleteDiv.className = wasOpen ? "autoCompleteSuggestions" : "autoCompleteSuggestions fresh";
    for (i = 0; i < names.length && i < maxAutoCompleteResults; i++) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "autocomplete-items";
        if (i % 2 === 0) { row.classList.add("autocomplete-itemsEven"); }
        row.innerText = names[i].nick;
        row.setAttribute('id', names[i].id);
        autoCompleteDiv.appendChild(row);
        row.onclick = function () {
            userIndicState(3, row.getAttribute('id'));
            searchBox1.value = row.innerText;
            clearAutoComplete(autoCompleteDiv);
        };
    };
    if (names[0].nick == searchBox1.value || names[0].name == searchBox1.value) {
        searchBox1.value = names[0].nick;
        userIndicState(3, names[0].id);
        clearAutoComplete(autoCompleteDiv);
        searchBox1.blur();
    };
    if (names.length > 0 && names[0].nick != searchBox1.value || names[0].name != searchBox1.value){
        userIndicState(2, names[0].id);
    }
    if (searchBox1.value.length == 0) { userIndicState(0); };
    if (searchBox1.value == "") { clearAutoComplete(autoCompleteDiv); }
};
function clearAutoComplete(autoCompleteDiv) {
    autoCompleteDiv.className = "autoCompleteNone";
    while (autoCompleteDiv.hasChildNodes()) {
        autoCompleteDiv.removeChild(autoCompleteDiv.firstChild);
    };
    return;
};

//---------------------- USER LOGIN FUNCTIONS ----------------------//
function userIndicState(state, id) {
    switch (state) {
        case 0:
            userIndicMessage(messageClient.notUsed);
            userLogout();
            break;
        case 1:
            userLogout();
            break;
        case 2:
            if (searchBox1.value != '') { userIndicMessage(messageClient.enterName); };
            userLogout();
            break;
        case 3:
            userLogin(id);
            break;
        default:
            break;
    };
};
function userLogin(id) {
    currentUserLogged = null;
    id = JSON.stringify({ "id": id });
    postRequest('./client/userLogin/', window.parent.userLogged, id);
};
function userLogged(data) {
    if (data == null || data == '') {  return; }
    currentUserLogged = data;
    updateClearLabel();
    // console.log(`CURRENT USER LOGGED: 
    // ${currentUserLogged.nick} , 
    // ${currentUserLogged.name} , 
    // ${currentUserLogged.account} ,
    // ${currentUserLogged.id}`);
    displayUserPageButton();
    userIndicLogged();    
    resetAutoLogout();
};

function userLogout(){
    if(currentUserLogged!=null){
        let id = JSON.stringify({"id": currentUserLogged.id});
        postRequest('./client/userLogout/', window.parent.userLoggedOut, id);        
        currentUserLogged = null;
        hideUserPageButton();
        searchBox1.value = '';
        userIndicMessage(messageClient.notUsed);
        clearCounts();
        orderClear();
        closeWindows();
    };    
};
function userLoggedOut(data){
    // console.log(data);
};

function userIndicLogged() {
    showIndicHint(currentUserLogged.message, 'logged');
    monitorSwitch(1);
    setTimeout(()=>{
        monitorSwitch(0)},2500);
};
function userIndicMessage(message) {
    showIndicHint(message, message === messageClient.notUsed ? 'point' :
        message === messageClient.enterName ? 'choose' : '');
};
function stripEmoji(text) {
    return String(text ?? '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D\uFE0F]/gu, '').trim();
};
// The hint pill above the name field; its icons are drawn in CSS, replacing the text's emojis.
function showIndicHint(message, state) {
    document.getElementById('nameHint')?.remove();
    const text = stripEmoji(message)
        || (state === 'point' ? String(messageClient.inputPlaceholderFocus ?? '').trim() : '');
    const className = `indicHint ${state}`;
    const shown = userIndic.firstElementChild;
    // Rebuilding an identical hint on every keystroke would restart its animation.
    if (shown?.className === className && shown.innerText === text) return;
    let par = document.createElement("p");
    par.className = className;
    par.innerText = text;
    userIndic.innerHTML = "";
    userIndic.append(par);
};
// Order errors point at what is missing instead of covering the page: the name field or the products.
let fieldHintTimer;
function showFieldHint(message, field) {
    clearFieldHint();
    void contentDiv.offsetWidth; // restart the animations on a repeated press
    if (field === 'name') {
        showIndicHint(message, 'error');
        monitorSwitch(1);
    } else {
        const hint = document.createElement('p');
        hint.id = 'itemsHint';
        hint.className = 'indicHint error';
        hint.setAttribute('role', 'alert');
        hint.textContent = message;
        document.getElementById('productsDiv').before(hint);
    }
    contentDiv.classList.add(field === 'name' ? 'needName' : 'needItems');
    fieldHintTimer = setTimeout(() => {
        clearFieldHint();
        if (field === 'name') monitorSwitch(0);
    }, 3500);
};
function clearFieldHint() {
    clearTimeout(fieldHintTimer);
    document.getElementById('itemsHint')?.remove();
    contentDiv.classList.remove('needName', 'needItems');
    if (userIndic.firstElementChild?.className === 'indicHint error') userIndicMessage(messageClient.notUsed);
};
function bumpIndicHint(scale) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    userIndic.firstElementChild?.animate?.([{ scale: 1 }, { scale }, { scale: 1 }], { duration: 250, easing: 'ease-out' });
};

//---------------------- ORDER MANGE FUNCTIONS ----------------------//

function addItem(item) {
    if (orderBusy) return;
    if(orderData[item]==99){return;};
    window.pubSound?.play('interaction');
    if (document.getElementById('itemsHint')) clearFieldHint();
    orderData[item] = (orderData[item] || 0) + 1;
    if (typeof updateClearLabel === 'function') updateClearLabel();
    const count = document.getElementById(`itemCount${item}`)
    if (count.innerText < (parseInt(1) )) {
        count.innerText = 1;
    } else {
        let current = count.innerText;
        if (current < 99) count.innerText = (parseInt(current) + 1);
    };
    return;
};
function orderManage(data) {
    if (data === "abort") {  return; }
    if (data === "placeOrder") {
        const order = JSON.stringify({ "order": orderData, "userId": parseInt(currentUserLogged.id) });
        requestOrderPage(order);
        return;
    }
};
async function requestOrderPage(order) {
    orderBusy = true;
    buttonOrder.disabled = true;
    divFullPage.inert = true;
    try {
        const response = await fetch('./client/requestOrderPage/', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: order
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const content = await response.json();
        if (content.errorClient) {
            finishOrderReview();
            showOrderNotice(content.errorClient);
            return;
        }
        if (typeof content.html !== 'string' || JSON.stringify(content.orderData) !== order) {
            throw new Error('Invalid order confirmation');
        }
        openOrderConfirm(content, order);
    } catch (error) {
        console.error('Unable to prepare order:', error);
        finishOrderReview();
        showOrderNotice(messageError.orderPrepareFailed);
    }
}
// A centered overlay, so order warnings never sit on top of the name field.
function showOrderNotice(message, icon = 'warning', duration = 3500) {
    openMessageWindow(message, 'orderNotice ' + icon, { text: true, card: true, duration });
}
function finishOrderReview() {
    if (orderConfirmWindow) {
        orderConfirmWindow.close();
        orderConfirmWindow.remove();
        orderConfirmWindow = null;
    }
    orderBusy = false;
    buttonOrder.disabled = false;
    divFullPage.inert = false;
    resetAutoLogout();
}
function openOrderConfirm(content, order) {
    orderConfirmWindow = document.createElement('dialog');
    orderConfirmWindow.className = 'window order-confirm-dialog';
    orderConfirmWindow.setAttribute('aria-label', messageUi.orderConfirmTitle);
    orderConfirmWindow.innerHTML = content.html;
    document.body.appendChild(orderConfirmWindow);
    const closeButton = orderConfirmWindow.querySelector('#orderConfirmCloseButton');
    const orderConfirmButtonNo = orderConfirmWindow.querySelector('#orderConfirmButtonNo');
    const orderConfirmButtonYes = orderConfirmWindow.querySelector('#orderConfirmButtonYes');
    orderConfirmButtonNo.className = ("windowButton no");
    orderConfirmButtonYes.className = ("windowButton yes");
    orderConfirmWindow.addEventListener('cancel', event => event.preventDefault());
    getRequest('./client/windowIsOpen/',null,null);
    let submitting = false;
    const cancel = () => {
        if (submitting) return;
        orderClear();
        clearCounts();
        finishOrderReview();
        getRequest('./client/windowIsClose/', null, null);
    };
    closeButton.addEventListener('click', cancel);
    orderConfirmButtonNo.addEventListener('click', cancel);
    orderConfirmButtonYes.addEventListener('click', async () => {
        submitting = true;
        orderConfirmButtonYes.disabled = true;
        orderConfirmButtonNo.disabled = true;
        closeButton.disabled = true;
        let result;
        try {
            const response = await fetch('./client/placeOrder/', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: order
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            result = await response.json();
            if (typeof result !== 'string') throw new Error('Invalid order response');
        } catch (error) {
            console.error('Order outcome is uncertain:', error);
            const notice = document.createElement('p');
            notice.setAttribute('role', 'alert');
            notice.textContent = messageError.orderSubmitUncertain;
            orderConfirmWindow.appendChild(notice);
            return;
        }
        finishOrderReview();
        orderClear();
        clearCounts();
        getRequest('./client/windowIsClose/', null, null);
        orderComplete(result);
    }, { once: true });
    orderConfirmWindow.showModal();
    orderConfirmButtonNo.focus();
}
function orderClear() {
    orderData = null;
    orderData = {};
    // console.log("clear orderData");
    // Every logout path ends here, after the user is cleared.
    if (typeof updateClearLabel === 'function') updateClearLabel();
};
function clearCounts() {
    let counts = document.getElementsByClassName("itemCount");
    counts = Array.from(counts);
    counts.forEach(count => {
        count.innerText = "";
    });
    return;
};
function orderComplete(content) {
    window.pubSound?.play('order');
    openMessageWindow(content, '', { card: true, duration: 6000 });
    userLogout();
    return;
};

//---------------------- USER MANAGE FUNCTIONS ----------------------//

function displayUserPageButton() {
    if (currentUserLogged != null);
    userPageButton.className = "userPageShow";
    enableUserPageButton();
    applyUserColor();
    return;
};
// Borders in the top row take the logged-in customer's colour.
async function applyUserColor() {
    const page = document.body;
    const id = currentUserLogged?.id;
    let color = null;
    if (id != null) {
        try {
            const response = await fetch('./client/rgb-color', { cache: 'no-store' });
            if (response.ok) color = (await response.json()).color;
        } catch (error) {
            console.error(error);
        }
        // A different customer may have logged in while the colour was loading.
        if (currentUserLogged?.id !== id) return;
    }
    page.classList.toggle('userColored', Boolean(color));
    if (color) page.style.setProperty('--user-color', color);
    else page.style.removeProperty('--user-color');
};
function enableUserPageButton(){
    if(userPageButton.getAttribute('userPageButtonEnableListener')!= 1){
        userPageButton.addEventListener('click', callRequestUserPage);
    };
    return;
};
function callRequestUserPage(){
    userPageButton.setAttribute('userPageButtonEnableListener', 1);
    userPageButton.style.pointerEvents = "none";
    userPageButton.removeEventListener('click', callRequestUserPage);
    requestUserPage(currentUserLogged.id);
    return;
};
function hideUserPageButton() {
    if (currentUserLogged == null);
    userPageButton.className = "userPageHidden";
    if(userPageButton.getAttribute('userPageButtonEnableListener')== 1){
        userPageButton.removeEventListener('click', callRequestUserPage)
    };    
    applyUserColor();
};
function requestUserPage(id) {
    userPageButton.style.pointerEvents = "none";
    id = JSON.stringify({ "id": id });
    postRequest('./client/getUserPage/', window.parent.openUserPage, id);
    return;
};
function openUserPage(content) {
    removeStaleWindows();
    userPageButton.style.pointerEvents = "none";
    userWindow = document.createElement('div');
    userWindow.className = ("window");
    userWindow.setAttribute("id", "userPageWindow");
    userWindow.innerHTML = (content);
    document.body.appendChild(userWindow);
    divContent.classList.add("hidden");
    let userInfoChangeNickText = document.getElementById("userInfoChangeNickText");
    let userInfoChangeNickButton = document.getElementById("userInfoChangeNickButton");
    let closeButton = document.getElementById("userPageCloseButton");
    let windowButtons = document.getElementById("windowButtons");
    windowButtons.className = ("windowbuttons");
    let userInfoTable = document.getElementById("userInfoTable");
    let closeWindowButton = document.getElementById("closeWindowButton");
    closeWindowButton.className = ("windowButton yes");
    let deleteOrderButton = document.getElementById("deleteOrderButton");
    deleteOrderButton.className = ("windowButton no");
    const spotifyForm = document.getElementById('userSpotifyForm');
    const spotifyInput = document.getElementById('userSpotifyInput');
    const spotifyPreference = document.getElementById('userSpotifyPreference');
    const spotifySave = spotifyForm.querySelector('button[type="submit"]');
    const spotifyStatus = document.getElementById('userSpotifyStatus');
    const spotifyCustomerId = currentUserLogged.id;
    const spotifyPageActive = () => document.contains(spotifyForm) && currentUserLogged?.id === spotifyCustomerId;
    const colorPicker = document.getElementById('userRgbPicker');
    window.createRgbPicker({ container: colorPicker, endpoint: '/client/rgb-color', customerId: spotifyCustomerId,
        active: spotifyPageActive, text: colorPicker.dataset,
        notify: (message, saved) => {
            showOrderNotice(message, saved ? 'success' : 'warning');
            if (saved) applyUserColor();
        } });
    (async () => {
        try {
            const response = await fetch('/client/spotify-playlist', { cache: 'no-store' });
            if (!response.ok) throw new Error('Unable to load playlist');
            const data = await response.json();
            if (!spotifyPageActive()) return;
            spotifyInput.value = data.playlistId ? `https://open.spotify.com/playlist/${data.playlistId}` : '';
            spotifyPreference.value = data.preference || 'share';
            spotifyStatus.textContent = '';
            spotifyInput.disabled = false;
            spotifyPreference.disabled = false;
            spotifySave.disabled = false;
        } catch (error) {
            if (spotifyPageActive()) spotifyStatus.textContent = spotifyStatus.dataset.loadError;
        }
    })();
    spotifyForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (spotifySave.disabled) return;
        spotifyInput.disabled = true;
        spotifyPreference.disabled = true;
        spotifySave.disabled = true;
        try {
            const response = await fetch('/client/spotify-playlist', { method: 'POST',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playlist: spotifyInput.value, preference: spotifyPreference.value }) });
            const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : {};
            if (!spotifyPageActive()) return;
            spotifyStatus.textContent = '';
            showOrderNotice(response.ok ? spotifyStatus.dataset.saved :
                response.status === 400 && data.error === 'invalid_playlist' ? spotifyStatus.dataset.invalid :
                response.status === 409 && data.error === 'playlist_owner_mismatch' ? spotifyStatus.dataset.owner :
                response.status === 409 ? spotifyStatus.dataset.unavailable : spotifyStatus.dataset.error,
                response.ok ? 'success' : 'warning');
        } catch (error) {
            if (spotifyPageActive()) showOrderNotice(spotifyStatus.dataset.error);
        } finally {
            if (spotifyPageActive()) {
                spotifyInput.disabled = false;
                spotifyPreference.disabled = false;
                spotifySave.disabled = false;
            }
        }
    });
    getRequest('./client/windowIsOpen/',null,null);
    closeButton.addEventListener('click', function () {
        closeWindows();
    });
    closeWindowButton.addEventListener('click', function () {        
        closeWindows();
    });
    window.addEventListener('popstate', function() {
        closeWindows();
    });
    deleteOrderButton.addEventListener('click', function () {
        closeWindows();
        return deleteLastOrderConfirm(currentUserLogged.id);
    });
    userInfoTable.addEventListener("scroll",resetAutoLogout);    
    userInfoTableDiv.addEventListener("scroll",resetAutoLogout);    
    userInfoChangeNickText.addEventListener('input',resetAutoLogout);
    userInfoChangeNickText.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); userInfoChangeNickButton.click(); }
    });
    userInfoChangeNickButton.addEventListener('click', function () {
        if(userInfoChangeNickText.value == "" || userInfoChangeNickText.value == null || userInfoChangeNickText == null){return;}
        let newNick = userInfoChangeNickText.value;
        newNick = inputSanitize(newNick);
        let data = JSON.stringify({ "newNick": newNick,"id":currentUserLogged.id})        
        let requestResult = postRequest('./client/changeNick/', reply => showOrderNotice(reply.notice, reply.icon), data);
        return;
    });
};
function deleteLastOrderConfirm(id){
    id = JSON.stringify({ "id": id });
    let deleteOrderResponse = postRequest('./client/deleteLastOrderConfirm/', openDeleteOrderConfirm, id);    
    return deleteOrderResponse;
};
// Windows that are still fading out share element ids with the one about to open.
function removeStaleWindows() {
    document.querySelectorAll('.window').forEach(staleWindow => staleWindow.remove());
};
function openDeleteOrderConfirm(content){
    removeStaleWindows();
    resetAutoLogout();
    deleteOrderWindow = document.createElement('div');
    deleteOrderWindow.className = ("window fontLarge");
    deleteOrderWindow.innerHTML = (content);
    document.body.appendChild(deleteOrderWindow);
    let windowButtons = document.getElementById("windowButtons");
    windowButtons.className = ("windowbuttons"); 
    let deleteOrderConfirmButtonNo = document.getElementById("deleteOrderConfirmButtonNo");
    deleteOrderConfirmButtonNo.className = ("windowButton yes");
    let deleteOrderConfirmButtonYes = document.getElementById("deleteOrderConfirmButtonYes");
    deleteOrderConfirmButtonYes?.classList.add("windowButton", "no");
    getRequest('./client/windowIsOpen/',null,null);
    deleteOrderConfirmButtonNo.addEventListener('click', function () {
        closeWindows();
        return requestUserPage(currentUserLogged.id);
    });
    deleteOrderConfirmButtonYes?.addEventListener('click', function () {
        closeWindows();
        return deleteLastOrder(currentUserLogged.id);
    });
    window.addEventListener('popstate', function() {
        closeWindows();
        return requestUserPage(currentUserLogged.id);
    });
};
function deleteLastOrder(id) {
    id = JSON.stringify({ "id": id });
    let deleteOrderResponse = postRequest('./client/deleteLastOrder/', openDeleteOrderResults, id);    
    return;
};
function openDeleteOrderResults(content){
    if (typeof content === 'string') openMessageWindow(content, '', { card: true, duration: 6000 });
    else showOrderNotice(content.notice);
    return requestUserPage(currentUserLogged.id);
};
function buttonOrderClick() {
    if (orderBusy) return;
    if (!currentUserLogged || currentUserLogged == null || currentUserLogged.userId == '') {
        // console.log("no user logged");
        showFieldHint(messageError.orderNoLoggedUSer, 'name');
        return;
    }
    if (!orderData || orderData == null || (Object.keys(orderData).length) <= 0) {
        // console.log("order data is empty");        
        showFieldHint(messageError.orderNoOrderData, 'items');
        return;
    };

    orderManage("placeOrder");
};
function buttonCancelClick() {
    if (orderBusy) return;
    if (Object.keys(orderData).length == 0) { 
        // openMessageWindow(messageClient.noOrderToAbortButton);
        return;
    };
    // console.log(orderData.length);
    orderClear();
    clearCounts();
    // openMessageWindow(messageClient.orderAbortButton);
};

//---------------------- LOGIN INTERACTIONS ----------------------//

function autoLogout(){
    if (orderBusy) {
        resetAutoLogout();
        return;
    }
    const keepBoardOpen = isMessageBoardOpen();
    // console.log("autoLogout");    
    if(currentUserLogged!=null){
        showOrderNotice(messageClient.clientAutoLogout, 'sleep');
        let id = JSON.stringify({"id": currentUserLogged.id});
        postRequest('./client/userAutoLogout/', window.parent.userLoggedOut, id);        
        userLogout();
    };
    closeWindows();
    hideWindows(keepBoardOpen ? divMessageBoard : undefined);
    clearCounts();
    orderClear();
    searchBox1.value='';
    searchBox1.blur();
    userIndicMessage(messageClient.notUsed);
    if (!keepBoardOpen) keyboardFocusMain();
    return;
};
function resetAutoLogout(){
    clearTimeout(autoLogoutTimer);
    autoLogoutTimer = setTimeout(autoLogout,autoLogoutTime);
};

//---------------------- UI INTERACTIONS ----------------------//

function errorMessageShow() {
};
function generateRandomColor() {
    let maxVal = 0xFFFFFF; // 16777215
    let randomNumber = Math.random() * maxVal;
    randomNumber = Math.floor(randomNumber);
    randomNumber = randomNumber.toString(16);
    let randColor = randomNumber.padStart(6, 0);
    return `#${randColor.toUpperCase()}`
};

//---------------------- UI ELEMENTS ----------------------//

function monitorSwitch(fnc){    
    let fade = 0.3;
    userIndic.style.transition = 'opacity '+fade+'s';
    switch (fnc) {
        case 0:
            userIndic.style.opacity = '0';
            break;
        case 1:
            userIndic.style.opacity = '1';
            break;
        default:
            break;
    };
    return;    
};
