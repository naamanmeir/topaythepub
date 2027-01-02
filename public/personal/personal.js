'use strict';

const translations = {
    he: {
        brand: 'לרשום בפאב',
        yourPub: 'הפאב שלך', hello: 'היי,', balance: 'יתרה בחשבון:',
        allProducts: 'כל המוצרים', emptyProducts: 'אין מוצרים זמינים כרגע.', install: 'התקנת האפליקציה',
        scrollMore: 'גללו לעוד מוצרים ↓', scrollBack: 'גללו חזרה למוצרים ↑',
        logout: 'התנתקות', review: 'בדיקת הזמנה', confirm: 'אישור הזמנה', back: 'חזרה',
        total: 'סה״כ:', confirmQuestion: 'להמשיך?',
        increase: 'הוספה', decrease: 'הפחתה',
        success: 'ההזמנה נרשמה בהצלחה.', error: 'אירעה שגיאה. נסו שוב.',
        changed: 'המוצרים או המחירים השתנו. יש לבדוק שוב את ההזמנה.',
        productsRefreshError: 'לא ניתן לעדכן מוצרים. ננסה שוב.',
        gameScoresError: 'לא ניתן לעדכן את תוצאות המשחקים.', pickGame: 'גררו לסל וקִטפו פירות',
        pending: 'תוצאת ההזמנה לא ידועה. יש לנסות שוב; לא תיווצר הזמנה כפולה.',
        storage: 'לא ניתן לשמור במכשיר. יש לאפשר אחסון בדפדפן כדי להזמין.',
        installHelp: 'להתקנה: ב-iPhone יש לבחור שיתוף ואז ״הוסף למסך הבית״. ב-Android יש לבחור התקנה או הוספה למסך הבית בתפריט הדפדפן.',
        logoutConfirm: 'להתנתק מהמכשיר הזה?', retry: 'ניסיון חוזר לאישור', maxItems: 'אפשר להזמין עד 30 מוצרים שונים.',
        acceptInvite: 'אישור הרשמה', inviteFor: 'הזמנה אישית עבור', inviteInvalid: 'הקישור אינו תקף או שכבר נוצל. בקשו קישור חדש.',
        inviteLogout: 'כדי להשתמש בקישור, יש להתנתק תחילה מהחשבון הנוכחי.',
        inviteRequired: 'יש לבקש קישור אישי מהנהלת הפאב כדי להתחבר.',
        disabled: 'האפליקציה האישית אינה זמינה כרגע.', orderingPaused: 'ההזמנות האישיות מושהות כרגע.',
        sessionExpired: 'החיבור האישי הסתיים. יש להירשם מחדש.',
        blocked: 'הגישה האישית לחשבון חסומה. יש לפנות להנהלת הפאב.',
        menu: 'תפריט', closeMenu: 'סגירת תפריט',
        cancel: 'בטל', orderButton: 'בצע רישום',
        board: 'לוח מודעות', accountPage: '👋👍 דף משתמש', accountName: 'שם', accountNumber: 'חשבון',
        accountId: 'מספר משתמש', nickname: 'כינוי', save: 'שמירה',
        spotifyPlaylist: 'פלייליסט מועדף', spotifyApply: 'החל',
        spotifyPreference: 'אופן הניגון', spotifyShare: 'משתף', spotifyTakeover: 'משתלט',
        spotifyLoadError: 'לא ניתן לטעון את הפלייליסט. סגרו את דף המשתמש ופתחו אותו שוב.',
        spotifySaved: 'הרשימה נשמרה.', spotifyUnavailable: 'הרשימה אינה זמינה לחשבון Spotify המחובר.', spotifyInvalid: 'קישור הרשימה אינו תקין.',
        spotifyOwnerMismatch: 'הרשימה חייבת להיות בבעלות חשבון Spotify המחובר.',
        colorTitle: 'הצבע שלי', colorSave: 'החל', colorDefault: 'ברירת מחדל',
        colorSaved: 'הצבע נשמר.', colorError: 'לא ניתן לעדכן את הצבע.',
        orderSign: 'דווח', orderAmount: 'סכום', orderDetails: 'פרטים', orderDate: 'תאריך', orderId: 'מספר',
        deleteLastOrder: 'מחיקת רישום אחרון', deleteConfirm: 'למחוק את הרישום האחרון?',
        nicknameTaken: 'הכינוי תפוס.', nicknameSaved: 'הכינוי נשמר.', orderDeleted: 'הרישום נמחק.',
        orderDeletedRefresh: 'הרישום נמחק, אך הרענון נכשל. יש לטעון מחדש לפני מחיקה נוספת.',
        deleteChanged: 'הרישום האחרון או היתרה השתנו. יש לרענן ולבדוק שוב.',
        boardError: 'לא ניתן לטעון את לוח המודעות. נסו שוב.', boardSendError: 'שליחת ההודעה נכשלה.',
        boardStaffOnly: 'פקודה זו זמינה רק לצוות באפליקציה הראשית.',
        boardClose: 'סגירה',
        audioMessage: 'הודעת שמע', audioPlay: 'ניגון הודעה', audioMuted: 'הצליל כבוי. יש להפעיל אותו כדי לשמוע.',
        audioError: 'לא ניתן לנגן את ההודעה. נסו שוב.',
        audioHistory: 'הודעות שמע', audioMore: 'הודעות ישנות יותר', audioEmpty: 'אין הודעות שמע נוספות.',
        filterOrders: 'סינון רישומים', searchOrders: 'חיפוש רישומים', dateFrom: 'מתאריך', dateTo: 'עד תאריך',
        clearFilters: 'ניקוי סינון', displayedOrders: 'רישומים מוצגים:', displayedSpending: 'חיובים מוצגים:',
        displayedCredits: 'זיכויים מוצגים:', noOrders: 'אין רישומים להצגה.', invalidDates: 'תאריך ההתחלה חייב להיות לפני תאריך הסיום.',
        refreshAccount: 'רענון', accountRefreshed: 'החשבון עודכן.', messageHistory: 'הודעות',
        messageHistoryEmpty: 'אין הודעות נוספות.'
    },
    en: {
        brand: 'Register at the Pub',
        yourPub: 'YOUR PUB', hello: 'Hello,', balance: 'Account balance:',
        allProducts: 'All products', emptyProducts: 'No products are available right now.', install: 'Install app',
        scrollMore: 'Scroll for more items ↓', scrollBack: 'Scroll back to items ↑',
        logout: 'Log out', review: 'Review order', confirm: 'Place order', back: 'Back',
        total: 'Total:', confirmQuestion: 'Continue?',
        increase: 'Add', decrease: 'Remove',
        success: 'Your order was placed.', error: 'Something went wrong. Please try again.',
        changed: 'Products or prices have changed. Please review your order again.',
        productsRefreshError: 'Unable to update products. Retrying.',
        gameScoresError: 'Unable to update game scores.', pickGame: 'Drag the basket to pick fruit',
        pending: 'The order result is unknown. Retry safely; it will not create a duplicate order.',
        storage: 'Device storage is unavailable. Enable browser storage to place orders.',
        installHelp: 'To install: on iPhone, choose Share then Add to Home Screen. On Android, choose Install or Add to Home Screen in your browser menu.',
        logoutConfirm: 'Log out on this device?', retry: 'Retry order', maxItems: 'You can order up to 30 different products.',
        acceptInvite: 'Confirm registration', inviteFor: 'Personal invitation for', inviteInvalid: 'This link is invalid or has already been used. Ask for a new link.',
        inviteLogout: 'Log out of the current account before using this invitation.',
        inviteRequired: 'Ask pub management for a personal sign-in link.',
        disabled: 'The personal app is currently unavailable.', orderingPaused: 'Personal orders are currently paused.',
        sessionExpired: 'Your personal session has ended. Please register again.',
        blocked: 'Personal access to this account is blocked. Please contact pub management.',
        menu: 'Menu', closeMenu: 'Close menu',
        cancel: 'Cancel', orderButton: 'Make registration',
        board: 'Pub forum', accountPage: '👋👍 User page', accountName: 'Name', accountNumber: 'Account',
        accountId: 'User ID', nickname: 'Nickname', save: 'Save',
        spotifyPlaylist: 'Favorite playlist', spotifyApply: 'Apply',
        spotifyPreference: 'Playback choice', spotifyShare: 'Share', spotifyTakeover: 'Take over',
        spotifyLoadError: 'Unable to load the playlist. Close and reopen the user page.',
        spotifySaved: 'Playlist saved.', spotifyUnavailable: 'The connected Spotify account cannot access this playlist.', spotifyInvalid: 'Invalid playlist link.',
        spotifyOwnerMismatch: 'The playlist must belong to the connected Spotify account.',
        colorTitle: 'My color', colorSave: 'Apply', colorDefault: 'Default',
        colorSaved: 'Color saved.', colorError: 'Unable to update color.',
        orderSign: 'Reported', orderAmount: 'Amount', orderDetails: 'Details', orderDate: 'Date', orderId: 'ID',
        deleteLastOrder: 'Delete last order', deleteConfirm: 'Delete the last order?',
        nicknameTaken: 'This nickname is already in use.', nicknameSaved: 'Nickname saved.', orderDeleted: 'Order deleted.',
        orderDeletedRefresh: 'The order was deleted, but refresh failed. Reload before deleting another.',
        deleteChanged: 'The last order or balance changed. Refresh and check again.',
        boardError: 'Unable to load the forum. Please try again.', boardSendError: 'Unable to send the post.',
        boardStaffOnly: 'This command is only available to staff in the main app.',
        boardClose: 'Close',
        audioMessage: 'Audio message', audioPlay: 'Play message', audioMuted: 'Sound is off. Turn it on to listen.',
        audioError: 'Unable to play the message. Please try again.',
        audioHistory: 'Audio messages', audioMore: 'Older messages', audioEmpty: 'No more audio messages.',
        filterOrders: 'Filter orders', searchOrders: 'Search orders', dateFrom: 'From date', dateTo: 'To date',
        clearFilters: 'Clear filters', displayedOrders: 'Displayed orders:', displayedSpending: 'Displayed charges:',
        displayedCredits: 'Displayed credits:', noOrders: 'No orders to display.', invalidDates: 'The start date must not be after the end date.',
        refreshAccount: 'Refresh', accountRefreshed: 'Account updated.', messageHistory: 'Messages',
        messageHistoryEmpty: 'No more messages.'
    }
};

