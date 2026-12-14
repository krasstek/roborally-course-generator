// Robo Rally Course Randomizer - preference normalisation: board spread, overlays, Act Fast modes, expansions
import { titleCaseWords } from "./labels.js";
import { getAvailableConcretePreferenceValues } from "./environment.js";
import { generationRandom } from "./random.js";
import { resolveTargetSelection } from "./target-selection.js";

export function getTuningDifficulty(difficultyPreference) {
  return difficultyPreference === "brutal" ? "hard" : (difficultyPreference ?? "moderate");
}

export const BOARD_SPREAD_MODES = Object.freeze({
  random: "random",
  tight: "tight"
});

export function normalizeBoardSpread(value) {
  return value === BOARD_SPREAD_MODES.tight
    ? BOARD_SPREAD_MODES.tight
    : BOARD_SPREAD_MODES.random;
}

// Board Spread as the player picks it (2026-11-10): a permissiveness scale.
// Tight = compact and aligned; Spread = aligned, gaps allowed (today's random);
// Staggered = offsets allowed too, stored as Staggered Boards at Must (offsets
// allowed on every attempt, never required). The model only ever sees the
// two-value boardSpread above plus the Staggered Boards rule.
export const BOARD_SPREAD_CHOICES = Object.freeze({
  tight: "tight",
  spread: "spread",
  staggered: "staggered"
});

export function getBoardSpreadChoice(preferences = {}, staggeredState = "off") {
  if (normalizeBoardSpread(preferences.boardSpread) === BOARD_SPREAD_MODES.tight) {
    return BOARD_SPREAD_CHOICES.tight;
  }
  return staggeredState === "off" ? BOARD_SPREAD_CHOICES.spread : BOARD_SPREAD_CHOICES.staggered;
}

export function applyBoardSpreadChoice(choice) {
  if (choice === BOARD_SPREAD_CHOICES.tight) {
    return { boardSpread: BOARD_SPREAD_MODES.tight, staggeredBoards: "off" };
  }
  return {
    boardSpread: BOARD_SPREAD_MODES.random,
    staggeredBoards: choice === BOARD_SPREAD_CHOICES.staggered ? "forced" : "off"
  };
}

// How many of the Yes (Allowed) optional rules the generator may draw for one
// course (2026-11-10). Must rules are the table's own and come on top. Official
// courses use one special rule, hence the default. Missing (older saves) = 1.
export const OPTIONAL_RULE_COUNT_CHOICES = Object.freeze([0, 1, 2, 3]);
export const DEFAULT_OPTIONAL_RULE_COUNT = 1;

export function normalizeOptionalRuleCount(value) {
  const count = Number(value);
  return OPTIONAL_RULE_COUNT_CHOICES.includes(count) ? count : DEFAULT_OPTIONAL_RULE_COUNT;
}

export function formatOptionalRuleCount(count) {
  return ["None", "Max 1", "Max 2", "Max 3"][normalizeOptionalRuleCount(count)];
}

export const OVERLAY_MODES = {
  no: "no",
  tokens: "tokens",
  boards: "boards",
  yes: "yes"
};

export const OVERLAY_MODE_CYCLE = [
  OVERLAY_MODES.no,
  OVERLAY_MODES.tokens,
  OVERLAY_MODES.boards,
  OVERLAY_MODES.yes
];

