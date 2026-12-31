async function isCurrent(session) {
    const { staffUserId, staffSessionVersion, userid, userclass, qrLoginId, qrVisitId } = session;
    // QR visitors are client users only (class 100), for as long as their link and visit allow.
    if (qrLoginId !== undefined) {
        if (!Number.isSafeInteger(qrLoginId) || qrLoginId <= 0 || userid !== require('../tools/qrLogin').USERNAME ||
            !Number.isSafeInteger(qrVisitId) || qrVisitId <= 0 || Number(userclass) !== 100) return false;
        const visit = await require('../database/db').dbGetQrVisit(qrVisitId);
        return Boolean(visit && Number(visit.link_id) === qrLoginId && !Number(visit.ended) &&
            Number(visit.within_time) && require('../tools/qrLogin').linkState(visit) === 'active');
    }
    if (!Number.isSafeInteger(staffUserId) || staffUserId <= 0 ||
        !Number.isSafeInteger(staffSessionVersion) || staffSessionVersion < 0) return false;
    const current = await require('../database/db').getStaffSessionState(staffUserId);
    return Boolean(current && current.user === userid && Number(current.class) === Number(userclass) &&
        Number(current.session_version) === staffSessionVersion);
}

function streamWriter(req, res) {
    const session = req.session;
    const identity = session?.userid ? {
        userid: session.userid, userclass: session.userclass,
        staffUserId: session.staffUserId, staffSessionVersion: session.staffSessionVersion
    } : null;
    let pending = Promise.resolve();
    return payload => {
        const write = async () => {
            if (res.destroyed || res.writableEnded) return false;
            if (identity) {
                if (!req.sessionStore || typeof req.sessionStore.get !== 'function') {
                    throw new Error('Staff session store is unavailable');
                }
                const stored = await new Promise((resolve, reject) =>
                    req.sessionStore.get(req.sessionID, (error, value) => error ? reject(error) : resolve(value)));
                if (!stored || stored.userid !== identity.userid || stored.userclass !== identity.userclass ||
                    stored.staffUserId !== identity.staffUserId || stored.staffSessionVersion !== identity.staffSessionVersion ||
                    !await isCurrent(stored)) {
                    res.end();
                    return false;
                }
            }
            if (res.destroyed || res.writableEnded) return false;
            res.write(payload);
            return true;
        };
        pending = pending.then(write).catch(error => {
            res.destroy();
            throw error;
        });
        return pending;
    };
}

module.exports = { isCurrent, streamWriter };
