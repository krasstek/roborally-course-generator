export const VARIANT_STATES = {
  off: { label: "Not allowed", shortLabel: "No" },
  allowed: { label: "Allowed", shortLabel: "Allow" },
  forced: { label: "Always on", shortLabel: "Must" }
};

// Variant complexity (cost) no longer limits how many rules a course gets: since
// 2026-11-10 each drawn optional rule counts one against the player's "Drawn
// Rules" setting (sampleDrawnRuleCap), and Must rules never count. The cost now
// only decides what happens when a drawn rule turns out inert on the finished
// course: a rule with cost > 0 rejects the course (applyCourseVariantAvailability),
// a cost-0 setup choice is silently switched off.
//
// Scale semantics (v49em, kept for that gate):
//   0 = essentially self-executing setup/simplification: no meaningful extra
//       scenario procedure or rule-state burden needs to be carried through play;
//   1 = one additional rule/procedure/strategic setup evaluation, whether it is
//       resolved before play or persists during play;
//   2 = unusually stateful / programming-complex rule that materially increases
//       the amount of special-rule state players must track.
//
// Mental burden is modeled separately by per-variant metadata below.
const VARIANT_COMPLEXITY = {
  actFast: 1,
  lighterGame: 0,
  upgradeWorld: 1,
  lessSpammyGame: 1,
  criticalSpam: 1,
  criticalHaywire: 1,
  permanentShutdown: 1,
  lessDeadlyGame: 1,
  moreDeadlyGame: 1,
  cuttingFloor: 1,
  flamingOil: 1,
  repulsorOverdrive: 1,
  coldStorage: 1,
  radioactiveGunk: 1,
  factoryStoodStill: 1,
  lavaPits: 1,
  batteryPitStops: 1,
  spaceBridgeNetwork: 1,
  napalmDeath: 1,
  pistonCup: 1,
  scramblers: 1,
  tarSpills: 1,
  shallowPits: 1,
  perilsOfTheWarp: 1,
  batteryOvercharge: 1,
  cheapBatteries: 1,
  energon: 1,
  openRoad: 1,
  gyroStabilizers: 1,
  missileBanks: 1,
  blankSpam: 1,
  extraUpgradeSlot: 1,
  stockBots: 0,
  extraStartingEnergy: 0,
  steepRamps: 1,
  turboRamps: 1,
  setToKill: 1,
  setToStun: 1,
  classicSharedDeck: 1,
  dynamicArchiving: 1,
  homeReboot: 0,
  instantReboot: 1,
  hazardousFlags: 1,
  movingTargets: 2,
  lessForeshadowing: 1,
  driftDeck: 1,
  extraDocks: 0,
  factoryRejects: 1,
  startupSpinUp: 0,
  competitiveMode: 1,
  payToWin: 1,
  subsidizedStarts: 1,
  staggeredBoards: 0,
  virtualBots: 1,
  noDocks: 0,
  sandwichedDock: 0,
  repairStations: 1
};

// Layout preferences (2026-11-10): Staggered Boards, Extra Docks and Sandwiched
// Dock shape the physical layout only; they sit in the Layout picker with Board
// Spread, Overlays and Checkpoint Squares and never count as optional rules.
export function isLayoutPreferenceVariant(variantOrId) {
  const variant = typeof variantOrId === "string"
    ? VARIANT_DEFINITION_ROWS.find((entry) => entry.id === variantOrId)
    : variantOrId;
  return variant?.category === VARIANT_CATEGORIES.boardLayout;
}

const VARIANT_CATEGORIES = {
  factoryFloor: "factory-floor",
  programming: "programming",
  robots: "robots",
  setup: "setup",
  boardLayout: "board-layout"
};

function applyBooleanField(field) {
  return (bundle) => {
    bundle[field] = true;
  };
}

export const VARIANT_EXCLUSIVE_GROUPS = Object.freeze({
  startingSpaceSetup: Object.freeze({
    label: "starting-space setup",
    description: "Virtual Bots, Competitive Mode and the start-price rules are mutually exclusive starting-space setups. Pay to Win and Subsidized Starts may come together: then stronger starts pay Energy and weaker starts receive it.",
    // Pairs inside the group that may coexist (user 2026-11-18): together they
    // give signed start pricing (start-pricing.js).
    compatiblePairs: Object.freeze([Object.freeze(["payToWin", "subsidizedStarts"])])
  }),
  dockLayout: Object.freeze({
    label: "dock layout",
    description: "Virtual Bots, Extra Docks, No Docks, and Sandwiched Dock are mutually exclusive starting-layout options; only one can be active on a generated course."
  }),
  recoveryRule: Object.freeze({
    label: "recovery rule",
    description: "Dynamic Archiving, Home Reboot and Instant Reboot are mutually exclusive recovery rules; only one can be active on a generated course."
  })
});

