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
// (user 2026-12-09).
//
// Speed: search keeps the average course; only start fairness / difficulty and
// start pricing, which already combine route and traffic RE, use the multiplier
// (applied to the Energy line of the RE ledger). The features reuse the traffic
// pair profiles (cached), so this costs a few tens of milliseconds per course.
import { ENERGY_VALUE_DECK_FIT } from "./energy-value-table.js";
import { summarizeUpgradeCourseFeatures } from "./upgrade-course-features.js";
import {
  getUpgradeDeckCourseValues,
  getUpgradeDeckSets,
  getUpgradeDeckSummary
} from "./upgrade-course-values.js";
import { clamp } from "../shared/math.js";

export const ENERGY_COURSE_MULTIPLIER_RANGE = Object.freeze([0.5, 2]);

// Energy's worth relative to the average course and base deck.
export function getEnergyDeckMultiplier(summary) {
  const fit = ENERGY_VALUE_DECK_FIT;
  if (!summary || !(summary.valuePerEnergy > 0) || !(summary.cards > 0)) return 1;
  const multiplier = Math.pow(summary.valuePerEnergy / fit.valuePerEnergyReference, fit.a) *
    Math.pow(summary.cards / fit.cardsReference, fit.b);
  return clamp(multiplier, ...ENERGY_COURSE_MULTIPLIER_RANGE);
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
  const deck = getUpgradeDeckCourseValues(features, sets);
  const summary = getUpgradeDeckSummary(deck);
  const multiplier = getEnergyDeckMultiplier(summary);
  return {
    weight: Number((summary.valuePerEnergy / ENERGY_VALUE_DECK_FIT.valuePerEnergyReference).toFixed(4)),
    multiplier: Number(multiplier.toFixed(4)),
    measured: true,
    sets,
    cards: summary.cards,
    valuePerEnergy: Number(summary.valuePerEnergy.toFixed(4)),
    features,
    deck
  };
}
