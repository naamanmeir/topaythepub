exports.buildHtml = function (messageUi,userInfo, userData) {
        let html = ``;
        const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        html += `
            <div class="userInfoCloseButton" id="userPageCloseButton">X</div>
            <div class="windowTop userInfoChips">
            <div class="userInfoChip"><span>${messageUi.userPageName}</span><b>${esc(userInfo.name)}</b></div>
            <div class="userInfoChip"><span>${messageUi.userPageAccount}</span><b>${esc(userInfo.account)}</b></div>
            <div class="userInfoChip"><span>${messageUi.userPageId}</span><b>${esc(userInfo.id)}</b></div>
            <div id="userRgbPicker" data-title="${esc(messageUi.userPageColor)}"
                data-save="${esc(messageUi.userPageColorSave)}" data-default="${esc(messageUi.userPageColorDefault)}"
                data-saved="${esc(messageUi.userPageColorSaved)}" data-error="${esc(messageUi.userPageColorError)}"></div>
            </div>
            <div class="userInfoActions">
            <details class="userInfoPop nickPop" name="accountEdit">
            <summary>${messageUi.userPageNickButtonYes}</summary>
            <div class="userInfoPopPanel userInfoChangeNickDiv">
            <div class="userInfoNickRow">
            <label class="userInfoText" for="userInfoChangeNickText">${messageUi.userPageNick}</label>
            <input type="text" id="userInfoChangeNickText" class="userInfoChangeNickText" value="${esc(userInfo.nick)}" maxlength="30" autocomplete="off">
            <button class="userInfoChangeNickButton" id="userInfoChangeNickButton">${messageUi.userPageNickButtonYes}</button>
            </div>
            </div>
            </details>`
        html += `<details class="userInfoPop playlistPop" name="accountEdit">
            <summary>${esc(messageUi.userPageSpotify)}</summary>
            <div class="userInfoPopPanel">
            <form id="userSpotifyForm" class="userInfoNickRow">
            <label for="userSpotifyInput">${esc(messageUi.userPageSpotify)}</label>
            <input id="userSpotifyInput" class="userInfoChangeNickText" type="text" maxlength="500" autocomplete="off" placeholder="${esc(messageUi.userPageSpotify)}" dir="ltr" disabled>
            <select id="userSpotifyPreference" aria-label="${esc(messageUi.userPageSpotifyPreference)}" disabled>
                <option value="share">${esc(messageUi.userPageSpotifyShare)}</option>
                <option value="takeover">${esc(messageUi.userPageSpotifyTakeover)}</option>
            </select>
            <button type="submit" class="userInfoChangeNickButton" disabled>${esc(messageUi.userPageSpotifySave)}</button>
            </form>
            <p id="userSpotifyStatus" class="userInfoFieldStatus" role="status" aria-live="polite"
                data-saved="${esc(messageUi.userPageSpotifySaved)}"
                data-invalid="${esc(messageUi.userPageSpotifyInvalid)}"
                data-unavailable="${esc(messageUi.userPageSpotifyUnavailable)}"
                data-owner="${esc(messageUi.userPageSpotifyOwnerMismatch)}"
                data-load-error="${esc(messageUi.userPageSpotifyLoadError)}"
                data-error="${esc(messageUi.userPageSpotifyError)}"></p>
            </div>
            </details>
            </div>
            `;
        html += `<div id="userInfoTableDiv" class="userInfoTableDiv">
            <table id="userInfoTable" class="userInfoTable"><tbody>`
        html += `<tr class="tableHead"><th>${messageUi.userPageTableSign}</th><th>${messageUi.userPageTableSum}</th>
            <th>${messageUi.userPageTableDetails}</th><th>${messageUi.userPageTableDate}</th>
            <th>${messageUi.userPageTableId}</th></tr>`
        userData.forEach((order, i) => {
                var bg;
                var sign = order.sign == 1 ? messageUi.userPageOrderSignYes:messageUi.userPageOrderSignNo;                
                // Already in the system time zone; only reorder to day.month.year.
                let time = String(order.formatted_date).replace(/^(\d{4})-(\d\d)-(\d\d) /, '$3.$2.$1, ');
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