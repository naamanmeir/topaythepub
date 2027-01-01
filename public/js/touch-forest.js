// The header title is a push button; releasing it plays one of several gentle growing animations.
(function () {
    'use strict';

    // `off` lists the animations switched off, so that new ones are on by default.
    // pressTime is the hold that gives full strength; springTime is how long the bounce takes to settle.
    const defaults = { off: [], spread: 'near', fadeIn: 0.4, duration: 2.5, fadeOut: 1,
        pressTime: 1.2, spring: 0.6, springTime: 1.2,
        // The reaction to a finger moving after it pressed the button.
        dragMode: 'trail', dragMotion: 'stay', dragStyle: 'same', releaseAt: 'finger', dragGap: 60, dragSize: 0.55,
        dragLife: 0.6, dragScatter: 0, dragSpeed: 0, dragReach: 200, followCount: 5, followLag: 0.5 };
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
    let pressed = null;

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
        const scale = Math.min(window.devicePixelRatio || 1, 2);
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

    function draw() {
        frame = 0;
        const now = performance.now();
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
            const age = now - item.born;
            if (age < 0) continue;
            context.save();
            context.globalAlpha = Math.max(0, Math.min(1, item.fadeIn ? age / item.fadeIn : 1,
                item.fadeOut ? (item.life - age) / item.fadeOut : 1));
            const [moveX, moveY] = item.move?.(age / 1000) || [0, 0];
            context.translate(item.x + moveX, item.y + moveY);
            const spring = item.spring ? bounce(age / item.springTime, item.spring) - 1 : 0;
            const scale = item.size * Math.max(0.05, 1 + spring * item.spring);
            context.scale(scale, scale);
            // The spring also rushes the growth itself, so it accelerates hard and then brakes.
            item.draw(Math.max(0, age * item.tempo + (item.spring ? 900 * item.spring * (1 + spring) : 0)));
            context.restore();
        }
        if (items.length) frame = requestAnimationFrame(draw);
        else canvas.style.display = 'none';
    }

    function add(...added) {
        items.push(...added);
        items.splice(0, items.length - 40);
        if (!frame) frame = requestAnimationFrame(draw);
    }

    const scattered = (x, y, reach) => [x + random(-reach, reach), y + random(-reach, reach)];
    const dragStyle = (settings, style) => settings.dragStyle === 'mix' ? pick(settings.styles) : style;

    // Smaller, quicker copies left behind along the finger's path.
    function trail(settings, x, y) {
        const [fromX, fromY] = pressed.last;
        const distance = Math.hypot(x - fromX, y - fromY);
        if (distance < settings.dragGap) return;
        const now = performance.now();
        const speed = distance / Math.max(16, now - pressed.movedAt);
        const grow = 1 + settings.dragSpeed * Math.min(2, speed);
        const count = Math.min(6, Math.floor(distance / settings.dragGap));
        pressed.last = [x, y];
        pressed.movedAt = now;
        prepare();
        if (!context) return;
        const move = motions[settings.dragMotion] || motions.stay;
        const fadeIn = 150;
        const fadeOut = Math.min(settings.fadeOut, 1) * 1000;
        add(...times(count, index => {
            const part = (index + 1) / count;
            const [left, top] = scattered(fromX + (x - fromX) * part, fromY + (y - fromY) * part,
                settings.dragScatter);
            return { x: left, y: top, born: now, fadeIn, fadeOut, tempo: random(1.5, 2.2),
                life: fadeIn + settings.dragLife * 1000 + fadeOut, size: settings.dragSize * random(0.85, 1.15) * grow,
                move: move((x - fromX) / distance, (y - fromY) / distance),
                draw: animations[dragStyle(settings, pressed.dragKind)]() };
        }));
    }

    // A chain that stays with the finger until it is let go.
    function follow(settings, x, y) {
        pressed.last = [x, y];
        if (pressed.followers) return;
        if (Math.hypot(x - pressed.start[0], y - pressed.start[1]) < 10) return;
        prepare();
        if (!context) return;
        const gesture = pressed;
        const now = performance.now();
        const followers = [];
        times(settings.followCount, index => {
            const [offsetX, offsetY] = scattered(0, 0, settings.dragScatter);
            const ahead = followers[index - 1];
            followers.push({ x: gesture.start[0], y: gesture.start[1], born: now, fadeIn: 150,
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
                spring: settings.spring * power, springTime: settings.springTime * 1000 };
        });
        add(...added);
        return added;
    }

    function lift() {
        // Followers fade away where the finger left them.
        pressed?.followers?.forEach(item => { item.life = performance.now() - item.born + item.fadeOut; });
        pressed?.button.classList.remove('pressed');
        pressed = null;
    }

    const savedFor = button => button.bloomSettings ? button.bloomSettings() : window.latestUiConfig?.touchAnimation;
    const options = { passive: true, capture: true };
    window.addEventListener('pointerdown', event => {
        if (event.isPrimary === false || event.button) return;
        // A `data-bloom-pad` element previews its own, unsaved settings.
        const button = event.target.closest?.('#divHeader #headerText, [data-bloom-pad]');
        if (!button) return;
        lift();
        const now = performance.now();
        const start = [event.clientX, event.clientY];
        const { styles, dragStyle: chosen } = resolve(savedFor(button));
        const style = pick(styles);
        // The drag plays the chosen animation, or else a different one from the tap's.
        const others = styles.filter(name => name !== style);
        const dragKind = Object.hasOwn(animations, chosen) ? chosen : others.length ? pick(others) : style;
        pressed = { button, id: event.pointerId, at: now, movedAt: now, start, last: start, style, dragKind };
        button.classList.add('pressed');
    }, options);
    // Once pressed on the button, the gesture stays with it wherever the finger goes.
    window.addEventListener('pointermove', event => {
        if (!pressed || event.pointerId !== pressed.id || !(pressed.button.bloomSettings || enabled())) return;
        const settings = resolve(savedFor(pressed.button));
        const react = { trail, follow }[settings.dragMode];
        if (!react) return;
        const dx = event.clientX - pressed.start[0];
        const dy = event.clientY - pressed.start[1];
        const distance = Math.hypot(dx, dy);
        // The first real movement sets where the drag animation flies on release.
        if (!pressed.direction && distance >= 12) pressed.direction = [dx / distance, dy / distance];
        react(settings, event.clientX, event.clientY);
    }, options);
    window.addEventListener('pointerup', event => {
        if (!pressed || event.pointerId !== pressed.id) return;
        const { button, at, style, dragKind, start, direction } = pressed;
        lift();
        if (!(button.bloomSettings || enabled())) return;
        const saved = savedFor(button);
        const settings = resolve(saved);
        const power = Math.min(1, (performance.now() - at) / (settings.pressTime * 1000));
        // First animation: the press and release, on the button.
        play(start[0], start[1], saved, power, style);
        // Second animation: only after a drag, sent off the way the finger first went.
        if (!direction || settings.releaseAt === 'none') return;
        const [x, y] = settings.releaseAt === 'header' ? start : [event.clientX, event.clientY];
        const swipe = Math.hypot(event.clientX - start[0], event.clientY - start[1]);
        const reach = settings.dragReach * (0.5 + Math.min(1, swipe / 200) / 2);
        play(x, y, { ...saved, spread: 'near' }, power, dragKind).forEach(item => {
            item.move = t => {
                const travelled = reach * (1 - Math.exp(-t / 0.5));
                return [direction[0] * travelled, direction[1] * travelled];
            };
        });
    }, options);
    window.addEventListener('pointercancel', lift, options);
    window.addEventListener('blur', lift);
    // For browsers that pull to refresh despite `touch-action: none`; must not be passive.
    window.addEventListener('touchmove', event => {
        if (event.cancelable && event.target.closest?.('#divHeader, [data-bloom-pad]')) event.preventDefault();
    }, { passive: false });

    window.headerBloom = { defaults, names: Object.keys(animations), play };
}());
