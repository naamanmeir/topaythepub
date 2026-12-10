const { productImage } = require('../../utils/localImages');

exports.buildHtml = function (messageUi,array) {
    let html = ``;
    array.forEach(item => {
        html +=
            `
        <button type="button"
        class="item" id="item${item.itemid}"
        onclick="addItem(${item.itemid})">
        <itemName>${item.itemname}</itemName>
        `        
        if(item.price>0){
            html +=`
            <itemPrice>${messageUi.orderConfirmCurrency}${item.price}</itemPrice>
            `;
        }else{
            html +=`
            <itemPrice></itemPrice>
            `;
        }
        const imageUrl = productImage(item.itemimgpath);
        html +=`
        ${imageUrl ? `<img src="${imageUrl}">` : ''}
        <span class="itemCount" id="itemCount${item.itemid}" aria-live="polite"></span>
        </button>
        
        `;

    });
    return html;
};