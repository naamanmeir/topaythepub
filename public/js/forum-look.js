// The forum's look: data attributes and variables that forum-look.css styles.
(function () {
    const defaults = { style: 'meadow', decor: 'leaves', layout: 'start', direction: 'auto', radius: 16, gap: 10 };

    function apply(element, saved) {
        const look = { ...defaults, ...saved };
        // "theme" leaves the colors to the active shop theme.
        if (look.style === 'theme') delete element.dataset.forumLook;
        else element.dataset.forumLook = look.style;
        element.dataset.forumDecor = look.decor;
        element.dataset.forumLayout = look.layout;
        element.dataset.forumDirection = look.direction;
        element.style.setProperty('--forum-radius', look.radius + 'px');
        element.style.setProperty('--forum-gap', look.gap + 'px');
    }

    window.forumLook = { defaults, apply };
}());
