function createMessageSender(sessionStore) {
    return async action => {
        const db = require('../database/db');
        const events = require('../../routes/router_client_events');
        if (action.destination === 'board') {
            await db.dbInsertManagePost(action.text, 5, 0, 1, 0);
            events.sendEvents('reloadPosts');
        } else if (action.destination === 'broadcast') {
            const recipients = await require('../../routes/router_manage_status').getMessageRecipients(sessionStore);
            const ids = new Set(recipients.map(recipient => recipient.id));
            const sent = await events.sendEventTo({ type: 'message', text: action.text }, client => ids.has(client.id));
            if (!sent) throw new Error('No connected displays');
        } else if (action.destination === 'ticker') {
            const sent = await events.sendEventTo({ type: 'ticker', text: action.text },
                client => client.shop || client.personal);
            if (!sent) throw new Error('No connected displays');
        } else {
            throw new Error('Invalid message destination');
        }
    };
}

module.exports = { createMessageSender };
