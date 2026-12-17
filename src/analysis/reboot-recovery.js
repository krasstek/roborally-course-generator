// Robo Rally Course Randomizer - reboot recovery (tokens, home reboot, lost registers) and register-position helpers
import { getDamageDeckPressureMultipliers } from "../../feature-weights.js";
import { cloneState, hasActiveFeature, isPit, tileKey } from "./board-geometry.js";
import {
  MORE_DEADLY_REBOOT_DAMAGE_PENALTY,
  REBOOT_AVERAGE_LOST_REGISTERS,
  REBOOT_DAMAGE_PENALTY,
  REGISTER_COUNT,
  REGISTER_TEMPO_COST,
  ROTATION_ORDER
} from "./constants.js";

export function getBoardRectForPoint(point, boardRects = []) {
  return boardRects.find((rect) => (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  )) ?? null;
}

// A 6x6 overlay board with its own token (Overlay Reboot Tokens: own) owns its
// squares; its token carries the overlay rect. Older saves have none.
function getOverlayRebootTokenForPoint(point, rebootTokens = []) {
  return rebootTokens.find((token) => token.overlayRect && getBoardRectForPoint(point, [token.overlayRect])) ?? null;
}

export function getRebootTokenForPoint(point, boardRects = [], rebootTokens = []) {
  const boardRect = getBoardRectForPoint(point, boardRects);
  if (!boardRect) {
    return null;
  }

  return getOverlayRebootTokenForPoint(point, rebootTokens) ??
    rebootTokens.find((token) => token.boardIndex === boardRect.index) ??
    null;
}

export function getRebootChoicesForPoint(point) {
  if (!point) return [];
  return ROTATION_ORDER.map((facing) => ({
    x: point.x,
    y: point.y,
    facing
  }));
}

export function getHomeRebootChoices(rebootTokens = []) {
  return rebootTokens.flatMap((token) => getRebootChoicesForPoint(token));
}

const NEIGHBOUR_STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function isInstantRebootLanding(tileMap, point, options) {
  const tile = tileMap?.get?.(tileKey(point.x, point.y));
  return Boolean(tile) && !isPit(tile) && !hasActiveFeature(tile, "trapdoor", options);
}

// Instant Reboot: the robot comes back on a square next to where it was
// destroyed (a pit's neighbour, or the neighbour of the square a crusher or
// similar destroyed it on), in any facing; off the board edge it comes back on
// the square it was on. A neighbour must be on the course and not a pit. With
// no such neighbour (a robot dropped into the middle of a pit field) it reboots
// again next turn on the next ring out: `extraReboots` counts those.
export function getInstantRebootLandings(state, crashPoint, options = {}, { offBoard = false, tileMap = null } = {}) {
  if (!state) return null;
  if (offBoard) {
    return { points: [{ x: state.x, y: state.y }], extraReboots: 0 };
  }
  const centre = crashPoint ?? state;
  const seen = new Set([tileKey(centre.x, centre.y)]);
  let ring = [centre];
  for (let depth = 0; depth < 4 && ring.length; depth += 1) {
    const next = [];
    const points = [];
    for (const point of ring) {
      for (const [dx, dy] of NEIGHBOUR_STEPS) {
        const candidate = { x: point.x + dx, y: point.y + dy };
        const key = tileKey(candidate.x, candidate.y);
        if (seen.has(key) || !tileMap?.get?.(key)) continue;
        seen.add(key);
        if (isInstantRebootLanding(tileMap, candidate, options)) points.push(candidate);
        else next.push(candidate);
      }
    }
    if (points.length) return { points, extraReboots: depth };
    ring = next;
  }
  return null;
}

// Registers a reboot takes away: the rest of the program normally, only the
// next register under Instant Reboot (none when it happens in register 5).
export function getRebootLostRegistersForTransition(transition, actionCount) {
  if (transition?.rebootRecoverySource === "instant_reboot") {
    return getRegisterPosition(actionCount) < REGISTER_COUNT ? 1 : 0;
  }
  return getRebootLostRegisters(actionCount);
}

// Whether a reboot ends the robot's turn (it does, except under Instant Reboot,
// where the program goes on after the one lost register).
export function rebootEndsTurn(transition) {
  return Boolean(transition?.rebooted) && transition.rebootRecoverySource !== "instant_reboot";
}

