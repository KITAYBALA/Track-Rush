/* Ranked progression is shared by the game UI and the match service. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RankedRules = factory();
})(globalThis, function () {
  'use strict';

  const TIERS = Object.freeze(['Aluminium', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Champion']);
  const DIVISIONS = Object.freeze(['III', 'II', 'I']);
  const PLACEMENT_GAMES = 5;
  const STARS_PER_DIVISION = 3;
  const MAX_RANK_INDEX = TIERS.length * DIVISIONS.length - 1;
  const placementRanks = [0, 1, 2, 3, 6, 9];

  function initial() {
    return { placementGames: 0, placementWins: 0, rankIndex: null, stars: 0 };
  }

  function applyResult(state, result) {
    if (result !== 'win' && result !== 'loss') throw new TypeError('Expected a win or loss');
    const won = result === 'win';
    if (state.rankIndex === null) {
      const placementGames = state.placementGames + 1;
      const placementWins = state.placementWins + Number(won);
      const rankIndex = placementGames === PLACEMENT_GAMES ? placementRanks[placementWins] : null;
      return { placementGames, placementWins, rankIndex, stars: 0 };
    }

    let { rankIndex, stars } = state;
    if (won) {
      stars++;
      if (stars === STARS_PER_DIVISION && rankIndex < MAX_RANK_INDEX) {
        rankIndex++;
        stars = 0;
      }
    } else if (stars > 0) {
      stars--;
    } else if (rankIndex > 0) {
      rankIndex--;
      stars = STARS_PER_DIVISION - 1;
    }
    return { placementGames: state.placementGames, placementWins: state.placementWins, rankIndex, stars };
  }

  function describe(state) {
    if (state.rankIndex === null) return 'Unranked';
    const tier = TIERS[Math.floor(state.rankIndex / DIVISIONS.length)];
    return tier + ' ' + DIVISIONS[state.rankIndex % DIVISIONS.length];
  }

  return Object.freeze({
    TIERS, DIVISIONS, PLACEMENT_GAMES, STARS_PER_DIVISION, MAX_RANK_INDEX,
    initial, applyResult, describe,
  });
});