const $ = id => document.getElementById(id);
let language = 'he';
try {
    language = localStorage.getItem('personal-language') === 'en' ? 'en' : 'he';
} catch (error) {
    console.error('Unable to read language preference:', error);
}
let client = null;
let playlistLoadVersion = 0;
let products = [];
let cart = {};
let pending = null;
let busy = false;
let installPrompt = null;
let personalConfig = null;
let appearanceSignature = '';
let personalEvents = null;
let personalEventsConnected = false;
let productRequestSequence = 0;
let scoreLoadSequence = 0;
let productRetryTimer;
let accountOrders = [];
let personalAccount = null;
let accountLoadSequence = 0;
let audioHistoryBefore = null;
let audioHistoryLoaded = false;
let audioHistoryLoading = false;
let audioHistoryGeneration = 0;
let personalMessages = [];
let broadcastMessages = [];
let activePersonalMessage = null;
let personalMessagesLoading = false;
let personalMessagesRefreshPending = false;
let personalMessageDismissing = false;
let personalReceiptActive = false;
let deletingPersonalOrder = false;
let personalMessagesRevision = 0;
let personalMessagesGeneration = 0;
let inviteToken = new URLSearchParams(location.hash.slice(1)).get('invite');
const t = key => translations[language][key];
const money = amount => `₪${amount}`;

function showNotice(message) {
    $('notice').textContent = message;
    $('notice').hidden = !message;
    $('orderReviewStatus').textContent = message;
    $('orderReviewStatus').hidden = !message;
}

function updateLanguage() {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr';
    window.pubSound?.updateButtons();
    window.viewPrefs?.mount();
    document.title = t('brand');
    document.querySelectorAll('[data-text]').forEach(element => {
        const text = t(element.dataset.text);
        if (text !== undefined) element.textContent = text;
    });
    document.querySelectorAll('[data-aria]').forEach(element => {
        element.setAttribute('aria-label', t(element.dataset.aria));
    });
    document.querySelectorAll('[data-placeholder]').forEach(element => {
        element.placeholder = t(element.dataset.placeholder);
    });
    $('language').textContent = language === 'he' ? 'English' : 'עברית';
    $('openSideMenu').setAttribute('aria-label', t('menu'));
    $('closeSideMenu').setAttribute('aria-label', t('closeMenu'));
    $('divSideMenu').setAttribute('aria-label', t('menu'));
    $('selectedCustomer').setAttribute('aria-label', language === 'he' ? 'המשתמש הנבחר' : 'Selected customer');
    $('spotifyPreference').setAttribute('aria-label', t('spotifyPreference'));
    $('spotifyPlaylistInput').setAttribute('placeholder', t('spotifyPlaylist'));
    applyPersonalConfig();
    if (client) renderShop();
}

