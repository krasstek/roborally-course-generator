// Robo Rally Course Randomizer - Upgrade Deck Tips under the fit note
//
// Upgrade cards that do little on this course, to leave out of the deck before
// play (user 2026-11-23 / 2026-12-10: a Layout setting, on by default; shown in
// the box above the course notes, which may never be opened). The tips come
// from the same valuation that sets Energy's worth (energy-course-weight.js),
// which assumes the players follow them; with the setting off there are no
// tips and the model keeps the full deck. The course's own setting counts (a
// saved or shared course keeps the tips it was balanced with). None under
// Energy Crisis (no upgrade cards).
import { summarizeEnergyCourseWeight } from "../analysis/energy-course-weight.js";
import { getDamageFoundationScenarioOptions } from "../generation/dev-replay.js";
import { normalizeUpgradeDeckTips } from "../generation/preferences.js";

function formatList(items) {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

const tipsCache = new WeakMap();

// [{ kind, label, reason, cards, parts }] (energy-course-weight.js getUpgradeDropAdvice).
export function getUpgradeDeckTips(scenario) {
  if (!scenario || scenario.lighterGame) return [];
  if (!normalizeUpgradeDeckTips(scenario.preferences?.upgradeDeckTips)) return [];
  if (tipsCache.has(scenario)) return tipsCache.get(scenario);
  let tips = [];
  try {
    const starts = scenario.sequence?.firstLeg?.starts ?? [];
    if (scenario.goalTileMap && starts.length) {
      tips = summarizeEnergyCourseWeight(
        scenario.goalTileMap,
        starts,
        getDamageFoundationScenarioOptions(scenario)
      ).drops ?? [];
    }
  } catch (error) {
    console.warn("Upgrade deck tips unavailable:", error);
    tips = [];
  }
  tipsCache.set(scenario, tips);
  return tips;
}

export function formatUpgradeDeckTip(tip) {
  if (tip.kind === "unused") {
    // No per-card reasons (user 2026-12-11): most come from where the routes go,
    // so a short "no pits" would be wrong on a course whose pits lie off the routes.
    return `Leave out the cards that can't help much on this course: ${formatList(tip.cards)}.`;
  }
  const cards = tip.cards.length === 1
    ? tip.cards[0]
    : `the ${tip.label.toLowerCase()} (${formatList(tip.cards)})`;
  return `Leave out ${cards}: ${tip.reason}.`;
}

export function updateUpgradeDeckTips(scenario) {
  const noteEl = document.getElementById("upgrade-tips-note");
  if (!noteEl) return;
  const tips = getUpgradeDeckTips(scenario);
  noteEl.replaceChildren();
  if (!tips.length) {
    noteEl.classList.add("hidden");
    return;
  }
  const headingEl = document.createElement("strong");
  headingEl.textContent = "Upgrade deck tips";
  noteEl.appendChild(headingEl);
  for (const tip of tips) {
    const lineEl = document.createElement("span");
    lineEl.className = "upgrade-tip";
    lineEl.textContent = formatUpgradeDeckTip(tip);
    noteEl.appendChild(lineEl);
  }
  const hintEl = document.createElement("span");
  hintEl.className = "upgrade-tip upgrade-tip-hint";
  hintEl.textContent = "Tips can be turned off under Layout.";
  noteEl.appendChild(hintEl);
  noteEl.classList.remove("hidden");
}
