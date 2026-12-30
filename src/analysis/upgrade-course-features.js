// Robo Rally Course Randomizer - course features for upgrade card values
//
// Upgrade cards are worth more or less depending on the course (measured
// 2026-12-08/09, scripts/data/upgrade-card-values.json): laser cards with the
// robots' laser lines, push cards with robot contacts, damage cards with the
// damage a route takes, Firewall with pits, All Aboard with blue belts, and so
// on. This module measures those features of a course, cheaply, from what the
// start analyses already carry (routes and traffic) and from the board, so the
// app can value each card on this course (upgrade-course-values.js).
//
// All features are per register of the route (or per square for exposures),
// averaged over the starts that have a full-course route. Robot interactions
// come from the traffic pair profiles of every start against every other start
// (about 10-25 ms per course the first time, then cached).
import { getStandardRobotLaserCost, getTrafficPairProfile } from "./traffic.js";
import {
  getBelt,
  getWalls,
  hasEdgeFeature,
  isFirePit,
  isPit,
  tileKey
} from "./board-geometry.js";
import { DIRS, OPPOSITE, ROTATION_ORDER } from "./constants.js";
import { getProgramCardModelProfile } from "./program-availability.js";
import { getRebootDamagePenalty, getRebootTokenForPoint } from "./reboot-recovery.js";
import { UPGRADE_VARIANT_PRICES } from "./upgrade-card-data.js";

const hasFeature = (tile, type) => (tile?.features || []).some((feature) => feature.type === type);
const isActiveLaserSquare = (tile) => (tile?.features || []).some((feature) => (
  feature.type === "laser" && (Number(feature.damage) || 1) > 0
));
const isTrapdoor = (tile) => hasFeature(tile, "trapdoor");

const boardCache = new WeakMap();

// Board-wide counts (once per tile map).
function getBoardFeatures(tileMap) {
  const cached = boardCache.get(tileMap);
  if (cached) return cached;
  let tiles = 0;
  let blueBelts = 0;
  let wallSides = 0;
  let redGreenSides = 0;
  for (const tile of tileMap.values()) {
    tiles += 1;
    const belt = getBelt(tile);
    if (belt && Number(belt.speed) >= 2) blueBelts += 1;
    const walls = getWalls(tile);
    wallSides += walls.size;
    for (const side of ["N", "E", "S", "W"]) {
      if (hasEdgeFeature(tile, "redWall", side)) {
        wallSides += 1;
        const neighbour = tileMap.get(tileKey(tile.x + DIRS[side].dx, tile.y + DIRS[side].dy));
        if (hasEdgeFeature(neighbour, "greenWall", OPPOSITE[side])) redGreenSides += 1;
      }
    }
  }
  const result = {
    tiles,
    blueBelts,
    wallsPerTile: tiles ? wallSides / tiles : 0,
    redGreenWallShare: wallSides ? redGreenSides / wallSides : 0
  };
  boardCache.set(tileMap, result);
  return result;
}

// Pit (and trapdoor), fire pit and edge exposure of one square: open sides
// leading into one. Fire pits count apart: Hover Unit and Pit Trap Dance treat
// them as pits, Firewall does not (they cause no reboot; user 2026-12-21). Under
// Lava Pits a fire pit is already an ordinary pit (square-swaps.js).
function squareExposure(tileMap, point, options) {
  let pit = 0;
  let firePit = 0;
  let edge = 0;
  for (const dir of ROTATION_ORDER) {
    const next = { x: point.x + DIRS[dir].dx, y: point.y + DIRS[dir].dy };
    const here = tileMap.get(tileKey(point.x, point.y));
    if (getWalls(here).has(dir)) continue;
    const there = tileMap.get(tileKey(next.x, next.y));
    if (!there) { if (!options.lessDeadlyGame) edge += 1; continue; }
    if (getWalls(there).has(OPPOSITE[dir])) continue;
    if (isPit(there) || isTrapdoor(there)) pit += 1;
    else if (isFirePit(there)) firePit += 1;
  }
  return { pit, firePit, edge };
}

const routeCache = new WeakMap();

