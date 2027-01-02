(function () {
    const sectionOpeners = new WeakMap();
    // Crowded pages sort their sections into groups. A section is named by its
    // bot section key, id or title; anything not listed lands in the last group.
    const menuGroups = {
        shopTheme: [
            ['ערכת עיצוב', ['themeGallerySection', 'ערכת תצוגה', 'themeEditorSection', 'עריכת ערכת תצוגה', 'גודל וגופנים לפי ערכת תצוגה', 'uiElementsPanel']],
            ['רקע', ['backgroundSettingsSection']],
            ['רכיבי החנות', ['productCardsPanel', 'productScrollbarPanel', 'userWindowPanel', 'forumLookPanel']],
            ['אנימציות', ['borderAnimationPanel', 'nameInvitePanel', 'usageCoachPanel']],
            ['מגע ומשחקים', ['touchAnimationPanel', 'gamesPanel']],
            ['צלילים וטעינה', ['audioDesignSection', 'loaderDesignSection']],
            ['חיסכון', ['powerPanel']],
            ['עוד', []]
        ],
        accounting: [
            ['רשימות', ['נתונים נוכחיים', 'פעילות בין תאריכים']],
            ['גיבויים וסגירה', ['היסטוריה וגיבויים', 'סגירת תקופה — פעולה נפרדת']]
        ],
        manage: [
            ['נתונים', ['נתונים', 'לקוחות וכספים', 'הזמנות ומוצרים']],
            ['פעילות', ['מסופים וחיבורים', 'auditSection']],
            ['מערכת', ['מצב ומידע מערכת', 'Console']]
        ],
        chatbot: [
            ['צ׳אטבוט', ['chatbot', 'relevance', 'webSearch', 'forum', 'botFactsSection', 'botTestSection']],
            ['רובוט התמונות', ['painter']],
            ['פקודות והוראות', ['instructions', 'commands_he', 'commands_en']],
            ['שירות ותחזוקה', ['מפתחות API', 'alerts', 'botErrorsSection']]
        ]
    };

    function label(section) {
        const summary = section.querySelector(':scope > summary');
        const node = summary && Array.from(summary.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
        return ((node || summary || {}).textContent || '').replace(/[—–-]\s*$/, '').trim();
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function buildBotGroups(page, sections, previousLabel) {
        const groups = menuGroups.chatbot.map(([title, keys]) => ({ title, keys, sections: [] }));
        for (const section of sections) {
            const names = [section.dataset?.section, section.id, label(section)];
            const group = groups.find(item => item.keys.some(key => names.includes(key))) || groups[groups.length - 1];
            group.sections.push(section);
        }
        const nav = document.createElement('nav');
        nav.className = 'pageSubnav';
        nav.setAttribute('aria-label', 'נושאים');
        const visibleGroups = groups.filter(group => group.sections.length);
        function show(group, target) {
            for (const item of visibleGroups) {
                const active = item === group;
                item.button.classList.toggle('is-active', active);
                item.button.setAttribute('aria-pressed', String(active));
                item.sections.forEach(section => section.classList.toggle('is-tab-hidden', !active));
            }
            if (target) target.open = true;
        }
        for (const group of visibleGroups) {
            group.button = element('button', 'manageNavBtn', group.title);
            group.button.type = 'button';
            group.button.addEventListener('click', () => show(group, group.sections[0]));
            group.sections.forEach(section => sectionOpeners.set(section, () => show(group, section)));
            nav.append(group.button);
        }
        let anchor = sections[0];
        while (anchor.parentElement && anchor.parentElement !== page) anchor = anchor.parentElement;
        page.insertBefore(nav, anchor);
        const selected = visibleGroups.find(group => group.title === previousLabel) || visibleGroups[0];
        show(selected, selected.sections[0]);
    }

    // Returns where each section's button goes, and a callback that marks the active one.
    function groupedMenu(nav, page, sections) {
        const definitions = menuGroups[page.id];
        const categories = page.id === 'shopTheme';
        const parents = new Map();
        if (!definitions) return { parent: () => nav, mark() {} };
        nav.classList.toggle('pageSubnavGrouped', categories);
        const groups = definitions.map(([title, keys], index) => {
            const group = element('div', 'pageSubnavGroup');
            const items = element('div', 'pageSubnavItems');
            const category = element(categories ? 'button' : 'span', categories ? 'pageSubnavCategory' : 'pageSubnavLabel', title);
            const item = { keys, group, items, category, sections: [] };
            if (categories) {
                category.type = 'button';
                items.id = `${page.id}-menu-${index}`;
                category.setAttribute('aria-controls', items.id);
                category.addEventListener('click', () => {
                    const target = item.last || item.sections[0];
                    sectionOpeners.get(target)?.();
                });
            }
            group.append(category, items);
            return item;
        });
        for (const section of sections) {
            const names = [section.dataset?.section, section.id, label(section)];
            const group = groups.find(item => item.keys.some(key => names.includes(key))) || groups[groups.length - 1];
            group.sections.push(section);
            parents.set(section, group.items);
        }
        nav.append(...groups.filter(item => item.sections.length).map(item => item.group));
        return {
            parent: section => parents.get(section),
            mark(target) {
                for (const item of groups) {
                    const active = item.sections.includes(target);
                    item.group.classList.toggle('is-current', active);
                    if (categories) item.category.setAttribute('aria-pressed', String(active));
                    if (active) item.last = target;
                }
            }
        };
    }

    // Safe to call again after a page renders its sections dynamically.
    function buildTabs(page) {
        if (page.hasAttribute('data-no-subnav') || page.querySelector('[data-personal-tab]')) return;
        const previous = page.querySelector('.pageSubnav .is-active');
        const previousLabel = previous && previous.textContent;
        page.querySelectorAll('.pageSubnav').forEach(nav => nav.remove());
        page.querySelectorAll('.is-tab-hidden').forEach(section => section.classList.remove('is-tab-hidden'));
        const sections = Array.from(page.querySelectorAll('details.staff-section'))
            .filter(section => !section.parentElement.closest('details.staff-section') && !section.closest('[hidden]') && label(section));
        if (sections.length < 2) return;
        if (page.id === 'chatbot') {
            buildBotGroups(page, sections, previousLabel);
            return;
        }
        const firstSection = sections[0];
        if (page.id === 'shopTheme') {
            const keys = menuGroups.shopTheme.flatMap(([, keys]) => keys);
            const rank = section => {
                const names = [section.id, label(section)];
                const index = keys.findIndex(key => names.includes(key));
                return index < 0 ? keys.length : index;
            };
            sections.sort((a, b) => rank(a) - rank(b));
        }
        const nav = document.createElement('nav');
        nav.className = 'pageSubnav';
        nav.setAttribute('aria-label', 'נושאים');
        const menu = groupedMenu(nav, page, sections);
        const buttons = sections.map(section => {
            const button = element('button', 'manageNavBtn', label(section));
            button.type = 'button';
            button.addEventListener('click', () => show(section));
            menu.parent(section).append(button);
            return button;
        });
        function show(target) {
            sections.forEach((section, index) => {
                const active = section === target;
                section.classList.toggle('is-tab-hidden', !active);
                buttons[index].classList.toggle('is-active', active);
                buttons[index].setAttribute('aria-pressed', String(active));
            });
            menu.mark(target);
            target.open = true;
        }
        sections.forEach(section => sectionOpeners.set(section, () => show(section)));
        let anchor = firstSection;
        while (anchor.parentElement && anchor.parentElement !== page) anchor = anchor.parentElement;
        const header = anchor !== firstSection && anchor.querySelector?.(':scope > header');
        if (header) header.after(nav); else page.insertBefore(nav, anchor);
        show(sections.find(section => label(section) === previousLabel) ||
            sections.find(section => section.hasAttribute('data-default-tab')) || sections[0]);
    }

    window.buildManageTabs = buildTabs;
    window.showManageSection = section => {
        const parent = section.parentElement?.closest('details.staff-section');
        const show = sectionOpeners.get(section) || (parent && sectionOpeners.get(parent));
        if (show) show();
        section.open = true;
    };
    document.querySelectorAll('.page').forEach(buildTabs);
}());