const VARIANT_DEFINITION_ROWS = [
  {
    id: "actFast",
    label: "Act Fast",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-act-fast",
    defaultState: "off",
    description: "Programming is timed.",
    cost: VARIANT_COMPLEXITY.actFast,
    complexityRationale: "A programming timer is one persistent rule players must follow every round.",
    mentalEvent: {
      cadence: "none",
      rationale: "The timer changes the programming constraint directly; its pressure is owned by Act Fast RE/time mechanics rather than a separate remember-the-rule event."
    },
    applyBundle: applyBooleanField("actFast")
  },
  {
    id: "lighterGame",
    label: "Energy Crisis",
    officialName: "A Lighter Game",
    sourceLabel: "2023 rulebook",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-lighter-game",
    defaultState: "off",
    description: "Remove upgrade cards from the game. Battery and Chop Shop spaces provide no Energy or upgrade effects.",
    cost: VARIANT_COMPLEXITY.lighterGame,
    complexityRationale: "Simplifies the game by removing the upgrade phase/resource system; the changed spaces are self-executing rather than extra rule-state to manage.",
    incompatibleWith: ["upgradeWorld", "payToWin", "subsidizedStarts", "extraUpgradeSlot", "stockBots", "extraStartingEnergy"],
    applyBundle: applyBooleanField("lighterGame")
  },
  {
    id: "upgradeWorld",
    label: "Upgrade World",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-upgrade-world",
    defaultState: "off",
    description: "Activating batteries and chop shops also draws an upgrade card.",
    cost: VARIANT_COMPLEXITY.upgradeWorld,
    complexityRationale: "Battery/Chop Shop activations gain one persistent extra upgrade-draw rule.",
    mentalEvent: {
      cadence: "none",
      rationale: "Upgrade World is the ordinary Energy/upgrade procedure with additional upside; it does not add a separate planning-memory event."
    },
    incompatibleWith: ["lighterGame"],
    availability: {
      type: "featureTypesAnyAvailable",
      featureTypes: ["battery", "chopShop"],
      reason: "Requires batteries or chop shops in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["battery", "chopShop"],
      reason: "Upgrade World needs at least one selected board with a Battery or Chop Shop."
    },
    applyBundle: applyBooleanField("upgradeWorld")
  },
  {
    id: "lessSpammyGame",
    label: "SPAM Filter",
    officialName: "A Less SPAM-Y Game",
    sourceLabel: "2023 rulebook",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-less-spammy-game",
    defaultState: "off",
    description: "Discard all SPAM cards from hand to your discard pile at the end of programming phase.",
    cost: VARIANT_COMPLEXITY.lessSpammyGame,
    complexityRationale: "End-of-programming SPAM filtering is one recurring in-game procedure.",
    // Shared Deck has no personal discard pile for this rule to use.
    incompatibleWith: ["criticalSpam", "classicSharedDeck", "blankSpam"],
    applyBundle: applyBooleanField("lessSpammyGame")
  },
  {
    id: "criticalSpam",
    label: "Critical Spam",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-critical-spam",
    defaultState: "off",
    description: "SPAM is discarded to player discard pile instead of damage discard pile after resolution. Shutdown removes it normally.",
    cost: VARIANT_COMPLEXITY.criticalSpam,
    complexityRationale: "SPAM persistence/discard destination changes through play as one recurring damage rule.",
    mentalEvent: {
      cadence: "none",
      rationale: "Critical SPAM changes the physical destination/persistence of played SPAM; it does not add a separate remember-the-rule planning event."
    },
    incompatibleWith: ["lessSpammyGame"],
    recommendations: [
      {
        targetId: "criticalHaywire",
        text: "Critical Haywire pairs well with Critical SPAM for a harsher damage game."
      },
      {
        targetId: "permanentShutdown",
        text: "Permanent Shutdown pairs well with Critical SPAM when you want damage to carry a real risk of elimination."
      }
    ],
    applyBundle: applyBooleanField("criticalSpam")
  },
  {
    id: "criticalHaywire",
    label: "Critical Haywire",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-critical-haywire",
    defaultState: "off",
    description: "Haywires placed on registers count against hand size when drawing cards at the start of programming.",
    cost: VARIANT_COMPLEXITY.criticalHaywire,
    complexityRationale: "Haywire changes the draw/hand-size rule throughout play.",
    mentalEvent: {
      cadence: "none",
      rationale: "Critical Haywire changes the physically available programming hand; there is no separate remember-the-rule planning event."
    },
    recommendations: [
      {
        targetId: "criticalSpam",
        text: "Critical SPAM pairs well with Critical Haywire for a harsher damage game."
      }
    ],
    applyBundle: applyBooleanField("criticalHaywire")
  },
  {
    id: "permanentShutdown",
    label: "Permanent Shutdown",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-permanent-shutdown",
    defaultState: "off",
    description: "A player that has nothing but SPAM in hand after drawing cards has their robot destroyed and is out of the game.",
    cost: VARIANT_COMPLEXITY.permanentShutdown,
    complexityRationale: "Adds one persistent elimination condition tied to heavy SPAM accumulation.",
    mentalEvent: {
      cadence: "none",
      rationale: "Permanent Shutdown changes the strategic value of accumulating SPAM; it does not add a separate remember-the-rule event during ordinary programming."
    },
    requiresAnyOf: ["criticalSpam"],
    applyBundle: applyBooleanField("permanentShutdown")
  },
  // Variant batch 3 (2026-11-23): a played SPAM is a blank register.
  {
    id: "blankSpam",
    label: "Blank SPAM",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-blank-spam",
    defaultState: "off",
    description: "A played SPAM card is blank: do not replace it with the top card of your deck. The robot does not move in that register; board elements still act.",
    cost: VARIANT_COMPLEXITY.blankSpam,
    complexityRationale: "One persistent rule changes how a played SPAM card resolves; it removes the random card rather than adding a decision.",
    mentalEvent: {
      cadence: "none",
      rationale: "Blank SPAM makes a played SPAM a known empty register; there is nothing extra to remember while programming."
    },
    // Less Spammy Game discards SPAM from hand, so SPAM is almost never played.
    incompatibleWith: ["lessSpammyGame"],
    applyBundle: applyBooleanField("blankSpam")
  },
  // Variant batch 3 (2026-12-14): upgrade rules. Each picks its Energy value
  // table (energy-value-tables.js) or changes the starting Energy.
  {
    id: "extraUpgradeSlot",
    label: "Extra Upgrade Slot",
    sourceLabel: "Robo Rally Transformers",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-extra-upgrade-slot",
    defaultState: "off",
    description: "Each robot may have up to 4 permanent upgrades installed instead of 3.",
    cost: VARIANT_COMPLEXITY.extraUpgradeSlot,
    complexityRationale: "One persistent rule raises the permanent upgrade limit; nothing else changes.",
    mentalEvent: {
      cadence: "none",
      rationale: "A higher slot limit is checked only when installing; there is nothing to remember while programming."
    },
    incompatibleWith: ["lighterGame", "stockBots"],
    recommendations: [
      {
        targetId: "extraStartingEnergy",
        text: "Extra Starting Energy comes with the extra upgrade slot in Robo Rally Transformers."
      }
    ],
    applyBundle: applyBooleanField("extraUpgradeSlot")
  },
  {
    id: "stockBots",
    label: "Stock Bots",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-stock-bots",
    defaultState: "off",
    description: "Remove the permanent upgrade cards from the upgrade deck: robots use only temporary upgrades.",
    cost: VARIANT_COMPLEXITY.stockBots,
    complexityRationale: "A setup change that removes cards; play is otherwise unchanged and simpler.",
    mentalEvent: {
      cadence: "none",
      rationale: "Fewer kinds of upgrades in play; nothing extra to remember."
    },
    incompatibleWith: ["lighterGame", "extraUpgradeSlot"],
    applyBundle: applyBooleanField("stockBots")
  },
  {
    id: "extraStartingEnergy",
    label: "Extra Starting Energy",
    sourceLabel: "Robo Rally Transformers (+1)",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-extra-starting-energy",
    defaultState: "off",
    description: "Each robot starts with 1 to 3 more Energy than usual; the course notes give the amount.",
    cost: VARIANT_COMPLEXITY.extraStartingEnergy,
    complexityRationale: "A setup change in the starting Energy; nothing persists during play.",
    mentalEvent: {
      cadence: "none",
      rationale: "Starting Energy is handed out at setup; nothing to remember during play."
    },
    incompatibleWith: ["lighterGame"],
    applyBundle: applyBooleanField("extraStartingEnergy")
  },
  {
    id: "lessDeadlyGame",
    label: "Walled In",
    officialName: "A Less Deadly Game",
    sourceLabel: "2023 rulebook",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-less-deadly-game",
    defaultState: "off",
    description: "Treats board edges as walls.",
    cost: VARIANT_COMPLEXITY.lessDeadlyGame,
    complexityRationale: "Board edges behave as walls throughout play, one persistent movement rule.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "walled-in-relevant",
      eventType: "variant-rule:walled-in",
      rationale: "Count one memory event only in a turn where an otherwise off-board move is actually stopped by the Walled In rule."
    },
    applyBundle: applyBooleanField("lessDeadlyGame")
  },
  {
    id: "moreDeadlyGame",
    label: "Hard Reboot",
    officialName: "A More Deadly Game",
    sourceLabel: "2023 rulebook",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-more-deadly-game",
    defaultState: "off",
    description: "Rebooting deals 3 damage instead of 2.",
    cost: VARIANT_COMPLEXITY.moreDeadlyGame,
    complexityRationale: "Reboot damage changes throughout play, one persistent recovery rule.",
    mentalEvent: {
      cadence: "none",
      rationale: "Rebooting ends the robot's turn; the extra damage is the mechanical consequence and does not add a separate planning-memory event."
    },
    applyBundle: applyBooleanField("moreDeadlyGame")
  },
  {
    id: "cuttingFloor",
    label: "Cutting Floor",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-cutting-floor",
    defaultState: "off",
    description: "All board lasers deal double damage.",
    cost: VARIANT_COMPLEXITY.cuttingFloor,
    complexityRationale: "One persistent in-game rule changes an existing board element; players must remember that board lasers are more dangerous.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "board-laser-relevant",
      eventType: "variant-rule:cutting-floor",
      rationale: "Remember once in a turn that board lasers deal double damage when board-laser danger is relevant; repeated lasers in the same turn do not create repeated memory events."
    },
    availability: {
      type: "featureTypeAvailable",
      featureType: "laser",
      reason: "Requires board lasers in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["laser"],
      reason: "Cutting Floor needs at least one selected board with a board laser."
    },
    applyBundle: applyBooleanField("cuttingFloor")
  },
  {
    id: "flamingOil",
    label: "Flaming Oil",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-flaming-oil",
    defaultState: "off",
    description: "Oil slicks deal 1 damage when a robot enters any oil during a register, and 1 additional damage if it ends that register on oil.",
    cost: VARIANT_COMPLEXITY.flamingOil,
    complexityRationale: "Oil gains one persistent damage rule that matters whenever oil is encountered.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "flaming-oil-relevant",
      eventType: "variant-rule:flaming-oil",
      rationale: "Remember once in a turn that oil is damaging when Flaming Oil is actually relevant; multiple oil spaces or both entry/end damage in that turn do not create repeated memory events."
    },
    availability: {
      type: "featureTypeAvailable",
      featureType: "oil",
      reason: "Requires oil slicks in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["oil"],
      reason: "Flaming Oil needs at least one selected board with oil."
    },
    applyBundle: applyBooleanField("flamingOil")
  },
  {
    id: "repulsorOverdrive",
    label: "Repulsor Overdrive",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-repulsor-overdrive",
    defaultState: "off",
    description: "Repulsors push robots twice the full distance of the triggering Move card.",
    cost: VARIANT_COMPLEXITY.repulsorOverdrive,
    complexityRationale: "Repulsors gain one persistent altered-movement rule.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "repulsor-overdrive-relevant",
      eventType: "variant-rule:repulsor-overdrive",
      rationale: "Remember once in a turn that a repulsor doubles the triggering Move-card bounce when the selected route actually triggers a repulsor."
    },
    availability: {
      type: "featureTypeAvailable",
      featureType: "repulsor",
      reason: "Requires repulsor fields in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["repulsor"],
      reason: "Repulsor Overdrive needs at least one selected board with a repulsor."
    },
    applyBundle: applyBooleanField("repulsorOverdrive")
  },
  // Square swaps (variant batch 1, 2026-11-13): each turns a printed element
  // into another for the whole game (src/generation/square-swaps.js). The
  // requirement and the "does nothing" check look at the printed squares
  // (`printedSquares`), since the swap removes or renames what they count.
  ...[
    {
      id: "coldStorage",
      label: "Cold Storage",
      description: "All water is frozen into ice, which works like an oil slick (not for Flaming Oil). Currents in water stop; pits in water stay.",
      featureTypes: ["water"],
      incompatibleWith: ["flamingOil", "radioactiveGunk", "tarSpills"],
      reason: "Requires water in the selected sets.",
      refersTo: ["oil"],
      setReason: "Requires water and oil slicks in the selected sets."
    },
    {
      id: "radioactiveGunk",
      label: "Radioactive Gunk",
      description: "Water and radioactive waste count as both: water squares also act as radioactive waste, and waste squares also act as water.",
      featureTypes: ["water", "radioactiveWaste"],
      reason: "Requires water or radioactive waste in the selected sets.",
      refersTo: ["water", "radioactiveWaste"],
      setReason: "Requires water and radioactive waste in the selected sets."
    },
    {
      id: "factoryStoodStill",
      label: "The Day the Factory Stood Still",
      description: "Conveyor belts do not move. Water and radioactive waste currents still do, and every other board element works as usual.",
      featureTypes: ["belt"],
      incompatibleWith: ["movingTargets"],
      reason: "Requires conveyor belts in the selected sets."
    },
    {
      id: "lavaPits",
      label: "Lava Pits",
      description: "Fire pits are ordinary pits.",
      featureTypes: ["firePit"],
      incompatibleWith: ["shallowPits"],
      reason: "Requires fire pits in the selected sets.",
      refersTo: ["pit"],
      setReason: "Requires fire pits and pits in the selected sets."
    },
    {
      id: "shallowPits",
      label: "Shallow Pits",
      description: "Pits do not destroy robots. A robot entering a pit stops there and takes 1 damage; after entering one in registers 1-4 the robot does not move in register 5 (the card is still played), and lasers do not hit a robot in a pit. Falling off the board still reboots.",
      featureTypes: ["pit"],
      reason: "Requires pits in the selected sets."
    },
    {
      id: "batteryPitStops",
      label: "Batteries Are Pit Stops",
      description: "Batteries work as pit stops. With Dynamic Archiving they still archive.",
      featureTypes: ["battery"],
      incompatibleWith: ["batteryOvercharge"],
      reason: "Requires batteries in the selected sets.",
      refersTo: ["pitStop"],
      setReason: "Requires batteries and pit stops in the selected sets."
    },
    {
      id: "spaceBridgeNetwork",
      label: "Space Bridge Network",
      description: "Every teleporter is a Space Bridge instead, connecting to each other.",
      featureTypes: ["teleporter"],
      reason: "Requires teleporters in the selected sets.",
      refersTo: ["spaceBridge"],
      setReason: "Requires teleporters and space bridges in the selected sets."
    },
    {
      id: "napalmDeath",
      label: "Napalm Death",
      description: "Flamethrowers fire in every register.",
      featureTypes: ["flamethrower"],
      reason: "Requires flamethrowers in the selected sets."
    },
    {
      id: "pistonCup",
      label: "Piston Cup",
      description: "Pushers push and crushers crush in every register.",
      featureTypes: ["push", "crusher"],
      reason: "Requires pushers or crushers in the selected sets."
    },
    {
      id: "tarSpills",
      label: "Tar Spills",
      description: "Oil slicks are tar. A robot entering tar stops there, whatever moved it. A Move or Back Up started on tar moves 1 square less (Move 1 and Back Up do nothing), as from water.",
      featureTypes: ["oil"],
      incompatibleWith: ["flamingOil"],
      reason: "Requires oil slicks in the selected sets."
    },
    {
      id: "scramblers",
      label: "Scramblers",
      description: "Board lasers are scramblers: every square of a laser beam acts as a randomizer, and board lasers deal no damage. Robots do not block scrambler beams.",
      featureTypes: ["laser"],
      incompatibleWith: ["cuttingFloor"],
      reason: "Requires board lasers in the selected sets.",
      refersTo: ["randomizer"],
      setReason: "Requires board lasers and randomizers in the selected sets."
    }
  ].map((swap) => ({
    id: swap.id,
    label: swap.label,
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: `variant-${swap.id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
    defaultState: "off",
    description: swap.description,
    cost: VARIANT_COMPLEXITY[swap.id],
    complexityRationale: "One persistent rule changes how a printed board element works.",
    // Same trigger style as the other factory-floor rules (user 2026-11-13):
    // remember the rule once in a turn whose route touches a changed square.
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "square-swap-relevant",
      eventType: `variant-rule:${swap.id}`,
      rationale: "Remember once in a turn that the rule changes this element when the route enters, passes or ends on a changed square."
    },
    printedSquares: true,
    ...(swap.incompatibleWith ? { incompatibleWith: swap.incompatibleWith } : {}),
    // A swap that refers to another element's official rule is offered only
    // when the selected sets have that element too (user 2026-12-14); on the
    // course one of its own elements is enough.
    availability: swap.refersTo
      ? {
        type: "featureTypesAllAvailable",
        featureTypes: [...new Set([...swap.featureTypes, ...swap.refersTo])],
        courseFeatureTypes: swap.featureTypes,
        reason: swap.setReason
      }
      : swap.featureTypes.length === 1
        ? { type: "featureTypeAvailable", featureType: swap.featureTypes[0], reason: swap.reason }
        : { type: "featureTypesAnyAvailable", featureTypes: swap.featureTypes, reason: swap.reason },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: swap.featureTypes,
      reason: `${swap.label} needs at least one selected board with ${swap.reason.replace(/^Requires | in the selected sets\.$/g, "")}.`
    },
    applyBundle: applyBooleanField(swap.id)
  })),
  // Ramp rules (user 2026-11-16): they change movement itself, so they reach
  // the route search as analysis options (movement.js).
  ...[
    {
      id: "steepRamps",
      label: "Steep Ramps",
      description: "Climbing a ramp counts as two extra squares of open floor instead of one, so only a Move 3 that starts on the ramp square gets up. Jump ramps are not affected.",
      featureType: "ramp",
      reason: "Requires ramps in the selected sets.",
      requirement: "Steep Ramps needs at least one selected board with a ramp."
    },
    {
      id: "turboRamps",
      label: "Turbo Ramps",
      description: "A robot jumping off a jump ramp flies one square further than the squares it moved to reach the ramp.",
      featureType: "jumpRamp",
      reason: "Requires jump ramps in the selected sets.",
      requirement: "Turbo Ramps needs at least one selected board with a jump ramp."
    }
  ].map((rule) => ({
    id: rule.id,
    label: rule.label,
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: `variant-${rule.id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
    defaultState: "off",
    description: rule.description,
    cost: VARIANT_COMPLEXITY[rule.id],
    complexityRationale: "One persistent rule changes how a board element moves robots.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "ramp-rule-relevant",
      eventType: `variant-rule:${rule.id}`,
      rationale: "Remember once in a turn that the rule changes this ramp when the route enters, passes or ends on one."
    },
    availability: { type: "featureTypeAvailable", featureType: rule.featureType, reason: rule.reason },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: [rule.featureType],
      reason: rule.requirement
    },
    applyBundle: applyBooleanField(rule.id)
  })),
  // Variant batch 2 (2026-11-18): a damage price on every warp.
  {
    id: "perilsOfTheWarp",
    label: "Perils of the Warp",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-perils-of-the-warp",
    defaultState: "off",
    description: "Every time a robot goes through a portal, is moved by a teleporter or crosses a space bridge, it takes 1 damage.",
    cost: VARIANT_COMPLEXITY.perilsOfTheWarp,
    complexityRationale: "One persistent rule adds damage to existing board elements.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "warp-damage-relevant",
      eventType: "variant-rule:perils-of-the-warp",
      rationale: "Remember once in a turn that a warp deals damage when the route uses one."
    },
    availability: {
      type: "featureTypesAnyAvailable",
      featureTypes: ["portal", "teleporter", "spaceBridge"],
      reason: "Requires portals, teleporters or space bridges in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["portal", "teleporter", "spaceBridge"],
      reason: "Perils of the Warp needs at least one selected board with a portal, teleporter or space bridge."
    },
    applyBundle: applyBooleanField("perilsOfTheWarp")
  },
  {
    id: "batteryOvercharge",
    label: "Battery Overcharge",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-battery-overcharge",
    defaultState: "off",
    description: "A battery gives 2 Energy instead of 1, and every time it gives Energy the robot also takes 1 damage.",
    cost: VARIANT_COMPLEXITY.batteryOvercharge,
    complexityRationale: "One persistent rule changes what an existing board element gives.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "battery-overcharge-relevant",
      eventType: "variant-rule:battery-overcharge",
      rationale: "Remember once in a turn that the battery gives 2 Energy and 1 damage when the route takes it."
    },
    availability: {
      type: "featureTypeAvailable",
      featureType: "battery",
      reason: "Requires batteries in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["battery"],
      reason: "Battery Overcharge needs at least one selected board with a battery."
    },
    applyBundle: applyBooleanField("batteryOvercharge")
  },
  {
    // Robo Rally 2016's batteries (user 2026-12-15): only the cube put on at
    // setup, first come first served (energy-economy.js, route-evaluation.js).
    id: "cheapBatteries",
    label: "Cheap Batteries",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-cheap-batteries",
    defaultState: "off",
    description: "During setup, put one Energy cube on each battery. The first robot to end a register on a battery takes its cube; after that the battery gives no Energy.",
    cost: VARIANT_COMPLEXITY.cheapBatteries,
    complexityRationale: "One persistent rule changes what an existing board element gives; the cubes on the board show what is left.",
    incompatibleWith: ["batteryOvercharge", "batteryPitStops", "lighterGame", "energon"],
    availability: {
      type: "featureTypeAvailable",
      featureType: "battery",
      reason: "Requires batteries in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["battery"],
      reason: "Cheap Batteries needs at least one selected board with a battery."
    },
    applyBundle: applyBooleanField("cheapBatteries")
  },
  {
    // Energon (Robo Rally Transformers; settled with the user 2026-12-07, ROADMAP
    // §15 V20): Energy cubes placed on the course like overlay tokens, from the
    // selected sets' cube supply (overlays.js placeEnergonCubes). The model is the
    // first-come Energon claim (energy-economy.js). Dropped for a course that got
    // no cubes, like any rule with nothing to act on.
    id: "energon",
    label: "Energon",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-energon",
    defaultState: "off",
    description: "During setup, put an Energy cube on each Energon square (the orange squares on the map). A robot that enters an Energon square, passing through included, takes its cube (+1 Energy); after that the square is empty.",
    cost: VARIANT_COMPLEXITY.energon,
    complexityRationale: "Setup places cubes on the course; the cubes on the board show what is left.",
    incompatibleWith: ["cheapBatteries"],
    availability: {
      type: "featureTypeAvailable",
      featureType: "energon",
      reason: "Requires Robo Rally: Transformers among the selected sets."
    },
    applyBundle: applyBooleanField("energon")
  },
  {
    // Settled with the user 2026-11-18 (ROADMAP §15 V24); the plain-floor test
    // is isOpenRoadSquare (board-geometry.js), the move in movement.js.
    id: "openRoad",
    label: "Open Road",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-open-road",
    defaultState: "off",
    description: "Every square of plain floor is a road in every direction: a Move or Back Up card started there moves the robot one square further, whatever its facing. Start spaces count, and so do squares with walls, ledges, repulsors, lasers, randomizers, flamethrowers, crushers or pushers; a checkpoint, any other element or a square of a Transformers board does not.",
    cost: VARIANT_COMPLEXITY.openRoad,
    complexityRationale: "One persistent rule changes how most of the floor moves robots.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "square-swap-relevant",
      eventType: "variant-rule:openRoad",
      rationale: "Remember once in a turn that a Move or Back Up started on plain floor goes one square further."
    },
    // It refers to the Transformers road rules, so Transformers must be among
    // the selected sets (user 2026-12-15), and its plain floor comes from the
    // other sets' boards.
    availability: {
      type: "expansionAndOtherSelected",
      expansionId: "transformers",
      reason: "Requires Robo Rally: Transformers and another set in the selected sets."
    },
    constructionRequirement: {
      type: "boardFromOtherExpansion",
      expansionId: "transformers",
      reason: "Open Road needs at least one selected board from a set other than Robo Rally: Transformers."
    },
    applyBundle: applyBooleanField("openRoad")
  },
  {
    id: "gyroStabilizers",
    label: "Gyro Stabilizers",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-gyro-stabilizers",
    defaultState: "off",
    description: "Turns caused by board elements are optional: a robot may refuse being turned by a gear, a conveyor, a road corner or a building doorway.",
    cost: VARIANT_COMPLEXITY.gyroStabilizers,
    complexityRationale: "One persistent rule: each element turn becomes a choice, which mostly makes plans simpler (keep facing).",
    mentalEvent: {
      cadence: "none",
      rationale: "Refusing a turn is the simple plan (keep the facing); the rotations a robot takes stay in the ledger as before, so no separate memory event."
    },
    applyBundle: applyBooleanField("gyroStabilizers")
  },
  {
    id: "missileBanks",
    label: "Missile Banks",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-missile-banks",
    defaultState: "off",
    description: "A homing missile hits every other robot for 1 damage instead of one chosen target.",
    cost: VARIANT_COMPLEXITY.missileBanks,
    complexityRationale: "One persistent rule changes an existing board element; it removes the target choice rather than adding a decision.",
    availability: {
      type: "featureTypeAvailable",
      featureType: "homingMissile",
      reason: "Requires homing missiles in the selected sets."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["homingMissile"],
      reason: "Missile Banks needs at least one selected board with a homing missile."
    },
    applyBundle: applyBooleanField("missileBanks")
  },
  {
    id: "setToKill",
    label: "Set to Kill",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-set-to-kill",
    defaultState: "off",
    description: "Robots' main lasers deal double damage.",
    cost: VARIANT_COMPLEXITY.setToKill,
    complexityRationale: "Robot main lasers gain one persistent damage-resolution rule; no separate programming-turn mental event.",
    applyBundle: applyBooleanField("setToKill")
  },
  {
    id: "setToStun",
    label: "Set to Stun",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-set-to-stun",
    defaultState: "off",
    description: "Put SPAM drawn from damage caused by robots' main lasers in the damage discard pile.",
    cost: VARIANT_COMPLEXITY.setToStun,
    complexityRationale: "Robot main-laser damage gains one persistent SPAM-resolution rule; no separate programming-turn mental event.",
    applyBundle: applyBooleanField("setToStun")
  },
  {
    id: "dynamicArchiving",
    label: "Dynamic Archiving",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-dynamic-archiving",
    // Intentionally preselected as Allowed: Dynamic Archiving is familiar to many
    // players of earlier Robo Rally editions, and the visible preselection also
    // serves as a gentle cue that the optional-rule selectors are worth exploring.
    defaultState: "allowed",
    description: "Robots archive when they end a register on a checkpoint or battery space.",
    cost: VARIANT_COMPLEXITY.dynamicArchiving,
    complexityRationale: "Archive location changes dynamically during play, one persistent recovery rule.",
    exclusiveGroups: ["recoveryRule"],
    applyBundle: (bundle) => {
      bundle.recoveryRule = "dynamic_archiving";
    }
  },
  {
    id: "homeReboot",
    label: "Home Reboot",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-home-reboot",
    defaultState: "off",
    description: "Robots reboot at the reboot token on their home dock.",
    cost: VARIANT_COMPLEXITY.homeReboot,
    complexityRationale: "Uses the ordinary reboot procedure with a fixed home-dock destination; it adds essentially no extra scenario-management burden.",
    exclusiveGroups: ["recoveryRule"],
    applyBundle: (bundle) => {
      bundle.recoveryRule = "home_reboot";
    }
  },
  {
    id: "instantReboot",
    label: "Instant Reboot",
    category: VARIANT_CATEGORIES.robots,
    controlId: "variant-instant-reboot",
    defaultState: "off",
    description: "A destroyed robot reboots at once on a square next to where it was destroyed (not a pit), facing any direction; a robot that left the board comes back on the square it left from. It takes the reboot damage, discards its card in the next register and goes on with the rest of its program. If every square next to it is a pit, it is placed on one of them and reboots from there next turn.",
    cost: VARIANT_COMPLEXITY.instantReboot,
    complexityRationale: "Replaces the reboot procedure: a nearby square and facing to pick, and the next card to skip, each time a robot is destroyed.",
    recoveryRuleValue: "instant_reboot",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "reboot-rule-relevant",
      eventType: "variant-rule:instant-reboot",
      rationale: "Count one memory event in a turn where the robot is destroyed: it picks its square and facing and must skip its next card."
    },
    exclusiveGroups: ["recoveryRule"],
    applyBundle: (bundle) => {
      bundle.recoveryRule = "instant_reboot";
    }
  },
  {
    id: "hazardousFlags",
    label: "Hazardous Checkpoints",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-hazardous-flags",
    defaultState: "off",
    description: "Board elements under checkpoints stay active without moving the checkpoints.",
    cost: VARIANT_COMPLEXITY.hazardousFlags,
    complexityRationale: "One persistent rule keeps covered board elements active under checkpoints.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "hazardous-flag-relevant",
      eventType: "variant-rule:hazardous-flags",
      rationale: "Remember once in a turn that a normally suppressed board element remains active under a checkpoint when the selected route actually interacts with such a checkpoint tile."
    },
    constructionRequirement: {
      type: "checkpointSuppressibleBoardFeature",
      reason: "Hazardous Flags needs at least one selected board with a feature that a normal checkpoint would suppress."
    },
    applyBundle: applyBooleanField("hazardousFlags")
  },
  {
    id: "repairStations",
    label: "Repair Stations",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-repair-stations",
    defaultState: "off",
    description: "At the end of register 5, a robot on a checkpoint removes 1 Damage card. The Virtual Bots entry is not a repair station.",
    cost: VARIANT_COMPLEXITY.repairStations,
    complexityRationale: "Ordinary checkpoints gain one persistent end-of-turn repair rule.",
    mentalEvent: {
      cadence: "once-per-game-turn",
      trigger: "repair-station-relevant",
      eventType: "variant-rule:repair-station",
      rationale: "Remember once in a turn that an ordinary checkpoint can repair at register 5 when the selected route actually ends register 5 there."
    },
    applyBundle: applyBooleanField("repairStations")
  },
  {
    id: "movingTargets",
    label: "Moving Targets",
    category: VARIANT_CATEGORIES.factoryFloor,
    controlId: "variant-moving-targets",
    defaultState: "off",
    description: "During each register, checkpoints on conveyors move with the belts; return them to their marked re-entry spaces when they would leave the conveyor or stop moving.",
    cost: VARIANT_COMPLEXITY.movingTargets,
    complexityRationale: "Moving checkpoints create unusually stateful register-by-register programming consequences, so this is the current clear complexity-2 rule.",
    mentalEvent: {
      cadence: "once-per-register",
      trigger: "moving-target-tracking",
      eventType: "variant-rule:moving-target-tracking",
      rationale: "A moving checkpoint must be mentally advanced relative to every programmed register; unlike ordinary variant-memory rules, this contributes one tracking event per relevant register."
    },
    constructionRequirement: {
      type: "boardFeatureAnyOf",
      featureTypes: ["belt"],
      reason: "Moving Targets needs at least one selected board with a conveyor."
    },
    applyBundle: applyBooleanField("movingTargets")
  },
  {
    id: "extraDocks",
    label: "Extra Docks",
    category: VARIANT_CATEGORIES.boardLayout,
    controlId: "variant-extra-docks",
    defaultState: "off",
    description: "Allows more than one physical docking bay.",
    cost: VARIANT_COMPLEXITY.extraDocks,
    complexityRationale: "Setup-only dock-layout choice; once robots start, no additional rule remains in play.",
    exclusiveGroups: ["dockLayout"],
    availability: {
      type: "physicalDockGroupsAtLeast",
      count: 2,
      reason: "Requires at least two physical docking bays in the selected sets."
    },
    stateLabels: {
      off: { label: "No", shortLabel: "No" },
      allowed: { label: "Allow", shortLabel: "Allow" },
      forced: { label: "Must", shortLabel: "Must" }
    },
    applyBundle: applyBooleanField("extraDocks")
  },
  {
    id: "noDocks",
    label: "No Docks",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-no-docks",
    defaultState: "off",
    description: "Use one full exposed outer board edge as the starting zone instead of a docking bay.",
    cost: VARIANT_COMPLEXITY.noDocks,
    complexityRationale: "Setup-only starting-zone choice; once robots start, no additional rule remains in play.",
    exclusiveGroups: ["dockLayout"],
    incompatibleWith: ["homeReboot"],
    applyBundle: applyBooleanField("noDocks")
  },
  {
    id: "sandwichedDock",
    label: "Sandwiched Dock",
    category: VARIANT_CATEGORIES.boardLayout,
    controlId: "variant-sandwiched-dock",
    defaultState: "off",
    description: "Allows a docking bay placed between factory boards, with boards along both of its long sides.",
    cost: VARIANT_COMPLEXITY.sandwichedDock,
    complexityRationale: "Setup-only dock placement; once robots start, no additional rule remains in play.",
    exclusiveGroups: ["dockLayout"],
    applyBundle: applyBooleanField("sandwichedDock")
  },
  {
    id: "factoryRejects",
    label: "Factory Rejects",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-factory-rejects",
    defaultState: "off",
    description: "Hand size is 7 instead of 9.",
    sourceRelation: { source: "previous-editions", relation: "altered" },
    cost: VARIANT_COMPLEXITY.factoryRejects,
    complexityRationale: "One simple programming-phase procedure changes the draw count; it adds rule-list clutter but no separate during-programming reminder.",
    mentalEvent: {
      cadence: "none",
      rationale: "The smaller hand is already physically present when choosing cards, so there is no separate remember-the-rule planning event."
    },
    applyBundle: applyBooleanField("factoryRejects")
  },
  {
    id: "startupSpinUp",
    label: "Startup Spin-Up",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-startup-spin-up",
    defaultState: "off",
    description: "During setup, robots can start with any facing.",
    cost: VARIANT_COMPLEXITY.startupSpinUp,
    complexityRationale: "Setup-only facing choice; it creates no persistent rule after play begins.",
    applyBundle: applyBooleanField("startupSpinUp")
  },
  {
    id: "virtualBots",
    label: "Virtual Bots",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-virtual-bots",
    defaultState: "off",
    description: "Removes docking bays and starts every robot as a Virtual Bot from one shared entry point. Virtual Bots move normally but do not interact with robots or other Virtual Bots until they become physical robots at the end of a turn.",
    cost: VARIANT_COMPLEXITY.virtualBots,
    complexityRationale: "Virtual/non-interacting state persists into opening play, so this is an in-game rule rather than setup-only, but it is still one compact rule package.",
    mentalEvent: {
      cadence: "none",
      rationale: "The model intentionally represents the player route-branching opportunity through strategic traffic pressure rather than charging a separate Virtual Bots memory event."
    },
    exclusiveGroups: ["startingSpaceSetup", "dockLayout"],
    incompatibleWith: ["homeReboot"],
    recommendations: [
      {
        targetId: "startupSpinUp",
        text: "Startup Spin-Up pairs well with the shared-entry setup by giving each robot more freedom in how it leaves the start."
      },
      {
        targetId: "dynamicArchiving",
        text: "Dynamic Archiving pairs well with the shared-entry setup by letting recovery points develop naturally during the race."
      }
    ],
    applyBundle: applyBooleanField("virtualBots")
  },
  {
    id: "lessForeshadowing",
    label: "Less Foreshadowing",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-less-foreshadowing",
    defaultState: "off",
    description: "At the end of each round, shuffle your programming deck, discard pile, and non-damage cards in hand together to form a new programming deck.",
    cost: VARIANT_COMPLEXITY.lessForeshadowing,
    complexityRationale: "The deck-reset procedure recurs every round, so it is one persistent special rule even though it adds no separate programming-time mental event.",
    mentalEvent: {
      cadence: "none",
      rationale: "The reset determines the cards physically available before programming; it is not an extra fact the player must remember while choosing the program."
    },
    applyBundle: applyBooleanField("lessForeshadowing")
  },
  {
    id: "classicSharedDeck",
    label: "Shared Deck",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-classic-shared-deck",
    defaultState: "off",
    description: "Use one shared programming deck. Damage SPAM gained by a player goes directly into that player's next hand.",
    cost: VARIANT_COMPLEXITY.classicSharedDeck,
    complexityRationale: "The shared draw/damage procedure is one persistent special rule; it changes card state but requires no separate programming-time reminder.",
    mentalEvent: {
      cadence: "none",
      rationale: "The shared draw environment changes card availability itself; it does not add a separate remember-the-rule event while selecting a program."
    },
    // SPAM Filter depends on a personal discard pile, which Shared Deck removes.
    incompatibleWith: ["lessSpammyGame"],
    applyBundle: applyBooleanField("classicSharedDeck")
  },
  {
    id: "driftDeck",
    label: "Drift Deck",
    category: VARIANT_CATEGORIES.programming,
    controlId: "variant-drift-deck",
    defaultState: "off",
    description: "Use the 22 planning cards from Robo Rally: Transformers instead of the program cards. Drift Left and Drift Right move one space sideways without turning; there are three of each Turn instead of four.",
    cost: VARIANT_COMPLEXITY.driftDeck,
    complexityRationale: "A different deck is one persistent special rule; drift cards are ordinary moves once learned.",
    mentalEvent: {
      cadence: "none",
      rationale: "Drift cards are options in the hand, not an extra fact to remember while programming."
    },
    availability: {
      type: "expansionSelected",
      expansionId: "transformers",
      reason: "Requires Robo Rally: Transformers in the selected sets."
    },
    applyBundle: applyBooleanField("driftDeck")
  },
  {
    id: "competitiveMode",
    label: "Competitive Mode",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-competitive-mode",
    defaultState: "off",
    description: "Before the game, players take turns blocking starting spaces, then choose strategically from the remaining starts.",
    cost: VARIANT_COMPLEXITY.competitiveMode,
    complexityRationale: "Blocking and strategic start selection add one substantial setup procedure even though the rule is finished before normal play begins.",
    exclusiveGroups: ["startingSpaceSetup"],
    recommendations: [
      {
        targetId: "lighterGame",
        text: "Energy Crisis / A Lighter Game pairs well with Competitive Mode when you want the starting-space contest to be less affected by upgrades and Energy."
      }
    ],
    applyBundle: applyBooleanField("competitiveMode")
  },
  {
    id: "payToWin",
    label: "Pay to Win",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-pay-to-win",
    defaultState: "off",
    description: "Some starting spaces cost starting Energy; pay the shown cost when choosing a start.",
    cost: VARIANT_COMPLEXITY.payToWin,
    complexityRationale: "Starting-space price evaluation adds one setup decision layer even though no special rule remains after starting spaces are chosen.",
    exclusiveGroups: ["startingSpaceSetup"],
    incompatibleWith: ["lighterGame"],
    applyBundle: applyBooleanField("payToWin")
  },
  {
    id: "subsidizedStarts",
    label: "Subsidized Starts",
    category: VARIANT_CATEGORIES.setup,
    controlId: "variant-subsidized-starts",
    defaultState: "off",
    description: "Some starting spaces grant extra starting Energy; add the shown subsidy when choosing a start.",
    cost: VARIANT_COMPLEXITY.subsidizedStarts,
    complexityRationale: "Starting-space subsidy evaluation adds one setup decision layer even though no special rule remains after starting spaces are chosen.",
    exclusiveGroups: ["startingSpaceSetup"],
    incompatibleWith: ["lighterGame"],
    applyBundle: applyBooleanField("subsidizedStarts")
  },
  {
    id: "staggeredBoards",
    label: "Staggered Boards",
    category: VARIANT_CATEGORIES.boardLayout,
    controlId: "variant-staggered-boards",
    defaultState: "off",
    description: "Allows the main boards to be offset instead of forming a straight aligned block.",
    cost: VARIANT_COMPLEXITY.staggeredBoards,
    complexityRationale: "Board offset is embodied by the physical layout; there is no special rule to remember after setup.",
    stateLabels: {
      off: { label: "Require aligned boards", shortLabel: "Aligned" },
      allowed: { label: "Allow board offsets", shortLabel: "Allow" },
      forced: { label: "Allow board offsets", shortLabel: "Allow" }
    },
    applyBundle: (bundle) => {
      bundle.staggeredBoards = true;
      bundle.alignedLayout = false;
    }
  }
];

