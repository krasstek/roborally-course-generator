// Robo Rally Course Randomizer - analysis telemetry
export function analysisTelemetryNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export const ANALYSIS_TELEMETRY_MAX_SEARCHES = 5000;
export const ANALYSIS_TELEMETRY = {
  routeSearches: [],
  // Running total of expansions over every completed route search. Unlike the
  // routeSearches log it is never capped, and reading it is cheap.
  completedRouteExpansions: 0,
  cooperativeIteratorSlices: 0,
  cooperativeIteratorWorkMs: 0,
  cooperativeBrowserYields: 0,
  cooperativeBrowserPausedMs: 0,
  cooperativeRouteSearchBrowserYields: 0,
  cooperativeMaxIteratorSliceMs: 0,
  cooperativeMaxIteratorSlicePhase: "none",
  cooperativeMaxIteratorSliceSearchKind: null
};

export function getCompletedRouteExpansions() {
  return ANALYSIS_TELEMETRY.completedRouteExpansions;
}

// Route-search work by generation stage (screening, preflight, final, quality,
// trim, unused-board) and search kind, never capped like the routeSearches log
// (speed study 2026-12-04). Exhaustive searches are also split by leg length
// (walking squares between start and goal, Manhattan).
let routeSearchPhase = "screening";
export const ROUTE_SEARCH_PHASE_TOTALS = {};

export function setRouteSearchPhase(phase) {
  const previous = routeSearchPhase;
  routeSearchPhase = phase;
  return previous;
}

export function resetRouteSearchPhaseTotals() {
  routeSearchPhase = "screening";
  for (const key of Object.keys(ROUTE_SEARCH_PHASE_TOTALS)) delete ROUTE_SEARCH_PHASE_TOTALS[key];
}

function legLengthBand(start, goal) {
  if (!start || !goal || !Number.isFinite(start.x) || !Number.isFinite(goal.x)) return "unknown";
  const squares = Math.abs(start.x - goal.x) + Math.abs(start.y - goal.y);
  return squares < 12 ? "under12" : squares < 18 ? "12to17" : squares < 25 ? "18to24" : "25plus";
}

function addPhaseTotals(kind, entry) {
  const phase = (ROUTE_SEARCH_PHASE_TOTALS[routeSearchPhase] ??= {});
  const bucket = (phase[kind] ??= { searches: 0, expansions: 0, durationMs: 0, capped: 0, exhaustive: 0, exhaustiveMs: 0 });
  bucket.searches += 1;
  bucket.expansions += entry.expansions;
  bucket.durationMs += entry.durationMs;
  if (entry.hitExpansionCap) bucket.capped += 1;
  if (entry.resumedExhaustive || /-exhaustive$/.test(kind)) {
    bucket.exhaustive += 1;
    bucket.exhaustiveMs += entry.durationMs;
    // An exhaustive search started from scratch (not resumed from a bounded
    // one): the fallback after a resumed search found nothing.
    if (!entry.resumedExhaustive) {
      bucket.freshExhaustive = (bucket.freshExhaustive ?? 0) + 1;
      bucket.freshExhaustiveMs = (bucket.freshExhaustiveMs ?? 0) + entry.durationMs;
      if (!entry.completedRoutes) bucket.freshExhaustiveEmpty = (bucket.freshExhaustiveEmpty ?? 0) + 1;
    }
    // Size of the exhaustive search and whether it found a route (cap study).
    const size = entry.expansions;
    const sizeBand = size < 2000 ? "under2k" : size < 4000 ? "2to4k" : size < 6000 ? "4to6k" : size < 10000 ? "6to10k" : size < 20000 ? "10to20k" : "20kplus";
    const bySize = (bucket.exhaustiveBySize ??= {});
    const sizeBucket = (bySize[sizeBand] ??= { searches: 0, found: 0, durationMs: 0 });
    sizeBucket.searches += 1;
    if (entry.completedRoutes > 0) sizeBucket.found += 1;
    sizeBucket.durationMs += entry.durationMs;
    // Expansion at which the first route was found: what a cap would lose.
    const firstGoal = Number(entry.contextualProfile?.firstGoalExpansionTotal) || 0;
    if (entry.completedRoutes > 0 && firstGoal > 0) {
      const firstBand = firstGoal < 2000 ? "under2k" : firstGoal < 4000 ? "2to4k" : firstGoal < 6000 ? "4to6k" : firstGoal < 10000 ? "6to10k" : firstGoal < 20000 ? "10to20k" : "20kplus";
      const byFirst = (bucket.exhaustiveFirstRouteAt ??= {});
      byFirst[firstBand] = (byFirst[firstBand] ?? 0) + 1;
    }
    const band = legLengthBand(entry.start, entry.goal);
    const byLength = (bucket.exhaustiveByLength ??= {});
    const lengthBucket = (byLength[band] ??= { searches: 0, durationMs: 0, expansions: 0 });
    lengthBucket.searches += 1;
    lengthBucket.durationMs += entry.durationMs;
    lengthBucket.expansions += entry.expansions;
  }
}

