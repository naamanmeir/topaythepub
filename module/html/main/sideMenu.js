exports.buildHtml = function(message, userClass, lang) {
    const otherLang = lang === 'en' ? { code: 'he', label: 'עברית' } : { code: 'en', label: 'English' };
    const refreshStyle = Number(userClass) < 100
        ? `<button type="button" onclick="refreshCss()">${message.sideMenuRefreshCss}</button>` : '';
    const reload = Number(userClass) < 100
        ? `<button type="button" onclick="refreshPage()">${message.SideMenuRefreshPage}</button>` : '';
    const manage = Number(userClass) <= 50
        ? `<button type="button" onclick="gotoManagePage()">${message.SideMenuGotoManage}</button>` : '';
    let html = ``;
    html +=
        `
        <div class="sideMenuDiv">
            <button type="button" id="closeSideMenu" class="closeSideMenu" aria-label="${message.sideMenuCloseLabel}">${message.SideMenuCloseSideMenu}</button>
            <button type="button" id="languageButton" lang="${otherLang.code}" onclick="location.assign('./lang/${otherLang.code}')">🌐 ${otherLang.label}</button>
            <button type="button" id="openAbout" onclick="populateAbout()">${message.sideMenuOpenAbout}</button>
            <button type="button" id="installAppButton" onclick="installApp()">${message.sideMenuInstallApp}</button>
            <button type="button" id="fullScreenButton" onclick="fullScreenOn()">${message.sideMenuFullScreen}</button>
            ${refreshStyle}
            ${reload}
            ${manage}
            <button type="button" onclick="clientLogout()">${message.SideMenuLogOutClient}</button>
        </div>      
    `;
    return html;
};