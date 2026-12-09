const { EventEmitter } = require('events');

// Server-side changes publish a bare event name; router_manage forwards it to open admin pages.
const adminEvents = new EventEmitter();

exports.notify = name => adminEvents.emit('change', name);
exports.onChange = listener => adminEvents.on('change', listener);
