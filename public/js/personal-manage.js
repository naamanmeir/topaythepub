'use strict';

let personalSelectedClient = null;
let personalInviteClient = null;
let personalInviteSequence = 0;

async function personalManageRequest(path, body) {
    const response = await fetch('/manage/personal/' + path, body === undefined ? { cache: 'no-store' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response.json();
}

async function loadPersonalSettings() {
    const status = document.getElementById('personalSettingsStatus');
    const form = document.getElementById('personalSettingsForm');
    try {
        const settings = await personalManageRequest('settings');
        for (const [key, value] of Object.entries(settings)) {
            const field = form.elements.namedItem(key);
            if (field.type === 'checkbox') field.checked = value;
            else field.value = value;
        }
        form.hidden = false;
        status.textContent = '';
    } catch (error) {
        console.error('Unable to load personal settings:', error);
        status.textContent = 'לא ניתן לטעון הגדרות. נסו שוב.';
    }
}

document.getElementById('personalSettingsForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const settings = {};
    for (const key of ['enabled', 'orderingEnabled', 'useCustomColors']) settings[key] = form.elements.namedItem(key).checked;
    settings.sessionDays = Number(form.elements.namedItem('sessionDays').value);
    for (const key of ['welcomeHeadingHe', 'welcomeHeadingEn', 'welcomeTitleHe', 'welcomeTitleEn',
        'welcomeHe', 'welcomeEn', 'announcementHe', 'announcementEn', 'primaryColor', 'backgroundColor']) {
        settings[key] = form.elements.namedItem(key).value;
    }
    const status = document.getElementById('personalSettingsStatus');
    try {
        await personalManageRequest('settings', settings);
        status.textContent = 'ההגדרות נשמרו.';
    } catch (error) {
        console.error('Unable to save personal settings:', error);
        status.textContent = 'שמירת ההגדרות נכשלה. נסו שוב.';
    }
});

document.getElementById('personalResetAll').addEventListener('click', async () => {
    if (!confirm('לנתק את כל המשתמשים מכל המכשירים האישיים?')) return;
    try {
        await personalManageRequest('reset-sessions', { clientId: null });
        document.getElementById('personalSettingsStatus').textContent = 'כל המכשירים האישיים נותקו.';
    } catch (error) {
        console.error('Unable to reset personal sessions:', error);
        document.getElementById('personalSettingsStatus').textContent = 'ההתנתקות נכשלה.';
    }
});

async function loadPersonalCustomer(id) {
    const status = document.getElementById('personalCustomerStatus');
    try {
        const data = await personalManageRequest('customer/' + id);
        if (personalSelectedClient !== id) return;
        document.getElementById('personalCustomerName').textContent = data.client.name;
        document.getElementById('personalCustomerPanel').hidden = false;
        const details = document.getElementById('personalCustomerDetails');
        details.elements.namedItem('name').value = data.client.name;
        details.elements.namedItem('nick').value = data.client.nick;
        details.elements.namedItem('account').value = data.client.account;
        const policy = document.getElementById('personalCustomerPolicy');
        policy.elements.namedItem('blocked').checked = Boolean(data.directory.blocked);
        policy.elements.namedItem('notes').value = data.directory.notes || '';
        const all = document.getElementById('personalAllProducts');
        all.checked = data.allowedProducts === null;
        const products = document.getElementById('personalProducts');
        products.replaceChildren(...data.products.map(product => {
            const label = document.createElement('label');
            label.className = 'row';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = String(product.id);
            checkbox.checked = data.allowedProducts === null || data.allowedProducts.includes(product.id);
            checkbox.disabled = all.checked;
            label.append(checkbox, document.createTextNode(`${product.name}${product.stock > 0 ? '' : ' (לא בתפריט)'}`));
            return label;
        }));
        const list = document.getElementById('personalMessages');
        list.replaceChildren(...data.messages.map(message => {
            const li = document.createElement('li');
            const text = document.createElement('span');
            text.textContent = (message.audio_file ? 'הודעת שמע' : message.message) + ' ';
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'מחיקה';
            remove.onclick = async () => {
                if (!confirm('למחוק את ההודעה?')) return;
                try {
                    await personalManageRequest('delete-message', { clientId: id, messageId: Number(message.id) });
                    await loadPersonalCustomer(id);
                } catch (error) {
                    console.error('Unable to delete personal message:', error);
                    status.textContent = 'מחיקת ההודעה נכשלה.';
                }
            };
            li.append(text, remove);
            return li;
        }));
        status.textContent = '';
    } catch (error) {
        console.error('Unable to load personal customer:', error);
        status.textContent = 'לא ניתן לטעון את המשתמש.';
    }
}

function selectPersonalCustomer(id) {
    personalSelectedClient = id;
    document.getElementById('personalCustomerPanel').hidden = true;
    document.getElementById('personalCustomerSection').open = true;
    loadPersonalCustomer(id);
}

async function loadPersonalRegistered() {
    const status = document.getElementById('personalRegisteredStatus');
    const list = document.getElementById('personalRegisteredList');
    try {
        const users = await personalManageRequest('registered');
        list.replaceChildren(...users.map(user => {
            const row = document.createElement('tr');
            const dates = [user.registeredAt, user.lastActivity].map(value =>
                value ? new Date(value).toLocaleString('he-IL') : 'לא ידוע');
            const cells = [
                user.name + (user.nick && user.nick !== user.name ? ` (${user.nick})` : ''),
                ...dates, `${user.signedIn} / ${user.recent}`, user.blocked ? 'חסום' : 'גישה מותרת'
            ];
            for (const value of cells) {
                const cell = document.createElement('td');
                cell.textContent = value;
                row.append(cell);
            }
            const cell = document.createElement('td');
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'ניהול';
            button.onclick = () => {
                selectPersonalCustomer(user.id);
                document.getElementById('personalCustomerSection').scrollIntoView({ behavior: 'smooth' });
            };
            cell.append(button);
            row.append(cell);
            return row;
        }));
        status.textContent = users.length ? `${users.length} משתמשים רשומים` : 'אין משתמשים רשומים.';
    } catch (error) {
        console.error('Unable to load registered personal customers:', error);
        status.textContent = 'טעינת המשתמשים נכשלה.';
    }
}

document.getElementById('personalRegisteredSection').addEventListener('toggle', event => {
    if (event.currentTarget.open) loadPersonalRegistered();
});
document.getElementById('personalRefreshRegistered').addEventListener('click', loadPersonalRegistered);

document.getElementById('personalCustomerDetails').addEventListener('submit', async event => {
    event.preventDefault();
    if (!confirm('הפרטים משותפים למסוף ולחשבונאות. לשמור את השינויים?')) return;
    const form = event.currentTarget;
    const status = document.getElementById('personalCustomerStatus');
    try {
        await personalManageRequest('customer-details', {
            clientId: personalSelectedClient, name: form.elements.namedItem('name').value,
            nick: form.elements.namedItem('nick').value, account: Number(form.elements.namedItem('account').value)
        });
        await loadPersonalCustomer(personalSelectedClient);
        if (document.getElementById('personalRegisteredSection').open) await loadPersonalRegistered();
        status.textContent = 'פרטי הלקוח נשמרו.';
    } catch (error) {
        console.error('Unable to save customer details:', error);
        status.textContent = 'השמירה נכשלה. ודאו שהפרטים תקינים ואינם תפוסים.';
    }
});

document.getElementById('personalCustomerPolicy').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById('personalCustomerStatus');
    try {
        await personalManageRequest('customer-policy', {
            clientId: personalSelectedClient, blocked: form.elements.namedItem('blocked').checked,
            notes: form.elements.namedItem('notes').value
        });
        if (document.getElementById('personalRegisteredSection').open) await loadPersonalRegistered();
        status.textContent = 'ההגדרות האישיות נשמרו.';
    } catch (error) {
        console.error('Unable to save personal policy:', error);
        status.textContent = 'שמירת ההגדרות האישיות נכשלה.';
    }
});

