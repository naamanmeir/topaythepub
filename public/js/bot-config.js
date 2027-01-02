let botConfigLoaded = false;
let botConfigData;
let botErrorsNext = null;

const providerModelFields = {
    google: ['googleModel', 'googleMaxTokens'],
    openai: ['openaiModel', 'openaiMaxTokens'],
    anthropic: ['anthropicModel', 'maxTokens'],
    huggingface: ['huggingfaceModel', 'huggingfaceMaxTokens'],
    grok: ['grokModel', 'grokMaxTokens']
};

async function requestBotFacts(method, id, fact) {
    const log = document.getElementById('botFactsLog');
    try {
        const response = await fetch(`/manage/bot-facts${id ? `/${id}` : ''}`, {
            method, cache: 'no-store',
            ...(method === 'GET' || method === 'DELETE' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(typeof fact === 'object' ? fact : { fact }) })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || response.status);
        renderBotFacts(result.facts);
        log.textContent = method === 'GET' ? ''
            : id === 'cleanup-empty' ? 'עובדות ריקות הוסרו.'
                : id === 'order' ? 'הסדר נשמר.' : 'נשמר.';
        return true;
    } catch (error) {
        log.textContent = `לא ניתן לעדכן את העובדות: ${error.message}`;
        return false;
    }
}

function renderBotFacts(facts) {
    const list = document.getElementById('botFactsList');
    list.replaceChildren();
    const button = (text, onClick, className) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.textContent = text;
        if (className) item.className = className;
        item.addEventListener('click', onClick);
        return item;
    };
    for (const [index, item] of facts.entries()) {
        const { id, enabled } = item;
        const fact = typeof item.fact === 'string' ? item.fact : '';
        const level = Number.isSafeInteger(item.level) && item.level >= 0 && item.level <= 100 ? item.level : 50;
        const row = document.createElement('div');
        row.className = `row botFactRow${enabled ? '' : ' is-off'}${fact.trim() ? '' : ' is-empty'}`;
        row.dataset.factId = id;
        const number = document.createElement('span');
        number.className = 'botFactNumber';
        number.textContent = String(index + 1);
        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.className = 'botFactToggle';
        toggle.checked = enabled;
        toggle.title = 'עובדה פעילה: הרובוטים משתמשים בה';
        toggle.setAttribute('aria-label', toggle.title);
        toggle.addEventListener('change', async () => {
            toggle.disabled = true;
            if (!(await requestBotFacts('PATCH', `${id}/enabled`, { enabled: toggle.checked }))) {
                toggle.checked = !toggle.checked;
                toggle.disabled = false;
            }
        });
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 1000;
        input.value = fact;
        input.placeholder = 'עובדה ריקה — ניתן למלא או להסיר';
        input.readOnly = true;
        const priorityLabel = document.createElement('span');
        priorityLabel.className = 'botFactPriorityLabel';
        priorityLabel.textContent = `עדיפות ${level}/100`;
        const priorityInput = document.createElement('input');
        priorityInput.type = 'number';
        priorityInput.className = 'botFactPriorityInput';
        priorityInput.min = 0;
        priorityInput.max = 100;
        priorityInput.step = 1;
        priorityInput.required = true;
        priorityInput.value = String(level);
        priorityInput.title = 'עדיפות בצ׳אטבוט: 0 מתעלם, 50 ניטרלי, 100 בלעדי בין העובדות';
        priorityInput.setAttribute('aria-label', priorityInput.title);
        priorityInput.hidden = true;
        const actions = document.createElement('span');
        actions.className = 'botFactActions';
        const move = (direction, text, label, disabled) => {
            const moveButton = button(text, async () => {
                const ids = facts.map(item => item.id);
                const targetIndex = index + direction;
                [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
                moveButton.disabled = true;
                if (!(await requestBotFacts('PUT', 'order', { ids }))) moveButton.disabled = false;
            }, 'botFactMove');
            moveButton.title = label;
            moveButton.setAttribute('aria-label', label);
            moveButton.disabled = disabled;
            return moveButton;
        };
        const moveUp = move(-1, '↑', 'העברת העובדה למעלה', index === 0);
        const moveDown = move(1, '↓', 'העברת העובדה למטה', index === facts.length - 1);
        const showActions = editing => {
            input.readOnly = !editing;
            priorityInput.hidden = !editing;
            priorityLabel.hidden = editing;
            if (!editing) {
                input.value = fact;
                priorityInput.value = String(level);
            }
            actions.replaceChildren();
            actions.append(moveUp, moveDown);
            if (editing) {
                const save = button('שמירה', async () => {
                    const text = input.value.trim();
                    const updatedLevel = Number(priorityInput.value);
                    if (!text) return input.focus();
                    if (!priorityInput.value || !Number.isSafeInteger(updatedLevel) || updatedLevel < 0 || updatedLevel > 100) {
                        document.getElementById('botFactsLog').textContent = 'העדיפות חייבת להיות מספר שלם בין 0 ל-100.';
                        return priorityInput.focus();
                    }
                    if (text === fact && updatedLevel === level) return showActions(false);
                    save.disabled = true;
                    if (!(await requestBotFacts('PUT', id, { fact: text, level: updatedLevel }))) showActions(true);
                }, 'green');
                actions.append(save, button('ביטול', () => { input.value = fact; showActions(false); }));
                input.focus();
            } else {
                actions.append(button('עריכה', () => showActions(true)));
                if (id > 1) actions.append(button('מחיקה', async () => { if (await window.uiConfirm('למחוק את העובדה?', { danger: true })) requestBotFacts('DELETE', id); }));
            }
        };
        input.addEventListener('keydown', event => {
            if (event.key === 'Enter') event.preventDefault();
            if (event.key === 'Enter' && !input.readOnly) actions.querySelector('.green').click();
            if (event.key === 'Escape' && !input.readOnly) { input.value = fact; showActions(false); }
        });
        priorityInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') { event.preventDefault(); actions.querySelector('.green').click(); }
            if (event.key === 'Escape') showActions(false);
        });
        showActions(false);
        row.append(number, toggle, input, priorityLabel, priorityInput, actions);
        list.append(row);
    }
    document.getElementById('botFactCleanup').disabled = !facts.some(({ fact }) => typeof fact !== 'string' || !fact.trim());
}