export const VARIANT_DEFINITIONS = VARIANT_DEFINITION_ROWS
  .map((variant) => ({ ...variant }))
  .sort((left, right) => left.label.localeCompare(right.label));

export const VARIANT_CONTROL_IDS = Object.fromEntries(
  VARIANT_DEFINITIONS.map((variant) => [variant.id, variant.controlId])
);

export function getVariantDefinition(variantId) {
  return VARIANT_DEFINITIONS.find((variant) => variant.id === variantId) ?? null;
}

export function getVariantMentalEventRule(variantId) {
  return getVariantDefinition(variantId)?.mentalEvent ?? null;
}

// Runs for every simulated register (mental ledger), so the rules that can
// raise an event are picked once and the result is kept per options object.
let MENTAL_EVENT_VARIANTS = null;
const ACTIVE_MENTAL_EVENT_RULES = new WeakMap();

export function getActiveVariantMentalEventRules(activeVariants = {}) {
  const cacheable = activeVariants && typeof activeVariants === "object";
  if (cacheable) {
    const cached = ACTIVE_MENTAL_EVENT_RULES.get(activeVariants);
    if (cached) return cached;
  }
  MENTAL_EVENT_VARIANTS ??= VARIANT_DEFINITIONS.filter((variant) => (
    ["once-per-game-turn", "once-per-register"].includes(variant?.mentalEvent?.cadence) &&
    variant?.mentalEvent?.trigger
  ));
  const rules = MENTAL_EVENT_VARIANTS
    .filter((variant) => (
      Boolean(activeVariants?.[variant.id]) ||
      Boolean(variant.recoveryRuleValue && activeVariants?.recoveryRule === variant.recoveryRuleValue)
    ))
    .map((variant) => ({
      variantId: variant.id,
      label: variant.label,
      ...variant.mentalEvent
    }));
  if (cacheable) ACTIVE_MENTAL_EVENT_RULES.set(activeVariants, rules);
  return rules;
}

