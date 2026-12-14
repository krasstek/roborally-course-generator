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
import * as standardTables from "./energy-value-table.js";
import * as stockBotsTables from "./energy-value-table-stock-bots.js";

export function getEnergyValueTables(options = {}) {
  return options?.stockBots ? stockBotsTables : standardTables;
}
