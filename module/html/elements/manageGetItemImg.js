exports.buildHtml = function (images) {
    return images.map(image => {
        const filename = typeof image === 'string' ? image : image.name;
        const modified = typeof image === 'string' ? '' : image.modified;
        const bytes = typeof image === 'string' ? '' : image.bytes;
        const escaped = filename.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<button type="button" class="imgSelector" data-filename="${escaped}" data-modified="${modified}" data-bytes="${bytes}" aria-label="${escaped}" title="${escaped}" aria-pressed="false"><img src="/img/items/${encodeURIComponent(filename)}" alt=""></button>`;
    }).join('');
};


