import { simulateAction } from "../analyze.js";
import {
  getInstantRebootLandings,
  getRebootEndedAbsoluteActions,
  getRebootRoutePenalty,
  getTurnEndAfterActionIndexes,
  rebootEndsTurn
} from "../src/analysis/reboot-recovery.js";
import { getTransitionVariants } from "../src/analysis/movement.js";

function tileKey(x, y) {
  return `${x},${y}`;
}

function buildTileMap(tiles) {
  const map = new Map();

  for (const tile of tiles) {
    map.set(tileKey(tile.x, tile.y), {
      ...tile,
      x: tile.x,
      y: tile.y,
      features: tile.features ?? []
    });
  }

  return map;
}

function belt(x, y, dir, speed = 1, turn) {
  return {
    x,
    y,
    features: [{
      type: "belt",
      dir,
      speed,
      ...(turn ? { turn } : {})
    }]
  };
}

function wall(x, y, sides) {
  return {
    x,
    y,
    features: [{ type: "wall", sides }]
  };
}

function tile(x, y, features = []) {
  return { x, y, features };
}

function portal(x, y, id) {
  return {
    x,
    y,
    features: [{ type: "portal", id }]
  };
}

function teleporter(x, y, power = 2) {
  return {
    x,
    y,
    features: [{ type: "teleporter", power }]
  };
}

function gear(x, y, rotation) {
  return {
    x,
    y,
    features: [{ type: "gear", rotation }]
  };
}

function crusher(x, y) {
  return {
    x,
    y,
    features: [{ type: "crusher", timing: [1] }]
  };
}

function runCase(testCase) {
  const tileMap = buildTileMap(testCase.tiles);
  const portalMap = new Map();

  for (const tile of tileMap.values()) {
    for (const feature of tile.features || []) {
      if (feature.type !== "portal" || !feature.id) {
        continue;
      }
      if (!portalMap.has(feature.id)) {
        portalMap.set(feature.id, []);
      }
      portalMap.get(feature.id).push({ x: tile.x, y: tile.y });
    }
  }

  const result = simulateAction(
    tileMap,
    testCase.start,
    testCase.action,
    {
      ...(testCase.options ?? {}),
      portalMap
    }
  );

  const actual = {
    x: result.to.x,
    y: result.to.y,
    facing: result.to.facing,
    turnedSteps: (result.conveyorSteps || []).filter((step) => step.turned).length,
    rebooted: Boolean(result.rebooted),
    jumpLedgeDamage: (result.traversed || []).reduce((sum, point) => sum + (point.jumpLedgeDamage || 0), 0)
  };

  const expected = testCase.expected;
  const pass = actual.x === expected.x &&
    actual.y === expected.y &&
    actual.facing === expected.facing &&
    actual.turnedSteps === expected.turnedSteps &&
    actual.rebooted === (expected.rebooted ?? false) &&
    actual.jumpLedgeDamage === (expected.jumpLedgeDamage ?? 0);

  return { pass, actual, expected, result };
}

function runSequenceCase(testCase) {
  const tileMap = buildTileMap(testCase.tiles);
  const portalMap = new Map();
  let state = testCase.start;
  const transitions = [];

  for (const action of testCase.actions) {
    const result = simulateAction(tileMap, state, action, {
      ...(testCase.options ?? {}),
      portalMap
    });
    transitions.push(result);
    state = result.to;
  }

  const actual = {
    x: state.x,
    y: state.y,
    facing: state.facing,
    path: transitions.flatMap((transition) => transition.traversed.map((point) => `${point.x},${point.y}`))
  };

  const expected = testCase.expected;
  const pass = actual.x === expected.x &&
    actual.y === expected.y &&
    actual.facing === expected.facing &&
    JSON.stringify(actual.path) === JSON.stringify(expected.path);

  return { pass, actual, expected, transitions };
}

const WAIT = { id: "WAIT", type: "wait" };
const FORWARD = { id: "FORWARD", type: "move", relative: "forward", steps: 1 };
const BACK = { id: "BACK", type: "move", relative: "back", steps: 1 };
const FORWARD_3 = { id: "FORWARD_3", type: "move", relative: "forward", steps: 3 };
const DRIFT_LEFT = { id: "DRIFT_LEFT", type: "move", relative: "left" };
const DRIFT_RIGHT = { id: "DRIFT_RIGHT", type: "move", relative: "right" };

// A ramp sits on the lower square and points uphill.
// It carries the ledge on its uphill side (data convention since 2026-11-16).
function ramp(x, y, dir) {
  return tile(x, y, [{ type: "ledge", sides: [dir] }, { type: "ramp", dir }]);
}

