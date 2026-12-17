// Robo Rally Course Randomizer - board geometry: tiles, walls, board elements, register timing, portals and ledges
import { OPPOSITE, REGISTER_COUNT } from "./constants.js";

// v48zv: wall/red-wall/green-wall blocking across a directed adjacent boundary
// is pure board geometry. Pressure scoring and actual movement ask the same
// question repeatedly on physical-cache misses, so memoize that board-local
// boolean per tileMap without putting goal/recovery/register state into the key.
export const BOUNDARY_WALL_BLOCK_CACHE = new WeakMap();

export function tileKey(x, y) {
  return `${x},${y}`;
}

// firePitLock (Transformers): the robot entered a fire pit in registers 1-4
// of this turn, so its register-5 card is cancelled. Present only when set,
// so ordinary states and keys are unchanged.
// minesUsed (Transformers mines): bit mask of the mines this robot has set off
// (getMineBit); a used mine is gone and its square acts as printed. Present
// only when non-zero.
export function stateKey(state) {
  return `${state.x},${state.y},${state.facing ?? "E"}${state.firePitLock ? ",L" : ""}${state.minesUsed ? `,m${state.minesUsed}` : ""}`;
}

export function cloneState(state) {
  const copy = {
    x: state.x,
    y: state.y,
    facing: state.facing ?? "E"
  };
  if (state.firePitLock) copy.firePitLock = true;
  if (state.minesUsed) copy.minesUsed = state.minesUsed;
  return copy;
}

// Mines as in play (user 2026-12-17): a robot entering a live mine square by
// any movement takes 1 damage, is pushed back to the square it came from and
// that movement ends; the mine is used up and the element beneath acts from
// then on. Each mine square gets one bit, in key order, so masks are stable
// across tile maps of the same course.
const MINE_BITS_CACHE = new WeakMap();

function getMineBits(tileMap) {
  let bits = MINE_BITS_CACHE.get(tileMap);
  if (!bits) {
    const keys = [];
    for (const [key, tile] of tileMap) {
      if ((tile?.features || []).some((feature) => feature.type === "mine")) keys.push(key);
    }
    keys.sort();
    bits = new Map(keys.slice(0, 30).map((key, index) => [key, 1 << index]));
    MINE_BITS_CACHE.set(tileMap, bits);
  }
  return bits;
}

export function getMineBit(tileMap, x, y) {
  return getMineBits(tileMap).get(tileKey(x, y)) ?? 0;
}

export function getMineSquareKeys(tileMap) {
  return [...getMineBits(tileMap).keys()];
}

export function hasMines(tileMap) {
  return getMineBits(tileMap).size > 0;
}

// The bit of a live mine at (x, y) for this robot, else 0. options.minesGone:
// mask of mines taken as already set off by other robots (second search).
export function getLiveMineBit(tileMap, state, x, y, options = {}) {
  const bit = getMineBit(tileMap, x, y);
  if (!bit) return 0;
  return ((state?.minesUsed || 0) | (options.minesGone || 0)) & bit ? 0 : bit;
}

// Keep the mines a sub-move set off on the caller's working state.
export function adoptMinesUsed(target, source) {
  if (source?.minesUsed) target.minesUsed = (target.minesUsed || 0) | source.minesUsed;
}

export function getWalls(tile) {
  const walls = new Set();

  for (const feature of tile?.features || []) {
    if (feature.type === "wall") {
      for (const side of feature.sides || []) {
        walls.add(side);
      }
    }
  }

  return walls;
}

export function hasEdgeFeature(tile, type, side) {
  return (tile?.features || []).some((feature) => (
    feature.type === type &&
    (feature.sides || []).includes(side)
  ));
}

