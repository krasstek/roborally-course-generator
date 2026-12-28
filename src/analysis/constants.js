// Robo Rally Course Randomizer - core constants of the route analysis model
export const DIRS = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 }
};

export const OPPOSITE = {
  N: "S",
  E: "W",
  S: "N",
  W: "E"
};

export const ACTIONS = [
  { id: "WAIT", type: "wait" },
  { id: "FORWARD", type: "move", relative: "forward" },
  { id: "FORWARD_2", type: "move", relative: "forward", steps: 2 },
  { id: "FORWARD_3", type: "move", relative: "forward", steps: 3 },
  { id: "BACK", type: "move", relative: "back" },
  { id: "LEFT", type: "turn", rotation: "ccw" },
  { id: "RIGHT", type: "turn", rotation: "cw" },
  { id: "UTURN", type: "turn", rotation: "uturn" },
  // Drift Deck (Robo Rally: Transformers planning cards): one space sideways,
  // facing unchanged. Searched only when the active deck holds them.
  { id: "DRIFT_LEFT", type: "move", relative: "left" },
  { id: "DRIFT_RIGHT", type: "move", relative: "right" }
];

export const ROTATION_ORDER = ["N", "E", "S", "W"];
export const EDGE_BEHAVIOR = "pit";
export const REBOOT_DAMAGE_PENALTY = 8;
export const MORE_DEADLY_REBOOT_DAMAGE_PENALTY = 12;
export const REGISTER_TEMPO_COST = 6.4;
export const REBOOT_AVERAGE_LOST_REGISTERS = 2;
// v49bf ownership: a reboot's skipped registers are factual lost tempo.
// The former fixed +3 "discontinuity" surcharge mixed cognitive difficulty into
// route cost. Mental burden is now owned by post-build mental RE, so the legacy
// discontinuity premium remains only as an explicit zero-valued diagnostic.
export const REBOOT_DISCONTINUITY_PENALTY = 0;
export const REGISTER_COUNT = 5;
// Expected auto-kill exposure uses the same underlying reboot consequence for
// pits, edges, crushers and trapdoors. Recovery location then determines
// whether that threat is merely lethal, additionally loses course progress,
// or (for token-based recovery only) can sometimes be exploited as mobility.
export const AUTO_KILL_SETBACK_TEMPO_PER_STEP = REGISTER_TEMPO_COST * 0.5;
export const AUTO_KILL_PRESSURE_SETBACK_WEIGHT = 0.08;
// Cap on the setback-dependent part per exposed side (score units). It stops
// the pull of a recovery point from growing past this setback.
export const AUTO_KILL_PRESSURE_SETBACK_CAP = 2.5;
// Dynamic Archiving: the setback is to the robot's own archive, which it can
// move by landing on a battery or checkpoint, so the risk is weighted twice as
// much and keeps growing up to about 20 squares since the last archive. Routes
// then archive closer before risky squares (probe 2026-11-04: mean setback at
// exposed squares 6.9 -> 5.5, exposure at 10+ squares setback 27% -> 18%).
export const DYNAMIC_ARCHIVE_PRESSURE_SETBACK_WEIGHT = 0.16;
export const DYNAMIC_ARCHIVE_PRESSURE_SETBACK_CAP = 5;
// Squares next to reboot squares (pits, open trapdoors, crushers, open board
// edges) cost more with more robots around to push you in. HAND-PICKED
// (2026-11-04, user: archiving matters more with more players): each other
// robot adds this share of the risk; scaled so 4 players reproduce the old
// level. MODEL-REVIEW.md lists it.
export const REBOOT_RISK_PUSH_SHARE_PER_ROBOT = 0.25;
export const REBOOT_RISK_REFERENCE_PLAYERS = 4;
// The programming decks the card model can use. Everything deck-dependent is
// derived from these counts (program-availability.js getProgramDeck): deck size,
// the four-copy availability baseline, the Energy exchange rate and which card
// actions route search tries. A new deck (another edition, an expansion or a
// variant) is one more entry here plus the rule that selects it.
export const AGAIN_CARD_COUNT = 1; // every deck so far has one Again
export const PROGRAM_DECKS = Object.freeze({
  standard: Object.freeze({
    id: "standard",
    counts: new Map([
      ["FORWARD", 4],
      ["FORWARD_2", 3],
      ["FORWARD_3", 1],
      ["RIGHT", 4],
      ["LEFT", 4],
      ["UTURN", 1],
      ["BACK", 1],
      ["WAIT", 1]
    ])
  }),
  // Drift Deck: the 22 planning cards of Robo Rally: Transformers.
  drift: Object.freeze({
    id: "drift",
    counts: new Map([
      ["FORWARD", 4],
      ["FORWARD_2", 3],
      ["FORWARD_3", 1],
      ["RIGHT", 3],
      ["LEFT", 3],
      ["UTURN", 1],
      ["BACK", 1],
      ["WAIT", 1],
      ["DRIFT_LEFT", 2],
      ["DRIFT_RIGHT", 2]
    ])
  })
});
// Every card id any deck uses, standard deck first. Packed card-state codes are
// laid out over this list with room for the largest count any deck has, so the
// standard deck's codes stay small; legality always checks the active deck.
export const PROGRAM_CARD_IDS = Object.freeze([
  ...new Set(Object.values(PROGRAM_DECKS).flatMap((deck) => [...deck.counts.keys()]))
]);
export const PROGRAM_CARD_MAX_COUNTS = new Map(PROGRAM_CARD_IDS.map((id) => [
  id,
  Math.max(...Object.values(PROGRAM_DECKS).map((deck) => deck.counts.get(id) || 0))
]));

