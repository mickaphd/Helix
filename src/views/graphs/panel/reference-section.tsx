// The Format panel's Reference lines section, on a graph with a value axis.
import * as React from "react";
import { AlignCenterVerticalIcon, CaretRightIcon } from "@phosphor-icons/react";
import { Button, Select, cn } from "../../../ui/controls";
import { num, titleCase } from "../../../lib/format";
import { Hint, Row, Section } from "../../../components/inspector";
import {
  GRAPH_LIMITS,
  MAX_REF_LINES,
  REF_BAND_FILL,
  REF_LABEL_PLACES,
  REF_LINE_WIDTH,
  SAME_AS_FILL,
  type GraphPalette,
  type ProjectNode,
  type RefLine,
} from "../../../store/types";
import { readRefLine, refSources, typedRefLine } from "../plot/ref-source";
import { INK } from "../plot/paint";
import {
  Choice,
  ColorRow,
  DashRow,
  ERROR_ITEMS,
  LineIcon,
  NumRow,
  PercentRow,
  SET_IN,
  TextRow,
  ThicknessRow,
} from "./panel-controls";

const sourceKey = ({ table, set }: { table: string; set: string }) => `${table}\n${set}`;

/** A line's name in the list: its text, else the data set it comes from, else where it is. */
const nameOf = (l: RefLine) => l.label || l.from?.set || `At ${num(l.value)}`;

/** The Reference lines section: each line across the plot on a row of its own, which a click
 *  opens, one at a time (\`open\`: its place): where it is (on the value axis, \`axis\`: typed, or
 *  a data set's mean), its text, dashes, thickness and color (none: the axes'), and the band
 *  around it; added at \`at\`, opened at once. */
export function ReferenceSection({
  lines,
  axis,
  at,
  nodes,
  tableId,
  palette,
  open,
  setOpen,
  onChange,
  ...fold
}: {
  lines: RefLine[];
  axis: "X" | "Y";
  at: number;
  nodes: Record<string, ProjectNode>;
  tableId: string | null;
  palette: GraphPalette;
  open: number | null;
  setOpen: (i: number | null) => void;
  onChange: (lines: RefLine[]) => void;
  collapsed: boolean;
  onToggle: (all: boolean) => void;
}) {
  const change = (i: number, line: Partial<RefLine>) =>
    onChange(lines.map((l, k) => (k === i ? { ...l, ...line } : l)));
  const sources = lines.length ? refSources(nodes, tableId) : [];
  // Taken from a data set, a line gets its name and its SD; typed again, it stays where it was.
  const cameFrom = (l: RefLine, source?: { table: string; set: string }): Partial<RefLine> => {
    if (!source) return typedRefLine(l, nodes);
    const line: RefLine = { ...l, from: { table: source.table, set: source.set }, band: l.from ? l.band : "sd" };
    const label = !l.label || l.label === l.from?.set ? source.set : l.label;
    return { ...line, value: readRefLine(line, nodes)!.value, error: undefined, label };
  };
  const add = () => {
    onChange([...lines, { value: at, dash: "dash", width: 1 }]);
    setOpen(lines.length);
  };
  return (
    <Section
      title={lines.length ? `Reference lines (${lines.length})` : "Reference lines"}
      icon={<AlignCenterVerticalIcon />}
      {...fold}
    >
      {lines.map((l, i) => {
        const drawn = readRefLine(l, nodes);
        const row = (
          <button
            type="button"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)}
            className="flex h-6 w-full min-w-0 items-center gap-1.5 text-left text-regular"
          >
            <CaretRightIcon
              className={cn("size-3.5 shrink-0 text-secondary transition-transform", open === i && "rotate-90")}
            />
            <span className="min-w-0 flex-1 truncate">{nameOf(l)}</span>
            <span className="flex size-6 items-center justify-center">
              <LineIcon dash={l.dash} color={l.color ?? INK} />
            </span>
          </button>
        );
        if (open !== i) return <React.Fragment key={i}>{row}</React.Fragment>;
        return (
          <div key={i} className="flex flex-col gap-1.5">
            {row}
            <div className={SET_IN}>
              <Row label="From" help="A value typed, or the mean of a data set, which the line then follows.">
                <Select
                  value={l.from ? sourceKey(l.from) : "typed"}
                  onChange={(key) =>
                    change(
                      i,
                      cameFrom(
                        l,
                        sources.find((s) => sourceKey(s) === key),
                      ),
                    )
                  }
                  options={[
                    { value: "typed", label: "Typed Value" },
                    ...sources.map((s) => ({ value: sourceKey(s), label: s.set, group: s.tableName })),
                    ...(l.from && !drawn ? [{ value: sourceKey(l.from), label: l.from.set }] : []),
                  ]}
                />
              </Row>
              {l.from && !drawn && <Hint>“{l.from.set}” holds no values any more: not drawn.</Hint>}
              {!l.from && (
                <NumRow
                  label={`At ${axis}`}
                  value={l.value}
                  required
                  onChange={(value) => value !== undefined && change(i, { value })}
                />
              )}
              <TextRow
                label="Text"
                value={l.label ?? ""}
                onChange={(label) => change(i, { label: label || undefined })}
              />
              {l.label && (
                <Row label="Text place" help="Where the line's text sits along it.">
                  <Select
                    value={l.labelPlace ?? "top-right"}
                    onChange={(labelPlace) => change(i, { labelPlace })}
                    options={REF_LABEL_PLACES.map((p) => ({ value: p, label: titleCase(p.replace("-", " ")) }))}
                  />
                </Row>
              )}
              <DashRow value={l.dash} onChange={(dash) => change(i, { dash })} />
              <ThicknessRow
                label="Thickness"
                value={l.width}
                limits={REF_LINE_WIDTH}
                onChange={(width) => change(i, { width })}
              />
              <ColorRow
                label="Color"
                palette={palette}
                color={l.color}
                same="Same as Axes"
                onChange={(color) => change(i, { color: color === SAME_AS_FILL ? undefined : color })}
              />
              {l.from ? (
                <Choice
                  label="Band"
                  help="SD shows where the group's values lie; SEM and 95% CI, how precisely its mean is known."
                  value={l.band ?? "none"}
                  onChange={(band) => change(i, { band: band === "none" ? undefined : band })}
                  items={ERROR_ITEMS}
                />
              ) : (
                <NumRow
                  label="Band (±)"
                  help="How far the band goes on each side of the line: an SD or a SEM, for instance."
                  value={l.error}
                  empty="None"
                  onChange={(error) => change(i, { error: error && Math.abs(error) })}
                />
              )}
              {l.from && l.band && drawn && !drawn.error && (
                <Hint>“{l.from.set}” has no spread to show (one value, or all the same): no band.</Hint>
              )}
              {!!drawn?.error && (
                <>
                  <PercentRow
                    label="Band fill"
                    value={l.bandFill ?? REF_BAND_FILL}
                    limits={GRAPH_LIMITS.bandFill}
                    onChange={(bandFill) => change(i, { bandFill })}
                  />
                  <ColorRow
                    label="Band color"
                    palette={palette}
                    color={l.bandColor}
                    same="Same as Line"
                    onChange={(color) => change(i, { bandColor: color === SAME_AS_FILL ? undefined : color })}
                  />
                </>
              )}
              <Button
                onClick={() => {
                  onChange(lines.filter((_, k) => k !== i));
                  setOpen(null);
                }}
              >
                Remove Line
              </Button>
            </div>
          </div>
        );
      })}
      {lines.length < MAX_REF_LINES && <Button onClick={add}>Add Reference Line</Button>}
    </Section>
  );
}
