'use strict';

const db = require('../database/db');
const auditLog = require('./auditLog');
let running = false;

async function run() {
    if (running) return;
    running = true;
    try {
        for (let i = 0; i < 50; i++) {
            let delivered;
            try {
                delivered = await db.dbRunNextPersonalSchedule();
            } catch (error) {
                try {
                    await auditLog.recordAction({ action: '/jobs/personal-automation', outcome: 'failed' });
                } catch (auditError) {
                    throw new AggregateError([error, auditError], 'Personal automation and audit failed');
                }
                throw error;
            }
            if (!delivered) return;
            await auditLog.recordAction({ action: '/jobs/personal-automation', outcome: 'succeeded' });
        }
    } finally {
        running = false;
    }
}

function start() {
    const tick = () => run().catch(error => console.error('Personal automation scheduler failed:', error));
    tick();
    const timer = setInterval(tick, 30000);
    timer.unref();
    return timer;
}

module.exports = { start, run };
