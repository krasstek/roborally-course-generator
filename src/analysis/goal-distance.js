// Robo Rally Course Randomizer - wall-aware distance to a leg's target, the
// leg search's aim (route-speed study 2026-11-20).
//
// A backward walk from the target over board squares that respects walls,
// buildings, pits and board edges (canMoveBetween). The leg search orders its
// queue by cost so far + this distance x 5 instead of the straight-line
// distance x 5: same greed, but it no longer heads into dead ends behind walls
// or pits. Facing, register phase and board movement (conveyors, portals) are
// not part of the map; a conveyor-aware map found better routes but searched
// long legs near belts more slowly (study, ROADMAP §0 Speed).
//
// One map per tile map, target square and edge rule; built on first use
// (well under a millisecond) and shared by every start and search pass.
import { canMoveBetween } from "./movement.js";
import { DIRS, ROTATION_ORDER } from "./constants.js";
import { tileKey } from "./board-geometry.js";

const GOAL_DISTANCE_MAPS = new WeakMap();

function buildWalkingDistanceMap(tileMap, target, options) {
  const distances = new Map([[tileKey(target.x, target.y), 0]]);
  let frontier = [{ x: target.x, y: target.y }];
  let distance = 0;
  while (frontier.length) {
    distance += 1;
    const next = [];
    for (const square of frontier) {
      for (const dir of ROTATION_ORDER) {
        const { dx, dy } = DIRS[dir];
        const from = { x: square.x - dx, y: square.y - dy };
        const key = tileKey(from.x, from.y);
        if (distances.has(key) || !tileMap.has(key)) continue;
        const move = canMoveBetween(tileMap, from, square, dir, options);
        if (!move?.ok || move.crash) continue;
        distances.set(key, distance);
        next.push(from);
      }
    }
    frontier = next;
  }
  return distances;
}

// Walking squares from point to target, or null when the target cannot be
// walked to from there (only a conveyor, portal or the like gets there).
export function getWalkingDistanceToTarget(tileMap, point, target, options = {}) {
  if (!tileMap || !point || !target) return null;
  let byTarget = GOAL_DISTANCE_MAPS.get(tileMap);
  if (!byTarget) {
    byTarget = new Map();
    GOAL_DISTANCE_MAPS.set(tileMap, byTarget);
  }
  const key = `${target.x},${target.y}|${options.lessDeadlyGame ? 1 : 0}`;
  let distances = byTarget.get(key);
  if (!distances) {
    distances = buildWalkingDistanceMap(tileMap, target, options);
    byTarget.set(key, distances);
  }
  return distances.get(tileKey(point.x, point.y)) ?? null;
}

