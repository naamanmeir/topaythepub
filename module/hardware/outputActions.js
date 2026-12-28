const pins = new Set([4, 5, 6, 7, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33]);

function normalizeOutput(step) {
    if (!step || typeof step !== 'object' || Array.isArray(step) ||
        (step.name !== undefined && (typeof step.name !== 'string' || step.name.length > 80))) {
        throw new Error('invalid-output');
    }
    const type = step.type === undefined ? 'digital-output' : step.type;
    if (['analog-rgb', 'addressable-rgb'].includes(type) && step.mode === 'set') {
        const checked = normalizeOutput({ ...step, mode: undefined, duration: 1000, repeats: 1, pause: 0, fade: 0 });
        const { duration, repeats, pause, fade, ...output } = checked;
        return { ...output, mode: 'set' };
    }
    const name = step.name?.trim();
    const prefix = { ...(name ? { name } : {}), type };
    if (!pins.has(step.pin)) throw new Error('invalid-output');
    const singlePin = { ...prefix, pin: step.pin };
    if (type === 'rgb-release') return singlePin;
    if (type === 'relay' && ['on', 'off'].includes(step.mode)) {
        if (![0, 1].includes(step.activeLevel)) throw new Error('invalid-output');
        return { ...singlePin, activeLevel: step.activeLevel, mode: step.mode };
    }
    if (!['digital-output', 'analog-rgb', 'addressable-rgb', 'relay'].includes(type) ||
        (type === 'relay' && step.mode !== 'pulse') ||
        !Number.isInteger(step.duration) || step.duration < 100 || step.duration > 60000 ||
        !Number.isInteger(step.repeats) || step.repeats < 1 || step.repeats > 50 ||
        !Number.isInteger(step.pause) || step.pause < 0 || step.pause > 60000 ||
        step.duration * step.repeats + step.pause * (step.repeats - 1) > 300000) {
        throw new Error('invalid-output');
    }
    const timing = { duration: step.duration, repeats: step.repeats, pause: step.pause };
    if (type === 'digital-output' || type === 'relay') {
        if (![0, 1].includes(step.activeLevel)) throw new Error('invalid-output');
        return { ...singlePin, activeLevel: step.activeLevel,
            ...(type === 'relay' ? { mode: 'pulse' } : {}), ...timing };
    }
    if (typeof step.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(step.color) ||
        !Number.isInteger(step.fade) || step.fade < 0 || step.fade * 2 > step.duration) {
        throw new Error('invalid-output');
    }
    const color = step.color.toLowerCase();
    if (type === 'analog-rgb') {
        if (!pins.has(step.greenPin) || !pins.has(step.bluePin) ||
            new Set([step.pin, step.greenPin, step.bluePin]).size !== 3 ||
            ![0, 1].includes(step.activeLevel)) throw new Error('invalid-output');
        return { ...singlePin, greenPin: step.greenPin, bluePin: step.bluePin,
            activeLevel: step.activeLevel, color, fade: step.fade, ...timing };
    }
    if (!Number.isInteger(step.ledCount) || step.ledCount < 1 || step.ledCount > 120) {
        throw new Error('invalid-output');
    }
    return { ...singlePin, ledCount: step.ledCount, color, fade: step.fade, ...timing };
}

function outputTime(step) {
    return step.duration === undefined ? 0 : step.duration * step.repeats + step.pause * (step.repeats - 1);
}

function outputPins(step) {
    return step.type === 'analog-rgb' ? [step.pin, step.greenPin, step.bluePin] : [step.pin];
}

function outputCommand(step, id) {
    const output = normalizeOutput(step);
    const timing = [output.duration, output.repeats, output.pause];
    if (output.type === 'digital-output' || (output.type === 'relay' && output.mode === 'pulse')) {
        return { frame: ['P1', id, output.pin, output.activeLevel, ...timing].join(':'), duration: outputTime(output) };
    }
    if (output.type === 'relay') {
        return { frame: ['L1', id, output.pin, output.activeLevel, Number(output.mode === 'on')].join(':'), duration: 0 };
    }
    if (output.type === 'rgb-release') {
        return { frame: ['X1', id, output.pin].join(':'), duration: 0 };
    }
    const color = [1, 3, 5].map(index => parseInt(output.color.slice(index, index + 2), 16));
    if (output.mode === 'set') {
        const params = output.type === 'analog-rgb' ?
            ['C1', id, output.pin, output.greenPin, output.bluePin, output.activeLevel, ...color] :
            ['W1', id, output.pin, output.ledCount, ...color];
        return { frame: params.join(':'), duration: 0 };
    }
    const params = output.type === 'analog-rgb' ?
        ['R1', id, output.pin, output.greenPin, output.bluePin, output.activeLevel, ...color] :
        ['N1', id, output.pin, output.ledCount, ...color];
    return { frame: [...params, ...timing, output.fade].join(':'), duration: outputTime(output) };
}

module.exports = { normalizeOutput, outputTime, outputPins, outputCommand };
