const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const formidable = require('formidable');
const sharp = require('sharp');
const { errorLogger } = require('../../logger');

const maxBytes = 20 * 1024 * 1024;
const maxRequestBytes = maxBytes + 64 * 1024;
const maxPixels = 40 * 1000 * 1000;
const maxFrames = 100;
const outputDirectory = path.resolve(__dirname, '../../../public/img/posts');
let activeUploads = 0;
const maxConcurrentUploads = 2;

class UploadError extends Error {
    constructor(status, code, cause) {
        super(code, { cause });
        this.status = status;
        this.code = code;
    }
}

function parseUpload(req, uploadDir) {
    return new Promise((resolve, reject) => {
        const form = formidable({
            uploadDir,
            maxFileSize: maxBytes,
            maxFields: 1,
            maxFieldsSize: 4096,
            allowEmptyFiles: false,
            enabledPlugins: ['multipart']
        });
        let fileCount = 0;
        form.on('progress', received => {
            if (received > maxRequestBytes) throw new UploadError(413, 'too_large');
        });
        const onPart = form.onPart.bind(form);
        form.onPart = part => {
            if (part.mimetype && (++fileCount !== 1 || part.name !== 'img')) {
                throw new UploadError(400, 'invalid');
            }
            onPart(part);
        };
        form.parse(req, (error, fields, files) => {
            if (error) {
                if (error instanceof UploadError) return reject(error);
                if (error.httpCode === 413) return reject(new UploadError(413, 'too_large', error));
                if (error.code >= 1000 && error.code <= 1014) return reject(new UploadError(400, 'invalid', error));
                return reject(error);
            }
            if (fileCount !== 1 || !files.img || typeof fields.post !== 'string' ||
                fields.post.length > 400 || Object.keys(fields).some(key => key !== 'post')) {
                return reject(new UploadError(400, 'invalid'));
            }
            resolve({ file: files.img, post: fields.post });
        });
    });
}

async function optimizeImage(file) {
    const options = { animated: true, limitInputPixels: maxPixels, failOn: 'warning' };
    const handle = await fs.open(file.filepath, 'r');
    let header;
    try {
        const buffer = Buffer.alloc(12);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        header = buffer.subarray(0, bytesRead);
    } finally {
        await handle.close();
    }
    const validHeader = header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
        header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
        ['GIF87a', 'GIF89a'].includes(header.subarray(0, 6).toString('ascii')) ||
        (header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP');
    if (!validHeader) throw new UploadError(415, 'unsupported');
    let metadata;
    try {
        metadata = await sharp(file.filepath, options).metadata();
    } catch (error) {
        if (error.message.includes('Input image exceeds pixel limit')) {
            throw new UploadError(413, 'too_large', error);
        }
        throw new UploadError(415, 'unsupported', error);
    }
    if (!['jpeg', 'png', 'webp', 'gif'].includes(metadata.format)) {
        throw new UploadError(415, 'unsupported');
    }
    if (!metadata.width || !metadata.height || (metadata.pages || 1) > maxFrames ||
        metadata.width * metadata.height > maxPixels) {
        throw new UploadError(413, 'too_large');
    }
    try {
        let image = sharp(file.filepath, options);
        if (metadata.orientation && metadata.orientation !== 1) image = image.autoOrient();
        const resized = image.resize(2048, 2048, { fit: 'inside', withoutEnlargement: true });
        let output = await resized.clone().webp({ quality: 82, alphaQuality: 100, effort: 4 }).toBuffer();
        if (metadata.format !== 'jpeg') {
            const lossless = await resized.clone().webp({ lossless: true, effort: 4 }).toBuffer();
            if (lossless.length <= maxBytes && lossless.length <= output.length * 1.25) output = lossless;
        }
        if (output.length > maxBytes) throw new UploadError(413, 'too_large');
        return output;
    } catch (error) {
        if (error instanceof UploadError) throw error;
        throw new UploadError(415, 'unsupported', error);
    }
}

async function removeFile(file) {
    try {
        await fs.unlink(file);
    } catch (error) {
        if (error.code !== 'ENOENT') errorLogger.error(`Forum image cleanup failed: ${error.message}`);
    }
}

exports.receiveImage = async function (req, insertPost) {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        throw new UploadError(403, 'invalid_origin', error);
    }
    const fetchSite = req.get('sec-fetch-site');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.get('host') ||
        (fetchSite && fetchSite !== 'same-origin')) {
        throw new UploadError(403, 'invalid_origin');
    }
    if (Number(req.get('content-length')) > maxRequestBytes) throw new UploadError(413, 'too_large');
    if (activeUploads >= maxConcurrentUploads) throw new UploadError(503, 'busy');
    activeUploads++;
    let tempDir;
    try {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'forum-image-'));
        const { file, post } = await parseUpload(req, tempDir);
        const image = await optimizeImage(file);
        const name = `${randomUUID()}.webp`;
        const destination = path.join(outputDirectory, name);
        await fs.mkdir(outputDirectory, { recursive: true });
        try {
            await fs.writeFile(destination, image, { flag: 'wx' });
        } catch (error) {
            if (error.code !== 'EEXIST') await removeFile(destination);
            throw error;
        }
        try {
            await insertPost(post, JSON.stringify(name));
        } catch (error) {
            await removeFile(destination);
            throw error;
        }
        return post;
    } finally {
        try {
            if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
        } catch (error) {
            errorLogger.error(`Forum upload temporary file cleanup failed: ${error.message}`);
        } finally {
            activeUploads--;
        }
    }
};

exports.respondToError = function (res, error) {
    if (error instanceof UploadError) {
        errorLogger.error(`Forum image rejected: ${error.code}${error.cause ? `: ${error.cause.message}` : ''}`);
        return res.status(error.status).json({ error: error.code });
    }
    errorLogger.error(`Forum image upload failed: ${error.stack || error.message || error}`);
    return res.status(500).json({ error: 'failed' });
};