function applyPersonalConfig() {
    if (!personalConfig) return;
    if (personalConfig.ui) {
        const ui = personalConfig.ui;
        Object.assign(translations[language], {
            brand: ui.headerText, accountPage: ui.userPageLable.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim(),
            style: ui.sideMenuStyle, about: ui.sideMenuOpenAbout, fullscreen: ui.sideMenuFullScreen
        });
        $('headerText').textContent = ui.headerText;
        document.title = ui.headerText;
        for (const key of ['style', 'about', 'fullscreen', 'accountPage']) {
            document.querySelectorAll(`[data-text="${key}"]`).forEach(element => { element.textContent = t(key); });
        }
        const toggle = $('displayMessagesToggle');
        Object.assign(toggle.dataset, { muteLabel: ui.muteDisplayMessages, showLabel: ui.showDisplayMessages,
            loadError: ui.messageMuteLoadError, saveError: ui.messageMuteSaveError });
        window.messageUi = ui;
        window.refreshDisplayLabels?.();
    }
    const appearance = { ...personalConfig.appearance, ...personalConfig.scroll };
    const signature = JSON.stringify(appearance);
    if (signature !== appearanceSignature) {
        applyTheme(appearance.theme);
        applyBackgroundMode(appearance.backgroundMode);
        applyUiConfig(appearance);
        appearanceSignature = signature;
    }
    applyThemeSettings(appearance);
    window.productCards?.apply(document.body, appearance.productCards);
    document.body.classList.toggle('personal-custom-colors', personalConfig.useCustomColors);
    if (personalConfig.useCustomColors) {
        document.body.style.setProperty('--personal-primary', personalConfig.primaryColor);
        document.body.style.setProperty('--personal-background', personalConfig.backgroundColor);
        document.body.style.setProperty('--buttonYes', personalConfig.primaryColor);
    } else {
        document.body.style.removeProperty('--personal-primary');
        document.body.style.removeProperty('--personal-background');
    }
    const suffix = language === 'he' ? 'He' : 'En';
    const introFields = [
        ['registrationHeading', 'welcomeHeading'],
        ['registrationTitle', 'welcomeTitle'],
        ['registrationText', 'welcome']
    ];
    let hasIntro = false;
    for (const [id, key] of introFields) {
        const text = personalConfig[key + suffix];
        const element = $(id);
        element.textContent = text;
        element.hidden = !text.trim();
        if (!element.hidden) hasIntro = true;
    }
    $('registrationIntro').hidden = !hasIntro;
    const announcement = personalConfig[language === 'he' ? 'announcementHe' : 'announcementEn'];
    $('announcement').textContent = announcement;
    $('announcement').hidden = !announcement || !client;
}

function showNextPersonalMessage() {
    if (!client || activePersonalMessage || personalReceiptActive) return;
    const message = broadcastMessages.shift() || personalMessages[0];
    if (!message) return;
    activePersonalMessage = message;
    const generation = personalMessagesGeneration;
    openMessageWindow(message.hasAudio ? t('audioMessage') : message.message, 'serverMessage', {
        text: true, sticky: true, closeText: t('boardClose'),
        audio: message.hasAudio ? {
            label: t('audioPlay'), mutedText: t('audioMuted'), errorText: t('audioError'),
            play: onError => Boolean(window.pubSound?.playSavedMessage(message.id, onError))
        } : null,
        onDismiss: async () => {
            personalMessageDismissing = true;
            personalMessagesRevision++;
            try {
                if (message.id !== undefined) {
                    await api(`messages/${message.id}/dismiss`, { method: 'POST', body: '{}' });
                }
                if (message.hasAudio) window.pubSound?.stop();
                if (generation === personalMessagesGeneration) {
                    personalMessages = personalMessages.filter(item => item.id !== message.id);
                    activePersonalMessage = null;
                    setTimeout(() => {
                        showNextPersonalMessage();
                        loadPersonalMessages().catch(error => {
                            console.error('Unable to load messages:', error);
                            showNotice(t('error'));
                        });
                    }, 0);
                }
                return true;
            } catch (error) {
                console.error('Unable to dismiss message:', error);
                showNotice(t('error'));
                return false;
            } finally {
                if (generation === personalMessagesGeneration) personalMessageDismissing = false;
            }
        }
    });
}

function showPersonalReceipt(html) {
    const generation = personalMessagesGeneration;
    if (activePersonalMessage && activePersonalMessage.id === undefined) broadcastMessages.unshift(activePersonalMessage);
    if (activePersonalMessage?.hasAudio) window.pubSound?.stop();
    activePersonalMessage = null;
    personalReceiptActive = true;
    openMessageWindow(html, '', { card: true, duration: 6000, onClose: () => {
        if (generation !== personalMessagesGeneration) return;
        personalReceiptActive = false;
        showNextPersonalMessage();
    } });
}

async function loadPersonalMessages() {
    if (!client) return;
    if (personalMessagesLoading || personalMessageDismissing) {
        personalMessagesRefreshPending = true;
        return;
    }
    personalMessagesLoading = true;
    const generation = personalMessagesGeneration;
    const revision = personalMessagesRevision;
    const id = client.id;
    try {
        const messages = await api('messages/unread');
        if (generation !== personalMessagesGeneration || revision !== personalMessagesRevision || !client || client.id !== id) return;
        personalMessages = messages;
        if (activePersonalMessage && activePersonalMessage.id !== undefined &&
            !messages.some(message => message.id === activePersonalMessage.id)) {
            activePersonalMessage = null;
            closeMessageWindow();
        }
        showNextPersonalMessage();
    } finally {
        if (generation === personalMessagesGeneration) {
            personalMessagesLoading = false;
            if (personalMessagesRefreshPending && !personalMessageDismissing) {
                personalMessagesRefreshPending = false;
                setTimeout(() => loadPersonalMessages().catch(error => {
                    console.error('Unable to load messages:', error);
                    showNotice(t('error'));
                }), 0);
            }
        }
    }
}

async function api(url, options = {}) {
    const response = await fetch('/personal/api/' + url, {
        ...options,
        headers: options.method === 'POST' ? { 'Content-Type': 'application/json' } : {},
        cache: 'no-store'
    });
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data.error);
        error.status = response.status;
        error.code = data.error;
        throw error;
    }
    return data;
}

function pendingKey() { return `personal-pending-${client.id}`; }

window.productCard.bind($('productsDiv'), id => {
    if (!pending && !busy && (cart[id] || 0) < 99) changeQuantity(id, 1);
});

