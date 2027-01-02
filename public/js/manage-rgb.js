(function () {
    'use strict';
    const form = document.getElementById('rgbStripForm');
    const list = document.getElementById('rgbStrips');
    const status = document.getElementById('rgbStripStatus');
    const fields = form.elements;
    let editing;
    let devices = [];

    function showType() {
        form.querySelectorAll('[data-rgb-type]').forEach(label => {
            label.hidden = label.dataset.rgbType !== fields.type.value;
            const input = label.querySelector('input');
            if (input) input.required = !label.hidden;
        });
    }

    function reset() {
        editing = undefined;
        form.reset();
        showType();
    }

    function edit(strip) {
        editing = strip.id;
        for (const key of ['name', 'deviceRef', 'type', 'pin', 'greenPin', 'bluePin', 'activeLevel', 'ledCount', 'defaultColor']) {
            if (strip[key] !== undefined) fields[key].value = String(strip[key]);
        }
        showType();
        fields.name.focus();
    }

    function render(strips) {
        list.replaceChildren();
        for (const strip of strips) {
            const row = document.createElement('li');
            const label = document.createElement('span');
            const device = devices.find(item => item.reference === strip.deviceRef);
            label.textContent = `${strip.name} — ${device?.id || strip.deviceRef} (${strip.type}, GPIO ${strip.pin}) `;
            const change = document.createElement('button');
            change.type = 'button';
            change.textContent = 'עריכה';
            change.addEventListener('click', () => edit(strip));
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'מחיקה';
            remove.addEventListener('click', async () => {
                if (!await window.uiConfirm(`למחוק את פס התאורה ${strip.name}?`, { danger: true })) return;
                await save('delete', { id: strip.id });
            });
            row.append(label, change, remove);
            list.append(row);
        }
    }

    async function load() {
        try {
            const response = await fetch('/manage/hardware/rgb-strips', { cache: 'no-store' });
            if (!response.ok) throw new Error('load failed');
            const data = await response.json();
            devices = data.devices;
            const selected = fields.deviceRef.value;
            fields.deviceRef.replaceChildren();
            for (const device of devices) {
                const option = document.createElement('option');
                option.value = String(device.reference);
                option.textContent = device.id;
                fields.deviceRef.append(option);
            }
            if (devices.some(device => String(device.reference) === selected)) fields.deviceRef.value = selected;
            render(data.strips);
            status.textContent = data.lighting.error ? 'התאורה לא עודכנה. בדקו חיבור, קושחה ופינים.' : '';
        } catch (error) {
            status.textContent = 'לא ניתן לטעון את הגדרות התאורה.';
        }
    }

    async function save(action, body) {
        try {
            const response = await fetch(`/manage/hardware/rgb-strips-${action}`, { method: 'POST',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error);
            reset();
            await load();
            status.textContent = data.lightingError ?
                'ההגדרות נשמרו, אך התאורה לא עודכנה. בדקו חיבור, קושחה ופינים.' : 'ההגדרות נשמרו.';
        } catch (error) {
            status.textContent = 'לא ניתן לשמור. בדקו את החיבור, הפינים וההגדרות.';
        }
    }

    fields.type.addEventListener('change', showType);
    document.getElementById('rgbStripCancel').addEventListener('click', reset);
    form.addEventListener('submit', event => {
        event.preventDefault();
        const type = fields.type.value;
        const strip = { name: fields.name.value, deviceRef: Number(fields.deviceRef.value), type,
            pin: Number(fields.pin.value), defaultColor: fields.defaultColor.value,
            ...(type === 'analog-rgb' ? { greenPin: Number(fields.greenPin.value), bluePin: Number(fields.bluePin.value),
                activeLevel: Number(fields.activeLevel.value) } : { ledCount: Number(fields.ledCount.value) }) };
        save('save', { id: editing, strip });
    });
    showType();
    window.loadRgbStrips = load;
}());
