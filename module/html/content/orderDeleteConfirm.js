exports.buildHtml = function (messageClient,messageUi,userInfo,orderInfo) {    
    let html = ``;
    const backButton = `
            <div id="windowButtons">
            <button id="deleteOrderConfirmButtonNo">${messageUi.deleteorderConfirmButtonBack}</button>
            </div>
            `;
    if (!orderInfo.orderId) {
        return `<div id="deleteOrderConfirmWindow"><p>${messageClient.orderDeleteNone}</p>${backButton}</div>`;
    }
    const paid = orderInfo.sign != 0;
        html +=
            `
            <div id="deleteOrderConfirmWindow">
            <div>
            ${paid ? `<p><b>${messageClient.orderDeletePaid}</b></p>` : ''}
            <p>${paid ? messageUi.deleteorderPaidDate : messageUi.deleteorderConfirmDate} ${orderInfo.time}<p>
            <p>${messageUi.deleteorderConfirmInfo} ${orderInfo.info}<p>
            <p>${messageUi.deleteorderConfirmSum} ${messageUi.orderConfirmCurrency}${orderInfo.sum}<p>
            <p>${messageUi.deleteorderConfirmAccount} ${userInfo.account}<p>
            <p>${messageUi.deleteorderConfirmClient} ${userInfo.name}<p>
            </div>
            `
        if(paid){
            html += backButton;
        }else{
            html += 
            `
            <div id="windowButtons">
            <button id="deleteOrderConfirmButtonNo">${messageUi.deleteorderConfirmButtonNo}</button>
            <button id="deleteOrderConfirmButtonYes">${messageUi.deleteorderConfirmButtonYes}</button>
            </div>
            `
        };        
        html += `</div>`
    return html;
};