async function loadBotConfig() {
    if (botConfigLoaded) return;
    const log = document.getElementById('botConfigLog');
    try {
        const response = await fetch('/manage/bot-config', { cache: 'no-store' });
        if (response.status === 403) throw new Error('ההגדרות זמינות למנהל מערכת בלבד.');
        if (!response.ok) throw new Error('לא ניתן לטעון את ההגדרות.');
        botConfigData = await response.json();
        renderBotConfig();
        botConfigLoaded = true;
        document.getElementById('botErrorsSection').hidden = false;
        document.getElementById('botTestSection').hidden = false;
        document.getElementById('botFactsSection').hidden = false;
        window.buildManageTabs?.(document.getElementById('chatbot'));
        await requestBotFacts('GET');
        await loadBotErrors(true);
        log.textContent = '';
    } catch (error) {
        log.textContent = error.message;
    }
}

async function loadBotErrors(refresh) {
    const list = document.getElementById('botErrorsList');
    const log = document.getElementById('botErrorsLog');
    const more = document.getElementById('botErrorsMore');
    try {
        const suffix = refresh || botErrorsNext === null ? '' : `?before=${encodeURIComponent(botErrorsNext)}`;
        const response = await fetch('/manage/bot-errors' + suffix, { cache: 'no-store' });
        if (!response.ok) throw new Error('לא ניתן לטעון את שגיאות האוטומטים.');
        const data = await response.json();
        if (refresh) list.replaceChildren();
        for (const error of data.errors) {
            const entry = document.createElement('details');
            entry.className = 'botErrorEntry';
            const title = document.createElement('summary');
            title.textContent = `${error.time} | ${error.bot} | ${error.message}`;
            const details = document.createElement('pre');
            details.textContent = error.stack || error.message;
            entry.append(title, details);
            list.append(entry);
        }
        botErrorsNext = data.nextBefore;
        more.hidden = botErrorsNext === null;
        log.textContent = list.childElementCount ? '' : (botErrorsNext === null ? 'אין שגיאות אוטומטים ביומן.' : 'לא נמצאו שגיאות בחלק זה של היומן.');
    } catch (error) {
        log.textContent = error.message;
    }
}

