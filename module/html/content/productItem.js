const { productImage } = require('../../utils/localImages');
const productCard = require('../../../public/js/product-card');

exports.buildHtml = function (messageUi,array) {
    const labels = { add: messageUi.productAddLabel, remove: messageUi.productRemoveLabel, currency: messageUi.orderConfirmCurrency };
    return array.map(item => productCard.buildHtml({
        id: item.itemid, name: item.itemname, price: item.price, image: productImage(item.itemimgpath)
    }, labels)).join('');
};