export function getVariantRequirementIds(variantId) {
  return getVariantDefinition(variantId)?.requiresAnyOf ?? [];
}

export function getVariantExclusiveGroupIds(variantId) {
  return getVariantDefinition(variantId)?.exclusiveGroups ?? [];
}

export function getVariantExclusiveGroupDefinition(groupId) {
  return VARIANT_EXCLUSIVE_GROUPS[groupId] ?? null;
}

export function getVariantExclusiveGroupConflict(leftVariantId, rightVariantId) {
  if (!leftVariantId || !rightVariantId || leftVariantId === rightVariantId) {
    return null;
  }
  const rightGroups = new Set(getVariantExclusiveGroupIds(rightVariantId));
  const sharedGroupId = getVariantExclusiveGroupIds(leftVariantId)
    .find((groupId) => rightGroups.has(groupId));
  if (!sharedGroupId) {
    return null;
  }
  const compatible = (getVariantExclusiveGroupDefinition(sharedGroupId)?.compatiblePairs ?? [])
    .some(([first, second]) => (
      (first === leftVariantId && second === rightVariantId) ||
      (first === rightVariantId && second === leftVariantId)
    ));
  if (compatible) {
    return null;
  }
  return {
    id: sharedGroupId,
    ...(getVariantExclusiveGroupDefinition(sharedGroupId) ?? {})
  };
}

