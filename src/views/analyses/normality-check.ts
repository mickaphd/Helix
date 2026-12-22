// "Not sure? Check with Shapiro-Wilk", offered on every Gaussian? wizard step.
// Runs the real test on the data sets chosen and reports a plain-language
// verdict. Resolves to the answer the wizard should proceed with, or null if
// the test couldn't run.
import { alert } from "../../native";
import { runAnalysis } from "../../stats";
import { residualsNormality } from "../../stats/report/checks";
import { readTable, setColumns } from "../../lib/dataset";
import { isSignificant, pText, reason } from "../../lib/format";
import type { TableData } from "../../store/types";

async function notRun(why: string) {
  await alert("Couldn't Run the Shapiro-Wilk Test", why, "error");
  return null;
}

async function verdict(gaussian: boolean, detail: string) {
  await alert(
    gaussian ? "Consistent with a Normal Distribution" : "Not Consistent with a Normal Distribution",
    detail,
    "info",
  );
  return gaussian;
}

/** `sets`: the data sets the test will run on (all by default). */
export async function checkNormality(data: TableData, sets?: string[]): Promise<boolean | null> {
  const outcome = await runAnalysis("shapiro-wilk", data, sets && { sets });
  if ("error" in outcome) {
    return notRun(outcome.error);
  }
  const rows = outcome.normality ?? [];
  // A data set the test can't take (too few values, or all identical) is said, not judged.
  const tested = rows.flatMap((r) => (r.p == null ? [] : [r.p]));
  const summary = rows
    .map((r) => `${r.group}: ${r.p == null ? "not tested (too few or identical values)" : pText(r.p)}`)
    .join("\n");
  if (!tested.length) {
    return notRun(summary);
  }
  // A departure is a significant P (under 0.05), as everywhere.
  const gaussian = tested.every((p) => !isSignificant(p));
  return verdict(gaussian, `Shapiro-Wilk test\n${summary}`);
}

/** The normality of a two-way ANOVA's residuals (each value less its cell's mean), or of a
 *  matched test's (`matched`: two groups' differences; of more, what is left once each
 *  subject's level is out), as its Checks will test them: whether they are consistent with a
 *  normal distribution, or null if they can't be tested. `sets`: its groups (all by default). */
export async function checkResiduals(
  data: TableData,
  sets: string[] | undefined,
  matched: boolean,
): Promise<boolean | null> {
  const table = readTable(data);
  let p: number | null;
  try {
    p = await residualsNormality(sets ? setColumns(table, sets) : table.numeric, matched);
  } catch (err) {
    // R failing, or not starting.
    return notRun(reason(err));
  }
  if (p == null) {
    return notRun(`The ${matched ? "matched rows" : "residuals"} need 3 values or more that vary.`);
  }
  const gaussian = !isSignificant(p);
  if (matched)
    return verdict(
      gaussian,
      `Shapiro-Wilk test on what the matched rows leave once each subject's own level is taken out: ${pText(p)}.`,
    );
  return verdict(
    gaussian,
    `Shapiro-Wilk test on the residuals (each value less its cell's mean): ${pText(p)}.\n` +
      (gaussian
        ? "The ordinary two-way ANOVA is chosen."
        : "The Scheirer-Ray-Hare test, which doesn't assume it, is chosen. Counts and concentrations " +
          "often become normal on a log scale: Transform or Normalize ▸ log10, then the ordinary ANOVA on that table."),
  );
}