function movePairRow(rows, row, direction) {
    const neighbor = direction === 'up' ? row.previousElementSibling : row.nextElementSibling;
    if (!neighbor) return false;
    rows.insertBefore(direction === 'up' ? row : neighbor, direction === 'up' ? neighbor : row);
    return true;
}

function buildPairsField(section, field) {
    const wrapper = document.createElement('div');
    wrapper.className = 'botPairs';
    wrapper.dataset.section = section.key;
    wrapper.dataset.field = field.key;
    wrapper.dataset.fieldType = 'pairs';
    const name = document.createElement('span');
    name.textContent = field.label;
    const rows = document.createElement('div');
    const addRow = (item = { command: '', message: '' }) => {
        const row = document.createElement('div');
        row.className = 'botPairRow';
        const command = document.createElement('input');
        command.type = 'text';
        command.maxLength = 100;
        command.placeholder = 'פקודה (למשל: !wifi)';
        command.value = item.command;
        const message = document.createElement('textarea');
        message.maxLength = 2000;
        message.placeholder = 'ההודעה שדייויד יגיד';
        message.value = item.message;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'הסרה';
        remove.addEventListener('click', () => {
            row.remove();
            updateMoveButtons();
            document.getElementById('botConfigForm').dispatchEvent(new Event('input', { bubbles: true }));
        });
        const order = document.createElement('span');
        order.className = 'botPairOrder';
        const moveButton = (direction, text) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = text;
            button.setAttribute('aria-label', `${text} הוראה`);
            button.addEventListener('click', () => {
                if (!movePairRow(rows, row, direction)) return;
                updateMoveButtons();
                document.getElementById('botConfigForm').dispatchEvent(new Event('input', { bubbles: true }));
            });
            return button;
        };
        const moveUp = moveButton('up', 'למעלה');
        const moveDown = moveButton('down', 'למטה');
        order.append(moveUp, moveDown);
        const sendLabel = document.createElement('label');
        sendLabel.className = 'botPairSend';
        const send = document.createElement('input');
        send.type = 'checkbox';
        send.checked = item.send !== false;
        sendLabel.append(send, ' שליחה לדייויד (ניסוח מחדש)');
        row.append(command, message, sendLabel, order, remove);
        rows.append(row);
        updateMoveButtons();
    };
    function updateMoveButtons() {
        Array.from(rows.children).forEach((row, index, list) => {
            const buttons = row.querySelectorAll('.botPairOrder button');
            buttons[0].disabled = index === 0;
            buttons[1].disabled = index === list.length - 1;
        });
    }
    botConfigData.settings[section.key][field.key].forEach(addRow);
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = 'הוספת הוראה';
    add.addEventListener('click', () => addRow());
    wrapper.append(name, rows, add);
    return wrapper;
}

