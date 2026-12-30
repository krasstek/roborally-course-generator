// Robo Rally Course Randomizer - Energy's worth on this course (its upgrade deck)
//
// Energy buys upgrade cards, so what it is worth on a course follows what the
// course's deck returns per Energy. The Energy value table is built for the
// average golden course with the base deck; this module values every card in
// the course's deck on this course (measured card values, upgrade-course-values.js,
// from the course features, upgrade-course-features.js) and turns the deck's
// summary into a multiplier on Energy's worth with the table builder's
// deck-variant fit (ENERGY_VALUE_DECK_FIT, fitted on simulated decks: course
// types, player counts, expansions, dropped cards; 2026-12-10).
//
// The deck: the 40 base upgrades always, plus each selected expansion's own
// (user 2026-12-09), minus the cards the course's removal advice names: the
// players are assumed to follow it (user 2026-12-10). A card is advised out only
// when the course cuts it to its drop bar or below (upgrade-course-values.js
// getUpgradeCardDropBar: half its usual value for a card of average standing,
// up to 0.8 for generally weak cards, down to 0.25 for strong ones; user
// 2026-12-10, ceiling to be set in manual calibration), or the course or setup
// leaves it nothing to do; it returns less per Energy than the course's
// deck, and leaving its group out raises Energy's worth; at most three groups,
// those that raise it most.
//
// Speed: search keeps the average course; only start fairness / difficulty and
// start pricing, which already combine route and traffic RE, use the multiplier
// (applied to the Energy line of the RE ledger). The features reuse the traffic
// pair profiles (cached), so this costs a few tens of milliseconds per course.
import { getEnergyValueTables } from "./energy-value-tables.js";
import { summarizeUpgradeCourseFeatures } from "./upgrade-course-features.js";
import {
  getUpgradeCardCourseShare,
  getUpgradeDeckCourseValues,
  getUpgradeDeckSets,
  getUpgradeDeckSummary,
  getUpgradeDropGroupText,
  getUpgradeEntryValuePerEnergy,
  getUpgradeCardDropBar,
  UPGRADE_DROP_BAR
} from "./upgrade-course-values.js";
import { clamp } from "../shared/math.js";

export const ENERGY_COURSE_MULTIPLIER_RANGE = Object.freeze([0.5, 2]);

// Energy's worth relative to the average course and base deck.
export function getEnergyDeckMultiplier(summary, options = {}) {
  const fit = getEnergyValueTables(options).ENERGY_VALUE_DECK_FIT;
  if (!summary || !(summary.valuePerEnergy > 0) || !(summary.cards > 0)) return 1;
  const multiplier = Math.pow(summary.valuePerEnergy / fit.valuePerEnergyReference, fit.a) *
    Math.pow(summary.cards / fit.cardsReference, fit.b);
  return clamp(multiplier, ...ENERGY_COURSE_MULTIPLIER_RANGE);
}

export const UPGRADE_DROP_MAX_GROUPS = 3;

// Removal advice for the course's deck, best first, at most
// UPGRADE_DROP_MAX_GROUPS lines: [{ kind, label, reason, cards, parts, gain }].
// kind "weak": a group the course makes weak (label, reason, cards). kind
// "unused": one line for every card the course or setup leaves nothing to do,
// parts [{ cards, reason }] (e.g. Field Stabilizer: no repulsors).
export function getUpgradeDropAdvice(deck, features, bar = UPGRADE_DROP_BAR) {
  if (!features || !deck?.length) return [];
  const fullSummary = getUpgradeDeckSummary(deck);
  const full = getEnergyDeckMultiplier(fullSummary, features);
  const groups = new Map();
  for (const entry of deck) {
    const course = getUpgradeCardCourseShare(entry.card, features);
    if (!course || course.share > getUpgradeCardDropBar(entry.card, features, bar)) continue;
    if (getUpgradeEntryValuePerEnergy(entry) >= fullSummary.valuePerEnergy) continue;
    // A card the course leaves nothing to do goes to the "can't help" line, apart
    // from cards of its group the course only weakens (Firewall on a fire-pit
    // course, where Hover Unit still flies the fire pits).
    const key = `${course.group}:${course.none ? "none" : "weak"}`;
    const group = groups.get(key) ?? { group: course.group, none: course.none, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  const gainWithout = (entries) => getEnergyDeckMultiplier(
    getUpgradeDeckSummary(deck.filter((entry) => !entries.includes(entry))),
    features
  ) - full;
  const names = (entries) => entries.map((entry) => entry.card.name);
  const lines = [];
  const unused = [];
  for (const group of groups.values()) {
    const text = getUpgradeDropGroupText(group.group, group.none);
    if (!text) continue;
    if (group.none && text.short) {
      unused.push({ entries: group.entries, part: { cards: names(group.entries), reason: text.short } });
      continue;
    }
    const gain = gainWithout(group.entries);
    if (!(gain > 0)) continue;
    lines.push({ kind: "weak", label: text.label, reason: text.reason, cards: names(group.entries), parts: null, gain });
  }
  if (unused.length) {
    const entries = unused.flatMap((item) => item.entries);
    const gain = gainWithout(entries);
    if (gain > 0) {
      lines.push({
        kind: "unused",
        label: "Cards that can't help much on this course",
        reason: null,
        cards: names(entries),
        parts: unused.map((item) => item.part),
        gain
      });
    }
  }
  lines.sort((a, b) => b.gain - a.gain);
  return lines.slice(0, UPGRADE_DROP_MAX_GROUPS).map((line) => ({ ...line, gain: Number(line.gain.toFixed(4)) }));
}

// Energy's worth on the course, measured over start analyses that carry
// full-course routes. weight = the deck's value per Energy against the average
// course's base deck (a diagnostic); multiplier goes on the Energy line.
export function summarizeEnergyCourseWeight(tileMap, startAnalyses, options = {}) {
  const features = summarizeUpgradeCourseFeatures(tileMap, startAnalyses, options);
  if (!features) {
    return { weight: 1, multiplier: 1, measured: false };
  }
  const sets = getUpgradeDeckSets(options);
  // Stock Bots: only the one-use cards are in the game (its own table and deck fit).
  const fullDeck = getUpgradeDeckCourseValues(features, sets)
    .filter((entry) => !options.stockBots || entry.card.kind === "oneUse");
  // Upgrade Deck Tips off (preferences.js normalizeUpgradeDeckTips): full deck.
  const tipsOn = options.upgradeDeckTips !== false && options.upgradeDeckTips !== "off";
  const drops = tipsOn ? getUpgradeDropAdvice(fullDeck, features) : [];
  const dropped = new Set(drops.flatMap((advice) => advice.cards));
  const deck = fullDeck.filter((entry) => !dropped.has(entry.card.name));
  const summary = getUpgradeDeckSummary(deck);
  const multiplier = getEnergyDeckMultiplier(summary, options);
  return {
    weight: Number((summary.valuePerEnergy / getEnergyValueTables(options).ENERGY_VALUE_DECK_FIT.valuePerEnergyReference).toFixed(4)),
    multiplier: Number(multiplier.toFixed(4)),
    measured: true,
    sets,
    cards: summary.cards,
    valuePerEnergy: Number(summary.valuePerEnergy.toFixed(4)),
    features,
    deck,
    drops,
    multiplierWithoutDrops: Number(getEnergyDeckMultiplier(getUpgradeDeckSummary(fullDeck), options).toFixed(4))
  };
}
