const userWindowConfig = require('../../tools/userWindowConfig');
const gameScores = require('./userGameScores');
const userAccount = require('../../../public/js/user-account');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function infoCard(messageUi, userInfo, look) {
    return userAccount.infoCard(messageUi, userInfo, look, gameScores.buildHtml(messageUi, userInfo.gameScores, look));
}

function historyTable(messageUi, userData, look) {
    return userAccount.historyTable(messageUi, userData.map(order => ({
        id: order.orderid, sign: order.sign, sum: order.sum, info: order.info, time: order.formatted_date
    })), look);
}

exports.buildHtml = function (messageUi, userInfo, userData, settings) {
        const look = userWindowConfig.resolve(settings);
        let html = `
            <div class="userInfoCloseButton" id="userPageCloseButton">X</div>
            ${infoCard(messageUi, userInfo, look)}
            <div class="userInfoActions">
            <div id="userRgbPicker" data-title="${esc(messageUi.userPageColor)}"
                data-save="${esc(messageUi.userPageColorSave)}" data-default="${esc(messageUi.userPageColorDefault)}"
                data-saved="${esc(messageUi.userPageColorSaved)}" data-error="${esc(messageUi.userPageColorError)}"></div>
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
        html += historyTable(messageUi, userData, look);
        html += `<div id="windowButtons">
                <div class="windowButton yes row" id="closeWindowButton">${messageUi.userPageButtonCloseWindow}</div>
                <div class="windowButton no row" id="deleteOrderButton">${messageUi.userPageButtonDeleteOrder}</div>
                </div>`;        
        return html;
};