function renderBotConfig() {
    const sections = document.getElementById('botConfigSections');
    const credentials = document.getElementById('botCredentials');
    const opened = new Set(Array.from(sections.querySelectorAll('details[open]'), item => item.dataset.section));
    const facts = document.getElementById('botFactsSection');
    document.getElementById('botConfigForm').after(facts);
    sections.replaceChildren();
    credentials.replaceChildren();
    for (const section of botConfigData.sections) {
        const container = document.createElement('details');
        container.className = 'staff-section';
        container.dataset.section = section.key;
        container.open = opened.has(section.key);
        const title = document.createElement('summary');
        title.textContent = section.label;
        const grid = document.createElement('div');
        grid.className = section.key === 'chatbot' ? 'botConfigGroups' : 'botConfigGrid';
        const groups = {};
        const providerSettings = {};
        const providerTargets = {};
        let providerInput;
        if (section.key === 'chatbot') {
            for (const [key, title] of [
                ['general', 'הפעלה וספק'],
                ['models', 'מודלים והנחיות'],
                ['followUp', 'המשך שיחה ללא קריאה בשם'],
                ['facts', 'עובדות וזיכרון']
            ]) {
                const group = document.createElement('fieldset');
                group.className = 'botConfigGroup';
                const legend = document.createElement('legend');
                legend.textContent = title;
                groups[key] = document.createElement('div');
                groups[key].className = 'botConfigGrid';
                group.append(legend, groups[key]);
                grid.append(group);
            }
            const modelProviderField = section.fields.find(field => field.key === 'provider');
            const modelSettings = document.createElement('fieldset');
            modelSettings.className = 'botConfigGroup botProviderSettings';
            const modelLegend = document.createElement('legend');
            modelLegend.textContent = 'הגדרות למודל הנבחר';
            modelSettings.append(modelLegend);
            for (const [provider, fields] of Object.entries(providerModelFields)) {
                if (!fields.some(fieldKey => section.fields.some(field => field.key === fieldKey))) continue;
                const panel = document.createElement('div');
                panel.className = 'botProviderFields';
                panel.dataset.providerPanel = provider;
                panel.hidden = true;
                const title = document.createElement('h4');
                title.textContent = modelProviderField?.optionLabels?.[provider] || provider;
                const fieldGrid = document.createElement('div');
                fieldGrid.className = 'botConfigGrid';
                panel.append(title, fieldGrid);
                modelSettings.append(panel);
                providerSettings[provider] = panel;
                providerTargets[provider] = fieldGrid;
            }
            groups.models.append(modelSettings);
        }
        for (const field of section.fields) {
            const provider = section.key === 'chatbot'
                ? Object.keys(providerModelFields).find(key => providerModelFields[key].includes(field.key))
                : undefined;
            const target = provider ? providerTargets[provider]
                : section.key !== 'chatbot' ? grid
                : field.key.startsWith('followUp') ? groups.followUp
                : ['factsLimit', 'summarizeFacts', 'factsSummaryChars'].includes(field.key) ? groups.facts
                : ['googleModel', 'googleMaxTokens', 'openaiModel', 'openaiMaxTokens', 'anthropicModel', 'maxTokens', 'huggingfaceModel', 'huggingfaceMaxTokens', 'grokModel', 'grokMaxTokens', 'systemPrompt'].includes(field.key) ? groups.models
                : groups.general;
            if (field.type === 'pairs') {
                target.append(buildPairsField(section, field));
                continue;
            }
            if (field.type === 'relevanceRules') {
                target.append(buildRelevanceRulesField(section, field));
                continue;
            }
            const label = document.createElement('label');
            label.className = `botConfigField${field.type === 'boolean' ? ' botConfigCheck' : ''}`;
            const name = document.createElement('span');
            name.textContent = field.label;
            let input;
            if (field.type === 'select') {
                input = document.createElement('select');
                for (const value of field.options) {
                    const option = document.createElement('option');
                    option.value = value;
                    option.textContent = field.optionLabels?.[value] || value;
                    input.append(option);
                }
            } else {
                input = document.createElement(field.type === 'text' || field.type === 'lines' ? 'textarea' : 'input');
                if (field.type === 'boolean') input.type = 'checkbox';
                else if (field.type === 'number' || field.type === 'optionalNumber' || field.type === 'optionalDecimal') {
                    input.type = 'number';
                    input.min = field.min;
                    input.max = field.max;
                    input.step = field.type === 'optionalDecimal' ? 'any' : '1';
                } else if (field.type === 'date') input.type = 'date';
                else if (input.tagName === 'INPUT') input.type = 'text';
            }
            input.dataset.section = section.key;
            input.dataset.field = field.key;
            input.dataset.fieldType = field.type;
            if (section.key === 'chatbot' && field.key === 'provider') providerInput = input;
            if (field.type === 'boolean') input.checked = botConfigData.settings[section.key][field.key];
            else {
                input.required = !field.allowEmpty && field.type !== 'optionalNumber' && field.type !== 'optionalDecimal';
                input.value = field.type === 'lines'
                    ? botConfigData.settings[section.key][field.key].join('\n')
                    : botConfigData.settings[section.key][field.key] ?? '';
                if (field.max && ['string', 'text'].includes(field.type)) input.maxLength = field.max;
            }
            label.append(name, input);
            target.append(label);
        }
        if (providerInput) {
            const syncProviderSettings = () => {
                for (const [provider, panel] of Object.entries(providerSettings)) {
                    panel.hidden = provider !== providerInput.value;
                }
            };
            providerInput.addEventListener('change', syncProviderSettings);
            syncProviderSettings();
        }
        container.append(title, grid);
        sections.append(container);
    }
    sections.querySelector('details[data-section="chatbot"]')?.after(facts);
    for (const [key, credential] of Object.entries(botConfigData.credentials)) {
        const label = document.createElement('div');
        label.className = 'botConfigField';
        const title = document.createElement('label');
        title.textContent = credential.label;
        const status = document.createElement('small');
        status.textContent = { saved: 'מפתח שמור', environment: 'מוגדר במשתנה סביבה', missing: 'לא הוגדר מפתח' }[credential.source];
        const input = document.createElement('input');
        input.id = `bot-credential-${key}`;
        title.htmlFor = input.id;
        input.type = 'password';
        input.autocomplete = 'new-password';
        input.dataset.credential = key;
        input.placeholder = 'מפתח חדש (לא חובה)';
        const clearLabel = document.createElement('label');
        const clear = document.createElement('input');
        clear.type = 'checkbox';
        clear.dataset.clearCredential = key;
        clear.disabled = credential.source !== 'saved';
        clearLabel.append(clear, document.createTextNode(' מחיקת המפתח השמור'));
        label.append(title, status, input, clearLabel);
        credentials.append(label);
    }
    document.getElementById('botConfigForm').hidden = false;
}