export const ACT_FAST_CONTROL_CHOICES = [
  { id: "off", variantState: "off", mode: null, shortLabel: "No", label: "Not allowed" },
  { id: "allowed", variantState: "allowed", mode: null, shortLabel: "Allow", label: "Allowed; timer mode is chosen if Act Fast is used" },
  { id: "forced_random", variantState: "forced", mode: null, shortLabel: "Must", label: "Always on; choose a timer mode randomly" },
  { id: "countdown_3m", variantState: "forced", mode: "countdown_3m", shortLabel: "3 min", label: "Always on: 3-minute programming timer" },
  { id: "countdown_2m", variantState: "forced", mode: "countdown_2m", shortLabel: "2 min", label: "Always on: 2-minute programming timer" },
  { id: "countdown_1m", variantState: "forced", mode: "countdown_1m", shortLabel: "1 min", label: "Always on: 1-minute programming timer" },
  { id: "countdown_30s", variantState: "forced", mode: "countdown_30s", shortLabel: "30 sec", label: "Always on: 30-second programming timer" },
  { id: "last_player_30s", variantState: "forced", mode: "last_player_30s", shortLabel: "Last 30s", label: "Always on: last player has 30 seconds" }
];
export const ACT_FAST_MODE_IDS = new Set(ACT_FAST_CONTROL_CHOICES.filter((choice) => choice.mode).map((choice) => choice.mode));

// Extra Starting Energy (variant batch 3): levelled like Act Fast; a fixed
// level only under Must.
export const EXTRA_STARTING_ENERGY_CONTROL_CHOICES = [
  { id: "off", variantState: "off", mode: null, shortLabel: "No", label: "Not allowed" },
  { id: "allowed", variantState: "allowed", mode: null, shortLabel: "Allow", label: "Allowed; +1 to +3 Energy is chosen if the rule is used" },
  { id: "forced_random", variantState: "forced", mode: null, shortLabel: "Must", label: "Always on; +1 to +3 Energy at random" },
  { id: "plus_1", variantState: "forced", mode: 1, shortLabel: "+1", label: "Always on: +1 starting Energy" },
  { id: "plus_2", variantState: "forced", mode: 2, shortLabel: "+2", label: "Always on: +2 starting Energy" },
  { id: "plus_3", variantState: "forced", mode: 3, shortLabel: "+3", label: "Always on: +3 starting Energy" }
];

// Rules whose control cycles through levels (controls.js): the choices and the
// preference that keeps a fixed level.
export const LEVELLED_VARIANT_CONTROLS = Object.freeze({
  actFast: Object.freeze({ label: "Act Fast", choices: ACT_FAST_CONTROL_CHOICES, preferenceKey: "actFastMode" }),
  extraStartingEnergy: Object.freeze({ label: "Extra Starting Energy", choices: EXTRA_STARTING_ENERGY_CONTROL_CHOICES, preferenceKey: "extraStartingEnergyLevel" })
});

export function formatExtraStartingEnergyLevel(level) {
  const value = Math.trunc(Number(level));
  return value >= 1 && value <= 3 ? `+${value} Energy` : "+1 to +3 Energy";
}

export function formatActFastMode(mode) {
  return ({
    countdown_3m: "3 min",
    countdown_2m: "2 min",
    countdown_1m: "1 min",
    countdown_30s: "30 sec",
    last_player_30s: "Last player 30 sec"
  })[mode] ?? "Yes";
}

export function normalizeOverlayMode(mode) {
  return Object.prototype.hasOwnProperty.call(OVERLAY_MODES, mode) ? mode : OVERLAY_MODES.yes;
}

export function formatOverlayMode(mode) {
  return {
    no: "No",
    tokens: "Tokens",
    boards: "Boards",
    yes: "Both"
  }[normalizeOverlayMode(mode)];
}

export function shouldUseBoardOverlays(preferences = {}) {
  const mode = normalizeOverlayMode(preferences.overlayMode);
  return mode === OVERLAY_MODES.yes || mode === OVERLAY_MODES.boards;
}

export function shouldUseMiniOverlays(preferences = {}) {
  const mode = normalizeOverlayMode(preferences.overlayMode);
  return mode === OVERLAY_MODES.yes || mode === OVERLAY_MODES.tokens;
}

// Reboot tokens for 6x6 overlay boards (2026-10-29). "own": each overlay board
// gets its own token and a robot destroyed on it reboots there (the default;
// missing means own). "shared": the token of the main board underneath.
export const OVERLAY_REBOOT_MODES = Object.freeze({
  own: "own",
  shared: "shared"
});

