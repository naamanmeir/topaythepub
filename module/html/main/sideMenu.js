exports.buildHtml = function(message, userClass, lang, personal = false) {
    const otherLang = lang === 'en' ? { code: 'he', label: 'עברית' } : { code: 'en', label: 'English' };
    const refreshStyle = !personal && Number(userClass) < 100
        ? `<button type="button" onclick="refreshCss()">${message.sideMenuRefreshCss}</button>` : '';
    const reload = !personal && Number(userClass) < 100
        ? `<button type="button" onclick="refreshPage()">${message.SideMenuRefreshPage}</button>` : '';
    const manage = !personal && Number(userClass) <= 50
        ? `<button type="button" onclick="gotoManagePage()">${message.SideMenuGotoManage}</button>` : '';
    let html = ``;
    html +=
        `
        <div class="sideMenuDiv">
            <button type="button" id="closeSideMenu" class="closeSideMenu" aria-label="${message.sideMenuCloseLabel}">${message.SideMenuCloseSideMenu}</button>
            <button type="button" id="${personal ? 'language' : 'languageButton'}" lang="${otherLang.code}"${personal ? '' : ` onclick="location.assign('./lang/${otherLang.code}')"`}>🌐 ${otherLang.label}</button>
            <button type="button" id="styleButton"${personal ? ' data-text="style"' : ''} onclick="openStylePicker()">${message.sideMenuStyle}</button>
            <button type="button" id="openAbout"${personal ? ' data-text="about"' : ''} onclick="populateAbout()">${message.sideMenuOpenAbout}</button>
            <button type="button" id="${personal ? 'install' : 'installAppButton'}"${personal ? ' data-text="install"' : ' onclick="installApp()"'}>${message.sideMenuInstallApp}</button>
            <button type="button" id="fullScreenButton"${personal ? ' data-text="fullscreen"' : ''} onclick="fullScreenOn()">${message.sideMenuFullScreen}</button>
            ${refreshStyle}
            ${reload}
            ${manage}
            <button type="button"${personal ? ' id="logout" data-text="logout" hidden' : ' onclick="clientLogout()"'}>${message.SideMenuLogOutClient}</button>
        </div>      
    `;
    return html;
};