// v48zo cheap recovery split: pressure/scoring callers need only the recovery
// coordinate, while an actual reboot also needs the four facing choices. Keep the
// generalized recovery semantics in one point resolver, then materialize choices
// only for factual reboot execution. This avoids allocating recovery-choice arrays
// during the very hot autokill-pressure path.
export function resolveRebootRecoveryPoint(state, crashPoint, options = {}, { offBoard = false } = {}) {
  if (!state) return null;

  if (options.recoveryRule === "reboot_tokens") {
    const departureBoard = getBoardRectForPoint(state, options.boardRects);
    if (offBoard && !departureBoard && options.rebootStart) {
      return {
        source: "dock_start",
        point: { x: options.rebootStart.x, y: options.rebootStart.y }
      };
    }

    const crashBoard = crashPoint
      ? getBoardRectForPoint(crashPoint, options.boardRects)
      : null;
    const referenceBoard = crashBoard ?? departureBoard;
    if (!referenceBoard) return null;
    const token = getOverlayRebootTokenForPoint(crashBoard ? crashPoint : state, options.rebootTokens) ??
      (options.rebootTokens || []).find(
        (candidate) => candidate.boardIndex === referenceBoard.index
      ) ??
      null;
    if (!token) return null;
    return {
      source: "board_reboot_token",
      point: { x: token.x, y: token.y }
    };
  }

  if (options.recoveryRule === "home_reboot") {
    const token = (options.rebootTokens || [])[0] ?? null;
    if (!token) return null;
    return {
      source: "home_reboot",
      point: { x: token.x, y: token.y }
    };
  }

  if (options.recoveryRule === "instant_reboot") {
    const point = offBoard ? state : (crashPoint ?? state);
    return {
      source: "instant_reboot",
      point: { x: point.x, y: point.y }
    };
  }

  if (options.recoveryRule === "dynamic_archiving") {
    const archive = options.dynamicArchivePoint;
    if (!archive) return null;
    return {
      source: "dynamic_archive",
      point: { x: archive.x, y: archive.y }
    };
  }

  return null;
}

// v48zc common recovery resolver. Autokill mechanics are shared; recovery rules
// differ only in how they choose the destination. Normal reboot-token mode has
// one special rule: leaving the outer edge of the dock recovers this robot on
// its own starting space rather than on a board reboot token. Dynamic Archiving
// supplies the route's current archive point. Home Reboot supplies its allowed
// home tokens. The common reboot executor below handles damage, turn-ending and
// relocation identically after this resolver returns.
export function resolveRebootRecovery(state, crashPoint, options = {}, recoveryOptions = {}) {
  const resolved = resolveRebootRecoveryPoint(
    state,
    crashPoint,
    options,
    recoveryOptions
  );
  if (!resolved) return null;

  if (options.recoveryRule === "instant_reboot") {
    const landings = getInstantRebootLandings(state, crashPoint, options, recoveryOptions);
    if (!landings) return null;
    const placed = landings.points.flatMap((point) => getRebootChoicesForPoint(point));
    // The lost register: no card, board elements still act (movement.js).
    const choices = recoveryOptions.playLostRegister
      ? recoveryOptions.playLostRegister(placed)
      : placed;
    return {
      ...resolved,
      point: { x: choices[0].x, y: choices[0].y },
      extraReboots: landings.extraReboots,
      choices
    };
  }

  const choices = options.recoveryRule === "home_reboot"
    ? getHomeRebootChoices(options.rebootTokens)
    : getRebootChoicesForPoint(resolved.point);
  if (!choices.length) return null;

  return {
    ...resolved,
    choices
  };
}

export function getRebootTransitionCore(state, crashPoint, options = {}, recoveryOptions = {}) {
  if (options.contextualDeferRebootRecovery) {
    return {
      state: cloneState(state),
      rebootChoices: null,
      rebootRecoverySource: null,
      hazard: 0,
      rebootPenalty: 0,
      crashed: false,
      rebooted: true,
      pendingReboot: {
        state: cloneState(state),
        crashPoint: crashPoint ? { x: crashPoint.x, y: crashPoint.y } : null,
        offBoard: Boolean(recoveryOptions.offBoard)
      }
    };
  }

  const recovery = resolveRebootRecovery(
    state,
    crashPoint,
    options,
    recoveryOptions
  );
  if (!recovery) return null;
  // Mines a robot has set off stay used after a reboot.
  const minesUsed = state.minesUsed || 0;
  return {
    state: {
      x: recovery.point.x,
      y: recovery.point.y,
      facing: state.facing,
      ...(minesUsed ? { minesUsed } : {})
    },
    rebootChoices: minesUsed && recovery.choices
      ? recovery.choices.map((choice) => ({ ...choice, minesUsed }))
      : recovery.choices,
    rebootRecoverySource: recovery.source,
    hazard: getRebootDamagePenalty(options) * (1 + (recovery.extraReboots || 0)),
    rebootPenalty: getRebootRoutePenalty(null, options) +
      (recovery.extraReboots || 0) * REGISTER_TEMPO_COST,
    crashed: false,
    rebooted: true
  };
}

export function getHomeRebootTokensForStart(start, rebootTokens = []) {
  const startKeyValue = tileKey(start.x, start.y);
  return rebootTokens.filter((token) => (token.startKeys || []).includes(startKeyValue));
}

