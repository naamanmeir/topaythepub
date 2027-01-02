(function (root) {
    'use strict';

    const rate = 16000;

    function editSamples(samples, start, end, operation) {
        start = Math.max(0, Math.min(samples.length, Math.round(start)));
        end = Math.max(start, Math.min(samples.length, Math.round(end)));
        if (end === start) throw new Error('empty_selection');
        if (operation === 'cut') {
            if (end - start === samples.length) throw new Error('empty_audio');
            const result = new Float32Array(samples.length - (end - start));
            result.set(samples.subarray(0, start));
            result.set(samples.subarray(end), start);
            return result;
        }
        if (operation === 'trim') return samples.slice(start, end);
        if (!['fadeIn', 'fadeOut'].includes(operation)) throw new Error('invalid_edit');
        const result = samples.slice();
        const span = Math.max(1, end - start - 1);
        for (let i = start; i < end; i++) {
            const fraction = (i - start) / span;
            result[i] *= operation === 'fadeIn' ? fraction : 1 - fraction;
        }
        return result;
    }

    function wavBlob(samples) {
        const buffer = new ArrayBuffer(44 + samples.length * 2);
        const view = new DataView(buffer);
        const write = (offset, text) => {
            for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
        };
        write(0, 'RIFF');
        view.setUint32(4, buffer.byteLength - 8, true);
        write(8, 'WAVEfmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, rate, true);
        view.setUint32(28, rate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        write(36, 'data');
        view.setUint32(40, samples.length * 2, true);
        for (let i = 0; i < samples.length; i++) {
            const sample = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        }
        return new Blob([buffer], { type: 'audio/wav' });
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { editSamples, wavBlob, rate };
        return;
    }

    root.createAudioEditor = function (element, { save, getMaxDuration, onClose }) {
        const find = name => element.querySelector(`[data-editor-${name}]`);
        const controls = Object.fromEntries(['meter', 'time', 'wave', 'start', 'end', 'all', 'play', 'play-selection',
            'stop', 'cut', 'trim', 'fade-in', 'fade-out', 'undo', 'save', 'save-as', 'close', 'status',
            'pan-left', 'pan-right', 'zoom-in', 'zoom-out', 'viewport', 'effect', 'pitch', 'amount',
            'pitch-label', 'amount-label', 'speed', 'speed-label', 'mix', 'mode', 'rack', 'add-effect',
            'preview-effect', 'apply-effect', 'playhead', 'touch-mode', 'add-range', 'clear-ranges', 'range-count']
            .map(name => [name, find(name)]));
        const canvas = controls.wave;
        const ctx = canvas.getContext('2d');
        let samples;
        let previous;
        let peaks;
        let metadata;
        let dirty = false;
        let busy = false;
        let playbackContext;
        let source;
        let playbackBuffer;
        let playbackSequence = 0;
        let selectionLoop;
        let wholePlayback;
        let playheadTime = 0;
        let monitorContext;
        let monitorFrame;
        let monitorStream;
        let monitorActive = false;
        let monitorTick;
        let viewStart = 0;
        let viewEnd = 0;
        const pointers = new Map();
        let gesture;
        let effectWorker;
        let cancelEffect;
        let extraRanges = [];
        let effects = [];
        let touchSelection = false;
        let previewCache;
        let editorVisible = !root.IntersectionObserver;
        const playhead = root.createAudioPlayhead(controls.playhead, () => {
            if (!samples || viewEnd <= viewStart) return null;
            return (currentPlaybackTime() - viewStart) / (viewEnd - viewStart);
        }, () => editorVisible && !element.hidden && canvas.getClientRects().length > 0);
        const playheadObserver = root.IntersectionObserver && new root.IntersectionObserver(changes => {
            for (const change of changes) {
                if (change.target !== canvas) continue;
                editorVisible = change.isIntersecting;
                if (editorVisible && source) playhead.start();
                else playhead.stop();
            }
        });
        playheadObserver?.observe(canvas);

        function status(message) { controls.status.textContent = message; }
        function duration() { return samples ? samples.length / rate : 0; }
        function selection() {
            const start = Math.max(0, Math.min(duration(), Number(controls.start.value)));
            const end = Math.max(0, Math.min(duration(), Number(controls.end.value)));
            return Number.isFinite(start) && Number.isFinite(end) ? [Math.min(start, end), Math.max(start, end)] : [0, 0];
        }
        function setSelection(start, end) {
            controls.start.value = Math.max(0, start).toFixed(2);
            controls.end.value = Math.min(duration(), end).toFixed(2);
            draw();
        }
        function clearRanges() {
            extraRanges = [];
            controls['range-count'].textContent = '';
        }
        function selectedRegions() {
            const ranges = [...extraRanges, selection()].map(([start, end]) => ({
                start: Math.max(0, Math.round(start * rate)), end: Math.min(samples.length, Math.round(end * rate))
            })).filter(range => range.end > range.start).sort((a, b) => a.start - b.start || a.end - b.end);
            const result = [];
            for (const range of ranges) {
                const last = result[result.length - 1];
                if (last && last.start === range.start && last.end === range.end) continue;
                if (last && range.start < last.end) throw new Error('overlapping_selection');
                result.push(range);
            }
            if (!result.length) throw new Error('empty_selection');
            return result;
        }
        function updateButtons() {
            for (const name of ['start', 'end', 'all', 'play', 'play-selection', 'stop', 'cut', 'trim', 'fade-in', 'fade-out', 'save', 'save-as',
                'pan-left', 'pan-right', 'zoom-in', 'zoom-out', 'effect', 'pitch', 'amount', 'speed', 'mix', 'mode',
                'add-effect', 'preview-effect', 'apply-effect', 'touch-mode', 'add-range', 'clear-ranges']) {
                controls[name].disabled = busy || !samples;
            }
            for (const control of controls.rack.querySelectorAll('button, input, select')) {
                control.disabled = busy || !samples || control.dataset.boundary === 'true';
            }
            controls.undo.disabled = busy || !previous;
            controls.save.disabled = busy || !samples || Boolean(metadata?.preset);
            controls.close.disabled = busy;
        }
        function calculatePeaks() {
            const base = new Float32Array(Math.ceil(samples.length / 16) * 2);
            for (let column = 0; column < base.length / 2; column++) {
                const from = column * 16;
                const to = Math.min(from + 16, samples.length);
                let min = 0;
                let max = 0;
                for (let i = from; i < to; i++) {
                    min = Math.min(min, samples[i]);
                    max = Math.max(max, samples[i]);
                }
                base[column * 2] = min;
                base[column * 2 + 1] = max;
            }
            peaks = [base];
            while (peaks[peaks.length - 1].length > 2) {
                const last = peaks[peaks.length - 1];
                const next = new Float32Array(Math.ceil(last.length / 4) * 2);
                for (let i = 0; i < next.length / 2; i++) {
                    next[2 * i] = Math.min(last[4 * i], last[4 * i + 2] ?? 0);
                    next[2 * i + 1] = Math.max(last[4 * i + 1], last[4 * i + 3] ?? 0);
                }
                peaks.push(next);
            }
        }
        function setViewport(start, span) {
            span = Math.min(duration(), Math.max(Math.min(0.1, duration()), span));
            viewStart = Math.max(0, Math.min(duration() - span, start));
            viewEnd = viewStart + span;
            controls.viewport.textContent = `${viewStart.toFixed(2)}–${viewEnd.toFixed(2)}s`;
            draw();
            playhead.refresh();
        }
        function draw() {
            if (!ctx || document.hidden || !samples || !peaks) return;
            const width = canvas.width;
            const height = canvas.height;
            ctx.clearRect(0, 0, width, height);
            const [start, end] = selection();
            ctx.fillStyle = 'rgba(125, 210, 170, .27)';
            const span = viewEnd - viewStart;
            if (!span) return;
            for (const [rangeStart, rangeEnd] of [...extraRanges, [start, end]]) {
                const left = Math.max(0, (rangeStart - viewStart) / span * width);
                const right = Math.min(width, (rangeEnd - viewStart) / span * width);
                if (right > left) ctx.fillRect(left, 0, right - left, height);
            }
            ctx.strokeStyle = '#70e0a4';
            ctx.beginPath();
            const framesPerColumn = span * rate / width;
            const level = Math.max(0, Math.min(peaks.length - 1, Math.floor(Math.log2(Math.max(1, framesPerColumn / 16)))));
            const bucketSize = 16 * Math.pow(2, level);
            const data = peaks[level];
            for (let x = 0; x < width; x++) {
                const from = Math.floor((viewStart * rate + x * framesPerColumn) / bucketSize);
                const to = Math.min(data.length / 2, Math.max(from + 1,
                    Math.ceil((viewStart * rate + (x + 1) * framesPerColumn) / bucketSize)));
                let min = 0;
                let max = 0;
                for (let i = from; i < to; i++) {
                    min = Math.min(min, data[i * 2]);
                    max = Math.max(max, data[i * 2 + 1]);
                }
                ctx.moveTo(x, height / 2 - max * height * 0.47);
                ctx.lineTo(x, height / 2 - min * height * 0.47);
            }
            ctx.stroke();
            ctx.fillStyle = '#b7f5cf';
            for (const point of [start, end]) {
                if (point >= viewStart && point <= viewEnd) {
                    const x = (point - viewStart) / span * width;
                    ctx.fillRect(Math.max(0, Math.min(width - 6, x - 3)), 0, 6, height);
                }
            }
        }
        function updatePlaybackButton() {
            const playing = Boolean(selectionLoop?.playing);
            const label = playing ? 'השהיית הבחירה' : 'השמעת הבחירה';
            controls['play-selection'].textContent = playing ? '⏸' : '↻▶';
            controls['play-selection'].setAttribute('aria-label', label);
            controls['play-selection'].title = label;
        }
        function currentPlaybackTime() {
            if (source && selectionLoop?.playing && selectionLoop.startedAt !== null) {
                const { start, end, offset, startedAt } = selectionLoop;
                return start + (offset - start + playbackContext.currentTime - startedAt) % (end - start);
            }
            if (source && wholePlayback) {
                const position = Math.min(wholePlayback.end, wholePlayback.start + playbackContext.currentTime - wholePlayback.startedAt);
                if (wholePlayback.mapping) {
                    let delta = 0;
                    for (const region of wholePlayback.mapping) {
                        const start = region.outputStart / rate;
                        const end = region.outputEnd / rate;
                        if (position < start) break;
                        if (position <= end) return (region.start + (position - start) / (end - start) * (region.end - region.start)) / rate;
                        delta += (region.outputEnd - region.outputStart) - (region.end - region.start);
                    }
                    return position - delta / rate;
                }
                return position;
            }
            return playheadTime;
        }
        function haltSource() {
            playbackSequence++;
            if (!source) return;
            const playing = source;
            source = null;
            playing.onended = null;
            playing.stop();
            playhead.stop();
        }
        function stopPlayback() {
            haltSource();
            selectionLoop = null;
            wholePlayback = null;
            playheadTime = 0;
            playbackBuffer = null;
            playhead.stop();
            updatePlaybackButton();
        }
        async function playbackReady(sequence) {
            const AudioContext = root.AudioContext || root.webkitAudioContext;
            if (!AudioContext) throw new Error('audio_unsupported');
            if (!playbackContext || playbackContext.state === 'closed') playbackContext = new AudioContext();
            if (playbackContext.state === 'suspended') await playbackContext.resume();
            if (sequence !== playbackSequence) return false;
            if (playbackContext.state !== 'running') throw new Error('audio_unavailable');
            if (!playbackBuffer) {
                playbackBuffer = playbackContext.createBuffer(1, samples.length, rate);
                playbackBuffer.copyToChannel(samples, 0);
            }
            return true;
        }
        async function play(start, end) {
            stopPlayback();
            const sequence = playbackSequence;
            try {
                if (!samples || end <= start) throw new Error('empty_selection');
                if (!await playbackReady(sequence)) return;
                const playing = playbackContext.createBufferSource();
                playing.buffer = playbackBuffer;
                playing.connect(playbackContext.destination);
                playing.onended = () => {
                    if (source === playing) {
                        source = null;
                        wholePlayback = null;
                        playheadTime = end;
                        playbackBuffer = null;
                        playhead.stop();
                    }
                };
                playing.start(0, start, end - start);
                source = playing;
                wholePlayback = { start, end, startedAt: playbackContext.currentTime };
                playheadTime = start;
                playhead.start();
                status('');
            } catch (error) {
                if (sequence !== playbackSequence) return;
                stopPlayback();
                console.error('Unable to preview audio:', error);
                status('לא ניתן להשמיע את הבחירה.');
            }
        }
        async function startSelectionLoop(loop) {
            const sequence = playbackSequence;
            try {
                if (!await playbackReady(sequence)) return;
                const playing = playbackContext.createBufferSource();
                playing.buffer = playbackBuffer;
                playing.loop = true;
                playing.loopStart = loop.start;
                playing.loopEnd = loop.end;
                playing.connect(playbackContext.destination);
                playing.onended = () => {
                    if (source === playing) {
                        playheadTime = currentPlaybackTime();
                        source = null;
                        selectionLoop = null;
                        playbackBuffer = null;
                        playhead.stop();
                        updatePlaybackButton();
                    }
                };
                loop.startedAt = playbackContext.currentTime;
                playing.start(0, loop.offset);
                source = playing;
                playheadTime = loop.offset;
                playhead.start();
                status('');
            } catch (error) {
                if (sequence !== playbackSequence) return;
                stopPlayback();
                console.error('Unable to preview audio:', error);
                status('לא ניתן להשמיע את הבחירה.');
            }
        }
        function toggleSelectionPlayback() {
            if (selectionLoop?.playing) {
                if (source && selectionLoop.startedAt !== null) {
                    selectionLoop.offset = currentPlaybackTime();
                }
                playheadTime = selectionLoop.offset;
                haltSource();
                selectionLoop.playing = false;
                updatePlaybackButton();
                return;
            }
            const [start, end] = selection();
            if (!samples || end <= start) {
                status('יש לבחור טווח שמע.');
                return;
            }
            if (!selectionLoop || selectionLoop.start !== start || selectionLoop.end !== end) {
                stopPlayback();
                selectionLoop = { start, end, offset: start, startedAt: null, playing: true };
            } else {
                haltSource();
                selectionLoop.playing = true;
                selectionLoop.startedAt = null;
            }
            updatePlaybackButton();
            return startSelectionLoop(selectionLoop);
        }
        function updateSelectionPlayback() {
            if (!selectionLoop) return;
            const [start, end] = selection();
            if (start === selectionLoop.start && end === selectionLoop.end) return;
            const playing = selectionLoop.playing;
            haltSource();
            if (end <= start) {
                selectionLoop = null;
                updatePlaybackButton();
                return;
            }
            selectionLoop = { start, end, offset: start, startedAt: null, playing };
            playheadTime = start;
            playhead.refresh();
            updatePlaybackButton();
            if (playing) startSelectionLoop(selectionLoop);
        }
        async function decode(blob, info) {
            const AudioContext = root.AudioContext || root.webkitAudioContext;
            const OfflineContext = root.OfflineAudioContext || root.webkitOfflineAudioContext;
            if (!AudioContext || !OfflineContext) throw new Error('audio_unsupported');
            const context = new AudioContext();
            let decoded;
            try { decoded = await context.decodeAudioData(await blob.arrayBuffer()); }
            finally { await context.close(); }
            const limit = info.recording ? getMaxDuration() : 300;
            if (!decoded.duration || decoded.duration > 600) throw new Error('audio_duration');
            const frames = Math.min(limit * rate, Math.ceil(decoded.duration * rate));
            const offline = new OfflineContext(1, frames, rate);
            const input = offline.createBufferSource();
            input.buffer = decoded;
            input.connect(offline.destination);
            input.start();
            const rendered = await offline.startRendering();
            return { samples: rendered.getChannelData(0).slice(), truncated: decoded.duration > limit };
        }
        async function load(blob, info) {
            busy = true;
            element.hidden = false;
            updateButtons();
            status('טוען שמע...');
            try {
                const data = await decode(blob, info);
                stopPlayback();
                pointers.clear();
                gesture = null;
                samples = data.samples;
                clearRanges();
                previewCache = null;
                previous = null;
                metadata = info;
                dirty = !info.id;
                controls.start.max = controls.end.max = String(duration());
                calculatePeaks();
                setViewport(0, duration());
                setSelection(0, duration());
                controls.time.textContent = `${duration().toFixed(2)} שניות`;
                status(data.truncated ? 'ההקלטה קוצרה למשך המרבי.' :
                    info.preset ? 'עריכת צליל מובנה נשמרת כקובץ חדש.' :
                    duration() > getMaxDuration() ? 'הצליל ארוך מהמשך המרבי. יש לקצר אותו לפני השמירה.' : '');
            } catch (error) {
                console.error('Unable to open audio editor:', error);
                status(error.message === 'audio_duration' ? 'קובץ השמע ארוך מהמשך המרבי.' : 'לא ניתן לפענח את קובץ השמע.');
                throw error;
            } finally {
                busy = false;
                updateButtons();
            }
        }
        function apply(operation) {
            try {
                const [start, end] = selection();
                const updated = editSamples(samples, start * rate, end * rate, operation);
                previous = { samples, start, end };
                samples = updated;
                clearRanges();
                previewCache = null;
                dirty = true;
                stopPlayback();
                calculatePeaks();
                controls.start.max = controls.end.max = String(duration());
                controls.time.textContent = `${duration().toFixed(2)} שניות`;
                if (operation === 'cut' || operation === 'trim') setViewport(0, duration());
                if (operation === 'cut') setSelection(start, start);
                else if (operation === 'trim') setSelection(0, duration());
                else setSelection(start, end);
                status('');
                updateButtons();
            } catch (error) {
                status(error.message === 'empty_audio' ? 'לא ניתן למחוק את כל ההקלטה.' : 'יש לבחור טווח שמע.');
            }
        }
        function updateEffectControls() {
            const pitch = ['pitch', 'pitch-soft'].includes(controls.effect.value);
            controls['pitch-label'].hidden = !pitch;
            controls['speed-label'].hidden = controls.effect.value !== 'speed';
            controls['amount-label'].hidden = pitch || ['speed', 'reverse'].includes(controls.effect.value);
        }
        function configuredEffect() {
            return {
                effect: controls.effect.value,
                semitones: ['pitch', 'pitch-soft'].includes(controls.effect.value) ? Number(controls.pitch.value) : 0,
                amount: Number(controls.amount.value) / 100,
                speed: controls.effect.value === 'speed' ? Number(controls.speed.value) : undefined,
                mix: Number(controls.mix.value) / 100,
                branch: 'a'
            };
        }
        function renderEffectRack() {
            controls.rack.replaceChildren();
            effects.forEach((effect, index) => {
                const row = document.createElement('div');
                row.className = 'audioEffectRow';
                const name = document.createElement('span');
                name.textContent = effect.label;
                const label = document.createElement('label');
                label.textContent = 'מיקס';
                const mix = document.createElement('input');
                mix.type = 'range';
                mix.min = '0';
                mix.max = '100';
                mix.value = String(Math.round(effect.mix * 100));
                mix.setAttribute('aria-label', `מיקס ${effect.label}`);
                mix.addEventListener('input', () => { effect.mix = Number(mix.value) / 100; });
                label.append(mix);
                const branchLabel = document.createElement('label');
                branchLabel.textContent = 'שרשרת';
                branchLabel.hidden = controls.mode.value !== 'hybrid';
                const branch = document.createElement('select');
                branch.setAttribute('aria-label', `שרשרת ${effect.label}`);
                for (const value of ['a', 'b']) {
                    const option = document.createElement('option');
                    option.value = value;
                    option.textContent = value.toUpperCase();
                    branch.append(option);
                }
                branch.value = effect.branch;
                branch.addEventListener('change', () => { effect.branch = branch.value; });
                branchLabel.append(branch);
                row.append(name, label, branchLabel);
                for (const [icon, action, callback] of [
                    ['↑', 'העלאת', () => { [effects[index - 1], effects[index]] = [effects[index], effects[index - 1]]; }],
                    ['↓', 'הורדת', () => { [effects[index], effects[index + 1]] = [effects[index + 1], effects[index]]; }],
                    ['✕', 'הסרת', () => { effects.splice(index, 1); }]
                ]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'audioIconButton';
                    button.textContent = icon;
                    button.title = `${action} ${effect.label}`;
                    button.setAttribute('aria-label', button.title);
                    button.dataset.boundary = String((icon === '↑' && index === 0) || (icon === '↓' && index === effects.length - 1));
                    button.disabled = busy || button.dataset.boundary === 'true';
                    button.addEventListener('click', () => { callback(); renderEffectRack(); });
                    row.append(button);
                }
                controls.rack.append(row);
            });
        }
        async function previewProcessed(result) {
            const sequence = playbackSequence;
            if (!await playbackReady(sequence)) return;
            const buffer = playbackContext.createBuffer(1, result.samples.length, rate);
            buffer.copyToChannel(result.samples, 0);
            const start = result.mapping[0].outputStart / rate;
            const last = result.mapping[result.mapping.length - 1];
            const end = last.outputEnd / rate;
            const playing = playbackContext.createBufferSource();
            playing.buffer = buffer;
            playing.connect(playbackContext.destination);
            playing.onended = () => {
                if (source !== playing) return;
                playheadTime = last.end / rate;
                source = null;
                wholePlayback = null;
                playbackBuffer = null;
                playhead.stop();
            };
            playing.start(0, start, end - start);
            source = playing;
            wholePlayback = { start, end, startedAt: playbackContext.currentTime, mapping: result.mapping };
            playheadTime = result.mapping[0].start / rate;
            playhead.start();
        }
        async function processEffects(preview) {
            if (!samples || busy) return;
            let regions;
            try { regions = selectedRegions(); }
            catch (error) {
                status(error.message === 'overlapping_selection' ? 'טווחי הבחירה חופפים.' : 'יש לבחור טווח שמע.');
                return;
            }
            const rack = effects.length ? effects.map(({ label, ...effect }) => effect) : [configuredEffect()];
            const mode = controls.mode.value;
            const key = JSON.stringify({ regions, rack, mode });
            busy = true;
            updateButtons();
            stopPlayback();
            status('מעבד שמע...');
            try {
                let result = previewCache?.source === samples && previewCache.key === key ? previewCache.result : null;
                if (!result) {
                    if (!root.Worker) throw new Error('worker_unsupported');
                    const input = samples.slice();
                    result = await new Promise((resolve, reject) => {
                        effectWorker = new root.Worker('/js/audio-effects.js');
                        cancelEffect = () => reject(new Error('effect_cancelled'));
                        effectWorker.onmessage = event => {
                            if (event.data.error) reject(new Error(event.data.error));
                            else resolve({ samples: new Float32Array(event.data.samples), mapping: event.data.mapping });
                        };
                        effectWorker.onerror = () => reject(new Error('effect_worker'));
                        effectWorker.postMessage({
                            samples: input.buffer, regions, effects: rack, mode, maxLength: 300 * rate
                        }, [input.buffer]);
                    });
                    previewCache = { source: samples, key, result };
                }
                if (preview) {
                    try { await previewProcessed(result); }
                    catch (error) { throw new Error('preview_failed', { cause: error }); }
                    status('');
                    return;
                }
                const [start, end] = selection();
                previous = { samples, start, end };
                samples = result.samples;
                previewCache = null;
                dirty = true;
                calculatePeaks();
                controls.start.max = controls.end.max = String(duration());
                controls.time.textContent = `${duration().toFixed(2)} שניות`;
                setViewport(viewStart, viewEnd - viewStart);
                clearRanges();
                for (const region of result.mapping.slice(1)) extraRanges.push([region.outputStart / rate, region.outputEnd / rate]);
                controls['range-count'].textContent = extraRanges.length ? `+${extraRanges.length}` : '';
                setSelection(result.mapping[0].outputStart / rate, result.mapping[0].outputEnd / rate);
                status(duration() > getMaxDuration() ? 'הצליל ארוך מהמשך המרבי. יש לקצר אותו לפני השמירה.' : '');
            } catch (error) {
                if (error.message !== 'effect_cancelled') {
                    console.error('Unable to process audio effect:', error);
                    status(error.message === 'audio_duration' ? 'האפקט יוצר שמע ארוך מ-300 שניות.' :
                        error.message === 'selection_too_short' ? 'יש לבחור לפחות עשירית שנייה לאפקט גובה הצליל.' :
                        error.message === 'preview_failed' ? 'לא ניתן להשמיע תצוגה מקדימה.' :
                        'לא ניתן לעבד את האפקט.');
                }
            } finally {
                effectWorker?.terminate();
                effectWorker = cancelEffect = null;
                busy = false;
                updateButtons();
            }
        }
        async function saveAudio(asNew, promptName) {
            if (!samples || busy) return;
            busy = true;
            updateButtons();
            status('שומר...');
            try {
                if (duration() > getMaxDuration()) throw new Error('audio_duration');
                const result = await save(wavBlob(samples), metadata, asNew, promptName);
                if (!result) { status('השמירה בוטלה.'); return; }
                metadata = result;
                dirty = false;
                status('השמע נשמר.');
            } catch (error) {
                console.error('Unable to save edited audio:', error);
                status(error.status === 409 ? 'הצליל השתנה במקום אחר. יש לפתוח אותו מחדש.' :
                    error.message === 'audio_duration' ? 'הצליל ארוך מהמשך המרבי. יש לקצר אותו לפני השמירה.' :
                    error.message === 'audio_name' ? 'יש להזין שם תקין באורך של עד 80 תווים.' : 'שמירת השמע נכשלה.');
            } finally {
                busy = false;
                updateButtons();
            }
        }
        function coordinate(event) {
            const bounds = canvas.getBoundingClientRect();
            return Math.max(0, Math.min(duration(), viewStart + (event.clientX - bounds.left) / bounds.width * (viewEnd - viewStart)));
        }
        canvas.addEventListener('pointerdown', event => {
            if (!samples || busy || (event.button !== undefined && event.button !== 0)) return;
            if (pointers.size >= 2) return;
            pointers.set(event.pointerId, event.clientX);
            canvas.setPointerCapture(event.pointerId);
            if (pointers.size === 1) {
                const before = selection();
                const point = coordinate(event);
                const threshold = 18 / canvas.getBoundingClientRect().width * (viewEnd - viewStart);
                let fixed = point;
                if (before[1] > before[0] && Math.abs(point - before[0]) < threshold) fixed = before[1];
                else if (before[1] > before[0] && Math.abs(point - before[1]) < threshold) fixed = before[0];
                gesture = { mode: 'select', fixed, before };
                setSelection(Math.min(fixed, point), Math.max(fixed, point));
            } else {
                const [a, b] = pointers.values();
                if (touchSelection) {
                    const before = gesture?.before || selection();
                    gesture = { mode: 'two-select', before };
                    const first = coordinate({ clientX: a });
                    const second = coordinate({ clientX: b });
                    setSelection(Math.min(first, second), Math.max(first, second));
                    return;
                }
                if (gesture?.mode === 'select') setSelection(...gesture.before);
                const bounds = canvas.getBoundingClientRect();
                const center = ((a + b) / 2 - bounds.left) / bounds.width;
                gesture = { mode: 'pinch', distance: Math.max(1, Math.abs(a - b)),
                    span: viewEnd - viewStart, anchor: viewStart + center * (viewEnd - viewStart) };
            }
        });
        canvas.addEventListener('pointermove', event => {
            if (!pointers.has(event.pointerId)) return;
            pointers.set(event.pointerId, event.clientX);
            if (gesture?.mode === 'select' && pointers.size === 1) {
                const point = coordinate(event);
                setSelection(Math.min(gesture.fixed, point), Math.max(gesture.fixed, point));
            } else if (gesture?.mode === 'two-select' && pointers.size === 2) {
                const [a, b] = pointers.values();
                const first = coordinate({ clientX: a });
                const second = coordinate({ clientX: b });
                setSelection(Math.min(first, second), Math.max(first, second));
            } else if (gesture?.mode === 'pinch' && pointers.size === 2) {
                const [a, b] = pointers.values();
                const bounds = canvas.getBoundingClientRect();
                const center = ((a + b) / 2 - bounds.left) / bounds.width;
                const span = Math.min(duration(), Math.max(Math.min(0.1, duration()),
                    gesture.span * gesture.distance / Math.max(1, Math.abs(a - b))));
                setViewport(gesture.anchor - center * span, span);
            }
        });
        const endDrag = event => {
            if (!pointers.has(event.pointerId)) return;
            const selecting = ['select', 'two-select'].includes(gesture?.mode);
            pointers.delete(event.pointerId);
            if (!pointers.size) gesture = null;
            else if (gesture?.mode === 'pinch' || gesture?.mode === 'two-select') gesture = { mode: 'wait' };
            if (selecting) updateSelectionPlayback();
        };
        canvas.addEventListener('pointerup', endDrag);
        canvas.addEventListener('pointercancel', event => {
            if (pointers.has(event.pointerId) && ['select', 'two-select'].includes(gesture?.mode)) setSelection(...gesture.before);
            endDrag(event);
        });
        canvas.addEventListener('lostpointercapture', endDrag);
        controls['zoom-in'].addEventListener('click', () => setViewport(viewStart + (viewEnd - viewStart) / 4, (viewEnd - viewStart) / 2));
        controls['zoom-out'].addEventListener('click', () => setViewport(viewStart - (viewEnd - viewStart) / 2, (viewEnd - viewStart) * 2));
        controls['pan-left'].addEventListener('click', () => setViewport(viewStart - (viewEnd - viewStart) / 2, viewEnd - viewStart));
        controls['pan-right'].addEventListener('click', () => setViewport(viewStart + (viewEnd - viewStart) / 2, viewEnd - viewStart));
        controls.effect.addEventListener('change', updateEffectControls);
        controls.mode.addEventListener('change', renderEffectRack);
        controls['add-effect'].addEventListener('click', () => {
            if (effects.length >= 8) { status('ניתן להוסיף עד 8 אפקטים.'); return; }
            const effect = configuredEffect();
            const name = controls.effect.selectedOptions[0].textContent;
            effect.label = effect.effect === 'speed' ? `${name} ${effect.speed}×` :
                ['pitch', 'pitch-soft'].includes(effect.effect) ? `${name} ${effect.semitones}` :
                    effect.effect === 'reverse' ? name : `${name} ${Math.round(effect.amount * 100)}%`;
            effects.push(effect);
            renderEffectRack();
            updateButtons();
            status('');
        });
        controls['preview-effect'].addEventListener('click', () => processEffects(true));
        controls['apply-effect'].addEventListener('click', () => processEffects(false));
        controls['touch-mode'].addEventListener('click', () => {
            touchSelection = !touchSelection;
            controls['touch-mode'].setAttribute('aria-pressed', String(touchSelection));
        });
        controls['add-range'].addEventListener('click', () => {
            const [start, end] = selection();
            if (end <= start) { status('יש לבחור טווח שמע.'); return; }
            if (extraRanges.length >= 16) { status('ניתן להוסיף עד 16 טווחים.'); return; }
            try { selectedRegions(); }
            catch (error) { status('טווחי הבחירה חופפים.'); return; }
            if (!extraRanges.some(range => range[0] === start && range[1] === end)) extraRanges.push([start, end]);
            controls['range-count'].textContent = `+${extraRanges.length}`;
            draw();
            status('');
        });
        controls['clear-ranges'].addEventListener('click', () => { clearRanges(); draw(); status(''); });
        controls.start.addEventListener('input', () => { draw(); updateSelectionPlayback(); });
        controls.end.addEventListener('input', () => { draw(); updateSelectionPlayback(); });
        controls.all.addEventListener('click', () => { clearRanges(); setSelection(0, duration()); updateSelectionPlayback(); });
        controls.play.addEventListener('click', () => play(0, duration()));
        controls['play-selection'].addEventListener('click', toggleSelectionPlayback);
        controls.stop.addEventListener('click', stopPlayback);
        controls.cut.addEventListener('click', () => apply('cut'));
        controls.trim.addEventListener('click', () => apply('trim'));
        controls['fade-in'].addEventListener('click', () => apply('fadeIn'));
        controls['fade-out'].addEventListener('click', () => apply('fadeOut'));
        controls.undo.addEventListener('click', () => {
            if (!previous) return;
            samples = previous.samples;
            clearRanges();
            previewCache = null;
            const { start, end } = previous;
            previous = null;
            dirty = true;
            stopPlayback();
            calculatePeaks();
            controls.start.max = controls.end.max = String(duration());
            controls.time.textContent = `${duration().toFixed(2)} שניות`;
            setViewport(0, duration());
            setSelection(start, end);
            updateButtons();
        });
        controls.save.addEventListener('click', () => saveAudio(!metadata?.id, false));
        controls['save-as'].addEventListener('click', () => saveAudio(true, true));
        controls.close.addEventListener('click', async () => {
            if (dirty && !await root.uiConfirm('לסגור את העריכה בלי לשמור?', { danger: true })) return;
            stopPlayback();
            pointers.clear();
            gesture = null;
            samples = previous = peaks = metadata = null;
            clearRanges();
            previewCache = null;
            dirty = false;
            element.hidden = true;
            onClose?.();
        });
        function resumeMonitor() {
            if (monitorActive && !monitorFrame && !document.hidden && !root.powerSaver?.resting) {
                monitorFrame = root.requestAnimationFrame(monitorTick);
            }
        }
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) { draw(); playhead.refresh(); resumeMonitor(); }
        });
        for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']) {
            root.addEventListener?.(type, resumeMonitor, { passive: true });
        }
        root.addEventListener?.('pageshow', () => playheadObserver?.observe(canvas));

        async function stopMonitor() {
            monitorActive = false;
            if (monitorFrame) root.cancelAnimationFrame(monitorFrame);
            monitorFrame = null;
            controls.meter.value = 0;
            const context = monitorContext;
            monitorContext = monitorStream = null;
            busy = false;
            updateButtons();
            if (context && context.state !== 'closed') await context.close();
        }
        async function monitor(stream, elapsed) {
            const AudioContext = root.AudioContext || root.webkitAudioContext;
            if (!AudioContext || !ctx) throw new Error('audio_unsupported');
            await stopMonitor();
            element.hidden = false;
            monitorStream = stream;
            monitorContext = new AudioContext();
            const analyser = monitorContext.createAnalyser();
            analyser.fftSize = 1024;
            monitorContext.createMediaStreamSource(stream).connect(analyser);
            if (monitorContext.state === 'suspended') await monitorContext.resume();
            const values = new Uint8Array(analyser.fftSize);
            stopPlayback();
            pointers.clear();
            gesture = null;
            samples = previous = peaks = metadata = null;
            clearRanges();
            previewCache = null;
            playhead.refresh();
            dirty = false;
            busy = true;
            updateButtons();
            monitorActive = true;
            let last = 0;
            monitorTick = function (now) {
                monitorFrame = null;
                if (!monitorActive || monitorStream !== stream) return;
                const power = root.powerSaver;
                if (document.hidden || power?.resting) return;
                monitorFrame = root.requestAnimationFrame(monitorTick);
                if (now - last < 1000 / Math.min(12, power?.limits()?.fps || 12)) return;
                last = now;
                controls.time.textContent = `${(elapsed() / 1000).toFixed(1)} שניות`;
                analyser.getByteTimeDomainData(values);
                let peak = 0;
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.strokeStyle = '#70e0a4';
                ctx.beginPath();
                for (let i = 0; i < values.length; i++) {
                    const sample = (values[i] - 128) / 128;
                    peak = Math.max(peak, Math.abs(sample));
                    const x = i * canvas.width / (values.length - 1);
                    const y = canvas.height / 2 - sample * canvas.height * 0.47;
                    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
                }
                ctx.stroke();
                controls.meter.value = peak;
            };
            resumeMonitor();
        }
        updateEffectControls();
        updatePlaybackButton();
        updateButtons();
        return {
            load, monitor, stopMonitor,
            hasDraft: () => dirty,
            isBusy: () => busy,
            stopPlayback,
            dispose: async () => {
                if (cancelEffect) cancelEffect();
                stopPlayback();
                playhead.dispose();
                playheadObserver?.disconnect();
                editorVisible = !playheadObserver;
                await stopMonitor();
                if (playbackContext && playbackContext.state !== 'closed') await playbackContext.close();
            }
        };
    };
}(typeof window === 'undefined' ? globalThis : window));
