// Robo Rally Course Randomizer - which Energy value table a game uses
//
// The upgrade rules change the upgrade game itself, so a rule that changes it
// gets its own simulated table (scripts/build-energy-value-table.mjs
// --rule=<id>, same exports). The tables are indexed by Energy received so
// far, so a rule's worth follows the course's income on its own: richer starts
// (Extra starting Energy, Subsidized Starts), batteries and pit stops land in
// richer cells.
//
// Stock Bots (one-use upgrade cards only) has its own table: Energy buys much
// more there. Extra Upgrade Slot uses the standard table: its fourth permanent
// slot was measured worth within +-0.1 RE per race at every income tried (start
// 3-9 Energy, 7-12 turns, an extra card every turn or second turn), because a
// player installs at most one card a turn and a weak fourth permanent takes the
// place of a temporary or a better replacement (study 2026-12-14,
// calibration-output/studies/2026-12-14-upgrade-rules/).
import * as standardModule from "./energy-value-table.js";
import * as stockBotsModule from "./energy-value-table-stock-bots.js";

// Plain objects built once: this runs on every Energy valuation in route search,
// where reading through a module namespace object cost about 2% of generation.
const toPlain = (module) => Object.freeze({ ...module });
const STANDARD_TABLES = toPlain(standardModule);
const STOCK_BOTS_TABLES = toPlain(stockBotsModule);

export function getEnergyValueTables(options) {
  return options?.stockBots ? STOCK_BOTS_TABLES : STANDARD_TABLES;
}
