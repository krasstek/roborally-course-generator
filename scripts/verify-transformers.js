// Checks for the Transformers rules beyond movement (verify-movement.js covers
// movement): robot lasers and buildings, jump ramps and fire pits.
import {
  applyDamageEconomyPitStopPicks,
  applyDamageEconomyRepairStationRelief,
  createDamageEconomyState,
  getDamageEconomyCombinedClogSummary,
  getDamageEconomyRealizedDamageForTransition
} from "../src/analysis/damage-economy.js";
import { claimCheapBatteryForTransition, getEnergonContactSquares, getRouteEnergyShadowStep } from "../src/analysis/energy-economy.js";
import { getTransitionVariants, simulateAction } from "../src/analysis/movement.js";
import { getIncomingRobotLaserDirection, hasLineOfSight } from "../src/analysis/traffic.js";

function tileKey(x, y) {
  return `${x},${y}`;
}

// A row of squares x = 0..length-1 at y = 0, with optional features per x.
function row(length, featuresByX = {}) {
  const map = new Map();
  for (let x = 0; x < length; x += 1) {
    map.set(tileKey(x, 0), { x, y: 0, features: featuresByX[x] ?? [] });
  }
  return map;
}

const building = (doorways) => [{ type: "building", sides: doorways }];
const ramp = (dir) => [{ type: "jumpRamp", dir }];
const firePit = [{ type: "firePit" }];
const shallowPit = [{ type: "firePit", noEndDamage: true, printedType: "pit", swappedBy: "shallowPits" }];

// Robot points as the traffic model passes them: positions after the register.
function point(x, facing) {
  return { after: { x, y: 0, facing }, facing };
}

// Damage for one register's transition along the row.
function damage(map, from, to, traversed, absoluteAction = 2) {
  return getDamageEconomyRealizedDamageForTransition(map, {
    from: { x: from, y: 0, facing: "E" },
    to: { x: to, y: 0, facing: "E" },
    traversed: traversed.map((x) => ({ x, y: 0 })),
    rebooted: false,
    crashed: false
  }, {}, absoluteAction);
}

const laser = { type: "laser", dir: "E", damage: 1 };
const FORWARD = { id: "FORWARD", type: "move", relative: "forward", steps: 1 };
const MOVE2 = { id: "MOVE2", type: "move", relative: "forward", steps: 2 };

// Energy step for a robot ending the register on square x of the row.
function energyStep(map, x, transition = {}, extraOptions = {}) {
  const options = { routeAwareBatteryScoring: true, routeEnergyHorizonTurns: 6, routeEnergyRegisterScore: 6.4, ...extraOptions };
  return getRouteEnergyShadowStep(map, { x, y: 0 }, "FORWARD", 3, 3, 0, options, transition);
}

const pitStop = [{ type: "pitStop" }];
const battery = [{ type: "battery" }];
function overchargeDamage(map, from, to, traversed) {
  return getDamageEconomyRealizedDamageForTransition(map, {
    from: { x: from, y: 0, facing: "E" },
    to: { x: to, y: 0, facing: "E" },
    traversed: traversed.map((x) => ({ x, y: 0 })),
    rebooted: false,
    crashed: false
  }, { batteryOvercharge: true }, 2).batteryDamageUnits ?? 0;
}

// Perils of the Warp: warp damage for Move 1 east from x = 0 on a row.
const portalA = [{ type: "portal", id: "A" }];
function warpDamage(options, featuresByX) {
  const map = row(8, featuresByX);
  const portalMap = new Map();
  for (const tile of map.values()) {
    for (const feature of tile.features) {
      if (feature.type === "portal") portalMap.set(feature.id, [...(portalMap.get(feature.id) ?? []), { x: tile.x, y: tile.y }]);
    }
  }
  const transition = simulateAction(map, { x: 0, y: 0, facing: "E" }, FORWARD, { ...options, portalMap });
  return getDamageEconomyRealizedDamageForTransition(map, transition, options, 2).warpDamageUnits ?? 0;
}

// Plays Move 1 east for `count` registers from x = 0, register by register
// (register index runs 0-4 and wraps into the next turn); returns each x.
function playForward(map, count) {
  let state = { x: 0, y: 0, facing: "E" };
  const xs = [];
  const cancelled = [];
  for (let index = 0; index < count; index += 1) {
    const result = simulateAction(map, state, FORWARD, { registerIndex: index % 5 });
    state = result.to;
    xs.push(state.x);
    if (result.cancelledByFirePit) cancelled.push(index + 1);
  }
  return { xs: xs.join(","), cancelled: cancelled.join(",") };
}