export function normalizeOverlayReboot(value) {
  return value === OVERLAY_REBOOT_MODES.shared
    ? OVERLAY_REBOOT_MODES.shared
    : OVERLAY_REBOOT_MODES.own;
}

// Checkpoint squares (2026-10-29). "clear": a checkpoint may sit only on plain
// floor, walls allowed (as in the 1994 first edition); "any" is the default.
export const CHECKPOINT_FLOOR_MODES = Object.freeze({
  any: "any",
  clear: "clear"
});

export function normalizeCheckpointFloor(value) {
  return value === CHECKPOINT_FLOOR_MODES.clear
    ? CHECKPOINT_FLOOR_MODES.clear
    : CHECKPOINT_FLOOR_MODES.any;
}

// Upgrade Deck Tips (user 2026-11-23 / 2026-12-10): on by default, so the tips
// draw attention and users find the switch. On: the course suggests upgrade
// cards to leave out and Energy's worth assumes the players do; off: no tips,
// full deck. Older saves without the preference count as on.
export function normalizeUpgradeDeckTips(value) {
  return value !== false && value !== "off";
}

export function getSelectedExpansionIds(preferences = {}) {
  const selected = preferences.selectedExpansions ?? { roborally: true };
  return new Set(Object.entries(selected)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([expansionId]) => expansionId));
}

export function formatExpansionName(expansionId) {
  const labels = {
    roborally: "Robo Rally (2023)",
    "30th-anniversary": "Robo Rally: 30th Anniversary",
    "thrills-and-spills": "Thrills & Spills",
    "master-builder": "Master Builder",
    "wet-and-wild": "Wet & Wild",
    "chaos-and-carnage": "Chaos & Carnage",
    "contamination": "Contamination",
    "turn-and-burn": "Turn & Burn",
    "transformers": "Robo Rally: Transformers",
    "rr-dice": "Robo Rally Dice",
    "rr-2016": "Robo Rally (2016)"
  };

  return labels[expansionId] ?? titleCaseWords(expansionId);
}

export function resolveAnyPreferencesForGeneration(preferences = {}) {
  const effectivePreferences = { ...preferences };
  const resolution = {};

  for (const [key, selectId] of [["difficulty", "difficulty"], ["length", "length"]]) {
    // Several bands picked: generation tunes for one drawn from the pick and
    // accepts a course in any of them (target-selection.js).
    const multi = resolveTargetSelection(effectivePreferences, key, (pool) => pool[
      Math.min(pool.length - 1, Math.floor(generationRandom() * pool.length))
    ]);
    if (multi) {
      effectivePreferences[key] = multi.concrete;
      effectivePreferences[`${key}Targets`] = multi.targets;
      resolution[key] = multi.concrete;
      continue;
    }
    if (effectivePreferences[key] !== "any") {
      continue;
    }

    const choices = getAvailableConcretePreferenceValues(selectId);
    if (!choices.length) {
      throw new Error(`Cannot resolve Any ${key}: no concrete ${key} options are currently available.`);
    }

    // Epic is deliberately opt-in until the fresh Epic-aware calibration exists.
    // Any is guidance-only and may omit unusually costly target combinations;
    // after recalibration this pool can become work-aware instead of hard-coded.
    const ordinaryChoices = key === "length"
      ? choices.filter((value) => value !== "epic")
      : choices;
    const selectionPool = ordinaryChoices.length ? ordinaryChoices : choices;
    const selectedIndex = Math.min(
      selectionPool.length - 1,
      Math.floor(generationRandom() * selectionPool.length)
    );
    const selected = selectionPool[selectedIndex];
    effectivePreferences[key] = selected;
    resolution[key] = selected;
  }

  // Any is a hidden construction target only. It may steer calibrated proposal
  // ranking, but it must never become an acceptance/rejection requirement.
  effectivePreferences.targetGuidanceOnlyDifficulty = preferences.difficulty === "any";
  effectivePreferences.targetGuidanceOnlyLength = preferences.length === "any";

  return {
    effectivePreferences,
    resolution: Object.keys(resolution).length ? resolution : null
  };
}
