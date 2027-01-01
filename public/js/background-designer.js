'use strict';

(() => {
    const root = document.getElementById('backgroundSettingsSection');
    const image = document.getElementById('backgroundPreviewImage');
    const overlay = document.getElementById('backgroundPreviewOverlay');
    const mode = document.getElementById('backgroundSelect');
    const opacity = document.getElementById('backgroundImageOpacity');
    const color = document.getElementById('backgroundOverlayColor');
    const pattern = document.getElementById('backgroundPattern');
    let selected = '';

    function render() {
        image.hidden = mode.value === 'none' || !selected;
        image.style.opacity = String(Number(opacity.value) / 100);
        overlay.style.backgroundColor = color.value || 'transparent';
        overlay.dataset.pattern = pattern.value;
    }

    window.refreshBackgroundPreview = path => {
        if (typeof path === 'string') {
            selected = path.replace(/^\/+/, '');
            if (selected.startsWith('img/') && !selected.split('/').includes('..')) {
                image.src = '/' + selected.split('/').map(encodeURIComponent).join('/');
            } else {
                selected = '';
                image.removeAttribute('src');
            }
        }
        render();
    };
    for (const control of [mode, opacity, color, pattern]) {
        control.addEventListener('input', render);
        control.addEventListener('change', render);
    }
    image.addEventListener('error', () => { image.hidden = true; });
    image.addEventListener('load', render);
    root.addEventListener('toggle', render);
    render();
})();
