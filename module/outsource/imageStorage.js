const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');

exports.saveImage = async function(image, item) {
    const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
    const extension = extensions[image.type];
    if (!extension) throw new Error(`Unexpected photobot response type: ${image.type}`);
    const buffer = Buffer.from(await image.arrayBuffer());
    if (!buffer.length) throw new Error('Photobot returned an empty image');
    const name = `${randomUUID()}${extension}`;
    const photoDir = path.join(__dirname, '../../public/img/photobot');
    await fs.mkdir(photoDir, { recursive: true });
    await fs.writeFile(path.join(photoDir, name), buffer, { flag: 'wx' });
    if (item === 1) {
        const itemDir = path.join(__dirname, '../../public/img/items');
        await fs.mkdir(itemDir, { recursive: true });
        await fs.writeFile(path.join(itemDir, name), buffer, { flag: 'wx' });
    }
    return `../photobot/${name}`;
};
