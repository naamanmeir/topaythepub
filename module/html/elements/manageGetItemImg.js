exports.buildHtml = function (images) {
    return images.map(filename => {
        const escaped = filename.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<button type="button" class="imgSelector" data-filename="${escaped}" aria-label="${escaped}" aria-pressed="false"><img src="/img/items/${encodeURIComponent(filename)}" alt=""></button>`;
    }).join('');
};


