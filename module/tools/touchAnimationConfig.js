// Settings of the header animations; the engine is public/js/touch-forest.js.
const styles = ['flowers', 'tree', 'butterflies', 'petals', 'fireflies', 'hearts', 'stars', 'confetti', 'bubbles',
    'fireworks', 'rainbow', 'snow', 'leaves', 'mushrooms', 'pines', 'bees', 'ladybugs', 'dandelion', 'balloons',
    'bear', 'sunshine', 'birds', 'spiral'];
const between = (min, max) => value => typeof value === 'number' && value >= min && value <= max;
const list = value => Array.isArray(value) && new Set(value).size === value.length &&
    value.every(style => styles.includes(style));
const oneOf = (...options) => value => options.includes(value);
const checks = {
    dragMode: oneOf('trail', 'follow', 'off'),
    dragMotion: oneOf('stay', 'fling', 'fall', 'rise'),
    dragStyle: oneOf('same', 'mix', ...styles),
    releaseAt: oneOf('finger', 'header', 'none'),
    dragGap: between(20, 200),
    dragSize: between(0.2, 1.5),
    dragLife: between(0.2, 4),
    dragScatter: between(0, 150),
    dragSpeed: between(0, 1),
    dragReach: between(0, 600),
    followCount: value => Number.isInteger(value) && value >= 1 && value <= 10,
    followLag: between(0, 1),
    off: value => list(value) && value.length < styles.length,
    // Saved by themes made before `off` replaced it; no longer read.
    styles: list,
    spread: value => ['near', 'medium', 'wide', 'page'].includes(value),
    fadeIn: between(0, 3),
    duration: between(1, 10),
    fadeOut: between(0, 5),
    pressTime: between(0.3, 5),
    spring: between(0, 1),
    springTime: between(0.3, 3)
};

function valid(settings) {
    return Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
        Object.entries(settings).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value));
}

module.exports = { valid, styles };
