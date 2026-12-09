require('dotenv').config();
const { InferenceClient } = require('@huggingface/inference');
const botConfig = require('../tools/botConfigStore');
const { saveImage } = require('./imageStorage');

exports.photobotIsBusy = 0;

exports.askForPhoto = async function(mode, input, item) {
    if (mode !== 1 && mode !== 2) throw new Error('Invalid photobot mode');
    if (typeof input !== 'string' || !input.trim()) throw new Error('Photobot prompt is empty');
    const apiKey = botConfig.getSecret('huggingface');
    if (!apiKey) throw new Error('HUGGINGFACE_CIRCULUS not set');

    const settings = botConfig.getSettings().painter;
    const client = new InferenceClient(apiKey);
    const parameters = {};
    if (settings.steps != null) parameters.num_inference_steps = settings.steps;
    if (settings.guidanceScale != null) parameters.guidance_scale = settings.guidanceScale;
    if (settings.width != null) parameters.width = settings.width;
    if (settings.height != null) parameters.height = settings.height;
    const image = await client.textToImage({
        model: settings.model,
        inputs: mode === 2 ? `${input.trim()} ${settings.paintingStyle}` : input.trim(),
        ...(Object.keys(parameters).length ? { parameters } : {})
    });
    return saveImage(image, item);
};