const FORWARD_2 = { id: "FORWARD_2", type: "move", relative: "forward", steps: 2 };

// Transformers elements.
function road(x, y, dir, turn) {
  return tile(x, y, [{ type: "road", dir, ...(turn ? { turn } : {}) }]);
}

function building(x, y, doorways) {
  return tile(x, y, [{ type: "building", sides: doorways }]);
}

function jumpRamp(x, y, dir) {
  return tile(x, y, [{ type: "jumpRamp", dir }]);
}

function row(fromX, toX, y = 0) {
  return Array.from({ length: toX - fromX + 1 }, (_, index) => tile(fromX + index, y));
}

// Open Road: squares carry the set of their printed floor (board.js).
function floor(x, y, features = [], floorSet = "roborally", extra = {}) {
  return { x, y, features, floorSet, ...extra };
}
function floorRow(fromX, toX, y = 0) {
  return Array.from({ length: toX - fromX + 1 }, (_, index) => floor(fromX + index, y));
}
const OPEN_ROAD = { openRoad: true };

const openRoadCases = [
  {
    name: "Open Road: a Move started on plain floor goes one further, any facing",
    tiles: floorRow(0, 4),
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: only the starting square counts (Move 3 goes four)",
    tiles: floorRow(0, 5),
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    options: OPEN_ROAD,
    expected: { x: 4, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: Back Up goes one further",
    tiles: floorRow(0, 4),
    start: { x: 3, y: 0, facing: "E" },
    action: BACK,
    options: OPEN_ROAD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: off without the rule",
    tiles: floorRow(0, 4),
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: walls, lasers and pushers leave the floor plain",
    tiles: [floor(0, 0, [{ type: "wall", sides: ["N"] }, { type: "laser", dir: "N" }, { type: "push", sides: ["S"], timing: [2, 4] }]), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: a conveyor square is not plain floor",
    tiles: [floor(0, 0, [{ type: "belt", dir: "N", speed: 1 }]), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: a Transformers floor does not count",
    tiles: [floor(0, 0, [], "transformers"), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: a start space counts",
    tiles: [floor(0, 0, [], "roborally", { startSpace: true }), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: a checkpoint square does not count",
    tiles: [floor(0, 0, [{ type: "checkpoint", id: 1 }]), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: under Hazardous Checkpoints a checkpoint on plain floor counts",
    tiles: [floor(0, 0, [{ type: "checkpoint", id: 1 }], "roborally", { checkpointShowsFloor: true }), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Open Road: a drift gets no extra square",
    tiles: [...floorRow(0, 4), ...floorRow(0, 4, 1)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_RIGHT,
    options: { ...OPEN_ROAD, driftDeck: true },
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "Open Road: a Transformers road keeps its own arrow rule",
    tiles: [floor(0, 0, [{ type: "road", dir: "N" }], "transformers"), ...floorRow(1, 4)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: OPEN_ROAD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  }
];

const transformersCases = [
  {
    name: "road: a Move card started facing the road's arrow moves one further",
    tiles: [road(0, 0, "E"), ...row(1, 3)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "road: no bonus when not facing the arrow",
    tiles: [road(0, 0, "N"), ...row(1, 3)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "road: Move Back facing the arrow also moves one further",
    tiles: [road(0, 0, "W"), tile(1, 0), tile(2, 0), tile(3, 0)],
    start: { x: 0, y: 0, facing: "W" },
    action: BACK,
    expected: { x: 2, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "road: a drift gets no bonus",
    tiles: [road(0, 0, "N"), ...row(1, 3)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_RIGHT,
    options: { driftDeck: true },
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "road: entering a corner along the road rotates and the move follows the road",
    tiles: [tile(0, 0), road(1, 0, "S", "right"), tile(1, 1), tile(1, 2), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_2,
    expected: { x: 1, y: 1, facing: "S", turnedSteps: 0 }
  },
  {
    name: "road: Move Back along the road also turns with the corner",
    tiles: [tile(0, 0), road(1, 0, "S", "right"), tile(1, 1), tile(2, 0)],
    start: { x: 0, y: 0, facing: "W" },
    action: { id: "BACK_2", type: "move", relative: "back", steps: 2 },
    expected: { x: 1, y: 1, facing: "N", turnedSteps: 0 }
  },
  {
    name: "road: entering a corner counter-traffic does not rotate",
    tiles: [tile(1, 2), tile(1, 1), road(1, 0, "S", "right"), tile(0, 0), tile(1, -1)],
    start: { x: 1, y: 1, facing: "N" },
    action: FORWARD_2,
    expected: { x: 1, y: -1, facing: "N", turnedSteps: 0 }
  },
  {
    name: "building: entry only through a doorway",
    tiles: [tile(0, 0), building(1, 0, ["N"]), tile(1, -1)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "building: a grandstand is never entered",
    tiles: [tile(0, 0), building(1, 0, [])],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "building: entering turns the robot to face the other doorway",
    tiles: [tile(0, 0), building(1, 0, ["W", "S"]), tile(1, 1)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "S", turnedSteps: 0 }
  },
  {
    name: "building: opposite doorways do not rotate",
    tiles: [tile(0, 0), building(1, 0, ["W", "E"]), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "building: opposite doorways do not turn a robot backing in",
    tiles: [tile(0, 0), building(1, 0, ["W", "E"]), tile(2, 0)],
    start: { x: 0, y: 0, facing: "W" },
    action: BACK,
    expected: { x: 1, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "building: three doorways do not rotate",
    tiles: [tile(0, 0), building(1, 0, ["W", "N", "E"]), tile(1, -1), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "building: the rest of the move continues through the new doorway",
    tiles: [tile(0, 0), building(1, 0, ["W", "S"]), building(1, 1, ["N"]), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: 1, y: 1, facing: "S", turnedSteps: 0 }
  },
  {
    name: "building: leaving only through a doorway",
    tiles: [building(0, 0, ["W"]), tile(1, 0), tile(-1, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "building: a conveyor carries a robot in through a doorway",
    tiles: [belt(0, 0, "E"), building(1, 0, ["W"])],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "jump ramp: Move 1 from the adjacent square jumps one square",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), ...row(2, 5)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: jumps as far as it took to reach the ramp, then the card ends",
    tiles: [...row(0, 1), jumpRamp(2, 0, "E"), ...row(3, 8)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: 4, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: the jump flies over walls",
    tiles: [tile(0, 0), tile(1, 0, [{ type: "jumpRamp", dir: "E" }, { type: "wall", sides: ["E"] }]), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: Move Back works too, facing unchanged",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), ...row(2, 4)],
    start: { x: 0, y: 0, facing: "W" },
    action: BACK,
    expected: { x: 2, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "jump ramp: entered from the side is an ordinary step (errata)",
    tiles: [tile(1, 1), jumpRamp(1, 0, "E"), tile(2, 0)],
    start: { x: 1, y: 1, facing: "N" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a move across it from the side carries on without a jump",
    tiles: [tile(1, 1), jumpRamp(1, 0, "E"), tile(1, -1), tile(1, -2), tile(2, 0), tile(3, 0)],
    start: { x: 1, y: 1, facing: "N" },
    action: FORWARD_3,
    expected: { x: 1, y: -2, facing: "N", turnedSteps: 0 }
  },
  {
    name: "jump ramp: entered against the arrow is an ordinary step",
    tiles: [jumpRamp(1, 0, "E"), tile(2, 0), tile(0, 0), tile(-1, 0)],
    start: { x: 2, y: 0, facing: "W" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a conveyor can carry a robot onto it from the side",
    tiles: [belt(1, 1, "N"), jumpRamp(1, 0, "E"), tile(2, 0)],
    start: { x: 1, y: 1, facing: "E" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a water start shortens the run-up and so the jump",
    tiles: [tile(-1, 0, [{ type: "water" }]), tile(0, 0), jumpRamp(1, 0, "E"), ...row(2, 6)],
    start: { x: -1, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: 3, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: Turbo Ramps jumps one square further",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), ...row(2, 5)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: { turboRamps: true },
    expected: { x: 3, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a landing on a portal goes through it",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), portal(2, 0, "A"), tile(3, 0), portal(5, 5, "A")],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 5, y: 5, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a jump down a ledge takes the fall damage",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), tile(2, 0, [{ type: "ledge", sides: ["W"] }]), tile(3, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0, jumpLedgeDamage: 2 }
  },
  {
    name: "jump ramp: a fall into water takes 1",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), tile(2, 0, [{ type: "ledge", sides: ["W"] }, { type: "water" }]), tile(3, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0, jumpLedgeDamage: 1 }
  },
  {
    name: "jump ramp: down two ledges is one fall",
    tiles: [...row(-1, 0), jumpRamp(1, 0, "E"), tile(2, 0, [{ type: "ledge", sides: ["W"] }]), tile(3, 0, [{ type: "ledge", sides: ["W"] }]), tile(4, 0)],
    start: { x: -1, y: 0, facing: "E" },
    action: FORWARD_2,
    expected: { x: 3, y: 0, facing: "E", turnedSteps: 0, jumpLedgeDamage: 2 }
  },
  {
    name: "jump ramp: down and back up to the same level is no damage",
    tiles: [...row(-1, 0), jumpRamp(1, 0, "E"), tile(2, 0, [{ type: "ledge", sides: ["W", "E"] }]), tile(3, 0), tile(4, 0)],
    start: { x: -1, y: 0, facing: "E" },
    action: FORWARD_2,
    expected: { x: 3, y: 0, facing: "E", turnedSteps: 0, jumpLedgeDamage: 0 }
  },
  {
    name: "jump ramp: a jump up a ledge is no damage",
    // The ramp square is the lower one: the jump goes up its ledge.
    tiles: [tile(0, 0), tile(1, 0, [{ type: "jumpRamp", dir: "E" }, { type: "ledge", sides: ["E"] }]), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0, jumpLedgeDamage: 0 }
  },
  {
    name: "jump ramp: a landing on a building continues until clear of it",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), building(2, 0, []), building(3, 0, []), tile(4, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 4, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a conveyor onto the ramp does not jump",
    tiles: [belt(0, 0, "E"), jumpRamp(1, 0, "E"), tile(2, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "jump ramp: a landing in a pit reboots",
    tiles: [tile(0, 0), jumpRamp(1, 0, "E"), tile(2, 0, [{ type: "pit" }]), tile(5, 5)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: {
      registerIndex: 0,
      recoveryRule: "reboot_tokens",
      boardRects: [{ index: 0, x: 0, y: 0, width: 6, height: 6 }],
      rebootTokens: [{ boardIndex: 0, x: 5, y: 5 }]
    },
    expected: { x: 5, y: 5, facing: "E", turnedSteps: 0, rebooted: true }
  },
  {
    name: "fire pit: entering it stops the move",
    tiles: [tile(0, 0), tile(1, 0, [{ type: "firePit" }]), tile(2, 0), tile(3, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  }
];

// Tar Spills (variant): oil slicks are tar (square-swaps.js turns "oil" into "tar").
const TAR = [{ type: "tar" }];
const tarCases = [
  {
    name: "tar: entering it stops the move",
    tiles: [tile(0, 0), tile(1, 0, TAR), tile(2, 0), tile(3, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "tar: Move 2 started on it moves one square",
    tiles: [tile(0, 0, TAR), tile(1, 0), tile(2, 0), tile(3, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_2,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "tar: Move 1 started on it does nothing",
    tiles: [tile(0, 0, TAR), tile(1, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "tar: Back Up started on it does nothing",
    tiles: [tile(0, 0, TAR), tile(-1, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: BACK,
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "tar: a conveyor carries a robot onto it without a slide",
    tiles: [belt(0, 0, "E"), tile(1, 0, TAR), tile(2, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "tar: a fast conveyor's second step stops on tar",
    tiles: [belt(0, 0, "E", 2), tile(1, 0, [{ type: "belt", dir: "E", speed: 2 }, ...TAR]), tile(2, 0), tile(3, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "tar: a repulsor bounce stops on tar",
    tiles: [
      tile(-3, 0), tile(-2, 0), tile(-1, 0, TAR), tile(0, 0),
      { x: 1, y: 0, features: [{ type: "repulsor", sides: ["W"] }] }
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: -1, y: 0, facing: "E", turnedSteps: 0 }
  }
];

const cases = [
  ...transformersCases,
  ...openRoadCases,
  ...tarCases,
  {
    name: "climbing a ramp with one move left spends the move without moving",
    tiles: [ramp(0, 0, "E"), tile(1, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "climbing a ramp costs two moves",
    tiles: [ramp(0, 0, "E"), tile(1, 0), tile(2, 0), tile(3, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: 2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "climbing a ramp with two moves ends on the higher square",
    tiles: [ramp(0, 0, "E"), tile(1, 0), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_2,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "backing up a ramp also costs the extra move",
    tiles: [ramp(0, 0, "E"), tile(1, 0)],
    start: { x: 0, y: 0, facing: "W" },
    action: BACK,
    expected: { x: 0, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "drifting up a ramp also costs the extra move",
    tiles: [ramp(0, 0, "E"), tile(1, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_RIGHT,
    options: { driftDeck: true },
    expected: { x: 0, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "Steep Ramps: climbing with Move 2 spends the move without moving",
    tiles: [ramp(0, 0, "E"), tile(1, 0), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_2,
    options: { steepRamps: true },
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Steep Ramps: Move 3 from the ramp square climbs",
    tiles: [ramp(0, 0, "E"), tile(1, 0), tile(2, 0)],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    options: { steepRamps: true },
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Steep Ramps: Move 3 from below the ramp square stops on it",
    tiles: [tile(-1, 0), ramp(0, 0, "E"), tile(1, 0), tile(2, 0)],
    start: { x: -1, y: 0, facing: "E" },
    action: FORWARD_3,
    options: { steepRamps: true },
    expected: { x: 0, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "Steep Ramps: coming down is still an ordinary step",
    tiles: [tile(1, 0), ramp(0, 0, "E")],
    start: { x: 1, y: 0, facing: "W" },
    action: FORWARD,
    options: { steepRamps: true },
    expected: { x: 0, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "coming down a ramp is an ordinary step",
    tiles: [tile(1, 0), ramp(0, 0, "E")],
    start: { x: 1, y: 0, facing: "W" },
    action: FORWARD,
    expected: { x: 0, y: 0, facing: "W", turnedSteps: 0 }
  },
  {
    name: "drift left moves one space to the robot's left without turning",
    tiles: [tile(0, 0), tile(-1, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_LEFT,
    expected: { x: -1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "drift right moves one space to the robot's right without turning",
    tiles: [tile(0, 0), tile(0, 1)],
    start: { x: 0, y: 0, facing: "E" },
    action: DRIFT_RIGHT,
    expected: { x: 0, y: 1, facing: "E", turnedSteps: 0 }
  },
  {
    name: "drift is blocked by a wall on its side",
    tiles: [wall(0, 0, ["W"]), tile(-1, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_LEFT,
    expected: { x: 0, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "drift onto a conveyor is then carried by it",
    tiles: [tile(0, 0), belt(1, 0, "S"), tile(1, 1)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_RIGHT,
    expected: { x: 1, y: 1, facing: "N", turnedSteps: 0 }
  },
  {
    name: "drift from a teleporter teleports sideways by one plus its power",
    tiles: [teleporter(0, 0, 2), tile(3, 0)],
    start: { x: 0, y: 0, facing: "N" },
    action: DRIFT_RIGHT,
    expected: { x: 3, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "left turn rotates ccw when entering from belt-relative left side",
    tiles: [
      belt(0, 0, "E"),
      belt(1, 0, "N", 1, "left")
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "W", turnedSteps: 1 }
  },
  {
    name: "left bend does not rotate when carried off the bend",
    tiles: [
      belt(0, 0, "N", 1, "left"),
      tile(0, -1)
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 0, y: -1, facing: "N", turnedSteps: 0 }
  },
  {
    name: "left turn does not rotate when entering from belt-relative right side",
    tiles: [
      belt(2, 0, "W"),
      belt(1, 0, "N", 1, "left")
    ],
    start: { x: 2, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "fast conveyor through a right bend rotates on bend entry",
    tiles: [
      belt(0, 0, "W", 2),
      belt(-1, 0, "N", 2, "right"),
      tile(-1, -1)
    ],
    start: { x: 0, y: 0, facing: "W" },
    action: WAIT,
    expected: { x: -1, y: -1, facing: "N", turnedSteps: 1 }
  },
  {
    name: "both turn rotates clockwise from belt-relative right side",
    tiles: [
      belt(2, 0, "W"),
      belt(1, 0, "N", 1, "both")
    ],
    start: { x: 2, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 1 }
  },
  {
    name: "manual movement onto a turn belt does not rotate on entry",
    tiles: [
      tile(0, 0),
      belt(1, 0, "N", 1, "left"),
      wall(1, 0, ["N"])
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "manual movement resolves before conveyor phases",
    tiles: [
      tile(-1, 0),
      belt(0, 0, "E"),
      tile(1, 0)
    ],
    start: { x: -1, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "fast conveyor resolves before regular conveyor",
    tiles: [
      belt(0, 0, "E", 2),
      belt(1, 0, "E"),
      tile(2, 0)
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 2, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "water conveyor resolves after regular non-water conveyor phase",
    tiles: [
      tile(0, 0, [
        { type: "belt", dir: "E", speed: 1 },
        { type: "water" }
      ]),
      belt(1, 0, "E"),
      tile(2, 0)
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "backup onto right bend exits along bend direction without exit rotation",
    tiles: [
      tile(0, 0),
      belt(-1, 0, "W"),
      belt(-2, 0, "N", 1, "right"),
      tile(-2, 1, [
        { type: "belt", dir: "E", speed: 1, turn: "right" }
      ]),
      tile(-1, 1)
    ],
    start: { x: -2, y: 0, facing: "N" },
    action: BACK,
    expected: { x: -1, y: 1, facing: "N", turnedSteps: 0 }
  },
  {
    name: "belt without turn does not rotate on corner entry",
    tiles: [
      belt(0, 0, "E"),
      belt(1, 0, "N")
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "portal redirects conveyor arrival to matching portal tile",
    tiles: [
      belt(0, 0, "E"),
      {
        x: 1,
        y: 0,
        features: [
          { type: "belt", dir: "N", speed: 1 },
          { type: "portal", id: "A" }
        ]
      },
      portal(3, 2, "A")
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    expected: { x: 3, y: 2, facing: "N", turnedSteps: 0 }
  },
  {
    name: "teleporter applies its extra jump from the start tile on manual move",
    tiles: [
      teleporter(0, 0, 2),
      tile(3, 0)
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: 3, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "conveyors do not trigger repulsors",
    tiles: [
      belt(0, 0, "E"),
      {
        x: 1,
        y: 0,
        features: [{ type: "repulsor", sides: ["W"] }]
      }
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: WAIT,
    expected: { x: 1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "repulsor blocks entry and bounces a one-step move backward",
    tiles: [
      tile(-1, 0),
      tile(0, 0),
      {
        x: 1,
        y: 0,
        features: [{ type: "repulsor", sides: ["W"] }]
      }
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: -1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "repulsor consumes remaining multi-step movement after bounce",
    tiles: [
      tile(-3, 0),
      tile(-2, 0),
      tile(-1, 0),
      tile(0, 0),
      {
        x: 1,
        y: 0,
        features: [{ type: "repulsor", sides: ["W"] }]
      }
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD_3,
    expected: { x: -3, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    // A repulsor bounces by the spaces of a programmed move; a pusher's push is
    // not a move, so the robot enters the repulsor space without bouncing.
    name: "pushes do not trigger repulsors",
    tiles: [
      tile(-1, 0),
      {
        x: 0,
        y: 0,
        features: [{ type: "push", dir: "E", timing: [1] }]
      },
      {
        x: 1,
        y: 0,
        features: [{ type: "repulsor", sides: ["W"] }]
      }
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    options: { registerIndex: 0 },
    expected: { x: 1, y: 0, facing: "N", turnedSteps: 0 }
  },
  {
    name: "repulsor on the source edge also bounces backward",
    tiles: [
      tile(-1, 0),
      {
        x: 0,
        y: 0,
        features: [{ type: "repulsor", sides: ["E"] }]
      },
      tile(1, 0)
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    expected: { x: -1, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "repulsor overdrive doubles backward bounce distance",
    tiles: [
      tile(-2, 0),
      tile(-1, 0),
      tile(0, 0),
      {
        x: 1,
        y: 0,
        features: [{ type: "repulsor", sides: ["W"] }]
      }
    ],
    start: { x: 0, y: 0, facing: "E" },
    action: FORWARD,
    options: {
      repulsorOverdrive: true
    },
    expected: { x: -2, y: 0, facing: "E", turnedSteps: 0 }
  },
  {
    name: "gear resolves before crusher on the same tile",
    tiles: [
      {
        x: 0,
        y: 0,
        features: [
          { type: "gear", rotation: "cw" },
          { type: "crusher", timing: [1] }
        ]
      },
      tile(5, 5)
    ],
    start: { x: 0, y: 0, facing: "N" },
    action: WAIT,
    options: {
      registerIndex: 0,
      recoveryRule: "reboot_tokens",
      boardRects: [{ index: 0, x: 0, y: 0, width: 1, height: 1 }],
      rebootTokens: [{ boardIndex: 0, x: 5, y: 5 }]
    },
    expected: { x: 5, y: 5, facing: "E", turnedSteps: 0, rebooted: true }
  }
];

const sequenceCases = [
  {
    name: "west conveyor turn then backup onto east-exiting bend does not continue south",
    tiles: [
      tile(2, 1),
      belt(1, 1, "W"),
      belt(0, 1, "N", 1, "right"),
      belt(0, 2, "E", 1, "right"),
      belt(1, 2, "N")
    ],
    start: { x: 2, y: 1, facing: "W" },
    actions: [FORWARD, BACK],
    expected: {
      x: 1,
      y: 2,
      facing: "N",
      path: ["1,1", "0,1", "0,2", "1,2"]
    }
  }
];

let failures = 0;

for (const testCase of cases) {
  const outcome = runCase(testCase);

  if (outcome.pass) {
    console.log(`PASS ${testCase.name}`);
    continue;
  }

  failures += 1;
  console.error(`FAIL ${testCase.name}`);
  console.error(`  expected: ${JSON.stringify(outcome.expected)}`);
  console.error(`  actual:   ${JSON.stringify(outcome.actual)}`);
}

for (const testCase of sequenceCases) {
  const outcome = runSequenceCase(testCase);

  if (outcome.pass) {
    console.log(`PASS ${testCase.name}`);
    continue;
  }

  failures += 1;
  console.error(`FAIL ${testCase.name}`);
  console.error(`  expected: ${JSON.stringify(outcome.expected)}`);
  console.error(`  actual:   ${JSON.stringify(outcome.actual)}`);
}

// Instant Reboot: where the robot comes back, and what it does to the
// register clock.
const INSTANT = { recoveryRule: "instant_reboot", registerIndex: 0 };
const PIT = [{ type: "pit" }];
const choiceSquares = (result) => [...new Set((result.rebootChoices || []).map((c) => `${c.x},${c.y}`))].sort();
const choiceFacings = (result) => [...new Set((result.rebootChoices || []).map((c) => c.facing))].sort();
const instantRebootChecks = [
  {
    name: "instant reboot: a pit puts the robot on a neighbouring square that is not a pit",
    run: () => {
      // Pit at (1,1); neighbours (1,0), (0,1), (2,1) floor, (1,2) a pit.
      const result = simulateAction(buildTileMap([
        tile(1, 0), tile(0, 1), tile(1, 1, PIT), tile(2, 1), tile(1, 2, PIT)
      ]), { x: 0, y: 1, facing: "E" }, FORWARD, INSTANT);
      return {
        actual: { rebooted: result.rebooted, squares: choiceSquares(result), facings: choiceFacings(result), source: result.rebootRecoverySource },
        expected: { rebooted: true, squares: ["0,1", "1,0", "2,1"], facings: ["E", "N", "S", "W"], source: "instant_reboot" }
      };
    }
  },
  {
    name: "instant reboot: board elements act in the lost register (a conveyor carries the robot; one back into the pit is dropped)",
    run: () => {
      // Pit (1,0). Neighbours: (0,0) floor, (1,1) conveyor south to (1,2),
      // (2,0) conveyor west into the pit.
      const result = simulateAction(buildTileMap([
        tile(0, 0), tile(1, 0, PIT), belt(1, 1, "S"), tile(1, 2), belt(2, 0, "W")
      ]), { x: 0, y: 0, facing: "E" }, FORWARD, INSTANT);
      return {
        actual: { squares: choiceSquares(result) },
        expected: { squares: ["0,0", "1,2"] }
      };
    }
  },
  {
    name: "instant reboot: no lost register after a reboot in register 5",
    run: () => {
      const result = simulateAction(buildTileMap([
        tile(0, 0), tile(1, 0, PIT), belt(1, 1, "S"), tile(1, 2), belt(2, 0, "W")
      ]), { x: 0, y: 0, facing: "E" }, FORWARD, { ...INSTANT, registerIndex: 4 });
      return {
        actual: { squares: choiceSquares(result) },
        expected: { squares: ["0,0", "1,1", "2,0"] }
      };
    }
  },
  {
    name: "instant reboot: off the board edge the robot comes back on the square it left",
    run: () => {
      const result = simulateAction(buildTileMap([tile(0, 0), tile(1, 0)]), { x: 1, y: 0, facing: "E" }, FORWARD, INSTANT);
      return {
        actual: { rebooted: result.rebooted, squares: choiceSquares(result) },
        expected: { rebooted: true, squares: ["1,0"] }
      };
    }
  },
  {
    name: "instant reboot: with only pits next to it the robot works out over the next ring (one more reboot)",
    run: () => {
      // A 3x3 pit field with floor around it; destroyed in the middle (1,1).
      const tiles = [];
      for (let y = -1; y <= 3; y += 1) {
        for (let x = -1; x <= 3; x += 1) {
          const inField = x >= 0 && x <= 2 && y >= 0 && y <= 2;
          tiles.push(tile(x, y, inField ? PIT : []));
        }
      }
      const landings = getInstantRebootLandings({ x: 1, y: 0, facing: "S" }, { x: 1, y: 1 }, {}, { tileMap: buildTileMap(tiles) });
      return {
        actual: { extraReboots: landings.extraReboots, squares: landings.points.map((p) => `${p.x},${p.y}`).sort() },
        expected: { extraReboots: 1, squares: ["-1,1", "1,-1", "1,3", "3,1"] }
      };
    }
  },
  {
    name: "instant reboot: the turn goes on and only the next register is lost",
    run: () => {
      const instant = { rebooted: true, rebootRecoverySource: "instant_reboot" };
      const normal = { rebooted: true, rebootRecoverySource: "board_reboot_token" };
      const turnEnds = getTurnEndAfterActionIndexes([normal, {}, instant]);
      return {
        actual: {
          endsTurn: rebootEndsTurn(instant),
          normalEndsTurn: rebootEndsTurn(normal),
          afterRegister2: getRebootEndedAbsoluteActions(2, instant),
          afterRegister5: getRebootEndedAbsoluteActions(5, instant),
          normalAfterRegister2: getRebootEndedAbsoluteActions(2, normal),
          turnEnds: [...turnEnds],
          instantIndexes: [...(turnEnds.instantReboots?.keys() ?? [])],
          penaltyRegister2: getRebootRoutePenalty(2, INSTANT),
          penaltyRegister5: getRebootRoutePenalty(5, INSTANT),
          averageRiskPenalty: getRebootRoutePenalty(null, INSTANT)
        },
        expected: {
          endsTurn: false,
          normalEndsTurn: true,
          afterRegister2: 3,
          afterRegister5: 5,
          normalAfterRegister2: 5,
          turnEnds: [0],
          instantIndexes: [2],
          penaltyRegister2: 6.4,
          penaltyRegister5: 0,
          averageRiskPenalty: 8.96
        }
      };
    }
  }
];

for (const check of instantRebootChecks) {
  const { actual, expected } = check.run();
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    console.log(`PASS ${check.name}`);
    continue;
  }
  failures += 1;
  console.error(`FAIL ${check.name}`);
  console.error(`  expected: ${JSON.stringify(expected)}`);
  console.error(`  actual:   ${JSON.stringify(actual)}`);
}

// Gyro Stabilizers: every board rotation is optional; the register is offered
// with all rotations taken and with all refused.
const GYRO = { gyroStabilizers: true, registerIndex: 0 };
const endStates = (tiles, start, action, options = GYRO) => getTransitionVariants(
  simulateAction(buildTileMap(tiles), start, action, options)
).map((t) => `${t.to.x},${t.to.y},${t.to.facing}${t.gyroDeclined ? " refused" : ""}`);
const gyroChecks = [
  {
    name: "gyro: a gear's turn may be refused",
    run: () => ({
      actual: endStates([tile(0, 0), gear(1, 0, "cw")], { x: 0, y: 0, facing: "E" }, FORWARD),
      expected: ["1,0,S", "1,0,E refused"]
    })
  },
  {
    name: "gyro: a conveyor corner's turn may be refused",
    run: () => ({
      actual: endStates([belt(0, 0, "E"), belt(1, 0, "S", 1, "right"), tile(1, 1)], { x: 0, y: 0, facing: "N" }, WAIT),
      expected: ["1,0,E", "1,0,N refused"]
    })
  },
  {
    name: "gyro: refusing a road corner in the robot's own move goes on straight",
    run: () => ({
      actual: endStates([tile(0, 0), road(1, 0, "S", "right"), tile(1, 1), tile(1, 2), tile(2, 0)], { x: 0, y: 0, facing: "E" }, FORWARD_2),
      expected: ["1,1,S", "2,0,E refused"]
    })
  },
  {
    name: "gyro: refusing a building's turn keeps the facing",
    run: () => ({
      actual: endStates([tile(0, 0), building(1, 0, ["W", "N"]), tile(1, -1)], { x: 0, y: 0, facing: "E" }, FORWARD),
      expected: ["1,0,N", "1,0,E refused"]
    })
  },
  {
    name: "gyro: nothing to refuse, one register; without the rule no choice",
    run: () => ({
      actual: [
        endStates([tile(0, 0), tile(1, 0)], { x: 0, y: 0, facing: "E" }, FORWARD).length,
        endStates([tile(0, 0), gear(1, 0, "cw")], { x: 0, y: 0, facing: "E" }, FORWARD, { registerIndex: 0 }).length
      ],
      expected: [1, 1]
    })
  }
];

for (const check of gyroChecks) {
  const { actual, expected } = check.run();
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    console.log(`PASS ${check.name}`);
    continue;
  }
  failures += 1;
  console.error(`FAIL ${check.name}`);
  console.error(`  expected: ${JSON.stringify(expected)}`);
  console.error(`  actual:   ${JSON.stringify(actual)}`);
}

if (failures > 0) {
  process.exitCode = 1;
  console.error(`\n${failures} movement verification case(s) failed.`);
} else {
  console.log(`\nAll ${cases.length + sequenceCases.length + instantRebootChecks.length + gyroChecks.length} movement verification cases passed.`);
}
