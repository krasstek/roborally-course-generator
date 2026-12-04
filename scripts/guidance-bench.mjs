#!/usr/bin/env node
// Construction-guidance benchmark: runs a fixed grid of targeted requests through
// the production Generate path and records, per run, the attempts used, the time,
// and whether the course landed in the requested bands. Point --repo at another
// checkout (e.g. a git worktree of main) to compare two versions on the same grid.
//
//   node scripts/guidance-bench.mjs --repo <dir> --out <file.jsonl> [--seeds 3] [--shard 0/4] [--difficulty easy,hard] [--force sandwichedDock] [--pick next]
//
// --pick next: each case asks for its band and the next one up ("moderate,hard";
// the top band pairs with the one below); a hit is a course in either.
//
// One JSON line per run. Summarize with --summarize <file.jsonl> [...].

import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";

const args = process.argv.slice(2);
const option = (name, fallback = null) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};

const DIFFICULTIES = ["easy", "moderate", "hard", "brutal"];
const LENGTHS = ["short", "moderate", "long"];
const ALL_SETS = [
  "roborally", "rr-dice", "30th-anniversary", "master-builder",
  "thrills-and-spills", "chaos-and-carnage", "wet-and-wild", "contamination", "turn-and-burn", "rr-2016"
];
const SETUPS = [
  { name: "core-4p", playerCount: 4, sets: ["roborally"], variants: "default" },
  { name: "all-6p-variants", playerCount: 6, sets: ALL_SETS, variants: "all-allowed" }
];

function buildCases() {
  const cases = [];
  for (const setup of SETUPS) {
    for (const difficulty of DIFFICULTIES.filter((value) => !option("difficulty") || option("difficulty").split(",").includes(value))) {
      for (const length of LENGTHS) cases.push({ ...setup, difficulty, length, name: `${setup.name}-${difficulty}-${length}` });
    }
  }
  return cases;
}