window.removeItem = id => {
    if (!pending && !busy && cart[id]) changeQuantity(id, -1);
};

function changeQuantity(id, change) {
    if (change > 0 && !cart[id] && Object.keys(cart).length >= 30) return showNotice(t('maxItems'));
    window.pubSound?.play('interaction');
    cart[id] = (cart[id] || 0) + change;
    if (!cart[id]) delete cart[id];
    closeOrderReview();
    showNotice('');
    renderShop();
}

function cartItems() {
    return products.filter(product => cart[product.id]).map(product => ({
        id: product.id, name: product.name, price: product.price, quantity: cart[product.id], image: product.image
    }));
}

function renderShop() {
    $('selectedCustomer').value = client.nick || client.name;
    $('balance').textContent = money(client.balance);
    const balanceLabel = `${t('balance')} ${$('balance').textContent}`;
    const picking = !!personalConfig.appearance?.nameInvite &&
        window.gameRegistry?.settings(personalConfig.appearance.gaming, 'picking').enabled &&
        personalConfig.appearance?.nameInvite?.pick !== 'none';
    $('balance').disabled = !!pending || busy || !picking;
    $('balance').setAttribute('aria-label', $('balance').disabled ? balanceLabel :
        `${balanceLabel} · ${t('pickGame')}`);
    $('balance').title = picking ? t('pickGame') : '';
    if ($('balance').disabled) window.badgePick?.cancel();
    window.productCard.render($('productsDiv'), products,
        { add: t('increase'), remove: t('decrease'), currency: '₪' }, cart, !!pending || busy);
    $('emptyProducts').hidden = !!products.length;
    const items = pending ? pending.display : cartItems();
    const total = pending ? pending.expectedTotal : items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    $('cartTotal').textContent = `${t('total')} ${money(total)}`;
    $('reviewButton').disabled = busy || !items.length || (!pending && !personalConfig.orderingEnabled);
    $('reviewButton').textContent = t(pending ? 'retry' : 'orderButton');
    $('cancelCart').disabled = !!pending || busy || !items.length;
    $('orderConfirmButtonYes').disabled = busy;
    $('logout').disabled = busy;
    $('orderConfirmButtonNo').disabled = busy || !!pending;
    $('orderConfirmCloseButton').disabled = busy || !!pending;
    if (!$('review').hidden) {
        window.orderConfirm.update($('review'), personalConfig.ui, client,
            items.map(item => ({ ...item, sum: item.price * item.quantity })), total);
    }
}

async function refreshPersonalProducts() {
    const sequence = ++productRequestSequence;
    const currentClient = client;
    let next;
    try {
        next = await api('products?live=1');
    } catch (error) {
        if (sequence !== productRequestSequence || client !== currentClient || $('divContent').hidden) return;
        throw error;
    }
    if (sequence !== productRequestSequence || !client || client !== currentClient || $('divContent').hidden) return;
    let changed = false;
    if (!pending) {
        for (const id of Object.keys(cart)) {
            const previous = products.find(product => String(product.id) === id);
            const updated = next.find(product => String(product.id) === id);
            if (!updated) {
                delete cart[id];
                changed = true;
            } else if (previous && updated.price !== previous.price) {
                changed = true;
            }
        }
    }
    products = next;
    if (changed) {
        closeOrderReview();
        showNotice(t('changed'));
    } else if ($('notice').textContent === t('productsRefreshError')) {
        showNotice('');
    }
    renderShop();
}

function queueProductRefresh() {
    if (!client || $('divContent').hidden) return;
    clearTimeout(productRetryTimer);
    refreshPersonalProducts().catch(async error => {
        if (!client || $('divContent').hidden) return;
        if (error.status === 401 || error.message === 'personal_blocked') {
            cart = {};
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
        } else {
            console.error('Unable to refresh personal products:', error);
            showNotice(t('productsRefreshError'));
            productRetryTimer = setTimeout(queueProductRefresh, 5000);
        }
    });
}

function connectPersonalEvents() {
    if (personalEvents) personalEvents.close();
    personalEventsConnected = false;
    if (!window.EventSource) {
        console.error('Live personal updates are unavailable in this browser.');
        $('conIndic').style.opacity = '1';
        return;
    }
    const source = new EventSource('/personal/api/events');
    let reconnectExpected = false;
    personalEvents = source;
    source.onopen = () => {
        if (personalEvents !== source) return;
        reconnectExpected = false;
        window.pubSound?.refresh();
        personalEventsConnected = true;
        $('conIndic').style.opacity = '0';
        queueProductRefresh();
        loadPersonalMessages().catch(error => {
            console.error('Unable to load messages:', error);
            showNotice(t('error'));
        });
    };
    source.onmessage = event => {
        if (personalEvents !== source) return;
        let message;
        try { message = JSON.parse(event.data); } catch (error) {
            console.error('Invalid personal event:', error);
            return;
        }
        if (message && typeof message === 'object' && message.type === 'message' && typeof message.text === 'string') {
            window.pubSound?.play('messageReceived');
            broadcastMessages.push({ message: message.text });
            showNextPersonalMessage();
        } else if (message && typeof message === 'object' && message.type === 'ticker') {
            window.showDisplayAnnouncement?.(message.text);
        } else if (message && typeof message === 'object' && message.type === 'sound') {
            window.pubSound?.handleEvent(message);
        } else if (message === 'messagesChanged') {
            loadPersonalMessages().catch(error => {
                console.error('Unable to load messages:', error);
                showNotice(t('error'));
            });
        } else if (message === 'soundConfig') window.pubSound?.refresh();
        else if (message === 'reloadItems') queueProductRefresh();
        else if (message === 'uiConfig') refreshPersonalStatus();
        else if (message === 'reloadPosts' || message === 'reloadPostsNoScroll') {
            if (window.requestDisplayInfoRefresh) window.requestDisplayInfoRefresh();
            window.dispatchEvent(new CustomEvent('personal-board-refresh', { detail: message === 'reloadPosts' }));
        } else if (message === 'refresh') location.reload();
    };
    source.addEventListener('reconnect', () => {
        reconnectExpected = true;
    });
    source.onerror = error => {
        if (personalEvents !== source) return;
        personalEventsConnected = false;
        $('conIndic').style.opacity = reconnectExpected ? '0' : '1';
        if (!reconnectExpected) console.warn('Live personal updates connection interrupted:', error);
        reconnectExpected = false;
    };
}

