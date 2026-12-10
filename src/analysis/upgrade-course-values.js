// Robo Rally Course Randomizer - upgrade card values on a course
//
// Each upgrade card's measured value (upgrade-card-data.js, generated from
// scripts/data/upgrade-card-values.json) adjusted to this course: player count,
// hand size, Drift Deck, and the card's course rule applied to the course
// features (upgrade-course-features.js). Used by the app for Energy's worth on
// the course (energy-course-weight.js) and the drop suggestions, and by the
// Energy table builder for its deck variants, so both value cards alike.
import { UPGRADE_CARD_DATA } from "./upgrade-card-data.js";

// The 40 base upgrades are always in the deck (user 2026-12-09: assumed owned
// even when the base game's boards are deselected); each selected expansion adds
// its own. 30th Anniversary uses the base upgrades.
export const UPGRADE_EXPANSION_SETS = Object.freeze([
  "wet-and-wild", "chaos-and-carnage", "thrills-and-spills", "turn-and-burn", "contamination"
]);

export function getUpgradeDeckSets(options = {}) {
  const selected = options.selectedExpansions ?? options.preferences?.selectedExpansions ?? null;
  const sets = ["base"];
  if (selected) {
    for (const set of UPGRADE_EXPANSION_SETS) if (selected[set]) sets.push(set);
  }
  return sets;
}

function playerFactor(card, players) {
  const table = card.byPlayers;
  if (!table) return 1;
  const at4 = Number(table["4"]);
  const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
  let value;
  if (table[String(players)] !== undefined) value = Number(table[String(players)]);
  else {
    const lower = [...keys].reverse().find((k) => k <= players) ?? keys[0];
    const upper = keys.find((k) => k >= players) ?? keys[keys.length - 1];
    const t = upper === lower ? 0 : (players - lower) / (upper - lower);
    value = Number(table[String(lower)]) * (1 - t) + Number(table[String(upper)]) * t;
  }
  return at4 > 0 ? value / at4 : 1;
}

const COURSE_FEATURE = {
  laserLines: (f) => f.laserLines,
  contacts: (f) => f.contacts,
  contactsAll: (f) => f.contacts * (f.players - 1),
  damage: (f) => f.boardLaser + f.laserLines * (f.players - 1) + 2 * f.reboots,
  laserDamage: (f) => f.boardLaser + f.laserLines * (f.players - 1),
  boardLaser: (f) => f.boardLaser,
  pitExposure: (f) => f.pitExposure,
  edgeExposure: (f) => f.edgeExposure,
  checkpoints: (f) => f.checkpoints
};

function courseFactor(card, features) {
  const rule = card.courseRule ?? {};
  if (!features) return 1;
  if (rule.gate === "pits" && !(features.pitExposure > 0)) return 0;
  if (rule.gate === "blueBelts" && !(features.blueBelts > 0)) return 0;
  if (rule.gate === "rebootTokens" && !features.rebootTokens) return 0;
  if (rule.gate === "notLessDeadly" && features.lessDeadly) return 0;
  const feature = COURSE_FEATURE[rule.feature];
  if (!feature || !rule.beta || !(rule.reference > 0)) return 1;
  const x = feature(features);
  if (!Number.isFinite(x)) return 1;
  return Math.max(0, 1 + rule.beta * (x / rule.reference - 1));
}

// Provisional values (no course in the study had the feature; ROADMAP revision item).
function provisionalValue(card, features) {
  if (!features) return 0;
  const registersPerTurn = 5;
  if (card.name === "Radiation Shielding") return (features.radiation || 0) * registersPerTurn * 1.3;
  if (card.name === "Field Stabilizer") return (features.repulsorNear || 0) * registersPerTurn * 1.1 * 0.5;
  if (card.name === "Wall Breaker") return 1.37 * (features.redGreenWallShare || 0);
  return 0;
}

// One card's value on the course: { cost, perTurn, perRace, energy } (RE), the
// measured base value scaled; energy = { chancesPerRace, gainPerUse } or null.
export function getUpgradeCardCourseValue(card, features = null) {
  const players = Math.max(2, Number(features?.players) || 4);
  let scale = playerFactor(card, players) * courseFactor(card, features);
  if (features && card.handSizeFactor && Number(features.handSize) <= 7) scale *= Number(card.handSizeFactor["7"]) || 1;
  if (features?.driftDeck && card.driftDeckFactor) scale *= card.driftDeckFactor;
  const unseen = card.unseen ?? 1;
  const cost = card.costByPlayers ? Math.min(4, players) : card.cost;
  const provisional = card.provisional ? provisionalValue(card, features) : null;
  if (card.kind === "permanent") {
    if (card.energy) {
      return {
        cost,
        perTurn: card.measuredPerTurn * scale,
        perRace: 0,
        energy: { chancesPerRace: card.energy.chancesPerRace, gainPerUse: card.energy.gainPerUse * scale }
      };
    }
    return { cost, perTurn: (provisional ?? card.perTurn * scale) * unseen, perRace: 0, energy: null };
  }
  return { cost, perTurn: 0, perRace: (provisional ?? card.perRace * scale) * unseen, energy: null };
}

// The course's upgrade deck with each card's value on it.
export function getUpgradeDeckCourseValues(features = null, sets = ["base"]) {
  const inDeck = new Set(sets);
  return UPGRADE_CARD_DATA.filter((card) => inDeck.has(card.set)).map((card) => ({
    card,
    ...getUpgradeCardCourseValue(card, features)
  }));
}

// Deck summary for Energy's worth (energy-value-table.js ENERGY_VALUE_DECK_FIT):
// value per Energy of the deck = what its cards return (a permanent over a
// reference race of 7.2 turns, a one-use card once) per Energy they cost, and
// the number of cards.
export const UPGRADE_REFERENCE_RACE_TURNS = 7.2;
export function getUpgradeDeckSummary(deckValues) {
  let worth = 0;
  let cost = 0;
  for (const entry of deckValues) {
    worth += entry.perTurn * UPGRADE_REFERENCE_RACE_TURNS + entry.perRace;
    cost += Math.max(1, entry.cost);
  }
  return { valuePerEnergy: cost ? worth / cost : 0, cards: deckValues.length };
}
