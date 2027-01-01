(function () {
    'use strict';
    window.createRgbPicker = function ({ container, endpoint, customerId, active, text, notify }) {
        container.replaceChildren();
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'rgbPickerToggle';
        toggle.textContent = text.title;
        const panel = document.createElement('div');
        panel.className = 'rgbPickerPanel';
        panel.hidden = true;
        const palette = document.createElement('div');
        palette.className = 'rgbPickerPalette';
        const preview = document.createElement('div');
        preview.className = 'rgbPickerPreview';
        const status = document.createElement('p');
        status.className = 'userInfoFieldStatus';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        const sliders = ['R', 'G', 'B'].map(channel => {
            const label = document.createElement('label');
            label.className = 'rgbPickerSlider';
            const caption = document.createElement('span');
            caption.textContent = channel;
            const input = document.createElement('input');
            input.type = 'range';
            input.min = '0';
            input.max = '255';
            input.step = '1';
            input.setAttribute('aria-label', channel);
            const value = document.createElement('output');
            label.append(caption, input, value);
            panel.append(label);
            input.addEventListener('input', () => updatePreview());
            return { input, value };
        });
        const actions = document.createElement('div');
        actions.className = 'rgbPickerActions';
        const save = document.createElement('button');
        const reset = document.createElement('button');
        save.type = reset.type = 'button';
        save.textContent = text.save;
        reset.textContent = text.default;
        actions.append(save, reset);
        panel.prepend(preview, palette);
        panel.append(actions, status);
        container.append(toggle, panel);

        function stillActive() { return active() && container.contains(panel); }
        function setColor(color) {
            sliders.forEach(({ input }, index) => { input.value = parseInt(color.slice(1 + index * 2, 3 + index * 2), 16); });
            updatePreview();
        }
        function updatePreview() {
            const color = '#' + sliders.map(({ input, value }) => {
                value.textContent = input.value;
                return Number(input.value).toString(16).padStart(2, '0');
            }).join('');
            preview.style.backgroundColor = color;
            preview.textContent = color.toUpperCase();
            toggle.style.setProperty('--swatch', color);
            return color;
        }
        function enabled(value) {
            save.disabled = reset.disabled = !value;
            sliders.forEach(({ input }) => { input.disabled = !value; });
            palette.querySelectorAll('button').forEach(button => { button.disabled = !value; });
        }
        for (const color of ['#ff1744', '#ff9100', '#ffea00', '#00c853', '#00b8d4', '#2962ff', '#651fff', '#d500f9', '#ffffff', '#000000']) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'rgbPickerSwatch';
            button.style.backgroundColor = color;
            button.setAttribute('aria-label', color);
            button.addEventListener('click', () => setColor(color));
            palette.append(button);
        }
        toggle.addEventListener('click', () => {
            panel.hidden = !panel.hidden;
            toggle.setAttribute('aria-expanded', String(!panel.hidden));
        });
        function report(saved) {
            const message = saved ? text.saved : text.error;
            if (notify) notify(message, saved);
            else status.textContent = message;
        }
        async function send(color) {
            enabled(false);
            try {
                const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ color, customerId }) });
                if (!response.ok) throw new Error('Unable to save color');
                if (stillActive()) report(true);
            } catch (error) {
                if (stillActive()) report(false);
            } finally {
                if (stillActive()) enabled(true);
            }
        }
        save.addEventListener('click', () => send(updatePreview()));
        reset.addEventListener('click', () => {
            setColor('#0000ff');
            preview.textContent = text.default;
            send(null);
        });
        enabled(false);
        setColor('#0000ff');
        toggle.setAttribute('aria-expanded', 'false');
        fetch(endpoint, { cache: 'no-store' }).then(response => {
            if (!response.ok) throw new Error('Unable to load color');
            return response.json();
        }).then(data => {
            if (!stillActive()) return;
            setColor(data.color || '#0000ff');
            if (!data.color) preview.textContent = text.default;
            enabled(true);
        }).catch(() => { if (stillActive()) status.textContent = text.error; });
    };
}());
