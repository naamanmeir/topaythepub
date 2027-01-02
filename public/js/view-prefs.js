// Per-device viewing preferences, shared by the kiosk and the personal page.
(function () {
    const sizes = [[0.85, 'קטן', 'Small'], [1, 'רגיל', 'Normal'], [1.2, 'גדול', 'Large'], [1.4, 'גדול מאוד', 'Extra large']];
    const storageKey = 'shopTextSize';
    let current = 1;

    function setTextSize(scale) {
        current = sizes.some(([value]) => value === Number(scale)) ? Number(scale) : 1;
        document.documentElement.style.setProperty('--user-text-scale', current);
        try { localStorage.setItem(storageKey, current); } catch (error) { console.warn('Text size was not saved:', error); }
        document.querySelectorAll('[data-text-size]').forEach(button => {
            button.setAttribute('aria-pressed', String(Number(button.dataset.textSize) === current));
        });
    }

    // Adds the size picker to the side menu, or refreshes its labels after a language change.
    function mount() {
        const menu = document.querySelector('#divSideMenu .sideMenuDiv');
        if (!menu) return;
        const hebrew = document.documentElement.lang !== 'en';
        let picker = menu.querySelector('.textSizePicker');
        if (!picker) {
            picker = document.createElement('div');
            picker.className = 'textSizePicker';
            picker.setAttribute('role', 'group');
            picker.appendChild(document.createElement('span'));
            for (const [value] of sizes) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.textSize = value;
                button.onclick = () => setTextSize(value);
                picker.appendChild(button);
            }
            menu.appendChild(picker);
        }
        const title = hebrew ? 'גודל טקסט' : 'Text size';
        picker.setAttribute('aria-label', title);
        picker.querySelector('span').textContent = title;
        picker.querySelectorAll('button').forEach((button, index) => {
            const [value, he, en] = sizes[index];
            button.textContent = hebrew ? 'א' : 'A';
            button.style.fontSize = 16 * value + 'px';
            button.setAttribute('aria-label', hebrew ? he : en);
        });
        setTextSize(current);
    }

    let saved;
    try { saved = localStorage.getItem(storageKey); } catch (error) { console.warn('Text size was not read:', error); }
    if (saved) setTextSize(saved);
    // iOS Safari ignores user-scalable=no; this blocks its pinch gesture.
    document.addEventListener('gesturestart', event => event.preventDefault());
    // Account window pop-ups: focus the field on opening, close on a tap elsewhere.
    document.addEventListener('toggle', event => {
        if (event.target.matches?.('.userInfoPop[open]')) event.target.querySelector('input:not([disabled])')?.focus();
    }, true);
    document.addEventListener('click', event => {
        if (event.target.closest?.('.uiDialog')) return;
        document.querySelectorAll('.userInfoPop[open]').forEach(pop => {
            if (!pop.contains(event.target)) pop.open = false;
        });
        document.querySelectorAll('.rgbPickerToggle[aria-expanded="true"]').forEach(toggle => {
            if (!toggle.parentElement.contains(event.target)) toggle.click();
        });
    }, true);
    window.viewPrefs = { mount, setTextSize };
    mount();
})();
