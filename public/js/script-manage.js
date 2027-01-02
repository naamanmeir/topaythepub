var xhttp = new XMLHttpRequest();

var limit = 0; // throttle limiter for db

let products = [];


// ------------  REQUEST MANAGE FUNCTION -------------------------------------//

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
                if (parsedReponse.errorClient){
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

//-----------------------------UI-------------------------//
function navtab(select, buttonEl) {
    var i;
    var x = document.getElementsByClassName("page");
    for (i = 0; i < x.length; i++) {
        x[i].style.display = "none";
    }
    document.getElementById(select).style.display = "block";
    const buttons = document.querySelectorAll(".manageNavBtn[data-target]");
    buttons.forEach(btn => {
        btn.classList.remove("is-active");
        btn.setAttribute('aria-pressed', 'false');
    });
    const targetBtn = buttonEl || document.querySelector(`.manageNavBtn[data-target="${select}"]`);
    if (targetBtn) {
        targetBtn.classList.add("is-active");
        targetBtn.setAttribute('aria-pressed', 'true');
    }
    if (select === 'chatbot') loadBotConfig();
    if (select === 'accounting' && window.loadAccounting) window.loadAccounting();
    if (select === 'supply' && window.loadSupply) window.loadSupply();
    if (select === 'hardware' && window.loadHardwareDevices) window.loadHardwareDevices();
    if (select === 'hardware' && window.loadRgbStrips) window.loadRgbStrips();
    if (select === 'hardware' && window.loadSpotify) window.loadSpotify();
    if (select === 'interactions' && window.loadInteractions) window.loadInteractions();
    if (select === 'qrLogin' && window.loadQrLogins) window.loadQrLogins();
    if (window.setQrLiveActive) window.setQrLiveActive(select === 'qrLogin');
    if (select === 'media' && window.loadMediaLibrary) window.loadMediaLibrary();
    if (select === 'products' && typeof getItemImagesAsHtml === 'function') getItemImagesAsHtml();
    if (select === 'shopTheme' && typeof loadBackgroundImages === 'function') {
        loadBackgroundFolders();
        loadBackgroundImages();
    }
    if (select === 'personalSettings') loadPersonalSettings();
    if (select === 'uiPresets' && window.loadUiPresets) window.loadUiPresets();
    if ((select === 'shopTheme' || select === 'messages' || select === 'media') && window.loadAudioManager) window.loadAudioManager();
    setManageStatusActive(select === 'manage' || select === 'messages', select !== 'messages');
    if (select === 'manage') {
        loadUsageStatus();
        loadSystemStatus();
    }
};

let auditBefore = null;
let auditLoading = false;
async function loadAuditLog(more = false) {
    if (auditLoading) return;
    auditLoading = true;
    const list = document.getElementById('auditEntries');
    const status = document.getElementById('auditStatus');
    const refreshButton = document.getElementById('auditRefresh');
    const moreButton = document.getElementById('auditMore');
    status.textContent = 'טוען יומן פעולות...';
    refreshButton.disabled = true;
    moreButton.disabled = true;
    try {
        const response = await fetch('/manage/status/audit' + (more ? '?before=' + auditBefore : ''), { cache: 'no-store' });
        if (!response.ok) throw new Error('Unable to load audit log');
        const data = await response.json();
        if (!more) list.replaceChildren();
        data.entries.forEach(entry => {
            const row = document.createElement('li');
            const who = entry.actor && (entry.actor.staff || (entry.actor.customerId && 'לקוח #' + entry.actor.customerId)) || 'לא מזוהה';
            const attemptedUser = entry.attemptedUser && !entry.actor ? ' | שם משתמש: ' + entry.attemptedUser : '';
            const subject = entry.subjectId ? ' | לקוח/פריט #' + entry.subjectId : '';
            const order = entry.orderId ? ' | הזמנה #' + entry.orderId : '';
            const items = entry.items && entry.items.length ? ' | ' + entry.items.map(item => `#${item.id} × ${item.quantity}`).join(', ') : '';
            row.textContent = `${entry.time} | ${who}${attemptedUser} | ${entry.method} ${entry.action}${subject}${order}${items} | ${entry.status ?? '-'}${entry.outcome ? ' | ' + entry.outcome : ''}`;
            list.appendChild(row);
        });
        auditBefore = data.nextBefore;
        moreButton.hidden = auditBefore === null;
        status.textContent = data.entries.length ? '' : 'אין פעולות נוספות';
    } catch (error) {
        status.textContent = 'לא ניתן לטעון את יומן הפעולות. נסו שוב.';
    } finally {
        auditLoading = false;
        refreshButton.disabled = false;
        moreButton.disabled = false;
    }
}

document.getElementById('auditRefresh')?.addEventListener?.('click', () => loadAuditLog());
document.getElementById('auditMore')?.addEventListener?.('click', () => loadAuditLog(true));
document.getElementById('auditSection')?.addEventListener?.('toggle', event => {
    if (event.currentTarget.open) loadAuditLog();
});

function initBackToTop() {
    const btn = document.getElementById("manageBackToTop");
    if (!btn) {
        return;
    }
    const toggleVisibility = function () {
        const docHeight = Math.max(
            document.documentElement.scrollHeight,
            document.body ? document.body.scrollHeight : 0
        );
        const canScroll = docHeight > window.innerHeight + 10;
        if (canScroll) {
            btn.classList.add("is-visible");
            return;
        }
        btn.classList.remove("is-visible");
    };
    btn.addEventListener('click', function () {
        const scroller = document.scrollingElement || document.documentElement;
        if (scroller && typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: 0, behavior: 'smooth' });
        }
        if (document.body && typeof document.body.scrollTo === 'function') {
            document.body.scrollTo({ top: 0, behavior: 'smooth' });
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (scroller) {
            scroller.scrollTop = 0;
        }
        if (document.body) {
            document.body.scrollTop = 0;
        }
    });
    window.addEventListener('scroll', toggleVisibility, { passive: true });
    window.addEventListener('resize', toggleVisibility);
    toggleVisibility();
}

window.addEventListener('load', initBackToTop, false);
function addImgDropdown() {
    let imgDiv = document.getElementById("imgDiv");
};

//--------------USER SEARCH FUNCTIONS----------------------------//
const searchBox1 = document.getElementById("getUserByName");
searchBox1.addEventListener('focus', function () {
    searchBoxClear();
    if (searchBox1.value.length == 0) { userSearchMessage(0); };
    if (searchBox1.value.length > 0) { searchBox1.placeholder = (""); };
});
searchBox1.addEventListener('blur', function () {
    if (searchBox1.value == '' || searchBox1.value == null) { clientId = null; clientName = null; clientAccount = null; clientNick = null; };
    searchBoxClear();
});
searchBox1.addEventListener('input', function () {
    searchBoxClear();
    if (searchBox1.value.length == 0) { userSearchMessage(0); };
    if (searchBox1.value.length > 0) { searchBox1.placeholder = (""); };
    searchBox(searchBox1.value);
});

