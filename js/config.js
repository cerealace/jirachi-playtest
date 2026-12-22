// Jirachi's Lost Wishes: the numbers that tune the game, in one place.
// Change a value here, reload, and the game uses it. See DEVELOPING.md.
//
// Careful during the event: OFFICIAL_SEED and the code salt live in main.js. Changing the island,
// the wish placement or the code recipe there breaks every Wish Card that players already have.

export const CONFIG = {
  // ---- the season: one fixed island for everyone until `until`, then every run is a random island (no codes, no prizes).
  // For a new season: pick a new officialSeed and a new until date (and a new code salt in main.js).
  season: { officialSeed: 26122026, until: '2027-02-01T00:00:00+08:00', deadlineLabel: 'Jan 31' },

  // ---- online runs (see KYO-INTEGRATION.md). Leave base empty to keep the game fully offline.
  // e.g. base: 'https://bakumon.net/api/wishhunt'
  api: { base: '', timeoutMs: 6000 },

  // ---- time limit: a run ends at dawn. 30 minutes so casual players have time (was 12)
  nightMinutes: 30,

  // ---- player tools
  light: { cooldown: 30, charge: .75, scare: 5, range: 26 },          // wish light (R): seconds, seconds, seconds, blocks
  grapple: { range: 44, cooldown: 20, reel: 12, pull: 40, cap: 30 },  // Wish Grapple (hold Q)

  // ---- hunters, normal mode (Wish Hunt and Free play)
  // speed multiplier = base + ramp * (min(wishes, 8) / 8)^2 + late * (wishes over 8); same shape for the turn rate
  curve: { base: .58, ramp: .40, late: .025, turnBase: 1.3, turnRamp: 1.0, turnLate: .08 },

  // ---- Impossible mode
  impossible: { mul: 1.5, turn: 4.0, cd: .8, cd7: .4, lightCd: 37.5, grapCd: 25, spawn: [20, 30], burrowAt: 6 },

  // ---- Sack Claus's Present Box
  presentBox: { windup: .35, cooldown: [6, 8], fly: .5 },             // seconds; cooldown is a random range

  // ---- birds you can grapple
  birds: { max: 8, spawnEvery: [1.5, 4], speed: [5.5, 8.5], above: [2.5, 4.5], life: 45, spawnDist: [25, 60] },

  // ---- island decorations (per run)
  decor: { teamCamps: 6, apricornTrees: 7, snowmen: 9, wells: 3, stalls: 3, battleFields: 1, lampPathLength: 70, lampSpacing: 11 },
};