const botTestHistory = [];

function addBotTestMessage(kind, text) {
    const box = document.getElementById('botTestMessages');
    const bubble = document.createElement('div');
    bubble.className = `botTestMessage ${kind}`;
    bubble.textContent = text;
    box.append(bubble);
    box.scrollTop = box.scrollHeight;
}

async function sendBotTest(event) {
    event.preventDefault();
    const input = document.getElementById('botTestInput');
    const send = document.getElementById('botTestSend');
    const message = input.value.trim();
    if (!message) return;
    input.value = '';
    send.disabled = true;
    addBotTestMessage('user', message);
    const pending = document.createElement('div');
    pending.className = 'botTestMessage pending';
    pending.textContent = 'ממתין לתשובה...';
    document.getElementById('botTestMessages').append(pending);
    try {
        const response = await fetch('/manage/bot-test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, history: botTestHistory.slice(-20) })
        });
        const data = await response.json().catch(() => ({}));
        pending.remove();
        if (!response.ok) {
            addBotTestMessage('error', `שגיאה${data.ms ? ` (${(data.ms / 1000).toFixed(1)} שנ׳)` : ''}: ${data.error || response.status}`);
            return;
        }
        botTestHistory.push({ role: 'user', content: message }, { role: 'assistant', content: data.reply });
        addBotTestMessage('bot', data.reply);
        addBotTestMessage('meta', `${data.provider} · ${(data.ms / 1000).toFixed(1)} שנ׳`);
    } catch (error) {
        pending.remove();
        addBotTestMessage('error', `שגיאה: ${error.message}`);
    } finally {
        send.disabled = false;
        input.focus();
        loadBotErrors(true);
    }
}