export function getVariantAvailabilityRule(variantId) {
  return getVariantDefinition(variantId)?.availability ?? null;
}

export function getVariantConstructionRequirement(variantId) {
  return getVariantDefinition(variantId)?.constructionRequirement ?? null;
}

// Soft rule relationships are deliberately separate from hard incompatibilities,
// prerequisites, and collection availability. Main evaluates these against the
// current selection/collection so suggestions and warnings can react to context
// without changing whether a rule is legal.
//
// `recommendations` is a compact UI-only shorthand for the common case where a
// Must rule suggests one or more companion rules. Keep the returned guidance
// shape stable so Main's existing availability/conflict filtering remains the
// only consumer behavior. Legacy `guidance` entries remain supported for future
// warning types or recommendation rules that need a different activation policy.
export function getVariantGuidanceRules(variantId) {
  const variant = getVariantDefinition(variantId);
  if (!variant) return [];

  const recommendations = (variant.recommendations ?? [])
    .filter((recommendation) => recommendation?.targetId && recommendation?.text)
    .map((recommendation) => ({
      kind: "suggest",
      targetId: recommendation.targetId,
      sourceActivation: "forced",
      text: recommendation.text
    }));

  return [
    ...(variant.guidance ?? []),
    ...recommendations
  ];
}

