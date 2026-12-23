function hasValidSession(session) {
    if (!session || typeof session.userid !== 'string' || !session.userid.trim()) return false;
    const userclass = session.userclass;
    if (typeof userclass !== 'number' && (typeof userclass !== 'string' || !userclass.trim())) return false;
    const value = Number(userclass);
    return Number.isInteger(value) && value >= 0 && value <= 100;
}

function sessionClass(limit) {
    return function (req, res, next) {
        if (!hasValidSession(req.session)) {
            return res.redirect('/login');
        }
        if (Number(req.session.userclass) > limit) {
            return res.redirect('/');
        }
        return next();
    };
}

sessionClass.hasValidSession = hasValidSession;
module.exports = sessionClass;