function getRouteFeatures(tileMap, route, options) {
  const cached = routeCache.get(route);
  if (cached) return cached;
  let registers = 0;
  let boardLaser = 0;
  let reboots = 0;
  let pit = 0;
  let firePit = 0;
  let edge = 0;
  let radiation = 0;
  let repulsorNear = 0;
  // Registers ending on a board with a reboot token (Displacing Blast sends the
  // target to the token of the board it is on: none on a board where nothing
  // can destroy a robot, nor on a dock).
  let placed = 0;
  let onTokenBoard = 0;
  const tokenRule = options.recoveryRule === "reboot_tokens";
  for (const transition of route.transitions ?? []) {
    registers += 1;
    if (transition?.rebooted) { reboots += 1; continue; }
    const to = transition?.to;
    if (!to) continue;
    placed += 1;
    if (tokenRule && getRebootTokenForPoint(to, options.boardRects, options.rebootTokens)) onTokenBoard += 1;
    const tile = tileMap.get(tileKey(to.x, to.y));
    if (isActiveLaserSquare(tile)) boardLaser += 1;
    if (hasFeature(tile, "radiation")) radiation += 1;
    const exposure = squareExposure(tileMap, to, options);
    pit += exposure.pit;
    firePit += exposure.firePit;
    edge += exposure.edge;
    let near = hasFeature(tile, "repulsor");
    for (const dir of ROTATION_ORDER) {
      if (near) break;
      near = hasFeature(tileMap.get(tileKey(to.x + DIRS[dir].dx, to.y + DIRS[dir].dy)), "repulsor");
    }
    if (near) repulsorNear += 1;
  }
  const result = {
    registers,
    boardLaser,
    reboots,
    pit,
    firePit,
    edge,
    radiation,
    repulsorNear,
    placed,
    onTokenBoard,
    checkpoints: (route.checkpointHits ?? []).length
  };
  routeCache.set(route, result);
  return result;
}

// Course features over the starts' full-course routes. Rates are per register
// (robot interactions also per opponent); null when no start has a route.
export function summarizeUpgradeCourseFeatures(tileMap, startAnalyses, options = {}) {
  const sums = {
    registers: 0, boardLaser: 0, reboots: 0, pit: 0, firePit: 0, edge: 0, radiation: 0,
    repulsorNear: 0, placed: 0, onTokenBoard: 0, checkpoints: 0, laserLines: 0, contacts: 0
  };
  const routed = (startAnalyses ?? []).filter((analysis) => analysis?.fullCourseRoute?.transitions?.length);
  if (!tileMap || !routed.length) return null;
  const laserCost = getStandardRobotLaserCost();
  const sum = (list) => (list || []).reduce((total, value) => total + (Number(value) || 0), 0);
  for (const analysis of routed) {
    const route = analysis.fullCourseRoute;
    const features = getRouteFeatures(tileMap, route, options);
    for (const key of Object.keys(features)) sums[key] += features[key];
    // This robot against every other start's route, as the card study counted
    // (traffic pair profiles, cached): its main-laser lines on the other robot
    // and the contacts where the other robot is the one pushed.
    let lines = 0;
    let contacts = 0;
    for (const other of routed) {
      if (other === analysis) continue;
      const profile = getTrafficPairProfile(tileMap, other.fullCourseRoute, route, options);
      lines += sum(profile.ranged) / laserCost;
      contacts += sum(profile.nearbyEventMass);
    }
    const others = Math.max(1, routed.length - 1);
    sums.laserLines += lines / others;
    sums.contacts += contacts / others;
  }
  const routes = routed.length;
  const players = Math.max(2, Math.floor(Number(options.playerCount) || 4));
  if (!sums.registers) return null;
  const perRegister = (value) => value / sums.registers;
  const board = getBoardFeatures(tileMap);
  return {
    players,
    handSize: getProgramCardModelProfile(options).handSize,
    driftDeck: Boolean(options.driftDeck),
    lessDeadly: Boolean(options.lessDeadlyGame),
    rebootTokens: options.recoveryRule === "reboot_tokens",
    // Stock Bots: one-use cards only (energy-value-tables.js picks its table).
    stockBots: Boolean(options.stockBots),
    // Share of the routes' registers on a board with a reboot token (null when
    // the board layout is not known: treated as every board having one).
    rebootTokenShare: options.recoveryRule === "reboot_tokens" && (options.boardRects ?? []).length && sums.placed
      ? sums.onTokenBoard / sums.placed
      : null,
    // Rule variants that change the prices card values rest on
    // (upgrade-course-values.js variantFactor), and a reboot's price against the
    // standard rules (the model's reboot penalty: More Deadly 12 vs 8).
    variants: Object.keys(UPGRADE_VARIANT_PRICES).filter((name) => Boolean(options[name])),
    rebootPrice: getRebootDamagePenalty(options) / getRebootDamagePenalty({}),
    moreDeadly: Boolean(options.moreDeadlyGame),
    registersPerRace: sums.registers / routes,
    // Per opponent (the other starts' mean), per register.
    laserLines: perRegister(sums.laserLines),
    contacts: perRegister(sums.contacts),
    boardLaser: perRegister(sums.boardLaser),
    reboots: perRegister(sums.reboots),
    pitExposure: perRegister(sums.pit),
    firePitExposure: perRegister(sums.firePit),
    edgeExposure: perRegister(sums.edge),
    radiation: perRegister(sums.radiation),
    repulsorNear: perRegister(sums.repulsorNear),
    checkpoints: perRegister(sums.checkpoints),
    blueBelts: board.blueBelts,
    wallsPerTile: board.wallsPerTile,
    redGreenWallShare: board.redGreenWallShare
  };
}
