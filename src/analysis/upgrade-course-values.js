// Robo Rally Course Randomizer - upgrade card values on a course
//
// Each upgrade card's measured value (upgrade-card-data.js, generated from
// scripts/data/upgrade-card-values.json) adjusted to this course: player count,
// hand size, Drift Deck, and the card's course rule applied to the course
// features (upgrade-course-features.js). Used by the app for Energy's worth on
// the course (energy-course-weight.js) and the drop suggestions, and by the
// Energy table builder for its deck variants, so both value cards alike.
import { UPGRADE_CARD_DATA, UPGRADE_VARIANT_PRICES } from "./upgrade-card-data.js";
import { DAMAGE_TABLE_DATA } from "./damage-table-data.js";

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
  // Hover Unit and Pit Trap Dance pass fire pits as pits (a fire pit counts as
  // one pit: fire courses, study 2026-12-29-extreme-boards).
  pitOrFireExposure: (f) => f.pitExposure + (f.firePitExposure ?? 0),
  edgeExposure: (f) => f.edgeExposure,
  checkpoints: (f) => f.checkpoints
};

function courseFactor(card, features) {
  const rule = card.courseRule ?? {};
  if (!features) return 1;
  if (rule.gate === "pits" && !(features.pitExposure > 0)) return 0;
  if (rule.gate === "pitsOrFirePits" && !(features.pitExposure > 0) && !(features.firePitExposure > 0)) return 0;
  if (rule.gate === "blueBelts" && !(features.blueBelts > 0)) return 0;
  if (rule.gate === "rebootTokens" && !features.rebootTokens) return 0;
  if (rule.gate === "notLessDeadly" && features.lessDeadly) return 0;
  // Displacing Blast was measured only where the target's board has a reboot
  // token (study 2026-12-08 displace.mjs), so its value scales with the share of
  // the routes' registers on such boards (user 2026-12-14).
  const tokenShare = rule.gate === "rebootTokens" && Number.isFinite(features.rebootTokenShare)
    ? Math.min(1, Math.max(0, features.rebootTokenShare))
    : 1;
  if (!(tokenShare > 0)) return 0;
  const feature = COURSE_FEATURE[rule.feature];
  if (!feature || !rule.beta || !(rule.reference > 0)) return tokenShare;
  const x = feature(features);
  if (!Number.isFinite(x)) return tokenShare;
  // cap: the most the course can raise the card, as a multiple of its usual
  // value (a route crossing pits every turn saves no more; Hover Unit, Firewall).
  const factor = Math.max(0, 1 + rule.beta * (x / rule.reference - 1));
  return tokenShare * (rule.cap > 0 ? Math.min(rule.cap, factor) : factor);
}

// Rule variants (2026-12-10, study Part 21): a card whose value rests on a damage
// or reboot price follows that price under the course's variants (factors
// multiply; scripts/data/upgrade-variant-prices.json). Kinds: taken (damage the
// route takes: damage-handling cards), laserHit (a main-laser hit), damage (one
// damage card dealt otherwise), reboot (a reboot avoided), rebootDamage (the
// damage cards of a reboot: Firewall; More Deadly deals 3 instead of 2).
// damageShare: the part of the value that is that price (negative when the card
// gives up the main laser's damage for its effect); the value never drops below 0.
function variantFactor(card, features) {
  const price = card.variantPrice;
  if (!price || !features) return 1;
  const priceRatio = (kind) => (features.variants ?? []).reduce((product, name) => {
    // Permanent Shutdown acts only with Critical SPAM (its entry is over it).
    if (name === "permanentShutdown" && !features.variants.includes("criticalSpam")) return product;
    return product * (Number(UPGRADE_VARIANT_PRICES[name]?.[kind]) || 1);
  }, 1);
  let ratio;
  if (price.kind === "reboot") ratio = Number(features.rebootPrice) || 1;
  else if (price.kind === "rebootDamage") ratio = (features.moreDeadly ? 1.5 : 1) * priceRatio("damage");
  else ratio = priceRatio(price.kind);
  const share = price.damageShare ?? 1;
  return Math.max(0, 1 + share * (ratio - 1));
}

