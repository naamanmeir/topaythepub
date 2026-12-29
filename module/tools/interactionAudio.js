// Returns the number of connected screens that received the clip.
function createAudioPlayer(sessionStore, { library = require('./audioLibrary'), clips = require('./audioClips'),
    events, recipients } = {}) {
    return async (action, { sessionId, manual } = {}) => {
        const data = await library.read(action.audioId);
        if (!data) throw Object.assign(new Error('Missing audio clip'), { code: 'MISSING_AUDIO' });
        const clientEvents = events || require('../../routes/router_client_events');
        const getRecipients = recipients || require('../../routes/router_manage_status').getMessageRecipients;
        const eligible = new Set((await getRecipients(sessionStore)).map(client => client.id));
        // A manual test has no originating device, so it plays on the kiosks instead.
        const target = action.target === 'source' && manual ? 'kiosk' : action.target;
        const connections = clientEvents.getConnectedClients().filter(client => eligible.has(client.id) && (
            target === 'all' ||
            (target === 'kiosk' && !client.personal) ||
            (target === 'source' && Boolean(sessionId) && client.sessionId === sessionId) ||
            (target === 'customers' && client.personal && action.customerIds.includes(client.customerId))));
        if (!connections.length) return 0;
        const wanted = new Set(connections.map(client => client.id));
        const clip = clips.share(data, connections.map(client =>
            `${client.personal ? 'personal' : 'staff'}:${client.sessionId}`));
        return clientEvents.sendEventTo({ type: 'sound', clip }, client => wanted.has(client.id));
    };
}

module.exports = { createAudioPlayer };
