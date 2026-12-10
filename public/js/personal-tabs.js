function showPersonalTab(name) {
    document.querySelectorAll('#personalSubnav [data-personal-target]').forEach(button => {
        const active = button.dataset.personalTarget === name;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('#personalSettings [data-personal-tab]').forEach(element => {
        element.classList.toggle('is-tab-hidden', element.dataset.personalTab !== name);
    });
}
document.getElementById('personalSubnav').addEventListener('click', event => {
    const button = event.target.closest('[data-personal-target]');
    if (button) showPersonalTab(button.dataset.personalTarget);
});
showPersonalTab('links');
