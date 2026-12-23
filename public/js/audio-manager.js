(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const form = $('audioBroadcastForm');
    const settingsPanels = Array.from(document.querySelectorAll('[data-audio-settings]')).map(root => ({
        rows: root.querySelector('[data-audio-settings-rows]'),
        save: root.querySelector('[data-audio-settings-save]'),
        status: root.querySelector('[data-audio-settings-status]')
    }));
    const panels = Array.from(document.querySelectorAll('[data-audio-library]')).map(root => ({
        root,
        name: root.querySelector('[data-audio-name]'),
        file: root.querySelector('[data-audio-file]'),
        upload: root.querySelector('[data-audio-upload]'),
        record: root.querySelector('[data-audio-record]'),
        organize: root.querySelector('[data-audio-organize]'),
        sort: root.querySelector('[data-audio-sort]'),
        search: root.querySelector('[data-audio-search]'),
        count: root.querySelector('[data-audio-count]'),
        refresh: root.querySelector('[data-audio-refresh]'),
        selectAll: root.querySelector('[data-audio-select-all]'),
        clearSelection: root.querySelector('[data-audio-clear-selection]'),
        selectionBar: root.querySelector('[data-audio-selection-bar]'),
        selectedCount: root.querySelector('[data-audio-selected-count]'),
        bulkName: root.querySelector('[data-audio-bulk-name]'),
        bulkRename: root.querySelector('[data-audio-bulk-rename]'),
        bulkDelete: root.querySelector('[data-audio-bulk-delete]'),
        selected: new Set(),
        status: root.querySelector('[data-audio-status]'),
        list: root.querySelector('[data-audio-list]')
    }));
    if (!settingsPanels.length || !form || !panels.length) return;
    const eventLabels = {
        interaction: 'בחירת מוצר',
        order: 'הזמנה שהושלמה',
        postSent: 'שליחת הודעה או תמונה בפורום',
        postReceived: 'הודעה חדשה בפורום',
        messageReceived: 'הודעת מנהל חדשה'
    };
    const choices = [
        ['tone:interaction', 'צליל קצר'],
        ['tone:order', 'צליל הזמנה'],
        ['tone:message', 'צליל הודעה'],
        ['off', 'ללא צליל']
    ];
    let files = [];
    let settingsDraft;
    let savedSettings;
    let settingsSaving = false;
    let settingsVersion = 0;
    let loadingLibrary;
    let libraryLoadFailed = false;
    let recipientSequence = 0;
    let recorder;
    let recordingStream;
    let recordTimer;
    let startingRecording = false;
    let uploadingPanel;
    let libraryMutation = false;
    let leavingPage = false;
    let pendingSaved;
    let broadcastSending = false;
    let previewId = '';
    let previewContext;
    let previewTone;
    let previewClip;
    let previewSequence = 0;
    const delivery = () => form.querySelector('input[name="audioDelivery"]:checked').value;
    const audience = () => form.querySelector('input[name="audioAudience"]:checked').value;
    const boxes = () => Array.from($('audioRecipients').querySelectorAll('input[type="checkbox"]'));

    async function request(url, body) {
        const response = await fetch(url, body === undefined ? { cache: 'no-store' } : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return response.json();
    }

    function option(value, label) {
        const element = document.createElement('option');
        element.value = value;
        element.textContent = label;
        return element;
    }

    function newRequestId() {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }

    function updatePreview() {
        const audio = $('audioBroadcastPreview');
        const id = $('audioBroadcastFile').value;
        $('audioBroadcastPlay').disabled = !id;
        if (id === previewId) return;
        previewId = id;
        if (previewClip === audio) stopPreview();
        audio.pause();
        if (id) {
            audio.src = `/manage/audio/file/${id}`;
            audio.hidden = false;
        } else {
            audio.removeAttribute('src');
            audio.load();
            audio.hidden = true;
        }
    }

    function stopPreview() {
        previewSequence++;
        if (previewTone) {
            const tone = previewTone;
            previewTone = null;
            tone.onended = null;
            tone.stop();
        }
        if (previewClip) {
            const clip = previewClip;
            previewClip = null;
            clip.onended = null;
            clip.onerror = null;
            clip.pause();
        }
    }

    async function playPreview(choice, status, audio) {
        stopPreview();
        const sequence = previewSequence;
        status.textContent = '';
        try {
            if (choice.startsWith('file:')) {
                const id = choice.slice(5);
                if (!files.some(file => file.id === id)) throw new Error('audio_not_found');
                const clip = audio || new Audio(`/manage/audio/file/${id}`);
                previewClip = clip;
                clip.currentTime = 0;
                clip.onended = () => { if (previewClip === clip) previewClip = null; };
                clip.onerror = () => {
                    if (previewClip !== clip) return;
                    previewClip = null;
                    status.textContent = 'לא ניתן להשמיע את הצליל.';
                    console.error('Unable to load audio preview.');
                };
                await clip.play();
            } else if (choice.startsWith('tone:')) {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (!AudioContext) throw new Error('audio_unsupported');
                if (!previewContext) previewContext = new AudioContext();
                if (previewContext.state === 'suspended') await previewContext.resume();
                if (sequence !== previewSequence) return;
                if (previewContext.state !== 'running') throw new Error('audio_unavailable');
                const tone = window.pubAudioTone.play(previewContext, choice.slice(5));
                previewTone = tone;
                tone.onended = () => { if (previewTone === tone) previewTone = null; };
            } else {
                throw new Error('audio_not_found');
            }
        } catch (error) {
            if (sequence !== previewSequence) return;
            previewClip = null;
            console.error('Unable to play audio preview:', error);
            status.textContent = 'לא ניתן להשמיע את הצליל.';
        }
    }

    function renderLibrary(panel) {
        if (!panel.list) return;
        if (!panel.items) panel.items = new Map();
        const scroll = panel.list.parentElement || panel.list;
        const scrollTop = scroll.scrollTop;
        const term = panel.search.value.trim().toLocaleLowerCase('he');
        const sorted = [...files];
        switch (panel.sort.value) {
            case 'name': sorted.sort((a, b) => a.name.localeCompare(b.name, 'he')); break;
            case 'name-desc': sorted.sort((a, b) => b.name.localeCompare(a.name, 'he')); break;
            case 'newest': sorted.sort((a, b) => b.uploadedOrder - a.uploadedOrder); break;
            case 'oldest': sorted.sort((a, b) => a.uploadedOrder - b.uploadedOrder); break;
        }
        const present = new Set(sorted.map(file => file.id));
        for (const id of panel.selected) if (!present.has(id)) panel.selected.delete(id);
        const visible = sorted.filter(file => file.name.toLocaleLowerCase('he').includes(term));
        panel.count.textContent = `${visible.length} מתוך ${files.length} צלילים`;
        updateSelection(panel);
        for (const [id, entry] of panel.items) {
            if (!present.has(id)) {
                entry.item.remove();
                panel.items.delete(id);
            }
        }
        if (!sorted.length) {
            panel.list.textContent = 'ספריית הצלילים ריקה.';
            return;
        }
        if (!panel.items.size) panel.list.textContent = '';
        for (const [position, file] of sorted.entries()) {
            let entry = panel.items.get(file.id);
            if (!entry) {
                const item = document.createElement('div');
                item.className = 'mediaCard audioLibraryItem';
                const name = document.createElement('input');
                name.type = 'text';
                name.maxLength = 80;
                const audio = document.createElement('audio');
                audio.controls = true;
                audio.preload = 'none';
                audio.src = `/manage/audio/file/${file.id}`;
                const rename = document.createElement('button');
                rename.type = 'button';
                rename.textContent = 'שינוי שם';
                rename.addEventListener('click', () => changeLibrary(panel, rename, '/manage/audio/rename',
                    { id: file.id, name: name.value }, 'שם הצליל עודכן.'));
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.textContent = 'הסרה';
                remove.addEventListener('click', () => {
                    if (!window.confirm('להסיר את הצליל מהספרייה? פעולות שמשתמשות בו יחזרו לצליל ברירת המחדל. הודעות שמע שנשלחו יישמרו.')) return;
                    changeLibrary(panel, remove, '/manage/audio/delete', { id: file.id }, 'הצליל הוסר מהספרייה.');
                });
                const up = document.createElement('button');
                const down = document.createElement('button');
                for (const [button, label, offset] of [[up, 'למעלה', -1], [down, 'למטה', 1]]) {
                    button.type = 'button';
                    button.textContent = label;
                    button.addEventListener('click', () => {
                        const expected = files.map(entry => entry.id);
                        const position = expected.indexOf(file.id);
                        if (position < 0 || position + offset < 0 || position + offset >= expected.length) return;
                        const ids = [...expected];
                        [ids[position], ids[position + offset]] = [ids[position + offset], ids[position]];
                        changeLibrary(panel, button, '/manage/audio/order', { ids, expected }, 'סדר הצלילים נשמר.');
                    });
                }
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.className = 'mediaCheck';
                check.addEventListener('change', () => {
                    if (check.checked) panel.selected.add(file.id);
                    else panel.selected.delete(file.id);
                    item.classList.toggle('is-selected', check.checked);
                    updateSelection(panel);
                });
                item.append(name, audio, rename, remove, up, down, check);
                entry = { item, name, rename, remove, up, down, check, serverName: file.name };
                name.value = file.name;
                panel.items.set(file.id, entry);
            }
            if (entry.name.value === entry.serverName) entry.name.value = file.name;
            entry.serverName = file.name;
            entry.name.setAttribute('aria-label', `שם הצליל ${file.name}`);
            entry.rename.setAttribute('aria-label', `שינוי שם: ${file.name}`);
            entry.remove.setAttribute('aria-label', `הסרה: ${file.name}`);
            entry.up.setAttribute('aria-label', `למעלה: ${file.name}`);
            entry.down.setAttribute('aria-label', `למטה: ${file.name}`);
            entry.check.checked = panel.selected.has(file.id);
            entry.check.setAttribute('aria-label', `בחירת ${file.name}`);
            entry.item.classList.toggle('is-selected', entry.check.checked);
            entry.item.hidden = !file.name.toLocaleLowerCase('he').includes(term);
            entry.up.disabled = Boolean(term) || panel.sort.value !== 'manual' || position === 0;
            entry.down.disabled = Boolean(term) || panel.sort.value !== 'manual' || position === sorted.length - 1;
            if (panel.list.children[position] !== entry.item) {
                panel.list.insertBefore(entry.item, panel.list.children[position] || null);
            }
        }
        if (scroll.scrollTop !== scrollTop) scroll.scrollTop = scrollTop;
    }

    function updateSelection(panel) {
        panel.selectionBar.hidden = panel.selected.size === 0;
        panel.selectedCount.textContent = `${panel.selected.size} נבחרו`;
    }

    async function changeSelected(panel, action) {
        if (libraryMutation) {
            panel.status.textContent = 'פעולה אחרת בספרייה עדיין מתבצעת.';
            return;
        }
        if (!panel.selected.size) return;
        const selected = files.filter(file => panel.selected.has(file.id));
        const base = panel.bulkName.value.trim();
        if (action === 'rename' && (!base || /[\u0000-\u001f\u007f]/.test(base))) {
            panel.status.textContent = 'יש להזין שם משותף תקין.';
            return;
        }
        if (action === 'delete' && !window.confirm(`להסיר ${selected.length} צלילים? פעולות שמשתמשות בהם יחזרו לברירת המחדל, והודעות שנשלחו יישמרו.`)) return;
        libraryMutation = true;
        panel.bulkRename.disabled = true;
        panel.bulkDelete.disabled = true;
        let changed = 0;
        const failed = [];
        panel.status.textContent = 'שומר...';
        try {
            for (const [index, file] of selected.entries()) {
                const suffix = ` ${index + 1}`;
                const name = `${base.slice(0, 80 - suffix.length)}${suffix}`;
                const entry = panel.items.get(file.id);
                const previousName = entry?.name.value;
                try {
                    await request(action === 'rename' ? '/manage/audio/rename' : '/manage/audio/delete',
                        action === 'rename' ? { id: file.id, name } : { id: file.id });
                    if (action === 'rename' && entry && previousName === entry.serverName && entry.name.value === previousName) {
                        entry.name.value = name;
                    }
                    panel.selected.delete(file.id);
                    changed++;
                } catch (error) {
                    console.error('Unable to change selected audio:', error);
                    failed.push(file.name);
                }
            }
            if (loadingLibrary) await loadingLibrary;
            const refreshed = await loadAudioManager();
            panel.status.textContent = `${action === 'rename' ? 'שונו' : 'הוסרו'} ${changed} צלילים.` +
                (failed.length ? ` לא אושרה הפעולה עבור: ${failed.join(', ')}.` : '') +
                (!refreshed ? ' רענון הספרייה נכשל.' : '');
        } finally {
            libraryMutation = false;
            panel.bulkRename.disabled = false;
            panel.bulkDelete.disabled = false;
            renderLibrary(panel);
        }
    }

    function syncOptions(select, options, value) {
        const signature = JSON.stringify(options);
        if (select.dataset.optionsSignature !== signature) {
            select.replaceChildren(...options.map(([id, name]) => option(id, name)));
            select.dataset.optionsSignature = signature;
        }
        if (select.value !== value) select.value = value;
    }

    async function changeLibrary(panel, button, url, body, success) {
        if (libraryMutation) {
            panel.status.textContent = 'פעולה אחרת בספרייה עדיין מתבצעת.';
            return;
        }
        libraryMutation = true;
        button.disabled = true;
        panel.status.textContent = 'שומר...';
        try {
            await request(url, body);
            if (loadingLibrary) await loadingLibrary;
            panel.status.textContent = await loadAudioManager() ? success : 'השינוי נשמר, אך רענון הספרייה נכשל.';
        } catch (error) {
            console.error('Unable to change audio library:', error);
            if (error.status === 400) {
                panel.status.textContent = 'לא ניתן לשנות את הספרייה. בדקו את השם ונסו שוב.';
            } else {
                const refreshed = await loadAudioManager();
                panel.status.textContent = refreshed
                    ? 'לא ניתן לאשר את השינוי. הרשימה רועננה; בדקו ונסו שוב.'
                    : 'לא ניתן לאשר את השינוי או לרענן את הספרייה. ייתכן שהשרת אינו זמין; בדקו לפני ניסיון חוזר.';
            }
        } finally {
            button.disabled = false;
            libraryMutation = false;
            renderLibrary(panel);
        }
    }

    async function loadAudioManager() {
        if (loadingLibrary) return loadingLibrary;
        const requestVersion = settingsVersion;
        loadingLibrary = (async () => {
            try {
                const data = await request('/manage/audio');
                const currentFile = $('audioBroadcastFile').value;
                const libraryChanged = JSON.stringify(files) !== JSON.stringify(data.files);
                files = data.files;
                const serverEvents = requestVersion === settingsVersion ? data.events : savedSettings;
                const settingsChanged = savedSettings && JSON.stringify(savedSettings) !== JSON.stringify(serverEvents);
                if (!settingsDraft) settingsDraft = { ...serverEvents };
                let selectionRemoved = false;
                for (const key of Object.keys(eventLabels)) {
                    if (settingsDraft[key].startsWith('file:') &&
                        !files.some(file => `file:${file.id}` === settingsDraft[key])) selectionRemoved = true;
                    if ((savedSettings && settingsDraft[key] === savedSettings[key]) ||
                        (settingsDraft[key].startsWith('file:') &&
                            !files.some(file => `file:${file.id}` === settingsDraft[key]))) {
                        settingsDraft[key] = serverEvents[key];
                    }
                }
                savedSettings = { ...serverEvents };
                for (const [panelIndex, panel] of settingsPanels.entries()) {
                    if (!panel.selects) {
                        panel.selects = {};
                        panel.previewButtons = {};
                        for (const [key, label] of Object.entries(eventLabels)) {
                            const wrapper = document.createElement('div');
                            wrapper.className = 'botConfigField audioSettingField';
                            const title = document.createElement('label');
                            const select = document.createElement('select');
                            select.id = `audio-event-${panelIndex}-${key}`;
                            title.htmlFor = select.id;
                            title.textContent = label;
                            select.dataset.audioEvent = key;
                            select.addEventListener('change', () => {
                                settingsDraft[key] = select.value;
                                for (const other of settingsPanels) {
                                    for (const field of other.rows.querySelectorAll('select[data-audio-event]')) {
                                        if (field.dataset.audioEvent === key) field.value = select.value;
                                    }
                                    other.previewButtons[key].disabled = select.value === 'off' || !select.value;
                                    other.status.textContent = '';
                                }
                            });
                            const preview = document.createElement('button');
                            preview.type = 'button';
                            preview.className = 'audioPreviewButton';
                            preview.textContent = '▶';
                            preview.setAttribute('aria-label', `השמעת צליל: ${label}`);
                            preview.addEventListener('click', () => playPreview(select.value, panel.status));
                            wrapper.append(title, select, preview);
                            panel.rows.append(wrapper);
                            panel.selects[key] = select;
                            panel.previewButtons[key] = preview;
                        }
                    }
                    const options = [...choices, ...files.map(file => [`file:${file.id}`, file.name])];
                    for (const [key, select] of Object.entries(panel.selects)) {
                        syncOptions(select, options, settingsDraft[key]);
                        select.disabled = settingsSaving;
                        panel.previewButtons[key].disabled = !select.value || select.value === 'off';
                    }
                    panel.save.disabled = settingsSaving;
                    if (selectionRemoved) panel.status.textContent = 'צליל שנבחר הוסר; הבחירה עודכנה.';
                    else if (libraryChanged) panel.status.textContent = 'ספריית הצלילים עודכנה.';
                    else if (settingsChanged) panel.status.textContent = 'הגדרות הצלילים עודכנו.';
                    else if (libraryLoadFailed) panel.status.textContent = 'ספריית הצלילים עודכנה.';
                }
                const picker = $('audioBroadcastFile');
                syncOptions(picker, [['', 'בחרו קובץ שמע'], ...files.map(file => [file.id, file.name])],
                    files.some(file => file.id === currentFile) ? currentFile : '');
                updatePreview();
                panels.forEach(renderLibrary);
                panels.forEach(panel => {
                    if (panel.organize) panel.organize.hidden = !data.legacyFiles;
                });
                if (libraryChanged || libraryLoadFailed) {
                    panels.forEach(panel => { panel.status.textContent = 'ספריית הצלילים עודכנה.'; });
                    $('audioBroadcastStatus').textContent = currentFile && !picker.value
                        ? 'הצליל שנבחר הוסר. יש לבחור צליל אחר.' : 'ספריית הצלילים עודכנה.';
                }
                libraryLoadFailed = false;
                return true;
            } catch (error) {
                libraryLoadFailed = true;
                console.error('Unable to load audio library:', error);
                settingsPanels.forEach(panel => { panel.status.textContent = 'לא ניתן לטעון את ספריית השמע.'; });
                panels.forEach(panel => { panel.status.textContent = 'לא ניתן לטעון את ספריית השמע.'; });
                $('audioBroadcastStatus').textContent = 'לא ניתן לטעון את ספריית השמע.';
                return false;
            } finally {
                loadingLibrary = null;
            }
        })();
        return loadingLibrary;
    }
    window.loadAudioManager = loadAudioManager;
    window.refreshAudioManager = async () => {
        if (!settingsDraft && !loadingLibrary) return;
        if (loadingLibrary) await loadingLibrary;
        return loadAudioManager();
    };

    for (const panel of settingsPanels) {
        panel.save.disabled = true;
        panel.save.addEventListener('click', async () => {
            if (settingsSaving || !settingsDraft) return;
            const events = { ...settingsDraft };
            settingsSaving = true;
            for (const entry of settingsPanels) {
                entry.save.disabled = true;
                entry.rows.querySelectorAll('select[data-audio-event]').forEach(select => { select.disabled = true; });
            }
            try {
                await request('/manage/audio/settings', { events });
                settingsVersion++;
                savedSettings = { ...events };
                settingsPanels.forEach(entry => { entry.status.textContent = 'הצלילים נשמרו.'; });
            } catch (error) {
                console.error('Unable to save audio settings:', error);
                settingsPanels.forEach(entry => { entry.status.textContent = 'שמירת הצלילים נכשלה.'; });
            } finally {
                settingsSaving = false;
                for (const entry of settingsPanels) {
                    entry.save.disabled = false;
                    entry.rows.querySelectorAll('select[data-audio-event]').forEach(select => { select.disabled = false; });
                }
            }
        });
    }

    async function toWav(blob, recording) {
        if (!blob.size || blob.size > 10 * 1024 * 1024) throw new Error('audio_size');
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (!AudioContext || !OfflineContext) throw new Error('audio_decode');
        let context;
        try {
            context = new AudioContext();
        } catch (error) {
            throw new Error('audio_decode', { cause: error });
        }
        let decoded;
        try {
            try {
                decoded = await context.decodeAudioData(await blob.arrayBuffer());
            } catch (error) {
                throw new Error('audio_decode', { cause: error });
            }
        } finally {
            await context.close();
        }
        if (!decoded.duration || decoded.duration > (recording ? 11 : 10)) throw new Error('audio_duration');
        const sampleRate = 16000;
        const frames = Math.min(sampleRate * 10, Math.ceil(decoded.duration * sampleRate));
        const offline = new OfflineContext(1, frames, sampleRate);
        const source = offline.createBufferSource();
        source.buffer = decoded;
        source.connect(offline.destination);
        source.start();
        const rendered = await offline.startRendering();
        const samples = rendered.getChannelData(0);
        const buffer = new ArrayBuffer(44 + samples.length * 2);
        const view = new DataView(buffer);
        function write(offset, text) {
            for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
        }
        write(0, 'RIFF');
        view.setUint32(4, buffer.byteLength - 8, true);
        write(8, 'WAVEfmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        write(36, 'data');
        view.setUint32(40, samples.length * 2, true);
        for (let i = 0; i < samples.length; i++) {
            const sample = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        }
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        return btoa(binary);
    }

    function updateRecordingControls() {
        for (const panel of panels) {
            panel.upload.disabled = Boolean(uploadingPanel || recorder || startingRecording);
            panel.record.disabled = Boolean(uploadingPanel || startingRecording);
            panel.record.textContent = recorder ? 'עצירת הקלטה ושמירה' : 'התחלת הקלטה';
        }
        $('audioBroadcastSend').disabled = Boolean(uploadingPanel || recorder || startingRecording || broadcastSending);
    }

    async function upload(panel, blobs, recording = false) {
        if (uploadingPanel || recorder) return;
        uploadingPanel = panel;
        updateRecordingControls();
        panel.status.textContent = 'מעבד ושומר...';
        const saved = [];
        const failed = [];
        try {
            for (const blob of blobs) {
                const fallback = recording ? 'הקלטה' : (blob.name.replace(/\.[^.]+$/, '') || blob.name);
                const name = blobs.length === 1 ? panel.name.value.trim() || fallback : fallback;
                try {
                    let result;
                    try {
                        const wav = await toWav(blob, recording);
                        result = await request('/manage/audio/upload', { name: name.slice(0, 80), wav });
                    } catch (error) {
                        if (error.message !== 'audio_decode') throw error;
                        const response = await fetch('/manage/audio/upload', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/octet-stream', 'X-Audio-Name': encodeURIComponent(name.slice(0, 80)) },
                            body: blob
                        });
                        if (!response.ok) {
                            const details = await response.json().catch(() => ({}));
                            throw new Error(details.error || `HTTP ${response.status}`);
                        }
                        result = await response.json();
                    }
                    if (!result.file || !result.file.id) throw new Error('invalid_upload_response');
                    saved.push(result.file);
                } catch (error) {
                    console.error('Unable to upload audio:', error);
                    failed.push({ name, duration: error.message === 'audio_duration', format: error.message === 'audio_format',
                        decoder: error.message === 'audio_decoder_unavailable', busy: error.message === 'audio_busy' });
                }
            }
            if (saved.length && !failed.length) panel.name.value = '';
            if (loadingLibrary) await loadingLibrary;
            const loaded = await loadAudioManager();
            if (!loaded) {
                panel.status.textContent = `נשמרו ${saved.length} קבצים; רענון הספרייה נכשל.${failed.length ? ` לא אושרה שמירת ${failed.length}: ${failed.map(file => file.name).join(', ')}.` : ''}`;
            } else if (failed.length) {
                panel.status.textContent = blobs.length === 1
                    ? (failed[0].duration ? 'יש לבחור קובץ באורך של עד 10 שניות.' :
                        failed[0].decoder ? 'מפענח השמע אינו מותקן בשרת.' :
                        failed[0].busy ? 'שרת השמע עסוק. נסו שוב בעוד רגע.' :
                        failed[0].format ? 'פורמט השמע אינו נתמך או שהקובץ פגום.' : 'לא ניתן לשמור את השמע. בדקו את הקובץ או הרשאות ההקלטה.')
                    : `נשמרו ${saved.length} קבצים. לא אושרה שמירת ${failed.length}: ${failed.map(file => file.name).join(', ')}. בדקו את הקבצים ונסו שוב.`;
            } else if (saved.length === 1 && panel.root.dataset.audioSendRecorder !== undefined) {
                if (!files.some(file => file.id === saved[0].id)) {
                    panel.status.textContent = 'הקובץ נשמר, אך לא ניתן לבחור אותו. רעננו את הספרייה.';
                } else {
                    $('audioBroadcastFile').value = saved[0].id;
                    updatePreview();
                    panel.status.textContent = 'קובץ השמע נשמר ונבחר לשליחה.';
                }
            } else if (saved.length > 1) {
                panel.status.textContent = `נשמרו ${saved.length} קובצי שמע.`;
            } else {
                panel.status.textContent = 'קובץ השמע נשמר.';
            }
        } finally {
            uploadingPanel = null;
            updateRecordingControls();
            panel.file.value = '';
        }
    }

    function releaseRecording() {
        clearTimeout(recordTimer);
        if (recordingStream) recordingStream.getTracks().forEach(track => track.stop());
        recordingStream = null;
        recorder = null;
        updateRecordingControls();
    }

    for (const panel of panels) {
        if (panel.sort) panel.sort.addEventListener('change', () => renderLibrary(panel));
        if (panel.search) {
            panel.search.addEventListener('input', () => renderLibrary(panel));
            panel.refresh.addEventListener('click', async () => {
                if (loadingLibrary) await loadingLibrary;
                await loadAudioManager();
            });
            panel.selectAll.addEventListener('click', () => {
                const term = panel.search.value.trim().toLocaleLowerCase('he');
                files.filter(file => file.name.toLocaleLowerCase('he').includes(term)).forEach(file => panel.selected.add(file.id));
                renderLibrary(panel);
            });
            panel.clearSelection.addEventListener('click', () => { panel.selected.clear(); renderLibrary(panel); });
            panel.bulkRename.addEventListener('click', () => changeSelected(panel, 'rename'));
            panel.bulkDelete.addEventListener('click', () => changeSelected(panel, 'delete'));
        }
        panel.upload.addEventListener('click', () => panel.file.click());
        panel.file.addEventListener('change', () => {
            const selected = Array.from(panel.file.files);
            if (selected.length) upload(panel, selected);
        });
        if (panel.organize) panel.organize.addEventListener('click', () =>
            changeLibrary(panel, panel.organize, '/manage/audio/organize', {}, 'שמות הקבצים הקיימים סודרו.'));
        panel.record.addEventListener('click', async () => {
            if (recorder && recorder.state === 'recording') {
                recorder.stop();
                return;
            }
            if (startingRecording || uploadingPanel || recorder) return;
            startingRecording = true;
            updateRecordingControls();
            try {
                if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('recording_unsupported');
                recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (leavingPage) {
                    releaseRecording();
                    return;
                }
                const chunks = [];
                const activeRecorder = new MediaRecorder(recordingStream);
                recorder = activeRecorder;
                let failed = false;
                activeRecorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
                activeRecorder.addEventListener('error', event => {
                    failed = true;
                    console.error('Recording failed:', event.error);
                    panel.status.textContent = 'ההקלטה נכשלה.';
                    if (recorder === activeRecorder) releaseRecording();
                });
                activeRecorder.addEventListener('stop', () => {
                    if (recorder !== activeRecorder) return;
                    const blob = new Blob(chunks, { type: activeRecorder.mimeType });
                    releaseRecording();
                    if (!failed && !leavingPage) upload(panel, [blob], true);
                }, { once: true });
                activeRecorder.start();
                panel.status.textContent = 'מקליט...';
                recordTimer = setTimeout(() => { if (recorder === activeRecorder && recorder.state === 'recording') recorder.stop(); }, 10000);
            } catch (error) {
                console.error('Unable to record audio:', error);
                panel.status.textContent = 'לא ניתן להקליט. יש לאפשר מיקרופון ולהשתמש בחיבור מאובטח.';
                releaseRecording();
            } finally {
                startingRecording = false;
                updateRecordingControls();
            }
        });
    }
    window.addEventListener('pagehide', () => {
        leavingPage = true;
        stopPreview();
        if (recorder && recorder.state === 'recording') recorder.stop();
        else releaseRecording();
    });
    window.addEventListener('pageshow', () => { leavingPage = false; });

    async function getRecipients(mode) {
        const data = await request(mode === 'saved' ? '/manage/status/audio/users' : '/manage/status/audio/recipients');
        return mode === 'saved' ? data.users : data.recipients;
    }

    async function loadRecipients() {
        const mode = delivery();
        const sequence = ++recipientSequence;
        const checked = new Set(boxes().filter(box => box.checked).map(box => box.value));
        try {
            const recipients = await getRecipients(mode);
            if (sequence !== recipientSequence || mode !== delivery()) return;
            const list = $('audioRecipients');
            list.replaceChildren();
            for (const recipient of recipients) {
                const item = document.createElement('li');
                const label = document.createElement('label');
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.value = String(recipient.id);
                box.checked = checked.has(box.value);
                const name = mode === 'saved' ? (recipient.nick || recipient.name) :
                    `${recipient.personal ? 'אישי' : 'מסוף'} — ${recipient.customer || recipient.user}`;
                label.append(box, document.createTextNode(` ${name}`));
                item.append(label);
                list.append(item);
            }
            if (!recipients.length) list.textContent = 'אין נמענים זמינים.';
        } catch (error) {
            console.error('Unable to load audio recipients:', error);
            $('audioBroadcastStatus').textContent = 'לא ניתן לטעון נמענים.';
        }
    }

    form.querySelectorAll('input[name="audioDelivery"]').forEach(radio => radio.addEventListener('change', () => {
        recipientSequence++;
        $('audioRecipients').replaceChildren();
        if (audience() === 'selected') loadRecipients();
    }));
    form.querySelectorAll('input[name="audioAudience"]').forEach(radio => radio.addEventListener('change', () => {
        $('audioBroadcastPicker').hidden = audience() !== 'selected';
        if (audience() === 'selected') loadRecipients();
    }));
    $('audioRecipientsRefresh').addEventListener('click', loadRecipients);
    $('audioRecipientsAll').addEventListener('click', () => boxes().forEach(box => { box.checked = true; }));
    $('audioRecipientsNone').addEventListener('click', () => boxes().forEach(box => { box.checked = false; }));
    $('audioBroadcastFile').addEventListener('change', updatePreview);
    $('audioBroadcastPlay').addEventListener('click', () =>
        playPreview(`file:${$('audioBroadcastFile').value}`, $('audioBroadcastStatus'), $('audioBroadcastPreview')));

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (uploadingPanel || recorder || startingRecording || broadcastSending) {
            $('audioBroadcastStatus').textContent = 'יש להמתין לסיום הפעולה הנוכחית.';
            return;
        }
        const audioId = $('audioBroadcastFile').value;
        if (!audioId) return;
        const mode = delivery();
        const selected = audience() === 'selected';
        broadcastSending = true;
        updateRecordingControls();
        $('audioBroadcastStatus').textContent = 'שולח...';
        try {
            let ids = selected ? boxes().filter(box => box.checked).map(box => box.value) : [];
            if (mode === 'saved' && !selected) {
                ids = pendingSaved && pendingSaved.audience === 'all' && pendingSaved.audioId === audioId
                    ? pendingSaved.ids.map(String)
                    : (await getRecipients(mode)).map(user => String(user.id));
            }
            if ((selected || mode === 'saved') && (!ids.length || ids.length > 1000)) {
                $('audioBroadcastStatus').textContent = 'יש לבחור בין 1 ל-1000 נמענים.';
                return;
            }
            let result;
            if (mode === 'saved') {
                const numericIds = ids.map(Number).sort((a, b) => a - b);
                const fingerprint = JSON.stringify({ audioId, ids: numericIds });
                if (!pendingSaved || pendingSaved.fingerprint !== fingerprint ||
                    pendingSaved.audience !== (selected ? 'selected' : 'all')) {
                    pendingSaved = { fingerprint, requestId: newRequestId(), audioId,
                        audience: selected ? 'selected' : 'all', ids: numericIds };
                }
                result = await request('/manage/status/audio/saved', {
                    audioId, ids: numericIds, requestId: pendingSaved.requestId
                });
                pendingSaved = null;
            } else {
                result = await request('/manage/status/audio', { audioId, audience: selected ? 'selected' : 'loggedIn', ids });
            }
            const count = mode === 'saved' ? result.saved : result.sent;
            $('audioBroadcastStatus').textContent = mode === 'saved' && count
                ? (result.liveError ? `השמע נשמר ל-${count} נמענים, אך השליחה החיה נכשלה.`
                    : result.replayed ? `השמע כבר נשמר ל-${count} נמענים.`
                        : `השמע נשמר ל-${count} נמענים ונשלח חי ל-${result.live} חיבורים.`)
                : count ? `השמע נשלח ל-${count} נמענים.` : 'לא נמצאו נמענים זמינים.';
        } catch (error) {
            if (mode === 'saved' && error.status >= 400 && error.status < 500) pendingSaved = null;
            console.error('Unable to send audio:', error);
            $('audioBroadcastStatus').textContent = 'שליחת השמע נכשלה. רעננו ונסו שוב.';
        } finally {
            broadcastSending = false;
            updateRecordingControls();
        }
    });
}());