async function loadPersonalScores() {
    if (!client) return false;
    const clientId = client.id;
    const scoreLanguage = language;
    const sequence = ++scoreLoadSequence;
    let data;
    try {
        data = await api(`game-scores?lang=${scoreLanguage}`);
    } catch (error) {
        if (!client || client.id !== clientId || sequence !== scoreLoadSequence || scoreLanguage !== language) return false;
        throw error;
    }
    if (!client || client.id !== clientId || sequence !== scoreLoadSequence || scoreLanguage !== language) return false;
    if (typeof data.html !== 'string') throw new Error('Invalid game-score response');
    $('balanceGameScores').innerHTML = data.html;
    $('balanceGameScores').hidden = !data.html;
    return true;
}

window.badgePickAdapter = {
    launcher: '#balance',
    customerId: () => client?.id,
    settings: () => personalConfig.appearance.nameInvite,
    active: () => !!client && !pending && !busy && !deletingPersonalOrder && !$('divContent').hidden &&
        $('accountWindow').hidden && !$('review').open && !$('deleteReview').open && !$('balance').disabled,
    loadScores: () => api('picking-scores'),
    saveRound: (customerId, round) => api('game-score', { method: 'POST',
        body: JSON.stringify({ customerId, game: 'picking', round }) }),
    notice: message => showNotice(message)
};

async function loadShop() {
    window.pubSound?.refresh();
    productRequestSequence++;
    const result = await api('products');
    products = result;
    try {
        pending = JSON.parse(localStorage.getItem(pendingKey()) || 'null');
    } catch (error) {
        console.error('Unable to read pending order:', error);
        showNotice(t('storage'));
        return;
    }
    $('registration').hidden = true;
    applyPersonalConfig();
    $('divHeader').hidden = false;
    $('divContent').hidden = false;
    $('divTopMenu').hidden = false;
    $('messageGreetingRow').hidden = false;
    $('boardButtonContainer').hidden = false;
    $('logout').hidden = false;
    if (window.requestDisplayInfoRefresh) window.requestDisplayInfoRefresh();
    closeOrderReview(false);
    if (pending) showNotice(t('pending'));
    else if (!personalConfig.orderingEnabled) showNotice(t('orderingPaused'));
    try { await loadPersonalMessages(); } catch (error) { console.error('Unable to load messages:', error); showNotice(t('error')); }
    renderShop();
    if (!$('balance').disabled) await window.badgePick?.loadScores(client.id);
    connectPersonalEvents();
}

async function start() {
    updateLanguage();
    try {
        personalConfig = await api(`config?lang=${language}`);
        applyPersonalConfig();
        if (!personalConfig.enabled) {
            hidePersonalShop();
            $('registration').hidden = true;
            showNotice(t('disabled'));
            return;
        }
        const result = await api('session');
        client = result.client;
        if (!client) {
            await showRegistration();
            return;
        }
        await loadShop();
        if (inviteToken) showNotice(t('inviteLogout'));
    } catch (error) {
        if (error.status === 401 || error.message === 'personal_blocked') {
            await showRegistration();
            if (error.message === 'personal_blocked') showNotice(t('blocked'));
        } else {
            console.error('Unable to load personal mode:', error);
            showNotice(t('error'));
        }
    } finally {
        window.personalPageLoaded = true;
    }
}

function hidePersonalShop() {
    window.badgePick?.cancel();
    scoreLoadSequence++;
    $('balanceGameScores').replaceChildren();
    $('balanceGameScores').hidden = true;
    window.pubSound?.stop();
    audioHistoryGeneration++;
    accountLoadSequence++;
    personalAccount = null;
    accountOrders = [];
    $('accountIdentity').replaceChildren();
    $('accountHistory').replaceChildren();
    $('audioHistoryList').replaceChildren();
    for (const id of ['accountSearch', 'accountFrom', 'accountTo', 'nickname']) $(id).value = '';
    audioHistoryLoading = false;
    personalMessagesGeneration++;
    personalMessages = [];
    broadcastMessages = [];
    if (activePersonalMessage || personalReceiptActive) closeMessageWindow();
    personalReceiptActive = false;
    activePersonalMessage = null;
    personalMessagesLoading = false;
    personalMessagesRefreshPending = false;
    personalMessageDismissing = false;
    personalMessagesRevision++;
    productRequestSequence++;
    clearTimeout(productRetryTimer);
    if (personalEvents) personalEvents.close();
    personalEvents = null;
    personalEventsConnected = false;
    $('divContent').hidden = true;
    $('divHeader').hidden = true;
    $('divTopMenu').hidden = true;
    $('messageGreetingRow').hidden = true;
    $('boardButtonContainer').hidden = true;
    $('logout').hidden = true;
    $('accountWindow').hidden = true;
    closeOrderReview(false);
    closeDeleteReview(false);
    $('display').hidden = true;
    $('announcement').hidden = true;
    window.dispatchEvent(new Event('personal-session-ended'));
}

async function showRegistration() {
    client = null;
    hidePersonalShop();
    $('registration').hidden = true;
    $('invitePanel').hidden = true;
    $('acceptInvite').disabled = false;
    if (!inviteToken) {
        showNotice(t('inviteRequired'));
        return;
    }
    try {
        const invitation = await api('invite-preview', { method: 'POST', body: JSON.stringify({ token: inviteToken }) });
        $('inviteName').textContent = `${t('inviteFor')} ${invitation.name}`;
        showNotice('');
        $('invitePanel').hidden = false;
        $('registration').hidden = false;
    } catch (error) {
        console.error('Unable to load invitation:', error);
        showNotice(error.status === 400 || error.status === 404 ? t('inviteInvalid') : t('error'));
    }
}

$('acceptInvite').onclick = async () => {
    if (!await window.uiConfirm(`${$('inviteName').textContent}. ${t('confirmQuestion')}`)) return;
    $('acceptInvite').disabled = true;
    try {
        const result = await api('invite-register', { method: 'POST', body: JSON.stringify({ token: inviteToken }) });
        client = result.client;
        history.replaceState(null, '', location.pathname + location.search);
        inviteToken = null;
        $('invitePanel').hidden = true;
        showNotice('');
        await loadShop();
    } catch (error) {
        console.error('Invitation registration failed:', error);
        showNotice(error.message === 'personal_blocked' ? t('blocked') :
            error.status === 404 || error.status === 400 ? t('inviteInvalid') : t('error'));
        $('acceptInvite').disabled = false;
    }
};

$('language').onclick = () => {
    language = language === 'he' ? 'en' : 'he';
    try { localStorage.setItem('personal-language', language); } catch (error) { console.error(error); showNotice(t('storage')); }
    updateLanguage();
    refreshPersonalStatus();
};

