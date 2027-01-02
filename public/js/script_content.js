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
let deletingKioskOrder = false;
let orderConfirmWindow;
let orderBusy = false;
let userPageButton = document.getElementById("userPageButton");

//-----------------FUNCTIONAL GLOBALS-----------------//
let orderData = {};
let autoLogoutTimer;
window.productCard.bind(document.getElementById('productsDiv'), id => addItem(id));

//------------------------ ELEMENTS ------------------------//

// The field has no placeholder text or prompt; a blank one still tells CSS whether it holds text.
searchBox1.placeholder = ' ';
searchBox1.setAttribute('aria-label', messageClient.inputPlaceholder);

function updateSearchPlaceholder() {
    searchBox1.setAttribute('aria-label', messageClient.inputPlaceholder);
}

function keyboardFocusMain(){
    if(document.getElementById("postInput") == null){
        window.onkeydown = function (event) {
            if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || searchBox1.readOnly ||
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
    //     monitorSwitch(0)},250);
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
        clearAutoComplete(autoCompleteDiv);
        userIndicState(0, null);
        return;
    };
    // Typing takes the invitation down.
    if (userIndic.firstElementChild?.classList.contains('point')) userIndicMessage(messageClient.notUsed);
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
    searchClear.dataset.state = state;
    searchClear.setAttribute('aria-label', label);
}
if (searchClear) {
    updateClearLabel();
    // Keeps the on-screen keyboard open while pressing the button.
    searchClear.addEventListener('pointerdown', event => event.preventDefault());
    searchClear.addEventListener('click', clearName);
}
const searchBackspace = document.getElementById('searchBackspace');
if (searchBackspace) {
    searchBackspace.setAttribute('aria-label', document.documentElement.lang !== 'en' ? 'מחיקת תו' : 'Delete letter');
    searchBackspace.addEventListener('pointerdown', event => event.preventDefault());
    searchBackspace.addEventListener('click', backspaceName);
}
// Deletes the selection, or the letter before the caret, as the keyboard's key would.
function backspaceName() {
    searchBox1.focus();
    let { selectionStart: start, selectionEnd: end } = searchBox1;
    if (start === end) start -= Array.from(searchBox1.value.slice(0, end)).pop()?.length ?? 0;
    if (start === end) return;
    searchBox1.setRangeText('', start, end, 'end');
    searchBox1.dispatchEvent(new Event('input'));
};
function clearName() {
    endNameSession();
    searchBox1.focus();
};
// Removing a logged-in customer's name also ends their session and order.
function endNameSession() {
    clearFieldHint();
    if (currentUserLogged) {
        userLogout();
    } else {
        searchBox1.value = '';
        clearAutoComplete(autoCompleteDiv);
        userIndicMessage(messageClient.notUsed);
    }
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
// An open keyboard would cover the header animations.
divFullPage.addEventListener('pointerdown', function (event) {
    if (event.target.closest('#divHeader')) searchBox1.blur();
});
// A tap on the empty space between the header and the name field, including the scrolling messages,
// opens the keyboard. The header is left to its animations. Once logged in it is left alone, so the
// keyboard does not cover the products.
divFullPage.addEventListener('click', function (event) {
    const target = event.target;
    if (currentUserLogged || orderBusy || contentDiv.classList.contains('hidden') ||
        window.latestUiConfig?.usageCoach?.tapAbove === false ||
        target.closest('a, button, input, textarea, select, label, [role="button"], [onclick]') ||
        !(target === divFullPage || target.closest('#display, #divTopMenu, #divContent')) ||
        event.clientY < document.getElementById('divHeader').getBoundingClientRect().bottom ||
        event.clientY >= searchBox1.getBoundingClientRect().top) return;
    // Focusing a field that already has focus does not bring a closed keyboard back.
    searchBox1.blur();
    searchBox1.focus();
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
        showNameHint(tipText('notFoundText', messageClient.notExist || data.errorClient));
        window.nameInvite?.react?.('oops');
        clearAutoComplete(autoCompleteDiv);
        return;
    }
};
function showNameHint(message) {
    const old = document.getElementById('nameHint');
    // The same answer to the next letter stays put instead of blinking.
    if (old && old.textContent === message) {
        window.nameInvite?.stay?.(old);
        return;
    }
    old?.remove();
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
    const typed = searchBox1.value;
    for (let i = 0; i < names.length && i < maxAutoCompleteResults + 3; i++) {
        const { id, nick, near } = names[i];
        if (near && !names[i - 1]?.near) {
            const label = document.createElement("p");
            label.className = "autocompleteNear";
            label.textContent = window.latestUiConfig?.usageCoach?.nearText ||
                (document.documentElement.lang !== 'en' ? 'אולי התכוונתם?' : 'Did you mean?');
            autoCompleteDiv.appendChild(label);
        }
        const row = document.createElement("button");
        row.type = "button";
        row.className = near ? "autocomplete-items near" : "autocomplete-items";
        if (i % 2 === 0) { row.classList.add("autocomplete-itemsEven"); }
        row.dataset.initial = Array.from(nick)[0] || '';
        row.append(markTyped(nick, near ? '' : typed));
        row.setAttribute('id', id);
        autoCompleteDiv.appendChild(row);
        row.onclick = function () {
            userIndicState(3, id);
            searchBox1.value = nick;
            clearAutoComplete(autoCompleteDiv);
        };
    };
    // A whole name logs in by itself, unless it is also the beginning of someone else's.
    const [first, ...others] = names;
    if (typed && !first.near && (first.nick == typed || first.name == typed) &&
        !others.some(other => !other.near && other.nick.startsWith(typed))) {
        searchBox1.value = first.nick;
        userIndicState(3, first.id);
        clearAutoComplete(autoCompleteDiv);
        searchBox1.blur();
    } else {
        userIndicState(2, first.id);
    }
    if (searchBox1.value.length == 0) { userIndicState(0); };
    if (searchBox1.value == "") { clearAutoComplete(autoCompleteDiv); }
};
// The nick as one piece of text, with the typed letters marked.
function markTyped(nick, typed) {
    const plain = text => text.toLowerCase().replace(/[ךםןףץ]/g, letter => 'כמנפצ'['ךםןףץ'.indexOf(letter)]);
    const text = document.createElement('span');
    const at = typed ? plain(nick).indexOf(plain(typed)) : -1;
    if (at < 0) {
        text.textContent = nick;
        return text;
    }
    const mark = document.createElement('mark');
    mark.textContent = nick.slice(at, at + typed.length);
    text.append(nick.slice(0, at), mark, nick.slice(at + typed.length));
    return text;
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
// A signed-in customer's name only shows: the field takes no taps or typing until they leave.
function lockNameField(locked) {
    searchBox1.readOnly = locked;
    searchBox1.tabIndex = locked ? -1 : 0;
    if (locked) searchBox1.blur();
};
function userLogin(id) {
    currentUserLogged = null;
    lockNameField(false);
    id = JSON.stringify({ "id": id });
    postRequest('./client/userLogin/', window.parent.userLogged, id);
};
function userLogged(data) {
    if (data == null || data == '') {  return; }
    currentUserLogged = data;
    window.badgePick?.loadScores(data.id);
    lockNameField(true);
    updateClearLabel();
    // console.log(`CURRENT USER LOGGED: 
    // ${currentUserLogged.nick} , 
    // ${currentUserLogged.name} , 
    // ${currentUserLogged.account} ,
    // ${currentUserLogged.id}`);
    displayUserPageButton();
    userIndicLogged();    
    // The guide moves under the name field in the same frame, so the field never shifts.
    window.usageCoach?.sync?.();
    window.nameInvite?.react?.('welcome');
    resetAutoLogout();
};

function userLogout(){
    if(currentUserLogged!=null){
        let id = JSON.stringify({"id": currentUserLogged.id});
        postRequest('./client/userLogout/', window.parent.userLoggedOut, id);        
        currentUserLogged = null;
        lockNameField(false);
        hideUserPageButton();
        searchBox1.value = '';
        userIndicMessage(messageClient.notUsed);
        clearCounts();
        orderClear();
        closeWindows();
        window.usageCoach?.sync?.();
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
// While the name field is empty and nobody is logged in, a still sign invites people to write their name.
function userIndicMessage(message) {
    if (message === messageClient.notUsed) {
        if (!currentUserLogged && !searchBox1.value) {
            showIndicHint(tipText('inviteText', document.documentElement.lang !== 'en'
                ? 'כתבו כאן את השם שלכם' : 'Write your name here'), 'point');
            monitorSwitch(1);
            return;
        }
        dismissHint(document.getElementById('nameHint'));
        [...userIndic.children].forEach(dismissHint);
        return;
    }
    showIndicHint(message, message === messageClient.enterName ? 'choose' : '');
};
function stripEmoji(text) {
    return String(text ?? '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D\uFE0F]/gu, '').trim();
};
// A message as written on the design page, or the built-in one.
function tipText(key, fallback) {
    return window.latestUiConfig?.nameInvite?.[key]?.trim() || fallback;
};
// Fades a message away where that is set up, and otherwise removes it at once.
function dismissHint(element) {
    if (!element) return;
    if (window.nameInvite?.leave) window.nameInvite.leave(element);
    else element.remove();
};
// The hint pill above the name field; its icons are drawn in CSS, replacing the text's emojis.
function showIndicHint(message, state) {
    dismissHint(document.getElementById('nameHint'));
    const custom = state === 'choose' && tipText('chooseText', '');
    const text = stripEmoji(custom || message);
    const className = `indicHint ${state}`;
    const shown = userIndic.firstElementChild;
    // Rebuilding an identical hint on every keystroke would restart its animation.
    if (shown?.className === className && !shown.leaving && shown.innerText === text) return;
    let par = document.createElement("p");
    par.className = className;
    par.innerText = text;
    if (window.nameInvite?.leave) {
        // The old message fades behind the new one, which stays first.
        [...userIndic.children].forEach(dismissHint);
        userIndic.prepend(par);
    } else {
        userIndic.innerHTML = "";
        userIndic.append(par);
    }
    // Every tip comes in from the right.
    if (document.body.dataset.shopMotion !== 'off' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        par.animate?.([{ translate: '60% 0', opacity: 0 }, { translate: '0 0', opacity: 1 }],
            { duration: 450, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }
};
// Order errors point at what is missing instead of covering the page: the name field or the products.
let fieldHintTimer;
function showFieldHint(message, field) {
    clearFieldHint();
    message = tipText(field === 'name' ? 'needNameText' : 'needItemsText', message);
    window.nameInvite?.react?.('oops');
    void contentDiv.offsetWidth; // restart the animations on a repeated press
    if (field === 'name') {
        showIndicHint(message, 'error');
        monitorSwitch(1);
    } else {
        document.getElementById('itemsHint')?.remove();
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
    dismissHint(document.getElementById('itemsHint'));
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
    window.productCard.quantity(document.getElementById(`item${item}`), orderData[item]);
    return;
};
// Takes one back from the order.
function removeItem(item) {
    if (orderBusy || !orderData[item]) return;
    window.pubSound?.play('interaction');
    orderData[item] -= 1;
    if (!orderData[item]) delete orderData[item];
    if (typeof updateClearLabel === 'function') updateClearLabel();
    window.productCard.quantity(document.getElementById(`item${item}`), orderData[item] || 0);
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
        window.productCard.quantity(count.closest('.item'), 0);
    });
    return;
};
function orderComplete(content) {
    window.pubSound?.play('order');
    openMessageWindow(content, '', { card: true, duration: 6000 });
    userLogout();
    window.usageCoach?.react?.('sent');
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
let windowBackHandler;
// Only the newest window answers the browser's back button.
function onWindowBack(handler) {
    window.removeEventListener('popstate', windowBackHandler);
    windowBackHandler = handler;
    window.addEventListener('popstate', windowBackHandler);
}
function openUserPage(content) {
    removeStaleWindows();
    userPageButton.style.pointerEvents = "none";
    userWindow = document.createElement('div');
    userWindow.className = ("window");
    userWindow.setAttribute("id", "userPageWindow");
    userWindow.innerHTML = (content);
    document.body.appendChild(userWindow);
    divContent.classList.add("hidden");
    document.getElementById("windowButtons").className = ("windowbuttons");
    const closeWindowButton = document.getElementById("closeWindowButton");
    closeWindowButton.className = ("windowButton yes");
    const deleteOrderButton = document.getElementById("deleteOrderButton");
    deleteOrderButton.className = ("windowButton no");
    bindUserColor(currentUserLogged.id);
    bindUserSpotify(currentUserLogged.id);
    bindUserNick();
    getRequest('./client/windowIsOpen/',null,null);
    document.getElementById("userPageCloseButton").addEventListener('click', () => closeWindows());
    closeWindowButton.addEventListener('click', () => closeWindows());
    onWindowBack(() => closeWindows());
    deleteOrderButton.addEventListener('click', function () {
        return deleteLastOrderConfirm(currentUserLogged.id);
    });
    document.getElementById("userInfoTableDiv").addEventListener("scroll", resetAutoLogout);
};
// Replies that arrive after the window closed, or for another customer, are ignored.
function userPageActive(element, customerId) {
    return document.contains(element) && currentUserLogged?.id === customerId;
}
function bindUserColor(customerId) {
    const colorPicker = document.getElementById('userRgbPicker');
    window.createRgbPicker({ container: colorPicker, endpoint: '/client/rgb-color', customerId,
        active: () => userPageActive(colorPicker, customerId), text: colorPicker.dataset,
        notify: (message, saved) => {
            showOrderNotice(message, saved ? 'success' : 'warning');
            if (saved) applyUserColor();
        } });
}
function bindUserNick() {
    const field = document.getElementById("userInfoChangeNickText");
    const button = document.getElementById("userInfoChangeNickButton");
    field.addEventListener('input', resetAutoLogout);
    field.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); button.click(); }
    });
    button.addEventListener('click', function () {
        if (!field.value) return;
        const data = JSON.stringify({ "newNick": inputSanitize(field.value), "id": currentUserLogged.id });
        postRequest('./client/changeNick/', reply => showOrderNotice(reply.notice, reply.icon), data);
    });
}
function bindUserSpotify(spotifyCustomerId) {
    const spotifyForm = document.getElementById('userSpotifyForm');
    const spotifyInput = document.getElementById('userSpotifyInput');
    const spotifyPreference = document.getElementById('userSpotifyPreference');
    const spotifySave = spotifyForm.querySelector('button[type="submit"]');
    const spotifyStatus = document.getElementById('userSpotifyStatus');
    const spotifyPageActive = () => userPageActive(spotifyForm, spotifyCustomerId);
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
};
async function deleteLastOrderConfirm(id) {
    if (deleteOrderWindow?.isConnected && deleteOrderWindow.open) return;
    try {
        const response = await fetch('./client/deleteLastOrderConfirm/', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const content = await response.json();
        if (typeof content !== 'string') throw new Error('Invalid deletion confirmation');
        if (currentUserLogged?.id !== id || !document.contains(userWindow)) return;
        openDeleteOrderConfirm(content);
    } catch (error) {
        console.error('Unable to prepare order deletion:', error);
        if (currentUserLogged?.id === id) showOrderNotice(messageError.deletePrepareFailed);
    }
};
// Windows that are still fading out share element ids with the one about to open.
function removeStaleWindows() {
    document.querySelectorAll('.window').forEach(staleWindow => staleWindow.remove());
};
function openDeleteOrderConfirm(content){
    if (deleteOrderWindow?.isConnected && deleteOrderWindow.open) return;
    resetAutoLogout();
    deleteOrderWindow = document.createElement('dialog');
    deleteOrderWindow.className = 'window order-confirm-dialog';
    deleteOrderWindow.setAttribute('aria-labelledby', 'deleteOrderConfirmTitle');
    deleteOrderWindow.innerHTML = (content);
    document.body.appendChild(deleteOrderWindow);
    const customerId = currentUserLogged.id;
    deletingKioskOrder = false;
    window.orderReceipt.bindDeleteConfirm(deleteOrderWindow, closeDeleteOrderConfirm, () => deleteLastOrder(customerId));
    onWindowBack(closeDeleteOrderConfirm);
    deleteOrderWindow.showModal();
    deleteOrderWindow.querySelector('#deleteOrderConfirmButtonNo').focus();
};
function closeDeleteOrderConfirm() {
    if (deletingKioskOrder || !deleteOrderWindow?.open) return;
    deleteOrderWindow.close();
    deleteOrderWindow.remove();
    deleteOrderWindow = null;
    onWindowBack(() => closeWindows());
    userWindow.querySelector('#deleteOrderButton').focus();
}
async function deleteLastOrder(id) {
    if (deletingKioskOrder || !deleteOrderWindow?.open) return;
    deletingKioskOrder = true;
    const dialog = deleteOrderWindow;
    dialog.querySelectorAll('button').forEach(button => { button.disabled = true; });
    let content;
    try {
        const response = await fetch('./client/deleteLastOrder/', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        content = await response.json();
        if (typeof content !== 'string' && (!content || typeof content.notice !== 'string')) {
            throw new Error('Invalid deletion response');
        }
    } catch (error) {
        console.error('Order deletion outcome is uncertain:', error);
        if (currentUserLogged?.id === id && deleteOrderWindow === dialog && document.contains(dialog)) {
            const status = document.createElement('p');
            status.setAttribute('role', 'alert');
            status.textContent = messageError.deleteSubmitUncertain;
            dialog.appendChild(status);
        }
        return;
    }
    if (currentUserLogged?.id !== id || deleteOrderWindow !== dialog || !document.contains(dialog)) return;
    deletingKioskOrder = false;
    if (typeof content !== 'string') {
        const status = document.createElement('p');
        status.setAttribute('role', 'alert');
        status.textContent = content.notice;
        dialog.appendChild(status);
        dialog.querySelector('#deleteOrderConfirmButtonNo').disabled = false;
        dialog.querySelector('#deleteOrderConfirmCloseButton').disabled = false;
        return;
    }
    closeDeleteOrderConfirm();
    openDeleteOrderResults(content);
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
    orderClear();
    clearCounts();
    // Without focusing the name field, so a phone keyboard stays closed.
    endNameSession();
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
            // The invitation stays in view while the field is left alone.
            userIndic.style.opacity = userIndic.firstElementChild?.classList.contains('point') ? '1' : '0';
            break;
        case 1:
            userIndic.style.opacity = '1';
            break;
        default:
            break;
    };
    return;    
};