// Pay to Win and Subsidized Starts drawn together price starts both ways
// around the median start (start-pricing.js). Set from the raw rule flags only:
// the generation and analysis options fold Subsidized Starts into payToWin, so
// "payToWin && subsidizedStarts" there is true for Subsidized Starts alone.
// The key is present only when true, so single-rule courses are unchanged.
export function withSignedStartPricing(bundle) {
  if (!bundle) return bundle;
  if (bundle.payToWin && bundle.subsidizedStarts) {
    bundle.signedStartPricing = true;
  } else {
    delete bundle.signedStartPricing;
  }
  return bundle;
}

export function buildVariantBundle(activeVariants = {}, options = {}) {
  const bundle = {
    alignedLayout: true,
    recoveryRule: "reboot_tokens",
    variantComplexityBudget: options.budget ?? 0,
    variantComplexityUsed: options.usedBudget ?? 0
  };

  VARIANT_DEFINITIONS.forEach((variant) => {
    const active = Boolean(activeVariants[variant.id]);
    bundle[variant.id] = active;
    if (active) {
      variant.applyBundle?.(bundle);
    }
  });

  return withSignedStartPricing(bundle);
}

export function applyVariantGenerationOptions(baseOptions = {}, variantBundle = {}) {
  // v38: generation and analysis share one authoritative variant projection.
  // Main may add construction-only fields, but it should not maintain a second
  // hand-written list of route-analysis variant flags.
  return {
    ...baseOptions,
    ...applyVariantAnalysisOptions(baseOptions, variantBundle),
    alignedLayout: variantBundle.alignedLayout ?? baseOptions.alignedLayout,
    actFast: Boolean(variantBundle.actFast),
    competitiveMode: Boolean(variantBundle.competitiveMode),
    payToWin: Boolean(variantBundle.payToWin || variantBundle.subsidizedStarts),
    subsidizedStarts: Boolean(variantBundle.subsidizedStarts),
    extraDocks: Boolean(variantBundle.extraDocks),
    noDocks: Boolean(variantBundle.noDocks),
    sandwichedDock: Boolean(variantBundle.sandwichedDock),
    virtualBots: Boolean(variantBundle.virtualBots),
    recoveryRule: variantBundle.recoveryRule ?? baseOptions.recoveryRule
  };
}

