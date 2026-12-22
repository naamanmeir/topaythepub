const rate = 16000;
const tau = Math.PI * 2;

function wave(seconds, sample) {
    const length = Math.round(seconds * rate);
    const data = Buffer.alloc(44 + length * 2);
    data.write('RIFF', 0);
    data.writeUInt32LE(data.length - 8, 4);
    data.write('WAVEfmt ', 8);
    data.writeUInt32LE(16, 16);
    data.writeUInt16LE(1, 20);
    data.writeUInt16LE(1, 22);
    data.writeUInt32LE(rate, 24);
    data.writeUInt32LE(rate * 2, 28);
    data.writeUInt16LE(2, 32);
    data.writeUInt16LE(16, 34);
    data.write('data', 36);
    data.writeUInt32LE(length * 2, 40);
    for (let i = 0; i < length; i++) {
        const time = i / rate;
        const fade = Math.min(1, time * 100, (seconds - time) * 25);
        const value = Math.max(-1, Math.min(1, sample(time) * fade));
        data.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
    }
    return data;
}

function bell(time, frequency, decay = 3) {
    if (time < 0) return 0;
    const envelope = (1 - Math.exp(-time * 90)) * Math.exp(-time * decay);
    return envelope * (0.53 * Math.sin(tau * frequency * time) +
        0.24 * Math.sin(tau * frequency * 2.01 * time) +
        0.12 * Math.sin(tau * frequency * 3.91 * time));
}

function pluck(time, frequency) {
    if (time < 0) return 0;
    const envelope = (1 - Math.exp(-time * 80)) * Math.exp(-time * 3.5);
    return envelope * (0.55 * Math.sin(tau * frequency * time) +
        0.22 * Math.sin(tau * frequency * 2 * time) +
        0.09 * Math.sin(tau * frequency * 3 * time));
}

function melody(notes, sound) {
    return time => notes.reduce((sum, [start, frequency, volume]) =>
        sum + volume * sound(time - start, frequency), 0);
}

function vocal(seconds, notes, formants) {
    let phase = 0;
    return wave(seconds, time => {
        const note = notes.find(([start, end]) => time >= start && time < end);
        if (!note) return 0;
        const [start, end, pitch, target] = note;
        const progress = (time - start) / (end - start);
        const frequency = pitch + (target - pitch) * progress + 3 * Math.sin(tau * 5 * time);
        phase += tau * frequency / rate;
        const transition = Math.min(1, Math.max(0, progress * 1.8));
        const first = formants[0][0] + (formants[1][0] - formants[0][0]) * transition;
        const second = formants[0][1] + (formants[1][1] - formants[0][1]) * transition;
        let value = 0;
        for (let harmonic = 1; harmonic <= 18; harmonic++) {
            const hz = harmonic * frequency;
            const resonances = 0.3 + 2.8 * Math.exp(-(((hz - first) / 170) ** 2)) +
                1.6 * Math.exp(-(((hz - second) / 260) ** 2));
            value += Math.sin(phase * harmonic) * resonances / harmonic;
        }
        const envelope = Math.min(1, (time - start) * 12, (end - time) * 8);
        return 0.15 * value * envelope;
    });
}

// Saved messages depend on these IDs and their audio remaining stable.
const presets = [
    {
        id: 'f1000001-4d55-4c8b-8c31-000000000001', name: 'קופה – צ׳ינג מטבעות',
        render: () => wave(2.4, time => {
            const drawer = time < 0.25 ? 0.18 * Math.sin(tau * (380 * time + 900 * time * time)) * Math.exp(-time * 13) : 0;
            return drawer + 0.42 * bell(time - 0.14, 1050, 3.2) +
                0.32 * bell(time - 0.37, 1580, 4) + 0.26 * bell(time - 0.61, 1900, 4);
        })
    },
    {
        id: 'f1000002-4d55-4c8b-8c31-000000000002', name: 'פעמוני זכוכית',
        render: () => wave(2.8, melody([[0, 660, 0.45], [0.34, 880, 0.38], [0.7, 1320, 0.33]], bell))
    },
    {
        id: 'f1000003-4d55-4c8b-8c31-000000000003', name: 'הזמנה חגיגית',
        render: () => wave(2.5, melody([[0, 392, 0.52], [0.24, 523.25, 0.46], [0.48, 659.25, 0.42],
            [0.78, 783.99, 0.38], [1.12, 1046.5, 0.34]], pluck))
    },
    {
        id: 'f1000004-4d55-4c8b-8c31-000000000004', name: 'בועות קצביות',
        render: () => wave(2.2, melody([[0, 330, 0.55], [0.18, 494, 0.42], [0.42, 392, 0.5],
            [0.68, 587, 0.4], [0.95, 784, 0.35]], pluck))
    },
    {
        id: 'f1000005-4d55-4c8b-8c31-000000000005', name: 'גונג רך',
        render: () => wave(3.2, time => 0.65 * bell(time, 196, 1.2) + 0.2 * bell(time, 295, 1.6))
    },
    {
        id: 'f1000006-4d55-4c8b-8c31-000000000006', name: 'קול סינתטי – או אה',
        render: () => vocal(2.4, [[0.08, 1.05, 165, 190], [1.14, 2.18, 200, 175]], [[360, 850], [750, 1250]])
    },
    {
        id: 'f1000007-4d55-4c8b-8c31-000000000007', name: 'קול סינתטי – אה איי',
        render: () => vocal(2.0, [[0.08, 0.82, 220, 245], [0.96, 1.8, 260, 290]], [[700, 1250], [300, 2250]])
    },
    {
        id: 'f1000008-4d55-4c8b-8c31-000000000008', name: 'מרימבה עולה',
        render: () => wave(2.4, melody([[0, 261.63, 0.6], [0.27, 329.63, 0.48],
            [0.54, 392, 0.48], [0.81, 523.25, 0.45], [1.12, 659.25, 0.4]], pluck))
    }
];

module.exports = presets;
