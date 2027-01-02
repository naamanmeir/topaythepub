const registry = require('../../public/js/game-registry');
const nameInvite = require('../../public/js/name-invite');
const operations = new Map();

async function scoreRound(db, config, customerId, game, round) {
    const fail = (status, error) => ({ status, body: { error } });
    if (typeof game !== 'string' || !Object.hasOwn(registry.games, game)) return fail(400, 'invalid_game');
    const settings = registry.settings(config.gaming, game);
    if (!settings.enabled) return fail(409, 'game_disabled');
    let context;
    if (game === 'picking') {
        const look = { ...nameInvite.defaults, ...config.nameInvite };
        if (look.pick === 'none') return fail(409, 'game_disabled');
        const progress = (await db.dbGetGameScores(customerId)).find(score => score.game === 'picking');
        context = { pickCount: look.pickCount, pickHearts: look.pickHearts,
            level: look.pickLevels ? progress?.level || 1 : 1 };
    } else context = { productIds: (await db.dbGetProducts()).map(product => Number(product.itemid)) };
    const result = registry.games[game].score(round, settings, context);
    if (!result) return fail(400, 'invalid_round');
    const summary = await db.dbAddGameScore(customerId, game, result);
    if (!summary) return fail(404, 'customer_missing');
    return { status: 200, body: { ...result, ...summary } };
}

exports.record = (db, config, customerId, game, round) => {
    const previous = operations.get(customerId) || Promise.resolve();
    const operation = previous.then(() => scoreRound(db, config, customerId, game, round));
    const tail = operation.then(() => {}, () => {});
    operations.set(customerId, tail);
    tail.then(() => { if (operations.get(customerId) === tail) operations.delete(customerId); });
    return operation;
};
