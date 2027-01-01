(function () {
    const section = document.getElementById('tickerSection');
    const table = document.getElementById('tickerMessagesTable');
    const status = document.getElementById('tickerMessagesStatus');
    const input = document.getElementById('tickerNewText');
    const add = document.getElementById('tickerAdd');
    const refresh = document.getElementById('tickerRefresh');
    let revision = 0;
    let busy = false;

    function hasEdits() {
        return Array.from(table.querySelectorAll('textarea')).some(field => field.value !== field.dataset.savedText);
    }

    async function request(url, payload) {
        const options = payload === undefined ? {} : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        };
        const response = await fetch(url, options);
        if (!response.ok) {
            const error = new Error('HTTP ' + response.status);
            error.status = response.status;
            throw error;
        }
        return response.json();
    }

    function render(posts) {
        table.replaceChildren();
        const pinned = posts.filter(post => Number(post.pin) === 1);
        if (!pinned.length) {
            const empty = document.createElement('div');
            empty.className = 'hintText';
            empty.textContent = 'אין הודעות נעוצות';
            table.append(empty);
            return;
        }
        for (const post of pinned) {
            const row = document.createElement('div');
            row.className = 'messageControlBar';
            const text = document.createElement('textarea');
            text.className = 'messageInput';
            text.rows = 2;
            text.maxLength = 400;
            text.setAttribute('aria-label', 'תוכן הודעה ' + post.postid);
            text.value = post.post || '';
            text.dataset.savedText = text.value;
            let previousText = post.post == null ? null : post.post;
            const save = document.createElement('button');
            save.type = 'button';
            save.textContent = 'שמירה';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.textContent = 'ביטול שינוי';
            cancel.addEventListener('click', () => { text.value = text.dataset.savedText; });
            save.addEventListener('click', async () => {
                if (busy) return;
                const next = text.value.trim();
                if (!next) { status.textContent = 'יש להזין הודעה'; return; }
                if (next === previousText) { text.value = next; text.dataset.savedText = next; return; }
                if ((typeof displayMessagesSaving !== 'undefined' && displayMessagesSaving) ||
                    (typeof hasUnsavedDisplayMessages === 'function' && hasUnsavedDisplayMessages())) {
                    status.textContent = 'יש לשמור את השינויים בהודעות הפורום לפני עריכת הודעה נעוצה';
                    return;
                }
                const forum = document.getElementById('forumMessagesSection');
                const forumWasInert = forum?.inert;
                busy = true;
                revision++;
                section.inert = true;
                if (forum) forum.inert = true;
                try {
                    await request('/manage/message-board/pinned-text', {
                        postid: Number(post.postid), previousText, text: next
                    });
                    previousText = next;
                    text.value = next;
                    text.dataset.savedText = next;
                    status.textContent = 'ההודעה נשמרה';
                    if (typeof canRefreshDisplayMessages === 'function' && canRefreshDisplayMessages()) {
                        await loadDisplayMessages(true);
                    }
                } catch (error) {
                    console.error('Unable to save pinned message:', error);
                    status.textContent = error.status === 409
                        ? 'ההודעה השתנתה או אינה נעוצה עוד. בטלו את השינוי ורעננו.'
                        : 'לא ניתן לשמור את ההודעה. נסו שוב.';
                } finally {
                    busy = false;
                    section.inert = false;
                    if (forum) forum.inert = forumWasInert;
                }
            });
            row.append(text, save, cancel);
            if (Number(post.display_active) === 0) {
                const inactive = document.createElement('span');
                inactive.className = 'hintText';
                inactive.textContent = 'לא מוצגת';
                row.append(inactive);
            }
            table.append(row);
        }
    }

    async function load(automatic = false) {
        if (busy || hasEdits()) {
            if (!automatic) status.textContent = 'יש לשמור או לבטל שינויים לפני הרענון';
            return false;
        }
        const current = ++revision;
        try {
            const posts = await request('/manage/message-board/posts');
            if (!Array.isArray(posts)) throw new Error('Invalid message list');
            if (current !== revision || busy || hasEdits()) return false;
            render(posts);
            if (!automatic) status.textContent = 'ההודעות עודכנו';
            return true;
        } catch (error) {
            console.error('Unable to load pinned messages:', error);
            status.textContent = 'לא ניתן לטעון הודעות נעוצות. נסו שוב.';
            return false;
        }
    }

    add.addEventListener('click', async () => {
        if (busy) return;
        const text = input.value.trim();
        if (!text) { status.textContent = 'יש להזין הודעה'; return; }
        busy = true;
        revision++;
        section.inert = true;
        try {
            await request('/manage/message-board/custom', {
                text, display_is_temporary: false, display_priority: 1,
                display_duration_min: 5, display_order: 0
            });
            input.value = '';
            status.textContent = 'ההודעה נוספה';
            if (typeof canRefreshDisplayMessages === 'function' && canRefreshDisplayMessages()) {
                await loadDisplayMessages(true);
            }
        } catch (error) {
            console.error('Unable to add pinned message:', error);
            status.textContent = 'לא ניתן להוסיף את ההודעה. נסו שוב.';
            return;
        } finally {
            busy = false;
            section.inert = false;
        }
        if (hasEdits()) status.textContent = 'ההודעה נוספה. שמרו או בטלו שינויים ורעננו.';
        else await load(true);
    });

    refresh.addEventListener('click', () => load());
    window.refreshTickerMessages = load;
    new MutationObserver(() => {
        if (!section.classList.contains('is-tab-hidden')) load(true);
    }).observe(section, { attributes: true, attributeFilter: ['class'] });
    load(true);
}());
