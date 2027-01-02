// The header title is a push button; releasing it plays one of several gentle growing animations.
(function () {
    'use strict';

    // `off` lists the animations switched off, so that new ones are on by default.
    // pressTime is the hold that gives full strength; springTime is how long the bounce takes to settle.
    const defaults = { off: [], spread: 'near', fadeIn: 0.4, duration: 2.5, fadeOut: 1,
        pressTime: 1.2, spring: 0.6, springTime: 1.2,
        // How strongly a standing animation leans after the moving ones.
        react: 1,
        // The reaction to a finger moving after it pressed the button.
        dragMode: 'trail', dragMotion: 'stay', dragStyle: 'same', releaseAt: 'finger', dragGap: 60, dragSize: 0.55,
        dragLife: 0.6, dragScatter: 0, dragSpeed: 0, dragReach: 200, followCount: 5, followLag: 0.5,
        // Fingers added while the button is held; each one that joins makes the releases bigger.
        maxFingers: 5, multiStyle: 'different', multiBoost: 0.4,
        // A message for whoever keeps several fingers down for a long time.
        ...window.touchNag?.defaults };
    // Where a trail copy has moved, t seconds after it appeared; vx and vy are the finger's direction.
    const motions = {
        stay: () => null,
        fling: (vx, vy) => t => {
            const reach = 140 * (1 - Math.exp(-t / 0.4));
            return [vx * reach, vy * reach];
        },
        fall: vx => t => [vx * 40 * t, 130 * t * t - 30 * t],
        rise: () => {
            const sway = random(0, 6);
            return t => [Math.sin(t * 3 + sway) * 14, -90 * t];
        }
    };
    // How many extra places the animation appears in, and how far from the header.
    const spreads = { near: [0, 0], medium: [2, 110], wide: [4, 230], page: [9, 0] };
    // When each extra place starts, chosen at random for every release.
    const rhythms = {
        ripple: (index, distance) => Math.min(900, distance * 2) + random(0, 200),
        cascade: index => index * random(140, 220),
        together: () => random(0, 120),
        scatter: () => random(100, 1200)
    };
    const greens = ['#4f9d5d', '#77b255', '#2f7d4f'];
    const colors = ['#f4a6c0', '#f7907a', '#ffd66b', '#c9a7eb'];
    const items = [];
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let canvas;
    let context;
    let frame = 0;
    let drawnAt = 0;
    // The fingers of the current gesture, by pointer id.
    const fingers = new Map();
    let nagTimer = 0;
    let naggedAt = -Infinity;

    const random = (min, max) => min + Math.random() * (max - min);
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const ease = value => 1 - (1 - Math.max(0, Math.min(1, value))) ** 3;
    const times = (count, make) => Array.from({ length: count }, (_, index) => make(index));

    function oval(x, y, long, wide, angle, color) {
        context.fillStyle = color;
        context.beginPath();
        context.ellipse(x, y, long, wide, angle, 0, Math.PI * 2);
        context.fill();
    }

    function flower(x, y, size, color, open) {
        if (open <= 0) return;
        for (let i = 0; i < 5; i++) {
            const angle = i * Math.PI * 0.4 + open * 0.8;
            const reach = size * 0.75 * open;
            oval(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, size * 0.75 * open, size * 0.5 * open,
                angle, color);
        }
        oval(x, y, size * 0.4 * open, size * 0.4 * open, 0, '#f2a93b');
    }

    function trace(points) {
        context.beginPath();
        points.forEach(([x, y], index) => context[index ? 'lineTo' : 'moveTo'](x, y));
    }

    function stroke(color, width, ...points) {
        context.strokeStyle = color;
        context.lineWidth = width;
        trace(points);
        context.stroke();
    }

    function shape(color, ...points) {
        context.fillStyle = color;
        trace(points);
        context.fill();
    }

    function ring(x, y, radius, from, to, color, width) {
        context.strokeStyle = color;
        context.lineWidth = width;
        context.beginPath();
        context.arc(x, y, radius, from, to);
        context.stroke();
    }

    function star(x, y, outer, inner, corners, turn, color) {
        shape(color, ...times(corners * 2, index => {
            const angle = turn + index * Math.PI / corners;
            const radius = index % 2 ? inner : outer;
            return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
        }));
    }

    function heart(x, y, size, color) {
        if (size <= 0) return;
        oval(x - size * 0.42, y - size * 0.25, size * 0.6, size * 0.6, 0, color);
        oval(x + size * 0.42, y - size * 0.25, size * 0.6, size * 0.6, 0, color);
        shape(color, [x - size, y], [x, y + size * 1.1], [x + size, y], [x, y - size * 0.3]);
    }

    function emoji(symbol, x, y, size, turn = 0) {
        if (size <= 1) return;
        context.save();
        context.translate(x, y);
        context.rotate(turn);
        context.font = `${size}px sans-serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = '#000';
        context.fillText(symbol, 0, 0);
        context.restore();
    }

    // Several emoji that each follow `path(one, seconds)`, which gives [x, y, turn].
    function swarm(symbols, count, size, path) {
        const group = times(count, index => ({ index, symbol: symbols[index % symbols.length], x: random(-85, 85),
            y: random(-15, 75), size: size * random(0.75, 1.3), delay: random(0, 700), phase: random(0, 6) }));
        return age => group.forEach(one => {
            const t = (age - one.delay) / 1000;
            if (t <= 0) return;
            const [x, y, turn] = path(one, t);
            emoji(one.symbol, x, y, one.size * ease(t / 0.5), turn);
        });
    }

    // Circles around the pressed point, each on its own ring.
    const orbit = (one, t) => {
        const angle = one.index * 2.1 + t * (1.6 - one.index % 3 * 0.35);
        const reach = (28 + one.index % 3 * 24) * ease(t / 0.9);
        return [Math.cos(angle) * reach, 22 + Math.sin(angle) * reach * 0.65, Math.sin(t * 3 + one.phase) * 0.3];
    };

    // Each animation makes its random shape once and returns a function that draws it at a given age.
    const animations = {
        flowers() {
            const stems = [-170, -125, -55, -10, 40, 140].map((degrees, index) => {
                const angle = (degrees + random(-12, 12)) * Math.PI / 180;
                const length = random(38, 68);
                const bend = index % 2 ? 0.7 : -0.7;
                return {
                    bend: [Math.cos(angle + bend) * length * 0.6, Math.sin(angle + bend) * length * 0.6],
                    end: [Math.cos(angle) * length, Math.sin(angle) * length],
                    delay: index * 110, color: pick(greens), petals: pick(colors), size: random(5, 7.5)
                };
            });
            const point = (stem, t) => [2 * (1 - t) * t * stem.bend[0] + t * t * stem.end[0],
                2 * (1 - t) * t * stem.bend[1] + t * t * stem.end[1]];
            return age => {
                for (const stem of stems) {
                    const grown = ease((age - stem.delay) / 1100);
                    if (!grown) continue;
                    context.strokeStyle = '#5c7f45';
                    context.lineWidth = 2;
                    context.beginPath();
                    context.moveTo(0, 0);
                    for (let step = 1; step <= 16; step++) context.lineTo(...point(stem, grown * step / 16));
                    context.stroke();
                    for (const [at, side] of [[0.35, 1], [0.65, -1]]) {
                        const unfold = ease((grown - at) * 4);
                        if (!unfold) continue;
                        const [x, y] = point(stem, at);
                        const angle = Math.atan2(stem.end[1], stem.end[0]) + side * 0.9;
                        oval(x + Math.cos(angle) * 6 * unfold, y + Math.sin(angle) * 6 * unfold,
                            7 * unfold, 3.2 * unfold, angle, stem.color);
                    }
                    flower(...point(stem, grown), stem.size, stem.petals, ease((age - stem.delay - 800) / 900));
                }
                flower(0, 0, 9, '#fff1f4', ease((age - 150) / 900));
            };
        },

        tree() {
            const crown = times(22, index => {
                const angle = index * 2.4;
                const distance = Math.sqrt(index / 22) * 30;
                return { x: Math.cos(angle) * distance * 1.25, y: -14 + Math.sin(angle) * distance * 0.8,
                    size: random(8, 13), color: pick(greens), delay: 600 + index * 40 };
            });
            const blooms = times(7, () => ({ x: random(-32, 32), y: random(-36, 4), color: pick(colors),
                delay: random(1500, 2100) }));
            return age => {
                const grown = ease(age / 900);
                context.strokeStyle = '#8a5a36';
                context.lineWidth = 6;
                context.beginPath();
                context.moveTo(0, 44);
                context.lineTo(0, 44 - 46 * grown);
                context.stroke();
                context.lineWidth = 3;
                const branch = ease((age - 450) / 700);
                for (const side of branch ? [-1, 1] : []) {
                    context.beginPath();
                    context.moveTo(0, 20);
                    context.quadraticCurveTo(side * 4 * branch, 4, side * 22 * branch, 20 - 24 * branch);
                    context.stroke();
                }
                for (const leaf of crown) {
                    const size = leaf.size * ease((age - leaf.delay) / 700);
                    if (size) oval(leaf.x, leaf.y, size, size, 0, leaf.color);
                }
                blooms.forEach(bloom => flower(bloom.x, bloom.y, 5, bloom.color, ease((age - bloom.delay) / 700)));
            };
        },

        butterflies() {
            const group = times(5, () => ({ angle: random(0, Math.PI * 2), speed: random(18, 40),
                phase: random(0, 6), color: pick(colors) }));
            return age => {
                const seconds = age / 1000;
                for (const one of group) {
                    const x = Math.cos(one.angle) * one.speed * seconds + Math.sin(seconds * 2 + one.phase) * 10;
                    const y = Math.sin(one.angle) * one.speed * seconds * 0.6 + Math.sin(seconds * 3 + one.phase) * 8;
                    const flap = 0.35 + 0.65 * Math.abs(Math.sin(age / 150 + one.phase));
                    for (const side of [-1, 1]) {
                        oval(x + side * 6 * flap, y - 3, 7 * flap, 6, side * -0.5, one.color);
                        oval(x + side * 4.5 * flap, y + 4, 5 * flap, 4, side * 0.5, one.color);
                    }
                    oval(x, y, 1.4, 7, 0, '#5b3b26');
                }
            };
        },

        petals() {
            const group = times(16, () => ({ vx: random(-45, 45), vy: random(-14, 20), turn: random(-2, 2),
                start: random(0, 6), size: random(5, 8), color: pick(colors) }));
            return age => {
                const seconds = age / 1000;
                const out = ease(age / 1800);
                for (const one of group) {
                    oval(one.vx * out * 1.4 + Math.sin(seconds * 2 + one.start) * 9,
                        one.vy * out + seconds * seconds * 5, one.size, one.size * 0.55,
                        one.start + one.turn * seconds, one.color);
                }
            };
        },

        fireflies() {
            const group = times(14, () => ({ x: random(-70, 70), y: random(-36, 60), phase: random(0, 6),
                speed: random(0.8, 1.8) }));
            return age => {
                const seconds = age / 1000;
                const out = ease(age / 1400);
                const alpha = context.globalAlpha;
                for (const one of group) {
                    const x = one.x * out + Math.sin(seconds * one.speed + one.phase) * 9;
                    const y = one.y * out + Math.cos(seconds * one.speed * 1.3 + one.phase) * 7;
                    const glow = 0.65 + 0.35 * Math.sin(seconds * 4 + one.phase);
                    context.globalAlpha = alpha * glow * 0.35;
                    oval(x, y, 9, 9, 0, '#d8e84a');
                    context.globalAlpha = alpha * glow;
                    oval(x, y, 3, 3, 0, '#f4c928');
                }
                context.globalAlpha = alpha;
            };
        },

        hearts() {
            const group = times(11, () => ({ x: random(-75, 75), y: random(-20, 70), size: random(5, 10),
                delay: random(0, 900), phase: random(0, 6), color: pick(['#f4708c', '#f4a6c0', '#e5484d']) }));
            return age => group.forEach(one => {
                const size = one.size * ease((age - one.delay) / 600) * (1 + 0.12 * Math.sin(age / 130 + one.phase));
                if (size <= 0) return;
                const x = one.x * ease(age / 1500) + Math.sin(age / 500 + one.phase) * 6;
                const y = one.y * ease(age / 1500);
                oval(x - size * 0.42, y - size * 0.25, size * 0.6, size * 0.6, 0, one.color);
                oval(x + size * 0.42, y - size * 0.25, size * 0.6, size * 0.6, 0, one.color);
                shape(one.color, [x - size, y], [x, y + size * 1.1], [x + size, y], [x, y - size * 0.3]);
            });
        },

        stars() {
            const group = times(13, () => ({ x: random(-90, 90), y: random(-35, 80), size: random(6, 12),
                delay: random(0, 1200), color: pick(['#f4c928', '#ffd66b', '#f2a93b']) }));
            return age => group.forEach(one => {
                const size = one.size * ease((age - one.delay) / 400) * (0.7 + 0.3 * Math.sin(age / 180 + one.x));
                if (size > 0) star(one.x, one.y, size, size * 0.3, 4, age / 900, one.color);
            });
        },

        confetti() {
            const group = times(34, () => ({ angle: random(0, Math.PI * 2), speed: random(30, 110),
                turn: random(-6, 6), color: pick([...colors, ...greens, '#6fc3ff']) }));
            return age => {
                const seconds = age / 1000;
                const out = ease(age / 900);
                for (const one of group) {
                    const x = Math.cos(one.angle) * one.speed * out;
                    const y = Math.sin(one.angle) * one.speed * out * 0.7 + seconds * seconds * 14;
                    const spin = one.turn * seconds;
                    const [dx, dy] = [Math.cos(spin) * 5, Math.sin(spin) * 5];
                    stroke(one.color, 3.5, [x - dx, y - dy], [x + dx, y + dy]);
                }
            };
        },

        bubbles() {
            const group = times(12, () => ({ x: random(-70, 70), y: random(-20, 80), size: random(5, 13),
                delay: random(0, 1200), phase: random(0, 6) }));
            return age => group.forEach(one => {
                const grown = ease((age - one.delay) / 800);
                if (!grown) return;
                const x = one.x * grown + Math.sin(age / 400 + one.phase) * 6;
                const y = one.y * grown - Math.max(0, age - one.delay) / 160;
                ring(x, y, one.size * grown, 0, Math.PI * 2, '#5aa9d6', 1.8);
                oval(x - one.size * 0.35 * grown, y - one.size * 0.35 * grown, 2 * grown, 1.4 * grown, -0.6, '#bfe6fb');
            });
        },

        fireworks() {
            const bursts = times(4, index => ({ x: index ? random(-80, 80) : 0, y: index ? random(-10, 75) : 10,
                delay: index * random(300, 480), color: pick(['#f7907a', '#ffb52e', '#c9a7eb', '#6fc3ff', '#77b255']) }));
            return age => bursts.forEach(burst => {
                const t = (age - burst.delay) / 1000;
                if (t <= 0 || t > 1.4) return;
                const out = ease(t / 0.8) * 44;
                for (let i = 0; i < 14; i++) {
                    const angle = i * Math.PI / 7;
                    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
                    const drop = t * t * 12;
                    stroke(burst.color, 2.5 * (1 - t / 1.5), [burst.x + dx * out * 0.55, burst.y + dy * out * 0.55 + drop],
                        [burst.x + dx * out, burst.y + dy * out + drop]);
                }
            });
        },

        rainbow() {
            const bands = ['#e5484d', '#ff9f43', '#ffd66b', '#77b255', '#4aa8d8', '#9b7ede'];
            return age => {
                const swept = ease(age / 1300);
                if (!swept) return;
                bands.forEach((color, index) => ring(0, 68, 80 - index * 6, Math.PI, Math.PI * (1 + swept), color, 6));
                const puff = ease((age - 900) / 600);
                for (const x of puff ? [-65, 65] : []) {
                    for (const [dx, dy, r] of [[-10, 0, 10], [2, -6, 13], [13, 1, 9]]) {
                        oval(x + dx, 68 + dy, r * puff, r * puff, 0, '#dcecf7');
                    }
                }
            };
        },

        snow() {
            const group = times(20, () => ({ x: random(-100, 100), y: random(-40, 40), size: random(3, 6),
                delay: random(0, 1400), phase: random(0, 6) }));
            return age => group.forEach(one => {
                const t = (age - one.delay) / 1000;
                if (t <= 0) return;
                const x = one.x + Math.sin(t * 2 + one.phase) * 9;
                const y = one.y + t * 26;
                for (let i = 0; i < 3; i++) {
                    const angle = i * Math.PI / 3 + t;
                    const [dx, dy] = [Math.cos(angle) * one.size, Math.sin(angle) * one.size];
                    stroke('#7fb8dc', 1.4, [x - dx, y - dy], [x + dx, y + dy]);
                }
            });
        },

        leaves() {
            const group = times(12, () => ({ x: random(-90, 90), y: random(-35, 20), size: random(7, 11),
                delay: random(0, 1200), phase: random(0, 6), color: pick(['#e07a2f', '#c9522c', '#e9b44c', '#8aab3c']) }));
            return age => group.forEach(one => {
                const t = (age - one.delay) / 1000;
                if (t <= 0) return;
                const x = one.x + Math.sin(t * 2.4 + one.phase) * 18;
                const y = one.y + t * 30;
                const angle = Math.sin(t * 2.4 + one.phase + 1.5) + one.phase;
                const [dx, dy] = [Math.cos(angle) * one.size * 1.4, Math.sin(angle) * one.size * 1.4];
                oval(x, y, one.size, one.size * 0.55, angle, one.color);
                stroke('#7a4a26', 1.2, [x - dx, y - dy], [x + dx * 0.6, y + dy * 0.6]);
            });
        },

        mushrooms() {
            const group = [-58, -28, 4, 34, 62].map(x => ({ x: x + random(-7, 7), height: random(14, 34),
                cap: random(10, 18), delay: random(0, 900), color: pick(['#d9483b', '#e0762f', '#b8578f']) }));
            return age => {
                for (const one of group) {
                    const grown = ease((age - one.delay) / 900);
                    if (!grown) continue;
                    const top = 60 - one.height * grown;
                    stroke('#eddcc0', 6, [one.x, 60], [one.x, top]);
                    context.fillStyle = one.color;
                    context.beginPath();
                    context.ellipse(one.x, top, one.cap * grown, one.cap * 0.8 * grown, 0, Math.PI, Math.PI * 2);
                    context.fill();
                    for (const [dx, dy] of [[-0.45, -0.25], [0.1, -0.55], [0.5, -0.2]]) {
                        oval(one.x + dx * one.cap * grown, top + dy * one.cap * grown, 2 * grown, 2 * grown, 0, '#fff6ea');
                    }
                }
                stroke('#77b255', 4, [-75 * ease(age / 600), 62], [75 * ease(age / 600), 62]);
            };
        },

        pines() {
            const group = [-66, -38, -8, 24, 52, 70].map((x, index) => ({ x: x + random(-6, 6),
                height: random(30, 62), delay: index * 130, color: pick(greens) }));
            return age => group.forEach(one => {
                const height = one.height * ease((age - one.delay) / 1000);
                if (!height) return;
                stroke('#8a5a36', 4, [one.x, 66], [one.x, 66 - height * 0.25]);
                for (let tier = 0; tier < 3; tier++) {
                    const base = 66 - height * (0.18 + tier * 0.23);
                    const wide = height * (0.32 - tier * 0.07);
                    shape(one.color, [one.x - wide, base], [one.x + wide, base], [one.x, base - height * 0.38]);
                }
            });
        },

        bees() {
            const group = times(5, () => ({ rx: random(30, 85), ry: random(14, 40), speed: random(1.4, 2.8),
                phase: random(0, 6), y: random(0, 35) }));
            return age => group.forEach(one => {
                const at = time => {
                    const turn = time / 1000 * one.speed + one.phase;
                    const out = ease(time / 900);
                    return [Math.cos(turn) * one.rx * out, (one.y + Math.sin(turn * 2) * one.ry) * out];
                };
                for (let i = 1; i <= 7; i++) oval(...at(Math.max(0, age - i * 80)), 1.2, 1.2, 0, '#c9a24a');
                const [x, y] = at(age);
                const flap = 2 + 4 * Math.abs(Math.sin(age / 45));
                oval(x - 3, y - 6, 3.5, flap, -0.5, '#d6efff');
                oval(x + 3, y - 6, 3.5, flap, 0.5, '#d6efff');
                oval(x, y, 8, 5.5, 0, '#ffc928');
                stroke('#3a2a17', 2.2, [x - 2, y - 4], [x - 2, y + 4]);
                stroke('#3a2a17', 2.2, [x + 3, y - 4], [x + 3, y + 4]);
            });
        },

        ladybugs() {
            const group = times(6, index => ({ angle: index * Math.PI / 3 + random(-0.4, 0.4), reach: random(40, 90),
                delay: random(0, 500) }));
            return age => group.forEach(one => {
                const out = ease((age - one.delay) / 2200);
                if (!out) return;
                const angle = one.angle + Math.sin(age / 300 + one.reach) * 0.18;
                const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
                const x = ux * one.reach * out;
                const y = uy * one.reach * out * 0.7;
                oval(x + ux * 7, y + uy * 7, 4, 4, 0, '#2b2222');
                oval(x, y, 8, 7, angle, '#e0392e');
                stroke('#2b2222', 1.2, [x - ux * 8, y - uy * 8], [x + ux * 6, y + uy * 6]);
                for (const side of [-1, 1]) oval(x - uy * side * 3.5, y + ux * side * 3.5, 1.8, 1.8, 0, '#2b2222');
            });
        },

        dandelion() {
            const seeds = times(18, index => ({ angle: index * Math.PI / 9, leave: random(900, 2000),
                vx: random(-14, 44), vy: random(-6, 30), phase: random(0, 6) }));
            return age => {
                const grown = ease(age / 800);
                stroke('#6d8f4a', 2.5, [0, 62], [0, 62 - 46 * grown]);
                const head = ease((age - 500) / 600);
                if (!head) return;
                for (const seed of seeds) {
                    const t = Math.max(0, age - seed.leave) / 1000;
                    const x = Math.cos(seed.angle) * 20 * head + seed.vx * t + Math.sin(t * 3 + seed.phase) * 4 * t;
                    const y = 16 + Math.sin(seed.angle) * 20 * head + seed.vy * t;
                    stroke('#b7b19c', 1, [x - Math.cos(seed.angle) * 9 * head, y - Math.sin(seed.angle) * 9 * head], [x, y]);
                    for (const spread of [-0.7, 0, 0.7]) {
                        stroke('#d5cfb9', 1.2, [x, y],
                            [x + Math.cos(seed.angle + spread) * 5, y + Math.sin(seed.angle + spread) * 5]);
                    }
                }
                oval(0, 16, 4 * head, 4 * head, 0, '#b98b3e');
            };
        },

        balloons() {
            const group = [-55, -20, 18, 52].map(x => ({ x: x + random(-9, 9), y: random(5, 40), delay: random(0, 700),
                phase: random(0, 6), color: pick(['#f7907a', '#ffd66b', '#c9a7eb', '#6fc3ff', '#77b255']) }));
            return age => group.forEach(one => {
                const grown = ease((age - one.delay) / 900);
                if (!grown) return;
                const x = one.x * grown + Math.sin(age / 600 + one.phase) * 7;
                const y = one.y + Math.cos(age / 500 + one.phase) * 5 - age / 250;
                context.strokeStyle = '#8f877a';
                context.lineWidth = 1;
                context.beginPath();
                context.moveTo(x, y + 14 * grown);
                context.quadraticCurveTo(x + Math.sin(age / 300 + one.phase) * 10, y + 28 * grown, x, y + 42 * grown);
                context.stroke();
                oval(x, y, 11 * grown, 14 * grown, 0, one.color);
                shape(one.color, [x, y + 13 * grown], [x - 3, y + 18 * grown], [x + 3, y + 18 * grown]);
                oval(x - 4 * grown, y - 5 * grown, 2.5 * grown, 4 * grown, 0.5, '#fff7f0');
            });
        },

        bear() {
            const side = pick([-1, 1]);
            return age => {
                const size = ease(age / 700) * (1 + 0.04 * Math.sin(age / 220));
                if (!size) return;
                const y = 34;
                const part = (x, dy, rx, ry, color) => oval(x * size, y + dy * size, rx * size, ry * size, 0, color);
                for (const ear of [-1, 1]) {
                    part(ear * 21, -21, 10, 10, '#8a5a36');
                    part(ear * 21, -21, 5, 5, '#d9a77a');
                }
                part(0, 0, 29, 26, '#8a5a36');
                part(0, 9, 14, 11, '#e8c9a3');
                const blink = age % 1600 > 1450 ? 0.6 : 3.2;
                part(-10, -6, 3.2, blink, '#2c1b10');
                part(10, -6, 3.2, blink, '#2c1b10');
                part(0, 4, 5, 3.5, '#2c1b10');
                stroke('#2c1b10', 1.4, [-5 * size, y + 12 * size], [0, y + 15 * size], [5 * size, y + 12 * size]);
                const wave = ease((age - 600) / 400);
                part(side * (32 + Math.sin(age / 140) * 5), 4 - 14 * wave, 8 * wave, 9 * wave, '#8a5a36');
                flower(-side * 34 * size, y + 14 * size, 7, pick(colors.slice(0, 1)), ease((age - 900) / 600));
            };
        },

        sunshine() {
            return age => {
                const size = ease(age / 900);
                if (!size) return;
                for (let i = 0; i < 14; i++) {
                    const angle = i * Math.PI / 7 + age / 2500;
                    const long = (i % 2 ? 48 : 62) * ease((age - i * 45) / 800);
                    if (long > 30) {
                        stroke('#ffc533', 4, [Math.cos(angle) * 30, 18 + Math.sin(angle) * 30],
                            [Math.cos(angle) * long, 18 + Math.sin(angle) * long]);
                    }
                }
                oval(0, 18, 24 * size, 24 * size, 0, '#ffd23f');
                for (const x of [-8, 8]) oval(x * size, 18 - 5 * size, 2.5 * size, 3 * size, 0, '#6b4a12');
                ring(0, 18 + 2 * size, 11 * size, 0.25, Math.PI - 0.25, '#6b4a12', 2);
            };
        },

        birds() {
            const way = pick([-1, 1]);
            const group = times(7, index => ({ back: Math.ceil(index / 2) * 20, row: (index % 2 ? 1 : -1) *
                Math.ceil(index / 2) * 11, phase: random(0, 2) }));
            return age => group.forEach(one => {
                const x = way * (age / 22 - 70 - one.back);
                const y = 24 + one.row + Math.sin(age / 500) * 10;
                const lift = Math.sin(age / 130 + one.phase) * 6;
                stroke('#4a5a6a', 2.5, [x - 10, y - lift], [x - 4, y - 2 - lift / 3], [x, y],
                    [x + 4, y - 2 - lift / 3], [x + 10, y - lift]);
            });
        },

        beers() {
            return age => {
                const size = ease(age / 600);
                if (!size) return;
                // Two mugs swing in, knock together and swing back.
                const clink = Math.max(0, Math.sin(age / 260));
                for (const side of [-1, 1]) {
                    context.save();
                    context.translate(side * (26 - 13 * clink) * size, 26);
                    context.rotate(-side * 0.35 * clink);
                    context.scale(size, size);
                    ring(side * 12, 0, 8, side > 0 ? -1.4 : 1.7, side > 0 ? 1.4 : 4.5, '#b9d6e2', 4);
                    shape('#f4ac1c', [-12, -14], [12, -14], [10, 18], [-10, 18]);
                    stroke('#ffd66b', 3, [-4, -6], [-3, 12]);
                    for (const [x, y, r] of [[-10, -16, 7], [0, -19, 9], [10, -16, 7]]) oval(x, y, r, r, 0, '#fffaf0');
                    context.restore();
                }
                if (clink > 0.85) {
                    for (const x of [-14, 0, 14]) stroke('#ffc533', 2.5, [x * 0.6, -2], [x, -14]);
                }
            };
        },

        music() {
            const notes = times(7, index => ({ x: random(-55, 55), drift: random(8, 20), speed: random(28, 48),
                delay: index * 180, color: pick([...colors, ...greens]), pair: index % 2 }));
            return age => notes.forEach(note => {
                const time = age - note.delay;
                if (time <= 0) return;
                const x = note.x + Math.sin(time / 320) * note.drift;
                const y = 40 - time * note.speed / 1000;
                const grown = ease(time / 500);
                oval(x, y, 6 * grown, 4.5 * grown, -0.4, note.color);
                stroke(note.color, 2, [x + 5 * grown, y], [x + 5 * grown, y - 20 * grown]);
                if (!note.pair) {
                    stroke(note.color, 2, [x + 5 * grown, y - 20 * grown], [x + 12 * grown, y - 12 * grown]);
                    return;
                }
                oval(x + 16 * grown, y - 3 * grown, 6 * grown, 4.5 * grown, -0.4, note.color);
                stroke(note.color, 2, [x + 21 * grown, y - 3 * grown], [x + 21 * grown, y - 23 * grown]);
                stroke(note.color, 4, [x + 5 * grown, y - 20 * grown], [x + 21 * grown, y - 23 * grown]);
            });
        },

        campfire() {
            const sparks = times(9, () => ({ x: random(-16, 16), delay: random(0, 1200), speed: random(30, 60),
                phase: random(0, 6) }));
            return age => {
                const size = ease(age / 700);
                if (!size) return;
                const flame = (width, height, color, phase) => {
                    const tip = height * (1 + 0.14 * Math.sin(age / 90 + phase));
                    shape(color, [-width * size, 30], [-width * 0.7 * size, 30 - tip * 0.45 * size],
                        [Math.sin(age / 130 + phase) * 4, 30 - tip * size], [width * 0.6 * size, 30 - tip * 0.5 * size],
                        [width * size, 30]);
                };
                flame(22, 52, '#f4511e', 0);
                flame(15, 36, '#ff9800', 2);
                flame(8, 22, '#ffd54a', 4);
                stroke('#8a5a33', 7, [-24 * size, 28], [24 * size, 40]);
                stroke('#a8672f', 7, [24 * size, 28], [-24 * size, 40]);
                for (const spark of sparks) {
                    const time = (age - spark.delay) % 1500;
                    if (age < spark.delay) continue;
                    oval(spark.x + Math.sin(time / 200 + spark.phase) * 5, 4 - time * spark.speed / 1000, 2, 2, 0,
                        '#ffb300');
                }
            };
        },

        rain() {
            const drops = times(16, () => ({ x: random(-42, 42), delay: random(0, 900), speed: random(90, 140) }));
            return age => {
                const size = ease(age / 600);
                if (!size) return;
                for (const drop of drops) {
                    if (age < drop.delay) continue;
                    const fall = ((age - drop.delay) * drop.speed / 1000) % 80;
                    stroke('#4aa3df', 2.5, [drop.x - fall * 0.15, 18 + fall], [drop.x - fall * 0.15 - 2, 27 + fall]);
                }
                for (const [x, y, r] of [[-24, 8, 14], [-6, -2, 20], [18, 2, 17], [32, 10, 11], [0, 12, 16]]) {
                    oval(x * size, y, r * size, r * size, 0, '#c4d6e4');
                }
            };
        },

        spiral() {
            const turn = pick([-1, 1]);
            const color = pick(colors);
            const point = i => {
                const angle = turn * i * 0.32;
                return [Math.cos(angle) * (4 + i * 1.5), 12 + Math.sin(angle) * (4 + i * 1.5) * 0.75];
            };
            return age => {
                const grown = Math.floor(ease(age / 1800) * 48);
                if (!grown) return;
                stroke('#5c7f45', 2, ...times(grown + 1, point));
                for (let i = 6; i <= grown; i += 6) {
                    const [x, y] = point(i);
                    if (i % 12) oval(x, y, 7, 3.5, turn * i * 0.32, greens[1]);
                    else flower(x, y, 6, color, ease((age - i * 20) / 900));
                }
            };
        },

        // Trees and nature.
        sakura() {
            const puffs = [[-34, -6], [-18, -24], [4, -30], [26, -20], [38, -2], [12, -8], [-12, -4], [-2, -18]]
                .map(([x, y], index) => ({ x, y, delay: 500 + index * 110,
                    color: pick(['#f8bbd0', '#f48fb1', '#fce4ec']), size: random(11, 16) }));
            const falling = times(14, () => ({ x: random(-48, 48), delay: random(1400, 3000), phase: random(0, 6) }));
            return age => {
                const grown = ease(age / 800);
                stroke('#6d4630', 7, [0, 62], [-3, 62 - 30 * grown], [2, 62 - 52 * grown]);
                const branch = ease((age - 400) / 600);
                if (branch) {
                    stroke('#6d4630', 3.5, [-2, 30], [-28 * branch, 30 - 30 * branch]);
                    stroke('#6d4630', 3.5, [1, 20], [30 * branch, 20 - 26 * branch]);
                }
                for (const puff of puffs) {
                    const size = puff.size * ease((age - puff.delay) / 600);
                    if (size) oval(puff.x, puff.y, size, size * 0.85, 0, puff.color);
                }
                for (const puff of puffs) flower(puff.x, puff.y, 4, '#fff', ease((age - puff.delay - 700) / 500));
                for (const petal of falling) {
                    const t = (age - petal.delay) / 1000;
                    if (t <= 0) continue;
                    oval(petal.x + Math.sin(t * 3 + petal.phase) * 12, -10 + t * 34, 4.5, 2.8, t * 3 + petal.phase, '#f48fb1');
                }
            };
        },

        grove() {
            const group = [-70, -38, -2, 34, 68].map((x, index) => ({ x: x + random(-6, 6), height: random(30, 56),
                delay: index * 160, kind: index % 3, color: pick(greens), phase: random(0, 6) }));
            return age => {
                const ground = ease(age / 500);
                oval(0, 66, 90 * ground, 7 * ground, 0, '#8fbf6a');
                for (const tree of group) {
                    const grown = ease((age - tree.delay) / 900);
                    if (!grown) continue;
                    const height = tree.height * grown;
                    const sway = Math.sin(age / 450 + tree.phase) * 2.5 * grown;
                    const top = 66 - height;
                    stroke('#8a5a36', 4.5, [tree.x, 66], [tree.x + sway / 2, top + height * 0.35]);
                    if (tree.kind === 0) {
                        oval(tree.x + sway, top, height * 0.36, height * 0.36, 0, tree.color);
                        for (const [dx, dy] of [[-0.14, -0.08], [0.16, 0.06], [-0.02, 0.18]]) {
                            oval(tree.x + sway + dx * height, top + dy * height, 2.6 * grown, 2.6 * grown, 0, '#e5484d');
                        }
                    } else if (tree.kind === 1) {
                        for (const [dx, dy, size] of [[-0.24, 0.1, 0.24], [0.24, 0.1, 0.24], [0, -0.1, 0.32]]) {
                            oval(tree.x + sway + dx * height, top + dy * height, size * height, size * height, 0, tree.color);
                        }
                    } else {
                        oval(tree.x + sway, top + height * 0.05, height * 0.22, height * 0.5, 0, tree.color);
                    }
                }
            };
        },

        palms() {
            return age => {
                const grown = ease(age / 1000);
                if (!grown) return;
                oval(0, 10, 20 * grown, 20 * grown, 0, '#ffcf4a');
                oval(0, 68, 88 * grown, 9 * grown, 0, '#f1d59a');
                for (const side of [-1, 1]) {
                    const x = side * (48 - 10 * grown) + Math.sin(age / 500 + side) * 3;
                    const y = 66 - 58 * grown;
                    context.strokeStyle = '#9a6a3f';
                    context.lineWidth = 6;
                    context.beginPath();
                    context.moveTo(side * 44, 66);
                    context.quadraticCurveTo(side * 54, 34, x, y);
                    context.stroke();
                    const open = ease((age - 600) / 800);
                    for (let leaf = 0; open && leaf < 6; leaf++) {
                        const angle = -Math.PI / 2 + (leaf - 2.5) * 0.85 + Math.sin(age / 300 + leaf) * 0.08;
                        oval(x + Math.cos(angle) * 17 * open, y + Math.sin(angle) * 12 * open + 6 * open,
                            19 * open, 5 * open, angle, greens[leaf % 3]);
                    }
                    for (const dx of [-4, 4]) oval(x + dx, y + 5, 4 * open, 4 * open, 0, '#7a4a26');
                }
            };
        },

        mountains() {
            return age => {
                const grown = ease(age / 900);
                if (!grown) return;
                const sun = ease((age - 500) / 1500);
                oval(0, 44 - 42 * sun, 15, 15, 0, '#ffb52e');
                for (const [x, height, wide, color] of [[-36, 58, 52, '#6b8f71'], [34, 70, 58, '#4f7a63']]) {
                    const peak = 66 - height * grown;
                    shape(color, [x - wide, 66], [x + wide, 66], [x, peak]);
                    shape('#f7fbff', [x - wide * 0.24, peak + height * grown * 0.24], [x - wide * 0.08, peak + height * grown * 0.18],
                        [x + wide * 0.05, peak + height * grown * 0.26], [x + wide * 0.24, peak + height * grown * 0.24], [x, peak]);
                }
                stroke('#77b255', 5, [-92 * grown, 67], [92 * grown, 67]);
                for (const [x, y] of [[-46, -8], [-30, -18], [44, -14]]) {
                    const fly = x + age / 120;
                    const lift = Math.sin(age / 130 + x) * 3;
                    stroke('#4a5a6a', 1.8, [fly - 6, y - lift], [fly, y], [fly + 6, y - lift]);
                }
            };
        },

        ocean() {
            const fish = times(4, index => ({ x: random(-60, 60), delay: index * 350, way: index % 2 ? 1 : -1,
                symbol: pick(['🐠', '🐟', '🐬', '🐡']) }));
            return age => {
                const grown = ease(age / 800);
                if (!grown) return;
                for (const one of fish) {
                    const t = ((age - one.delay) % 1600) / 1600;
                    if (age < one.delay) continue;
                    emoji(one.symbol, one.x + one.way * (t - 0.5) * 50, 40 - Math.sin(t * Math.PI) * 52, 19 * grown,
                        one.way * (t - 0.5) * 1.4);
                }
                ['#8fd3f4', '#4aa3df', '#2678b8'].forEach((color, row) => {
                    const wave = times(23, index => {
                        const x = (index - 11) * 9 * grown;
                        return [x, 34 + row * 11 + Math.sin(index * 0.8 + age / (260 + row * 60) + row * 2) * 5];
                    });
                    shape(color, ...wave, [99 * grown, 70], [-99 * grown, 70]);
                });
            };
        },

        aurora() {
            const sparks = times(16, () => ({ x: random(-90, 90), y: random(-34, 40), phase: random(0, 6) }));
            return age => {
                const grown = ease(age / 1200);
                if (!grown) return;
                const alpha = context.globalAlpha;
                ['#4ade80', '#38bdf8', '#a78bfa'].forEach((color, row) => {
                    context.globalAlpha = alpha * 0.38;
                    for (let i = -10; i <= 10; i++) {
                        const wave = Math.sin(i * 0.45 + age / 500 + row * 2);
                        stroke(color, 5, [i * 9 * grown, -20 + row * 16 + wave * 10],
                            [i * 9 * grown, 12 + row * 16 + wave * 16]);
                    }
                });
                for (const spark of sparks) {
                    context.globalAlpha = alpha * (0.5 + 0.5 * Math.sin(age / 220 + spark.phase));
                    star(spark.x * grown, spark.y, 4, 1.2, 4, 0, '#fff4b0');
                }
                context.globalAlpha = alpha;
            };
        },

        // Love and togetherness.
        heartTree() {
            const crown = times(26, index => {
                const angle = index * 2.4;
                const distance = Math.sqrt(index / 26) * 34;
                return { x: Math.cos(angle) * distance * 1.25, y: -10 + Math.sin(angle) * distance * 0.8,
                    size: random(5, 9), color: pick(['#e5484d', '#f4708c', '#f4a6c0', '#c2185b']), delay: 500 + index * 45 };
            });
            return age => {
                const grown = ease(age / 800);
                stroke('#8a5a36', 7, [0, 62], [0, 62 - 44 * grown]);
                for (const side of [-1, 1]) stroke('#8a5a36', 3, [0, 34], [side * 20 * grown, 34 - 24 * grown]);
                for (const leaf of crown) {
                    heart(leaf.x, leaf.y, leaf.size * ease((age - leaf.delay) / 500) * (1 + 0.1 * Math.sin(age / 150 + leaf.x)),
                        leaf.color);
                }
            };
        },

        lovebirds() {
            return age => {
                const near = ease(age / 1300);
                stroke('#8a5a36', 5, [-70 * ease(age / 500), 40], [70 * ease(age / 500), 40]);
                for (const side of [-1, 1]) {
                    const x = side * (70 - 52 * near);
                    const y = 28 - Math.abs(Math.sin(age / 180)) * 7 * (1 - near);
                    oval(x, y, 13, 11, 0, side < 0 ? '#5aa9d6' : '#f48fb1');
                    oval(x - side * 7, y - 9, 8, 8, 0, side < 0 ? '#5aa9d6' : '#f48fb1');
                    shape('#f7b32b', [x - side * 14, y - 11], [x - side * 21, y - 9], [x - side * 14, y - 6]);
                    oval(x - side * 9, y - 11, 1.6, near > 0.9 ? 0.5 : 1.8, 0, '#2c1b10');
                    oval(x + side * 5, y + 1, 7, 5, side * 0.5, side < 0 ? '#3f8fbf' : '#ec6f99');
                }
                const love = ease((age - 1200) / 600);
                heart(0, -8 - 10 * love, 13 * love * (1 + 0.12 * Math.sin(age / 130)), '#e5484d');
                for (const [x, delay] of [[-24, 1700], [22, 2100]]) {
                    const t = Math.max(0, age - delay) / 1000;
                    if (t) heart(x + Math.sin(t * 4) * 5, -12 - t * 18, 5, '#f4708c');
                }
            };
        },

        kisses() {
            return swarm(['💋', '😘', '💌', '💞', '💘'], 10, 22,
                (one, t) => [one.x * ease(t) + Math.sin(t * 3 + one.phase) * 7, one.y - t * 18, Math.sin(t * 2 + one.phase) * 0.35]);
        },

        friends() {
            const colorsOf = ['#e5484d', '#ff9f43', '#77b255', '#4aa8d8', '#9b7ede'];
            return age => {
                const people = colorsOf.map((color, index) => {
                    const grown = ease((age - index * 130) / 600);
                    // A wave that passes along the row, lifting one after another.
                    const hop = Math.max(0, Math.sin(age / 190 - index * 0.9)) * 11 * ease((age - 900) / 400);
                    return { x: (index - 2) * 34, y: 40 - hop, color, grown };
                });
                people.slice(1).forEach((person, index) => {
                    const other = people[index];
                    const joined = ease((age - 700 - index * 120) / 400);
                    if (joined) {
                        stroke(person.color, 3, [other.x + 5, other.y - 2],
                            [other.x + 5 + (person.x - other.x - 10) * joined, other.y - 2 + (person.y - other.y) * joined - 4]);
                    }
                });
                for (const { x, y, color, grown } of people) {
                    if (!grown) continue;
                    stroke(color, 4, [x - 7 * grown, y + 22 * grown], [x, y + 8 * grown], [x + 7 * grown, y + 22 * grown]);
                    shape(color, [x - 9 * grown, y + 10 * grown], [x + 9 * grown, y + 10 * grown], [x, y - 10 * grown]);
                    oval(x, y - 12 * grown, 8 * grown, 8 * grown, 0, '#ffd8b0');
                    for (const dx of [-3, 3]) oval(x + dx * grown, y - 14 * grown, 1.2 * grown, 1.4 * grown, 0, '#4a2a17');
                    ring(x, y - 11 * grown, 3.6 * grown, 0.3, Math.PI - 0.3, '#4a2a17', 1.2);
                }
                const love = ease((age - 1500) / 600);
                heart(0, -2 - 6 * love, 9 * love, '#e5484d');
            };
        },

        // Happy and disco.
        smileys() {
            const group = times(8, index => ({ x: random(-85, 85), size: random(9, 15), delay: index * 140,
                phase: random(0, 6), wink: index % 3 === 0 }));
            return age => group.forEach(one => {
                const t = (age - one.delay) / 1000;
                if (t <= 0) return;
                const size = one.size * ease(t / 0.4);
                const x = one.x * ease(t / 0.8);
                const y = 52 - Math.abs(Math.sin(t * 4 + one.phase)) * 55 * Math.exp(-t / 3);
                oval(x, y, size, size, 0, '#ffd23f');
                oval(x - size * 0.35, y - size * 0.22, size * 0.12, size * 0.2, 0, '#5b3b12');
                oval(x + size * 0.35, y - size * 0.22, size * 0.12, one.wink ? size * 0.04 : size * 0.2, 0, '#5b3b12');
                ring(x, y + size * 0.08, size * 0.55, 0.25, Math.PI - 0.25, '#5b3b12', Math.max(1, size * 0.14));
                for (const side of [-1, 1]) oval(x + side * size * 0.6, y + size * 0.2, size * 0.16, size * 0.1, 0, '#ff9f7a');
            });
        },

        party() {
            const ribbons = times(16, index => ({ side: index % 2 ? 1 : -1, angle: random(0.25, 1.35),
                speed: random(70, 130), delay: random(0, 500), phase: random(0, 6),
                color: pick(['#e5484d', '#ff9f43', '#ffd23f', '#4aa8d8', '#9b7ede', '#ec4899']) }));
            return age => {
                for (const side of [-1, 1]) emoji('🎉', side * 70, 56, 30 * ease(age / 400), side > 0 ? -Math.PI / 2 : 0);
                for (const one of ribbons) {
                    const t = Math.max(0, age - one.delay) / 1000;
                    if (!t) continue;
                    const out = ease(t / 1.1);
                    const x = one.side * (64 - Math.cos(one.angle) * one.speed * out);
                    const y = 50 - Math.sin(one.angle) * one.speed * out + t * t * 10;
                    stroke(one.color, 3, ...times(6, step => [x + Math.sin(step * 1.7 + one.phase + age / 120) * 4,
                        y + step * 3.4]));
                }
            };
        },

        discoball() {
            const tiles = ['#dfe7f5', '#aab8d0', '#f7f9ff', '#8c9ab5'];
            const spots = times(12, index => ({ angle: index * Math.PI / 6, reach: random(45, 95), phase: random(0, 6),
                color: pick(['#ff2e93', '#00e5ff', '#ffe600', '#7c4dff', '#00e676']) }));
            return age => {
                const grown = ease(age / 800);
                if (!grown) return;
                const alpha = context.globalAlpha;
                const y = -34 + 44 * grown;
                context.globalAlpha = alpha * 0.28;
                spots.forEach(spot => {
                    const angle = spot.angle + age / 1400;
                    shape(spot.color, [0, y], [Math.cos(angle - 0.09) * spot.reach, y + Math.sin(angle - 0.09) * spot.reach],
                        [Math.cos(angle + 0.09) * spot.reach, y + Math.sin(angle + 0.09) * spot.reach]);
                });
                context.globalAlpha = alpha;
                stroke('#6b7280', 2, [0, -44], [0, y - 20 * grown]);
                oval(0, y, 22 * grown, 22 * grown, 0, '#6b7794');
                for (let row = -3; row <= 3; row++) {
                    const wide = Math.sqrt(Math.max(0, 1 - (row / 3.6) ** 2)) * 20;
                    for (let i = 0; i < 6; i++) {
                        const turn = ((i + age / 260) % 6) / 6 * Math.PI;
                        const x = -Math.cos(turn) * wide;
                        oval(x * grown, y + row * 5.6 * grown, 3 * Math.sin(turn) * grown, 2.4 * grown, 0,
                            tiles[(i + row + 6) % 4]);
                    }
                }
                for (const spot of spots) {
                    const angle = spot.angle + age / 1400;
                    context.globalAlpha = alpha * (0.5 + 0.5 * Math.sin(age / 240 + spot.phase));
                    star(Math.cos(angle) * spot.reach * grown, y + Math.sin(angle) * spot.reach * grown * 0.7, 6, 2, 4, 0,
                        spot.color);
                }
                context.globalAlpha = alpha;
            };
        },

        lasers() {
            const beams = ['#ff2e93', '#00e5ff', '#39ff14', '#ffe600', '#b14cff', '#ff7a00'];
            return age => {
                const grown = ease(age / 600);
                if (!grown) return;
                const alpha = context.globalAlpha;
                beams.forEach((color, index) => {
                    const angle = Math.PI / 2 + Math.sin(age / (380 + index * 45) + index * 1.9) * 1.35;
                    const end = [Math.cos(angle) * 95 * grown, -6 + Math.sin(angle) * 85 * grown];
                    context.globalAlpha = alpha * 0.3;
                    stroke(color, 9, [0, -6], end);
                    context.globalAlpha = alpha;
                    stroke(color, 2.5, [0, -6], end);
                    oval(...end, 5, 5, 0, color);
                });
                oval(0, -6, 8 * grown, 8 * grown, 0, '#fff');
            };
        },

        equalizer() {
            const bars = times(13, index => ({ x: (index - 6) * 12, phase: random(0, 6), speed: random(80, 170),
                color: `hsl(${index * 27} 90% 58%)` }));
            return age => {
                const grown = ease(age / 500);
                if (!grown) return;
                for (const bar of bars) {
                    const level = 2 + Math.floor(Math.abs(Math.sin(age / bar.speed + bar.phase)) * 8 * grown);
                    for (let i = 0; i < level; i++) {
                        stroke(bar.color, 5, [bar.x - 3, 62 - i * 7], [bar.x + 3, 62 - i * 7]);
                    }
                }
            };
        },

        dancers() {
            const group = [-50, 0, 50].map((x, index) => ({ x, color: ['#ff2e93', '#7c4dff', '#00b8d4'][index],
                phase: index * 2.1 }));
            return age => {
                const grown = ease(age / 700);
                if (!grown) return;
                for (const { x, color, phase } of group) {
                    const beat = age / 170 + phase;
                    const lean = Math.sin(beat) * 8 * grown;
                    const hip = [x - lean / 2, 36 - Math.abs(Math.cos(beat)) * 6];
                    const neck = [x + lean, hip[1] - 26 * grown];
                    stroke(color, 4.5, hip, neck);
                    for (const side of [-1, 1]) {
                        stroke(color, 4, hip, [x + side * (8 + 4 * Math.sin(beat * side)) * grown, hip[1] + 13],
                            [x + side * 11 * grown, 64]);
                        stroke(color, 3.5, neck, [neck[0] + side * 12 * grown, neck[1] + 6 - Math.sin(beat + side) * 9],
                            [neck[0] + side * 19 * grown, neck[1] - Math.sin(beat * 1.4 + side * 2) * 18]);
                    }
                    oval(neck[0], neck[1] - 9 * grown, 8 * grown, 8 * grown, 0, color);
                }
                for (const [x, delay] of [[-76, 0], [26, 300], [78, 600]]) {
                    const t = Math.max(0, age - delay) % 1200 / 1200;
                    emoji('🎵', x, 20 - t * 45, 13 * grown, Math.sin(t * 6) * 0.3);
                }
            };
        },

        // Emoji crowds.
        pets() {
            return swarm(['🐶', '🐱', '🐰', '🦊', '🐼', '🐥', '🐾'], 10, 24,
                (one, t) => [one.x * ease(t / 0.8), one.y - Math.abs(Math.sin(t * 5 + one.phase)) * 18,
                    Math.sin(t * 5 + one.phase) * 0.25]);
        },

        sweets() {
            return swarm(['🍦', '🍩', '🍭', '🧁', '🍓', '🍉', '🍕', '🍟'], 12, 22,
                (one, t) => [one.x * ease(t / 0.7), one.y * ease(t / 0.7) + t * t * 9, t * (one.index % 2 ? 1.6 : -1.6)]);
        },

        space() {
            return swarm(['🚀', '🪐', '🌍', '🌙', '⭐', '👽', '🛸', '☄️'], 10, 23, orbit);
        },

        magic() {
            return swarm(['✨', '🦄', '🔮', '🪄', '🌟', '🧚', '✨'], 11, 22,
                (one, t) => [one.x * ease(t) + Math.sin(t * 2.5 + one.phase) * 14, one.y - t * 22,
                    Math.sin(t * 3 + one.phase) * 0.4]);
        }
    };

    function resolve(saved) {
        const settings = { ...defaults, ...saved };
        const off = Array.isArray(settings.off) ? settings.off : [];
        const names = Object.keys(animations);
        const styles = names.filter(name => !off.includes(name));
        return { ...settings, styles: styles.length ? styles : names,
            spread: spreads[settings.spread] ? settings.spread : defaults.spread };
    }

    function enabled() {
        const data = document.body.dataset;
        return data.touchEffect !== 'off' && data.shopMotion !== 'off' && !reducedMotion?.matches;
    }

    function prepare() {
        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.className = 'touchForest';
            canvas.setAttribute('aria-hidden', 'true');
            canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000';
            document.body.append(canvas);
            context = canvas.getContext('2d');
        }
        canvas.style.display = '';
        const scale = Math.min(window.devicePixelRatio || 1, window.powerSaver?.limits().scale || 2);
        const width = Math.round(canvas.clientWidth * scale);
        const height = Math.round(canvas.clientHeight * scale);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        context?.setTransform(scale, 0, 0, scale, 0, 0);
    }

    // The pressed point, plus the other places the spread setting adds.
    function places(x, y, spread) {
        const [extra, radius] = spreads[spread];
        const width = window.innerWidth;
        const height = window.innerHeight;
        const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
        const top = [x, Math.max(y, 44)];
        return [top, ...times(extra, index => {
            // Across the whole page, one in each cell of a 3 by 3 grid.
            if (spread === 'page') {
                return [(index % 3 + random(0.2, 0.8)) * width / 3,
                    (Math.floor(index / 3) + random(0.25, 0.75)) * height / 3];
            }
            const angle = Math.PI * (index + random(0.2, 0.8)) / extra;
            const distance = radius * random(0.6, 1);
            return [clamp(x + Math.cos(angle) * distance, 30, width - 30),
                clamp(top[1] + Math.sin(angle) * distance, 44, height - 44)];
        })];
    }

    // A released spring: shoots past 1, then brakes with smaller and smaller bounces. Stronger ones bounce longer.
    const bounce = (time, strength) => 1 - Math.exp(-(6 - 3 * strength) * time) * Math.cos(14 * time);

    // Where the moving animations are now, the newest counting the most.
    function lure(now) {
        let x = 0;
        let y = 0;
        let total = 0;
        for (const item of items) {
            const age = now - item.born;
            if (!item.moving || age < 0) continue;
            const weight = 1 / (1 + (age / 300) ** 2);
            x += item.at[0] * weight;
            y += item.at[1] * weight;
            total += weight;
        }
        return total ? [x / total, y / total] : null;
    }

    // A loose spring pulls a standing animation towards the moving ones, and back when they are gone.
    function sway(item, target, seconds) {
        let pull = [0, 0];
        if (target) {
            const dx = target[0] - item.at[0];
            const dy = target[1] - item.at[1];
            const distance = Math.hypot(dx, dy);
            const strength = 55 * item.react * Math.min(1, distance / 60) / (1 + (distance / 400) ** 2);
            if (distance) pull = [dx / distance * strength, dy / distance * strength];
        }
        item.swing ||= { x: 0, y: 0, vx: 0, vy: 0 };
        const swing = item.swing;
        swing.vx += ((pull[0] - swing.x) * 120 - swing.vx * 8) * seconds;
        swing.vy += ((pull[1] - swing.y) * 120 - swing.vy * 8) * seconds;
        swing.x += swing.vx * seconds;
        swing.y += swing.vy * seconds;
        return swing;
    }

    function draw() {
        frame = 0;
        const now = performance.now();
        const fps = window.powerSaver?.limits().fps || 60;
        // Below the screen's rate, frames are skipped; the slack absorbs uneven frame timing.
        if (fps < 60 && now - drawnAt < 1000 / fps - 4) {
            frame = requestAnimationFrame(draw);
            return;
        }
        context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
        for (let i = items.length - 1; i >= 0; i--) {
            if (now - items[i].born >= items[i].life) items.splice(i, 1);
        }
        context.lineCap = 'round';
        const step = Math.min(50, now - drawnAt);
        drawnAt = now;
        for (const item of items) {
            // Followers chase the finger, or the follower ahead of them.
            if (item.chase) {
                const [targetX, targetY] = item.chase();
                const pull = 1 - Math.exp(-step / item.lag);
                item.x += (targetX - item.x) * pull;
                item.y += (targetY - item.y) * pull;
            }
            const [moveX, moveY] = item.move?.(Math.max(0, now - item.born) / 1000) || [0, 0];
            item.at = [item.x + moveX, item.y + moveY];
        }
        const target = lure(now);
        for (const item of items) {
            const age = now - item.born;
            if (age < 0) continue;
            context.save();
            context.globalAlpha = Math.max(0, Math.min(1, item.fadeIn ? age / item.fadeIn : 1,
                item.fadeOut ? (item.life - age) / item.fadeOut : 1));
            const swing = !item.moving && item.react ? sway(item, target, step / 1000) : null;
            context.translate(item.at[0] + (swing?.x || 0) / 2, item.at[1] + (swing?.y || 0) / 2);
            const spring = item.spring ? bounce(age / item.springTime, item.spring) - 1 : 0;
            const scale = item.size * Math.max(0.05, 1 + spring * item.spring);
            context.scale(scale, scale);
            if (swing) {
                // The foot (y = 62) stays put while the top leans and stretches.
                const lean = Math.max(-0.8, Math.min(0.8, swing.x / 60));
                const stretch = Math.max(-0.25, Math.min(0.35, -swing.y / 110));
                context.transform(1, 0, -lean, 1 + stretch, 62 * lean, -62 * stretch);
            }
            // The spring also rushes the growth itself, so it accelerates hard and then brakes.
            item.draw(Math.max(0, age * item.tempo + (item.spring ? 900 * item.spring * (1 + spring) : 0)));
            context.restore();
        }
        if (items.length) frame = requestAnimationFrame(draw);
        else canvas.style.display = 'none';
    }

    function add(...added) {
        items.push(...added);
        items.splice(0, items.length - (window.powerSaver?.limits().items || 80));
        if (!frame) frame = requestAnimationFrame(draw);
    }

    const scattered = (x, y, reach) => [x + random(-reach, reach), y + random(-reach, reach)];
    const dragStyle = (settings, style) => settings.dragStyle === 'mix' ? pick(settings.styles) : style;

    // Smaller, quicker copies left behind along the finger's path.
    function trail(settings, finger, x, y) {
        const [fromX, fromY] = finger.last;
        const distance = Math.hypot(x - fromX, y - fromY);
        if (distance < settings.dragGap) return;
        const now = performance.now();
        const speed = distance / Math.max(16, now - finger.movedAt);
        const grow = 1 + settings.dragSpeed * Math.min(2, speed);
        const count = Math.min(6, Math.floor(distance / settings.dragGap));
        finger.last = [x, y];
        finger.movedAt = now;
        prepare();
        if (!context) return;
        const move = motions[settings.dragMotion] || motions.stay;
        const fadeIn = 150;
        const fadeOut = Math.min(settings.fadeOut, 1) * 1000;
        add(...times(count, index => {
            const part = (index + 1) / count;
            const [left, top] = scattered(fromX + (x - fromX) * part, fromY + (y - fromY) * part,
                settings.dragScatter);
            return { x: left, y: top, born: now, fadeIn, fadeOut, tempo: random(1.5, 2.2), moving: true,
                life: fadeIn + settings.dragLife * 1000 + fadeOut, size: settings.dragSize * random(0.85, 1.15) * grow,
                move: move((x - fromX) / distance, (y - fromY) / distance),
                draw: animations[dragStyle(settings, finger.dragKind)]() };
        }));
    }

    // A chain that stays with the finger until it is let go.
    function follow(settings, gesture, x, y) {
        gesture.last = [x, y];
        if (gesture.followers) return;
        if (Math.hypot(x - gesture.start[0], y - gesture.start[1]) < 10) return;
        prepare();
        if (!context) return;
        const now = performance.now();
        const followers = [];
        times(settings.followCount, index => {
            const [offsetX, offsetY] = scattered(0, 0, settings.dragScatter);
            const ahead = followers[index - 1];
            followers.push({ x: gesture.start[0], y: gesture.start[1], born: now, fadeIn: 150, moving: true,
                fadeOut: Math.min(settings.fadeOut, 1) * 1000, life: Infinity, tempo: 1.5,
                size: settings.dragSize * Math.max(0.4, 1 - index * 0.08), lag: 20 + settings.followLag * 180,
                chase: () => ahead && gesture.followers ? [ahead.x + offsetX / 3, ahead.y + offsetY / 3]
                    : [gesture.last[0] + offsetX, gesture.last[1] + offsetY],
                draw: animations[dragStyle(settings, gesture.dragKind)]() });
        });
        gesture.followers = followers;
        drawnAt = now;
        add(...followers);
    }

    // A quick tap gives a small, brisk animation; holding longer before letting go makes it bigger and slower.
    function play(x, y, saved, power = 0.375, chosen) {
        const settings = resolve(saved);
        prepare();
        if (!context) return [];
        const now = performance.now();
        const style = chosen || pick(settings.styles);
        const amount = settings.spring * power;
        // A long fade would hide the springy launch.
        const fadeIn = settings.fadeIn * 1000 * (1 - 0.8 * amount);
        const fadeOut = settings.fadeOut * 1000;
        const duration = settings.duration * 1000 * (0.7 + power * 0.8);
        const tempo = (1.2 - power * 0.3) * random(0.75, 1.3);
        const rhythm = pick(Object.values(rhythms));
        const spots = places(x, y, settings.spread);
        const echoes = times(Math.floor(power * 3), () => [spots[0][0] + random(-60, 60), spots[0][1] + random(-10, 50)]);
        const added = [...spots, ...echoes].map(([left, top], index) => {
            const echo = index >= spots.length;
            const delay = !index ? 0 : echo ? (index - spots.length + 1) * random(180, 420)
                : rhythm(index, Math.hypot(left - x, top - y));
            const size = echo ? random(0.45, 0.65) : index ? random(0.7, 0.95) : 1;
            return { x: left, y: top, born: now + delay, fadeIn, fadeOut, tempo: tempo * (index ? random(0.8, 1.25) : 1),
                life: fadeIn + duration + fadeOut, size: size * (0.75 + power * 0.7), draw: animations[style](),
                spring: settings.spring * power, springTime: settings.springTime * 1000, react: settings.react };
        });
        add(...added);
        return added;
    }

    function showNag(settings, held) {
        naggedAt = performance.now();
        const moving = document.body.dataset.shopMotion !== 'off' && !reducedMotion?.matches;
        window.touchNag?.show(settings, { moving, held, bloom: (style, x, y) => {
            const off = animations[style] ? Object.keys(animations).filter(name => name !== style) : settings.off;
            play(x, y, { ...settings, off, spread: 'near' }, 1);
        } });
    }

    // The hold is timed from when enough fingers are down, and starts over if one of them lifts.
    function watchNag(button) {
        const settings = resolve(savedFor(button));
        const needed = Math.max(2, Math.min(settings.nagFingers, settings.maxFingers));
        const on = settings.nag === 'on' && (button.bloomSettings || document.body.dataset.touchEffect !== 'off');
        if (!on || fingers.size < needed) {
            clearTimeout(nagTimer);
            nagTimer = 0;
        } else if (!nagTimer) {
            nagTimer = setTimeout(() => {
                // A game in progress is not replaced, and the preview button ignores the pause.
                if (window.touchNag?.active()) return;
                if (button.bloomSettings || performance.now() - naggedAt >= settings.nagPause * 1000) {
                    const original = [...fingers.keys()];
                    const down = id => fingers.has(id);
                    showNag(settings, () => settings.nagHold === 'all' ? original.every(down) : original.some(down));
                }
            }, settings.nagSeconds * 1000);
        }
    }

    function lift(finger) {
        // Followers fade away where the finger left them.
        finger.followers?.forEach(item => { item.life = performance.now() - item.born + item.fadeOut; });
        fingers.delete(finger.id);
        watchNag(finger.button);
        if (!fingers.size) finger.button.classList.remove('pressed');
    }

    const liftAll = () => fingers.forEach(lift);

    const savedFor = button => button.bloomSettings ? button.bloomSettings() : window.latestUiConfig?.touchAnimation;
    const options = { passive: true, capture: true };
    window.addEventListener('pointerdown', event => {
        // Fingers on the message or its game belong to it.
        if (event.button || event.target.closest?.('.touchNag')) return;
        // A new first finger means the last gesture's release was never reported.
        if (event.isPrimary !== false) liftAll();
        const first = fingers.values().next().value;
        // A `data-bloom-pad` element previews its own, unsaved settings.
        // Once the button is held, further fingers may touch anywhere.
        const button = first?.button || event.target.closest?.('#divHeader #headerText, [data-bloom-pad]');
        if (!button) return;
        const { styles, dragStyle: chosen, maxFingers, multiStyle } = resolve(savedFor(button));
        if (fingers.size >= maxFingers) return;
        const now = performance.now();
        const start = [event.clientX, event.clientY];
        const used = [...fingers.values()].map(finger => finger.style);
        const unused = styles.filter(name => !used.includes(name));
        const copy = first && multiStyle === 'same';
        const style = copy ? first.style : pick(unused.length ? unused : styles);
        // The drag plays the chosen animation, or else a different one from the tap's.
        const others = styles.filter(name => name !== style);
        const dragKind = Object.hasOwn(animations, chosen) ? chosen : copy ? first.dragKind
            : others.length ? pick(others) : style;
        // `crowd.size` is the most fingers this gesture has held at once.
        const crowd = first?.crowd || { size: 0 };
        fingers.set(event.pointerId, { button, id: event.pointerId, at: now, movedAt: now, start, last: start,
            style, dragKind, crowd, extra: Boolean(first) });
        crowd.size = Math.max(crowd.size, fingers.size);
        button.classList.add('pressed');
        watchNag(button);
    }, options);
    // Holding fingers down must not open the browser's long-press menu.
    window.addEventListener('contextmenu', event => {
        if (fingers.size || event.target.closest?.('.touchNag')) event.preventDefault();
    }, true);
    // Once pressed on the button, the gesture stays with it wherever the finger goes.
    window.addEventListener('pointermove', event => {
        const finger = fingers.get(event.pointerId);
        if (!finger || !(finger.button.bloomSettings || enabled())) return;
        const settings = resolve(savedFor(finger.button));
        const react = { trail, follow }[settings.dragMode];
        if (!react) return;
        const dx = event.clientX - finger.start[0];
        const dy = event.clientY - finger.start[1];
        const distance = Math.hypot(dx, dy);
        // The first real movement sets where the drag animation flies on release.
        if (!finger.direction && distance >= 12) finger.direction = [dx / distance, dy / distance];
        react(settings, finger, event.clientX, event.clientY);
    }, options);
    window.addEventListener('pointerup', event => {
        const finger = fingers.get(event.pointerId);
        if (!finger) return;
        const { button, at, style, dragKind, start, direction, crowd, extra } = finger;
        lift(finger);
        if (!(button.bloomSettings || enabled())) return;
        const saved = savedFor(button);
        const settings = resolve(saved);
        const power = Math.min(1, (performance.now() - at) / (settings.pressTime * 1000));
        const grow = 1 + settings.multiBoost * (crowd.size - 1) / 2;
        const enlarge = item => { item.size *= grow; };
        // First animation: the press and release, where the finger pressed.
        // Only the first finger spreads around the page, so that many fingers do not flood it.
        play(start[0], start[1], extra ? { ...saved, spread: 'near' } : saved, power, style).forEach(enlarge);
        // Second animation: only after a drag, sent off the way the finger first went.
        if (!direction || settings.releaseAt === 'none') return;
        const [x, y] = settings.releaseAt === 'header' ? start : [event.clientX, event.clientY];
        const swipe = Math.hypot(event.clientX - start[0], event.clientY - start[1]);
        const reach = settings.dragReach * (0.5 + Math.min(1, swipe / 200) / 2);
        play(x, y, { ...saved, spread: 'near' }, power, dragKind).forEach(item => {
            enlarge(item);
            item.moving = true;
            item.move = t => {
                const travelled = reach * (1 - Math.exp(-t / 0.5));
                return [direction[0] * travelled, direction[1] * travelled];
            };
        });
    }, options);
    window.addEventListener('pointercancel', event => {
        const finger = fingers.get(event.pointerId);
        if (finger) lift(finger);
    }, options);
    window.addEventListener('blur', liftAll);
    // For browsers that pull to refresh despite `touch-action: none`; must not be passive.
    // The top bar is the header, its buttons, the page padding around them and the top of the forum.
    const inTopBar = target => target.closest?.('#divHeader, .floatMenuDiv, .openSideMenu, [data-sound-toggle], [data-bloom-pad], .touchNag, '
        + '.messageBoardWindow .mBoardHeader, .messageBoardWindow > .closeButton')
        || target.classList?.contains('divFullPage');
    window.addEventListener('touchmove', event => {
        // Extra fingers anywhere on the page must not scroll it while the button is held.
        if (event.cancelable && (fingers.size || inTopBar(event.target))) event.preventDefault();
    }, { passive: false });
    // A mouse drag must not pick up the bar's text or icons either.
    window.addEventListener('dragstart', event => {
        if (inTopBar(event.target.nodeType === 3 ? event.target.parentElement : event.target)) event.preventDefault();
    });

    // Ready-made looks for the design page: each is the defaults with these changes.
    const preset = (key, label, only, changes) => ({ key, label, settings: { ...defaults, ...changes,
        off: only.length ? Object.keys(animations).filter(name => !only.includes(name)) : [] } });
    const presets = [
        preset('garden', '🌸 גן פורח', ['flowers', 'petals', 'butterflies', 'bees', 'ladybugs', 'dandelion', 'spiral'],
            { spread: 'medium', duration: 3, dragStyle: 'petals', dragGap: 45, dragLife: 1 }),
        preset('forest', '🌲 יער', ['tree', 'pines', 'mushrooms', 'leaves', 'birds', 'bear'],
            { spread: 'wide', duration: 3.5, fadeIn: 0.7, dragMode: 'follow', dragStyle: 'birds', followCount: 4 }),
        preset('tavern', '🍺 פונדק', ['beers', 'music', 'campfire', 'bubbles', 'confetti'],
            { spread: 'medium', spring: 0.85, dragStyle: 'bubbles', dragMotion: 'rise', dragLife: 1.2, dragGap: 40 }),
        preset('party', '🎉 מסיבה', ['confetti', 'fireworks', 'balloons', 'music', 'rainbow', 'stars'],
            { spread: 'page', spring: 1, springTime: 1.5, dragStyle: 'mix', dragMotion: 'fling', dragReach: 320 }),
        preset('night', '🌙 לילה קסום', ['fireflies', 'stars', 'fireworks', 'campfire'],
            { spread: 'wide', duration: 4, fadeIn: 0.9, fadeOut: 2, spring: 0.3, dragMode: 'follow',
                dragStyle: 'fireflies', followCount: 7, followLag: 0.8 }),
        preset('winter', '❄️ חורף', ['snow', 'rain', 'pines', 'stars'],
            { spread: 'page', duration: 4, fadeOut: 1.8, spring: 0.2, dragStyle: 'snow', dragMotion: 'fall' }),
        preset('autumn', '🍂 סתיו', ['leaves', 'mushrooms', 'rain', 'bear', 'campfire'],
            { spread: 'medium', duration: 3.5, dragStyle: 'leaves', dragMotion: 'fall', dragLife: 1.2 }),
        preset('love', '💗 אהבה', ['hearts', 'heartTree', 'lovebirds', 'kisses', 'flowers', 'petals', 'balloons'],
            { spread: 'medium', duration: 3, dragStyle: 'hearts', dragMotion: 'rise', dragGap: 35 }),
        preset('nature', '🏞️ טבע', ['mountains', 'ocean', 'aurora', 'sunshine', 'birds', 'butterflies', 'rainbow'],
            { spread: 'medium', duration: 4, fadeIn: 0.7, dragStyle: 'butterflies', dragLife: 1.2 }),
        preset('trees', '🌳 עצים', ['tree', 'grove', 'pines', 'palms', 'sakura', 'leaves'],
            { spread: 'wide', duration: 3.5, dragStyle: 'leaves', dragMotion: 'fall', dragLife: 1.2 }),
        preset('together', '🤝 ביחד', ['friends', 'beers', 'heartTree', 'lovebirds', 'campfire', 'music'],
            { spread: 'medium', duration: 3.5, dragStyle: 'hearts', dragMotion: 'rise' }),
        preset('happy', '😄 שמח', ['smileys', 'party', 'rainbow', 'balloons', 'sunshine', 'pets', 'sweets'],
            { spread: 'wide', spring: 0.9, dragStyle: 'smileys', dragMotion: 'fling' }),
        preset('disco', '🪩 דיסקו', ['discoball', 'lasers', 'equalizer', 'dancers', 'music', 'confetti'],
            { spread: 'page', duration: 3.5, spring: 1, dragStyle: 'mix', dragMotion: 'fling', dragReach: 320 }),
        preset('space', '🚀 חלל וקסם', ['space', 'magic', 'stars', 'aurora', 'fireworks'],
            { spread: 'page', duration: 4, fadeOut: 1.8, dragStyle: 'magic', dragMotion: 'rise' }),
        preset('calm', '🍃 רגוע', ['leaves', 'dandelion', 'butterflies', 'spiral'],
            { fadeIn: 1, duration: 3.5, fadeOut: 2, spring: 0.15, dragMode: 'off' }),
        preset('everything', '✨ הכול', [], { spread: 'medium', dragStyle: 'mix' })
    ];

    window.headerBloom = { defaults, presets, names: Object.keys(animations), play };
}());
