(function (root) {
    'use strict';

    root.setupSideMenu = function (menu, button) {
        const doc = menu.ownerDocument;
        let timer;
        function close() {
            root.clearTimeout(timer);
            if (menu.contains(doc.activeElement)) button.focus();
            menu.inert = true;
            menu.style.width = '0px';
            menu.style.borderWidth = '0px';
            button.setAttribute('aria-expanded', 'false');
        }
        function open() {
            root.clearTimeout(timer);
            menu.inert = false;
            menu.style.width = 'min(15rem, 82vw)';
            menu.style.borderWidth = '2px';
            button.setAttribute('aria-expanded', 'true');
            timer = root.setTimeout(close, 10000);
        }
        button.addEventListener('click', () => menu.inert ? open() : close());
        menu.addEventListener('click', event => {
            if (event.target.closest('#closeSideMenu')) close();
        });
        doc.addEventListener('click', event => {
            if (!event.target.closest('dialog') && !menu.contains(event.target) && !button.contains(event.target)) close();
        });
        doc.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
        close();
        return { open, close };
    };
}(window));
