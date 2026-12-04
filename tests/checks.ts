/// <reference types="node" />
// Checks for what must never break, one file per domain in checks/: .hlx files opening
// across versions and never trusted, table edits keeping every value where it belongs,
// graphs drawing each setting and following renamed columns, drawings, selected points,
// exports, analyses on the data asked, Undo, the app's menus and recents, axes, figures.
// `npm test` runs them.
import { checks } from "./checks/shared";
import "./checks/files";
import "./checks/tables";
import "./checks/drawings";
import "./checks/graphs";
import "./checks/points";
import "./checks/export";
import "./checks/analyses";
import "./checks/app";
import "./checks/axes";
import "./checks/figures";

let failed = 0;
for (const [name, fn] of checks) {
  try {
    await fn();
  } catch (err) {
    failed++;
    console.log(`✗ ${name}\n  ${err instanceof Error ? err.message.split("\n").join("\n  ") : err}`);
  }
}
console.log(failed ? `${failed} of ${checks.length} checks failed.` : `All ${checks.length} checks pass.`);
process.exitCode = failed ? 1 : 0;
