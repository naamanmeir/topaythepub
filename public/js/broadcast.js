// Management panel: send a popup message to connected shop terminals over SSE.
(function () {
    const form = document.getElementById('broadcastForm');
    if (!form) return;
    const text = document.getElementById('broadcastText');
    const count = document.getElementById('broadcastCount');
    const picker = document.getElementById('broadcastPicker');
    const list = document.getElementById('broadcastTargets');
    const status = document.getElementById('broadcastStatus');
    const send = document.getElementById('broadcastSend');
    const audience = () => form.querySelector('input[name="broadcastAudience"]:checked').value;
    const boxes = () => Array.from(list.querySelectorAll('input[type="checkbox"]'));

    async function loadTargets() {
        const selected = new Set(boxes().filter(box => box.checked).map(box => box.value));
        try {
            const response = await fetch('/manage/status/message/recipients', { cache: 'no-store' });
            if (!response.ok) throw new Error(response.status);
            const data = await response.json();
            const apps = data.recipients;
            list.replaceChildren();
            if (!apps.length) {
                const empty = document.createElement('li');
                empty.textContent = 'אין מסופים מחוברים כרגע';
                list.append(empty);
            }
            apps.forEach(app => {
                const item = document.createElement('li');
                const label = document.createElement('label');
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.value = app.id;
                box.checked = selected.has(app.id);
                const connected = new Date(app.connectedAt);
                const since = Number.isNaN(connected.getTime()) ? '' : ` — ${connected.toLocaleTimeString('he-IL', { timeZone: globalThis.systemTimeZone })}`;
                label.append(box, ` ${app.personal ? 'אישי' : 'חנות'} — ${app.customer || 'מסוף'} — ${app.user}${since}`);
                item.append(label);
                list.append(item);
            });
        } catch (error) {
            console.error('Unable to load terminals:', error);
            status.textContent = 'לא ניתן לטעון את רשימת המסופים.';
        }
    }

    text.addEventListener('input', () => { count.textContent = text.value.length; });
    form.querySelectorAll('input[name="broadcastAudience"]').forEach(radio => radio.addEventListener('change', () => {
        picker.hidden = audience() !== 'selected';
        if (!picker.hidden) loadTargets();
    }));
    document.getElementById('broadcastReload').addEventListener('click', loadTargets);
    document.getElementById('broadcastAll').addEventListener('click', () => boxes().forEach(box => { box.checked = true; }));
    document.getElementById('broadcastNone').addEventListener('click', () => boxes().forEach(box => { box.checked = false; }));

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const message = text.value.trim();
        const ids = boxes().filter(box => box.checked).map(box => box.value);
        if (!message) return;
        if (audience() === 'selected' && !ids.length) {
            status.textContent = 'בחרו לפחות נמען אחד.';
            return;
        }
        send.disabled = true;
        status.textContent = 'שולח...';
        try {
            const response = await fetch('/manage/status/message', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message, audience: audience(), ids })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || response.status);
            status.textContent = data.sent
                ? `ההודעה נשלחה ל-${data.sent} מסופים.`
                : 'לא נמצאו מסופים מחוברים לשליחה. רעננו את הרשימה ונסו שוב.';
            if (data.sent) { text.value = ''; count.textContent = '0'; }
        } catch (error) {
            console.error('Unable to send message:', error);
            status.textContent = 'השליחה נכשלה.';
        } finally {
            send.disabled = false;
        }
    });
})();
