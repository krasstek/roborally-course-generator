// Robo Rally Course Randomizer - rules notes under the map, variant impact summary and legend
import { buildResolvedMap } from "../../board.js";
import { isOpenRoadSquare } from "../analysis/board-geometry.js";
import {
  VARIANT_DEFINITIONS,
  getVariantDefinition,
  getVariantGuidanceRules
} from "../../variants.js";
import { cachedAssets } from "../generation/assets.js";
import { countFeatureTypeInTileMap } from "../generation/board-profile.js";
import { getPlayableCheckpoints } from "../generation/checkpoints.js";
import { isMiniOverlayPiece } from "../generation/layout-geometry.js";
import { DEFAULT_STARTING_ENERGY } from "../generation/config.js";
import { ACT_FAST_MODE_IDS, formatActFastMode, formatExtraStartingEnergyLevel } from "../generation/preferences.js";
import {
  getCourseConflictingVariantIds,
  getVariantPreferenceState,
  getVariantStateCopy,
  isCheckpointActiveFeature,
  isVariantExplicitlyForced,
  normalizeVariantState,
  variantIsAvailable
} from "../generation/variant-availability.js";
import { BOARD_VIEW_MODES, countBoardLasers, getBoardViewMode } from "./board-audit.js";

export function hasSuppressedCheckpointFeatures(scenario) {
  if (!scenario?.placements?.length || !scenario?.checkpoints?.length) {
    return false;
  }

  const { tileMap } = buildResolvedMap(scenario.placements, scenario.pieceMap);

  return scenario.checkpoints.some((checkpoint) => {
    const tile = tileMap.get(`${checkpoint.x},${checkpoint.y}`);
    return (tile?.features || []).some((feature) => (
      !isCheckpointActiveFeature(feature, { movingTargets: scenario.movingTargets }) &&
      feature.type !== "checkpoint"
    ));
  });
}

const KEPT_CHECKPOINT_FEATURE_LABELS = [
  [["wall", "redWall", "greenWall"], "walls"],
  [["ledge"], "ledges"],
  [["repulsor"], "repulsors"],
  [["building"], "buildings"],
  [["laser"], "lasers"],
  [["belt"], "conveyors carrying moving checkpoints"]
];
const MOVING_CHECKPOINT_CONVEYOR_LABEL = "conveyors carrying moving checkpoints";
// Kept elements that are not named by the rulebook's checkpoint rule; they
// count as walls by inference (lasers anchor to them on official boards).
const INFERRED_WALL_LABELS = new Set(["ledges", "repulsors", "buildings"]);

// Names of the elements a checkpoint keeps that actually sit on this course's
// checkpoint squares, so the rule text mentions only what is there.
export function getKeptCheckpointFeatureLabels(scenario) {
  if (!scenario?.placements?.length || !scenario?.checkpoints?.length) {
    return [];
  }

  const { tileMap } = buildResolvedMap(scenario.placements, scenario.pieceMap);
  const keptTypes = new Set();
  for (const checkpoint of scenario.checkpoints) {
    const tile = tileMap.get(`${checkpoint.x},${checkpoint.y}`);
    for (const feature of tile?.features || []) {
      if (isCheckpointActiveFeature(feature, { movingTargets: scenario.movingTargets })) {
        keptTypes.add(feature.type);
      }
    }
  }
  return KEPT_CHECKPOINT_FEATURE_LABELS
    .filter(([types]) => types.some((type) => keptTypes.has(type)))
    .map(([, label]) => label);
}

