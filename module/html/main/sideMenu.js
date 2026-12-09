exports.buildHtml = function(message) {
    let html = ``;
    html +=
        `
        <div class="sideMenuDiv">
            <button type="button" id="closeSideMenu" class="closeSideMenu" aria-label="${message.sideMenuCloseLabel}">${message.SideMenuCloseSideMenu}</button>
            <button type="button" id="openAbout" onclick="populateAbout()">${message.sideMenuOpenAbout}</button>
            <button type="button" id="installAppButton" onclick="installApp()">${message.sideMenuInstallApp}</button>
            <button type="button" id="fullScreenButton" onclick="fullScreenOn()">${message.sideMenuFullScreen}</button>
            <button type="button" onclick="refreshCss()">${message.sideMenuRefreshCss}</button>
            <button type="button" onclick="refreshPage()">${message.SideMenuRefreshPage}</button>
            <button type="button" onclick="gotoManagePage()">${message.SideMenuGotoManage}</button>
            <button type="button" onclick="clientLogout()">${message.SideMenuLogOutClient}</button>
        </div>      
    `;
    return html;
};