function setBotSaveState(dirty, text) {
    document.querySelector('.botSaveBar').classList.toggle('is-dirty', dirty);
    document.getElementById('botSaveState').textContent = text;
}

function readRelevanceRules(input) {
    return Array.from(input.querySelectorAll('.botRelevanceRule'), row => ({
        source: row.querySelector('[data-rule="source"]').value,
        match: row.querySelector('[data-rule="match"]').value.trim(),
        tags: row.querySelector('[data-rule="tags"]').value.split(',').map(tag => tag.trim()).filter(Boolean),
        level: Number(row.querySelector('[data-rule="level"]').value)
    }));
}

function buildRelevanceRulesField(section, field) {
    const wrapper = document.createElement('div');
    wrapper.className = 'botPairs';
    wrapper.dataset.section = section.key;
    wrapper.dataset.field = field.key;
    wrapper.dataset.fieldType = field.type;
    const title = document.createElement('span');
    title.textContent = field.label;
    const rows = document.createElement('div');
    const addRow = (rule = { source: 'all', match: '', tags: [], level: 50 }) => {
        const row = document.createElement('div');
        row.className = 'botPairRow botRelevanceRule';
        for (const [key, label] of [
            ['source', 'מקור'], ['match', 'מילות מפתח מופרדות בפסיק, #מזהה או כתובת מקור'],
            ['tags', 'תגיות מופרדות בפסיק'], ['level', 'רמה 0–100']
        ]) {
            const container = document.createElement('label');
            const name = document.createElement('span');
            name.textContent = label;
            const input = document.createElement(key === 'source' ? 'select' : 'input');
            input.dataset.rule = key;
            if (key === 'source') {
                for (const [value, text] of [['all', 'כל המקורות'], ['facts', 'עובדות'], ['forum', 'פורום'], ['search', 'חיפוש'], ['history', 'שיחה קודמת']]) {
                    const option = document.createElement('option');
                    option.value = value;
                    option.textContent = text;
                    input.append(option);
                }
                input.value = rule.source;
            } else {
                input.type = key === 'level' ? 'number' : 'text';
                input.required = key !== 'tags';
                if (key === 'level') {
                    input.min = 0;
                    input.max = 100;
                    input.step = 1;
                } else input.maxLength = key === 'match' ? 200 : 334;
                input.value = key === 'tags' ? rule.tags.join(', ') : rule[key];
            }
            container.append(name, input);
            row.append(container);
        }
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'הסרה';
        remove.addEventListener('click', () => {
            row.remove();
            document.getElementById('botConfigForm').dispatchEvent(new Event('input', { bubbles: true }));
        });
        row.append(remove);
        rows.append(row);
    };
    botConfigData.settings[section.key][field.key].forEach(addRow);
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = 'הוספת כלל';
    add.addEventListener('click', () => {
        addRow();
        document.getElementById('botConfigForm').dispatchEvent(new Event('input', { bubbles: true }));
    });
    wrapper.append(title, rows, add);
    return wrapper;
}