function setupPersonalCustomerSearch(searchId, resultsId, statusId, select, onInput = () => {}) {
    let sequence = 0;
    let timer;
    const search = document.getElementById(searchId);
    const results = document.getElementById(resultsId);
    const status = document.getElementById(statusId);
    search.addEventListener('input', () => {
        clearTimeout(timer);
        const current = ++sequence;
        const query = search.value.trim();
        results.replaceChildren();
        status.textContent = '';
        onInput();
        if (query.length < 2) return;
        timer = setTimeout(async () => {
            try {
                const customers = await personalManageRequest('customers?q=' + encodeURIComponent(query));
                if (current !== sequence) return;
                if (!customers.length) results.textContent = 'לא נמצאו משתמשים.';
                for (const client of customers) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = client.name + (client.nick && client.nick !== client.name ? ` (${client.nick})` : '');
                    button.onclick = () => {
                        sequence++;
                        search.value = button.textContent;
                        results.replaceChildren();
                        select(Number(client.id));
                    };
                    results.append(button);
                }
            } catch (error) {
                if (current !== sequence) return;
                console.error('Personal customer search failed:', error);
                status.textContent = 'החיפוש נכשל.';
            }
        }, 250);
    });
}

setupPersonalCustomerSearch('personalCustomerSearch', 'personalCustomerResults', 'personalCustomerStatus', selectPersonalCustomer);
setupPersonalCustomerSearch('personalInviteSearch', 'personalInviteResults', 'personalInviteStatus', id => {
    personalInviteClient = id;
    document.getElementById('personalInvite').disabled = false;
}, () => {
    personalInviteSequence++;
    personalInviteClient = null;
    document.getElementById('personalInvite').disabled = true;
    document.getElementById('personalInviteLink').value = '';
});