function formatList(items) {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

export function hasHazardousFlagsEffect(scenario) {
  if (!scenario?.hazardousFlags) {
    return false;
  }

  return hasCheckpointBoardFeatures(
    scenario,
    (feature) => !isCheckpointActiveFeature(feature, { movingTargets: scenario.movingTargets })
  );
}

// Startup Spin-Up matters only when some offered start's route begins with a
// facing other than the printed one (ROADMAP E8). Shown anyway when the players
// set it to Must, and when the course carries no route data (older saves).
export function hasStartupSpinUpEffect(scenario) {
  if (!scenario?.startupSpinUp) return false;
  if (isVariantExplicitlyForced(scenario.preferences ?? {}, "startupSpinUp")) return true;
  // Virtual Bots share one entry space; their facing note stays as it is.
  if (scenario.virtualBots) return true;
  const starts = scenario.metrics?.usableStarts;
  if (!Array.isArray(starts) || !starts.length) return true;
  let routed = false;
  for (const entry of starts) {
    const facing = entry?.fullCourseRoute?.startFacing;
    if (!facing || !entry?.start?.facing) continue;
    routed = true;
    if (facing !== entry.start.facing) return true;
  }
  return !routed;
}

export function hasMovingTargetsEffect(scenario) {
  return Boolean(scenario?.movingTargets && scenario?.movingTargetStats?.activeCount);
}

// Square-swap rules (square-swaps.js) and the printed elements they change.
const SQUARE_SWAP_IMPACT = Object.freeze([
  { id: "coldStorage", types: ["water"], one: "water square", many: "water squares" },
  { id: "radioactiveGunk", types: ["water", "radioactiveWaste"], one: "water or waste square", many: "water or waste squares" },
  {
    id: "factoryStoodStill",
    // Currents in water and waste keep running, so only count other belts.
    count: (tileMap) => [...tileMap.values()].filter((tile) => {
      const types = new Set((tile.features || []).map((feature) => feature.type));
      return types.has("belt") && !types.has("water") && !types.has("radioactiveWaste");
    }).length,
    one: "conveyor square",
    many: "conveyor squares"
  },
  { id: "lavaPits", types: ["firePit"], one: "fire pit", many: "fire pits" },
  { id: "shallowPits", types: ["pit"], one: "pit", many: "pits" },
  { id: "batteryPitStops", types: ["battery"], one: "battery", many: "batteries" },
  { id: "spaceBridgeNetwork", types: ["teleporter"], one: "teleporter", many: "teleporters" },
  { id: "napalmDeath", types: ["flamethrower"], one: "flamethrower", many: "flamethrowers" },
  { id: "pistonCup", types: ["push", "crusher"], one: "pusher or crusher", many: "pushers and crushers" },
  { id: "tarSpills", types: ["oil"], one: "oil slick", many: "oil slicks" },
  {
    id: "scramblers",
    // Beam squares, not beams: two beams crossing count once.
    count: (tileMap) => [...tileMap.values()].filter((tile) => (tile.features || []).some((feature) => feature.type === "laser")).length,
    one: "laser square",
    many: "laser squares"
  }
]);

// Ramp rules (movement.js): counted on the course as printed.
const RAMP_RULE_IMPACT = Object.freeze([
  { id: "steepRamps", types: ["ramp"], one: "ramp", many: "ramps" },
  { id: "turboRamps", types: ["jumpRamp"], one: "jump ramp", many: "jump ramps" },
  // Not a ramp rule, but counted and worded the same way.
  { id: "perilsOfTheWarp", types: ["portal", "teleporter", "spaceBridge"], one: "warp square", many: "warp squares" },
  { id: "batteryOvercharge", types: ["battery"], one: "battery", many: "batteries" },
  { id: "cheapBatteries", types: ["battery"], one: "battery", many: "batteries" },
  { id: "energon", types: ["energon"], one: "Energon square", many: "Energon squares" },
  { id: "missileBanks", types: ["homingMissile"], one: "homing missile", many: "homing missiles" },
  {
    id: "openRoad",
    count: (tileMap) => [...tileMap.values()].filter(isOpenRoadSquare).length,
    one: "plain floor square",
    many: "plain floor squares"
  }
]);

// Squares whose element can turn a robot: gears, conveyor and road corners,
// buildings with two doorways on adjacent sides.
function countGyroTurningSquares(tileMap) {
  let count = 0;
  for (const tile of tileMap?.values?.() ?? []) {
    if ((tile.features || []).some((feature) => (
      feature.type === "gear" ||
      ((feature.type === "belt" || feature.type === "road") && feature.turn) ||
      (feature.type === "building" && (feature.sides || []).length === 2 &&
        feature.sides[0] !== { N: "S", S: "N", E: "W", W: "E" }[feature.sides[1]])
    ))) count += 1;
  }
  return count;
}

// Open Road with rules that leave a printed element doing nothing: the square
// is still not plain floor. Said only when both rules are in play and the
// course has such squares (user 2026-12-15).
function getOpenRoadPairText(scenario) {
  const map = scenario.goalTileMap;
  const parts = [];
  if (scenario.factoryStoodStill && countFeatureTypeInTileMap(map, "stoppedConveyor") > 0) {
    parts.push("A stopped conveyor is not plain floor.");
  }
  if (scenario.cheapBatteries && countFeatureTypeInTileMap(map, "battery") > 0) {
    parts.push("A battery whose cube has been taken is not plain floor.");
  }
  if (scenario.hazardousFlags) {
    parts.push("A checkpoint on plain floor counts, as its square stays in play.");
  }
  return parts.length ? ` ${parts.join(" ")}` : "";
}

// The course's Energy spaces, in one list shared by the Special Rules texts;
// the same feature types the energy model reads (energy-economy.js).
const ENERGY_SPACE_KINDS = Object.freeze([
  { id: "battery", label: "battery spaces" },
  { id: "chopShop", label: "chop shops" },
  { id: "pitStop", label: "pit stops" },
  { id: "radioactiveWaste", label: "radioactive waste" },
  { id: "energon", label: "Energon" }
]);

export function getCourseEnergySpaceKinds(scenario) {
  return ENERGY_SPACE_KINDS.filter((kind) => countFeatureTypeInTileMap(scenario?.goalTileMap, kind.id) > 0);
}

export function getVariantImpactSummary(scenario) {
  if (!scenario) {
    return "";
  }

  const boardLaserCount = countBoardLasers(scenario.goalTileMap);
  const repulsorCount = countFeatureTypeInTileMap(scenario.goalTileMap, "repulsor");
  const batteryCount = countFeatureTypeInTileMap(scenario.goalTileMap, "battery");
  const chopShopCount = countFeatureTypeInTileMap(scenario.goalTileMap, "chopShop");
  const upgradeSpaceCount = batteryCount + chopShopCount;
  const activeImpacts = [];
  const idleImpacts = [];
  const addImpact = (variantId, detail = "") => {
    const label = getVariantDefinition(variantId)?.label ?? variantId;
    activeImpacts.push(detail ? `${label} (${detail})` : label);
  };
  const addIdle = (variantId, detail = "") => {
    const label = getVariantDefinition(variantId)?.label ?? variantId;
    idleImpacts.push(detail ? `${label} (${detail})` : label);
  };

  if (scenario.actFast) {
    addImpact("actFast");
  }
  if (scenario.lighterGame) {
    addImpact(
      "lighterGame",
      upgradeSpaceCount > 0
        ? `${upgradeSpaceCount} upgrade space${upgradeSpaceCount === 1 ? "" : "s"} with Energy/upgrade effects disabled; upgrade phase removed`
        : "upgrade phase removed"
    );
  }
  if (scenario.upgradeWorld) {
    if (upgradeSpaceCount > 0) {
      addImpact("upgradeWorld", `${upgradeSpaceCount} upgrade space${upgradeSpaceCount === 1 ? "" : "s"}`);
    } else {
      addIdle("upgradeWorld", "no batteries or chop shops on this course");
    }
  }
  if (scenario.lessSpammyGame) {
    addImpact("lessSpammyGame");
  }
  if (scenario.criticalSpam) {
    addImpact("criticalSpam");
  }
  if (scenario.criticalHaywire) {
    addImpact("criticalHaywire");
  }
  if (scenario.permanentShutdown) {
    if (scenario.criticalSpam) {
      addImpact("permanentShutdown");
    } else {
      addIdle("permanentShutdown", "mostly dormant without Critical Spam");
    }
  }
  if (scenario.lessDeadlyGame) {
    addImpact("lessDeadlyGame");
  }
  if (scenario.moreDeadlyGame) {
    addImpact("moreDeadlyGame");
  }
  if (scenario.cuttingFloor) {
    if (boardLaserCount > 0) {
      addImpact("cuttingFloor", `${boardLaserCount} board laser${boardLaserCount === 1 ? "" : "s"}`);
    } else {
      addIdle("cuttingFloor", "no board lasers on this course");
    }
  }
  if (scenario.flamingOil) {
    const oilCount = countFeatureTypeInTileMap(scenario.goalTileMap, "oil");
    if (oilCount > 0) {
      addImpact("flamingOil", `${oilCount} oil slick${oilCount === 1 ? "" : "s"}`);
    } else {
      addIdle("flamingOil", "no oil slicks on this course");
    }
  }
  if (scenario.repulsorOverdrive) {
    if (repulsorCount > 0) {
      addImpact("repulsorOverdrive", `${repulsorCount} repulsor field${repulsorCount === 1 ? "" : "s"}`);
    } else {
      addIdle("repulsorOverdrive", "no repulsor fields on this course");
    }
  }
  // Square swaps count the printed elements they change (scenario.pieceMap is
  // the printed one; goalTileMap already carries the swap).
  const activeSquareSwaps = [...SQUARE_SWAP_IMPACT, ...RAMP_RULE_IMPACT].filter((entry) => scenario[entry.id]);
  if (activeSquareSwaps.length) {
    const printedTileMap = buildResolvedMap(scenario.placements, scenario.pieceMap).tileMap;
    for (const entry of activeSquareSwaps) {
      const count = entry.count
        ? entry.count(printedTileMap)
        : entry.types.reduce((sum, type) => sum + countFeatureTypeInTileMap(printedTileMap, type), 0);
      if (count > 0) {
        addImpact(entry.id, `${count} ${count === 1 ? entry.one : entry.many}`);
      } else {
        addIdle(entry.id, `no ${entry.many} on this course`);
      }
    }
  }
  if (scenario.blankSpam) {
    addImpact("blankSpam");
  }
  if (scenario.extraUpgradeSlot) {
    addImpact("extraUpgradeSlot");
  }
  if (scenario.stockBots) {
    addImpact("stockBots");
  }
  if (scenario.extraStartingEnergy) {
    addImpact("extraStartingEnergy", formatExtraStartingEnergyLevel(scenario.extraStartingEnergyLevel));
  }
  if (scenario.setToKill) {
    addImpact("setToKill");
  }
  if (scenario.setToStun) {
    addImpact("setToStun");
  }
  if (scenario.gyroStabilizers) {
    const turning = countGyroTurningSquares(scenario.goalTileMap);
    if (turning > 0) addImpact("gyroStabilizers", `${turning} turning square${turning === 1 ? "" : "s"}`);
    else addIdle("gyroStabilizers", "nothing on this course turns robots");
  }
  if (scenario.recoveryRule === "dynamic_archiving") {
    addImpact("dynamicArchiving");
  }
  if (scenario.recoveryRule === "home_reboot") {
    addImpact("homeReboot");
  }
  if (scenario.recoveryRule === "instant_reboot") {
    addImpact("instantReboot");
  }
  if (scenario.hazardousFlags) {
    if (hasHazardousFlagsEffect(scenario)) {
      addImpact("hazardousFlags");
    } else {
      addIdle("hazardousFlags", "no hazardous checkpoint overlap on this course");
    }
  }
  if (scenario.repairStations) {
    const stationCount = getPlayableCheckpoints(scenario.checkpoints, scenario.virtualBots).length;
    addImpact("repairStations", `${stationCount} repair station${stationCount === 1 ? "" : "s"}`);
  }
  if (scenario.movingTargets) {
    if (hasMovingTargetsEffect(scenario)) {
      addImpact("movingTargets", `${scenario.movingTargetStats?.activeCount ?? 0} moving checkpoint${(scenario.movingTargetStats?.activeCount ?? 0) === 1 ? "" : "s"}`);
    } else {
      addIdle("movingTargets", "no checkpoints ended up on conveyors");
    }
  }
  if (scenario.extraDocks) {
    addImpact("extraDocks");
  }
  if (scenario.noDocks) {
    addImpact("noDocks");
  }
  if (scenario.sandwichedDock) {
    addImpact("sandwichedDock");
  }
  if (scenario.factoryRejects) {
    addImpact("factoryRejects");
  }
  if (scenario.startupSpinUp) {
    if (hasStartupSpinUpEffect(scenario)) {
      addImpact("startupSpinUp");
    } else {
      addIdle("startupSpinUp", "no offered start turns at setup");
    }
  }
  if (scenario.virtualBots) {
    addImpact("virtualBots");
  }
  if (scenario.competitiveMode) {
    addImpact("competitiveMode");
  }
  if (scenario.payToWin && scenario.subsidizedStarts) {
    // Signed start pricing: count each direction under its own rule.
    const pricedStarts = (scenario.sequence.firstLeg.starts || []).filter((start) => (
      Number.isFinite(start.energyCost) && !start.payToWinUnavailable
    ));
    const paying = pricedStarts.filter((start) => start.energyDirection === "payment" &&
      Math.max(Number(start.energyCost) || 0, Number(start.lateEnergyCost) || 0) > 0).length;
    const receiving = pricedStarts.filter((start) => start.energyDirection === "subsidy" &&
      Math.max(Number(start.energyCost) || 0, Number(start.lateEnergyCost) || 0) > 0).length;
    addImpact("payToWin", `${paying} paying start${paying === 1 ? "" : "s"}`);
    addImpact("subsidizedStarts", `${receiving} subsidized start${receiving === 1 ? "" : "s"}`);
  } else if (scenario.subsidizedStarts) {
    const offeredStarts = (scenario.sequence.firstLeg.starts || []).filter((start) => (
      Number.isFinite(start.energyCost) && !start.payToWinUnavailable
    ));
    addImpact("subsidizedStarts", `${offeredStarts.length} offered start${offeredStarts.length === 1 ? "" : "s"}`);
  } else if (scenario.payToWin) {
    const pricedStarts = (scenario.sequence.firstLeg.starts || []).filter((start) => (
      Number.isFinite(start.energyCost) && !start.payToWinUnavailable
    ));
    addImpact("payToWin", `${pricedStarts.length} priced start${pricedStarts.length === 1 ? "" : "s"}`);
  }
  if (scenario.classicSharedDeck) {
    addImpact("classicSharedDeck");
  }
  if (scenario.lessForeshadowing) {
    addImpact("lessForeshadowing");
  }
  if (scenario.driftDeck) {
    addImpact("driftDeck");
  }
  if (scenario.staggeredBoards) {
    addImpact("staggeredBoards");
  }

  if (!activeImpacts.length && !idleImpacts.length) {
    return "";
  }

  const parts = [];
  if (activeImpacts.length) {
    parts.push(`Variant impact on this course: ${activeImpacts.join(", ")}.`);
  }
  if (idleImpacts.length) {
    parts.push(`Currently idle here: ${idleImpacts.join(", ")}.`);
  }
  return parts.join(" ");
}

// One format for every rule source (user 2026-12-17): a rule taken as written
// cites its source ("2023 rulebook, A Less SPAM-Y Game, p. 32", "Transformers
// rulebook, p. 15", "From previous Robo Rally editions"); a rule this app
// changed or adapted says "Based on …". Parts are joined by commas.
export function formatRuleReference({
  source = "rulebook",
  edition = 2023,
  page = null,
  section = null,
  relation = "direct",
  qualifier = null
} = {}) {
  const parts = [];
  if (source === "rulebook") {
    const editionText = edition == null || String(edition).trim() === "" ? "" : `${edition} `;
    parts.push(`${editionText}rulebook`);
    if (section) parts.push(section);
    if (page !== null && page !== undefined && page !== "") parts.push(`p. ${page}`);
  } else if (source === "previous-editions") {
    parts.push("previous Robo Rally editions");
  } else {
    const text = String(source ?? "").trim();
    if (text) parts.push(text);
  }
  if (!parts.length) return "";
  let sourceText = parts.join(", ");
  if (qualifier) sourceText += `; ${qualifier}`;

  const adapted = relation === "altered" || relation === "patterned";
  if (source === "rulebook") {
    return adapted ? `Based on the ${sourceText}` : sourceText.charAt(0).toUpperCase() + sourceText.slice(1);
  }
  return adapted ? `Based on ${sourceText}` : `From ${sourceText}`;
}

export function appendRuleReference(text, referenceOptions = {}) {
  const reference = formatRuleReference(referenceOptions);
  const trimmed = String(text ?? "").trim();
  if (!trimmed || !reference) return trimmed;
  const base = trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
  return `${base} (${reference}).`;
}

// A rule players can look up in a current rulebook: its name and where to find
// it, nothing more (user 2026-12-17). Extra sentences (how it meets other rules
// or this course's elements) come after the reference.
export function formatRulebookRule(name, referenceOptions, extraText = "") {
  return `${name} (${formatRuleReference(referenceOptions)}).${extraText}`;
}

function getVirtualBotsRuleText(entryName, entryFacing) {
  return appendRuleReference(
    `Virtual Bots: no docking bay is used. Place every player's Archive Token on the ${entryName} (white circle)${entryFacing ? ` facing ${entryFacing}` : ""}; these are the Virtual Bots. They move and are affected by board elements normally, but do not interact with robots or other Virtual Bots: no pushing or blocking, and robot weapons neither hit them nor are fired by them. At the end of each turn, a Virtual Bot alone on its space is replaced by that player's robot, which then follows the normal rules.`,
    { source: "previous-editions", relation: "patterned" }
  );
}

// Perils of the Warp names only the warp elements on this course.
function getPerilsOfTheWarpText(scenario) {
  const map = scenario.goalTileMap;
  const ways = [
    ["portal", "goes through a portal"],
    ["teleporter", "is moved by a teleporter"],
    ["spaceBridge", "crosses a space bridge"]
  ].filter(([type]) => countFeatureTypeInTileMap(map, type) > 0).map(([, text]) => text);
  if (!ways.length) return `Perils of the Warp: ${getVariantDefinition("perilsOfTheWarp")?.description ?? ""}`;
  const list = ways.length === 1 ? ways[0] : `${ways.slice(0, -1).join(", ")} or ${ways.at(-1)}`;
  return `Perils of the Warp: every time a robot ${list}, it takes 1 damage.`;
}

export function getActFastRuleText(mode) {
  switch (mode) {
    case "countdown_3m":
      return appendRuleReference("Act Fast: use a 3-minute programming timer.", { page: 32 });
    case "countdown_2m":
      return appendRuleReference("Act Fast: use a 2-minute programming timer.", { page: 32 });
    case "countdown_1m":
      return appendRuleReference("Act Fast: use a 1-minute programming timer.", { page: 32, relation: "altered" });
    case "countdown_30s":
      return appendRuleReference("Act Fast: use a 30-second programming timer.", { page: 32, relation: "altered" });
    case "last_player_30s":
      return appendRuleReference("Act Fast: when only one player remains, that player has 30 seconds to finish programming.", { source: "previous-editions" });
    default:
      return null;
  }
}

export function hasCheckpointBoardFeatures(scenario, featureFilter = null) {
  if (!scenario?.placements?.length || !scenario?.checkpoints?.length) {
    return false;
  }

  const { tileMap } = buildResolvedMap(scenario.placements, scenario.pieceMap);

  return scenario.checkpoints.some((checkpoint) => {
    const tile = tileMap.get(`${checkpoint.x},${checkpoint.y}`);
    return (tile?.features || []).some((feature) => (
      feature.type !== "checkpoint" && (!featureFilter || featureFilter(feature))
    ));
  });
}

export function isVariantGuidanceSourceActive(scenario, variantId, activation = "active") {
  if (!scenario || !variantId) return false;
  if (activation === "forced") {
    return isVariantExplicitlyForced(scenario.preferences ?? {}, variantId);
  }
  return Boolean(scenario[variantId]) || (
    variantId === "dynamicArchiving" && scenario.recoveryRule === "dynamic_archiving"
  ) || (
    variantId === "homeReboot" && scenario.recoveryRule === "home_reboot"
  ) || (
    variantId === "instantReboot" && scenario.recoveryRule === "instant_reboot"
  );
}

export function isVariantGuidanceTargetActive(scenario, variantId) {
  if (!scenario || !variantId) return false;
  if (variantId === "dynamicArchiving") return scenario.recoveryRule === "dynamic_archiving";
  if (variantId === "homeReboot") return scenario.recoveryRule === "home_reboot";
  if (variantId === "instantReboot") return scenario.recoveryRule === "instant_reboot";
  return Boolean(scenario[variantId]);
}

export function variantGuidanceTargetIsLegal(variantId, scenario) {
  if (!variantId || !scenario) return false;
  const preferences = scenario.preferences ?? {};
  const pieceMap = cachedAssets?.pieceMap ?? null;
  if (!variantIsAvailable(variantId, preferences, pieceMap)) return false;

  const conflicts = getCourseConflictingVariantIds(variantId);
  return !conflicts.some((conflictId) => isVariantGuidanceTargetActive(scenario, conflictId));
}

export function buildVariantRuleGuidanceNotes(scenario) {
  if (!scenario) return { suggestions: [], warnings: [] };
  const suggestionTargetsBySource = new Map();
  const warnings = [];

  for (const source of VARIANT_DEFINITIONS) {
    const rules = getVariantGuidanceRules(source.id) || [];
    for (const rule of rules) {
      if (!isVariantGuidanceSourceActive(scenario, source.id, rule.sourceActivation ?? "active")) {
        continue;
      }

      const targetId = rule.targetId ?? null;
      const targetActive = targetId ? isVariantGuidanceTargetActive(scenario, targetId) : false;
      if (rule.kind === "suggest") {
        if (targetId && (targetActive || !variantGuidanceTargetIsLegal(targetId, scenario))) {
          continue;
        }
        const target = targetId ? getVariantDefinition(targetId) : null;
        if (!target?.label) continue;
        if (!suggestionTargetsBySource.has(source.id)) {
          suggestionTargetsBySource.set(source.id, {
            sourceLabel: source.label,
            targetLabels: []
          });
        }
        suggestionTargetsBySource.get(source.id).targetLabels.push(target.label);
        continue;
      }

      if (rule.kind === "warning") {
        if (targetId && !targetActive) continue;
        if (rule.text) warnings.push(rule.text);
      }
    }
  }

  return {
    suggestions: [...suggestionTargetsBySource.values()],
    warnings
  };
}

export function capitalizeRuleNoteBody(text) {
  return String(text ?? "").replace(/[A-Za-z]/, (letter) => letter.toUpperCase());
}

export function splitRuleNoteEntry(text) {
  const trimmed = String(text ?? "").trim();
  const colonIndex = trimmed.indexOf(":");
  // A rulebook rule by name only ("SPAM Filter (2023 rulebook: …)."): the name
  // is the label and the reference follows it without a colon.
  const parenIndex = trimmed.indexOf(" (");
  if (
    parenIndex > 0 &&
    (colonIndex < 0 || parenIndex < colonIndex) &&
    trimmed.slice(0, parenIndex).trim().split(/\s+/).length <= 4 &&
    /^\([^()]*(rulebook|editions)[^()]*\)\./.test(trimmed.slice(parenIndex + 1))
  ) {
    return { label: trimmed.slice(0, parenIndex).trim(), body: trimmed.slice(parenIndex + 1).trim(), nameOnly: true };
  }
  if (colonIndex <= 0) {
    return { label: "", body: capitalizeRuleNoteBody(trimmed) };
  }
  return {
    label: trimmed.slice(0, colonIndex).trim(),
    body: capitalizeRuleNoteBody(trimmed.slice(colonIndex + 1).trim())
  };
}

export function appendRuleNoteHeading(noteEl, text) {
  const headingEl = document.createElement("strong");
  headingEl.className = "rules-note-heading";
  headingEl.textContent = text;
  noteEl.appendChild(headingEl);
}

export function appendRuleNoteEntry(noteEl, text) {
  const { label, body, nameOnly } = splitRuleNoteEntry(text);
  const entryEl = document.createElement("span");
  entryEl.className = "rules-note-entry";
  if (label) {
    const labelEl = document.createElement("strong");
    labelEl.className = "rules-note-rule-name";
    labelEl.textContent = nameOnly ? label : `${label}:`;
    entryEl.appendChild(labelEl);
    if (body) entryEl.appendChild(document.createTextNode(` ${body}`));
  } else {
    entryEl.textContent = body;
  }
  noteEl.appendChild(entryEl);
}

export function appendNamedList(parentEl, labels) {
  labels.forEach((label, index) => {
    if (index > 0) {
      parentEl.appendChild(document.createTextNode(
        index === labels.length - 1 ? " and " : ", "
      ));
    }
    const labelEl = document.createElement("strong");
    labelEl.className = "rules-note-rule-name";
    labelEl.textContent = label;
    parentEl.appendChild(labelEl);
  });
}

export function renderVariantRuleGuidanceNote(noteEl, guidance) {
  noteEl.replaceChildren();
  appendRuleNoteHeading(noteEl, "RULES NOTES:");

  if (guidance.suggestions.length) {
    noteEl.appendChild(document.createTextNode(" "));
    const entryEl = document.createElement("span");
    entryEl.className = "rules-note-entry";
    entryEl.appendChild(document.createTextNode("Suggestion: "));
    guidance.suggestions.forEach((suggestion, index) => {
      if (index > 0) entryEl.appendChild(document.createTextNode(" "));
      const sourceEl = document.createElement("strong");
      sourceEl.className = "rules-note-rule-name";
      sourceEl.textContent = suggestion.sourceLabel;
      entryEl.appendChild(sourceEl);
      entryEl.appendChild(document.createTextNode(" pairs well with "));
      appendNamedList(entryEl, suggestion.targetLabels);
      entryEl.appendChild(document.createTextNode("."));
    });
    noteEl.appendChild(entryEl);
  }

  for (const warning of guidance.warnings) {
    noteEl.appendChild(document.createTextNode(" "));
    appendRuleNoteEntry(noteEl, `Note: ${warning}`);
  }
}

export function renderSpecialRulesNote(noteEl, notes) {
  noteEl.replaceChildren();
  appendRuleNoteHeading(noteEl, "SPECIAL RULES:");
  notes.forEach((note) => {
    noteEl.appendChild(document.createTextNode(" "));
    appendRuleNoteEntry(noteEl, note);
  });
}

export function updateRulesNote(scenario) {
  const topRulesBlockEl = document.getElementById("rules-block-top");
  const bottomRulesBlockEl = document.getElementById("rules-block-bottom");
  const topAnchorEl = document.getElementById("rules-anchor-top");
  const bottomAnchorEl = document.getElementById("rules-anchor-bottom");
  const checkpointNoteEl = document.getElementById("checkpoint-note");
  const photoRulesNoteEl = document.getElementById("photo-rules-note");
  const noteEl = document.getElementById("rules-note");
  const adviceNoteEl = document.getElementById("rules-advice-note");
  const checkpointNotes = [];
  const photoNotes = [];
  const notes = [];
  const showStartupSpinUp = hasStartupSpinUpEffect(scenario);

  if (!scenario) {
    topAnchorEl?.appendChild(topRulesBlockEl);
    bottomAnchorEl?.appendChild(bottomRulesBlockEl);
    topRulesBlockEl?.classList.add("hidden");
    bottomRulesBlockEl?.classList.add("hidden");
    checkpointNoteEl.textContent = "";
    checkpointNoteEl.classList.add("hidden");
    photoRulesNoteEl.textContent = "";
    photoRulesNoteEl.classList.add("hidden");
    noteEl.replaceChildren();
    noteEl.classList.add("hidden");
    if (adviceNoteEl) {
      adviceNoteEl.replaceChildren();
      adviceNoteEl.classList.add("hidden");
    }
    return;
  }

  if (!scenario.hazardousFlags && hasSuppressedCheckpointFeatures(scenario)) {
    // Rulebook part first, then what this app infers from it (only the
    // inferred elements that sit under this course's checkpoints).
    const keptLabels = getKeptCheckpointFeatureLabels(scenario);
    const inferredLabels = keptLabels.filter((label) => INFERRED_WALL_LABELS.has(label));
    const suppressionText = [
      "A checkpoint space disables the board elements under it, except walls and lasers.",
      inferredLabels.length
        ? `Lasers anchor to walls, so ${formatList(inferredLabels)} on checkpoint spaces count as walls and stay too.`
        : "",
      keptLabels.includes(MOVING_CHECKPOINT_CONVEYOR_LABEL)
        ? "Conveyors carrying moving checkpoints keep running."
        : ""
    ].filter(Boolean).join(" ");
    checkpointNotes.push(appendRuleReference(
      suppressionText,
      scenario.movingTargets ? { page: 15, qualifier: "Moving Targets variant" } : { page: 15 }
    ));
  }

  if (scenario.recoveryRule === "dynamic_archiving") {
    // Only checkpoints and batteries archive (isDynamicArchiveLanding); name the
    // battery-like spaces on this course that don't.
    // Batteries Are Pit Stops: the printed batteries still archive; only
    // printed pit stops (if any) don't.
    const printedPitStops = [...(scenario.goalTileMap?.values?.() ?? [])].some((tile) => (
      (tile.features || []).some((feature) => feature.type === "pitStop" && !feature.printedType)
    ));
    const nonArchiveLabels = getCourseEnergySpaceKinds(scenario)
      .filter((kind) => kind.id !== "battery")
      .filter((kind) => kind.id !== "pitStop" || !scenario.batteryPitStops || printedPitStops)
      .map((kind) => kind.label);
    const nonArchiveText = nonArchiveLabels.length
      ? ` ${capitalizeRuleNoteBody(formatList(nonArchiveLabels))} ${nonArchiveLabels.length === 1 && !/s$/.test(nonArchiveLabels[0]) ? "is not an archive space" : "are not archive spaces"}.`
      : "";
    // Rule pairs are explained only when both are in play (user 2026-12-15).
    const emptyBatteryText = scenario.cheapBatteries &&
      countFeatureTypeInTileMap(scenario.goalTileMap, "battery") > 0
      ? " A battery whose cube has been taken still archives."
      : "";
    notes.push(formatRulebookRule(
      "Dynamic Archiving",
      { page: 32 },
      `${scenario.batteryPitStops ? " Batteries working as pit stops are archive spaces too." : ""}${nonArchiveText}${emptyBatteryText}`
    ));
  }

  // Which token a robot destroyed on a 6x6 overlay board uses is a setup choice
  // (Overlay Reboot Tokens), so say it whenever the course has overlay boards.
  const pieceMap = scenario.pieceMap ?? cachedAssets?.pieceMap ?? null;
  const hasOverlayBoards = (scenario.overlayPlacements ?? []).some((placement) => (
    pieceMap?.[placement.pieceId] && !isMiniOverlayPiece(pieceMap[placement.pieceId])
  ));
  // Older saves have no overlayReboot preference; their tokens tell.
  const overlayOwnTokens = (scenario.rebootTokens ?? []).some((token) => token.overlayRect) ||
    scenario.preferences?.overlayReboot === "own";
  if (scenario.recoveryRule === "reboot_tokens" && hasOverlayBoards) {
    notes.push(overlayOwnTokens
      ? "Overlay boards: each overlay board has its own reboot token. A robot destroyed on an overlay board reboots there."
      : "Overlay boards: a robot destroyed on an overlay board reboots at the reboot token of the board under the square where it was destroyed.");
  }

  // A board where nothing can destroy a robot gets no reboot token; say so, or
  // the missing token looks like a mistake.
  if (scenario.recoveryRule === "reboot_tokens" && pieceMap) {
    const tokens = scenario.rebootTokens ?? [];
    const tokenlessBoards = (scenario.boardRects ?? [])
      .filter((rect) => !tokens.some((token) => token.boardIndex === rect.index))
      .map((rect) => rect.pieceId);
    if (overlayOwnTokens) {
      (scenario.overlayPlacements ?? [])
        .filter((placement) => pieceMap[placement.pieceId] && !isMiniOverlayPiece(pieceMap[placement.pieceId]))
        .filter((placement) => !tokens.some((token) => (
          token.overlayRect && token.overlayRect.x === placement.x && token.overlayRect.y === placement.y
        )))
        .forEach((placement) => tokenlessBoards.push(placement.pieceId));
    }
    if (tokenlessBoards.length) {
      const names = tokenlessBoards.map((pieceId) => pieceMap[pieceId]?.name ?? pieceId);
      const list = names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
      notes.push(`No reboot token on ${list}: nothing there can destroy a robot.`);
    }
  }

  if (scenario.recoveryRule === "home_reboot") {
    notes.push(appendRuleReference(
      "Home Reboot: a robot reboots at the token on the dock where its starting Archive Token was placed.",
      { source: "previous-editions" }
    ));
  }

  if (scenario.recoveryRule === "instant_reboot") {
    notes.push(appendRuleReference(
      `Instant Reboot: ${getVariantDefinition("instantReboot").description}`,
      { edition: "Transformers", section: "Going Off the Board", page: 22, relation: "patterned" }
    ));
  }

  const actFastRuleText = getActFastRuleText(scenario.actFastMode);
  if (scenario.actFast && actFastRuleText) {
    notes.push(actFastRuleText);
  }

  if (hasHazardousFlagsEffect(scenario)) {
    notes.push(appendRuleReference(
      "Hazardous Checkpoints: board elements under checkpoints remain active, but do not affect the checkpoints.",
      { source: "previous-editions" }
    ));
  }

  if (hasMovingTargetsEffect(scenario)) {
    notes.push(appendRuleReference(
      "Moving Targets: during each register, checkpoints on conveyors move with the belts. If one would leave the conveyor or stop moving, return it to its marked re-entry space (R#).",
      { source: "previous-editions", relation: "altered" }
    ));
  }

  if (scenario.repairStations) {
    notes.push(appendRuleReference(
      `Repair Stations: at the end of register 5, a robot on a checkpoint may move one Damage card from its deck, discard pile, hand or registers to the damage discard pile.${scenario.virtualBots ? " The Virtual Bots' shared starting space is not a repair station." : ""}`,
      { source: "previous-editions", relation: "patterned" }
    ));
  }

  if (getBoardViewMode() === BOARD_VIEW_MODES.photos && (scenario.overlayPlacements?.length ?? 0) > 0) {
    photoNotes.push("Board photos are for general layout reference only. With overlays, use the physical boards or Icon View for exact placement of walls, ledges, and other border elements.");
  }

  if (scenario.noDocks) {
    let noDockText;
    if (scenario.payToWin && scenario.subsidizedStarts) {
      noDockText = "No Docks: do not use a docking bay. The priced and subsidized starting spaces along the indicated outer board edge replace docking-bay starting spaces.";
    } else if (scenario.subsidizedStarts) {
      noDockText = "No Docks: do not use a docking bay. The subsidized starting spaces along the indicated outer board edge replace docking-bay starting spaces.";
    } else if (scenario.payToWin) {
      noDockText = "No Docks: do not use a docking bay. The priced starting spaces along the indicated outer board edge replace docking-bay starting spaces.";
    } else {
      noDockText = "No Docks: do not use a docking bay. White circles along the indicated outer board edge are the available starting spaces.";
    }
    if (!showStartupSpinUp) {
      const noDockFacing = scenario.noDockEdge?.facing ?? scenario.noDockEdges?.[0]?.facing ?? null;
      if (noDockFacing) {
        noDockText += ` Robots start facing ${noDockFacing} on the displayed map.`;
      }
    }
    notes.push(noDockText);
    if (showStartupSpinUp) {
      notes.push(appendRuleReference(
        "Startup Spin-Up: players may choose their robots' initial facing freely.",
        { source: "previous-editions", relation: "patterned" }
      ));
    }
  }

  // Sandwiched Dock is a layout preference, not a rule; the line only gives the
  // start facing (user 2026-11-11), so nothing when facing is free.
  if (scenario.sandwichedDock && !showStartupSpinUp) {
    notes.push(scenario.sandwichedDockFacing
      ? `Sandwiched Dock: robots start on the docking bay, facing ${scenario.sandwichedDockFacing} toward checkpoint 1 on the displayed map.`
      : "Sandwiched Dock: robots start on the docking bay, facing toward checkpoint 1.");
  }

  if (scenario.competitiveMode) {
    notes.push(
      `Competitive Mode: before the game, players take turns blocking starting spaces, then choose strategically from the remaining starts. ` +
      appendRuleReference(
        `All shown starting spaces are available when blocking begins. Good blocking rewards players who can read the course and identify the strongest starts before the race.`,
        { page: 32 }
      )
    );

    {
      const competitiveFailures = new Set([
        ...(scenario.metrics?.hardFailures ?? []),
        ...(scenario.metrics?.softFailures ?? [])
      ]);
      const unavailableIndices = scenario.sequence?.firstLeg?.summary?.competitiveStaging?.unavailableIndices
        ?? scenario.blockedStartIndices
        ?? [];
      if (competitiveFailures.has("competitive-start-availability") || unavailableIndices.length) {
        const unavailableText = unavailableIndices.length
          ? ` #${unavailableIndices.map((index) => index + 1).join(", #")}`
          : "";
        notes.push(
          `Competitive starting-space warning: do not use ${unavailableIndices.length || "some"} starting space${unavailableIndices.length === 1 ? "" : "s"}${unavailableText}. These are unavailable for this course and are not player blocks.`
        );
      }
    }
  }

  // Pay to Win and Subsidized Starts together: one note for both directions.
  const signedStartPricing = Boolean(scenario.payToWin && scenario.subsidizedStarts);
  if (signedStartPricing) {
    const pricing = scenario.sequence.firstLeg.summary.payToWin;
    const baseStartingEnergy = pricing?.startingEnergy ?? DEFAULT_STARTING_ENERGY;
    let lateText = "";
    if (pricing?.hasLatePriceDifference) {
      const firstLatePlayer = pricing.lateSelectorStart ?? scenario.playerCount;
      const lastLatePlayer = pricing.lateSelectorEnd ?? scenario.playerCount;
      const singleLatePlayer = firstLatePlayer === lastLatePlayer;
      const latePlayerText = singleLatePlayer
        ? `Player ${firstLatePlayer}`
        : `Players ${firstLatePlayer}–${lastLatePlayer}`;
      lateText = ` ${latePlayerText} ${singleLatePlayer ? "uses" : "use"} the second value after the slash; earlier players use the first.`;
    }
    notes.push(
      `Pay to Win and Subsidized Starts: green starting spaces show a cost (−n): pay it from your ${baseStartingEnergy} starting Energy. Light-blue starting spaces show a subsidy (+n): add it to your ${baseStartingEnergy} starting Energy. A 0 space neither pays nor receives.${lateText} Prohibited starting spaces are not available for selection. Resolve starting-space selection and Energy before dealing or revealing any starting upgrade cards.`
    );
  }

  if (scenario.subsidizedStarts && !signedStartPricing) {
    const subsidyPricing = scenario.sequence.firstLeg.summary.payToWin;
    const baseStartingEnergy = subsidyPricing?.startingEnergy ?? DEFAULT_STARTING_ENERGY;
    if (subsidyPricing?.hasLatePriceDifference) {
      const firstLatePlayer = subsidyPricing.lateSelectorStart ?? scenario.playerCount;
      const lastLatePlayer = subsidyPricing.lateSelectorEnd ?? scenario.playerCount;
      const singleLatePlayer = firstLatePlayer === lastLatePlayer;
      const latePlayerText = singleLatePlayer
        ? `player ${firstLatePlayer}`
        : `players ${firstLatePlayer}–${lastLatePlayer}`;
      const hasUnavailableSelectors = (
        (subsidyPricing.earlyUnavailableCount ?? 0) > 0 ||
        (subsidyPricing.lateUnavailableCount ?? 0) > 0
      );
      const dashText = hasUnavailableSelectors
        ? " A dash in either position means that starting space is not available to those players; a space no one may take shows the prohibited-start marker instead."
        : "";
      notes.push(
        `Subsidized Starts: light-blue starting spaces show extra starting Energy granted for choosing that space. Add the shown amount to the normal ${baseStartingEnergy} starting Energy. ${latePlayerText} ${singleLatePlayer ? "uses" : "use"} the second value after the slash; earlier players use the first subsidy.${dashText} Resolve starting-space selection and subsidies before dealing or revealing any starting upgrade cards.`
      );
    } else {
      notes.push(`Subsidized Starts: light-blue starting spaces show extra starting Energy granted for choosing that space. Add the shown amount to the normal ${baseStartingEnergy} starting Energy. Prohibited starting spaces are not available for selection. Resolve starting-space selection and subsidies before dealing or revealing any starting upgrade cards.`);
    }
  }

  if (scenario.payToWin && !signedStartPricing) {
    const payToWinPricing = scenario.sequence.firstLeg.summary.payToWin;
    const baseStartingEnergy = payToWinPricing?.startingEnergy ?? DEFAULT_STARTING_ENERGY;
    if (payToWinPricing?.hasLatePriceDifference) {
      const firstLatePlayer = payToWinPricing.lateSelectorStart
        ?? scenario.playerCount;
      const lastLatePlayer = payToWinPricing.lateSelectorEnd ?? scenario.playerCount;
      const singleLatePlayer = firstLatePlayer === lastLatePlayer;
      const latePlayerText = singleLatePlayer
        ? `player ${firstLatePlayer}`
        : `players ${firstLatePlayer}–${lastLatePlayer}`;
      const hasUnavailableSelectors = (
        (payToWinPricing.earlyUnavailableCount ?? 0) > 0 ||
        (payToWinPricing.lateUnavailableCount ?? 0) > 0
      );
      const dashText = hasUnavailableSelectors
        ? " A dash in either position means that starting space is not available to those players; a space no one may take shows the prohibited-start marker instead."
        : "";
      notes.push(
        `Pay to Win: green starting spaces show starting Energy costs (−n). Pay the shown cost from your ${baseStartingEnergy} starting Energy when choosing a starting space. ${latePlayerText} ${singleLatePlayer ? "uses" : "use"} the second value after the slash; earlier players use the first cost.${dashText} Resolve Pay to Win starting-space selection before dealing or revealing any starting upgrade cards.`
      );
    } else {
      notes.push(`Pay to Win: green starting spaces show the starting Energy cost (−n) for choosing that space. Pay that cost from your ${baseStartingEnergy} starting Energy when choosing a starting space; a start whose cost exceeds your available starting Energy is unavailable. Resolve Pay to Win starting-space selection before dealing or revealing any starting upgrade cards.`);
    }
  }

  if (scenario.factoryRejects) {
    notes.push(appendRuleReference(
      "Factory Rejects: hand size is 7 instead of 9.",
      { source: "previous-editions", relation: "altered" }
    ));
  }

  if (scenario.lessDeadlyGame) {
    notes.push(formatRulebookRule("Walled In", { section: "A Less Deadly Game", page: 32 }));
  }

  if (scenario.lessSpammyGame) {
    notes.push(formatRulebookRule("SPAM Filter", { section: "A Less SPAM-Y Game", page: 32 }));
  }

  if (scenario.criticalSpam) {
    notes.push(appendRuleReference(
      "Critical Spam: after a SPAM card resolves, put it in the player's discard pile instead of the damage discard pile. Shutdown removes SPAM normally.",
      { source: "previous-editions", relation: "patterned" }
    ));
  }

  if (scenario.criticalHaywire) {
    notes.push(appendRuleReference(
      "Critical Haywire: Haywire cards on registers count against hand size when drawing cards at the start of the programming phase.",
      { source: "previous-editions", relation: "patterned" }
    ));
  }

  if (scenario.permanentShutdown) {
    notes.push(appendRuleReference(
      "Permanent Shutdown: a player who draws a hand of nothing but SPAM has their robot destroyed and is out of the game. If that leaves only one robot, its player wins at once.",
      { source: "previous-editions", relation: "patterned" }
    ));
  }

  if (scenario.moreDeadlyGame) {
    notes.push(formatRulebookRule("Hard Reboot", { section: "A More Deadly Game", page: 28 }));
  }

  if (scenario.cuttingFloor) {
    notes.push("Cutting Floor: all board lasers deal double damage; for example, a double board laser deals 4 damage.");
  }

  if (scenario.flamingOil) {
    notes.push("Flaming Oil: when a robot enters any oil slick during a register, it takes 1 damage. If it ends that register on oil, it takes 1 additional damage. Multiple oil spaces entered during the same register still deal only 1 entry damage.");
  }

  if (scenario.repulsorOverdrive) {
    notes.push("Repulsor Overdrive: repulsors push robots twice the full distance of the triggering Move card.");
  }

  if (scenario.blankSpam) {
    notes.push(appendRuleReference(
      "Blank SPAM: a played SPAM card is blank. Do not replace it with the top card of your deck; your robot does not move in that register, but board elements still act.",
      { edition: "Transformers", page: 4, relation: "patterned" }
    ));
  }

  if (scenario.extraUpgradeSlot) {
    notes.push(appendRuleReference(
      "Extra Upgrade Slot: each robot may have up to 4 permanent upgrades installed instead of 3.",
      { edition: "Transformers", page: 4 }
    ));
  }

  if (scenario.stockBots) {
    notes.push("Stock Bots: remove the permanent upgrade cards from the upgrade deck before the game; robots use only temporary upgrades.");
  }

  if (scenario.extraStartingEnergy) {
    const extra = Math.trunc(Number(scenario.extraStartingEnergyLevel));
    // Transformers robots start with 5 Energon (setup, p. 3).
    notes.push(appendRuleReference(
      extra >= 1 && extra <= 3
        ? `Extra Starting Energy: each robot starts with ${extra} more Energy than usual.`
        : "Extra Starting Energy: each robot starts with more Energy than usual.",
      { edition: "Transformers", page: 3, relation: "patterned" }
    ));
  }

  if (scenario.gyroStabilizers) {
    // Road corners and two-door buildings only matter where the course has them.
    let roadCorners = false;
    let turningBuildings = false;
    for (const tile of scenario.goalTileMap?.values?.() ?? []) {
      for (const feature of tile.features || []) {
        if (feature.type === "road" && feature.turn) roadCorners = true;
        if (feature.type === "building" && (feature.sides || []).length === 2 &&
          feature.sides[0] !== { N: "S", S: "N", E: "W", W: "E" }[feature.sides[1]]) turningBuildings = true;
      }
    }
    const extras = [
      roadCorners ? "A robot that refuses a road corner during its own move goes on straight." : "",
      turningBuildings ? "A robot that refuses a building's turn keeps its facing inside the building." : ""
    ].filter(Boolean).join(" ");
    // The reference closes the rule's own sentence; the course extras follow.
    notes.push(`${appendRuleReference(
      `Gyro Stabilizers: ${getVariantDefinition("gyroStabilizers").description}`,
      { edition: "Transformers", page: 4, relation: "patterned" }
    )}${extras ? ` ${extras}` : ""}`);
  }

  for (const entry of [...SQUARE_SWAP_IMPACT, ...RAMP_RULE_IMPACT]) {
    if (scenario[entry.id] && entry.id !== "energon") {
      const variant = getVariantDefinition(entry.id);
      const pairText = entry.id === "openRoad" ? getOpenRoadPairText(scenario) : "";
      const text = entry.id === "perilsOfTheWarp"
        ? getPerilsOfTheWarpText(scenario)
        : `${variant?.label ?? entry.id}: ${variant?.description ?? ""}`;
      // Open Road: how roads work with non-Transformers boards (user 2026-12-17).
      notes.push(`${entry.id === "openRoad"
        ? appendRuleReference(text, { edition: "Transformers", page: 30, relation: "patterned" })
        : text}${pairText}`);
    }
  }

  if (scenario.setToKill) {
    notes.push(appendRuleReference(
      "Set to Kill: robots' main lasers deal double damage.",
      { source: "previous-editions", relation: "altered" }
    ));
  }

  if (scenario.setToStun) {
    notes.push("Set to Stun: put SPAM drawn from damage caused by robots' main lasers in the damage discard pile.");
  }

  if (scenario.virtualBots) {
    const entryName = "shared starting space";

    if (scenario.startupSpinUp) {
      notes.push(getVirtualBotsRuleText(entryName, null));
      notes.push(
        appendRuleReference(
          "Startup Spin-Up: in priority order, players choose their Virtual Bot's facing.",
          { source: "previous-editions", relation: "patterned" }
        )
      );
    } else {
      const entryFacing = scenario.virtualBotEntry?.dir;
      notes.push(getVirtualBotsRuleText(entryName, entryFacing));
    }
  }

  if (showStartupSpinUp && !scenario.virtualBots && !scenario.noDocks) {
    notes.push(appendRuleReference(
      "Startup Spin-Up: during setup, robots can start with any facing.",
      { source: "previous-editions", relation: "patterned" }
    ));
  }

  if (scenario.upgradeWorld) {
    const cheapBatteryText = scenario.cheapBatteries &&
      countFeatureTypeInTileMap(scenario.goalTileMap, "battery") > 0
      ? " A battery gives its upgrade card only with its Energy cube."
      : "";
    notes.push(appendRuleReference(
      `Upgrade World: in addition to their usual effect, robots draw one upgrade card when activating batteries and chop shops.${cheapBatteryText}`,
      { source: "previous-editions", relation: "altered" }
    ));
  }

  if (scenario.classicSharedDeck) {
    notes.push(appendRuleReference(
      "Shared Deck: use one shared programming deck. Damage SPAM goes straight into the player's hand and takes a place in next turn's hand: they draw that many fewer cards.",
      { source: "previous-editions", relation: "altered" }
    ));
  }

  if (scenario.lighterGame) {
    // Name only the Energy spaces on this course (user 2026-11-11).
    const energyKinds = getCourseEnergySpaceKinds(scenario);
    const noEnergyLabels = energyKinds.filter((kind) => kind.id !== "pitStop").map((kind) => kind.label);
    const crisisText = [
      noEnergyLabels.length
        ? `Energy Crisis: remove upgrade cards from the game; ${formatList(noEnergyLabels)} ${noEnergyLabels.length === 1 && !/s$/.test(noEnergyLabels[0]) ? "provides" : "provide"} no Energy or upgrade effects.`
        : "Energy Crisis: remove upgrade cards from the game.",
      energyKinds.some((kind) => kind.id === "pitStop")
        ? "Pit stops give no Energy but still repair damage."
        : "",
      scenario.recoveryRule === "dynamic_archiving" && energyKinds.some((kind) => kind.id === "battery")
        ? "Battery spaces are still used for archiving."
        : ""
    ].filter(Boolean).join(" ");
    notes.push(appendRuleReference(crisisText, { section: "A Lighter Game", page: 32 }));
  }

  if (scenario.lessForeshadowing) {
    notes.push(formatRulebookRule("Less Foreshadowing", { page: 32 }));
  }

  // The rule itself is in the Transformers rulebook; the note says only where
  // the cubes go (user 2026-12-17).
  if (scenario.energon) {
    notes.push(appendRuleReference(
      "Energon: during setup, put an Energy cube on each orange square.",
      { edition: "Transformers", page: 15 }
    ));
  }

  if (scenario.driftDeck) {
    notes.push(appendRuleReference(
      "Drift Deck: use the Transformers planning cards instead of the program cards.",
      { edition: "Transformers", page: 9 }
    ));
  }

  // v39a: Special Rules may also surface optional rule guidance. This is distinct
  // from Course Notes: these entries describe relationships between rules, while
  // Course Notes remain solely about the character of the generated course.
  //
  // Guidance is registry-driven. Suggestions are shown only when their target is
  // legal and available for the current collection/preferences; warnings may be
  // authored later for combinations that are legal but noteworthy. Hard blocks,
  // prerequisites, and collection availability remain separate registry concepts.
  const guidanceNotes = buildVariantRuleGuidanceNotes(scenario);
  if (adviceNoteEl) {
    if (guidanceNotes.suggestions.length || guidanceNotes.warnings.length) {
      renderVariantRuleGuidanceNote(adviceNoteEl, guidanceNotes);
      adviceNoteEl.classList.remove("hidden");
    } else {
      adviceNoteEl.replaceChildren();
      adviceNoteEl.classList.add("hidden");
    }
  }

  if (checkpointNotes.length) {
    checkpointNoteEl.textContent = checkpointNotes.join(" ");
    checkpointNoteEl.classList.remove("hidden");
  } else {
    checkpointNoteEl.textContent = "";
    checkpointNoteEl.classList.add("hidden");
  }

  if (photoNotes.length) {
    photoRulesNoteEl.textContent = photoNotes.join(" ");
    photoRulesNoteEl.classList.remove("hidden");
  } else {
    photoRulesNoteEl.textContent = "";
    photoRulesNoteEl.classList.add("hidden");
  }

  bottomAnchorEl?.appendChild(bottomRulesBlockEl);
  bottomRulesBlockEl?.classList.toggle("hidden", !checkpointNotes.length && !photoNotes.length);

  const hasTopRules = notes.length > 0;
  topAnchorEl?.appendChild(topRulesBlockEl);
  topRulesBlockEl?.classList.toggle("hidden", !hasTopRules);
  if (notes.length) {
    renderSpecialRulesNote(noteEl, notes);
    noteEl.classList.remove("hidden");
  } else {
    noteEl.replaceChildren();
    noteEl.classList.add("hidden");
  }
}

export function describeAllowedVariants(preferences = {}) {
  const variants = [];
  const entries = VARIANT_DEFINITIONS.map((variant) => ({
    id: variant.id,
    label: variant.label,
    state: getVariantPreferenceState(preferences, variant.id)
  }));

  for (const entry of entries) {
    const { id, label, state } = entry;
    const normalized = normalizeVariantState(state);
    if (normalized === "off") {
      continue;
    }
    if (id === "actFast" && normalized === "forced" && ACT_FAST_MODE_IDS.has(preferences.actFastMode)) {
      variants.push(`${label} (${formatActFastMode(preferences.actFastMode)})`);
    } else if (id === "actFast" && normalized === "forced") {
      variants.push(`${label} (Must; random timer mode)`);
    } else if (id === "extraStartingEnergy" && normalized === "forced") {
      variants.push(`${label} (Must; ${formatExtraStartingEnergyLevel(preferences.extraStartingEnergyLevel)})`);
    } else {
      variants.push(`${label} (${getVariantStateCopy(id, normalized).label})`);
    }
  }

  return variants.length ? variants.join(", ") : "none";
}

export function updateLegend(scenario) {
  const rebootTokenEl = document.getElementById("legend-reboot-token");
  const payToWinStartEl = document.getElementById("legend-pay-to-win-start");
  const prohibitedStartEl = document.getElementById("legend-prohibited-start");
  const energonEl = document.getElementById("legend-energon");
  // Energon courses: the orange square is a cube, blocked starts an orange X.
  const hasEnergonCubes = (scenario?.overlayPlacements || scenario?.placements || [])
    .some((placement) => scenario?.pieceMap?.[placement.pieceId]?.cube);
  if (prohibitedStartEl) {
    prohibitedStartEl.textContent = hasEnergonCubes
      ? "Orange X: prohibited starting space"
      : "Orange square: prohibited starting space";
  }
  energonEl?.classList.toggle("hidden", !hasEnergonCubes);
  if (rebootTokenEl) {
    rebootTokenEl.textContent = "Green marker: reboot token";
  }
  rebootTokenEl?.classList.toggle("hidden", !["reboot_tokens", "home_reboot"].includes(scenario?.recoveryRule));
  if (payToWinStartEl) {
    payToWinStartEl.textContent = scenario?.payToWin && scenario?.subsidizedStarts
      ? "Green square (−n): starting Energy cost; light-blue square (+n): starting Energy subsidy"
      : scenario?.subsidizedStarts
        ? "Light-blue square: extra starting Energy subsidy"
        : "Green square (−n): Pay to Win starting Energy cost";
  }
  payToWinStartEl?.classList.toggle("hidden", !(scenario?.payToWin || scenario?.subsidizedStarts));
}