$('reviewButton').onclick = () => {
    if (busy || (!pending && (!cartItems().length || !personalConfig.orderingEnabled))) return;
    $('review').hidden = false;
    renderShop();
    $('review').showModal();
    showNotice(pending ? t('pending') : '');
    $(pending ? 'orderConfirmButtonYes' : 'orderConfirmButtonNo').focus();
};
function closeOrderReview(restoreFocus = true) {
    const review = $('review');
    const wasOpen = review.open;
    if (wasOpen) review.close();
    review.hidden = true;
    if (wasOpen && restoreFocus) $('reviewButton').focus();
}
const cancelOrderReview = () => { if (!busy && !pending) closeOrderReview(); };
$('orderConfirmButtonNo').onclick = cancelOrderReview;
$('orderConfirmCloseButton').onclick = cancelOrderReview;
$('review').addEventListener('cancel', event => {
    event.preventDefault();
    cancelOrderReview();
});
$('cancelCart').onclick = () => {
    if (pending || busy) return;
    cart = {};
    closeOrderReview();
    showNotice('');
    renderShop();
};
$('orderConfirmButtonYes').onclick = async () => {
    if (busy) return;
    if (!pending) {
        const display = cartItems();
        pending = {
            requestId: crypto.randomUUID(),
            items: display.map(({ id, quantity, price }) => ({ id, quantity, expectedPrice: price })),
            expectedTotal: display.reduce((sum, item) => sum + item.price * item.quantity, 0),
            display
        };
        try {
            localStorage.setItem(pendingKey(), JSON.stringify(pending));
        } catch (error) {
            console.error('Unable to save pending order:', error);
            pending = null;
            showNotice(t('storage'));
            return;
        }
    }
    busy = true;
    renderShop();
    try {
        const result = await api('order', { method: 'POST', body: JSON.stringify(pending) });
        const receipt = window.orderReceipt.complete(personalConfig.client, personalConfig.ui,
            { name: client.name, items: pending.display, total: result.total });
        window.pubSound?.play('order');
        localStorage.removeItem(pendingKey());
        pending = null;
        cart = {};
        closeOrderReview(false);
        showNotice(t('success'));
        showPersonalReceipt(receipt);
        try {
            const session = await api('session');
            if (!session.client) {
                await showRegistration();
                showNotice(`${t('success')} ${t('sessionExpired')}`);
                return;
            }
            client = session.client;
            await refreshPersonalProducts();
        } catch (error) {
            console.error('Unable to refresh after order:', error);
            showNotice(`${t('success')} ${t('error')}`);
        }
    } catch (error) {
        console.error('Order failed:', error);
        if (error.status === 401 || error.message === 'personal_blocked') {
            client = null;
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'pending'));
        } else if (error.message === 'ordering_paused' || error.message === 'personal_disabled') {
            showNotice(t(error.message === 'ordering_paused' ? 'orderingPaused' : 'disabled'));
        } else if (error.message === 'order_changed' || error.message === 'invalid_order') {
            localStorage.removeItem(pendingKey());
            pending = null;
            cart = {};
            closeOrderReview(false);
            try { await refreshPersonalProducts(); } catch (refreshError) { console.error(refreshError); }
            showNotice(t('changed'));
        } else {
            showNotice(t('pending'));
        }
    } finally {
        busy = false;
        if (client) renderShop();
    }
};

$('logout').onclick = async () => {
    if (!await window.uiConfirm(t('logoutConfirm'))) return;
    try {
        await api('logout', { method: 'POST', body: '{}' });
        client = null;
        cart = {};
        pending = null;
        showNotice('');
        await start();
    } catch (error) {
        console.error('Logout failed:', error);
        showNotice(t('error'));
    }
};

let refreshingPersonal = false;
async function refreshPersonalStatus() {
    if (refreshingPersonal || document.hidden) return;
    refreshingPersonal = true;
    const refreshLanguage = language;
    try {
        const wasEnabled = personalConfig && personalConfig.enabled;
        const config = await api(`config?lang=${refreshLanguage}`);
        if (refreshLanguage !== language) return;
        personalConfig = config;
        applyPersonalConfig();
        if (!personalConfig.enabled) {
            hidePersonalShop();
            $('registration').hidden = true;
            showNotice(t('disabled'));
        } else if (wasEnabled === false || wasEnabled == null) {
            await start();
        } else if (client) {
            await loadPersonalMessages();
            renderShop();
            if (!$('accountWindow').hidden) {
                if (personalAccount?.language !== language) await loadPersonalAccount();
                await loadPersonalScores();
            }
            if (!personalEventsConnected) queueProductRefresh();
        }
    } catch (error) {
        if (error.status === 401 || error.message === 'personal_blocked') {
            cart = {};
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
        } else {
            console.error('Unable to refresh personal settings:', error);
            if (!$('accountWindow').hidden) $('accountStatus').textContent = t('error');
            else showNotice(t('error'));
        }
    } finally {
        refreshingPersonal = false;
        if (refreshLanguage !== language) refreshPersonalStatus();
    }
}
setInterval(() => { if (!document.hidden) refreshPersonalStatus(); }, 30000);
document.addEventListener('visibilitychange', refreshPersonalStatus);

window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('appinstalled', () => { installPrompt = null; });
$('install').onclick = async () => {
    if (!installPrompt) return window.uiAlert(t('installHelp'));
    try {
        await installPrompt.prompt();
        installPrompt = null;
    } catch (error) {
        console.error('Install prompt failed:', error);
        showNotice(t('error'));
    }
};

