/** Every tunable number of the greybox, in metres and seconds. Change values here, never inline in the rules. */
export const SETTINGS = {
  seed: 7,
  trackLength: 260,
  halfWidth: 4.5,
  playerRadius: 0.45,

  speedStart: 9,
  speedEnd: 15,
  sideSpeed: 9,
  sideResponse: 0.07,

  firstDangerAt: 34,
  rowSeconds: 1.35,
  gapHalfWidth: 1.45,
  wayMin: 2.0,
  wayMax: 3.0,

  health: 3,
  safeAfterHit: 0.8,
  hitPause: 0.12,
  hitSlow: 0.5,

  rewardChance: 0.8,
  rewardReach: 0.7,
  /** Where a reward sits between two rows: 0 is right after a row, 1 is on top of the next one. */
  rewardEarliest: 0.25,
  rewardLatest: 0.6,
};