function searchBox(text) {
    let searchText = text;
    searchText = searchText.replace(/\\/g, '');
    searchText = searchText.replace(/\//g, '');
    searchText = searchText.replace(/[0-9]/g, '');
    searchText = searchText.replace(/\./g, '');
    searchText = searchText.replace(/\,/g, '');
    searchText = searchText.replace(/\`/g, '');
    searchText = searchText.replace(/\"/g, '');
    searchText = searchText.substring(0, 42);
    searchBox1.value = searchText;
    searchText = searchText.replace(/\'/g, "''");
    if (searchText == "") {
        userSearchMessage(0);
        searchText = "-";
    };
    if (limit == 0) {
        limit = 1;
        setTimeout(() => {
            limit = 0;
            searchQuery(searchText, searchBox);
        }, 150);
    };
};

function searchBoxClear() {
    const searchBox = document.getElementById("getUserByName");
    if (searchBox1.value.length == 0) { userSearchMessage(0); };
    if (searchBox.value == "") { userSearchMessage(0); };
};

function searchQuery(query, dest) {
    let clients;
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            if (this.response == (JSON.stringify("clear"))) {
                // console.log("CLEAR AUTOSEARCH");
                clients = null;
                clearAutoComplete(document.getElementById("autoComplete"));
                return;
            };
            clients = JSON.parse(this.response);
            if (searchBox1.value.length == 0 | searchBox1.value.length < 1) { userSearchMessage(0); };
            if (clients[0] == null) {
                userSearchMessage(1);
            };
            if (clients[0] != null) {
                userSearchMessage(2);
                // foundNames(query,clients,dest);
                autoComplete(clients);
            };
        };
    };
    if (query != "") {
        query = JSON.stringify(query);
        xhttp.open("POST", "/manage/searchNameManage/" + query, true);
        xhttp.send();
    } else {
        clients = null;
        clearAutoComplete(document.getElementById("autoComplete"));
    };
};

function foundNames(query, clients, dest) {
    names = [];
    for (i = 0; i < clients.length; i++) {
        names.push(clients[i].name);
    };
    autoComplete(clients);
    // autoComplete(names);
};

function autoComplete(clients) {
    const autoDiv = document.getElementById("autoComplete");
    clearAutoComplete(autoDiv);
    autoDiv.className = "autoCompleteSuggestions";
    for (i = 0; i < clients.length; i++) {
        const para = document.createElement("p");
        para.className = "autocomplete-items";
        if (i % 2 === 0) { para.classList.add("autocomplete-itemsEven"); }
        para.innerText = (clients[i].id + ": " + clients[i].name);
        const clientsSelected = [clients[i].id, clients[i].name, clients[i].account, clients[i].nick];
        autoDiv.appendChild(para);
        para.onclick = function () {
            copyTextToSearchBox(clientsSelected);
            clearAutoComplete(autoDiv);
        }
    };
    if (clients[0].name == searchBox1.value) {
        clearAutoComplete(autoDiv);
        document.getElementById("editNick").value = clients[0].nick;
        document.getElementById("editNumber").value = clients[0].account;
        document.getElementById("editName").value = clients[0].name;
        searchBox1.blur();
        userSearchMessage(3);
    };
    if (searchBox1.value.length == 0) { userSearchMessage(0); };
    if (searchBox1.value == "") { clearAutoComplete(autoDiv); }
};

function clearAutoComplete(autoDiv) {
    autoDiv.className = "autoCompleteNone";
    while (autoDiv.hasChildNodes()) {
        autoDiv.removeChild(autoDiv.firstChild);
    };
};

//--------------USER EDIT MANAGEMANENT FUNCTIONS----------------------------//

let clientId;
let clientName;
let clientAccount;
let clientNick;

function copyTextToSearchBox(clientsSelected) {
    clientId = clientsSelected[0];
    clientName = clientsSelected[1];
    clientAccount = clientsSelected[2];
    clientNick = clientsSelected[3];
    const searchBox = document.getElementById("getUserByName");
    searchBox.value = clientsSelected[1];
    document.getElementById("editName").value = clientsSelected[1];
    document.getElementById("editNick").value = clientsSelected[3];
    document.getElementById("editNumber").value = clientsSelected[2];
    userSearchMessage(3);
};

function userSearchMessage(select) {
    if (select == 0) {
        document.getElementById("editNick").value = "";
        document.getElementById("editNumber").value = "";
        document.getElementById("editName").value = "";
        document.getElementById("getUserByName").value = "";
        document.getElementById("getUserByName").className = ("searchBoxNoLogged");
        clientId = null;
        clientName = null;
        clientAccount = null;
        clientNick = null;
    }
    if (select == 1) {
        searchBox1.classList.remove("searchBoxNotOk");
        searchBox1.classList.remove("searchBoxOk");
        searchBox1.classList.add("searchBoxNotLogged");
    }
    if (select == 2) {
        searchBox1.classList.remove("searchBoxNotLogged");
        searchBox1.classList.remove("searchBoxOk");
        searchBox1.classList.add("searchBoxNotOk");
    }
    if (select == 3) {
        searchBox1.classList.remove("searchBoxNotLogged");
        searchBox1.classList.remove("searchBoxNotOk");
        searchBox1.classList.add("searchBoxOk");
    }
};

function getUserDetailsById() {
    xhttp.open("POST", "/manage/getUserDetails/" + clientId, true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            displayClientFields(this.response);
            return;
        }
    };
};

function displayClientFields(data, destNick, destNumber, destSmallName) {
    destName = document.getElementById("editNick");
    destNick = document.getElementById("editNumber");
    destNumber = document.getElementById("editName");
    data = JSON.parse(data);
    if (data == null || data[0] == null) { return ("DATA NULL") };
    let gotName = data[0].name;
    let gotNick = data[0].nick;
    let gotNumber = data[0].account;
    destName.value = gotName;
    destNick.value = gotNick;
    destNumber.value = gotNumber;
    clientEdit = gotName;
};

async function editClient(field, value) {
    if (clientId == null || clientId == "") {  return };
    if (value == null || value == '') {  return };
    const id = clientId;
    if (await window.uiConfirm("לערוך נתונים של משתמש?")) {
        value = document.getElementById(value).value;
        // console.log(field,value);
        let data = [id, field, value];
        xhttp.open("POST", "/manage/editClientFields/" + data, true);
        xhttp.send();
    };
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            editLog(this.response);
            return;
        }
    };
};

async function clientDeleteLastOrder() {
    if (clientId == null || clientId == "") { return };
    const id = clientId;
    if (await window.uiConfirm("למחוק רשימה אחרונה של משתמש?", { danger: true })) {
        xhttp.open("POST", "/manage/deleteLastOrder/" + id, true);
        xhttp.send();
    };
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            editLog(this.response);
            userSearchMessage(0);
            return;
        }
    };
};

function clientGetOrderHistory() {
    if (clientId == null) { return };
    xhttp.open("POST", "/manage/getUserOrders/" + clientId, true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            // editLog(JSON.parse(this.response));
            clientOrderHistory(JSON.parse(this.response));
            return;
        }
    };
};

function markQrOrder(row, order) {
    if (order.qr) row.lastElementChild.className = 'qrOrderCell';
};

function clientOrderHistory(data) {
    const table = document.createElement("table");
    const tableBody = document.createElement("tbody");
    const TR = document.createElement("tr");
    TR.innerHTML = ("<th>תג רשימה</th><th>נרשם בתאריך</th><th>פרטים</th><th>סך הכל</th><th>שם לקוח</th><th>כניסת QR</th>");
    tableBody.appendChild(TR);
    for (let i = 0; i < data.length; i++) {
        const row = document.createElement("tr");
        let clientRow = Object.values(data[i]);
        for (let j = 0; j < clientRow.length; j++) {
            const cell = document.createElement("td");
            let cellText = document.createTextNode(clientRow[j]);
            cell.appendChild(cellText);
            row.appendChild(cell);
        }
        markQrOrder(row, data[i]);
        row.setAttribute("dir", "rtl");
        if (i % 2 === 0) { row.setAttribute("style", "background-color:lightblue;") }
        tableBody.appendChild(row);
    }
    table.appendChild(tableBody);
    table.setAttribute("border", "1");
    table.setAttribute("align", "center");
    table.setAttribute("width", "100%");
    table.setAttribute("style", "font-size:larger");
    table.setAttribute("class", "tableStyle");
    openStaffTable(table, "טבלת חיובים");
};

function editLog(text) {
    // console.log(text);
    document.getElementById("editLog").innerText = text;
    document.getElementById("editName").value = '';
    document.getElementById("editNick").value = '';
    document.getElementById("editNumber").value = '';
    document.getElementById("getUserByName").value = '';
};

async function importNameListFile() {
    if (await window.uiConfirm("להכניס את כל הרשימה עכשיו? ")) {
        xhttp.open("POST", "./updateNameList/", true);
        xhttp.send();
    };
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            document.getElementById("addLog").innerText = this.response;
            return;
        }
    };
};

function insertName() {
    let newName = document.getElementById("insertName");
    let newNick = document.getElementById("insertNick");
    let newNumber = document.getElementById("insertNumber");
    let status = document.getElementById("insertUserStatus");
    if (newNick.value == '') { newNick.value = newName.value };
    if (newName.value == '' | newNick.value == '' | newNumber.value == '') { return }
    let newData = [newName.value, newNick.value, newNumber.value];
    newData = JSON.stringify(newData);
    newName.value = '';
    newNick.value = '';
    newNumber.value = '';
    xhttp.open("POST", "/manage/insertClient/" + newData, true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            document.getElementById("addLog").innerText = this.response;
            return;
        }
    };
};

function copyNameToNick() {
    if (document.getElementById("insertNick").value == '') {
        document.getElementById("insertNick").value = (document.getElementById("insertName").value);
    }
};

async function deleteClient() {
    if (clientId == null || clientId == '') { return };
    const id = clientId;
    const name = clientName;
    const nick = clientNick;
    if (await window.uiConfirm("למחוק את " + name + " ?", { danger: true })) {
        if (await window.uiConfirm("בטוח בטוח " + name + "," + nick + "," + id + " ???", { danger: true })) {
            xhttp.open("POST", "/manage/deleteClient/" + id, true);
            xhttp.send();
        }
    }
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            userSearchMessage(0);
            return;
        }
    };
};

// ------------------------------ FUNCTIONS TO RUN SERVER ACTIONS
async function placeOrder(orderPack) {
    xhttp.open("GET", "./order/" + orderPack, true);
    xhttp.send();
};

async function createTable() {
    xhttp.open("GET", "./retable/", true);
    xhttp.send();

    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            return;
        }
    };
};

// ------------------------------ PRODUCTS DATA EDIT ADD DELETE -----------------------------//

let draggedProductRow = null;
let hideOutOfStock = false;
let lastUndoAction = null;
let undoTimer = null;
let touchDragRow = null;
let touchDragActive = false;
let touchDragStartY = 0;

function normalizeImageFilename(imagePath) {
    if (!imagePath) {
        return "";
    }
    return imagePath.replace(/^\/?img\/items\//, "");
}

function buildProductRow(product) {
    const row = document.createElement("div");
    row.className = "productsRow";
    row.setAttribute("draggable", "true");
    row.dataset.id = product.itemid;
    row.dataset.image = product.itemimgpath || "";
    row.dataset.prevName = product.itemname || "";
    row.dataset.prevPrice = product.price || 0;
    row.dataset.prevStock = product.stock > 0 ? 1 : 0;
    row.dataset.prevOrder = product.itemorder || 1;

    const dragCell = document.createElement("div");
    dragCell.className = "cell dragCell";
    dragCell.dataset.label = "גרור";
    dragCell.innerHTML = '<span class="dragHandle">⋮⋮</span>';
    const dragHandle = dragCell.querySelector(".dragHandle");

    const orderCell = document.createElement("div");
    orderCell.className = "cell orderCell";
    orderCell.dataset.label = "סדר";
    const orderInput = document.createElement("input");
    orderInput.className = "productInput orderInput";
    orderInput.type = "number";
    orderInput.min = "1";
    orderInput.value = product.itemorder || 1;
    orderCell.appendChild(orderInput);

    const nameCell = document.createElement("div");
    nameCell.className = "cell nameCell";
    nameCell.dataset.label = "שם";
    const nameInput = document.createElement("input");
    nameInput.className = "productInput nameInput";
    nameInput.type = "text";
    nameInput.value = product.itemname || "";
    nameCell.appendChild(nameInput);

    const priceCell = document.createElement("div");
    priceCell.className = "cell priceCell";
    priceCell.dataset.label = "מחיר";
    const priceInput = document.createElement("input");
    priceInput.className = "productInput priceInput";
    priceInput.type = "number";
    priceInput.min = "0";
    priceInput.value = product.price || 0;
    priceCell.appendChild(priceInput);

    const stockCell = document.createElement("div");
    stockCell.className = "cell stockCell";
    stockCell.dataset.label = "בתפריט";
    const stockInput = document.createElement("input");
    stockInput.className = "stockInput";
    stockInput.type = "checkbox";
    stockInput.checked = product.stock > 0;
    stockCell.appendChild(stockInput);

    const imageCell = document.createElement("div");
    imageCell.className = "cell imageCell";
    imageCell.dataset.label = "תמונה";
    const image = document.createElement("img");
    image.className = "productImageThumb";
    if (product.itemimgpath && product.imageAvailable !== false) {
        image.src = "/img/items/" + encodeURIComponent(normalizeImageFilename(product.itemimgpath));
    }
    image.alt = "";
    const imageButton = document.createElement("button");
    imageButton.type = "button";
    imageButton.className = "product-image-button";
    imageButton.setAttribute("aria-label", "שינוי תמונה: " + (product.itemname || "מוצר"));
    imageButton.appendChild(image);
    imageButton.addEventListener("click", () => openProductImagePicker(row));
    imageCell.appendChild(imageButton);

    const actionsCell = document.createElement("div");
    actionsCell.className = "cell actionsCell";
    actionsCell.dataset.label = "פעולות";
    const deleteButton = document.createElement("button");
    deleteButton.className = "red productActionBtn";
    deleteButton.textContent = "מחיקה";
    actionsCell.appendChild(deleteButton);

    row.appendChild(dragCell);
    row.appendChild(orderCell);
    row.appendChild(nameCell);
    row.appendChild(priceCell);
    row.appendChild(stockCell);
    row.appendChild(imageCell);
    row.appendChild(actionsCell);

    nameInput.addEventListener("change", () => updateProductRow(row, false));
    priceInput.addEventListener("change", () => updateProductRow(row, false));
    orderInput.addEventListener("change", () => updateProductRow(row, false));
    stockInput.addEventListener("change", () => updateProductRow(row, false));
    deleteButton.addEventListener("click", () => deleteProductById(product.itemid, product.itemname));

    row.addEventListener("dragstart", onProductDragStart);
    row.addEventListener("dragover", onProductDragOver);
    row.addEventListener("drop", onProductDrop);
    row.addEventListener("dragend", onProductDragEnd);
    if (dragHandle) {
        dragHandle.addEventListener("touchstart", onProductTouchStart, { passive: false });
    }

    return row;
}

function onProductTouchStart(event) {
    if (!event.touches || event.touches.length !== 1) {
        return;
    }
    const row = event.currentTarget.closest(".productsRow");
    if (!row) {
        return;
    }
    touchDragStartY = event.touches[0].clientY;
    touchDragActive = true;
    touchDragRow = row;
    touchDragRow.classList.add("dragging");
    document.body.classList.add("dragging-products");
    document.addEventListener("touchmove", onProductTouchMove, { passive: false });
    document.addEventListener("touchend", onProductTouchEnd);
    document.addEventListener("touchcancel", onProductTouchEnd);
    event.preventDefault();
}

function onProductTouchMove(event) {
    if (!touchDragActive || !touchDragRow) {
        return;
    }
    const touch = event.touches && event.touches[0];
    if (!touch) {
        return;
    }
    if (Math.abs(touch.clientY - touchDragStartY) < 2) {
        event.preventDefault();
        return;
    }
    const target = document.elementFromPoint(touch.clientX, touch.clientY);
    const targetRow = target ? target.closest(".productsRow") : null;
    if (targetRow && targetRow !== touchDragRow) {
        const rect = targetRow.getBoundingClientRect();
        const shouldInsertAfter = (touch.clientY - rect.top) > rect.height / 2;
        const parent = targetRow.parentNode;
        if (shouldInsertAfter) {
            parent.insertBefore(touchDragRow, targetRow.nextSibling);
        } else {
            parent.insertBefore(touchDragRow, targetRow);
        }
    }
    event.preventDefault();
}

function onProductTouchEnd() {
    if (!touchDragRow) {
        return;
    }
    touchDragRow.classList.remove("dragging");
    touchDragRow = null;
    touchDragActive = false;
    document.body.classList.remove("dragging-products");
    document.removeEventListener("touchmove", onProductTouchMove);
    document.removeEventListener("touchend", onProductTouchEnd);
    document.removeEventListener("touchcancel", onProductTouchEnd);
    updateProductOrdersFromDom();
}

function renderProductRows(productList) {
    const tableBody = document.getElementById("productsTableBody");
    if (!tableBody) {
        return;
    }
    tableBody.innerHTML = "";
    const filtered = hideOutOfStock
        ? productList.filter(product => product.stock > 0)
        : productList;
    filtered.forEach(product => {
        tableBody.appendChild(buildProductRow(product));
    });
}

function onProductDragStart(event) {
    draggedProductRow = event.currentTarget;
    event.dataTransfer.effectAllowed = "move";
    setTimeout(() => {
        draggedProductRow.classList.add("dragging");
    }, 0);
}

function onProductDragOver(event) {
    event.preventDefault();
    const targetRow = event.currentTarget;
    if (!draggedProductRow || targetRow === draggedProductRow) {
        return;
    }
    const rect = targetRow.getBoundingClientRect();
    const shouldInsertAfter = (event.clientY - rect.top) > rect.height / 2;
    const parent = targetRow.parentNode;
    if (shouldInsertAfter) {
        parent.insertBefore(draggedProductRow, targetRow.nextSibling);
    } else {
        parent.insertBefore(draggedProductRow, targetRow);
    }
}

function onProductDrop(event) {
    event.preventDefault();
}

function onProductDragEnd() {
    if (!draggedProductRow) {
        return;
    }
    draggedProductRow.classList.remove("dragging");
    draggedProductRow = null;
    updateProductOrdersFromDom();
}

function updateProductOrdersFromDom() {
    const rows = document.querySelectorAll("#productsTableBody .productsRow");
    rows.forEach((row, index) => {
        const orderInput = row.querySelector(".orderInput");
        const newOrder = index + 1;
        if (orderInput && Number(orderInput.value) !== newOrder) {
            orderInput.value = newOrder;
            updateProductRow(row, true);
        }
    });
}

function updateProductRow(row, silent) {
    if (!row) {
        return;
    }
    const prevState = {
        name: row.dataset.prevName || "",
        price: row.dataset.prevPrice || 0,
        stock: row.dataset.prevStock || 0,
        order: row.dataset.prevOrder || 1,
        image: row.dataset.image || ""
    };
    const id = row.dataset.id;
    const name = row.querySelector(".nameInput").value.trim();
    const price = row.querySelector(".priceInput").value;
    const order = row.querySelector(".orderInput").value;
    const stock = row.querySelector(".stockInput").checked ? 1 : 0;
    const image = normalizeImageFilename(row.dataset.image || "");
    const data = [id, name, price, image, stock, order];
    sendProductUpdate(data, silent);

    row.dataset.prevName = name;
    row.dataset.prevPrice = price;
    row.dataset.prevStock = stock;
    row.dataset.prevOrder = order;

    if (!silent) {
        showUndoToast("בוצע עדכון למוצר", () => undoProductChange(row, prevState));
    }
}

function sendProductUpdate(data, silent) {
    const req = new XMLHttpRequest();
    req.open("POST", "/manage/editProduct/" + data, true);
    req.send();
    req.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            if (!silent) {
                const log = document.getElementById("productsEditLog");
                if (log) {
                    log.innerText = this.response;
                }
            }
            return;
        }
    };
}

function showUndoToast(message, undoAction) {
    const toast = document.getElementById("productUndoToast");
    const messageEl = document.getElementById("undoMessage");
    if (!toast || !messageEl) {
        return;
    }
    messageEl.textContent = message;
    lastUndoAction = undoAction;
    toast.classList.add("show");
    if (undoTimer) {
        clearTimeout(undoTimer);
    }
    undoTimer = setTimeout(() => {
        hideUndoToast();
    }, 5000);
}

function hideUndoToast() {
    const toast = document.getElementById("productUndoToast");
    if (!toast) {
        return;
    }
    toast.classList.remove("show");
    lastUndoAction = null;
}

function undoLastProductChange() {
    if (lastUndoAction) {
        lastUndoAction();
    }
    hideUndoToast();
}

function undoProductChange(row, prevState) {
    if (!row) {
        return;
    }
    row.querySelector(".nameInput").value = prevState.name;
    row.querySelector(".priceInput").value = prevState.price;
    row.querySelector(".orderInput").value = prevState.order;
    row.querySelector(".stockInput").checked = Number(prevState.stock) > 0;
    row.dataset.prevName = prevState.name;
    row.dataset.prevPrice = prevState.price;
    row.dataset.prevStock = prevState.stock;
    row.dataset.prevOrder = prevState.order;
    updateProductRow(row, true);
}

let productImagePickerRow = null;
let productImageSources = [];

function filterProductImages(prefix) {
    const records = productImageSources.map(element => ({
        name: element.dataset.filename,
        path: element.dataset.filename,
        modified: element.dataset.modified ? Number(element.dataset.modified) : null,
        bytes: element.dataset.bytes ? Number(element.dataset.bytes) : null,
        element
    }));
    const filtered = window.filterAndSortImages(records, window.readImageFilters(prefix));
    document.getElementById(prefix + 'Count').textContent = filtered.length + ' מתוך ' + records.length + ' תמונות';
    return filtered.map(image => image.element);
}

// The first entry lists the product images themselves; other folders are read from the media library.
const productImageFolders = [['items', 'תמונות מוצרים'], ['', 'כל התיקיות'], ['library', 'library'],
    ['photobot', 'photobot'], ['posts', 'posts'], ['outro', 'outro'], ['bgAnim', 'bgAnim'], ['abirim', 'abirim']];
let creationFolderImages = [];
let creationImagePath = '';
let creationFolderRequest = 0;

async function fetchFolderImages(folder) {
    const response = await fetch('/manage/media', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(`HTTP ${response.status}`);
    return data.images.filter(image => !folder || image.path.startsWith(folder + '/'));
}

function renderFolderImages(prefix, images, container, selectedPath, onPick) {
    const records = images.map(image => ({ ...image, modified: Date.parse(image.modified), source: image }));
    const visible = window.filterAndSortImages(records, window.readImageFilters(prefix));
    document.getElementById(prefix + 'Count').textContent = visible.length + ' מתוך ' + records.length + ' תמונות';
    document.getElementById(container).replaceChildren(...visible.map(({ source }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'imgSelector';
        button.title = source.path;
        button.setAttribute('aria-label', source.path);
        const selected = source.path === selectedPath;
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-pressed', String(selected));
        const image = document.createElement('img');
        image.src = source.url;
        image.alt = '';
        image.loading = 'lazy';
        button.append(image);
        button.addEventListener('click', () => onPick(source.path));
        return button;
    }));
}

async function loadCreationImageFolder() {
    const sequence = ++creationFolderRequest;
    const folder = document.getElementById('productImagesFolder').value;
    const isItems = folder === 'items';
    document.getElementById('imgDiv').hidden = !isItems;
    document.getElementById('imgFolderDiv').hidden = isItems;
    creationFolderImages = [];
    if (isItems) return updateProductImageView();
    renderCreationFolder();
    try {
        const images = await fetchFolderImages(folder);
        if (sequence !== creationFolderRequest) return;
        creationFolderImages = images;
        renderCreationFolder();
    } catch (error) {
        if (sequence !== creationFolderRequest) return;
        console.error('Unable to load image folder:', error);
        document.getElementById('productsLog').textContent = 'לא ניתן לטעון את תיקיית התמונות. נסו שוב.';
    }
}

function renderCreationFolder() {
    renderFolderImages('productImages', creationFolderImages, 'imgFolderDiv',
        creationImagePath || (imgSelect ? 'items/' + imgSelect : ''), selectCreationImage);
}

// Images outside the items folder are copied there only when the product is created.
function selectCreationImage(path) {
    const direct = /^items\/[^/]+$/.test(path);
    creationImagePath = direct ? '' : path;
    imgSelect = direct ? path.slice('items/'.length) : '';
    document.querySelectorAll('#imgDiv .imgSelector').forEach(element => {
        const selected = element.dataset.filename === imgSelect;
        element.classList.toggle('selected', selected);
        element.setAttribute('aria-pressed', String(selected));
    });
    updateSelectedImageLabel(direct ? imgSelect : path);
    renderCreationFolder();
}

function updateProductImageView() {
    if (document.getElementById('productImagesFolder').value !== 'items') return renderCreationFolder();
    const visible = filterProductImages('productImages');
    const visibleSet = new Set(visible);
    productImageSources.forEach(image => { image.hidden = !visibleSet.has(image); });
    document.getElementById('imgDiv').append(...visible);
}

function openProductImagePicker(row) {
    const dialog = document.getElementById("productImageDialog");
    if (dialog.dataset.saving) {
        document.getElementById("productsEditLog").textContent = "עדכון תמונה מתבצע";
        return;
    }
    productImagePickerRow = row;
    const options = document.getElementById("productImageOptions");
    const error = document.getElementById("productImageError");
    options.replaceChildren();
    error.textContent = "";
    if ((document.getElementById('productDialogFolder')?.value || 'items') !== 'items') {
        renderDialogFolder();
        if (!dialog.open) dialog.showModal();
        return;
    }
    const images = filterProductImages('productDialog');
    if (!images.length) {
        error.textContent = productImageSources.length ? "לא נמצאו תמונות מתאימות" : "אין תמונות זמינות לבחירה";
    }
    images.forEach(source => {
        const button = source.cloneNode(true);
        button.hidden = false;
        const selected = source.dataset.filename === normalizeImageFilename(row.dataset.image);
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
        button.addEventListener("click", () => saveProductImage(row, source.dataset.filename, false));
        options.appendChild(button);
    });
    if (!dialog.open) dialog.showModal();
}

let dialogFolderImages = [];
let dialogFolderRequest = 0;

async function loadDialogImageFolder() {
    const sequence = ++dialogFolderRequest;
    const folder = document.getElementById('productDialogFolder').value;
    dialogFolderImages = [];
    openProductImagePicker(productImagePickerRow);
    if (folder === 'items') return;
    try {
        const images = await fetchFolderImages(folder);
        if (sequence !== dialogFolderRequest) return;
        dialogFolderImages = images;
        renderDialogFolder();
    } catch (error) {
        if (sequence !== dialogFolderRequest) return;
        console.error('Unable to load image folder:', error);
        document.getElementById('productImageError').textContent = 'לא ניתן לטעון את תיקיית התמונות. נסו שוב.';
    }
}

function renderDialogFolder() {
    const row = productImagePickerRow;
    renderFolderImages('productDialog', dialogFolderImages, 'productImageOptions',
        'items/' + normalizeImageFilename(row.dataset.image), path => pickDialogImage(row, path));
}

// Products can only use images from the items folder, so others are copied there first.
async function pickDialogImage(row, path) {
    if (/^items\/[^/]+$/.test(path)) return saveProductImage(row, path.slice('items/'.length), false);
    const dialog = document.getElementById('productImageDialog');
    if (dialog.dataset.saving) return;
    dialog.dataset.saving = 'true';
    dialog.querySelectorAll('button').forEach(button => { button.disabled = true; });
    let filename;
    try {
        filename = await copyImageToItems(path);
    } catch (error) {
        console.error('Unable to copy product image:', error);
        document.getElementById('productImageError').textContent = 'לא ניתן להעתיק את התמונה, המוצר לא עודכן.';
        return;
    } finally {
        delete dialog.dataset.saving;
        dialog.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
    await saveProductImage(row, filename, false);
    getItemImagesAsHtml();
}

async function saveProductImage(row, filename, isUndo) {
    const dialog = document.getElementById("productImageDialog");
    const error = document.getElementById("productImageError");
    const log = document.getElementById("productsEditLog");
    const previous = normalizeImageFilename(row.dataset.image);
    if (filename === previous) {
        if (dialog.open) dialog.close();
        return;
    }
    const controls = Array.from(row.querySelectorAll("input, button"));
    const disabled = controls.map(control => control.disabled);
    controls.forEach(control => { control.disabled = true; });
    dialog.dataset.saving = "true";
    dialog.querySelectorAll("button").forEach(button => { button.disabled = true; });
    error.textContent = "";
    let failureMessage = "לא ניתן לעדכן את תמונת המוצר";
    try {
        const response = await fetch("/manage/product-image/" + encodeURIComponent(row.dataset.id), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ filename })
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
            failureMessage = result.message || failureMessage;
            throw new Error(failureMessage);
        }
        const imagePath = "img/items/" + filename;
        row.dataset.image = imagePath;
        row.querySelector(".productImageThumb").src = "/img/items/" + encodeURIComponent(filename);
        const product = products.find(item => String(item.itemid) === row.dataset.id);
        if (product) {
            product.itemimgpath = imagePath;
            product.imageAvailable = true;
        }
        const currentRow = Array.from(document.querySelectorAll("#productsTableBody .productsRow"))
            .find(item => item.dataset.id === row.dataset.id);
        if (currentRow && currentRow !== row) {
            currentRow.dataset.image = imagePath;
            currentRow.querySelector(".productImageThumb").src = "/img/items/" + encodeURIComponent(filename);
        }
        log.textContent = result.message;
        if (dialog.open) dialog.close();
        if (!isUndo) {
            showUndoToast("תמונת המוצר עודכנה", () => saveProductImage(row, previous, true));
        }
    } catch (err) {
        console.error("Error updating product image:", err);
        if (dialog.open) error.textContent = failureMessage;
        log.textContent = failureMessage;
    } finally {
        controls.forEach((control, index) => { control.disabled = disabled[index]; });
        delete dialog.dataset.saving;
        dialog.querySelectorAll("button").forEach(button => { button.disabled = false; });
    }
}

function toggleHideOutOfStock(input) {
    hideOutOfStock = input.checked;
    renderProductRows(products);
}

function quickAddProduct() {
    const nameInput = document.getElementById("quickProductName");
    const priceInput = document.getElementById("quickProductPrice");
    if (!nameInput || !priceInput) {
        return;
    }
    const name = nameInput.value.trim();
    const price = priceInput.value.trim();
    if (!name || !price) {
        return;
    }
    if (!imgSelect) {
        imgSelect = getDefaultImageFilename();
    }
    if (!imgSelect) {
        window.uiAlert("בחר תמונה למוצר");
        return;
    }
    const insertName = document.getElementById("insertProduct");
    const insertPrice = document.getElementById("insertPrice");
    if (insertName && insertPrice) {
        insertName.value = name;
        insertPrice.value = price;
    }
    insertProduct();
    nameInput.value = "";
    priceInput.value = "";
}

function getDefaultImageFilename() {
    const firstImage = document.querySelector("#imgDiv .imgSelector");
    return firstImage ? firstImage.dataset.filename : "";
}

function scrollToImagePicker() {
    const imgDiv = document.getElementById("imgDiv");
    if (imgDiv) {
        document.querySelector(".addProduct").open = true;
        imgDiv.closest("details").open = true;
        imgDiv.scrollIntoView({ behavior: "smooth", block: "center" });
    }
}

function showProductSection(selector) {
    const section = document.querySelector(selector);
    if (section) {
        window.showManageSection(section);
        section.scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

function scrollToAddProduct() {
    showProductSection('.addProduct');
}

function showProductList() {
    showProductSection('.productManager');
}

async function deleteProductById(id, name) {
    if (!id) {
        return;
    }
    if (!await window.uiConfirm("למחוק " + name + "?", { danger: true })) {
        return;
    }
    const req = new XMLHttpRequest();
    req.open("POST", "/manage/deleteProduct/" + id, true);
    req.send();
    req.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            const log = document.getElementById("productsEditLog");
            if (log) {
                log.innerText = this.response;
            }
            getProducts();
            return;
        }
    };
}

async function getAllData(scope) {
    let itemsBought;
    // itemsBought = await this.getItemsBought().then((buys) => {return (buys)});   
    // console.log(itemsBought);
    xhttp.open("POST", "/manage/getAllData/" + scope, true);
    xhttp.send();
    xhttp.onreadystatechange = async function () {
        if (this.readyState == 4 && this.status == 200) {
            // console.log(this.response);
            let allData = this.response;
            if (scope == 1) {
                showOrdersTable(JSON.parse(this.response));
            }
            if (scope == 2) {
                showClientsTable(JSON.parse(this.response));
            }
            if (scope == 3) {
                showClientsTable(JSON.parse(this.response));
            }
            if (scope == 4) {
                showAccountTable((JSON.parse(allData, itemsBought)));
            }
            return;
        }
    };
};

let productImagesRequest = 0;
let pendingProductImage = '';
async function getItemImagesAsHtml(){
    const sequence = ++productImagesRequest;
    try {
        const response = await fetch('/manage/getItemImgs/', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const content = await response.text();
        if (sequence === productImagesRequest) displayItemImagesInDiv(content);
    } catch (error) {
        if (sequence !== productImagesRequest) return;
        console.error('Unable to load product images:', error);
        document.getElementById('productsLog').textContent = 'לא ניתן לטעון תמונות מוצרים. נסו לפתוח את לשונית המוצרים שוב.';
    }
};

function displayItemImagesInDiv(content){    
    let imgDiv = document.getElementById('imgDiv');
    imgDiv.innerHTML = content;
    const images = imgDiv.querySelectorAll('.imgSelector');
    images.forEach(image => {
        image.addEventListener('click', () => setSelectedImage(image, image.dataset.filename));
    });
    const requested = pendingProductImage || imgSelect;
    const selected = Array.from(images).find(image => image.dataset.filename === requested) ||
        (pendingProductImage || creationImagePath ? null : images[0]);
    if (selected) {
        imgDiv.prepend(selected);
        setSelectedImage(selected, selected.dataset.filename);
        pendingProductImage = '';
    } else if (pendingProductImage) {
        imgSelect = '';
        updateSelectedImageLabel('');
        document.getElementById('productsLog').textContent = 'התמונה הועתקה אך אינה מופיעה ברשימת המוצרים. רעננו ונסו שוב.';
    }
    productImageSources = Array.from(imgDiv.querySelectorAll('.imgSelector'));
    updateProductImageView();
    const dialog = document.getElementById('productImageDialog');
    if (dialog.open && !dialog.dataset.saving && productImagePickerRow && productImagePickerRow.isConnected) {
        openProductImagePicker(productImagePickerRow);
    }
    return;
}

function selectNewProductImage(filename) {
    pendingProductImage = filename;
    imgSelect = '';
    creationImagePath = '';
    updateSelectedImageLabel('');
    document.getElementById('productImagesSearch').value = '';
    document.getElementById('productImagesType').value = '';
    document.getElementById('productImagesFolder').value = 'items';
    loadCreationImageFolder();
    window.showManageSection(document.querySelector('.addProduct'));
    document.querySelector('.addProduct .image-pool').open = true;
    document.getElementById('productsLog').textContent = 'התמונה הועתקה ונבחרה למוצר חדש. אפשר גם לבחור אותה בעריכת מוצר קיים.';
    navtab('products');
}

async function getItemsBought() {
    xhttp.open("GET", "/manage/getItemsBought/", false);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            itemsBought = this.response;
            return itemsBought;
        }
    };
};

async function getProducts() {
    xhttp.open("GET", "/manage/getProducts/", true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            // console.log(this.response);
            products = JSON.parse(this.response);
            let selectBar = document.getElementById("selectProduct");
            if (selectBar) {
                while (selectBar.childElementCount > 1) {
                    selectBar.removeChild(selectBar.lastChild);
                };
            }
            // console.log(products);
            renderProductRows(products);
            products.forEach(table => {
                if (!selectBar) {
                    return;
                }
                var opt = document.createElement("option");
                opt.value = table.itemname;
                opt.innerHTML = table.itemname;
                selectBar.appendChild(opt);
            });
            return;
        }
    };
};


let imgSelect;
function setSelectedImage(imgEl, filename) {
    const images = document.querySelectorAll("#imgDiv .imgSelector");
    images.forEach(element => {
        element.classList.remove("selected");
        element.setAttribute("aria-pressed", "false");
    });
    imgEl.classList.add("selected");
    imgEl.setAttribute("aria-pressed", "true");
    imgSelect = filename;
    creationImagePath = '';
    updateSelectedImageLabel(filename);
}

function updateSelectedImageLabel(filename) {
    const label = document.getElementById("selectedImageLabel");
    if (!label) {
        return;
    }
    label.textContent = filename ? ("תמונה נבחרת: " + filename) : "תמונה נבחרת: -";
}

async function copyImageToItems(path) {
    const response = await fetch('/manage/media/duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, folder: 'items' })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(`HTTP ${response.status}`);
    return data.image.path.slice('items/'.length);
}

async function insertProduct() {
    let newItem = document.getElementById("insertProduct");
    let newPrice = document.getElementById("insertPrice");
    // let newStock = document.getElementById("insertStock");
    let newStock = {value: 10}
    let newImg = imgSelect;
    const source = creationImagePath;
    if (newItem.value == '' || newPrice.value == '' || (!newImg && !source)) { return };
    const newData = [newItem.value, newPrice.value, newImg, newStock.value];
    if (!await window.uiConfirm("להכניס מוצר?")) { return };
    newItem.value = '';
    newPrice.value = '';
    if (source) {
        try {
            newData[2] = await copyImageToItems(source);
        } catch (error) {
            console.error('Unable to copy product image:', error);
            newItem.value = newData[0];
            newPrice.value = newData[1];
            document.getElementById("productsLog").textContent = 'לא ניתן להעתיק את התמונה, המוצר לא נוצר.';
            return;
        }
        creationImagePath = '';
        imgSelect = newData[2];
        updateSelectedImageLabel(imgSelect);
        getItemImagesAsHtml();
    }
    xhttp.open("POST", "/manage/insertProduct/" + JSON.stringify(newData), true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            document.getElementById("productsLog").innerText = this.response;
            getProducts();
            return;
        }
    };
};


// ------------------------------------------------------------------------------------- //

function showOrdersTable(data) {
    const table = document.createElement("table");
    const tableBody = document.createElement("tbody");
    const TR = document.createElement("tr");
    TR.innerHTML = ("<th>תג עסקה</th><th>נרשם בתאריך</th><th>פרטים</th><th>סך הכל</th><th>תג משתמש</th><th>שם רשום</th><th>כניסת QR</th>");
    tableBody.appendChild(TR);
    for (let i = 0; i < data.length; i++) {
        const row = document.createElement("tr");
        let clientRow = Object.values(data[i]);
        for (let j = 0; j < clientRow.length; j++) {
            const cell = document.createElement("td");
            let cellText = document.createTextNode(clientRow[j]);
            cell.appendChild(cellText);
            row.appendChild(cell);
        }
        markQrOrder(row, data[i]);
        row.setAttribute("dir", "rtl");
        if (i % 2 === 0) { row.setAttribute("style", "background-color:lightblue;") }
        tableBody.appendChild(row);
    }
    table.appendChild(tableBody);
    table.setAttribute("border", "1");
    table.setAttribute("align", "center");
    table.setAttribute("width", "100%");
    table.setAttribute("style", "font-size:larger");
    table.setAttribute("class", "tableStyle");
    openStaffTable(table, "טבלת חיובים");
};

function showClientsTable(data) {
    const table = document.createElement("table");
    const tableBody = document.createElement("tbody");
    const TR = document.createElement("tr");
    TR.innerHTML = ("<th>תג משתמש</th><th>נרשם בתאריך</th><th>סכום בחשבון</th><th>מספר חשבון</th><th>שם רשום</th><th>כינוי</th>");
    tableBody.appendChild(TR);
    for (let i = 0; i < data.length; i++) {
        const row = document.createElement("tr");
        let clientRow = Object.values(data[i]);
        for (let j = 0; j < clientRow.length; j++) {
            const cell = document.createElement("td");
            let cellText = document.createTextNode(clientRow[j]);
            cell.appendChild(cellText);
            row.appendChild(cell);
        }
        row.setAttribute("dir", "rtl");
        if (i % 2 === 0) { row.setAttribute("style", "background-color:lightblue;") }
        tableBody.appendChild(row);
    }
    table.appendChild(tableBody);
    table.setAttribute("border", "1");
    table.setAttribute("align", "center");
    table.setAttribute("width", "100%");
    table.setAttribute("style", "font-size:larger");
    table.setAttribute("class", "tableStyle");
    openStaffTable(table, "טבלת חיובים");
};

function showAccountTable(data, itemsBought) {
    let div = document.createElement("div");
    div.classList.add("reportTableDiv");
    // div.setAttribute("dir","rtl");
    div.setAttribute("border", "1");
    div.setAttribute("align", "center");
    div.setAttribute("width", "100%");
    div.setAttribute("style", "font-size:xx-large");
    div.setAttribute("class", "tableStyle");
    const table = document.createElement("table");
    const tableBody = document.createElement("tbody");
    const TR = document.createElement("tr");
    let header = document.createElement("p");
    let headerText = document.createTextNode("דוח לתקופה נוכחית תאריכים יוספו בהמשך");
    header.appendChild(headerText);
    // console.log(itemsBought);
    let itemsText;
    itemsText = document.createTextNode(" משהוים נלקחו מהמקרר : " + ", מרקים נלגמו : ");
    // div.appendChild(header);
    // div.appendChild(itemsText);
    TR.innerHTML = ("<th>סכום</th><th>פרטים</th><th>שם לקוח</th><th>מס. לקוח</th>");
    tableBody.appendChild(TR);
    for (let i = 0; i < data.length; i++) {
        const row = document.createElement("tr");
        let clientRow = Object.values(data[i]);
        for (let j = 0; j < clientRow.length; j++) {
            if (j == 2) { clientRow[j] = clientRow[j] };
            const cell = document.createElement("td");
            let cellText;
            if (j == 0) { cellText = document.createTextNode(clientRow[j] + " ₪"); }
            if (j == 1) { cellText = document.createTextNode("פאב " + clientRow[j]); }
            if (j > 1) { cellText = document.createTextNode(clientRow[j]); }
            cell.appendChild(cellText);
            row.appendChild(cell);
        }
        row.setAttribute("dir", "rtl");
        if (i % 2 === 0) { row.setAttribute("style", "background-color:lightblue;") }
        tableBody.appendChild(row);
    }
    table.appendChild(tableBody);
    table.setAttribute("border", "1");
    table.setAttribute("align", "center");
    table.setAttribute("width", "100%");
    table.setAttribute("style", "font-size:xx-large");
    table.setAttribute("class", "tableStyle");
    openStaffTable(table, "טבלת חיובים");
};

async function backupTable() {
    if (!await window.uiConfirm("לשמור גיבוי מאומת של כל הלקוחות וההזמנות?")) return;
    try {
        const response = await fetch('/manage/backupTable/', { method: 'POST' });
        if (!response.ok) throw new Error(`יצירת הגיבוי נכשלה (${response.status}). לא אופסו יתרות.`);
        await window.uiAlert(await response.text());
        navtab('accounting');
    } catch (error) {
        window.uiAlert(error.message);
    }
};

function requestReportArchive() {
    let selectBar = document.getElementById("reportArchive");
    data = selectBar.value;
    xhttp.open("POST", "/manage/requestReportArchive/" + data, true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            showAccountTable(JSON.parse(this.response));
            return;
        }
    };
};

function getReportArchiveList() {
    xhttp.open("GET", "/manage/getListOfArchiveReport/", true);
    xhttp.send();
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            archiveList = JSON.parse(this.response);
            let selectBar = document.getElementById("reportArchive");
            while (selectBar.hasChildNodes()) {
                selectBar.removeChild(selectBar.firstChild);
            };
            archiveList.forEach(table => {
                var opt = document.createElement("option");
                opt.value = table;
                opt.innerHTML = table;
                selectBar.appendChild(opt);
            });
            return;
        }
    };
};

function resetAfterReport() {
    navtab('accounting');
};

async function removeOldBackups() {
    if (await window.uiConfirm("זה כאילו למחוק את כל הגיבויים עד עכשיו לא ללחוץ סתם", { danger: true })) {
        xhttp.open("GET", "/manage/removeOldBackups/", true);
        xhttp.send();
    };
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            return;
        }
    };
};

// --------------------------- UTILITIES AND LOADERS ------------------------------ //

function defineInputFields() {
    let inputElements = document.getElementsByClassName("textbox");
    const inputs = document.querySelectorAll('input');
    inputs.forEach(input => {
        //   input.setAttribute('autocomplete', 'off')
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('autocapitalize', 'off');
        input.setAttribute('spellcheck', false);
    });
    for (i = 0; i < inputElements.length; i++) {
        inputElements[i].addEventListener('input', inputFilter);
        // console.log(inputElements[i]);    
    }
};

defineInputFields();

function inputFilter(e) {
    let t = e.target;
    // let goodValues = /^[a-z\u05D0-\u05EA]+$/i; // HEBREW REGEX
    // t.value = t.value.replace(/\'/, "''");
    let badValues = /[\d/\/.,"``;~./\[/\]/\-=+?{}<>":!\d|/\\/#$%@^&*()]/gi;
    t.value = t.value.replace(badValues, '');
    return t;
};


function login(name) {
    // console.log(name);

    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            login = JSON.parse(this.response);
            displayClientFields(login);
            clientName = login[0].name;
            id = login[0].id;
        };
    };
    if (name != "") {
        name = JSON.stringify(name);
        xhttp.open("POST", "/manage/searchNameManage/" + name, true);
        xhttp.send();
    };
};

window.addEventListener('load', loadUtiliti, false);
function loadUtiliti() {
    for (const prefix of ['productImages', 'productDialog', 'backgroundImages']) {
        const update = prefix === 'productImages' ? updateProductImageView :
            prefix === 'productDialog' ? () => { if (productImagePickerRow) openProductImagePicker(productImagePickerRow); } :
                renderBackgroundGallery;
        document.getElementById(prefix + 'Search').addEventListener('input', update);
        for (const suffix of ['Type', 'Sort']) document.getElementById(prefix + suffix).addEventListener('change', update);
    }
    const folderSelect = document.getElementById('productImagesFolder');
    folderSelect.replaceChildren(...productImageFolders.map(([value, label]) => new Option(label, value)));
    folderSelect.addEventListener('change', loadCreationImageFolder);
    const dialogFolderSelect = document.getElementById('productDialogFolder');
    dialogFolderSelect.replaceChildren(...productImageFolders.map(([value, label]) => new Option(label, value)));
    dialogFolderSelect.addEventListener('change', loadDialogImageFolder);
    navtab(window.location.hash === '#accounting' ? 'accounting' : 'products');
    const imageDialog = document.getElementById('productImageDialog');
    document.getElementById('closeProductImageDialog').addEventListener('click', () => imageDialog.close());
    // Each edit starts from the product images, with a fresh listing for other folders.
    imageDialog.addEventListener('close', () => {
        dialogFolderRequest++;
        dialogFolderSelect.value = 'items';
    });
    imageDialog.addEventListener('cancel', event => {
        if (imageDialog.dataset.saving) event.preventDefault();
    });
    setTimeout(function () {
        getReportArchiveList();
    }, 100);
    setTimeout(function () {
        getProducts();
    }, 400);    
    loadThemeSelection();
    loadDisplayMessages();

};

let backgroundImages = [];
let backgroundImageMetadata = new Map();
let backgroundSelected = '';
let backgroundRandomPool = new Set();
let backgroundRandomAll = false;
let backgroundFolders = [];
let backgroundFolderAllowList = new Set();
let backgroundImagesRequest = 0;
let backgroundFoldersRequest = 0;
const backgroundRootKey = '__root__';

function selectMediaBackground(path) {
    const imagePath = 'img/' + path;
    const folder = getImageFolderKey(imagePath);
    if (!backgroundImages.includes(imagePath)) backgroundImages.unshift(imagePath);
    if (!backgroundFolders.includes(folder)) backgroundFolders.push(folder);
    if (backgroundFolderAllowList.size) backgroundFolderAllowList.add(folder);
    backgroundSelected = imagePath;
    window.refreshBackgroundPreview?.(backgroundSelected);
    document.getElementById('backgroundImagesSearch').value = '';
    document.getElementById('backgroundImagesType').value = '';
    backgroundRandomAll = false;
    document.getElementById('backgroundRandomEnabled').checked = false;
    document.getElementById('backgroundRandomAll').checked = false;
    navtab('shopTheme');
    window.showManageSection(document.getElementById('backgroundImageSection'));
    renderBackgroundFolderList();
    renderBackgroundGallery();
    document.getElementById('themeLog').textContent = 'התמונה נבחרה כרקע. לחצו על שמירה והחלה.';
}

function loadThemeSelection() {
    const select = document.getElementById("themeSelect");
    const backgroundSelect = document.getElementById("backgroundSelect");
    const backgroundRandomEnabled = document.getElementById("backgroundRandomEnabled");
    const backgroundRandomAllToggle = document.getElementById("backgroundRandomAll");
    const backgroundRandomIntervalMin = document.getElementById("backgroundRandomIntervalMin");
    const backgroundImageOpacity = document.getElementById("backgroundImageOpacity");
    const backgroundImageOpacityValue = document.getElementById("backgroundImageOpacityValue");
    const backgroundOverlayColor = document.getElementById("backgroundOverlayColor");
    const backgroundPattern = document.getElementById("backgroundPattern");
    const backgroundFoldersAllToggle = document.getElementById("backgroundFoldersAll");
    const scrollEnabled = document.getElementById("scrollEnabled");
    const scrollLocation = document.getElementById("scrollLocation");
    const scrollTextColor = document.getElementById("scrollTextColor");
    const scrollTextColorCustom = document.getElementById("scrollTextColorCustom");
    const scrollTextSize = document.getElementById("scrollTextSize");
    const scrollTextSizeValue = document.getElementById("scrollTextSizeValue");
    const scrollTextSpacing = document.getElementById("scrollTextSpacing");
    const scrollTextSpacingValue = document.getElementById("scrollTextSpacingValue");
    const scrollTextWeight = document.getElementById("scrollTextWeight");
    const scrollOrderMode = document.getElementById("scrollOrderMode");
    const scrollDelayMs = document.getElementById("scrollDelayMs");
    const scrollDelayValue = document.getElementById("scrollDelayValue");
    if (!select) {
        return;
    }
    getRequest("/manage/ui-config", function (response) {
        try {
            const data = JSON.parse(response);
            select.value = data.theme || 'main';
            window.themeEditor.load(data);
            window.themeGallery?.load(data);
            loadTickerEffectSettings(data);
            if (backgroundSelect) {
                backgroundSelect.value = data.backgroundMode || 'none';
            }
            if (backgroundRandomEnabled) {
                backgroundRandomEnabled.checked = Boolean(data.backgroundRandomEnabled);
            }
            if (backgroundRandomAllToggle) {
                backgroundRandomAllToggle.checked = Boolean(data.backgroundRandomAll);
            }
            if (backgroundRandomIntervalMin) {
                backgroundRandomIntervalMin.value = clampIntervalMinutes(data.backgroundRandomIntervalMin);
            }
            if (backgroundImageOpacity) {
                backgroundImageOpacity.value = opacityToPercent(data.backgroundImageOpacity);
            }
            updateBackgroundOpacityLabel(backgroundImageOpacityValue, backgroundImageOpacity);
            if (backgroundOverlayColor) {
                backgroundOverlayColor.value = data.backgroundOverlayColor || '';
            }
            if (backgroundPattern) {
                backgroundPattern.value = data.backgroundPattern || 'none';
            }
            if (scrollEnabled) {
                scrollEnabled.checked = data.scrollEnabled !== false;
            }
            if (scrollLocation) {
                scrollLocation.value = data.scrollLocation || 'bottom';
            }
            if (scrollTextColor) {
                scrollTextColor.value = data.scrollTextColorCustom ? 'custom' : (data.scrollTextColor || 'default');
            }
            if (scrollTextColorCustom) {
                scrollTextColorCustom.value = data.scrollTextColorCustom || '#f09e06';
            }
            if (scrollTextSize) {
                scrollTextSize.value = clampScrollTextSize(data.scrollTextSizePx);
            }
            updateScrollTextSizeLabel(scrollTextSize, scrollTextSizeValue);
            if (scrollTextSpacing) {
                scrollTextSpacing.value = clampScrollTextSpacing(data.scrollTextSpacing);
            }
            updateScrollTextSpacingLabel(scrollTextSpacing, scrollTextSpacingValue);
            if (scrollTextWeight) {
                scrollTextWeight.value = String(data.scrollTextWeight || '400');
            }
            if (scrollOrderMode) {
                scrollOrderMode.value = data.scrollOrderMode || 'random';
            }
            if (scrollDelayMs) {
                scrollDelayMs.value = normalizeDelayValue(data.scrollDelayMs, data.scrollSpeed);
            }
            updateScrollDelayLabel(scrollDelayMs, scrollDelayValue);
            backgroundSelected = data.backgroundImage || '';
            window.refreshBackgroundPreview?.(backgroundSelected);
            backgroundRandomPool = new Set(Array.isArray(data.backgroundRandomPool) ? data.backgroundRandomPool : []);
            backgroundRandomAll = Boolean(data.backgroundRandomAll);
            backgroundFolderAllowList = new Set(Array.isArray(data.backgroundFolderAllowList) ? data.backgroundFolderAllowList : []);
            if (backgroundFoldersAllToggle) {
                backgroundFoldersAllToggle.checked = backgroundFolderAllowList.size === 0;
            }
            loadBackgroundFolders();
            loadBackgroundImages();
        } catch (error) {
            select.value = 'default';
            if (backgroundSelect) {
                backgroundSelect.value = 'none';
            }
            if (backgroundRandomEnabled) {
                backgroundRandomEnabled.checked = false;
            }
            if (backgroundRandomAllToggle) {
                backgroundRandomAllToggle.checked = false;
            }
            if (backgroundRandomIntervalMin) {
                backgroundRandomIntervalMin.value = 10;
            }
            if (backgroundImageOpacity) {
                backgroundImageOpacity.value = opacityToPercent(null);
            }
            updateBackgroundOpacityLabel(backgroundImageOpacityValue, backgroundImageOpacity);
            if (backgroundOverlayColor) {
                backgroundOverlayColor.value = '';
            }
            if (backgroundPattern) {
                backgroundPattern.value = 'none';
            }
            if (scrollEnabled) {
                scrollEnabled.checked = true;
            }
            if (scrollLocation) {
                scrollLocation.value = 'bottom';
            }
            if (scrollTextColor) {
                scrollTextColor.value = 'default';
            }
            if (scrollTextColorCustom) {
                scrollTextColorCustom.value = '#f09e06';
            }
            if (scrollTextSize) {
                scrollTextSize.value = 18;
            }
            updateScrollTextSizeLabel(scrollTextSize, scrollTextSizeValue);
            if (scrollTextSpacing) {
                scrollTextSpacing.value = 0;
            }
            updateScrollTextSpacingLabel(scrollTextSpacing, scrollTextSpacingValue);
            if (scrollTextWeight) {
                scrollTextWeight.value = '400';
            }
            if (scrollOrderMode) {
                scrollOrderMode.value = 'random';
            }
            if (scrollDelayMs) {
                scrollDelayMs.value = 10;
            }
            updateScrollDelayLabel(scrollDelayMs, scrollDelayValue);
            backgroundSelected = '';
            window.refreshBackgroundPreview?.(backgroundSelected);
            backgroundRandomPool = new Set();
            backgroundRandomAll = false;
            backgroundFolderAllowList = new Set();
            if (backgroundFoldersAllToggle) {
                backgroundFoldersAllToggle.checked = true;
            }
            loadBackgroundFolders();
            loadBackgroundImages();
        }
    }, null);
    attachOpacitySliderHandlers(backgroundImageOpacity, backgroundImageOpacityValue);
    attachScrollDelayHandlers(scrollDelayMs, scrollDelayValue);
    attachScrollTextHandlers(scrollTextSize, scrollTextSizeValue, scrollTextSpacing, scrollTextSpacingValue);
}

function clampIntervalMinutes(value) {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed)) {
        return 10;
    }
    if (parsed < 1) {
        return 1;
    }
    if (parsed > 180) {
        return 180;
    }
    return parsed;
}

function opacityToPercent(value) {
    const normalized = normalizeOpacity(value);
    return Math.round(normalized * 100);
}

function normalizeOpacity(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
        return 0.08;
    }
    if (parsed < 0) {
        return 0;
    }
    if (parsed > 1) {
        return 1;
    }
    return parsed;
}

function clampOpacityPercent(value) {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed)) {
        return 8;
    }
    if (parsed < 0) {
        return 0;
    }
    if (parsed > 100) {
        return 100;
    }
    return parsed;
}

function updateBackgroundOpacityLabel(labelEl, sliderEl) {
    if (!labelEl || !sliderEl) {
        return;
    }
    const percent = clampOpacityPercent(sliderEl.value);
    sliderEl.value = percent;
    labelEl.textContent = percent + '%';
}

function attachOpacitySliderHandlers(sliderEl, labelEl) {
    if (!sliderEl) {
        return;
    }
    sliderEl.addEventListener('input', function () {
        updateBackgroundOpacityLabel(labelEl, sliderEl);
    });
}

async function loadBackgroundImages() {
    const gallery = document.getElementById("backgroundGallery");
    if (!gallery) {
        return;
    }
    const sequence = ++backgroundImagesRequest;
    try {
        const response = await fetch('/manage/background-images?metadata=1', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (sequence !== backgroundImagesRequest) return;
        if (!Array.isArray(data)) throw new Error('Invalid background image list');
        backgroundImages = data.map(image => image.path);
        backgroundImageMetadata = new Map(data.map(image => [image.path, image]));
        renderBackgroundGallery();
    } catch (error) {
        if (sequence !== backgroundImagesRequest) return;
        console.error('Unable to load background images:', error);
        document.getElementById('themeLog').textContent = 'לא ניתן לטעון תמונות רקע.';
    }
}

function loadBackgroundFolders() {
    const list = document.getElementById("backgroundFolderList");
    if (!list) {
        return;
    }
    const sequence = ++backgroundFoldersRequest;
    getRequest("/manage/background-folders", function (response) {
        if (sequence !== backgroundFoldersRequest) return;
        try {
            const data = JSON.parse(response);
            backgroundFolders = Array.isArray(data) ? data : [];
        } catch (error) {
            backgroundFolders = [];
        }
        if (backgroundFolderAllowList.size === 0 && backgroundFolders.length) {
            backgroundFolderAllowList = new Set(backgroundFolders);
        }
        renderBackgroundFolderList();
        renderBackgroundGallery();
    }, null);
}

function renderBackgroundFolderList() {
    const list = document.getElementById("backgroundFolderList");
    if (!list) {
        return;
    }
    if (!backgroundFolders.length) {
        list.innerHTML = '<span class="hintText">אין תיקיות רקע זמינות.</span>';
        return;
    }
    const html = backgroundFolders.map((folder) => {
        const label = folder === backgroundRootKey ? 'root' : folder;
        const checked = backgroundFolderAllowList.has(folder) ? 'checked' : '';
        return (
            '<label class="folderChip">' +
                '<input type="checkbox" class="folderToggle" data-folder="' + folder + '" ' + checked + '>' +
                '<span>' + label + '</span>' +
            '</label>'
        );
    }).join('');
    list.innerHTML = html;
    attachFolderHandlers();
}

function attachFolderHandlers() {
    const list = document.getElementById("backgroundFolderList");
    if (!list) {
        return;
    }
    const toggles = list.querySelectorAll('.folderToggle');
    toggles.forEach((toggle) => {
        toggle.addEventListener('change', function () {
            const folder = toggle.getAttribute('data-folder');
            if (!folder) {
                return;
            }
            if (toggle.checked) {
                backgroundFolderAllowList.add(folder);
            } else {
                backgroundFolderAllowList.delete(folder);
            }
            syncFoldersAllToggle();
            renderBackgroundGallery();
        });
    });
}

function syncFoldersAllToggle() {
    const toggle = document.getElementById("backgroundFoldersAll");
    if (!toggle) {
        return;
    }
    toggle.checked = backgroundFolderAllowList.size === 0 || backgroundFolderAllowList.size === backgroundFolders.length;
}

function toggleBackgroundFoldersAll() {
    const toggle = document.getElementById("backgroundFoldersAll");
    if (!toggle) {
        return;
    }
    if (toggle.checked) {
        backgroundFolderAllowList = new Set(backgroundFolders);
    } else {
        backgroundFolderAllowList = new Set();
    }
    renderBackgroundFolderList();
    renderBackgroundGallery();
}

function renderBackgroundGallery() {
    const gallery = document.getElementById("backgroundGallery");
    if (!gallery) {
        return;
    }
    const filteredImages = getFilteredBackgroundImages();
    if (!filteredImages.length) {
        gallery.innerHTML = '<div class="hintText">לא נמצאו תמונות רקע.</div>';
        return;
    }
    if (backgroundSelected && !backgroundImages.includes(backgroundSelected)) {
        backgroundSelected = '';
    }
    const escapeHtml = value => value.replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
    const html = filteredImages.map((path) => {
        const fileName = path.split('/').pop();
        const isSelected = path === backgroundSelected ? 'selected' : '';
        const randomChecked = backgroundRandomAll || backgroundRandomPool.has(path) ? 'checked' : '';
        const randomDisabled = backgroundRandomAll ? 'disabled' : '';
        const escapedPath = escapeHtml(path);
        const imageUrl = '/' + path.split('/').map(encodeURIComponent).join('/');
        return (
            '<div class="backgroundThumb ' + isSelected + '" data-path="' + escapedPath + '">' +
                '<button type="button" class="backgroundThumbSelect" aria-pressed="' + String(Boolean(isSelected)) +
                    '" aria-label="בחירת ' + escapeHtml(fileName) + '">' +
                    '<img src="' + escapeHtml(imageUrl) + '" alt="">' +
                '</button>' +
                '<div class="thumbFooter">' +
                    '<span class="thumbLabel">' + escapeHtml(fileName) + '</span>' +
                    '<label class="thumbRandom">' +
                        '<input type="checkbox" class="thumbRandomInput" data-path="' + escapedPath + '" ' + randomChecked + ' ' + randomDisabled + '>רנדום' +
                    '</label>' +
                '</div>' +
            '</div>'
        );
    }).join('');
    gallery.innerHTML = html;
    attachBackgroundHandlers();
}

function getFilteredBackgroundImages() {
    const paths = !backgroundFolderAllowList.size || backgroundFolderAllowList.size === backgroundFolders.length
        ? backgroundImages : backgroundImages.filter(path => backgroundFolderAllowList.has(getImageFolderKey(path)));
    const records = paths.map(path => backgroundImageMetadata.get(path) || {
        path, name: path.split('/').pop(), modified: null, bytes: null
    });
    const filtered = window.filterAndSortImages(records, window.readImageFilters('backgroundImages'));
    document.getElementById('backgroundImagesCount').textContent = filtered.length + ' מתוך ' + backgroundImages.length + ' תמונות';
    return filtered.map(image => image.path);
}

function getImageFolderKey(path) {
    const parts = String(path).split('/');
    if (parts.length < 2) {
        return backgroundRootKey;
    }
    if (parts[0] !== 'img') {
        return backgroundRootKey;
    }
    return parts.length >= 3 ? parts[1] : backgroundRootKey;
}

function toggleBackgroundRandomAll() {
    const toggle = document.getElementById("backgroundRandomAll");
    backgroundRandomAll = toggle ? toggle.checked : false;
    renderBackgroundGallery();
}

function attachBackgroundHandlers() {
    const gallery = document.getElementById("backgroundGallery");
    if (!gallery) {
        return;
    }
    const thumbs = gallery.querySelectorAll('.backgroundThumb');
    thumbs.forEach((thumb) => {
        thumb.addEventListener('click', function () {
            const path = thumb.getAttribute('data-path');
            if (!path) {
                return;
            }
            const randomEnabledToggle = document.getElementById("backgroundRandomEnabled");
            const randomAllToggle = document.getElementById("backgroundRandomAll");
            if (randomEnabledToggle && randomEnabledToggle.checked) {
                randomEnabledToggle.checked = false;
            }
            if (randomAllToggle && randomAllToggle.checked) {
                randomAllToggle.checked = false;
                backgroundRandomAll = false;
            }
            backgroundSelected = path;
            updateBackgroundSelection();
        });
    });
    const randomInputs = gallery.querySelectorAll('.thumbRandomInput');
    randomInputs.forEach((input) => {
        input.addEventListener('click', function (event) {
            event.stopPropagation();
        });
        input.addEventListener('change', function () {
            const path = input.getAttribute('data-path');
            if (!path) {
                return;
            }
            if (input.checked) {
                backgroundRandomPool.add(path);
                return;
            }
            backgroundRandomPool.delete(path);
        });
    });
}

function updateBackgroundSelection() {
    window.refreshBackgroundPreview?.(backgroundSelected);
    const gallery = document.getElementById("backgroundGallery");
    if (!gallery) {
        return;
    }
    const thumbs = gallery.querySelectorAll('.backgroundThumb');
    thumbs.forEach((thumb) => {
        const path = thumb.getAttribute('data-path');
        thumb.querySelector('.backgroundThumbSelect')?.setAttribute('aria-pressed', String(path === backgroundSelected));
        if (path === backgroundSelected) {
            thumb.classList.add('selected');
            return;
        }
        thumb.classList.remove('selected');
    });
}

function normalizeDelayValue(value, speedFallback) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
        return clampDelay(parsed);
    }
    if (speedFallback === 'slow') {
        return 20;
    }
    if (speedFallback === 'fast') {
        return 5;
    }
    return 10;
}

function clampDelay(value) {
    const rounded = Math.round(value);
    if (rounded < 5) {
        return 5;
    }
    if (rounded > 50) {
        return 50;
    }
    return rounded;
}

function clampScrollTextSize(value) {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed)) {
        return 18;
    }
    if (parsed < 12) {
        return 12;
    }
    if (parsed > 32) {
        return 32;
    }
    return parsed;
}

function clampScrollTextSpacing(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
        return 0;
    }
    if (parsed < 0) {
        return 0;
    }
    if (parsed > 4) {
        return 4;
    }
    return parsed;
}

function updateScrollTextSizeLabel(sliderEl, labelEl) {
    if (!sliderEl || !labelEl) {
        return;
    }
    const value = clampScrollTextSize(sliderEl.value);
    sliderEl.value = value;
    labelEl.textContent = String(value);
}

function updateScrollTextSpacingLabel(sliderEl, labelEl) {
    if (!sliderEl || !labelEl) {
        return;
    }
    const value = clampScrollTextSpacing(sliderEl.value);
    sliderEl.value = value;
    labelEl.textContent = String(value);
}

function attachScrollTextHandlers(sizeEl, sizeLabel, spacingEl, spacingLabel) {
    if (sizeEl) {
        sizeEl.addEventListener('input', function () {
            updateScrollTextSizeLabel(sizeEl, sizeLabel);
        });
    }
    if (spacingEl) {
        spacingEl.addEventListener('input', function () {
            updateScrollTextSpacingLabel(spacingEl, spacingLabel);
        });
    }
}

function updateScrollDelayLabel(sliderEl, labelEl) {
    if (!sliderEl || !labelEl) {
        return;
    }
    const value = clampDelay(sliderEl.value);
    sliderEl.value = value;
    labelEl.textContent = String(value);
}

function attachScrollDelayHandlers(sliderEl, labelEl) {
    if (!sliderEl) {
        return;
    }
    sliderEl.addEventListener('input', function () {
        updateScrollDelayLabel(sliderEl, labelEl);
    });
}

let displayMessagesList = [];
let displayMessagesSaving = false;
let displayMessagesRevision = 0;

function displayMessageRowState(row) {
    return {
        text: row.querySelector('.messageText').value,
        enabled: row.querySelector('[data-field="display_enabled"]').checked,
        temporary: row.querySelector('[data-field="display_is_temporary"]').checked,
        pin: row.querySelector('[data-field="pin"]').checked,
        priority: String(row.querySelector('[data-field="display_priority"]').value),
        duration: String(row.querySelector('.messageDuration').value),
        order: String(row.querySelector('.messageOrder').value)
    };
}

function hasUnsavedDisplayMessages() {
    const table = document.getElementById('displayMessagesTable');
    return table && Array.from(table.querySelectorAll('.messageRow'))
        .some(row => JSON.stringify(displayMessageRowState(row)) !== row.dataset.savedState);
}

function canRefreshDisplayMessages() {
    return !displayMessagesSaving && !hasUnsavedDisplayMessages() && !selectedDisplayMessageRows().length;
}

function selectedDisplayMessageRows() {
    const table = document.getElementById('displayMessagesTable');
    return table ? Array.from(table.querySelectorAll('.messageRow'))
        .filter(row => row.querySelector('.messageSelect').checked) : [];
}

function updateDisplayMessageSelection() {
    const rows = Array.from(document.getElementById('displayMessagesTable').querySelectorAll('.messageRow'));
    const selected = rows.filter(row => row.querySelector('.messageSelect').checked);
    const visible = rows.filter(row => !row.hidden);
    const selectedVisible = visible.filter(row => row.querySelector('.messageSelect').checked).length;
    const selectVisible = document.getElementById('messageSelectVisible');
    selectVisible.checked = visible.length > 0 && selectedVisible === visible.length;
    selectVisible.indeterminate = selectedVisible > 0 && selectedVisible < visible.length;
    selectVisible.disabled = visible.length === 0;
    document.getElementById('messageDeleteSelected').disabled = selected.length === 0;
    document.getElementById('messageSelectedCount').textContent =
        'נבחרו ' + selected.length + ' הודעות (מהן ' + (selected.length - selectedVisible) + ' מוסתרות)';
}

function selectVisibleDisplayMessages(checked) {
    document.getElementById('displayMessagesTable').querySelectorAll('.messageRow').forEach(row => {
        if (!row.hidden) row.querySelector('.messageSelect').checked = checked;
    });
    updateDisplayMessageSelection();
}

function setDisplayMessagesSaving(saving) {
    displayMessagesSaving = saving;
    if (saving) displayMessagesRevision++;
    document.getElementById('forumMessagesSection').inert = saving;
}

function applyDisplayMessageFilters() {
    const table = document.getElementById('displayMessagesTable');
    const type = document.getElementById('messageTypeFilter').value;
    const from = document.getElementById('messageDateFrom').value;
    const to = document.getElementById('messageDateTo').value;
    const oldest = document.getElementById('messageDateOrder').value === 'oldest';
    const count = document.getElementById('messageFilterCount');
    const rows = new Map(Array.from(table.querySelectorAll('.messageRow'), row => [String(row.dataset.postid), row]));
    const sorted = [...displayMessagesList].sort((a, b) => {
        if (!a.date && b.date) return 1;
        if (a.date && !b.date) return -1;
        const byDate = (a.date || '').localeCompare(b.date || '');
        return (oldest ? 1 : -1) * (byDate || (Number(a.postid) - Number(b.postid)));
    });
    let visible = 0;
    sorted.forEach(post => {
        const row = rows.get(String(post.postid));
        if (!row) return;
        const hasText = typeof post.post === 'string' && post.post.trim() !== '';
        const hasImage = post.img != null && post.img !== '' && String(post.img) !== '0';
        const matchesType = type === 'all' || (type === 'display' && Number(post.display_active) === 1 && hasText)
            || (type === 'pinned' && Number(post.pin) === 1)
            || (type === 'text' && hasText) || (type === 'image' && hasImage);
        const matchesDate = (!from && !to) || (post.date && (!from || post.date >= from) && (!to || post.date <= to));
        row.hidden = !(matchesType && matchesDate);
        if (!row.hidden) visible++;
        table.appendChild(row);
    });
    count.textContent = visible + ' מתוך ' + displayMessagesList.length + ' הודעות';
    updateDisplayMessageSelection();
}

function resetDisplayMessageFilters() {
    document.getElementById('messageTypeFilter').value = 'all';
    document.getElementById('messageDateFrom').value = '';
    document.getElementById('messageDateTo').value = '';
    document.getElementById('messageDateOrder').value = 'newest';
    applyDisplayMessageFilters();
}

function managePostImageUrl(post) {
    if (post.img == null || post.img === '' || String(post.img) === '0') return null;
    try {
        const image = JSON.parse(post.img);
        if (typeof image !== 'string') throw new Error('Invalid image name');
        const photobot = image.startsWith('../photobot/');
        const name = photobot ? image.slice('../photobot/'.length) : image;
        if (!name || name === '.' || name === '..' || /[\/\\]/.test(name)) throw new Error('Invalid image name');
        const folder = photobot ? '/photobot/' : Number(post.user) === 77 ? '/qrCode/' : '/posts/';
        return folder + encodeURIComponent(name);
    } catch (error) {
        console.error('Invalid post image:', error);
        return '';
    }
}

async function displayMessageRequest(url, payload) {
    try {
        const options = payload === undefined ? {} : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        };
        const response = await fetch(url, options);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return await response.json();
    } catch (error) {
        console.error('Display message request failed:', error);
        document.getElementById('displayMessagesLog').textContent = 'לא ניתן לשמור או לטעון הודעות. נסו שוב.';
        throw error;
    }
}

async function loadDisplayMessages(automatic = false) {
    const table = document.getElementById("displayMessagesTable");
    if (!table) {
        return;
    }
    const revision = ++displayMessagesRevision;
    try {
        const response = await displayMessageRequest("/manage/message-board/posts");
        if (!Array.isArray(response)) throw new Error('Invalid message list');
        if (revision !== displayMessagesRevision || (automatic && !canRefreshDisplayMessages())) return false;
        const selectedIds = new Set(selectedDisplayMessageRows().map(row => String(row.dataset.postid)));
        displayMessagesList = response;
        renderDisplayMessages(selectedIds);
        return true;
    } catch (error) {
        console.error('Unable to render display messages:', error);
        document.getElementById('displayMessagesLog').textContent = 'לא ניתן לטעון הודעות. נסו שוב.';
        return false;
    }
}

function renderDisplayMessages(selectedIds = new Set()) {
    const table = document.getElementById("displayMessagesTable");
    if (!table) {
        return;
    }
    if (!displayMessagesList.length) {
        table.innerHTML = '<div class="hintText">אין הודעות זמינות.</div>';
        document.getElementById('messageFilterCount').textContent = '0 מתוך 0 הודעות';
        updateDisplayMessageSelection();
        return;
    }
    table.replaceChildren();
    displayMessagesList.forEach((post) => {
        const row = document.createElement('div');
        row.className = 'messageRow';
        row.dataset.postid = post.postid;
        const imageUrl = managePostImageUrl(post);
        row.innerHTML =
                '<label class="toggleGroup"><input type="checkbox" class="messageSelect" aria-label="בחירת הודעה ' + Number(post.postid) + '">בחירה</label>' +
                '<div>' +
                    '<textarea class="messageText" rows="2" maxlength="400" aria-label="תוכן ההודעה"></textarea>' +
                    (imageUrl === null ? '' : '<div class="messageImage"><button type="button" class="messageImagePreview" aria-label="הגדלת התמונה"><img alt=""></button><span class="messageImageError" hidden>לא ניתן להציג את התמונה</span><button type="button" class="outline messageRemoveImageBtn">הסרת תמונה</button></div>') +
                    '<div class="messageMeta"></div>' +
                '</div>' +
                '<label class="toggleGroup">' +
                    '<input type="checkbox" class="messageToggle" data-field="display_enabled">תצוגה' +
                '</label>' +
                '<label class="toggleGroup">' +
                    '<input type="checkbox" class="messageToggle" data-field="display_is_temporary">זמני' +
                '</label>' +
                '<label class="toggleGroup">' +
                    '<input type="checkbox" class="messageToggle" data-field="pin">נעוץ' +
                '</label>' +
                '<select class="select messagePriority" data-field="display_priority" aria-label="עדיפות">' +
                    '<option value="2">גבוהה</option>' +
                    '<option value="1">רגילה</option>' +
                    '<option value="0">נמוכה</option>' +
                '</select>' +
                '<input type="number" class="textboxNumber messageDuration" min="1" max="180" aria-label="משך בדקות">' +
                '<input type="number" class="textboxNumber messageOrder" min="0" max="999" aria-label="סדר">' +
                '<button class="outline messageSaveBtn">שמירה</button>' +
                '<button class="outline messageDeleteBtn">מחיקה</button>';
        row.querySelector('.messageText').value = post.post || '';
        if (imageUrl !== null) {
            const image = row.querySelector('.messageImage img');
            const preview = row.querySelector('.messageImagePreview');
            const imageError = row.querySelector('.messageImageError');
            image.addEventListener('error', () => {
                preview.hidden = true;
                imageError.hidden = false;
            });
            if (imageUrl && post.imageAvailable !== false) {
                image.src = imageUrl;
                preview.addEventListener('click', () => {
                    const dialog = document.getElementById('manageImageDialog');
                    dialog.querySelector('img').src = imageUrl;
                    dialog.onclick = () => dialog.close();
                    dialog.showModal();
                });
            }
            else {
                preview.hidden = true;
                imageError.hidden = false;
            }
        }
        row.dataset.hasImage = imageUrl === null ? 'false' : 'true';
        row.dataset.hasText = post.post && post.post.trim() ? 'true' : 'false';
        row.querySelector('.messageSelect').checked = selectedIds.has(String(post.postid));
        row.querySelector('.messageMeta').textContent = 'ID ' + post.postid + ' | תאריך: ' + (post.date || 'לא ידוע') + ' | תפוגה: ' + (post.display_expires_at || '-');
        row.querySelector('[data-field="display_enabled"]').checked = Number(post.display_enabled) === 1;
        row.querySelector('[data-field="display_is_temporary"]').checked = Number(post.display_is_temporary) === 1;
        row.querySelector('[data-field="pin"]').checked = Number(post.pin) === 1;
        row.querySelector('[data-field="display_priority"]').value = String(post.display_priority ?? 1);
        row.querySelector('.messageDuration').value = post.display_duration_min ?? 5;
        row.querySelector('.messageOrder').value = post.display_order ?? 0;
        row.dataset.savedState = JSON.stringify(displayMessageRowState(row));
        table.appendChild(row);
    });
    attachDisplayMessageHandlers();
    applyDisplayMessageFilters();
}

function attachDisplayMessageHandlers() {
    const table = document.getElementById("displayMessagesTable");
    if (!table) {
        return;
    }
    const rows = table.querySelectorAll('.messageRow');
    rows.forEach((row) => {
        row.querySelector('.messageSelect').addEventListener('change', updateDisplayMessageSelection);
        const saveBtn = row.querySelector('.messageSaveBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', function () {
                saveDisplayMessageRow(row);
            });
        }
        const deleteBtn = row.querySelector('.messageDeleteBtn');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', function () {
                deleteDisplayMessageRow(row);
            });
        }
        const removeImageBtn = row.querySelector('.messageRemoveImageBtn');
        if (removeImageBtn) {
            removeImageBtn.addEventListener('click', function () {
                removeDisplayMessageImage(row);
            });
        }
    });
}

async function deleteSelectedDisplayMessages() {
    if (displayMessagesSaving) return;
    const rows = selectedDisplayMessageRows();
    if (!rows.length) return;
    const log = document.getElementById('displayMessagesLog');
    if (rows.length > 10000) {
        log.textContent = 'ניתן למחוק עד 10,000 הודעות בכל פעולה';
        return;
    }
    if (!await window.uiConfirm('למחוק ' + rows.length + ' הודעות נבחרות גם מלוח ההודעות? שינויים שלא נשמרו בהודעות אלה יאבדו.', { danger: true })) return;
    const postids = rows.map(row => Number(row.dataset.postid));
    setDisplayMessagesSaving(true);
    try {
        const result = await displayMessageRequest('/manage/message-board/delete-many', { postids });
        if (!Number.isSafeInteger(result.deleted) || result.deleted < 0 || result.deleted > postids.length) {
            throw new Error('Invalid delete response');
        }
        rows.forEach(row => row.remove());
        const selectedIds = new Set(postids);
        displayMessagesList = displayMessagesList.filter(post => !selectedIds.has(Number(post.postid)));
        if (!displayMessagesList.length) renderDisplayMessages();
        else applyDisplayMessageFilters();
        log.textContent = 'נמחקו ' + result.deleted + ' הודעות' +
            (result.deleted < postids.length ? '; היתר כבר לא היו קיימות' : '');
    } catch (error) {
        console.error('Unable to delete selected messages:', error);
        log.textContent = 'לא ניתן למחוק את ההודעות הנבחרות. נסו שוב או רעננו את הרשימה.';
    } finally {
        setDisplayMessagesSaving(false);
    }
}

async function removeDisplayMessageImage(row) {
    const postid = Number(row.getAttribute('data-postid'));
    if (!Number.isSafeInteger(postid) || postid <= 0) return;
    if (!await window.uiConfirm('להסיר את התמונה מלוח ההודעות? הטקסט יישאר.', { danger: true })) return;
    try {
        await displayMessageRequest('/manage/message-board/remove-image', { postid: postid });
        document.getElementById('displayMessagesLog').textContent = 'התמונה הוסרה מההודעה #' + postid;
        await loadDisplayMessages();
    } catch (error) {
        return;
    }
}

async function addCustomDisplayMessage() {
    const textInput = document.getElementById("customMessageText");
    if (!textInput) {
        return;
    }
    const text = String(textInput.value || '').trim();
    if (!text) {
        document.getElementById("displayMessagesLog").textContent = 'יש להזין הודעה';
        return;
    }
    const tempToggle = document.getElementById("customMessageTemporary");
    const prioritySelect = document.getElementById("customMessagePriority");
    const durationInput = document.getElementById("customMessageDuration");
    const orderInput = document.getElementById("customMessageOrder");
    const duration = durationInput ? Number(durationInput.value) : 5;
    const orderValue = orderInput ? Number(orderInput.value) : 0;
    const priorityValue = prioritySelect ? Number(prioritySelect.value) : 1;
    const payload = {
        text: text,
        display_is_temporary: tempToggle ? tempToggle.checked : false,
        display_priority: priorityValue,
        display_duration_min: duration,
        display_order: orderValue
    };
    try {
        await displayMessageRequest("/manage/message-board/custom", payload);
        textInput.value = '';
        const log = document.getElementById("displayMessagesLog");
        if (log) {
            log.innerText = 'נוספה הודעה חדשה';
        }
        await loadDisplayMessages();
    } catch (error) {
        return;
    }
}

async function deleteDisplayMessageRow(row) {
    const postid = Number(row.getAttribute('data-postid'));
    if (!Number.isInteger(postid)) {
        return;
    }
    if (!await window.uiConfirm('למחוק את ההודעה גם מלוח ההודעות?', { danger: true })) {
        return;
    }
    try {
        await displayMessageRequest("/manage/message-board/delete", { postid: postid });
        const log = document.getElementById("displayMessagesLog");
        if (log) {
            log.innerText = 'נמחקה הודעה #' + postid;
        }
        await loadDisplayMessages();
    } catch (error) {
        return;
    }
}

function displayMessagePayload(row, state) {
    const postid = Number(row.getAttribute('data-postid'));
    if (!Number.isSafeInteger(postid) || postid <= 0) {
        document.getElementById("displayMessagesLog").textContent = 'מזהה הודעה לא תקין';
        return null;
    }
    const text = state.text.trim();
    if (!text && (row.dataset.hasImage !== 'true' || row.dataset.hasText === 'true')) {
        document.getElementById("displayMessagesLog").textContent = 'יש להזין הודעה #' + postid;
        return null;
    }
    const payload = {
        postid: postid,
        display_enabled: state.enabled,
        display_is_temporary: state.temporary,
        display_priority: Number(state.priority),
        display_duration_min: Number(state.duration),
        display_order: Number(state.order),
        pin: state.pin ? 1 : 0
    };
    if (text) payload.post = text;
    return payload;
}

async function saveDisplayMessageRow(row) {
    if (displayMessagesSaving) return;
    const state = displayMessageRowState(row);
    const payload = displayMessagePayload(row, state);
    if (!payload) return;
    setDisplayMessagesSaving(true);
    try {
        await displayMessageRequest("/manage/message-board/post", payload);
        row.dataset.savedState = JSON.stringify(state);
        if (payload.post) row.dataset.hasText = 'true';
        const log = document.getElementById("displayMessagesLog");
        log.textContent = 'נשמרה הודעה #' + payload.postid;
        if (!hasUnsavedDisplayMessages()) await loadDisplayMessages();
    } catch (error) {
        return;
    } finally {
        setDisplayMessagesSaving(false);
    }
}

async function saveAllDisplayMessages() {
    if (displayMessagesSaving) return;
    const rows = Array.from(document.getElementById('displayMessagesTable').querySelectorAll('.messageRow'));
    const changes = [];
    for (const row of rows) {
        const state = displayMessageRowState(row);
        if (JSON.stringify(state) === row.dataset.savedState) continue;
        const payload = displayMessagePayload(row, state);
        if (!payload) return;
        changes.push({ row, state, payload });
    }
    const log = document.getElementById('displayMessagesLog');
    if (!changes.length) {
        log.textContent = 'אין שינויים לשמירה';
        return;
    }
    setDisplayMessagesSaving(true);
    let saved = 0;
    const failed = [];
    try {
        for (const change of changes) {
            try {
                await displayMessageRequest('/manage/message-board/post', change.payload);
                change.row.dataset.savedState = JSON.stringify(change.state);
                if (change.payload.post) change.row.dataset.hasText = 'true';
                saved++;
            } catch (error) {
                failed.push(change.payload.postid);
            }
        }
        if (failed.length) {
            log.textContent = 'נשמרו ' + saved + ' הודעות. השמירה נכשלה להודעות: ' + failed.join(', ') + '. נסו שוב.';
        } else {
            const loaded = await loadDisplayMessages();
            log.textContent = loaded ? 'נשמרו ' + saved + ' הודעות' : 'ההודעות נשמרו, אך לא ניתן לרענן את הרשימה. נסו לרענן.';
        }
    } finally {
        setDisplayMessagesSaving(false);
    }
}

async function saveScrollSelection() {
    const color = document.getElementById("scrollTextColor").value;
    const payload = {
        scrollEnabled: document.getElementById("scrollEnabled").checked,
        scrollLocation: document.getElementById("scrollLocation").value,
        scrollTextColor: color === 'custom' ? 'default' : color,
        scrollTextColorCustom: color === 'custom' ? document.getElementById("scrollTextColorCustom").value : '',
        scrollTextSizePx: clampScrollTextSize(document.getElementById("scrollTextSize").value),
        scrollTextWeight: document.getElementById("scrollTextWeight").value,
        scrollTextSpacing: clampScrollTextSpacing(document.getElementById("scrollTextSpacing").value),
        scrollDelayMs: clampDelay(document.getElementById("scrollDelayMs").value),
        scrollOrderMode: document.getElementById("scrollOrderMode").value,
        scrollEffect: document.getElementById("scrollEffect").value,
        scrollDirection: document.getElementById("scrollDirection").value,
        scrollFadeMs: Math.round(Number(document.getElementById("scrollFadeSec").value) * 1000),
        scrollHoldSec: Number(document.getElementById("scrollHoldSec").value),
        scrollGapMs: Math.round(Number(document.getElementById("scrollGapSec").value) * 1000),
        scrollLongPxPerSec: Number(document.getElementById("scrollLongPxPerSec").value),
        scrollLongStartSec: Number(document.getElementById("scrollLongStartSec").value),
        scrollPriorityMode: document.getElementById("scrollPriorityMode").value,
        scrollEventsEnabled: document.getElementById("scrollEventsEnabled").checked,
        scrollEventEffect: document.getElementById("scrollEventEffect").value,
        scrollEventSeconds: Number(document.getElementById("scrollEventSeconds").value),
        scrollBorder: readScrollBorder()
    };
    const log = document.getElementById("tickerLog");
    try {
        await displayMessageRequest("/manage/ui-config", payload);
        log.textContent = 'הגדרות התצוגה נשמרו';
    } catch (error) {
        log.textContent = 'לא ניתן לשמור. נסו שוב.';
    }
}

function readScrollBorder() {
    return Object.fromEntries([...document.querySelectorAll('[data-border]')].map(field =>
        [field.dataset.border, field.type === 'range' ? Number(field.value) : field.value]));
}

function showScrollBorder() {
    document.querySelectorAll('input[type="range"][data-border]').forEach(field => {
        field.nextElementSibling.textContent = field.value;
    });
    window.shopThemes.applyBorder(document.getElementById('scrollBorderPreview'), readScrollBorder());
}

function loadScrollBorder(saved) {
    const border = { ...window.shopThemes.borderDefaults, ...saved };
    document.querySelectorAll('[data-border]').forEach(field => {
        field.value = border[field.dataset.border];
        field.oninput = showScrollBorder;
    });
    showScrollBorder();
}

function loadTickerEffectSettings(data) {
    if (document.getElementById('scrollBorderPreview')) loadScrollBorder(data.scrollBorder);
    const values = {
        scrollEffect: data.scrollEffect || 'scroll',
        scrollDirection: data.scrollDirection || 'right',
        scrollFadeSec: (data.scrollFadeMs ?? 1000) / 1000,
        scrollHoldSec: data.scrollHoldSec ?? 6,
        scrollGapSec: (data.scrollGapMs ?? 300) / 1000,
        scrollLongPxPerSec: data.scrollLongPxPerSec ?? 60,
        scrollLongStartSec: data.scrollLongStartSec ?? 1,
        scrollPriorityMode: data.scrollPriorityMode || 'all',
        scrollEventEffect: data.scrollEventEffect || 'bounce',
        scrollEventSeconds: data.scrollEventSeconds ?? 8
    };
    for (const [id, value] of Object.entries(values)) {
        const field = document.getElementById(id);
        if (field) field.value = value;
    }
    const events = document.getElementById("scrollEventsEnabled");
    if (events) events.checked = data.scrollEventsEnabled !== false;
    const effect = document.getElementById("scrollEffect");
    if (!effect) return;
    const showRelevant = () => {
        const scrolling = effect.value === 'scroll';
        document.querySelector('[data-ticker-scroll]').hidden = !scrolling;
        document.querySelectorAll('[data-ticker-single]').forEach(row => { row.hidden = scrolling; });
    };
    effect.onchange = showRelevant;
    showRelevant();
}

async function saveThemeSelection(statusId = 'themeLog') {
    const select = document.getElementById("themeSelect");
    const backgroundSelect = document.getElementById("backgroundSelect");
    const backgroundRandomEnabled = document.getElementById("backgroundRandomEnabled");
    const backgroundRandomAllToggle = document.getElementById("backgroundRandomAll");
    const backgroundFoldersAllToggle = document.getElementById("backgroundFoldersAll");
    const backgroundRandomIntervalMin = document.getElementById("backgroundRandomIntervalMin");
    const backgroundImageOpacity = document.getElementById("backgroundImageOpacity");
    const backgroundOverlayColor = document.getElementById("backgroundOverlayColor");
    const backgroundPattern = document.getElementById("backgroundPattern");
    const log = document.getElementById(statusId);
    if (!select) {
        return;
    }
    const randomInterval = backgroundRandomIntervalMin
        ? clampIntervalMinutes(backgroundRandomIntervalMin.value)
        : 10;
    const imageOpacityPercent = backgroundImageOpacity
        ? clampOpacityPercent(backgroundImageOpacity.value)
        : 8;
    const imageOpacity = imageOpacityPercent / 100;
    const randomAll = backgroundRandomAllToggle ? backgroundRandomAllToggle.checked : false;
    const filteredImages = getFilteredBackgroundImages();
    const randomPool = randomAll ? filteredImages.slice() : Array.from(backgroundRandomPool);
    if (backgroundFoldersAllToggle && backgroundFoldersAllToggle.checked) {
        backgroundFolderAllowList = new Set(backgroundFolders);
    }
    let themeEdit;
    try {
        themeEdit = window.themeEditor.edit();
    } catch (error) {
        log.textContent = 'ערכי העיצוב אינם תקינים. בדקו את הטווחים.';
        return;
    }
    const payload = JSON.stringify({
        theme: select.value,
        themeEdit,
        backgroundMode: backgroundSelect ? backgroundSelect.value : 'none',
        backgroundImage: backgroundSelected || '',
        backgroundRandomEnabled: backgroundRandomEnabled ? backgroundRandomEnabled.checked : false,
        backgroundRandomAll: randomAll,
        backgroundRandomIntervalMin: randomInterval,
        backgroundRandomPool: randomPool,
        backgroundFolderAllowList: Array.from(backgroundFolderAllowList),
        backgroundImageOpacity: imageOpacity,
        backgroundOverlayColor: backgroundOverlayColor ? backgroundOverlayColor.value : '',
        backgroundPattern: backgroundPattern ? backgroundPattern.value : 'none'
    });
    try {
        const result = await fetch('/manage/ui-config', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload
        });
        if (!result.ok) throw new Error('HTTP ' + result.status);
        const response = await result.json();
        window.themeEditor.saved(response);
        window.themeGallery?.load(response);
        // The new theme brought its own linked settings, which the forms don't show yet.
        if (response.sceneApplied) {
            loadThemeSelection();
            window.reloadLoaderSettings?.();
            window.reloadTouchSettings?.();
            window.refreshAudioManager?.();
        }
        const mode = response.backgroundMode || (backgroundSelect ? backgroundSelect.value : 'none');
        log.innerText = "נשמר: " + (response.theme || select.value) + " | רקע: " + mode;
    } catch (error) {
        console.error('Unable to save theme:', error);
        log.textContent = 'שמירת העיצוב נכשלה.';
    }
}

async function refreshAllClients() {
    if (await window.uiConfirm("לטעון מחדש את המסופים המחוברים?")) {
        xhttp.open("GET", "/events/refreshClients", true);
        xhttp.send();
    };
    xhttp.onreadystatechange = function () {
        if (this.readyState == 4 && this.status == 200) {
            return;
        }
    };
};