// v49by PROVISIONAL card-scarcity adaptability calibration.
//
// Exact hypergeometric probability remains the mathematical model of whether a
// PARTICULAR desired program can be realized from the abstract rolling deck
// state. The scarcity normalization remains:
//
//   rawScarcityRE = max(0, P(four-copy baseline) / P(program) - 1)
//
// That definition gives exactly 0 extra RE to an ordinary four-copy baseline.
// v49by does NOT alter the hypergeometric probability or natural/Again legality.
//
// The course analyzer is not a literal deck/discard simulator, though, and it
// undervalues information/adaptation available to a real player: the player sees
// the actual hand and can often choose a different comparably good program rather
// than needing one exact preselected sequence. The rolling two-turn depletion
// state is also deliberately simplified rather than a literal deck-order model.
//
// Therefore v49by tests a SIMPLE LINEAR compression of only EXTRA scarcity:
//
//   practicalCardRE = rawScarcityRE * alpha
//
// Two values, both deliberately provisional, not fitted truths:
// - The route search (cheap card costs, exact card validation, the energy rate
//   that bounds dominance pruning) keeps alpha 0.70. Its card costs are search
//   heuristics; lowering them flattens the search (2026-10-30: alpha 0.50 there
//   doubled generation time, Moving Targets 11 s -> 95 s).
// - Course RE (the evaluated route's card plausibility and SPAM supply, hence
//   difficulty, balance and notes) uses alpha 0.50 since 2026-10-30 (user): with
//   a 20-card deck the draw pile alternates, so about every other turn the next
//   hand is 9 of the remaining 11 cards, nearly known, and good players program
//   for it; the rolling 9-of-15 draw overstates that.
// Keep these easy to inspect/remove/change. Never replace exact hypergeometry
// with card-category surcharges, and never add an independent Repeat/Again RE
// surcharge: repeat availability is already the exact union of legal
// natural/Again realizations.
// RETIRED 2026-11-24 (card-planning): the two alphas above are replaced by one
// measured card model, the same in the search and in course RE. Kept at 1 so
// the profile plumbing (and its cache keys) stay as they were.
export const PROGRAM_CARD_SCARCITY_ADAPTABILITY_FACTOR = 1;
export const PROGRAM_CARD_SCARCITY_EVALUATION_FACTOR = 1;

// Hand 7 (Factory Rejects) card cost in course RE, measured 2026-12-23 (user agreed): whole-race
// simulations without damage (study calibration-output/studies/2026-12-21-damage-sim, race-T h9-none
// and h7-none, planner B; app-hand.mjs, README "Hand size") on 179 golden starts give 2.13 registers
// over the plan per planned turn at hand 7 against 0.86 at hand 9, so going from 9 to 7 cards costs
// 1.26 RE per turn; the exact hand odds here charged 0.92 against 0.53 (0.39). The hand-9 level is
// left alone (part of its gap is the simulated player planning less well than the route search; the
// same player plays both hands, so the difference is the trusted number). Factor = (0.534 + 1.261) /
// 0.922 = 1.95 on the hand-7 card cost: on average the same as 3.2x the cost of the two missing
// cards. Course RE only; the route search keeps its card model. Per-course spread is not checked
// (by-board calibration item).
export const PROGRAM_CARD_HAND7_EVALUATION_SCALE = 1.95;

// Card RE as execution risk (user design 2026-11-24): a turn's program costs
// nothing when an ordinary hand plays it, and at most the cost of failing the
// plan when the hand is unlikely to. Per turn:
//   card RE = CARD_PLAN_FAILURE_RE x max(0, 1 - p / CARD_PLAN_REFERENCE_PROBABILITY)
// p = chance a hand covers the turn's program (rolling deck, exact hypergeometry).
// Fitted 2026-11-24 on 612 golden route turns (calibration-output/studies/
// 2026-11-24-card-risk/: 60 hands each, best 5-card program per hand with real
// movement vs the plan): measured loss 0.41 RE per turn (old model 1.04),
// F 0.79 / p_ref 0.72 (RMSE 0.48 vs 0.99 for the old formula). Refit at the
// calibration rerun.
export const CARD_PLAN_FAILURE_RE = 0.8;
export const CARD_PLAN_REFERENCE_PROBABILITY = 0.72;

// v49ek programming-variant ownership. Probability mechanics and the mapping
// from probability -> practical card RE are deliberately separate.
//
// Since 2026-11-24 the card cost is the measured execution risk (above) and
// "alpha" is only a variant multiplier: 1 in normal play and with Less
// Foreshadowing (its reset deck is already in p). Shared Deck's omitted
// shared-state uncertainty still raises it with player count: multiplier
// 1 + increment / 0.5 (the old increment relative to the old course alpha;
// provisional, refit at the calibration rerun).
// Factory Rejects changes only the actual hand size used by hypergeometry.
export const SHARED_DECK_ALPHA_INCREMENT_PER_ADDITIONAL_PLAYER = 0.05;
