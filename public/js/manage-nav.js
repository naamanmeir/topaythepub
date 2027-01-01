(function () {
    const nav = document.getElementById('navbar');
    if (!nav) return;
    const groups = [...nav.querySelectorAll('.manageNavGroup')];

    function showCurrent() {
        for (const group of groups) {
            const active = Boolean(group.querySelector('.manageNavBtn.is-active'));
            group.classList.toggle('is-current', active);
            group.querySelector('.manageNavCategory').setAttribute('aria-pressed', String(active));
        }
    }

    for (const group of groups) {
        group.querySelector('.manageNavCategory').addEventListener('click', () => {
            if (!group.classList.contains('is-current')) group.querySelector('.manageNavBtn[data-target]')?.click();
        });
    }
    new MutationObserver(showCurrent).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
    showCurrent();

    function updateHeight() {
        document.documentElement.style.setProperty('--manage-nav-height', `${nav.getBoundingClientRect().height}px`);
    }
    if (window.ResizeObserver) new ResizeObserver(updateHeight).observe(nav);
    window.addEventListener('resize', updateHeight);
    updateHeight();
}());
