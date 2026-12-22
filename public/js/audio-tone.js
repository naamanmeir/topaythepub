(function () {
    'use strict';

    const tones = Object.freeze({
        interaction: [440, 0.06],
        order: [660, 0.18],
        message: [520, 0.13]
    });

    function play(context, tone) {
        if (!Object.hasOwn(tones, tone)) throw new TypeError('Invalid tone');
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
