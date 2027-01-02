(function () {
    'use strict';

    const tones = Object.freeze({
        interaction: [440, 0.06],
        order: [660, 0.18],
        message: [520, 0.13],
        break: [0, 0.45]
    });
    const breakBuffers = new WeakMap();

    function playBreak(context) {
        const duration = tones.break[1];
        let buffer = breakBuffers.get(context);
        if (!buffer) {
            buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
            const samples = buffer.getChannelData(0);
            const hits = [0, 0.025, 0.07, 0.12, 0.19, 0.28];
            for (let i = 0; i < samples.length; i++) {
                const time = i / context.sampleRate;
                const crunch = hits.reduce((value, at, index) =>
                    value + (time >= at ? Math.exp(-(time - at) * 90) / (index + 1) : 0), 0);
                const shards = (Math.sin(time * 2800 * Math.PI * 2) + Math.sin(time * 4900 * Math.PI * 2)) *
                    Math.exp(-time * 35) * 0.12;
                samples[i] = (Math.random() * 2 - 1) * crunch * 0.7 + shards;
            }
            breakBuffers.set(context, buffer);
        }
        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        source.buffer = buffer;
        filter.type = 'highpass';
        filter.frequency.value = 700;
        gain.gain.setValueAtTime(0.18, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(context.destination);
        source.start();
        source.stop(context.currentTime + duration);
        return source;
    }

    function play(context, tone) {
        if (!Object.hasOwn(tones, tone)) throw new TypeError('Invalid tone');
        if (tone === 'break') return playBreak(context);
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const [frequency, duration] = tones[tone];
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.06, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + duration);
        return oscillator;
    }

    window.pubAudioTone = { tones, play };
}());