export function getRouteSearchPhaseTotals() {
  return JSON.parse(JSON.stringify(ROUTE_SEARCH_PHASE_TOTALS));
}

export function recordRouteSearchTelemetry(kind, startedAt, details = {}) {
  ANALYSIS_TELEMETRY.completedRouteExpansions += Number(details.expansions) || 0;
  const entry = {
    kind,
    durationMs: Number((
      Number.isFinite(Number(details.durationMs))
        ? Number(details.durationMs)
        : analysisTelemetryNow() - startedAt
    ).toFixed(2)),
    expansions: details.expansions ?? 0,
    maxExpansions: details.maxExpansions ?? 0,
    completedRoutes: details.completedRoutes ?? 0,
    returnedRoutes: details.returnedRoutes ?? details.completedRoutes ?? 0,
    hitExpansionCap: details.hitExpansionCap !== undefined
      ? Boolean(details.hitExpansionCap)
      : Boolean(
        details.maxExpansions > 0 &&
        (details.expansions ?? 0) >= details.maxExpansions
      ),
    start: details.start ?? null,
    goal: details.goal ?? null,
    legIndex: details.legIndex ?? null,
    actionHorizonStops: details.actionHorizonStops ?? 0,
    maxLocalActionsSeen: details.maxLocalActionsSeen ?? 0,
    hitActionHorizon: Boolean(details.hitActionHorizon || (details.actionHorizonStops ?? 0) > 0),
    zeroRouteHorizonFailure: Boolean(details.zeroRouteHorizonFailure),
    physicalCacheHits: details.physicalCacheHits ?? 0,
    physicalCacheMisses: details.physicalCacheMisses ?? 0,
    physicalTimingTemplate: Boolean(details.physicalTimingTemplate),
    resumedExhaustive: Boolean(details.resumedExhaustive),
    resumeCheckpointExpansions: details.resumeCheckpointExpansions ?? 0,
    resumeBoundedEndExpansions: details.resumeBoundedEndExpansions ?? 0,
    resumeReplayExpansions: details.resumeReplayExpansions ?? 0,
    resumeSavedRootExpansions: details.resumeSavedRootExpansions ?? 0,
    cooperativeSlices: details.cooperativeSlices ?? 0,
    cooperativePausedMs: details.cooperativePausedMs ?? 0,
    cooperativeMaxSliceWorkMs: details.cooperativeMaxSliceWorkMs ?? 0,
    contextualProfile: details.contextualProfile
      ? { ...details.contextualProfile }
      : null
  };

  addPhaseTotals(kind, entry);
  if (ANALYSIS_TELEMETRY.routeSearches.length >= ANALYSIS_TELEMETRY_MAX_SEARCHES) {
    ANALYSIS_TELEMETRY.routeSearches.shift();
  }
  ANALYSIS_TELEMETRY.routeSearches.push(entry);
}
