const { productImage } = require('../../utils/localImages');
const { escapeHtml } = require('../messageBoard/boardTools');

exports.buildHtml = function (messageUi,userInfo, orderData, orderPriceSum) {

    // console.log("REQUEST ORDER CONFIRM MODULE START");
    const items = orderData.map(([quantity, name, price, sum, imagePath]) => {
        const imageUrl = productImage(imagePath);
        return `<li class="orderConfirmItem">
            <span class="orderConfirmImage">${imageUrl ? `<img src="${imageUrl}" alt="">` : ''}</span>
            <span class="orderConfirmDetails">
                <strong>${quantity} × ${escapeHtml(name)}</strong>
                <small>${messageUi.orderConfirmPrice} ${messageUi.orderConfirmCurrency}${price}</small>
            </span>
            <strong class="orderConfirmLineSum">${messageUi.orderConfirmCurrency}${sum}</strong>
        </li>`;
    }).join('');
    return `
        <div id="OrderConfirmWindow">
            <button type="button" id="orderConfirmCloseButton" aria-label="${messageUi.orderConfirmButtonNo}">×</button>
            <header class="orderConfirmHeader">
                <h2>${messageUi.orderConfirmTitle}</h2>
                <p>${messageUi.orderConfirmHello} ${escapeHtml(userInfo.nick)}</p>
                <p class="orderConfirmLead">${messageUi.orderConfirmPleaseAprove}</p>
            </header>
            <ul class="orderConfirmItems">${items}</ul>
            <div class="orderConfirmTotal">
                <span>${messageUi.orderConfirmTotalSum}</span>
                <strong>${messageUi.orderConfirmCurrency}${orderPriceSum}</strong>
            </div>
            <p class="orderConfirmAccount">
                <span>${messageUi.orderConfirmToName} ${escapeHtml(userInfo.name)}</span>
                <span>${messageUi.orderConfirmToAccount} ${escapeHtml(userInfo.account)}</span>
            </p>
            <div id="windowButtons">
                <button id="orderConfirmButtonYes">${messageUi.orderConfirmButtonYes}</button>
                <button id="orderConfirmButtonNo">${messageUi.orderConfirmButtonNo}</button>
            </div>
        </div>`;
};