export function isBoundaryBlockedByWalls(tileMap, from, to, dir) {
  let cache = BOUNDARY_WALL_BLOCK_CACHE.get(tileMap);
  if (!cache) {
    cache = new Map();
    BOUNDARY_WALL_BLOCK_CACHE.set(tileMap, cache);
  }
  // All callers pass the adjacent square implied by dir, so from+dir uniquely
  // identifies this directed board boundary within a tileMap. Cache both true
  // and false results; undefined alone means the boundary has not been checked.
  const cacheKey = `${from.x},${from.y},${dir}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const fromTile = tileMap.get(tileKey(from.x, from.y));
  const toTile = tileMap.get(tileKey(to.x, to.y));
  const opposite = OPPOSITE[dir];

  // Ordinary walls remain fully bidirectional and independent of any
  // red/green overlay markers.
  const fromWalls = getWalls(fromTile);
  const toWalls = getWalls(toTile);
  let blocked = fromWalls.has(dir) || toWalls.has(opposite);

  if (!blocked) {
    const redFrom = hasEdgeFeature(fromTile, "redWall", dir);
    const redTo = hasEdgeFeature(toTile, "redWall", opposite);
    const greenFrom = hasEdgeFeature(fromTile, "greenWall", dir);

    // A red wall by itself is an ordinary wall. A matching green edge on the
    // opposite tile only opens travel from GREEN -> RED across that exact border.
    blocked = redFrom || (redTo && !greenFrom);
  }

  // Green alone contributes no blocking effect. greenTo only matters when
  // paired with redFrom, which is already blocked in this direction.
  cache.set(cacheKey, blocked);
  return blocked;
}

export function getBelt(tile) {
  return (tile?.features || []).find((feature) => feature.type === "belt") ?? null;
}

export function getRepulsor(tile, side) {
  return (tile?.features || []).find((feature) => (
    feature.type === "repulsor" &&
    (feature.sides || []).includes(side)
  )) ?? null;
}

export function getRamps(tile) {
  return (tile?.features || []).filter((feature) => feature.type === "ramp");
}

export function getGear(tile) {
  return (tile?.features || []).find((feature) => feature.type === "gear") ?? null;
}

export function getPushes(tile) {
  const pushes = [];
  const seen = new Set();

  for (const feature of tile?.features || []) {
    if (feature.type !== "push" || !feature.dir || seen.has(feature.dir)) {
      continue;
    }

    pushes.push(feature);
    seen.add(feature.dir);
  }

  return pushes;
}

export function hasExplicitTiming(feature) {
  return Array.isArray(feature?.timing) && feature.timing.length > 0;
}

export function getRegisterNumber(options = {}) {
  if (!Number.isInteger(options.registerIndex)) return null;
  const normalized = ((options.registerIndex % REGISTER_COUNT) + REGISTER_COUNT) % REGISTER_COUNT;
  return normalized + 1;
}

export function hasKnownRegisterTiming(options = {}) {
  return getRegisterNumber(options) !== null;
}

export function isFeatureActiveThisRegister(feature, options = {}) {
  if (!hasExplicitTiming(feature)) return true;
  const registerNumber = getRegisterNumber(options);
  return registerNumber !== null && feature.timing.includes(registerNumber);
}

export function hasActiveFeature(tile, type, options = {}) {
  return (tile?.features || []).some((feature) => (
    feature.type === type && isFeatureActiveThisRegister(feature, options)
  ));
}

// v49fo hot path: Trapdoor and Randomizer are the only features that need to be
// interpreted specifically at the start of a programmed register here. Scan the
// tile once for both instead of calling hasActiveFeature() separately for each.
export const REGISTER_START_FEATURE_TRAPDOOR = 1;
export const REGISTER_START_FEATURE_RANDOMIZER = 2;
export function getRegisterStartFeatureMask(tile, options = {}) {
  let mask = 0;
  for (const feature of tile?.features || []) {
    let bit = 0;
    if (feature.type === "trapdoor") bit = REGISTER_START_FEATURE_TRAPDOOR;
    else if (feature.type === "randomizer") bit = REGISTER_START_FEATURE_RANDOMIZER;
    else continue;
    if (isFeatureActiveThisRegister(feature, options)) {
      mask |= bit;
      if (mask === (REGISTER_START_FEATURE_TRAPDOOR | REGISTER_START_FEATURE_RANDOMIZER)) {
        break;
      }
    }
  }
  return mask;
}

export function getFeatureDutyCycle(feature, fallback = 1) {
  if (!hasExplicitTiming(feature)) return fallback;
  return Math.max(0, Math.min(1, new Set(feature.timing).size / REGISTER_COUNT));
}

export function hasHomingMissile(tile) {
  return (tile?.features || []).some((feature) => feature.type === "homingMissile");
}

export function getPortal(tile) {
  return (tile?.features || []).find((feature) => feature.type === "portal") ?? null;
}

export function getTeleporter(tile) {
  return (tile?.features || []).find((feature) => feature.type === "teleporter") ?? null;
}

export function isOil(tile) {
  return (tile?.features || []).some((feature) => feature.type === "oil");
}

// Tar (Tar Spills, square-swaps.js): entering it ends the move; starting on it
// shortens a Move like water.
export function isTar(tile) {
  return (tile?.features || []).some((feature) => feature.type === "tar");
}

export function isWater(tile) {
  return (tile?.features || []).some((feature) => feature.type === "water");
}

export function isCurrent(tile) {
  return (tile?.features || []).some((feature) => (
    feature.type === "water" || feature.type === "radioactiveWaste"
  ));
}

export function isPit(tile) {
  return (tile?.features || []).some((feature) => feature.type === "pit");
}

// Transformers elements. A building square's sides are its doorways; a
// grandstand is a building with none.
export function getBuilding(tile) {
  return (tile?.features || []).find((feature) => feature.type === "building") ?? null;
}

export function isBuildingSideClosed(tile, side) {
  const building = getBuilding(tile);
  return Boolean(building && !(building.sides || []).includes(side));
}

export function getJumpRamp(tile) {
  return (tile?.features || []).find((feature) => feature.type === "jumpRamp") ?? null;
}

export function getRoad(tile) {
  return (tile?.features || []).find((feature) => feature.type === "road") ?? null;
}

// Open Road (variant batch 3, settled with the user 2026-11-18): a square counts
// when its printed floor is the plain floor. Edge elements (walls of every
// colour, ledges, repulsors), lasers, randomizers, flamethrowers, crushers and
// pushers show the floor underneath; so do start spaces and tokens put on top
// (Energon, mines) (user 2026-12-15). A checkpoint covers the square unless
// Hazardous Checkpoints keeps the floor below in play (checkpoints.js sets
// checkpointShowsFloor). Any other element or a Transformers board's floor
// does not count.
const OPEN_ROAD_FLOOR_TYPES = new Set([
  "wall", "greenWall", "redWall", "ledge", "repulsor",
  "laser", "scramblerBeam", "randomizer", "flamethrower", "crusher", "push",
  "energon", "mine"
]);

export function isOpenRoadSquare(tile) {
  if (!tile?.floorSet || tile.floorSet === "transformers") return false;
  return (tile.features || []).every((feature) => (
    OPEN_ROAD_FLOOR_TYPES.has(feature.type) ||
    (feature.type === "checkpoint" && tile.checkpointShowsFloor)
  ));
}

export function isFirePit(tile) {
  return (tile?.features || []).some((feature) => feature.type === "firePit");
}

// A fire pit's damage for ending a register in it; a shallow pit (Shallow
// Pits, square-swaps.js) is a fire pit without it.
export function hasFirePitEndDamage(tile) {
  return (tile?.features || []).some((feature) => feature.type === "firePit" && !feature.noEndDamage);
}

export function getSpaceBridge(tile) {
  return (tile?.features || []).find((feature) => feature.type === "spaceBridge") ?? null;
}

const SPACE_BRIDGE_SQUARES_CACHE = new WeakMap();

// Squares of every space bridge with this colour (id) on the course.
export function getSpaceBridgeSquares(tileMap, id) {
  let byId = SPACE_BRIDGE_SQUARES_CACHE.get(tileMap);
  if (!byId) {
    byId = new Map();
    for (const tile of tileMap.values()) {
      const bridge = getSpaceBridge(tile);
      if (!bridge) continue;
      const key = String(bridge.id);
      if (!byId.has(key)) byId.set(key, []);
      byId.get(key).push({ x: tile.x, y: tile.y });
    }
    SPACE_BRIDGE_SQUARES_CACHE.set(tileMap, byId);
  }
  return byId.get(String(id)) ?? [];
}

export function getLedgeSides(tile) {
  const sides = new Set();

  for (const feature of tile?.features || []) {
    if (feature.type !== "ledge") continue;
    for (const side of feature.sides || []) {
      sides.add(side);
    }
  }

  return sides;
}

export function hasRampForDir(tile, dir) {
  return getRamps(tile).some((feature) => feature.dir === dir);
}

// A ramp's own ledge (on its uphill side) is a slope, not a drop.
export function isRampSlope(fromTile, toTile, dir) {
  return hasRampForDir(fromTile, dir) || hasRampForDir(toTile, OPPOSITE[dir]);
}

// A ledge feature whose every side is a ramp of the same square: the ramp's
// own ledge, which only matters once a checkpoint switches the ramp off.
export function isRampOnlyLedge(tile, feature) {
  const sides = feature?.sides || [];
  return sides.length > 0 && sides.every((side) => hasRampForDir(tile, side));
}

export function crossesLedgeBoundary(fromTile, toTile, dir) {
  const fromLedges = getLedgeSides(fromTile);
  const toLedges = getLedgeSides(toTile);
  return fromLedges.has(dir) || toLedges.has(OPPOSITE[dir]);
}

export function getLedgeElevationDelta(fromTile, toTile, dir) {
  let delta = 0;

  if (getLedgeSides(fromTile).has(dir)) {
    delta += 1;
  }
  if (getLedgeSides(toTile).has(OPPOSITE[dir])) {
    delta -= 1;
  }

  return delta;
}

export function buildPortalMap(tileMap) {
  const portalMap = new Map();

  for (const tile of tileMap.values()) {
    const portal = getPortal(tile);
    if (!portal?.id) {
      continue;
    }

    if (!portalMap.has(portal.id)) {
      portalMap.set(portal.id, []);
    }

    portalMap.get(portal.id).push({ x: tile.x, y: tile.y });
  }

  return portalMap;
}