document.addEventListener('DOMContentLoaded', () => {
    const configForm = document.getElementById('botConfigForm');
    configForm.addEventListener('invalid', event => {
        const section = event.target.closest('details.staff-section');
        if (!section) return;
        // Only the first invalid field picks the visible section.
        if (event.target !== configForm.querySelector?.('input:invalid, select:invalid, textarea:invalid')) section.open = true;
        else if (window.showManageSection) window.showManageSection(section);
        else section.open = true;
    }, true);
    for (const type of ['input', 'change']) {
        configForm.addEventListener(type, event => event.target.closest('#botFactsSection') || setBotSaveState(true, 'יש שינויים שלא נשמרו. לחצו על "שמירת הגדרות" כדי להחיל אותם.'));
    }
    const addFact = async () => {
        const input = document.getElementById('botFactNew');
        const priority = document.getElementById('botFactNewPriority');
        const level = Number(priority.value);
        if (!input.value.trim()) return;
        if (!priority.value || !Number.isSafeInteger(level) || level < 0 || level > 100) {
            document.getElementById('botFactsLog').textContent = 'העדיפות חייבת להיות מספר שלם בין 0 ל-100.';
            return priority.focus();
        }
        if (await requestBotFacts('POST', null, { fact: input.value.trim(), level })) {
            input.value = '';
            priority.value = '50';
        }
    };
    document.getElementById('botFactCleanup').addEventListener('click', async event => {
        const button = event.currentTarget;
        if (!await window.uiConfirm('למחוק את כל העובדות הריקות, כולל העובדה הראשונה אם היא ריקה?', { danger: true })) return;
        button.disabled = true;
        if (!(await requestBotFacts('POST', 'cleanup-empty', {}))) button.disabled = false;
    });
    document.getElementById('botFactAdd').addEventListener('click', addFact);
    document.getElementById('botFactNew').addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); addFact(); }
    });
    document.getElementById('botTestForm').addEventListener('submit', sendBotTest);
    document.getElementById('botTestClear').addEventListener('click', () => {
        botTestHistory.length = 0;
        document.getElementById('botTestMessages').replaceChildren();
    });
    document.getElementById('botErrorsRefresh').addEventListener('click', () => loadBotErrors(true));
    document.getElementById('botErrorsMore').addEventListener('click', () => loadBotErrors(false));
    document.getElementById('botConfigForm').addEventListener('submit', async event => {
        event.preventDefault();
        const log = document.getElementById('botConfigLog');
        const settings = {};
        for (const input of document.querySelectorAll('#botConfigSections [data-field]')) {
            const section = input.dataset.section;
            settings[section] ||= {};
            settings[section][input.dataset.field] = input.dataset.fieldType === 'pairs'
                ? Array.from(input.querySelectorAll('.botPairRow'), row => ({ command: row.querySelector('input[type="text"]').value.trim(), message: row.querySelector('textarea').value.trim(), send: row.querySelector('.botPairSend input').checked }))
                    .filter(item => item.command || item.message)
                : input.dataset.fieldType === 'relevanceRules' ? readRelevanceRules(input)
                : input.dataset.fieldType === 'boolean' ? input.checked
                : ['number', 'optionalNumber', 'optionalDecimal'].includes(input.dataset.fieldType) ? (input.value === '' ? null : Number(input.value))
                : input.dataset.fieldType === 'lines' ? input.value.split('\n').map(line => line.trim()).filter(Boolean)
                : input.value.trim();
        }
        const credentials = {};
        for (const input of document.querySelectorAll('[data-credential]')) {
            if (input.value.trim()) credentials[input.dataset.credential] = input.value.trim();
        }
        const clearCredentials = Array.from(document.querySelectorAll('[data-clear-credential]:checked'), input => input.dataset.clearCredential);
        const button = event.currentTarget.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const response = await fetch('/manage/bot-config', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ settings, credentials, clearCredentials })
            });
            if (!response.ok) {
                const result = await response.json();
                throw new Error(`לא ניתן לשמור את ההגדרות: ${result.error || response.status}`);
            }
            botConfigData = await response.json();
            renderBotConfig();
            window.buildManageTabs?.(document.getElementById('chatbot'));
            log.textContent = '';
            setBotSaveState(false, 'ההגדרות נשמרו וחלות מיד על בקשות חדשות.');
        } catch (error) {
            log.textContent = error.message;
            setBotSaveState(true, 'השמירה נכשלה. השינויים עדיין לא נשמרו.');
        } finally {
            button.disabled = false;
        }
    });
});
