const express = require('express');
const rateLimit = require('express-rate-limit');
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const sharp = require('sharp');
const db = require('../module/database/db');
const { errorLogger } = require('../module/logger');

const publicRouter = express.Router();
const shareRouter = express.Router();
const sharedDirectory = path.resolve(__dirname, '../log/shared-images');
const postsDirectory = path.resolve(__dirname, '../public/img/posts');
const botDirectory = path.resolve(__dirname, '../public/img/photobot');
const maxBytes = 20 * 1024 * 1024;
const formats = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };
const contentTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
let activeShares = 0;

function sameOrigin(req) {
    try {
        const origin = new URL(req.get('origin'));
        const fetchSite = req.get('sec-fetch-site');
        return ['http:', 'https:'].includes(origin.protocol) &&
            origin.host === req.get('host') && origin.protocol === `${req.protocol}:` &&
            (!fetchSite || fetchSite === 'same-origin');
    } catch {
        return false;
    }
}

function sourcePath(post) {
    if (!post || Number(post.user) === 77 || Number(post.user) === 75 || typeof post.img !== 'string') return null;
    let name;
    try {
        name = JSON.parse(post.img);
    } catch {
        return null;
    }
    if (typeof name !== 'string') return null;
    const bot = name.startsWith('../photobot/');
    if (bot) name = name.slice('../photobot/'.length);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,180}\.(?:jpe?g|png|webp|gif)$/i.test(name) ||
        name.includes('..')) return null;
    return path.join(bot ? botDirectory : postsDirectory, name);
}

shareRouter.post('/', rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false
}), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'invalid_origin' });
    const postid = req.body?.postid;
    if (!Number.isSafeInteger(postid) || postid < 1) return res.status(400).json({ error: 'invalid_post' });
    if (activeShares >= 2) return res.status(503).json({ error: 'busy' });
    activeShares++;
    let handle;
    try {
        const posts = await db.dbGetPostById(postid);
        const source = sourcePath(posts[0]);
        if (!source) return res.status(404).json({ error: 'image_not_found' });
        try {
            handle = await fs.open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ELOOP') return res.status(404).json({ error: 'image_not_found' });
            throw error;
        }
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) {
            return res.status(415).json({ error: 'unsupported_image' });
        }
        const image = await handle.readFile();
        if (!image.length || image.length > maxBytes) return res.status(415).json({ error: 'unsupported_image' });
        let metadata;
        try {
            metadata = await sharp(image, { animated: true, limitInputPixels: 40 * 1000 * 1000, failOn: 'warning' }).metadata();
        } catch (error) {
            errorLogger.error(`Forum share image validation failed: ${error.message}`);
            return res.status(415).json({ error: 'unsupported_image' });
        }
        const extension = formats[metadata.format];
        if (!extension || !metadata.width || !metadata.height || (metadata.pages || 1) > 100 ||
            metadata.width * metadata.height > 40 * 1000 * 1000) {
            return res.status(415).json({ error: 'unsupported_image' });
        }
        await fs.mkdir(sharedDirectory, { recursive: true, mode: 0o700 });
        const name = `${randomBytes(32).toString('hex')}.${extension}`;
        const destination = path.join(sharedDirectory, name);
        const output = await fs.open(destination, 'wx', 0o600);
        let complete = false;
        try {
            await output.writeFile(image);
            await output.close();
            complete = true;
        } finally {
            if (!complete) {
                await output.close().catch(error => errorLogger.error(`Forum share close failed: ${error.message}`));
                await fs.unlink(destination).catch(error => errorLogger.error(`Forum share cleanup failed: ${error.message}`));
            }
        }
        res.set('Cache-Control', 'no-store').status(201).json({ path: `/shared-image/${name}` });
    } catch (error) {
        errorLogger.error(`Forum image sharing failed: ${error.stack || error.message}`);
        res.status(500).json({ error: 'share_failed' });
    } finally {
        if (handle) await handle.close().catch(error => errorLogger.error(`Forum image close failed: ${error.message}`));
        activeShares--;
    }
});

publicRouter.get('/:name', async (req, res, next) => {
    const match = /^([a-f0-9]{64})\.(jpg|png|webp|gif)$/.exec(req.params.name);
    if (!match) return res.sendStatus(404);
    let handle;
    try {
        handle = await fs.open(path.join(sharedDirectory, req.params.name), constants.O_RDONLY | constants.O_NOFOLLOW);
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) {
            await handle.close();
            return res.sendStatus(404);
        }
        res.set({
            'Content-Type': contentTypes[match[2]],
            'Content-Length': String(stat.size),
            'Cache-Control': 'no-store',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            'X-Content-Type-Options': 'nosniff',
            'X-Robots-Tag': 'noindex, nofollow'
        });
        const stream = handle.createReadStream();
        stream.on('error', next);
        res.on('close', () => stream.destroy());
        stream.pipe(res);
    } catch (error) {
        if (handle) await handle.close().catch(closeError => errorLogger.error(`Shared image close failed: ${closeError.message}`));
        if (error.code === 'ENOENT' || error.code === 'ELOOP') return res.sendStatus(404);
        next(error);
    }
});

module.exports = { shareRouter, publicRouter };
