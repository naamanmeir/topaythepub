const gameRegistry = require('../../../public/js/game-registry');

const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

exports.buildHtml = function (messageUi, scores, look) {
    if (!look.showGameScores) return '';
    const badges = (scores || []).filter(score => score.rounds > 0 && Object.hasOwn(gameRegistry.games, score.game)).map(score => {
        const game = gameRegistry.games[score.game];
        const stat = (label, value) => `<span class="userGameStat"><span>${esc(label)}</span><b dir="ltr">${esc(value.toLocaleString('en-US'))}</b></span>`;
        return `<span class="userGameBadge">
            <svg class="userGameIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                <path d="M7 4h10v5a5 5 0 0 1-10 0V4Zm0 2H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4M12 14v5m-4 1h8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span class="userGameName">${esc(messageUi[game.labelKey] || game.title)}</span>
            ${look.gameScoreDetails !== 'total' ? stat(messageUi.userGameBest, score.best) : ''}
            ${look.gameScoreDetails !== 'best' ? stat(messageUi.userGameTotal, score.total) : ''}
            ${look.showGameRounds ? stat(messageUi.userGameRounds, score.rounds) : ''}
            ${look.showGameLevel && score.game === 'picking' ? stat(messageUi.userGameLevel, score.level) : ''}
            </span>`;
    }).join('');
    return badges ? `<div class="userGameScores" aria-label="${esc(messageUi.userGameScores)}">${badges}</div>` : '';
};