// Registers to go from (square, facing) to a target square (board-aim study
// 2026-11-23): every card action of the active deck from every square and
// facing, simulated once per register timing with the real movement code
// (board elements included, timing taken as the most favourable), reboots
// dropped; then a backward breadth-first search from the target (any facing),
// one register per step. A lower bound on the registers a route needs. Built
// once per tile map (~0.4 s on the desktop for a large course), each target
// once. Used by scripts/build-card-table.mjs; planned for checkpoint building
// with routing (ROADMAP Route search 2, step 4).
import { simulateAction } from "./movement.js";
import { getProgramDeck, getProgramDeckActions, getProgramCardModelProfile } from "./program-availability.js";
const REGISTER_EDGES = new WeakMap();
const REGISTER_DISTANCE_MAPS = new WeakMap();
function buildRegisterEdges(tileMap, options) {
  const reverse = new Map();
  const actions = getProgramDeckActions(options);
  for (const tile of tileMap.values()) {
    for (const facing of ROTATION_ORDER) {
      const from = `${tile.x},${tile.y},${facing}`;
      const seen = new Set();
      for (let registerIndex = 0; registerIndex < 5; registerIndex += 1) {
        for (const action of actions) {
          let transition = null;
          try {
            // Mines taken as gone (minesGone: every bit): a lower bound.
            transition = simulateAction(tileMap, { x: tile.x, y: tile.y, facing }, action, { ...options, registerIndex, minesGone: -1 });
          } catch {
            continue;
          }
          if (!transition || transition.rebooted || !transition.to || !Number.isFinite(transition.to.x)) continue;
          const key = `${transition.to.x},${transition.to.y},${transition.to.facing}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!reverse.has(key)) reverse.set(key, []);
          reverse.get(key).push(from);
        }
      }
    }
  }
  return reverse;
}
export function getRegisterDistanceToTarget(tileMap, point, target, options = {}) {
  if (!tileMap || !point || !target) return null;
  let reverse = REGISTER_EDGES.get(tileMap);
  if (!reverse) { reverse = buildRegisterEdges(tileMap, options); REGISTER_EDGES.set(tileMap, reverse); }
  let byTarget = REGISTER_DISTANCE_MAPS.get(tileMap);
  if (!byTarget) { byTarget = new Map(); REGISTER_DISTANCE_MAPS.set(tileMap, byTarget); }
  const targetKey = `${target.x},${target.y}`;
  let dist = byTarget.get(targetKey);
  if (!dist) {
    dist = new Map();
    let frontier = ROTATION_ORDER.map((facing) => `${target.x},${target.y},${facing}`);
    for (const key of frontier) dist.set(key, 0);
    let level = 0;
    while (frontier.length) {
      level += 1;
      const next = [];
      for (const v of frontier) for (const u of reverse.get(v) ?? []) if (!dist.has(u)) { dist.set(u, level); next.push(u); }
      frontier = next;
    }
    byTarget.set(targetKey, dist);
  }
  return dist.get(`${point.x},${point.y},${point.facing}`) ?? null;
}

// Hand-aware registers to a target (multi-robot study 2026-12-28; DEV VIEW ONLY,
// not used by the model). The same card moves as the register table above, but
// each register the robot can only play a card it probably holds: a card type is
// in the hand with the chance from the program deck's counts and the hand size,
// and the robot plays the best card it holds. Register timing is averaged over
// the five registers (one register stands for all on boards without timed
// elements); a reboot costs `rebootRegisters` on top of staying put.
// Solved by value iteration from the target:
//   V(s) = 1 + mean over registers of E[min over held cards of V(next)]
// The gap to the register table, summed along a planned route, measured what the
// ledger misses for robots off their plan (study README "Check"). Built here so
// its cost can be timed on a phone; the timing is in `timing`.
// Moves depend on the register only through elements with a timing list that
// leaves out some registers, and through Instant Reboot's lost register. Without
// them one register stands for all five.
export function boardHasRegisterTiming(tileMap, options = {}) {
  if (options.recoveryRule === "instant_reboot") return true;
  for (const tile of tileMap.values()) {
    for (const feature of tile?.features || []) {
      if (Array.isArray(feature?.timing) && feature.timing.length > 0 && new Set(feature.timing).size < 5) return true;
    }
  }
  return false;
}

export function buildHandDistanceTable(tileMap, options = {}, { rebootRegisters = 5, registers = null, allRegisters = false } = {}) {
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const startedAt = now();
  const counts = getProgramDeck(options).counts;
  const handSize = getProgramCardModelProfile(options).handSize;
  const actions = getProgramDeckActions(options).filter((a) => a.id !== "AGAIN" && (counts.get(a.id) || 0) > 0);
  let deckSize = 0;
  for (const n of counts.values()) deckSize += n;
  const held = actions.map((a) => {
    const n = counts.get(a.id) || 0;
    let none = 1;
    for (let i = 0; i < handSize; i += 1) none *= Math.max(0, deckSize - n - i) / Math.max(1, deckSize - i);
    return 1 - none;
  });
  const keys = [];
  const index = new Map();
  for (const tile of tileMap.values()) {
    for (const facing of ROTATION_ORDER) {
      const key = `${tile.x},${tile.y},${facing}`;
      index.set(key, keys.length);
      keys.push({ x: tile.x, y: tile.y, facing });
    }
  }
  const stateCount = keys.length;
  const actionCount = actions.length;
  const R = registers ?? (boardHasRegisterTiming(tileMap, options) ? 5 : 1);
  // next[(state * R + register) * actions + action]: next state, -1 reboot, -2 stay
  const next = new Int32Array(stateCount * R * actionCount);
  // Register 1 for every move; the other registers only for a move whose path
  // (start, squares passed, end) touches a square with a timed element: until a
  // robot meets one, its path is the same in every register. Instant Reboot's lost
  // register depends on the register anywhere, so there every move gets all five.
  const timedSquares = new Set();
  for (const tile of tileMap.values()) {
    if ((tile?.features || []).some((feature) => Array.isArray(feature?.timing) && feature.timing.length > 0 && new Set(feature.timing).size < 5)) timedSquares.add(`${tile.x},${tile.y}`);
  }
  const everyRegister = allRegisters || options.recoveryRule === "instant_reboot";
  const touchesTimed = (from, transition) => {
    if (timedSquares.has(`${from.x},${from.y}`)) return true;
    if (transition?.to && timedSquares.has(`${transition.to.x},${transition.to.y}`)) return true;
    for (const point of transition?.traversed || []) if (point && timedSquares.has(`${point.x},${point.y}`)) return true;
    return false;
  };
  const simulateOne = (s, a, registerIndex) => {
    let transition = null;
    try {
      transition = simulateAction(tileMap, { ...keys[s] }, actions[a], { ...options, registerIndex, minesGone: -1 });
    } catch {
      transition = null;
    }
    let value = -2;
    if (transition && (transition.rebooted || transition.crashed)) value = -1;
    else if (transition?.to && Number.isFinite(transition.to.x)) {
      const k = index.get(`${transition.to.x},${transition.to.y},${transition.to.facing}`);
      value = k === undefined ? -1 : k;
    }
    return { transition, value };
  };
  let simulated = 0;
  for (let s = 0; s < stateCount; s += 1) {
    for (let a = 0; a < actionCount; a += 1) {
      const first = simulateOne(s, a, 0);
      simulated += 1;
      next[(s * R) * actionCount + a] = first.value;
      if (R === 1) continue;
      const perRegister = everyRegister || touchesTimed(keys[s], first.transition);
      for (let registerIndex = 1; registerIndex < R; registerIndex += 1) {
        let value = first.value;
        if (perRegister) { value = simulateOne(s, a, registerIndex).value; simulated += 1; }
        next[(s * R + registerIndex) * actionCount + a] = value;
      }
    }
  }
  const timing = { states: stateCount, registers: R, simulated, movesMs: now() - startedAt, solveMs: 0, solves: 0, iterations: 0 };
  const solved = new Map();
  const solve = (target) => {
    const solveStartedAt = now();
    const V = new Float64Array(stateCount).fill(200);
    const isTarget = new Uint8Array(stateCount);
    for (const facing of ROTATION_ORDER) {
      const k = index.get(`${target.x},${target.y},${facing}`);
      if (k !== undefined) { V[k] = 0; isTarget[k] = 1; }
    }
    const values = new Float64Array(actionCount);
    const order = Array.from({ length: actionCount }, (_, i) => i);
    let iteration = 0;
    for (; iteration < 400; iteration += 1) {
      let delta = 0;
      for (let s = 0; s < stateCount; s += 1) {
        if (isTarget[s]) continue;
        let sum = 0;
        for (let registerIndex = 0; registerIndex < R; registerIndex += 1) {
          const base = (s * R + registerIndex) * actionCount;
          for (let a = 0; a < actionCount; a += 1) {
            const n = next[base + a];
            values[a] = n === -1 ? V[s] + rebootRegisters : n === -2 ? V[s] : V[n];
          }
          order.sort((i, j) => values[i] - values[j]);
          let missing = 1;
          let expected = 0;
          for (const a of order) { expected += missing * held[a] * values[a]; missing *= 1 - held[a]; }
          sum += expected + missing * V[s];
        }
        const value = Math.min(200, 1 + sum / R);
        delta = Math.max(delta, Math.abs(value - V[s]));
        V[s] = value;
      }
      if (delta < 1e-3) break;
    }
    timing.solveMs += now() - solveStartedAt;
    timing.solves += 1;
    timing.iterations += iteration + 1;
    return V;
  };
  const value = (point, target) => {
    const targetKey = `${target.x},${target.y}`;
    let V = solved.get(targetKey);
    if (!V) { V = solve(target); solved.set(targetKey, V); }
    const k = index.get(`${point.x},${point.y},${point.facing}`);
    return k === undefined || V[k] >= 199 ? null : V[k];
  };
  return { value, timing, handSize };
}