const cases = [
  {
    name: "laser: open floor is visible",
    check: () => hasLineOfSight(row(4), { x: 0, y: 0 }, { x: 3, y: 0 }) === true
  },
  {
    name: "robot lasers: a shot passes over a pit and an active trapdoor",
    check: () => hasLineOfSight(row(4, { 1: [{ type: "pit" }], 2: [{ type: "trapdoor", registers: [1, 2, 3, 4, 5] }] }), { x: 0, y: 0 }, { x: 3, y: 0 }) === true
  },
  {
    name: "laser: can't shoot into a building, even through a doorway",
    check: () => hasLineOfSight(row(3, { 2: building(["W"]) }), { x: 0, y: 0 }, { x: 2, y: 0 }) === false
  },
  {
    name: "laser: robots in the same building shoot each other through the shared doorway",
    check: () => hasLineOfSight(row(2, { 0: building(["E"]), 1: building(["W"]) }), { x: 0, y: 0 }, { x: 1, y: 0 }) === true
  },
  {
    name: "laser: building squares without a shared doorway block",
    check: () => hasLineOfSight(row(2, { 0: building(["E"]), 1: building(["N"]) }), { x: 0, y: 0 }, { x: 1, y: 0 }) === false
  },
  {
    name: "laser: a robot on a doorway square shoots out through it",
    check: () => hasLineOfSight(row(3, { 0: building(["E"]) }), { x: 0, y: 0 }, { x: 2, y: 0 }) === true
  },
  {
    name: "laser: a robot in a building can't shoot out through a closed side",
    check: () => hasLineOfSight(row(3, { 0: building(["N"]) }), { x: 0, y: 0 }, { x: 2, y: 0 }) === false
  },
  {
    name: "laser: a jump ramp in between stops the shot",
    check: () => hasLineOfSight(row(3, { 1: ramp("E") }), { x: 0, y: 0 }, { x: 2, y: 0 }) === false
  },
  {
    name: "laser: a robot on a ramp is hit from any direction",
    check: () => hasLineOfSight(row(3, { 2: ramp("E") }), { x: 0, y: 0 }, { x: 2, y: 0 }) === true &&
      hasLineOfSight(row(3, { 0: ramp("E") }), { x: 2, y: 0 }, { x: 0, y: 0 }) === true
  },
  {
    name: "laser: a robot on a ramp shoots in any direction",
    check: () => hasLineOfSight(row(3, { 0: ramp("N") }), { x: 0, y: 0 }, { x: 2, y: 0 }) === true
  },
  {
    name: "laser: a robot in a fire pit is not hit",
    check: () => getIncomingRobotLaserDirection(row(3, { 2: firePit }), point(2, "N"), point(0, "E")) === null
  },
  {
    name: "laser: a robot in a fire pit does not fire",
    check: () => getIncomingRobotLaserDirection(row(3, { 0: firePit }), point(2, "N"), point(0, "E")) === null
  },
  {
    name: "laser: a fire pit in between does not block",
    check: () => getIncomingRobotLaserDirection(row(3, { 1: firePit }), point(2, "N"), point(0, "E")) === "E"
  },
  {
    name: "fire pit: entering and ending the register in it deals 1 + 1",
    check: () => damage(row(3, { 1: firePit }), 0, 1, [1]).firePitDamageUnits === 2
  },
  {
    name: "fire pit: staying in it for a register deals 1",
    check: () => damage(row(3, { 1: firePit }), 1, 1, []).firePitDamageUnits === 1
  },
  {
    name: "fire pit: carried through it deals 1 for the entry only",
    check: () => damage(row(3, { 1: firePit }), 0, 2, [1, 2]).firePitDamageUnits === 1
  },
  {
    name: "fire pit: a board laser does not hit a robot in it",
    check: () => {
      const result = damage(row(3, { 1: [...firePit, laser] }), 1, 1, []);
      return result.boardLaserDamageUnits === 0 && result.totalDamageUnits === 1;
    }
  },
  {
    name: "fire pit: the same laser hits outside a pit",
    check: () => damage(row(3, { 1: [laser] }), 1, 1, []).boardLaserDamageUnits === 1
  },
  {
    name: "fire pit: entered in register 2, the register-5 card is cancelled even after leaving",
    check: () => {
      const result = playForward(row(10, { 2: firePit }), 6);
      return result.xs === "1,2,3,4,4,5" && result.cancelled === "5";
    }
  },
  {
    name: "fire pit: entered in register 5, nothing is cancelled",
    check: () => {
      const result = playForward(row(10, { 5: firePit }), 6);
      return result.xs === "1,2,3,4,5,6" && result.cancelled === "";
    }
  },
  {
    name: "shallow pit: entering and ending the register in it deals 1 (no end damage)",
    check: () => damage(row(3, { 1: shallowPit }), 0, 1, [1]).firePitDamageUnits === 1
  },
  {
    name: "shallow pit: staying in it for a register deals nothing",
    check: () => damage(row(3, { 1: shallowPit }), 1, 1, []).firePitDamageUnits === 0
  },
  {
    name: "shallow pit: a board laser does not hit a robot in it",
    check: () => damage(row(3, { 1: [...shallowPit, laser] }), 1, 1, []).totalDamageUnits === 0
  },
  {
    name: "shallow pit: entered in register 2, the register-5 card is cancelled",
    check: () => {
      const result = playForward(row(10, { 2: shallowPit }), 6);
      return result.xs === "1,2,3,4,4,5" && result.cancelled === "5";
    }
  },
  {
    name: "Perils of the Warp: going through a portal deals 1",
    check: () => warpDamage({ perilsOfTheWarp: true }, { 1: portalA, 4: portalA }) === 1
  },
  {
    name: "Perils of the Warp: a portal deals nothing without the rule",
    check: () => warpDamage({}, { 1: portalA, 4: portalA }) === 0
  },
  {
    name: "Perils of the Warp: a jump ramp is not a warp",
    check: () => warpDamage({ perilsOfTheWarp: true }, { 1: ramp("E") }) === 0
  },
  {
    name: "Battery Overcharge: ending on a battery gives 2 Energy",
    check: () => energyStep(row(3, { 1: battery }), 1, {}, { batteryOvercharge: true }).batteryEnergyGain === 2 &&
      energyStep(row(3, { 1: battery }), 1).batteryEnergyGain === 1
  },
  {
    name: "Cheap Batteries: first stop takes the cube, staying on the battery gets nothing",
    check: () => {
      const map = row(3, { 1: battery });
      const cheap = { cheapBatteries: true };
      const arrive = energyStep(map, 1, { from: { x: 0, y: 0 } }, cheap);
      const stay = energyStep(map, 1, { from: { x: 1, y: 0 } }, cheap);
      const normalStay = energyStep(map, 1, { from: { x: 1, y: 0 } });
      return arrive.batteryEnergyGain === 1 && stay.batteryEnergyGain === 0 &&
        stay.rewardRegisterEquivalents === 0 && normalStay.batteryEnergyGain === 1;
    }
  },
  {
    name: "Cheap Batteries: a claim chance scales the cube and the Upgrade World card",
    check: () => {
      const map = row(3, { 1: battery });
      const full = energyStep(map, 1, { batteryClaim: 1 }, { cheapBatteries: true, upgradeWorld: true });
      const part = energyStep(map, 1, { batteryClaim: 0.25 }, { cheapBatteries: true, upgradeWorld: true });
      const none = energyStep(map, 1, { batteryClaim: 0 }, { cheapBatteries: true, upgradeWorld: true });
      return Math.abs(part.rewardRegisterEquivalents - 0.25 * full.rewardRegisterEquivalents) < 1e-5 &&
        part.reserveAfter === 3 && full.reserveAfter === 4 && full.extraCardDraws === 1 &&
        part.extraCardDraws === 0 && none.rewardRegisterEquivalents === 0;
    }
  },
  {
    name: "Cheap Batteries: a replayed route takes each battery's cube once",
    check: () => {
      const map = row(3, { 1: battery });
      const taken = new Set();
      const first = claimCheapBatteryForTransition(map, { to: { x: 1, y: 0 } }, taken, { cheapBatteries: true }, () => 0.4);
      const again = claimCheapBatteryForTransition(map, { to: { x: 1, y: 0 } }, taken, { cheapBatteries: true }, () => 0.4);
      const off = claimCheapBatteryForTransition(map, { to: { x: 1, y: 0 } }, new Set(), {});
      return first.batteryClaim === 0.4 && again.batteryClaim === 0 && off.batteryClaim === undefined;
    }
  },
  {
    name: "Battery Overcharge: ending on a battery deals 1, passing it nothing",
    check: () => overchargeDamage(row(3, { 1: battery }), 0, 1, [1]) === 1 &&
      overchargeDamage(row(3, { 1: battery }), 0, 2, [1, 2]) === 0
  },
  {
    name: "mine: a Move 2 into a mine goes back, deals 1 damage and ends the card",
    check: () => {
      const map = row(4, { 1: [{ type: "mine" }] });
      const t = simulateAction(map, { x: 0, y: 0, facing: "E" }, MOVE2, {});
      return t.to.x === 0 && t.to.minesUsed > 0 && t.traversed.some((p) => p.mine && p.x === 1) &&
        getDamageEconomyRealizedDamageForTransition(map, t, {}, 2).mineDamageUnits === 1;
    }
  },
  {
    name: "mine: once used, the robot passes and the element beneath acts",
    check: () => {
      const map = row(4, { 1: [{ type: "mine" }, { type: "belt", dir: "E", speed: 1 }] });
      const first = simulateAction(map, { x: 0, y: 0, facing: "E" }, FORWARD, {});
      const second = simulateAction(map, first.to, FORWARD, {});
      return first.to.x === 0 && second.to.x === 2 && second.to.minesUsed === first.to.minesUsed &&
        !second.traversed.some((p) => p.mine);
    }
  },
  {
    name: "mine: a conveyor carrying a robot onto a mine sets it off, the robot goes back",
    check: () => {
      const map = row(4, { 0: [{ type: "belt", dir: "E", speed: 1 }], 1: [{ type: "mine" }] });
      const t = simulateAction(map, { x: 0, y: 0, facing: "N" }, { id: "LEFT", type: "turn", rotation: 0 }, { registerIndex: 0 });
      return t.to.x === 0 && t.to.minesUsed > 0;
    }
  },
  {
    name: "mine: one taken as gone by other robots does nothing; damage scales with the live chance",
    check: () => {
      const map = row(4, { 1: [{ type: "mine" }] });
      const gone = simulateAction(map, { x: 0, y: 0, facing: "E" }, MOVE2, { minesGone: 1 });
      const live = simulateAction(map, { x: 0, y: 0, facing: "E" }, MOVE2, {});
      const half = getDamageEconomyRealizedDamageForTransition(map, live, { mineLiveProbabilities: new Map([["1,0", 0.5]]) }, 2);
      return gone.to.x === 2 && half.mineDamageUnits === 0.5;
    }
  },
  {
    name: "mine: no clog of its own any more",
    check: () => {
      const clean = getDamageEconomyCombinedClogSummary([[1]], [1], 0).clogRegisterEquivalents;
      return clean === 0;
    }
  },
  {
    name: "energon: passing through counts as contact",
    check: () => getEnergonContactSquares(row(3, { 1: [{ type: "energon" }] }), {
      traversed: [{ x: 1, y: 0 }, { x: 2, y: 0 }],
      to: { x: 2, y: 0 }
    }).length === 1
  },
  {
    name: "energon: the search credits 1 Energy per cube touched",
    check: () => energyStep(row(3, { 1: [{ type: "energon" }] }), 2, { traversed: [{ x: 1, y: 0 }, { x: 2, y: 0 }] }).energonEnergyGain === 1
  },
  {
    name: "energon: standing on a cube earns nothing more (one claim per robot)",
    check: () => energyStep(row(3, { 1: [{ type: "energon" }] }), 1, { from: { x: 1, y: 0, facing: "E" }, traversed: [] }).energonEnergyGain === 0
  },
  {
    name: "energon: a contested claim is worth its chance of arriving first",
    check: () => {
      const map = row(3, { 1: [{ type: "energon" }] });
      const full = energyStep(map, 1, { energonClaims: [1] }).rewardRegisterEquivalents;
      const half = energyStep(map, 1, { energonClaims: [0.5] }).rewardRegisterEquivalents;
      const taken = energyStep(map, 1, { energonClaims: [] }).rewardRegisterEquivalents;
      return full > 0 && Math.abs(half - full / 2) < 1e-6 && taken === 0;
    }
  },
  {
    name: "space bridge: a robot ending on one may hop to each other bridge of its colour",
    check: () => {
      const map = row(8, {
        1: [{ type: "spaceBridge", id: "red" }],
        4: [{ type: "spaceBridge", id: "red" }],
        6: [{ type: "spaceBridge", id: "blue" }]
      });
      const variants = getTransitionVariants(simulateAction(map, { x: 0, y: 0, facing: "E" }, FORWARD, { registerIndex: 0 }));
      return variants.length === 2 &&
        variants[0].to.x === 1 &&
        variants[1].to.x === 4 && variants[1].to.facing === "E" && variants[1].spaceBridgeHop?.x === 4;
    }
  },
  {
    name: "space bridge: board elements after pushers act at the far bridge",
    check: () => {
      const map = row(6, {
        1: [{ type: "spaceBridge", id: "red" }],
        4: [{ type: "spaceBridge", id: "red" }, { type: "gear", rotation: "cw" }]
      });
      const hop = getTransitionVariants(simulateAction(map, { x: 0, y: 0, facing: "E" }, FORWARD, { registerIndex: 0 }))[1];
      return hop?.to.x === 4 && hop.to.facing === "S";
    }
  },
  {
    name: "space bridge: no hop off a bridge",
    check: () => getTransitionVariants(simulateAction(row(6, {
      3: [{ type: "spaceBridge", id: "red" }],
      4: [{ type: "spaceBridge", id: "red" }]
    }), { x: 0, y: 0, facing: "E" }, FORWARD, { registerIndex: 0 })).length === 1
  },
  {
    name: "pit stop: without damage both picks become Energy",
    check: () => applyDamageEconomyPitStopPicks(createDamageEconomyState(), 2) === 2
  },
  {
    name: "pit stop: a pick is a Repair Station relief (deck mix, Haywire share too)",
    check: () => {
      const state = createDamageEconomyState();
      state.pendingHaywireRegisterRisks = [0, 1, 0, 0, 0];
      state.spamTotal = 1;
      state.spamHeld = 1;
      const reference = createDamageEconomyState();
      reference.pendingHaywireRegisterRisks = [0, 1, 0, 0, 0];
      reference.spamTotal = 1;
      reference.spamHeld = 1;
      applyDamageEconomyRepairStationRelief(reference);
      const energy = applyDamageEconomyPitStopPicks(state, 1);
      return energy === 0 && Math.abs(state.spamTotal - reference.spamTotal) < 1e-9 &&
        state.pendingHaywireRegisterRisks.every((value, index) => Math.abs(value - reference.pendingHaywireRegisterRisks[index]) < 1e-9);
    }
  },
  {
    name: "pit stop: badly damaged repairs twice, lightly damaged repairs once then Energy",
    check: () => {
      const heavy = createDamageEconomyState();
      heavy.spamTotal = 3;
      heavy.spamHeld = 3;
      const light = createDamageEconomyState();
      light.spamTotal = 0.7;
      light.spamHeld = 0.7;
      return applyDamageEconomyPitStopPicks(heavy, 2) === 0 && applyDamageEconomyPitStopPicks(light, 2) === 1;
    }
  },

  {
    name: "pit stop: the search credits two Energy",
    check: () => energyStep(row(2, { 0: pitStop }), 0).pitStopEnergyGain === 2
  },
  {
    name: "pit stop: the course ledger credits only the Energy picks",
    check: () => energyStep(row(2, { 0: pitStop }), 0, { pitStopEnergyPicks: 1 }).pitStopEnergyGain === 1 &&
      energyStep(row(2, { 0: pitStop }), 1).pitStopEnergyGain === 0
  },
  {
    name: "fire pit: the lock ends with the turn",
    check: () => {
      const result = playForward(row(12, { 1: firePit }), 10);
      return result.xs === "1,2,3,4,4,5,6,7,8,9" && result.cancelled === "5";
    }
  }
];

let failures = 0;
for (const testCase of cases) {
  let pass = false;
  try {
    pass = testCase.check();
  } catch (error) {
    console.log(`ERROR ${testCase.name}: ${error.message}`);
  }
  console.log(`${pass ? "PASS" : "FAIL"} ${testCase.name}`);
  if (!pass) failures += 1;
}

console.log(failures
  ? `\n${failures} Transformers verification case(s) failed.`
  : `\nAll ${cases.length} Transformers verification cases passed.`);
process.exitCode = failures ? 1 : 0;