function hash32(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

async function run() {
  const repo = resolve(option("repo", "."));
  const out = option("out");
  if (!out) throw new Error("--out is required");
  const seeds = Number(option("seeds", 3));
  const [shard, shards] = String(option("shard", "0/1")).split("/").map(Number);
  const hooks = await import(join(repo, "src/generation/calibration-hooks.js"));
  const { VARIANT_DEFINITIONS } = await import(join(repo, "variants.js"));
  const { getDifficultyThresholds, getProductionLengthThresholds } = await import(join(repo, "src/generation/targets.js"));
  const assets = await hooks.loadCalibrationAssets();
  const inBand = (value, thresholds, band) => String(band).split(",").some((entry) => {
    const [low, high] = thresholds[entry];
    return Number.isFinite(value) && value >= low && value < high;
  });
  const pickNext = option("pick") === "next";
  const withNext = (band, order) => {
    const index = order.indexOf(band);
    return index < order.length - 1 ? `${band},${order[index + 1]}` : `${order[index - 1]},${band}`;
  };

  const runs = buildCases().flatMap((testCase) => Array.from({ length: seeds }, (_, index) => ({ testCase, seed: hash32(`${testCase.name}#${index}`) })));
  const quiet = { log: console.log, warn: console.warn, debug: console.debug, info: console.info };
  for (let index = shard; index < runs.length; index += shards) {
    const { testCase, seed } = runs[index];
    const defaults = Object.fromEntries(VARIANT_DEFINITIONS.map((variant) => [variant.id, variant.defaultState]));
    const preferences = {
      playerCount: testCase.playerCount,
      difficulty: pickNext ? withNext(testCase.difficulty, DIFFICULTIES) : testCase.difficulty,
      length: pickNext ? withNext(testCase.length, LENGTHS) : testCase.length,
      startBalance: "standard",
      generationMode: "fast",
      boardSpread: "random",
      overlayMode: "yes",
      actFastMode: null,
      selectedExpansions: Object.fromEntries(ALL_SETS.map((id) => [id, testCase.sets.includes(id)])),
      allowedVariantRules: testCase.variants === "all-allowed"
        ? Object.fromEntries(VARIANT_DEFINITIONS.map((variant) => [variant.id, "allowed"]))
        : defaults
    };
    // --force a,b: those variants at Must in every case (e.g. sandwichedDock).
    for (const variantId of String(option("force", "")).split(",").filter(Boolean)) {
      preferences.allowedVariantRules = { ...preferences.allowedVariantRules, [variantId]: "forced" };
    }
    console.log = console.warn = console.debug = console.info = () => {};
    const startedAt = performance.now();
    let generation = null;
    let error = null;
    try {
      generation = await hooks.generateScenarioForTesting(assets, preferences, { seed });
    } catch (caught) {
      error = caught?.message ?? String(caught);
    }
    Object.assign(console, quiet);
    const scenario = generation?.scenario ?? null;
    const metrics = scenario?.metrics ?? {};
    const record = {
      case: testCase.name,
      seed,
      ms: Math.round(performance.now() - startedAt),
      attempts: generation?.attemptsUsed ?? scenario?.attempts ?? null,
      termination: generation?.terminationReason ?? null,
      ok: Boolean(scenario),
      acceptable: Boolean(metrics.acceptable),
      difficulty: metrics.difficultyTurnRE ?? null,
      length: metrics.lengthWallClockTurnIndex ?? null,
      difficultyHit: inBand(metrics.difficultyTurnRE, getDifficultyThresholds(), preferences.difficulty),
      lengthHit: inBand(metrics.lengthWallClockTurnIndex, getProductionLengthThresholds(), preferences.length),
      // Single-band hits too, so --pick next runs compare with plain runs.
      singleDifficultyHit: inBand(metrics.difficultyTurnRE, getDifficultyThresholds(), testCase.difficulty),
      singleLengthHit: inBand(metrics.lengthWallClockTurnIndex, getProductionLengthThresholds(), testCase.length),
      drawn: scenario?.effectiveTargetPreferences ?? null,
      variants: scenario ? VARIANT_DEFINITIONS.map((variant) => variant.id).filter((id) => scenario[id] === true) : [],
      acceptableFound: scenario?.generationDiagnostics?.acceptableCandidatesFound ?? null,
      candidates: (scenario?.generationDiagnostics?.attempts ?? generation?.generationDiagnostics?.attempts ?? [])
        .filter((entry) => Number.isFinite(entry.difficultyTurnRE))
        .map((entry) => ({
          difficultyHit: inBand(entry.difficultyTurnRE, getDifficultyThresholds(), preferences.difficulty),
          lengthHit: inBand(entry.lengthWallClockTurnIndex, getProductionLengthThresholds(), preferences.length)
        })),
      rejections: (scenario?.generationDiagnostics?.rejectionEvents ?? generation?.generationDiagnostics?.rejectionEvents ?? [])
        .reduce((counts, event) => ({ ...counts, [event.category ?? "other"]: (counts[event.category ?? "other"] ?? 0) + 1 }), {}),
      // Offered starts: how many, and the gap between the best and worst
      // effective RE among them (start balance).
      starts: (() => {
        const usable = new Set((metrics.usableStarts ?? []).map((entry) => (typeof entry === "object" ? entry.index : entry)));
        const values = (scenario?.sequence?.firstLeg?.starts ?? [])
          .filter((entry) => usable.has(entry.index))
          .map((entry) => Number(entry.normalFairnessEffectiveRE))
          .filter(Number.isFinite);
        return values.length
          ? { offered: values.length, spreadRE: Number((Math.max(...values) - Math.min(...values)).toFixed(2)) }
          : null;
      })(),
      // Route search 2: the quality pass on the returned course (time, acceptable
      // and difficulty/length before and after).
      qualityPasses: scenario?.generationDiagnostics?.qualityPasses ?? generation?.generationDiagnostics?.qualityPasses ?? null,
      // Trim rescues: tried, kept (acceptable), and their time.
      trims: (() => {
        const trims = (scenario?.generationDiagnostics?.finalEvaluations ?? generation?.generationDiagnostics?.finalEvaluations ?? [])
          .filter((entry) => entry.trimmedLastCheckpoint);
        return {
          tried: trims.length,
          kept: trims.filter((entry) => entry.acceptable).length,
          ms: Math.round(trims.reduce((sum, entry) => sum + (Number(entry.elapsedMs) || 0), 0))
        };
      })(),
      // Route-search work by stage and kind (speed study 2026-12-04).
      routeSearchMs: Math.round(Number(scenario?.generationDiagnostics?.routeSearchMs ?? generation?.generationDiagnostics?.routeSearchMs) || 0),
      searchByPhase: scenario?.generationDiagnostics?.routeSearchPhaseTotals ?? generation?.generationDiagnostics?.routeSearchPhaseTotals ?? null,
      error
    };
    appendFileSync(out, `${JSON.stringify(record)}\n`);
    console.log(`${index + 1}/${runs.length} ${testCase.name} ${record.ms} ms, ${record.attempts} attempts, ${record.difficultyHit && record.lengthHit ? "hit" : "miss"}`);
  }
}

function summarize(files) {
  for (const file of files) {
    const rows = readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
    const median = (values) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? NaN; };
    const line = (label, subset) => {
      const both = subset.filter((row) => row.difficultyHit && row.lengthHit).length;
      console.log(`${label.padEnd(18)} n ${String(subset.length).padStart(3)} | time mean ${(mean(subset.map((row) => row.ms)) / 1000).toFixed(1)} s, median ${(median(subset.map((row) => row.ms)) / 1000).toFixed(1)} s | attempts mean ${mean(subset.map((row) => row.attempts ?? 0)).toFixed(1)} | both bands ${(100 * both / Math.max(1, subset.length)).toFixed(0)}% (difficulty ${(100 * subset.filter((row) => row.difficultyHit).length / Math.max(1, subset.length)).toFixed(0)}%, length ${(100 * subset.filter((row) => row.lengthHit).length / Math.max(1, subset.length)).toFixed(0)}%) | no course ${subset.filter((row) => !row.ok).length}`);
    };
    const candidates = (subset) => subset.flatMap((row) => row.candidates ?? []);
    const candidateLine = (label, subset) => {
      const list = candidates(subset);
      if (!list.length) return;
      const pct = (filter) => (100 * list.filter(filter).length / list.length).toFixed(0);
      console.log(`${"".padEnd(18)} analysed candidates ${list.length}: both bands ${pct((c) => c.difficultyHit && c.lengthHit)}% (difficulty ${pct((c) => c.difficultyHit)}%, length ${pct((c) => c.lengthHit)}%)`);
    };
    console.log(`\n${file}`);
    line("all", rows);
    candidateLine("all", rows);
    for (const setup of SETUPS) line(setup.name, rows.filter((row) => row.case.startsWith(setup.name)));
    for (const difficulty of DIFFICULTIES) line(difficulty, rows.filter((row) => row.case.includes(`-${difficulty}-`)));
  }
}

if (args.includes("--summarize")) {
  summarize(args.filter((arg) => arg.endsWith(".jsonl")));
} else {
  run().catch((error) => {
    console.error(error?.stack ?? error);
    process.exitCode = 1;
  });
}
