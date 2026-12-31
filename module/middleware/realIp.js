const net = require('net');

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

// The local nginx sets X-Real-IP; remote peers could forge it, so they are ignored.
module.exports = function realIp(req, res, next) {
    const address = req.headers['x-real-ip'];
    if (LOOPBACK.includes(req.socket.remoteAddress) && net.isIP(address || '')) {
        // Replaces any client-supplied chain, so req.ip cannot be spoofed through the proxy.
        req.headers['x-forwarded-for'] = address;
    }
    next();
};