const personalMenu = window.setupSideMenu($('divSideMenu'), $('openSideMenu'));
function closePersonalMenu() { personalMenu.close(); }
window.closeSideMenuFunc = closePersonalMenu;
window.loadUiConfig = refreshPersonalStatus;
window.callMessageBoard = () => openPersonalBoard();
window.installApp = () => $('install').click();
window.populateAbout = async () => {
    closePersonalMenu();
    try {
        const data = await api(`about?lang=${language}`);
        window.openAbout(data.html);
    } catch (error) {
        console.error('Unable to load personal about window:', error);
        showNotice(t('error'));
    }
};
window.fullScreenOn = async () => {
    closePersonalMenu();
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
    } catch (error) {
        console.error('Unable to change fullscreen:', error);
        showNotice(t('error'));
    }
};
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        closePersonalMenu();
        if ($('deleteReview').open) return;
        if (!$('review').hidden) cancelOrderReview();
        if (!$('accountWindow').hidden) closePersonalAccount();
    }
});
function renderPersonalAccount() {
    if (!personalAccount || !client) return;
    const { labels, windowSettings } = personalAccount;
    $('accountIdentity').innerHTML = window.userAccount.infoCard(labels, {
        id: client.id, name: client.name, account: personalAccount.account
    }, windowSettings);
    $('accountBalance').textContent = `${t('balance')} ${money(client.balance)}`;
    const filters = { search: $('accountSearch').value, from: $('accountFrom').value, to: $('accountTo').value };
    if (filters.from && filters.to && filters.from > filters.to) {
        $('accountHistoryStatus').textContent = t('invalidDates');
        $('accountHistoryStatus').hidden = false;
        return;
    }
    const displayed = window.userAccount.filterOrders(accountOrders, filters);
    $('accountHistory').innerHTML = window.userAccount.historyTable(labels, displayed, windowSettings);
    const totals = window.userAccount.summary(displayed);
    $('accountCount').textContent = `${t('displayedOrders')} ${totals.count}`;
    $('accountSpent').textContent = `${t('displayedSpending')} ${money(totals.spent)}`;
    $('accountCredits').textContent = `${t('displayedCredits')} ${money(totals.credits)}`;
    $('accountCredits').hidden = totals.credits === 0;
    $('accountHistoryStatus').textContent = displayed.length ? '' : t('noOrders');
    $('accountHistoryStatus').hidden = displayed.length > 0;
}

async function loadPersonalAccount({ opening = false } = {}) {
    const clientId = client.id;
    const accountLanguage = language;
    const sequence = ++accountLoadSequence;
    let data;
    try {
        data = await api(`account?lang=${accountLanguage}`);
    } catch (error) {
        if (!client || client.id !== clientId || sequence !== accountLoadSequence || accountLanguage !== language) return false;
        throw error;
    }
    if (!client || client.id !== clientId || sequence !== accountLoadSequence || accountLanguage !== language) return false;
    const keepNickname = !opening && $('nickname').value !== client.nick;
    client = { ...data.client, account: data.account };
    personalAccount = { ...data, language: accountLanguage };
    accountOrders = data.orders;
    if (!keepNickname) $('nickname').value = client.nick;
    renderPersonalAccount();
    renderShop();
    $('deleteLastOrder').disabled = !!pending || !data.orders.length;
    audioHistoryGeneration++;
    audioHistoryLoading = false;
    if (opening) $('audioHistory').open = false;
    $('audioHistoryList').replaceChildren();
    $('audioHistoryStatus').textContent = '';
    $('audioHistoryMore').hidden = true;
    audioHistoryBefore = null;
    audioHistoryLoaded = false;
    if ($('audioHistory').open) loadAudioHistory();
    return true;
}

for (const id of ['accountSearch', 'accountFrom', 'accountTo']) {
    $(id).addEventListener('input', renderPersonalAccount);
}
$('clearAccountFilters').onclick = () => {
    for (const id of ['accountSearch', 'accountFrom', 'accountTo']) $(id).value = '';
    renderPersonalAccount();
};
$('refreshAccount').onclick = async () => {
    $('refreshAccount').disabled = true;
    try {
        if (await loadPersonalAccount()) {
            await loadPersonalScores();
            $('accountStatus').textContent = t('accountRefreshed');
        }
    } catch (error) {
        console.error('Unable to refresh personal account:', error);
        if (error.status === 401 || error.message === 'personal_blocked') {
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
        } else $('accountStatus').textContent = t('error');
    } finally {
        $('refreshAccount').disabled = false;
    }
};

async function loadAudioHistory() {
    if (audioHistoryLoading || !client) return;
    audioHistoryLoading = true;
    const clientId = client.id;
    const generation = audioHistoryGeneration;
    $('audioHistoryMore').disabled = true;
    try {
        const messages = await api(`messages${audioHistoryBefore ? '?before=' + audioHistoryBefore : ''}`);
        if (!client || client.id !== clientId || generation !== audioHistoryGeneration) return;
        const list = $('audioHistoryList');
        for (const message of messages) {
            const item = document.createElement('li');
            const date = document.createElement('small');
            date.textContent = message.created_at || '';
            item.append(date);
            if (message.message) {
                const content = document.createElement('p');
                content.textContent = message.message;
                item.append(content);
            }
            if (message.hasAudio) {
                const play = document.createElement('button');
                play.type = 'button';
                play.textContent = t('audioPlay');
                play.onclick = () => {
                    $('audioHistoryStatus').textContent = '';
                    if (!window.pubSound?.playSavedMessage(message.id, () => { $('audioHistoryStatus').textContent = t('audioError'); })) {
                        $('audioHistoryStatus').textContent = t('audioMuted');
                    }
                };
                item.append(play);
            }
            list.append(item);
        }
        audioHistoryLoaded = true;
        audioHistoryBefore = messages.length ? Number(messages[messages.length - 1].id) : null;
        $('audioHistoryMore').hidden = messages.length < 100;
        $('audioHistoryStatus').textContent = !list.children.length && messages.length < 100 ? t('messageHistoryEmpty') : '';
    } catch (error) {
        console.error('Unable to load audio history:', error);
        if (generation === audioHistoryGeneration) {
            if (error.status === 401 || error.message === 'personal_blocked') {
                await showRegistration();
                showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
            } else $('audioHistoryStatus').textContent = t('error');
        }
    } finally {
        if (generation === audioHistoryGeneration) {
            audioHistoryLoading = false;
            $('audioHistoryMore').disabled = false;
        }
    }
}

$('audioHistory').addEventListener('toggle', () => {
    if ($('audioHistory').open && !audioHistoryLoaded) loadAudioHistory();
});
$('audioHistoryMore').onclick = loadAudioHistory;

