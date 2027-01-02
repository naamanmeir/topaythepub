const { productImage } = require('../../utils/localImages');
const orderConfirm = require('../../../public/js/order-confirm');

exports.buildHtml = function (messageUi,userInfo, orderData, orderPriceSum) {

    const items = orderData.map(([quantity, name, price, sum, imagePath]) =>
        ({ quantity, name, price, sum, image: productImage(imagePath) }));
    return orderConfirm.buildHtml(messageUi, userInfo, items, orderPriceSum);
};