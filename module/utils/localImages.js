const fs = require('node:fs');
const path = require('node:path');

const imageDirectory = path.resolve(__dirname, '../../public/img');

function existingImage(folder, name) {
    if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\/\\\0]/.test(name)) {
        return null;
    }
    try {
        return fs.statSync(path.join(imageDirectory, folder, name)).isFile()
            ? `/img/${folder}/${encodeURIComponent(name)}`
            : null;
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
    }
}

function productImage(imagePath) {
    if (typeof imagePath !== 'string') return null;
    const name = imagePath.replace(/^\/?img\/items\//, '');
    return existingImage('items', name);
}

function postImage(post) {
    if (post.img == null || post.img === '' || String(post.img) === '0') return null;
    let name;
    try {
        name = JSON.parse(post.img);
    } catch (error) {
        console.error('Invalid post image:', error.message);
        return null;
    }
    if (typeof name !== 'string') {
        console.error('Invalid post image name');
        return null;
    }
    if (name.startsWith('../photobot/')) {
        return existingImage('photobot', name.slice('../photobot/'.length));
    }
    return existingImage(Number(post.user) === 77 ? 'qrCode' : 'posts', name);
}

function backgroundImage(imagePath) {
    if (typeof imagePath !== 'string') return false;
    if (/^https?:\/\//i.test(imagePath)) return true;
    const relative = imagePath.replace(/^\/?img\//, '');
    if (relative === imagePath) return false;
    const parts = relative.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || /[\\\0]/.test(part))) return false;
    try {
        return fs.statSync(path.join(imageDirectory, ...parts)).isFile();
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
        throw error;
    }
}

module.exports = { productImage, postImage, backgroundImage };