// Provisional values (no course in the study had the feature; ROADMAP revision item).
function provisionalValue(card, features) {
  if (!features) return 0;
  const registersPerTurn = 5;
  if (card.name === "Radiation Shielding") return (features.radiation || 0) * registersPerTurn * DAMAGE_TABLE_DATA.oneDamageRE;
  if (card.name === "Field Stabilizer") return (features.repulsorNear || 0) * registersPerTurn * 1.1 * 0.5;
  if (card.name === "Wall Breaker") return 1.37 * (features.redGreenWallShare || 0);
  return 0;
}

// One card's value on the course: { cost, perTurn, perRace, energy } (RE), the
// measured base value scaled; energy = { chancesPerRace, gainPerUse } or null.
export function getUpgradeCardCourseValue(card, features = null) {
  const players = Math.max(2, Number(features?.players) || 4);
  let scale = playerFactor(card, players) * courseFactor(card, features) * variantFactor(card, features);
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

export const UPGRADE_REFERENCE_RACE_TURNS = 7.2;

// Removal advice groups: cards weak on a course for the same reason are named
// together (user 2026-12-09: group wording, course-dependent only). `none` is
// the reason when the course or setup leaves the card nothing to do; `short`
// names it in the one line that gathers every such card.
const DROP_GROUPS = {
  lasers: { label: "Robot laser cards", few: "robots rarely line up for a shot on this course" },
  laserProtection: { label: "Laser protection cards", few: "little laser fire along the routes" },
  contacts: { label: "Pushing and ramming cards", few: "robots rarely meet on this course" },
  damage: { label: "Damage-handling cards", few: "routes take little damage on this course" },
  pits: { label: "Pit cards", few: "few pits along the routes", none: "no pits along the routes", short: "no pits" },
  edges: { label: "Edge cards", few: "routes rarely pass a board edge", none: "board edges are not deadly in this game", short: "edges not deadly" },
  boardLasers: { label: "Board laser cards", few: "few board lasers along the routes" },
  checkpoints: { label: "Checkpoint cards", few: "checkpoints are far apart on this course" },
  blueBelts: { label: "Fast conveyor cards", none: "no fast conveyors on this course", short: "no fast conveyors" },
  rebootTokens: { label: "Reboot token cards", few: "most route squares lie on boards without a reboot token", none: "this game does not use reboot tokens", short: "no reboot tokens" },
  radiation: { label: "Radiation cards", none: "no radiation along the routes", short: "no radiation" },
  repulsors: { label: "Repulsor cards", none: "no repulsors along the routes", short: "no repulsors" },
  walls: { label: "Red-green wall cards", none: "no red-green walls on this course", short: "no red-green walls" }
};
const DROP_GROUP_BY_FEATURE = {
  laserLines: "lasers", laserDamage: "laserProtection", contacts: "contacts", contactsAll: "contacts",
  damage: "damage", pitExposure: "pits", pitOrFireExposure: "pits", edgeExposure: "edges", boardLaser: "boardLasers",
  checkpoints: "checkpoints"
};
const DROP_GROUP_BY_GATE = {
  pits: "pits", pitsOrFirePits: "pits", notLessDeadly: "edges", blueBelts: "blueBelts", rebootTokens: "rebootTokens"
};
const DROP_GROUP_BY_PROVISIONAL = {
  "Radiation Shielding": "radiation", "Field Stabilizer": "repulsors", "Wall Breaker": "walls"
};
// The usual course: the golden courses' average features (scripts/data/
// golden-course-features.json). A card's usual value is taken at the course's
// own player count, so advice follows the course, never the player count
// (user: removal is course-dependent only).
const USUAL_COURSE_FEATURES = Object.freeze({
  laserLines: 0.0768, contacts: 0.0674, boardLaser: 0.0301, reboots: 0.008,
  pitExposure: 0.0607, firePitExposure: 0.0031, edgeExposure: 0.0471, checkpoints: 0.1181
});

// A card is a removal candidate only when the course cuts it to its drop bar
// (a share of its usual value) or less. The bar follows the card's standing
// (user 2026-12-10): its usual return per Energy against the base deck's on a
// usual course, same setup. A card at the deck average has bar `center`; a
// generally weak card a higher bar (dropped at a smaller course dip), a strong
// one a lower bar: center x standing ^ -exponent, within [floor, ceiling]. The
// ceiling stays below 1, so a course neutral for the card never drops it; the
// course is always the trigger. exponent 0 gives one bar for every card.
export const UPGRADE_DROP_BAR = Object.freeze({ center: 0.5, exponent: 0.5, floor: 0.25, ceiling: 0.8 });

const baseDeckUsualCache = new WeakMap();
function usualFeatures(features) {
  return { ...features, ...USUAL_COURSE_FEATURES };
}
function baseDeckUsualValuePerEnergy(features) {
  let value = baseDeckUsualCache.get(features);
  if (value === undefined) {
    // Stock Bots: the base deck's one-use cards (the only ones in the game).
    value = getUpgradeDeckSummary(getUpgradeDeckCourseValues(usualFeatures(features), ["base"])
      .filter((entry) => !features.stockBots || entry.card.kind === "oneUse")).valuePerEnergy;
    baseDeckUsualCache.set(features, value);
  }
  return value;
}

// The card's drop bar on this setup (share of its usual value).
export function getUpgradeCardDropBar(card, features, bar = UPGRADE_DROP_BAR) {
  if (!features || !(bar.exponent > 0)) return Math.min(bar.ceiling ?? bar.center, bar.center);
  const reference = baseDeckUsualValuePerEnergy(features);
  const own = getUpgradeEntryValuePerEnergy(getUpgradeCardCourseValue(card, usualFeatures(features)));
  if (!(reference > 0)) return bar.center;
  const standing = Math.max(own / reference, 1e-6);
  return Math.min(bar.ceiling, Math.max(bar.floor, bar.center * Math.pow(standing, -bar.exponent)));
}

// What the course does to a card against its usual value: { group, share,
// none } (share 0..; none = the course or setup leaves it nothing), or null when
// the card's value does not depend on the course.
export function getUpgradeCardCourseShare(card, features) {
  if (!features) return null;
  if (card.provisional) {
    const group = DROP_GROUP_BY_PROVISIONAL[card.name];
    if (!group) return null;
    const value = provisionalValue(card, features);
    return { group, share: value > 0 ? 1 : 0, none: !(value > 0) };
  }
  const rule = card.courseRule ?? {};
  const share = courseFactor(card, features);
  if (rule.gate && share === 0) {
    const gateGroup = DROP_GROUP_BY_GATE[rule.gate];
    const group = gateGroup ?? DROP_GROUP_BY_FEATURE[rule.feature];
    if (!group) return null;
    // A pit or edge gate closed by the course itself reads as "no pits".
    return { group, share: 0, none: Boolean(DROP_GROUPS[group].none) };
  }
  // Reboot token share (Displacing Blast): its usual course has a token on
  // every board, as measured.
  if (rule.gate === "rebootTokens" && !rule.beta) {
    return share < 1 ? { group: "rebootTokens", share, none: false } : null;
  }
  const group = DROP_GROUP_BY_FEATURE[rule.feature];
  if (!group || !rule.beta) return null;
  const usual = courseFactor(card, { ...features, ...USUAL_COURSE_FEATURES });
  if (!(usual > 0)) return null;
  return { group, share: share / usual, none: false };
}

export function getUpgradeDropGroupText(group, none) {
  const entry = DROP_GROUPS[group];
  if (!entry) return null;
  return {
    label: entry.label,
    reason: (none ? entry.none : entry.few) ?? entry.few ?? entry.none,
    short: none ? entry.short ?? null : null
  };
}

// One deck entry's return per Energy over the reference race.
export function getUpgradeEntryValuePerEnergy(entry) {
  return (entry.perTurn * UPGRADE_REFERENCE_RACE_TURNS + entry.perRace) / Math.max(1, entry.cost);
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
export function getUpgradeDeckSummary(deckValues) {
  let worth = 0;
  let cost = 0;
  for (const entry of deckValues) {
    worth += entry.perTurn * UPGRADE_REFERENCE_RACE_TURNS + entry.perRace;
    cost += Math.max(1, entry.cost);
  }
  return { valuePerEnergy: cost ? worth / cost : 0, cards: deckValues.length };
}
