// Robo Rally Course Randomizer - what rule variants do to the prices upgrade card values rest on
//
// Writes scripts/data/upgrade-variant-prices.json, read by
// scripts/build-energy-value-table.mjs (passed to the app in
// src/analysis/upgrade-card-data.js). Rerun after damage model changes, then
// rebuild the Energy table.
//
// The saved golden routes (golden-output/baseline; no route search) are scored
// by the app's RE ledger with every damage and deck variant off (standard), then
// with one variant on. Damage cost = damage economy + card-table cost of damage
// cards in hand; with the other robots' lasers (traffic context) and without
// (board only). Ratios of the summed cost to standard:
//   taken = route damage cost (cards that ease damage taken),
//   laserHit = the robot-laser part (cards whose main-laser hits deal damage),
//   damage = one damage card dealt outside the main laser (the robot-laser
//            ratio, except for the main-laser rules Set to Kill / Set to Stun).
// Permanent Shutdown acts only with Critical SPAM (its requirement); its entry is
// the ratio over Critical SPAM alone. Reboot prices are not here: the app takes
// them from the model's reboot penalty (reboot-recovery.js).
//
// Held at 1 until the damage model review (ROADMAP queue step 5, user
// 2026-12-10): Less Spammy Game (the model plays nearly every SPAM, so the rule
// never applies), Factory Rejects (damage should cost more with a smaller hand;
// the hand-size factors of the hand cards still apply), Less Foreshadowing and
// Classic Shared Deck (their deck cost should price unpredictable hands).
// Flaming Oil is ignored (oil is rare; user 2026-12-10).
//
// Run: node scripts/build-upgrade-variant-prices.mjs           (6 workers, about a minute)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const BASELINE = join(ROOT, "golden-output", "baseline");
const OUT = join(HERE, "data", "upgrade-variant-prices.json");
const WORKERS = 6;

const FLAGS = ["moreDeadlyGame", "lessSpammyGame", "criticalSpam", "criticalHaywire", "permanentShutdown", "setToKill",
  "setToStun", "factoryRejects", "lessForeshadowing", "classicSharedDeck", "repairStations", "cuttingFloor", "flamingOil", "driftDeck", "blankSpam"];
const VARIANTS = {
  standard: {},
  ...Object.fromEntries(FLAGS.filter((flag) => flag !== "permanentShutdown").map((flag) => [flag, { [flag]: true }])),
  permanentShutdown: { permanentShutdown: true, criticalSpam: true }
};
const HELD = ["lessSpammyGame", "factoryRejects", "lessForeshadowing", "classicSharedDeck", "flamingOil"];
const MAIN_LASER_ONLY = ["setToKill", "setToStun"];

async function worker(shard, shards) {
  const write = (line) => process.stdout.write(`${line}\n`);
  console.log = console.warn = console.info = console.debug = () => {};
  const hooks = await import(join(ROOT, "src/generation/calibration-hooks.js"));
  const { summarizeRegisterEquivalentLedger } = await import(join(ROOT, "src/analysis/route-evaluation.js"));
  const replay = await import(join(ROOT, "src/generation/dev-replay.js"));
  const assets = await hooks.loadCalibrationAssets();
  const cost = (ledger) => (Number(ledger?.rawDamageEconomyRE) || 0) + (Number(ledger?.damageCardSupplyRE) || 0);
  const files = readdirSync(BASELINE).filter((file) => file.endsWith(".json")).sort()
    .filter((_, index) => index % shards === shard);
  for (const file of files) {
    const raw = JSON.parse(readFileSync(join(BASELINE, file), "utf8")).raw;
    let scenario;
    try { scenario = await hooks.hydrateScenarioForTesting(assets, raw); } catch { continue; }
    if (!scenario || scenario.lighterGame) continue;
    const base = {
      ...replay.getDamageFoundationScenarioOptions(scenario),
      ...Object.fromEntries(FLAGS.map((flag) => [flag, false]))
    };
    for (const start of scenario.sequence?.firstLeg?.starts ?? []) {
      const route = start.fullCourseRoute;
      if (!route?.transitions?.length) continue;
      const traffic = replay.getDamageFoundationTrafficContext(scenario, start.index);
      const row = {};
      for (const [name, flags] of Object.entries(VARIANTS)) {
        const options = { ...base, ...flags };
        // Damage summaries are cached per route object: a fresh copy each time.
        const taken = cost(summarizeRegisterEquivalentLedger(scenario.goalTileMap, structuredClone(route), options, traffic));
        const board = cost(summarizeRegisterEquivalentLedger(scenario.goalTileMap, structuredClone(route), options, null));
        row[name] = [taken, board];
      }
      write(JSON.stringify(row));
    }
  }
}

if (process.argv[2] === "--worker") {
  await worker(Number(process.argv[3]), Number(process.argv[4]));
  process.exit(0);
}

const outputs = await Promise.all(Array.from({ length: WORKERS }, (_, shard) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--worker", String(shard), String(WORKERS)], {
    stdio: ["ignore", "pipe", "inherit"]
  });
  let text = "";
  child.stdout.on("data", (chunk) => { text += chunk; });
  child.on("close", (code) => (code === 0 ? resolve(text) : reject(new Error(`worker ${shard} exited ${code}`))));
})));
const rows = outputs.join("").trim().split("\n").filter(Boolean).map(JSON.parse);
if (!rows.length) throw new Error("no golden routes scored (golden-output/baseline missing?)");

const sum = (name, part) => rows.reduce((total, row) => total + row[name][part], 0);
const standard = { taken: sum("standard", 0), board: sum("standard", 1) };
const round = (value) => Number(value.toFixed(3));
const variants = {};
for (const name of Object.keys(VARIANTS)) {
  if (name === "standard") continue;
  const taken = sum(name, 0);
  const board = sum(name, 1);
  let ratios = {
    taken: taken / standard.taken,
    laserHit: (taken - board) / (standard.taken - standard.board)
  };
  ratios.damage = MAIN_LASER_ONLY.includes(name) ? 1 : ratios.laserHit;
  if (name === "permanentShutdown") {
    // Over Critical SPAM alone (it only acts with Critical SPAM).
    const critical = { taken: sum("criticalSpam", 0), board: sum("criticalSpam", 1) };
    ratios = {
      taken: taken / critical.taken,
      laserHit: (taken - board) / (critical.taken - critical.board)
    };
    ratios.damage = ratios.laserHit;
  }
  const measured = Object.fromEntries(Object.entries(ratios).map(([key, value]) => [key, round(value)]));
  variants[name] = HELD.includes(name)
    ? { taken: 1, laserHit: 1, damage: 1, held: true, measured }
    : { ...measured, held: false };
}

writeFileSync(OUT, `${JSON.stringify({
  note: "Written by scripts/build-upgrade-variant-prices.mjs; do not edit by hand. Ratios of damage prices to the standard rules (held: kept at 1 until the damage model review).",
  routes: rows.length,
  standardPerRoute: {
    taken: round(standard.taken / rows.length),
    board: round(standard.board / rows.length),
    laserHit: round((standard.taken - standard.board) / rows.length)
  },
  variants
}, null, 1)}\n`);
process.stderr.write(`${rows.length} routes; wrote ${OUT}\n`);
for (const [name, entry] of Object.entries(variants)) {
  process.stderr.write(`${name.padEnd(18)} taken ${entry.taken} laserHit ${entry.laserHit} damage ${entry.damage}${entry.held ? ` (held; measured ${JSON.stringify(entry.measured)})` : ""}\n`);
}
