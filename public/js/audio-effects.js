(function (scope) {
    'use strict';

    const rate = 16000;

    function processEffect(input, effect, semitones, amount, maxLength, speed) {
        if (!(input instanceof Float32Array) || !input.length) throw new Error('empty_selection');
        if (!Number.isFinite(semitones) || semitones < -12 || semitones > 12 ||
            !Number.isFinite(amount) || amount < 0 || amount > 1) throw new Error('invalid_effect');
        const ratio = effect === 'speed' && speed !== undefined ? speed : Math.pow(2, semitones / 12);
        if (!Number.isFinite(ratio) || ratio < 0.125 || ratio > 4) throw new Error('invalid_effect');
        const length = effect === 'speed' ? Math.max(1, Math.round(input.length / ratio)) : input.length;
        if (!Number.isSafeInteger(maxLength) || length > maxLength) throw new Error('audio_duration');
        const output = new Float32Array(length);
        const read = position => {
            position = Math.max(0, Math.min(input.length - 1, position));
            const index = Math.floor(position);
            return input[index] + (input[Math.min(index + 1, input.length - 1)] - input[index]) * (position - index);
        };
        if (effect === 'speed') {
            for (let i = 0; i < length; i++) output[i] = read(i * ratio);
        } else if (effect === 'pitch' || effect === 'pitch-soft') {
            if (input.length < rate / 10) throw new Error('selection_too_short');
            const grain = effect === 'pitch' ? 1024 : 2048;
            const hop = grain / 4;
            const weights = new Float32Array(length);
            const window = Float32Array.from({ length: grain }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / grain));
            for (let center = -grain / 2; center < length + grain / 2; center += hop) {
                const from = Math.max(0, center - grain / 2);
                const to = Math.min(length, center + grain / 2);
                for (let i = from; i < to; i++) {
                    const weight = window[i - center + grain / 2];
                    output[i] += read(center + (i - center) * ratio) * weight;
                    weights[i] += weight;
                }
            }
            for (let i = 0; i < length; i++) output[i] /= weights[i];
        } else if (effect === 'reverse') {
            for (let i = 0; i < length; i++) output[i] = input[length - 1 - i];
        } else if (effect === 'loop' || effect === 'random' || effect === 'stutter') {
            const seconds = effect === 'stutter' ? 0.025 + amount * 0.12 : 0.1 + amount * 0.9;
            const chunk = Math.min(length, Math.max(1, Math.round(seconds * rate)));
            let offset = 0;
            let previousOffset = 0;
            for (let i = 0; i < length; i++) {
                const within = i % chunk;
                if (!within && effect === 'random') {
                    previousOffset = offset;
                    offset = Math.floor(Math.random() * (length - chunk + 1));
                }
                const position = offset + within;
                let value = input[position];
                const edge = Math.min(Math.floor(chunk / 4), 80);
                if (i >= chunk && edge && within < edge) {
                    value = input[previousOffset + chunk - edge + within] * (1 - within / edge) + value * (within / edge);
                }
                output[i] = value;
            }
        } else if (effect === 'delay' || effect === 'send-delay') {
            const delay = Math.round(rate * (0.12 + amount * 0.48));
            const feedback = new Float32Array(delay);
            for (let i = 0; i < length; i++) {
                const slot = i % delay;
                const echo = feedback[slot];
                feedback[slot] = input[i] + echo * 0.45;
                output[i] = effect === 'send-delay' ? echo * 0.7 : input[i] * 0.75 + echo * 0.4;
            }
        } else if (effect === 'reverb') {
            const lines = [479, 593, 659, 701].map(size => new Float32Array(size));
            for (let i = 0; i < length; i++) {
                let wet = 0;
                for (const line of lines) {
                    const slot = i % line.length;
                    const echo = line[slot];
                    line[slot] = input[i] + echo * (0.45 + amount * 0.35);
                    wet += echo * 0.25;
                }
                output[i] = input[i] * (1 - amount * 0.5) + wet * amount * 0.5;
            }
        } else if (effect === 'double') {
            for (let i = 0; i < length; i++) {
                const offset = rate * (0.018 + amount * 0.025) + 32 * Math.sin(i * 2 * Math.PI * 0.7 / rate);
                output[i] = input[i] * 0.65 + (i >= offset ? read(i - offset) * 0.35 : 0);
            }
        } else if (effect === 'robot') {
            const frequency = 25 + amount * 125;
            for (let i = 0; i < length; i++) output[i] = input[i] * Math.sin(i * 2 * Math.PI * frequency / rate);
        } else if (effect === 'distort') {
            const gain = 1 + amount * 15;
            const normalizer = Math.tanh(gain);
            for (let i = 0; i < length; i++) output[i] = Math.tanh(input[i] * gain) / normalizer;
        } else if (effect === 'tremolo') {
            const frequency = 2 + amount * 18;
            for (let i = 0; i < length; i++) output[i] = input[i] * (0.5 + 0.5 * Math.sin(i * 2 * Math.PI * frequency / rate));
        } else if (effect === 'lowpass') {
            const coefficient = 0.02 + (1 - amount) * 0.78;
            let filtered = input[0];
            for (let i = 0; i < length; i++) {
                filtered += coefficient * (input[i] - filtered);
                output[i] = filtered;
            }
        } else if (effect === 'bitcrush') {
            const levels = Math.pow(2, Math.round(14 - amount * 12));
            const hold = 1 + Math.round(amount * 15);
            for (let i = 0; i < length; i++) output[i] = Math.round(input[i - i % hold] * levels) / levels;
        } else {
            throw new Error('invalid_effect');
        }
        const edge = Math.min(Math.floor(length / 2), 160);
        for (let i = 0; i < length; i++) {
            const mix = edge ? Math.min(1, i / edge, (length - 1 - i) / edge) : 1;
            const original = read(length === input.length ? i : i * (input.length - 1) / Math.max(1, length - 1));
            output[i] = Math.max(-1, Math.min(1, original * (1 - mix) + output[i] * mix));
        }
        return output;
    }

    function processRack(input, effects, mode, maxLength) {
        if (!Array.isArray(effects) || !effects.length || !['serial', 'parallel', 'hybrid'].includes(mode)) throw new Error('invalid_effect');
        const mix = (dry, wet, amount) => {
            const length = amount === 1 ? wet.length : amount === 0 ? dry.length : Math.max(dry.length, wet.length);
            if (length > maxLength) throw new Error('audio_duration');
            const output = new Float32Array(length);
            for (let i = 0; i < length; i++) {
                output[i] = (i < dry.length ? dry[i] : 0) * (1 - amount) + (i < wet.length ? wet[i] : 0) * amount;
            }
            return output;
        };
        const render = (dry, effect) => {
            if (!Number.isFinite(effect.mix) || effect.mix < 0 || effect.mix > 1) throw new Error('invalid_effect');
            if (effect.mix === 0) return dry;
            const wet = processEffect(dry, effect.effect, effect.semitones, effect.amount, maxLength, effect.speed);
            return mix(dry, wet, effect.mix);
        };
        if (mode === 'serial') return effects.reduce(render, input);
        if (mode === 'hybrid' && effects.some(effect => effect.branch !== 'a' && effect.branch !== 'b')) throw new Error('invalid_effect');
        const branches = mode === 'parallel' ? effects.map(effect => render(input, effect)) :
            ['a', 'b'].map(branch => effects.filter(effect => effect.branch === branch))
                .filter(branch => branch.length).map(branch => branch.reduce(render, input));
        const length = Math.max(...branches.map(branch => branch.length));
        if (length > maxLength) throw new Error('audio_duration');
        const output = new Float32Array(length);
        for (const branch of branches) {
            for (let i = 0; i < branch.length; i++) output[i] += branch[i] / branches.length;
        }
        return output;
    }

    function processRegions(input, regions, effects, mode, maxLength) {
        if (!(input instanceof Float32Array) || !input.length || !Array.isArray(regions) || !regions.length ||
            !Number.isSafeInteger(maxLength) || input.length > maxLength) throw new Error('invalid_selection');
        const chunks = [];
        const mapping = [];
        let position = 0;
        let outputLength = 0;
        for (const region of regions) {
            const { start, end } = region;
            if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
                start < position || end <= start || end > input.length) throw new Error('invalid_selection');
            const before = input.subarray(position, start);
            outputLength += before.length;
            if (outputLength >= maxLength) throw new Error('audio_duration');
            chunks.push(before);
            const rendered = processRack(input.slice(start, end), effects, mode,
                maxLength - outputLength);
            const outputStart = outputLength;
            outputLength += rendered.length;
            chunks.push(rendered);
            mapping.push({ start, end, outputStart, outputEnd: outputLength });
            position = end;
        }
        outputLength += input.length - position;
        if (outputLength > maxLength) throw new Error('audio_duration');
        chunks.push(input.subarray(position));
        const output = new Float32Array(outputLength);
        let offset = 0;
        for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
        return { samples: output, mapping };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { processEffect, processRack, processRegions, rate };
    } else {
        scope.onmessage = event => {
            try {
                const { samples, effect, semitones, amount, maxLength, speed, effects, regions, mode } = event.data;
                if (effects) {
                    const result = processRegions(new Float32Array(samples), regions, effects, mode, maxLength);
                    scope.postMessage({ samples: result.samples.buffer, mapping: result.mapping }, [result.samples.buffer]);
                } else {
                    const result = processEffect(new Float32Array(samples), effect, semitones, amount, maxLength, speed);
                    scope.postMessage({ samples: result.buffer }, [result.buffer]);
                }
            } catch (error) {
                scope.postMessage({ error: error.message });
            }
        };
    }
}(typeof self === 'undefined' ? globalThis : self));
