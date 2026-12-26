exports.buildHtml = function (messageUi,userInfo, userData) {
        let html = ``;
        const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        html += `
            <div class="userInfoCloseButton" id="userPageCloseButton">X</div>
            <div class="windowTop userInfoChips">
            <div class="userInfoChip"><span>${messageUi.userPageName}</span><b>${esc(userInfo.name)}</b></div>
            <div class="userInfoChip"><span>${messageUi.userPageAccount}</span><b>${esc(userInfo.account)}</b></div>
            <div class="userInfoChip"><span>${messageUi.userPageId}</span><b>${esc(userInfo.id)}</b></div>
            </div>
            <div class="userInfoChangeNickDiv">
            <label class="userInfoText" for="userInfoChangeNickText">${messageUi.userPageNick}</label>
            <div class="userInfoNickRow">
            <input type="text" id="userInfoChangeNickText" class="userInfoChangeNickText" value="${esc(userInfo.nick)}" maxlength="30" autocomplete="off">
            <button class="userInfoChangeNickButton" id="userInfoChangeNickButton">${messageUi.userPageNickButtonYes}</button>
            </div>
            </div>`
        html += `<details id="userSpotifyDetails">
            <summary>${esc(messageUi.userPageSpotify)}</summary>
            <p>${esc(messageUi.userPageSpotifyHelp)}</p>
            <form id="userSpotifyForm">
            <label for="userSpotifyInput">${esc(messageUi.userPageSpotify)}</label>
            <input id="userSpotifyInput" type="text" maxlength="500" autocomplete="off">
            <button type="submit">${esc(messageUi.userPageSpotifySave)}</button>
            </form>
            <p id="userSpotifyStatus" role="status" aria-live="polite"
                data-saved="${esc(messageUi.userPageSpotifySaved)}"
                data-invalid="${esc(messageUi.userPageSpotifyInvalid)}"
                data-unavailable="${esc(messageUi.userPageSpotifyUnavailable)}"
                data-error="${esc(messageUi.userPageSpotifyError)}"></p>
            </details>`;
        html += `<div id="userInfoTableDiv" class="userInfoTableDiv">
            <table id="userInfoTable" class="userInfoTable"><tbody>`
        html += `<tr class="tableHead"><th>${messageUi.userPageTableSign}</th><th>${messageUi.userPageTableSum}</th>
            <th>${messageUi.userPageTableDetails}</th><th>${messageUi.userPageTableDate}</th>
            <th>${messageUi.userPageTableId}</th></tr>`
        userData.forEach((order, i) => {
                var bg;
                var sign = order.sign == 1 ? messageUi.userPageOrderSignYes:messageUi.userPageOrderSignNo;                
                let timezone = "Indian/Kerguelen";
                let time = new Date(order.formatted_date).toLocaleString("he-IL", { timeZone: timezone}).slice(0,-3).replace('.2023','');
                bg = `class="${i % 2 === 0 ? 'tableEven' : 'tableOdd'} ${order.sign == 1 ? 'orderSignYes' : 'orderSignNo'}"`;
                html += `<tr ${bg}><td>${sign}</td><td class="orderSum">${order.sum}</td><td>${order.info}</td><td>${time}</td><td>${order.orderid}</td>                
                </tr>`
        });
        html += `</tbody></table></div>`;
        html += `<div id="windowButtons">
                <div class="windowButton yes row" id="closeWindowButton">${messageUi.userPageButtonCloseWindow}</div>
                <div class="windowButton no row" id="deleteOrderButton">${messageUi.userPageButtonDeleteOrder}</div>
                </div>`;        
        return html;
};