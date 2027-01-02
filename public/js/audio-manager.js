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
        pause: root.querySelector('[data-audio-pause]'),
        duration: root.querySelector('[data-audio-duration]'),
        durationSave: root.querySelector('[data-audio-duration-save]'),
        editorRoot: root.querySelector('[data-audio-editor]'),
        editorHome: root.querySelector('[data-audio-editor-home]'),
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
    let recordingPanel;
    let recordingStream;
    let recordTimer;
    let recordingStartedAt;
    let recordingElapsed = 0;
    let loadingRecording = false;
    let maxDuration = 60;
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
    const waveformCache = new Map();
    const waveformEntries = new WeakMap();
    const waveformQueue = new Set();
    let waveformJob;
    const waveformObserver = window.IntersectionObserver && new window.IntersectionObserver(changes => {
        for (const change of changes) {
            const entry = waveformEntries.get(change.target);
            if (!entry) continue;
            entry.visible = change.isIntersecting;
            if (entry.visible && !entry.item.hidden && !entry.audio.paused && !entry.audio.ended) entry.playhead.start();
            else entry.playhead.stop();
            if (entry.visible && !entry.item.hidden) queueWaveform(entry);
            else {
                waveformQueue.delete(entry);
                if (waveformJob?.entry === entry) cancelWaveform();
            }
        }
        runWaveforms();
    });
    const delivery = () => form.querySelector('input[name="audioDelivery"]:checked').value;
    const audience = () => form.querySelector('input[name="audioAudience"]:checked').value;
    const boxes = () => Array.from($('audioRecipients').querySelectorAll('input[type="checkbox"]'));

    function drawWaveform(entry, waveform) {
        if (document.hidden) return;
        const context = entry.canvas.getContext('2d');
        if (!context) {
            entry.waveText.textContent = 'לא ניתן להציג גל';
            console.error('Unable to draw audio waveform: canvas unavailable');
            return;
        }
        const { width, height } = entry.canvas;
        context.clearRect(0, 0, width, height);
        context.strokeStyle = '#70e0a4';
        context.beginPath();
        for (let x = 0; x < width; x++) {
            context.moveTo(x, height / 2 - waveform.peaks[x * 2 + 1] * height * 0.46);
            context.lineTo(x, height / 2 - waveform.peaks[x * 2] * height * 0.46);
        }
        context.stroke();
        entry.waveText.textContent = `${waveform.duration.toFixed(1)}s`;
    }

    function cancelWaveform() {
        if (!waveformJob) return;
        waveformJob.entry.waveText.textContent = 'הצגת גל';
        waveformJob.worker.terminate();
        waveformJob = null;
    }

    function queueWaveform(entry, requested = false) {
        if (entry.item.hidden) return;
        const cached = waveformCache.get(entry.id);
        if (cached) {
            drawWaveform(entry, cached);
            return;
        }
        if (requested) entry.waveFailed = false;
        if (!entry.waveFailed && (entry.visible || requested)) {
            entry.waveRequested = requested;
            waveformQueue.add(entry);
        }
    }

    function runWaveforms() {
        if (waveformJob || document.hidden || window.powerSaver?.resting || leavingPage) return;
        while (waveformQueue.size) {
            const entry = waveformQueue.values().next().value;
            waveformQueue.delete(entry);
            if (entry.item.hidden || (!entry.visible && !entry.waveRequested)) continue;
            entry.waveRequested = false;
            if (waveformCache.has(entry.id)) {
                drawWaveform(entry, waveformCache.get(entry.id));
                continue;
            }
            try {
                if (!window.Worker) throw new Error('worker_unsupported');
                const worker = new window.Worker('/js/audio-waveform.js');
                const job = { worker, entry };
                waveformJob = job;
                entry.waveText.textContent = 'טוען גל...';
                const finish = (data, error) => {
                    if (waveformJob !== job) return;
                    cancelWaveform();
                    if (error || data?.error) {
                        entry.waveFailed = true;
                        entry.waveText.textContent = 'טעינת הגל נכשלה';
                        console.error('Unable to load audio waveform:', error || data.error);
                    } else {
                        const waveform = { peaks: new Float32Array(data.peaks), duration: data.duration };
                        waveformCache.set(entry.id, waveform);
                        for (const panel of panels) {
                            const same = panel.items?.get(entry.id);
                            if (same && !same.item.hidden) drawWaveform(same, waveform);
                        }
                    }
                    runWaveforms();
                };
                worker.onmessage = event => finish(event.data);
                worker.onerror = event => finish(null, event.message || 'worker_error');
                worker.postMessage({ id: entry.id });
                return;
            } catch (error) {
                cancelWaveform();
                entry.waveFailed = true;
                entry.waveText.textContent = 'טעינת הגל נכשלה';
                console.error('Unable to load audio waveform:', error);
            }
        }
    }

    function invalidateWaveforms() {
        waveformCache.clear();
        if (waveformJob) {
            const entry = waveformJob.entry;
            cancelWaveform();
            if (entry.visible) waveformQueue.add(entry);
        }
        for (const panel of panels) {
            for (const entry of panel.items?.values() || []) {
                entry.waveFailed = false;
                entry.waveText.textContent = 'הצגת גל';
                entry.canvas.getContext('2d')?.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
                if (entry.visible && !entry.item.hidden) waveformQueue.add(entry);
            }
        }
        runWaveforms();
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden && waveformJob) {
            const entry = waveformJob.entry;
            cancelWaveform();
            if (entry.visible) waveformQueue.add(entry);
        }
        if (!document.hidden) {
            for (const panel of panels) {
                for (const entry of panel.items?.values() || []) {
                    if (entry.visible && !entry.item.hidden) {
                        entry.playhead.refresh();
                        queueWaveform(entry);
                    }
                }
            }
            runWaveforms();
        }
    });
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
        window.addEventListener(type, runWaveforms, { passive: true });
    }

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

    function updatePreview(force = false) {
        const audio = $('audioBroadcastPreview');
        const id = $('audioBroadcastFile').value;
        $('audioBroadcastPlay').disabled = !id;
        $('audioBroadcastEdit').disabled = !id;
        if (id === previewId && !force) return;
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
        const visible = sorted.filter(file => file.name.toLocaleLowerCase('he').includes(term) ||
            (panel.editingId === file.id && !panel.editorRoot.hidden));
        const visibleIds = new Set(visible.map(file => file.id));
        panel.count.textContent = `${visible.length} מתוך ${files.length} צלילים`;
        updateSelection(panel);
        for (const [id, entry] of panel.items) {
            if (!present.has(id)) {
                if (panel.editorRoot.parentElement === entry.editorHost) {
                    panel.editorHome.append(panel.editorRoot);
                    if (!panel.editorRoot.hidden) {
                        const uploadDetails = panel.editorRoot.closest('details.mediaUpload');
                        if (uploadDetails) uploadDetails.open = true;
                        panel.editorOrphaned = true;
                    }
                    panel.editingId = null;
                }
                waveformObserver?.unobserve(entry.wave);
                waveformQueue.delete(entry);
                if (waveformJob?.entry === entry) cancelWaveform();
                waveformCache.delete(id);
                entry.audio.pause();
                entry.playhead.dispose();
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
                rename.className = 'audioIconButton';
                rename.textContent = 'Aa';
                rename.addEventListener('click', () => changeLibrary(panel, rename, '/manage/audio/rename',
                    { id: file.id, name: name.value }, 'שם הצליל עודכן.'));
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.className = 'audioIconButton';
                edit.textContent = '✎';
                edit.addEventListener('click', () => openAudioEditor(panel, file.id));
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'audioIconButton';
                remove.textContent = '🗑';
                remove.addEventListener('click', async () => {
                    if (!await window.uiConfirm('להסיר את הצליל מהספרייה? פעולות שמשתמשות בו יחזרו לצליל ברירת המחדל. הודעות שמע שנשלחו יישמרו.', { danger: true })) return;
                    changeLibrary(panel, remove, '/manage/audio/delete', { id: file.id }, 'הצליל הוסר מהספרייה.');
                });
                const up = document.createElement('button');
                const down = document.createElement('button');
                for (const [button, icon, offset] of [[up, '↑', -1], [down, '↓', 1]]) {
                    button.type = 'button';
                    button.className = 'audioIconButton';
                    button.textContent = icon;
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
                const wave = document.createElement('button');
                wave.type = 'button';
                wave.className = 'audioLibraryWave';
                const canvas = document.createElement('canvas');
                canvas.width = 320;
                canvas.height = 50;
                canvas.setAttribute('aria-hidden', 'true');
                const waveText = document.createElement('span');
                waveText.className = 'audioWaveText';
                waveText.textContent = 'הצגת גל';
                const marker = document.createElement('span');
                marker.className = 'audioPlayhead';
                marker.hidden = true;
                marker.setAttribute('aria-hidden', 'true');
                wave.append(canvas, waveText, marker);
                const editorHost = document.createElement('div');
                editorHost.className = 'audioInlineEditor';
                const play = document.createElement('button');
                play.type = 'button';
                play.className = 'audioClipPlay audioIconButton';
                const playback = document.createElement('div');
                playback.className = 'audioLibraryPlayback';
                playback.dir = 'ltr';
                playback.append(play, wave);
                item.append(name, audio, rename, remove, up, down, check, edit, playback, editorHost);
                entry = { id: file.id, item, name, rename, remove, up, down, check, edit, audio, wave, canvas,
                    waveText, editorHost, play, serverName: file.name, visible: false };
                entry.playhead = window.createAudioPlayhead(marker, () => {
                    if (!Number.isFinite(audio.duration) || audio.duration <= 0 || !Number.isFinite(audio.currentTime)) return null;
                    return Math.max(0, Math.min(1, audio.currentTime / audio.duration));
                }, () => !item.hidden && (!waveformObserver || entry.visible) &&
                    Number.isFinite(audio.duration) && audio.duration > 0 && wave.getClientRects().length > 0);
                const updatePlay = () => {
                    const playing = !audio.paused && !audio.ended;
                    play.textContent = playing ? '⏸' : '▶';
                    const label = `${playing ? 'השהיית' : 'השמעת'} ${entry.serverName}`;
                    play.setAttribute('aria-label', label);
                    play.title = label;
                };
                entry.updatePlay = updatePlay;
                const playAudio = () => audio.play().catch(error => {
                    console.error('Unable to play audio preview:', error);
                    panel.status.textContent = 'לא ניתן להשמיע את הצליל.';
                    updatePlay();
                });
                play.addEventListener('click', () => {
                    if (audio.paused || audio.ended) return playAudio();
                    audio.pause();
                });
                for (const event of ['play', 'pause', 'ended', 'emptied']) audio.addEventListener(event, () => {
                    updatePlay();
                    if (!audio.paused && !audio.ended) entry.playhead.start();
                    else entry.playhead.stop();
                });
                for (const event of ['seeking', 'seeked']) {
                    audio.addEventListener(event, () => entry.playhead.refresh());
                }
                audio.addEventListener('durationchange', () => {
                    if (!audio.paused && !audio.ended) entry.playhead.start();
                    else entry.playhead.refresh();
                });
                audio.addEventListener('timeupdate', () => {
                    if (audio.paused || audio.ended) entry.playhead.refresh();
                });
                waveformEntries.set(wave, entry);
                wave.addEventListener('click', event => {
                    queueWaveform(entry, true);
                    runWaveforms();
                    const bounds = wave.getBoundingClientRect();
                    const fraction = event.detail === 0 ? 0 : Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
                    entry.pendingSeek = fraction;
                    if (Number.isFinite(audio.duration) && audio.duration > 0) {
                        audio.currentTime = audio.duration * fraction;
                        entry.pendingSeek = null;
                        if (!audio.paused && !audio.ended) entry.playhead.start();
                        else entry.playhead.refresh();
                    }
                    return playAudio();
                });
                audio.addEventListener('loadedmetadata', () => {
                    if (entry.pendingSeek !== null && entry.pendingSeek !== undefined && Number.isFinite(audio.duration)) {
                        audio.currentTime = audio.duration * entry.pendingSeek;
                        entry.pendingSeek = null;
                    }
                    if (!audio.paused && !audio.ended) entry.playhead.start();
                    else entry.playhead.refresh();
                });
                name.value = file.name;
                panel.items.set(file.id, entry);
            }
            if (entry.name.value === entry.serverName) entry.name.value = file.name;
            entry.serverName = file.name;
            entry.name.setAttribute('aria-label', `שם הצליל ${file.name}`);
            for (const [button, label] of [
                [entry.rename, `שינוי שם: ${file.name}`], [entry.remove, `הסרה: ${file.name}`],
                [entry.up, `למעלה: ${file.name}`], [entry.down, `למטה: ${file.name}`],
                [entry.edit, `עריכת שמע: ${file.name}`]
            ]) {
                button.setAttribute('aria-label', label);
                button.title = label;
            }
            entry.check.checked = panel.selected.has(file.id);
            entry.check.setAttribute('aria-label', `בחירת ${file.name}`);
            entry.updatePlay();
            entry.wave.setAttribute('aria-label', `השמעה ומיקום בגל: ${file.name}`);
            entry.item.classList.toggle('is-selected', entry.check.checked);
            entry.item.hidden = !visibleIds.has(file.id);
            if (entry.item.hidden) {
                waveformQueue.delete(entry);
                if (waveformJob?.entry === entry) cancelWaveform();
                entry.playhead.stop();
            } else if (entry.visible && !entry.audio.paused && !entry.audio.ended) {
                entry.playhead.start();
            }
            entry.up.disabled = Boolean(term) || panel.sort.value !== 'manual' || position === 0;
            entry.down.disabled = Boolean(term) || panel.sort.value !== 'manual' || position === sorted.length - 1;
            if (panel.list.children[position] !== entry.item) {
                panel.list.insertBefore(entry.item, panel.list.children[position] || null);
            }
            if (!entry.observed && waveformObserver) {
                waveformObserver.observe(entry.wave);
                entry.observed = true;
            } else if (entry.visible && !entry.item.hidden) queueWaveform(entry);
        }
        if (scroll.scrollTop !== scrollTop) scroll.scrollTop = scrollTop;
        runWaveforms();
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
        if (action === 'delete' && !await window.uiConfirm(`להסיר ${selected.length} צלילים? פעולות שמשתמשות בהם יחזרו לברירת המחדל, והודעות שנשלחו יישמרו.`, { danger: true })) return;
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
                            preview.title = `השמעת צליל: ${label}`;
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
                if (Number.isInteger(data.maxDuration)) maxDuration = data.maxDuration;
                syncOptions(picker, [['', 'בחרו קובץ שמע'], ...files.map(file => [file.id, file.name])],
                    files.some(file => file.id === currentFile) ? currentFile : '');
                updatePreview();
                panels.forEach(renderLibrary);
                panels.forEach(panel => {
                    if (panel.organize) panel.organize.hidden = !data.legacyFiles;
                    if (document.activeElement !== panel.duration) panel.duration.value = String(maxDuration);
                });
                if (libraryChanged || libraryLoadFailed) {
                    panels.forEach(panel => {
                        panel.status.textContent = panel.editorOrphaned
                            ? 'הצליל הוסר מהספרייה. העריכה עדיין פתוחה וניתן לשמור אותה כקובץ חדש.'
                            : 'ספריית הצלילים עודכנה.';
                        panel.editorOrphaned = false;
                    });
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
        invalidateWaveforms();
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
        if (!decoded.duration || decoded.duration > maxDuration + (recording ? 1 : 0)) throw new Error('audio_duration');
        const sampleRate = 16000;
        const frames = Math.min(sampleRate * maxDuration, Math.ceil(decoded.duration * sampleRate));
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
        if (buffer.byteLength > 700 * 1024) return new Blob([buffer], { type: 'audio/wav' });
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        return btoa(binary);
    }

    function updateRecordingControls() {
        for (const panel of panels) {
            panel.upload.disabled = Boolean(uploadingPanel || recorder || startingRecording || loadingRecording);
            panel.record.disabled = Boolean(uploadingPanel || startingRecording || loadingRecording || (recorder && recordingPanel !== panel));
            const recording = recorder && recordingPanel === panel;
            const recordLabel = recording ? 'עצירת הקלטה ועריכה' : 'התחלת הקלטה';
            panel.record.textContent = recording ? '⏹' : '⏺';
            panel.record.setAttribute('aria-label', recordLabel);
            panel.record.title = recordLabel;
            panel.pause.hidden = !recorder || recordingPanel !== panel;
            panel.pause.disabled = !recorder || recordingPanel !== panel;
            const paused = recorder?.state === 'paused' && recordingPanel === panel;
            const pauseLabel = paused ? 'המשך הקלטה' : 'השהיית הקלטה';
            panel.pause.textContent = paused ? '▶' : '⏸';
            panel.pause.setAttribute('aria-label', pauseLabel);
            panel.pause.title = pauseLabel;
            panel.durationSave.disabled = Boolean(recorder || startingRecording || uploadingPanel || loadingRecording);
        }
        $('audioBroadcastSend').disabled = Boolean(uploadingPanel || recorder || startingRecording || loadingRecording || broadcastSending);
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
                        if (wav instanceof Blob) {
                            const response = await fetch('/manage/audio/upload', {
                                method: 'POST', headers: { 'Content-Type': 'application/octet-stream',
                                    'X-Audio-Name': encodeURIComponent(name.slice(0, 80)) }, body: wav
                            });
                            if (!response.ok) throw new Error(`HTTP ${response.status}`);
                            result = await response.json();
                        } else result = await request('/manage/audio/upload', { name: name.slice(0, 80), wav });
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
                    ? (failed[0].duration ? `יש לבחור קובץ באורך של עד ${maxDuration} שניות.` :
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

    async function openAudioEditor(panel, id) {
        if (recorder || startingRecording || loadingRecording || uploadingPanel || panel.editor.isBusy()) {
            panel.status.textContent = 'יש להמתין לסיום הפעולה הנוכחית.';
            return;
        }
        if (panel.editor.hasDraft() && !await window.uiConfirm('לסגור את העריכה הקיימת בלי לשמור?', { danger: true })) return;
        if (recorder || startingRecording || loadingRecording || uploadingPanel || panel.editor.isBusy() || leavingPage) return;
        const file = files.find(item => item.id === id);
        if (!file) {
            panel.status.textContent = 'הצליל אינו נמצא בספרייה.';
            return;
        }
        loadingRecording = true;
        updateRecordingControls();
        const previousParent = panel.editorRoot.parentElement;
        const wasHidden = panel.editorRoot.hidden;
        try {
            const response = await fetch(`/manage/audio/file/${id}`, { cache: 'no-store' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const revision = response.headers.get('X-Audio-Revision');
            if (!revision) throw new Error('missing_audio_revision');
            const blob = await response.blob();
            if (!files.some(item => item.id === id)) throw new Error('audio_not_found');
            const entry = panel.items?.get(id);
            if (panel.list && !entry) throw new Error('audio_not_found');
            if (entry) entry.editorHost.append(panel.editorRoot);
            const uploadDetails = panel.editorRoot.closest('details.mediaUpload');
            if (uploadDetails) uploadDetails.open = true;
            await panel.editor.load(blob, { id, name: file.name, preset: Boolean(file.preset), revision });
            if (entry && !files.some(item => item.id === id)) {
                panel.editorHome.append(panel.editorRoot);
                panel.editingId = null;
                const homeDetails = panel.editorRoot.closest('details.mediaUpload');
                if (homeDetails) homeDetails.open = true;
                panel.status.textContent = 'הצליל הוסר מהספרייה. ניתן לשמור את העריכה כקובץ חדש.';
                return;
            }
            panel.editingId = entry ? id : null;
            if (entry) renderLibrary(panel);
            panel.name.value = file.name;
            panel.editorRoot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            panel.status.textContent = '';
        } catch (error) {
            if (previousParent && panel.editorRoot.parentElement !== previousParent) previousParent.append(panel.editorRoot);
            panel.editorRoot.hidden = wasHidden;
            console.error('Unable to load audio for editing:', error);
            panel.status.textContent = 'לא ניתן לפתוח את הצליל לעריכה.';
        } finally {
            loadingRecording = false;
            updateRecordingControls();
        }
    }

    async function saveEditedAudio(panel, blob, metadata, asNew, promptName) {
        if (recorder || startingRecording || uploadingPanel || loadingRecording) throw new Error('audio_busy');
        if (!asNew && !await window.uiConfirm('שמירת העריכה תחליף את הצליל בכל מקום, כולל הודעות שנשלחו בעבר. להמשיך?', { danger: true })) return null;
        let name = panel.name.value.trim() || metadata.name || 'הקלטה';
        if (promptName) {
            const entered = await window.uiPrompt('שם קובץ השמע החדש', name);
            if (entered === null) return null;
            name = entered.trim();
            if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('audio_name');
        }
        if (recorder || startingRecording || uploadingPanel || loadingRecording || leavingPage) throw new Error('audio_busy');
        const headers = { 'Content-Type': 'application/octet-stream' };
        if (asNew) headers['X-Audio-Name'] = encodeURIComponent(name.slice(0, 80));
        else {
            headers['X-Audio-Id'] = metadata.id;
            headers['X-Audio-Revision'] = metadata.revision;
        }
        uploadingPanel = panel;
        updateRecordingControls();
        try {
            const response = await fetch(asNew ? '/manage/audio/upload' : '/manage/audio/replace', {
                method: 'POST', headers, body: blob
            });
            if (!response.ok) {
                const error = new Error(`HTTP ${response.status}`);
                error.status = response.status;
                throw error;
            }
            const result = await response.json();
            const revision = response.headers.get('X-Audio-Revision');
            if (!result.file?.id || !revision) throw new Error('invalid_upload_response');
            panel.name.value = result.file.name;
            invalidateWaveforms();
            if (loadingLibrary) await loadingLibrary;
            const loaded = await loadAudioManager();
            if (panel.list) {
                const entry = panel.items?.get(result.file.id);
                (entry?.editorHost || panel.editorHome).append(panel.editorRoot);
                panel.editingId = entry ? result.file.id : null;
                if (!entry) {
                    const uploadDetails = panel.editorRoot.closest('details.mediaUpload');
                    if (uploadDetails) uploadDetails.open = true;
                }
                renderLibrary(panel);
            }
            if (loaded && panel.root.dataset.audioSendRecorder !== undefined) {
                $('audioBroadcastFile').value = result.file.id;
                updatePreview(true);
            } else if (loaded && $('audioBroadcastFile').value === result.file.id) {
                updatePreview(true);
            }
            for (const other of panels) {
                const entry = other.items?.get(result.file.id);
                if (entry?.audio) { entry.audio.pause(); entry.audio.load(); }
            }
            panel.status.textContent = !loaded ? 'השמע נשמר, אך רענון הספרייה נכשל.' :
                panel.root.dataset.audioSendRecorder !== undefined ? 'קובץ השמע נשמר ונבחר לשליחה.' : 'קובץ השמע נשמר.';
            return { id: result.file.id, name: result.file.name, preset: false, revision };
        } finally {
            uploadingPanel = null;
            updateRecordingControls();
        }
    }

    function releaseRecording() {
        clearTimeout(recordTimer);
        if (recordingStream) recordingStream.getTracks().forEach(track => track.stop());
        recordingStream = null;
        recorder = null;
        recordingPanel = null;
        updateRecordingControls();
    }

    function stopRecorder(panel) {
        try { recorder.stop(); }
        catch (error) {
            console.error('Unable to stop recording:', error);
            panel.status.textContent = 'לא ניתן לעצור את ההקלטה.';
            panel.editor.stopMonitor().catch(cleanupError => console.error('Unable to release audio meter:', cleanupError));
            releaseRecording();
        }
    }

    for (const panel of panels) {
        panel.editor = window.createAudioEditor(panel.editorRoot, {
            save: (blob, metadata, asNew, promptName) => saveEditedAudio(panel, blob, metadata, asNew, promptName),
            getMaxDuration: () => maxDuration,
            onClose: () => {
                panel.editingId = null;
                renderLibrary(panel);
            }
        });
        panel.durationSave.addEventListener('click', async () => {
            if (!panel.duration.reportValidity()) return;
            panel.durationSave.disabled = true;
            try {
                const result = await request('/manage/audio/duration', { maxDuration: Number(panel.duration.value) });
                maxDuration = result.maxDuration;
                panels.forEach(entry => { entry.duration.value = String(maxDuration); });
                panel.status.textContent = 'המשך המרבי נשמר.';
            } catch (error) {
                console.error('Unable to save audio duration:', error);
                panel.status.textContent = 'שמירת המשך המרבי נכשלה.';
            } finally { updateRecordingControls(); }
        });
        if (panel.sort) panel.sort.addEventListener('change', () => renderLibrary(panel));
        if (panel.search) {
            panel.search.addEventListener('input', () => renderLibrary(panel));
            panel.refresh.addEventListener('click', async () => {
                if (loadingLibrary) await loadingLibrary;
                invalidateWaveforms();
                await loadAudioManager();
            });
            panel.selectAll.addEventListener('click', () => {
                const term = panel.search.value.trim().toLocaleLowerCase('he');
                files.filter(file => file.name.toLocaleLowerCase('he').includes(term) ||
                    (panel.editingId === file.id && !panel.editorRoot.hidden)).forEach(file => panel.selected.add(file.id));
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
        panel.pause.addEventListener('click', () => {
            if (!recorder || recordingPanel !== panel) return;
            try {
                if (recorder.state === 'recording') {
                    recorder.pause();
                    recordingElapsed += Date.now() - recordingStartedAt;
                    clearTimeout(recordTimer);
                    panel.status.textContent = 'ההקלטה מושהית.';
                } else if (recorder.state === 'paused') {
                    recorder.resume();
                    recordingStartedAt = Date.now();
                    recordTimer = setTimeout(() => {
                        if (recorder && recordingPanel === panel && recorder.state === 'recording') stopRecorder(panel);
                    }, Math.max(0, maxDuration * 1000 - recordingElapsed));
                    panel.status.textContent = 'מקליט...';
                }
            } catch (error) {
                console.error('Unable to pause or resume recording:', error);
                panel.status.textContent = 'לא ניתן להשהות או להמשיך את ההקלטה.';
            }
            updateRecordingControls();
        });
        panel.record.addEventListener('click', async () => {
            if (recorder && recordingPanel === panel && ['recording', 'paused'].includes(recorder.state)) {
                stopRecorder(panel);
                return;
            }
            if (startingRecording || uploadingPanel || recorder || loadingRecording || panel.editor.isBusy()) return;
            if (panel.editor.hasDraft() && !await window.uiConfirm('להחליף את העריכה הקיימת בהקלטה חדשה?', { danger: true })) return;
            if (startingRecording || uploadingPanel || recorder || loadingRecording || leavingPage) return;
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
                recordingPanel = panel;
                let failed = false;
                activeRecorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
                activeRecorder.addEventListener('error', event => {
                    failed = true;
                    console.error('Recording failed:', event.error);
                    panel.status.textContent = 'ההקלטה נכשלה.';
                    if (recorder === activeRecorder) {
                        panel.editor.stopMonitor().catch(error => console.error('Unable to release audio meter:', error));
                        releaseRecording();
                    }
                });
                activeRecorder.addEventListener('stop', async () => {
                    if (recorder !== activeRecorder) return;
                    const blob = new Blob(chunks, { type: activeRecorder.mimeType });
                    loadingRecording = true;
                    releaseRecording();
                    try {
                        await panel.editor.stopMonitor();
                        if (!failed && !leavingPage) {
                            await panel.editor.load(blob, { name: panel.name.value.trim() || 'הקלטה', recording: true });
                            panel.status.textContent = 'ההקלטה מוכנה לעריכה.';
                        }
                    } catch (error) {
                        console.error('Unable to prepare recorded audio:', error);
                        panel.status.textContent = 'לא ניתן לפתוח את ההקלטה לעריכה.';
                    } finally {
                        loadingRecording = false;
                        updateRecordingControls();
                    }
                }, { once: true });
                recordingElapsed = 0;
                recordingStartedAt = Date.now();
                panel.editorHome.append(panel.editorRoot);
                panel.editingId = null;
                renderLibrary(panel);
                await panel.editor.monitor(recordingStream, () =>
                    recordingElapsed + (activeRecorder.state === 'recording' ? Date.now() - recordingStartedAt : 0));
                if (leavingPage) {
                    await panel.editor.stopMonitor();
                    releaseRecording();
                    return;
                }
                activeRecorder.start();
                recordingStartedAt = Date.now();
                panel.status.textContent = 'מקליט...';
                recordTimer = setTimeout(() => { if (recorder === activeRecorder && recorder.state === 'recording') stopRecorder(panel); }, maxDuration * 1000);
            } catch (error) {
                console.error('Unable to record audio:', error);
                panel.status.textContent = 'לא ניתן להקליט. יש לאפשר מיקרופון ולהשתמש בחיבור מאובטח.';
                try { await panel.editor.stopMonitor(); }
                catch (cleanupError) { console.error('Unable to release audio meter:', cleanupError); }
                finally { releaseRecording(); }
            } finally {
                startingRecording = false;
                updateRecordingControls();
            }
        });
    }
    window.addEventListener('pagehide', () => {
        leavingPage = true;
        if (waveformJob?.entry.visible) waveformQueue.add(waveformJob.entry);
        cancelWaveform();
        stopPreview();
        panels.forEach(panel => panel.editor.dispose().catch(error => console.error('Unable to release audio editor:', error)));
        if (recorder && ['recording', 'paused'].includes(recorder.state)) stopRecorder(recordingPanel);
        else releaseRecording();
    });
    window.addEventListener('pageshow', () => { leavingPage = false; runWaveforms(); });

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
    $('audioBroadcastFile').addEventListener('change', () => updatePreview());
    $('audioBroadcastEdit').addEventListener('click', () => {
        const panel = panels.find(item => item.root.dataset.audioSendRecorder !== undefined);
        if (panel && $('audioBroadcastFile').value) openAudioEditor(panel, $('audioBroadcastFile').value);
    });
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