document.getElementById('personalAllProducts').addEventListener('change', event => {
    document.querySelectorAll('#personalProducts input').forEach(input => { input.disabled = event.target.checked; });
});
document.getElementById('personalSaveProducts').addEventListener('click', async () => {
    const allowedProducts = document.getElementById('personalAllProducts').checked ? null :
        Array.from(document.querySelectorAll('#personalProducts input:checked'), input => Number(input.value));
    try {
        await personalManageRequest('products', { clientId: personalSelectedClient, allowedProducts });
        document.getElementById('personalCustomerStatus').textContent = 'המוצרים נשמרו.';
    } catch (error) {
        console.error('Unable to save personal products:', error);
        document.getElementById('personalCustomerStatus').textContent = 'שמירת המוצרים נכשלה.';
    }
});
document.getElementById('personalResetCustomer').addEventListener('click', async () => {
    if (!confirm('לנתק את המשתמש מכל המכשירים האישיים?')) return;
    try {
        await personalManageRequest('reset-sessions', { clientId: personalSelectedClient });
        document.getElementById('personalCustomerStatus').textContent = 'המכשירים נותקו.';
    } catch (error) {
        console.error('Unable to reset customer sessions:', error);
        document.getElementById('personalCustomerStatus').textContent = 'ההתנתקות נכשלה.';
    }
});
document.getElementById('personalDeleteCustomer').addEventListener('click', async () => {
    if (!confirm('למחוק את המשתמש מהאפליקציה האישית? הוא ינותק וייאלץ להירשם מחדש בקישור חדש.')) return;
    const status = document.getElementById('personalCustomerStatus');
    try {
        await personalManageRequest('delete-user', { clientId: personalSelectedClient });
        document.getElementById('personalCustomerPanel').hidden = true;
        status.textContent = 'המשתמש נמחק מהאפליקציה האישית.';
        if (document.getElementById('personalRegisteredSection').open) await loadPersonalRegistered();
    } catch (error) {
        console.error('Unable to delete personal user:', error);
        status.textContent = 'מחיקת המשתמש נכשלה.';
    }
});
document.getElementById('personalInviteHours').addEventListener('input', () => {
    personalInviteSequence++;
    document.getElementById('personalInviteLink').value = '';
    document.getElementById('personalInviteStatus').textContent = '';
    document.getElementById('personalInvite').disabled = personalInviteClient === null;
});
document.getElementById('personalInvite').addEventListener('click', async () => {
    const field = document.getElementById('personalInviteHours');
    const input = document.getElementById('personalInviteLink');
    const button = document.getElementById('personalInvite');
    const status = document.getElementById('personalInviteStatus');
    input.value = '';
    status.textContent = '';
    if (!field.reportValidity()) return;
    const clientId = personalInviteClient;
    if (clientId === null) {
        status.textContent = 'יש לבחור משתמש תחילה.';
        return;
    }
    const sequence = ++personalInviteSequence;
    button.disabled = true;
    try {
        const { token } = await personalManageRequest('invite', { clientId, hours: Number(field.value) });
        if (sequence !== personalInviteSequence) return;
        input.value = `${location.origin}/personal/#invite=${token}`;
        input.select();
        status.textContent = 'הקישור נוצר. יש להעתיק ולשלוח אותו באופן פרטי.';
    } catch (error) {
        if (sequence !== personalInviteSequence) return;
        console.error('Unable to create personal invitation:', error);
        status.textContent = 'יצירת הקישור נכשלה. ודאו שהמשתמש אינו חסום ונסו שוב.';
    } finally {
        if (sequence === personalInviteSequence) button.disabled = false;
    }
});
document.getElementById('personalCopyInvite').addEventListener('click', async () => {
    const input = document.getElementById('personalInviteLink');
    const status = document.getElementById('personalInviteStatus');
    if (!input.value) {
        status.textContent = 'יש ליצור קישור תחילה.';
        return;
    }
    try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(input.value);
        status.textContent = 'הקישור הועתק. יש לשלוח אותו באופן פרטי.';
    } catch (error) {
        console.error('Unable to copy invitation:', error);
        input.focus();
        input.select();
        status.textContent = 'לא ניתן להעתיק אוטומטית. העתיקו את הקישור מהשדה.';
    }
});
document.getElementById('personalMessageForm').addEventListener('submit', async event => {
    event.preventDefault();
    const message = document.getElementById('personalMessage');
    try {
        await personalManageRequest('message', { clientId: personalSelectedClient, message: message.value });
        message.value = '';
        await loadPersonalCustomer(personalSelectedClient);
        document.getElementById('personalCustomerStatus').textContent = 'ההודעה נשלחה.';
    } catch (error) {
        console.error('Unable to send personal message:', error);
        document.getElementById('personalCustomerStatus').textContent = 'שליחת ההודעה נכשלה.';
    }
});