export function applyVariantAnalysisOptions(baseOptions = {}, variantBundle = {}) {
  const virtualBots = Boolean(variantBundle.virtualBots);
  const numeric = (key) => {
    const raw = variantBundle[key];
    return raw !== null && raw !== undefined && Number.isFinite(Number(raw))
      ? Number(raw)
      : baseOptions[key];
  };

  return {
    ...baseOptions,
    // Preserve the complete registry bundle first. Analyze ignores construction-
    // only fields it does not understand, while future route-relevant variants no
    // longer disappear merely because this normalizing function was not edited.
    ...variantBundle,
    // Programming / information rules are projected too even when a particular
    // Analyze revision only uses them for uncertainty or diagnostics. This keeps
    // the registry as the single route-analysis boundary.
    actFast: Boolean(variantBundle.actFast),
    factoryRejects: Boolean(variantBundle.factoryRejects),
    classicSharedDeck: Boolean(variantBundle.classicSharedDeck),
    lessForeshadowing: Boolean(variantBundle.lessForeshadowing),
    driftDeck: Boolean(variantBundle.driftDeck),
    competitiveMode: Boolean(variantBundle.competitiveMode),
    payToWin: Boolean(variantBundle.payToWin || variantBundle.subsidizedStarts),
    subsidizedStarts: Boolean(variantBundle.subsidizedStarts),
    recoveryRule: variantBundle.recoveryRule ?? baseOptions.recoveryRule,

    // Resource knobs stay open for optional rules that alter starting Energy or
    // starting upgrade cards. Undefined values simply preserve the caller base.
    startingEnergy: numeric("startingEnergy"),
    startingEnergyDelta: numeric("startingEnergyDelta"),
    startingUpgradeCards: numeric("startingUpgradeCards"),
    startingUpgradeCardDelta: numeric("startingUpgradeCardDelta"),
    maxEnergy: numeric("maxEnergy"),
    routeRegistersPerTurn: numeric("routeRegistersPerTurn"),

    lessDeadlyGame: Boolean(variantBundle.lessDeadlyGame),
    lessSpammyGame: Boolean(variantBundle.lessSpammyGame),
    criticalSpam: Boolean(variantBundle.criticalSpam),
    criticalHaywire: Boolean(variantBundle.criticalHaywire),
    permanentShutdown: Boolean(variantBundle.permanentShutdown),
    moreDeadlyGame: Boolean(variantBundle.moreDeadlyGame),
    cuttingFloor: Boolean(variantBundle.cuttingFloor),
    flamingOil: Boolean(variantBundle.flamingOil),
    repulsorOverdrive: Boolean(variantBundle.repulsorOverdrive),
    setToKill: Boolean(variantBundle.setToKill),
    setToStun: Boolean(variantBundle.setToStun),
    upgradeWorld: Boolean(variantBundle.upgradeWorld),
    lighterGame: Boolean(variantBundle.lighterGame),
    startupSpinUp: Boolean(variantBundle.startupSpinUp),
    virtualBots,
    // Virtual Bots intentionally create strategic traffic from register 1 even
    // though the physical robots do not interact yet. This is a player-behavior
    // proxy: the shared virtual entry gives players an opportunity to branch and
    // consider competing routes. Only the uncertainty clock is held for the first
    // turn (five known-traffic registers); no separate Virtual Bots mental event.
    trafficGraceRegisters: virtualBots ? 5 : 0,
    hazardousFlags: Boolean(variantBundle.hazardousFlags),
    repairStations: Boolean(variantBundle.repairStations),
    movingTargets: Boolean(variantBundle.movingTargets)
  };
}

export function applyVariantScenarioState(baseScenario = {}, variantBundle = {}) {
  const next = {
    ...baseScenario,
    recoveryRule: variantBundle.recoveryRule ?? baseScenario.recoveryRule,
    startingEnergy: Number.isFinite(variantBundle.startingEnergy)
      ? Number(variantBundle.startingEnergy)
      : baseScenario.startingEnergy,
    startingEnergyDelta: Number.isFinite(variantBundle.startingEnergyDelta)
      ? Number(variantBundle.startingEnergyDelta)
      : baseScenario.startingEnergyDelta,
    extraStartingEnergyLevel: variantBundle.extraStartingEnergy
      ? variantBundle.extraStartingEnergyLevel ?? baseScenario.extraStartingEnergyLevel ?? null
      : null,
    variantComplexityBudget: variantBundle.variantComplexityBudget ?? baseScenario.variantComplexityBudget ?? 0,
    variantComplexityUsed: variantBundle.variantComplexityUsed ?? baseScenario.variantComplexityUsed ?? 0
  };

  VARIANT_DEFINITIONS.forEach((variant) => {
    next[variant.id] = Boolean(variantBundle[variant.id]);
  });

  return next;
}
