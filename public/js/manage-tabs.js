(function () {
    const sectionOpeners = new WeakMap();
    function label(section) {
        const summary = section.querySelector(':scope > summary');
        const node = summary && Array.from(summary.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
        return ((node || summary || {}).textContent || '').replace(/[—–-]\s*$/, '').trim();
    }

    // Safe to call again after a page renders its sections dynamically.
    function buildTabs(page) {
        if (page.hasAttribute('data-no-subnav') || page.querySelector('[data-personal-tab]')) return;
        const previous = page.querySelector(':scope > .pageSubnav .is-active');
        const previousLabel = previous && previous.textContent;
        page.querySelectorAll(':scope > .pageSubnav').forEach(nav => nav.remove());
        page.querySelectorAll('.is-tab-hidden').forEach(section => section.classList.remove('is-tab-hidden'));
        const sections = Array.from(page.querySelectorAll('details.staff-section'))
            .filter(section => !section.parentElement.closest('details.staff-section') && !section.closest('[hidden]') && label(section));
        if (sections.length < 2) return;
        const nav = document.createElement('nav');
        nav.className = 'pageSubnav';
        nav.setAttribute('aria-label', 'נושאים');
        const buttons = sections.map(section => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label(section);
            button.addEventListener('click', () => show(section));
            nav.append(button);
            return button;
        });
        function show(target) {
            sections.forEach((section, index) => {
                const active = section === target;
                section.classList.toggle('is-tab-hidden', !active);
                buttons[index].classList.toggle('is-active', active);
                buttons[index].setAttribute('aria-pressed', String(active));
            });
            target.open = true;
        }
        sections.forEach(section => sectionOpeners.set(section, () => show(section)));
        let anchor = sections[0];
        while (anchor.parentElement && anchor.parentElement !== page) anchor = anchor.parentElement;
        page.insertBefore(nav, anchor);
        show(sections.find(section => label(section) === previousLabel) ||
            sections.find(section => section.hasAttribute('data-default-tab')) || sections[0]);
    }

    window.buildManageTabs = buildTabs;
    window.showManageSection = section => {
        const show = sectionOpeners.get(section);
        if (show) show(); else section.open = true;
    };
    document.querySelectorAll('.page').forEach(buildTabs);
}());
