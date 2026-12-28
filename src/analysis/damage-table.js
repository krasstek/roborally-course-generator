// Measured damage cost table (study calibration-output/studies/2026-12-21-damage-sim,
// install step 2, 2026-12-22). Replaces the clog curve and the SPAM supply charge as the
// price of damage: whole-race simulations on the golden courses give the registers lost per
// turn spent in each damage state (SPAM owned x Haywires waiting in registers), for hand 9
// and hand 7, with SPAM held in hand, hold-or-play and voluntary Shutdowns included.
// Rule variants that change what damage does are measured multipliers on that cost, taken
// against the plain rules on the same damage, so the app tracks SPAM with plain-rules
// bookkeeping (getDamageTableDynamicsOptions) and multiplies once.
import { DAMAGE_TABLE_DATA } from "./damage-table-data.js";

const SPAM_POINTS = DAMAGE_TABLE_DATA.spamPoints;

function getHandTable(handSize) {
  return DAMAGE_TABLE_DATA.hands[String(handSize <= 7 ? 7 : 9)];
}

function interpolate(points, values, x) {
  if (x <= points[0]) return values[0];
  for (let i = 1; i < points.length; i += 1) {
    if (x <= points[i]) {
      const t = (x - points[i - 1]) / (points[i] - points[i - 1]);
      return values[i - 1] + t * (values[i] - values[i - 1]);
    }
  }
  // Past the last point: extend the last segment's slope (more SPAM keeps costing more).
  const n = points.length;
  const slope = (values[n - 1] - values[n - 2]) / (points[n - 1] - points[n - 2]);
  return values[n - 1] + Math.max(0, slope) * (x - points[n - 1]);
}

// Registers lost in a turn that starts with `spamOwned` SPAM in the player's cards (expected
// count) and the Haywire count distribution `haywireDistribution` ([P(0), P(1), ...]).
export function getDamageTableTurnRE(spamOwned, haywireDistribution, handSize = 9) {
  const table = getHandTable(handSize);
  const spam = Math.max(0, Number(spamOwned) || 0);
  const dist = Array.isArray(haywireDistribution) && haywireDistribution.length
    ? haywireDistribution
    : [1];
  let cost = 0;
  let mass = 0;
  for (let h = 0; h < dist.length; h += 1) {
    const p = Math.max(0, Number(dist[h]) || 0);
    if (p <= 0) continue;
    const column = table.cost[Math.min(h, table.cost.length - 1)];
    cost += p * Math.max(0, interpolate(SPAM_POINTS, column, spam));
    mass += p;
  }
  const routeScale = Number(DAMAGE_TABLE_DATA.routeScale?.[String(handSize <= 7 ? 7 : 9)]) || 1;
  return mass > 0 ? routeScale * cost / mass : 0;
}

// Expected SPAM the player removes in such a turn (plays with chains, Shutdowns, reboots),
// from the same simulations.
export function getDamageTableTurnSpamRemoved(spamOwned, haywireDistribution, handSize = 9) {
  const table = getHandTable(handSize);
  if (!table.removed) return null;
  const spam = Math.max(0, Number(spamOwned) || 0);
  const dist = Array.isArray(haywireDistribution) && haywireDistribution.length
    ? haywireDistribution
    : [1];
  let removed = 0;
  let mass = 0;
  for (let h = 0; h < dist.length; h += 1) {
    const p = Math.max(0, Number(dist[h]) || 0);
    if (p <= 0) continue;
    const column = table.removed[Math.min(h, table.removed.length - 1)];
    removed += p * Math.max(0, interpolate(SPAM_POINTS, column, spam));
    mass += p;
  }
  return Math.min(spam, mass > 0 ? removed / mass : 0);
}

// Damage-cost multiplier of the rule variants (measured at route damage, against the plain
// rules on the same damage). Combined by product, except that Less Foreshadowing adds
// nothing on top of Shared Deck (measured: 4 players x1.55 alone, x1.51 with both).
export function getDamageTableVariantMultiplier(options = {}, handSize = 9) {
  const m = DAMAGE_TABLE_DATA.variantMultipliers[String(handSize <= 7 ? 7 : 9)];
  let factor = 1;
  if (options.classicSharedDeck) {
    const players = Math.max(2, Math.min(6, Number(options.playerCount) || 4));
    factor *= interpolate(m.sharedDeckPlayers, m.sharedDeck, players);
  } else if (options.lessForeshadowing) {
    factor *= m.lessForeshadowing;
  }
  if (options.blankSpam) factor *= m.blankSpam;
  if (options.criticalHaywire) factor *= m.criticalHaywire;
  if (options.lessSpammyGame) factor *= m.spamFilter;
  if (options.criticalSpam) factor *= m.criticalSpam;
  // Permanent Shutdown: no eliminations in any simulated setup (Shutdown comes first): x1.
  return factor;
}

// Options for the damage state bookkeeping: the variants that change what SPAM and Haywires
// do are switched off there, because their effect is in the multiplier above. Variants
// that change how much damage arrives (robot-laser rules, More Deadly, board variants, hand
// size) stay.
export function getDamageTableDynamicsOptions(options = {}) {
  return {
    ...options,
    criticalSpam: false,
    classicSharedDeck: false,
    lessSpammyGame: false,
    criticalHaywire: false,
    blankSpam: false,
    permanentShutdown: false,
    lessForeshadowing: false
  };
}
