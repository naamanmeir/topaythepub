// The "about" window: the sign, an apple tree to pick, the credits as a character's lines and links.
exports.buildHtml = function (message) {
    // Each page of the dialog; tapping the character turns to the next one.
    const story = [
        message.aboutLine1,
        `${message.aboutLine2} ${message.aboutLine3}`,
        [message.aboutLine4, message.aboutLine5, message.aboutLine6, message.aboutLine7].join(' ')
    ];
    const apples = [[36, 36], [43, 16], [57, 20], [64, 38], [50, 46]]
        .map(([left, top], index) => `<button type="button" class="aboutApple" style="left:${left}%;top:${top}%;--i:${index}" aria-label="${message.aboutPick}">🍎</button>`)
        .join('');

    return `
    <button type="button" class="aboutX" data-about="close" aria-label="${message.aboutClose}">✕</button>
    <header class="aboutSign">
        <h2>${message.appName}</h2>
        <small dir="ltr">${message.appVersion}</small>
    </header>
    <div class="aboutScene">
        <span class="aboutSun" aria-hidden="true">🌞</span>
        <span class="aboutTree" aria-hidden="true">🌳</span>
        ${apples}
        <p class="aboutScore" role="status" data-hint="${message.aboutPick}" data-done="${message.aboutPickedAll}">${message.aboutPick}</p>
    </div>
    <button type="button" class="aboutTalk" data-about="talk" aria-live="polite">
        <span class="aboutWho" aria-hidden="true">🧑‍🌾</span>
        <span class="aboutLines">${story.map((text, index) => `<span${index ? ' hidden' : ''}>${text}</span>`).join('')}</span>
        <span class="aboutNext">${message.aboutNext}</span>
    </button>
    <nav class="aboutLinks">
        <a href="${message.aboutLink1}" target="_blank" rel="noopener noreferrer"><b aria-hidden="true">💻</b>${message.aboutLink1Text}</a>
        <button type="button" data-about="forum"><b aria-hidden="true">💬</b>${message.aboutForum}</button>
        <button type="button" data-about="style"><b aria-hidden="true">🎨</b>${message.sideMenuStyle}</button>
        <button type="button" data-about="install"><b aria-hidden="true">📲</b>${message.sideMenuInstallApp}</button>
    </nav>
    <button type="button" class="aboutDone" data-about="close">${message.aboutClose}</button>
    `;
};