// Route caches are shared between starts unless the recovery rule makes a
// search depend on the start. Under Home Reboot it depends only on the start's
// home token set (one token per dock, used by every start on that dock), so
// starts with the same tokens share their cached legs.
export function getRecoveryCacheNamespace(options = {}, start = null) {
  if (options.recoveryRule !== "home_reboot") return "shared";
  const tokens = start ? getHomeRebootTokensForStart(start, options.rebootTokens) : [];
  return tokens.length
    ? `home:${tokens.map((token) => `${token.x},${token.y}`).join(";")}`
    : "home:none";
}

export function getRebootDamagePenalty(options = {}) {
  const basePenalty = options.moreDeadlyGame ? MORE_DEADLY_REBOOT_DAMAGE_PENALTY : REBOOT_DAMAGE_PENALTY;
  return Number((basePenalty * getDamageDeckPressureMultipliers(options).reboot).toFixed(2));
}

export function getRegisterPosition(actionCount) {
  return ((Math.max(1, actionCount) - 1) % REGISTER_COUNT) + 1;
}

// v48z reboot chronology invariant: `absoluteActions` is the elapsed register
// clock, not merely the number of route cards that physically executed. A reboot
// action occurs in its real register, then ends that five-register program and
// advances the clock to the next turn boundary. `route.actions`/`localActions`
// continue to count only cards that actually execute, so the skipped registers
// are priced once by the explicit reboot lost-register penalty instead of being
// fabricated as extra WAIT/actions.
export function getRebootLostRegisters(actionCount) {
  return REGISTER_COUNT - getRegisterPosition(actionCount);
}

export function getRebootEndedAbsoluteActions(actionCount, transition = null) {
  const executed = Math.max(0, Math.floor(Number(actionCount) || 0));
  if (executed <= 0) return 0;
  return executed + getRebootLostRegistersForTransition(transition, executed);
}

export function getTransitionAbsoluteAction(transition, fallbackAbsoluteAction) {
  const explicit = Number(transition?.absoluteAction);
  return Number.isFinite(explicit) && explicit > 0
    ? Math.floor(explicit)
    : Math.max(1, Math.floor(Number(fallbackAbsoluteAction) || 1));
}

export function getElapsedAbsoluteActionsAfterTransitions(
  transitions = [],
  absoluteStartAction = 0,
  count = null
) {
  const safeTransitions = Array.isArray(transitions) ? transitions : [];
  const limit = count === null
    ? safeTransitions.length
    : Math.max(0, Math.min(safeTransitions.length, Math.floor(Number(count) || 0)));
  let elapsed = Math.max(0, Math.floor(Number(absoluteStartAction) || 0));
  for (let index = 0; index < limit; index += 1) {
    const transition = safeTransitions[index];
    const executed = getTransitionAbsoluteAction(transition, elapsed + 1);
    elapsed = transition?.rebooted
      ? getRebootEndedAbsoluteActions(executed, transition)
      : executed;
  }
  return elapsed;
}


// Indexes of the actions after which a reboot ends the turn. Instant Reboots
// do not end it; they ride along as `instantReboots` (index -> transition) so
// card scoring can still skip their lost register.
export function getTurnEndAfterActionIndexes(transitions = []) {
  const out = new Set();
  out.instantReboots = null;
  (Array.isArray(transitions) ? transitions : []).forEach((transition, index) => {
    if (rebootEndsTurn(transition)) out.add(index);
    else if (transition?.rebooted) {
      out.instantReboots ??= new Map();
      out.instantReboots.set(index, transition);
    }
  });
  return out;
}

// Instant Reboot, as a risk (an unplanned reboot): the lost register (0.8 on
// average: none in register 5) plus half of the registers after it, whose cards
// were programmed for another square (1.2 on average; half saved by the free
// choice of square and facing) = 1.4. A reboot on the route itself is planned:
// its exact cost is the one lost register (getRebootRoutePenalty(actionCount)).
const INSTANT_REBOOT_AVERAGE_LOST_REGISTERS = (
  (REGISTER_COUNT - 1) / REGISTER_COUNT +
  0.5 * ([1, 2, 3, 4, 5].reduce((sum, position) => sum + Math.max(0, REGISTER_COUNT - position - 1), 0) / REGISTER_COUNT)
);

export function getRebootRoutePenalty(actionCount = null, options = null) {
  const instant = options?.recoveryRule === "instant_reboot";
  const lostRegisters = Number.isFinite(actionCount)
    ? (instant ? (getRegisterPosition(actionCount) < REGISTER_COUNT ? 1 : 0) : getRebootLostRegisters(actionCount))
    : (instant ? INSTANT_REBOOT_AVERAGE_LOST_REGISTERS : REBOOT_AVERAGE_LOST_REGISTERS);

  // Search and replay price only the concrete skipped-register tempo here.
  // Direct reboot damage remains separate hazard/damage guidance and final mental
  // disruption belongs to completed-route mental RE.
  return Number((lostRegisters * REGISTER_TEMPO_COST).toFixed(2));
}
