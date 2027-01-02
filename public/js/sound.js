(function () {
    'use strict';

    const key = 'pub-sound-enabled';
    const tones = window.pubAudioTone.tones;
    const defaults = {
        interaction: 'tone:interaction', order: 'tone:order',
        postSent: 'tone:message', postReceived: 'tone:message', messageReceived: 'tone:message'
    };
    let settings = { ...defaults };
    let settingsRequest = 0;
    let soundCacheKey = `${Date.now()}`;
    let enabled = true;
    let context;
    let activeTone;
    let clip;
    let priorityClip = false;
    try {
        enabled = localStorage.getItem(key) !== 'off';
    } catch (error) {
        console.error('Unable to read sound preference:', error);
    }

    function updateButtons() {
        const hebrew = document.documentElement.lang === 'he';
        document.querySelectorAll('[data-sound-toggle]').forEach(button => {
            button.textContent = hebrew ? (enabled ? 'צליל פועל' : 'צליל כבוי') : (enabled ? 'Sound On' : 'Sound Off');
            button.setAttribute('aria-pressed', String(enabled));
        });
    }

    function stop() {
        if (activeTone) {
            try {
                activeTone.stop();
            } catch (error) {
                console.warn('Unable to stop sound:', error);
            }
            activeTone = null;
        }
        if (clip) {
            const audio = clip;
            clip = null;
            priorityClip = false;
            try {
                audio.onerror = null;
                audio.onended = null;
                audio.pause();
                audio.removeAttribute('src');
                audio.load();
            } catch (error) {
                console.warn('Unable to stop audio clip:', error);
            }
        }
    }

    async function refresh() {
        const prefix = location.pathname.startsWith('/personal') ? '/personal/api' : '/events';
        const request = ++settingsRequest;
        try {
            const response = await fetch(prefix + '/sound-config', { cache: 'no-store' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const next = await response.json();
            if (!next || Object.keys(defaults).some(key => typeof next[key] !== 'string' ||
                !/^(?:off|tone:(?:interaction|order|message)|file:[0-9a-f-]{36})$/.test(next[key]))) {
                throw new Error('Invalid sound settings');
            }
            if (request === settingsRequest) {
                settings = Object.fromEntries(Object.keys(defaults).map(key => [key, next[key]]));
                soundCacheKey = `${Date.now()}-${request}`;
            }
        } catch (error) {
            console.error('Unable to load sound settings:', error);
        }
    }

    function unlock() {
        if (!enabled) return;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        if (!context) {
            try {
                context = new AudioContext();
            } catch (error) {
                console.warn('Unable to initialize sound:', error);
                return;
            }
        }
        if (context.state === 'suspended') {
            context.resume().catch(error => console.warn('Unable to enable sound:', error));
        }
    }

    function play(cue) {
        if (!enabled || priorityClip) return;
        const choice = Object.hasOwn(settings, cue) ? settings[cue] : (Object.hasOwn(tones, cue) ? `tone:${cue}` : null);
        if (!choice || choice === 'off') return;
        if (choice.startsWith('file:')) {
            const prefix = location.pathname.startsWith('/personal') ? '/personal/api/sound/' : '/events/sound/';
            stop();
            playClip(`${prefix}${choice.slice(5)}?v=${soundCacheKey}`, false);
            return;
        }
        const tone = choice.slice(5);
        if (!Object.hasOwn(tones, tone) || !context || context.state !== 'running') return;
        try {
            if (clip) stop();
            if (activeTone) activeTone.stop();
            const oscillator = window.pubAudioTone.play(context, tone);
            activeTone = oscillator;
            oscillator.onended = () => { if (activeTone === oscillator) activeTone = null; };
        } catch (error) {
            activeTone = null;
            console.warn('Unable to play sound:', error);
        }
    }

    function handleEvent(event) {
        if (!event || event.type !== 'sound' || !enabled) return;
        if (typeof event.cue === 'string') return play(event.cue);
        if (typeof event.clip !== 'string' || !/^[0-9a-f-]{36}$/.test(event.clip)) return;
        stop();
        const prefix = location.pathname.startsWith('/personal') ? '/personal/api/audio/' : '/events/audio/';
        playClip(prefix + event.clip, true);
    }

    function playClip(url, priority, onError) {
        function failed(audio) {
            if (clip !== audio) return;
            clip = null;
            priorityClip = false;
            if (onError) onError();
        }
        try {
            const audio = new Audio(url);
            audio.volume = 0.35;
            clip = audio;
            priorityClip = priority;
            audio.onended = () => {
                if (clip === audio) { clip = null; priorityClip = false; }
            };
            audio.onerror = () => {
                failed(audio);
                console.error('Unable to load audio clip');
            };
            audio.play().catch(error => {
                failed(audio);
                console.warn('Unable to play audio clip:', error);
            });
        } catch (error) {
            clip = null;
            priorityClip = false;
            if (onError) onError();
            console.warn('Unable to play audio clip:', error);
        }
    }

    function playSavedMessage(id, onError) {
        if (!enabled || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) return false;
        stop();
        playClip(`/personal/api/messages/${Number(id)}/audio`, true, onError);
        return true;
    }

    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-sound-toggle]');
        if (!button) return;
        enabled = !enabled;
        if (!enabled) stop();
        else unlock();
        try {
            localStorage.setItem(key, enabled ? 'on' : 'off');
        } catch (error) {
            console.error('Unable to save sound preference:', error);
        }
        updateButtons();
    });
    window.addEventListener('storage', event => {
        if (event.key !== key) return;
        enabled = event.newValue !== 'off';
        if (!enabled) stop();
        updateButtons();
    });
    window.pubSound = { play, handleEvent, updateButtons, refresh, playSavedMessage, stop };
    updateButtons();
    if (!location.pathname.startsWith('/personal')) refresh();
}());