$('accountIdentity').after($('balanceGameScores'));
$('userPageButton').onclick = async () => {
    try {
        $('accountStatus').textContent = '';
        if (!await loadPersonalAccount({ opening: true })) return;
        $('accountWindow').hidden = false;
        $('closeAccount').focus();
        loadSpotifyPlaylist();
        const colorCustomerId = client.id;
        window.createRgbPicker({ container: $('personalRgbPicker'), endpoint: '/personal/api/rgb-color',
            customerId: colorCustomerId, active: () => client?.id === colorCustomerId && !$('accountWindow').hidden,
            text: { title: t('colorTitle'), save: t('colorSave'), default: t('colorDefault'),
                saved: t('colorSaved'), error: t('colorError') } });
        await loadPersonalScores();
    } catch (error) {
        console.error('Unable to load personal account:', error);
        if (error.status === 401 || error.message === 'personal_blocked') {
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
        } else if (!$('accountWindow').hidden) $('accountStatus').textContent = t('error');
        else showNotice(t('error'));
    }
};
function closePersonalAccount() {
    accountLoadSequence++;
    $('accountWindow').hidden = true;
    $('userPageButton').focus();
}
$('closeAccount').onclick = closePersonalAccount;
$('userPageCloseButton').onclick = closePersonalAccount;
async function loadSpotifyPlaylist() {
    if (!client) return;
    const clientId = client.id;
    const version = ++playlistLoadVersion;
    $('spotifyPlaylistInput').value = '';
    $('spotifyPlaylistInput').disabled = true;
    $('spotifyPreference').disabled = true;
    $('spotifyPlaylistSave').disabled = true;
    $('spotifyPlaylistStatus').textContent = '';
    try {
        const result = await api('spotify-playlist');
        if (!client || client.id !== clientId || version !== playlistLoadVersion || $('accountWindow').hidden) return;
        $('spotifyPlaylistInput').value = result.playlistId ? `https://open.spotify.com/playlist/${result.playlistId}` : '';
        $('spotifyPreference').value = result.preference || 'share';
        $('spotifyPlaylistInput').disabled = false;
        $('spotifyPreference').disabled = false;
        $('spotifyPlaylistSave').disabled = false;
    } catch (error) {
        if (client && client.id === clientId && version === playlistLoadVersion && !$('accountWindow').hidden) {
            $('spotifyPlaylistStatus').textContent = t('spotifyLoadError');
        }
    }
}
$('spotifyPlaylistForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!client || $('spotifyPlaylistSave').disabled) return;
    const clientId = client.id;
    const version = playlistLoadVersion;
    const playlist = $('spotifyPlaylistInput').value;
    const preference = $('spotifyPreference').value;
    $('spotifyPlaylistInput').disabled = true;
    $('spotifyPreference').disabled = true;
    $('spotifyPlaylistSave').disabled = true;
    try {
        await api('spotify-playlist', { method: 'POST', body: JSON.stringify({ playlist, preference }) });
        if (client && client.id === clientId && version === playlistLoadVersion) $('spotifyPlaylistStatus').textContent = t('spotifySaved');
    } catch (error) {
        if (client && client.id === clientId && version === playlistLoadVersion) {
            $('spotifyPlaylistStatus').textContent = t(error.status === 409 ?
                (error.code === 'playlist_owner_mismatch' ? 'spotifyOwnerMismatch' : 'spotifyUnavailable') :
                error.status === 400 && error.code === 'invalid_playlist' ? 'spotifyInvalid' : 'error');
        }
    } finally {
        if (client && client.id === clientId && version === playlistLoadVersion) {
            $('spotifyPlaylistInput').disabled = false;
            $('spotifyPreference').disabled = false;
            $('spotifyPlaylistSave').disabled = false;
        }
    }
});
$('nicknameForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
        const result = await api('nickname', { method: 'POST', body: JSON.stringify({ nick: $('nickname').value }) });
        client.nick = result.nick;
        renderShop();
        renderPersonalAccount();
        $('accountStatus').textContent = t('nicknameSaved');
    } catch (error) {
        console.error('Unable to update nickname:', error);
        $('accountStatus').textContent = t(error.message === 'nickname_taken' ? 'nicknameTaken' : 'error');
    }
});
$('deleteLastOrder').onclick = () => {
    if (pending || deletingPersonalOrder || $('deleteReview').open) return;
    const last = accountOrders.reduce((latest, order) => !latest || order.id > latest.id ? order : latest, null);
    if (!last) return;
    const dialog = $('deleteReview');
    dialog.innerHTML = window.orderReceipt.deleteConfirm(personalConfig.client, personalConfig.ui, client,
        { ...last, orderId: last.id }, true);
    dialog.hidden = false;
    window.orderReceipt.bindDeleteConfirm(dialog,
        () => { if (!deletingPersonalOrder) closeDeleteReview(); },
        () => submitPersonalDeletion(last));
    dialog.showModal();
    $('deleteOrderConfirmButtonNo').focus();
};
function closeDeleteReview(restoreFocus = true) {
    const dialog = $('deleteReview');
    const wasOpen = dialog.open;
    if (wasOpen) dialog.close();
    dialog.hidden = true;
    if (wasOpen && restoreFocus) $('deleteLastOrder').focus();
}
async function submitPersonalDeletion(last) {
    if (deletingPersonalOrder || pending) return;
    deletingPersonalOrder = true;
    $('deleteLastOrder').disabled = true;
    $('deleteOrderConfirmButtonYes').disabled = true;
    $('deleteOrderConfirmButtonNo').disabled = true;
    $('deleteOrderConfirmCloseButton').disabled = true;
    const customer = client;
    let deleted;
    try {
        deleted = await api('delete-last-order', { method: 'POST', body: JSON.stringify({ orderId: last.id }) });
    } catch (error) {
        console.error('Unable to delete the last order:', error);
        if (!client || client.id !== customer.id) return;
        if (error.status === 401 || error.message === 'personal_blocked') {
            closeDeleteReview(false);
            await showRegistration();
            showNotice(t(error.message === 'personal_blocked' ? 'blocked' : 'sessionExpired'));
            return;
        }
        const message = t(error.status === 409 ? 'deleteChanged' : 'error');
        $('accountStatus').textContent = message;
        let status = $('deleteReview').querySelector('[role="alert"]');
        if (!status) {
            status = document.createElement('p');
            status.setAttribute('role', 'alert');
            $('deleteReview').append(status);
        }
        status.textContent = message;
        $('deleteOrderConfirmButtonNo').disabled = false;
        $('deleteOrderConfirmCloseButton').disabled = false;
        $('deleteOrderConfirmButtonYes').disabled = error.status === 409;
        return;
    } finally {
        deletingPersonalOrder = false;
    }
    if (!client || client.id !== customer.id) return;
    closeDeleteReview(false);
    showPersonalReceipt(window.orderReceipt.deleted(personalConfig.client, personalConfig.ui,
        { ...deleted, name: customer.name, clientId: customer.id }));
    try {
        const session = await api('session');
        if (!session.client) {
            await showRegistration();
            return;
        }
        client = session.client;
        renderShop();
        await loadPersonalAccount();
        $('accountStatus').textContent = t('orderDeleted');
    } catch (error) {
        console.error('Order deleted but account refresh failed:', error);
        $('accountStatus').textContent = t('orderDeletedRefresh');
    }
}

start();
