# The Helix project file (`.hlx`)

A Helix project is one plain-text JSON file (UTF-8). Any program can read or write
it: your data are never locked into Helix.

## Promises

- **Old files always open.** Fields are only ever added in new versions, never
  renamed or removed.
- **Newer files open too.** A version of Helix keeps the fields it doesn't know of an item, its
  data, its graph's settings and its drawings, and writes them back when saving. A choice it
  doesn't know (a newer test, a newer kind of drawing) takes its default or is left out: a file
  written by a newer Helix (its `helix`) says so as it opens, before anything is saved over it.
- **Forgiving reading.** Field names and choices are read whatever their case
  (`tableType`, `TableType`, `"XY"`). A value of the wrong type, or a choice Helix doesn't
  offer (a dash `"zigzag"`), falls back to its default; a number beyond what Helix offers
  is brought back within (a point size of 500 reads as 20). A broken item is left out on
  its own, and Helix says so, as it says how many values it couldn't read. A table is put straight: values beyond its last column are left
  out (and said), exclusions and column widths that point nowhere are dropped, and a grouped
  table's `groups` and `replicates` are those of its columns. A file Helix had to change as
  it read it (repaired, or written by an older Helix) opens as edited, and saving it writes it
  up to date.
- **Nothing about you.** The file holds the project only: no user name or app state. One
  exception: an image placed on a figure is found by its path on your disk (`path`).

## Layout

```json
{
  "app": "helix",
  "helix": "1.1.8",
  "schemaVersion": 1,
  "savedAt": "2026-09-24T12:00:00.000Z",
  "project": {
    "nodes": { "<id>": { … }, … },
    "rootOrder": ["<table or figure id>", …],
    "childOrder": { "<table id>": ["<analysis or graph id>", …] },
    "activeNodeId": "<id>"
  }
}
```

- `app` is always `"helix"`. `helix` (1.1.8 and later) is the version that wrote the file.
  `schemaVersion` is informative. `savedAt` is when it was saved: Helix asks before it saves over
  a file whose `savedAt` or length isn't the one it opened (saved meanwhile from another computer).
- `recovery` is only in the copies Helix keeps of unsaved changes, in its own data folder: the
  path and title of the project copied, and its file's `stamp` (`savedAt` and length). A project you save never has it.
- `nodes` holds every item, keyed by its `id`.
- `rootOrder` lists the data tables and figures in sidebar order; `childOrder` the analyses and
  graphs of each table. Items missing from these lists are shown after the others.
- `activeNodeId` is the item shown when the file opens.

## Items

Every item has `id`, `type` (`"table"`, `"analysis"`, `"graph"` or `"figure"`), `name`, and
`parentId`: `null` for a table or a figure, the table's id for an analysis or a graph. Any item may
have `notes` (Helix 1.1.0 and later): the user's note on it, as plain text; none when empty;
`noteRuns` (Helix 1.1.7 and later), when some of its words are in a style: the same text in
runs, `[{ "text": "Index", "style": ["bold"] }, { "text": " = …" }]`, each `style` a list of
`"bold"`, `"italic"`, `"underline"`; left out when their text isn't that of `notes`;
and `tags` (Helix 1.1.0 and later): the Finder's tag colors it bears, among `"red"`,
`"orange"`, `"yellow"`, `"green"`, `"blue"`, `"purple"` and `"gray"`, in that order.

A table may have a `folder` (Helix 1.1.7 and later): the sidebar's folder it is in, as
`{ "id": "folder_x1y2", "name": "Mice", "color": "red" }`, `color` one of the tags' (none:
gray). Tables whose folder has the same `id` are in the same one, shown where the first of
them is, with its name and color; a folder without a table doesn't exist. It changes nothing
else: an older Helix shows the tables without folders, and keeps them when it saves.

### Data table

```json
{
  "id": "table_x1y2", "type": "table", "name": "Table 1", "parentId": null,
  "tableType": "grouped",
  "data": {
    "columns": ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    "rows": [
      ["Day 1", "10", "11", "14", "15"],
      ["Day 2", "12", null, "18", "19"]
    ],
    "groups": 2,
    "replicates": 2
  }
}
```

- `tableType`: `"column"`, `"xy"`, `"grouped"`, `"multiple"` (Multiple Variables),
  `"contingency"` or `"survival"` (Helix 1.0.7 and later).
- `columns`: the column names. The first is always the row-title column (`Title`);
  in an XY table the second is X, in a Survival table the time (each subject's row then
  holds 1, event, or 0, censored, in its group's column).
- `rows`: one list per row, one cell per column, as typed: text, or `null` for an
  empty cell. Numbers are written as text (`"2.5"`), exactly as entered; one written as a JSON
  number is read too, to about 16 digits. A row may
  be shorter than `columns`: the missing cells are empty.
- A grouped table names its sub-columns `<group>:<sub-column>` (`"A:Y1"`) and gives
  `groups` and `replicates` (sub-columns per group). Every group's sub-columns have the
  same names, in the same order: `"Y1"`, `"Y2"`… unless renamed (Helix 1.1.6 and later:
  `"A:Mouse 1"`, `"B:Mouse 1"`); a name holds no `:`. A value belongs to its sub-column's
  place in its group.
- An XY table whose data sets hold replicates (Helix 1.0.9 and later) names them the same
  way after its X (`"Title", "X", "A:Y1", "A:Y2"…`), with `groups` (its data sets) and
  `replicates`; without them, each Y column is a data set of its own.
- A table of summaries (Helix 1.1.3 and later: a Column, Grouped or XY table typed as each
  data set's mean, SD or SEM, and N) has `summary`, `"sd"` or `"sem"`, and three sub-columns
  per data set, in this order: `"A:Mean"`, `"A:SD"` (or `"A:SEM"`), `"A:N"`, with `groups`
  (its data sets) and `replicates` 3. A Column table's are on its one row (a value on a row
  beyond is left out); a Grouped or XY table's, on each row. A sub-column missing is put back
  empty; a `summary` with a column named otherwise is dropped, and the table holds values.

Optional fields:

| Field | Meaning |
| --- | --- |
| `excluded` | Cells excluded from analyses and graphs, as `"row,column"` (0-based, column 0 is Title): `["2,1"]` |
| `widths` | Column widths set by the user, in pixels, by column name |
| `freezeTitle` | `true` keeps the Title column visible while scrolling |
| `factors` | A Grouped table's two factors, named (1.1.6): `groups` and `rows`, e.g. `{"groups": "Treatment", "rows": "Time"}`; its analyses say them. Either may be absent ("Groups", "Rows") |

A table computed from another (Transform or Normalize, Helix 1.1.0 and later) also has
`transform`: `from`, the id of the table it is computed from; `kind`, `"log10"`, `"log2"`,
`"ln"`, `"normalize"`, `"percent-of-control"` or `"z-score"`; `control`, the data set a
percent is of; `within`, a z-score's `"set"` or `"row"`. Its `data` is computed again
from that table when the file opens; without that table, it is an ordinary one.

Files from before Helix 1.0.3 may also have `seriesColors`, a color per column (or
group), and `pointColors`, a color per cell as `"column name#row"`, each `"blue"`,
`"red"`, `"green"`, `"purple"`, `"orange"` or `"black"`: Helix reads them as the
colors of the table's graphs (see Graph).

### Analysis

```json
{
  "id": "analysis_k3m4", "type": "analysis", "name": "Two-way ANOVA", "parentId": "table_x1y2",
  "analysisType": "two-way-anova",
  "analysisParams": { "design": "ordinary", "posthoc": "tukey", "posthocTarget": "groups", "sets": ["A", "C"] }
}
```

An analysis stores what to compute, never its results: Helix computes them again
from the table when the file opens, so results always match the data.
`analysisParams` holds the choices made in the analysis's wizard (see
`src/stats/types.ts`). `sets` (Helix 1.0.5 and later) names the data sets it runs on, in
order: columns, or a grouped table's groups. Without it, an analysis runs on all of
them (a two-group test: the first two holding data). A linear regression's `x` (Helix
1.0.8 and later) names its X variable in a Multiple Variables table; without it, X is the
table's first data column. A one-way or repeated-measures ANOVA's `compared` (Helix 1.1.0
and later) names the pairs its Bonferroni, Šidák, Holm-Šidák or Fisher's LSD comparisons
test, each as its two data sets' names joined by a NUL character (`"Control\u0000High"`);
without it, every pair.

`analysisType` is one of `"descriptive-statistics"`, `"compare-two-groups"`,
`"one-sample-t"`, `"anova"`, `"kruskal-wallis"`, `"rm-anova"`, `"friedman"`,
`"shapiro-wilk"`, `"outliers"`, `"correlation"`, `"linear-regression"`,
`"logistic-regression"`, `"area-under-curve"`, `"nonlinear-regression"`,
`"two-way-anova"`, `"multiple-t-tests"`, `"correlation-matrix"`, `"multiple-regression"`,
`"chi-square"`, `"survival"` or `"cox"`. Its params, each optional (absent: the wizard's
default), and only these (any other value is left out as the file is read):

- Yes or no: `paired`, `gaussian`, `equalVariance` (Student's rather than Welch's),
  `ratio` (a paired test of ratios), `lognormal` (geometric means: the test runs on the
  logarithms), `forceOrigin` (a line through 0), `pooledSd` (multiple t tests: one SD for
  every row), `equalSd` (`false`: Welch's ANOVA), `sphericity` (`false`: the
  Geisser-Greenhouse correction), `mixed` (a mixed-effects model, for subjects missing
  values), `interpolate` (the unknowns' X from a standard curve), `rout` (a curve's outliers
  left out), `grubbs` (Grubbs' test rather than ROUT).
- Choices: `tails` (`"two-sided"`, `"less"`, `"greater"`); `posthoc` (`"none"`, `"tukey"`,
  `"bonferroni"`, `"sidak"`, `"holm-sidak"`, `"fisher"`, `"dunnett"`, `"games-howell"`,
  `"t3"`; on ranks `"none"` or `"dunn"`); `design` of a two-way ANOVA (`"ordinary"`,
  `"repeated-measures"`, `"nonparametric"`) and its `posthocTarget` (`"groups"` within each
  row, or `"rows"` within each group); `model` of a nonlinear regression (see
  `NONLINEAR_MODELS` in `src/stats/types.ts`: `"sigmoidal-4pl-logx"`, `"michaelis-menten"`…);
  `compare` (`"ec50"`, or `"all"`: one curve for both); `method` (`"pearson"`,
  `"spearman"`); `mode` (`"x-vs-every-y"`, `"two-datasets"`, `"matrix"`); `correction`
  (`"holm"`, `"fdr"`, `"none"`); `curveTest` (`"logrank"`, `"trend"`, `"gehan"`); `test` of a
  contingency table (`"fisher"`, `"yates"`, `"chi-square"`, `"trend"`).
- Numbers: `hypotheticalValue`, `baseline` (an area's), `q` (ROUT's, in %, 0.01 to 50) and
  `ecx` (an ECF, in %, 1 to 99).
- Names of the table's data sets: `x`, `y`, `dependent`, `reference` (a Cox regression's),
  `control` (Dunnett's: a group, or on a two-way ANOVA a row's title), `compareWith` (the
  curve compared); lists of them: `ys`, `datasets`, `predictors`, `sets`, `compared`.

### Graph

```json
{
  "id": "graph_p5q6", "type": "graph", "name": "Interleaved bars", "parentId": "table_x1y2",
  "graphType": "grouped-bars",
  "graphOptions": { "center": "mean", "error": "sem", "width": 640, "height": 460, … }
}
```

`graphType` is one of `"individual"`, `"box-violin"`, `"mean-error"`, `"column-hbars"`,
`"xy-scatter"`, `"xy-bar"`, `"xy-area"`, `"grouped-bars"`, `"grouped-scatter"`,
`"grouped-lines"`, `"grouped-stacked"`, `"grouped-hbars"`, `"grouped-box"`, `"pie"`,
`"donut"`, `"heatmap"`, `"survival"`, `"volcano"`, `"histogram"`, `"qq-plot"` or
`"residuals"`. A type this version doesn't know is kept, and says it comes from a newer Helix.

`graphOptions` holds every display setting (see `GraphOptions` in
`src/store/types.ts`). A missing setting takes its default.

A graph's colors and style are its own:

```json
"palette": { "name": "okabe-ito", "kind": "categorical", "colors": ["#000000", "#E69F00", …] },
"series": { "Control": { "color": "#0072B2", "shape": "square", "dash": "dash", "pattern": "diagonal" } },
"points": { "Control#3": { "color": "#D55E00", "size": 11, "shape": "diamond", "outline": 2, "outlineColor": "#000000" } },
"fill": 1, "pointFill": 1, "pointSize": 7, "pointShape": "circle", "pointOutline": 1.5,
"outline": 1.5, "outlineColor": "#000000", "pointOutlineColor": "#FFFFFF", "barGap": 0.1,
"lineWidth": 2, "lineDash": "solid", "errorWidth": 1.5, "errorCaps": 6, "errorColor": "#000000", "errorDirection": "above",
"legend": { "x": 0.8, "y": 0.1 }, "note": { "x": 30, "y": 40 }, "xTitleGap": 12, "yTitleGap": 2,
"refLines": [{ "value": 3, "dash": "dash", "width": 1, "color": "#888888", "label": "Sham" }]
```

- `palette`: which palette (`src/lib/palettes.ts`, or one of the user's own, named as
  they named it), and its colors, written out so the figure keeps them whatever Helix's
  list of palettes becomes, and on a Mac that doesn't have the user's. `kind` is
  `"categorical"` (colors taken in turn) or `"sequential"` / `"diverging"` (a
  gradient: series take evenly spaced colors along it, a heatmap all of it; a
  gradient of one color runs from it to itself).
  `reversed: true`: its colors are written from the last (Reverse Colors).
- `series`: the series styled by hand, by column or group name (a volcano's are
  `"down"` and `"up"`, and from Helix 1.1.5 `"ns"`, its genes not significant): `color`, `shape` of its points, `dash` of its line (`"solid"`,
  `"dash"`, `"dot"`, `"dashdot"`) and `pattern` over its bars, area or slice
  (`"diagonal"`, `"back-diagonal"`, `"crosshatch"`, `"horizontal"`, `"vertical"`,
  `"grid"`, `"dots"`); the others take the palette's color for their place and the
  graph's `pointShape` and `lineDash`.
- `points`: the points styled one by one, as `"column name#row"` (row 0 is the first),
  each with any of `color`, `size`, `shape`, `fill` (how opaque, 0 to 1), `outline`,
  `outlineColor` (a color, or `"fill"`: the point's own color), `label` (`true`: it shows
  its row's title, or its row number, beside it) and `labelOffset` (where that name was
  moved, in pixels from the point, `y` downward); the rest comes from its series and the
  graph. A volcano's genes are their rows alone, `"#row"`; a gene's own style wins
  over its up / down / not significant look. The center of a data set's replicates (Helix
  1.1.8 and later) is its group's: `"HLX-101#3"`, apart from its values, `"HLX-101:Y1#3"`. They follow the table: a renamed column,
  inserted or deleted rows.
- `fill`: how opaque bars, boxes, violins and areas are, from 0 to 1; `pointFill`,
  points.
- `pointSize` (1 to 20; 2 before Helix 1.1.5) and `pointOutline` (0 to 6), in pixels, and `pointShape`
  (`"circle"`, `"square"`, `"diamond"`, `"triangle-up"`, `"triangle-down"`, or each as a
  ring round a dot: `"circle-open-dot"`… `"triangle-down-open-dot"`): every point of the graph;
  on a survival curve (Helix 1.1.5 and later), its censored ticks' height and thickness.
- `outline` (in pixels, 0 to 6) and `outlineColor`: the outline of bars, boxes, violins,
  areas and pie slices; `pointOutlineColor`, of points. Without a color, an outline takes
  the color of what it outlines.
- `barGap`: on interleaved grouped bars and XY bars, the gap between the bars of a row
  (or of an X), as a fraction of it, 0 (side by side) to 0.5; on an interleaved scatter
  with bars, between its bars.
- `bars`: `true` draws a bar at the center (mean or median) behind the points of
  Individual values and, from Helix 1.1.5, of an Interleaved scatter.
- `showPoints`: `true` draws every value over a box or violin and, from Helix 1.1.5, over
  horizontal bars, and a Connected lines graph's points (absent `errorStyle`, a file from
  before 1.1.5, they are shown, as they always were).
- `lineWidth`, `lineDash`: every line's thickness (in pixels, 0.5 to 6) and dashes; from Helix
  1.1.5 `lineColor` (none: each series' color; on Mean and error's line and a volcano's
  cutoff lines, which also take `lineWidth` and `lineDash` from then, gray).
- `errorWidth` (0.5 to 6) and `errorCaps` (0 to 20), in pixels, `errorColor` (none: each
  series' color) and `errorDirection` (`"both"` or `"above"`: up, or right on horizontal
  bars): error bars, and the mean or median line drawn with them. Helix 1.1.5 and later:
  `errorStyle` (`"bars"` or `"band"`: a band around the line of centers, on an XY scatter,
  Connected lines and Mean and error drawn as a line) and `errorFill` (0 to 1; absent: 0.2), the band's opacity, and a
  survival curve's 95% band's.
- `fitWidth` (0.5 to 6, pixels), `fitDash` (as `lineDash`; none: a linear regression's line
  dashed, a curve solid) and `fitColor` (none: its data set's color), Helix 1.1.3 and later:
  a regression's line or fitted curve; `bandFill` (0 to 1) and `bandColor` (none: the
  line's color), its 95% band. From Helix 1.1.5 also a QQ plot's line (dashed) and a residual
  plot's line at 0 (dotted; none: black).
- Absent `errorStyle` (a file from before 1.1.5), a graph keeps the look it had then: a
  volcano's cutoff lines 1 px and dashed, a survival curve's censored ticks 9 px high and
  1.5 px thick, a QQ plot's line as thick as its `lineWidth`, a residual plot's 1 px, its
  brackets 1.2 px.
- `showLegend` (Helix 1.1.5 and later): `false` hides the graph's legend (a heatmap's color
  legend). Before, a heatmap's was `heatmapShowScale`, read as `showLegend`.
- `legend` and `note`: texts moved by hand. The legend (or a heatmap's color legend),
  as a fraction of the plot area from its bottom-left corner; the note (a fit's
  equation), in pixels from the plot's top-left corner, `y` downward. Without them,
  each sits in its usual place.
- `sigEnds` (Helix 1.1.2 and later): `false` draws a significance bracket's bar alone, without
  its ends turned down to its two groups.
- `sigSize` and `sigGap` (Helix 1.1.4 and later): the size of a graph's stars, P values or
  letters, in px (8 to 48; none: from the graph's text size), and how far above their bracket
  (or their group) they stand, in px (−40 to 30; 0 by default). `sigWidth` (Helix 1.1.5 and
  later): a bracket's thickness, in px (0.5 to 6; absent: 1.2).
- `sigShifts` (Helix 1.1.2 and later): significance brackets moved by hand, up or down, by
  comparison (its two data sets' names joined by a NUL character, `"Control\u0000High"`):
  how far, in the brackets' own steps (1 is the gap Helix leaves under the lowest one), so a
  bracket keeps its place on a linear or a log axis. Without them, the brackets stack where
  Helix puts them.
- `sets` (Helix 1.1.0 and later): the data sets the graph shows, by name (columns, a
  grouped table's groups, an XY or Survival table's Y data sets), in the table's order;
  without it, all of them. Each keeps the color of its place in the table. A name the
  table no longer has is left out; none left, the graph says so.
- `refLines` (Helix 1.1.0 and later): lines across the plot at values of its value axis
  (Y; X on horizontal bars), ten at most, each with its `value` (in the axis's units),
  `dash` (as a series' `dash`), `width` (0 to 6 pixels; under 0.5, Helix 1.1.6 and later), `color` (none: the axes') and
  `label`, the text at its end (none: no text), and `labelPlace` (`"top-right"`, none,
  `"top-left"`, `"bottom-right"` or `"bottom-left"`: above or below a horizontal line, at
  its right or left end; at the top or bottom of a vertical one, right or left of it). A
  line without a number is left out. Helix 1.1.6 and later: `from` (`{ "table": a table's id,
  "set": a data set's name }`) puts it at the mean of that data set, read from the table each
  time (`value` is then the mean when it was chosen); a band around it, either side by that
  data set's `band` (`"sd"`, `"sem"` or `"ci"`, its 95% CI) or, without `from`, by `error`, a
  number above 0; `bandFill` (0 to 1, none: 0.2) and `bandColor` (none: the line's).
- `drawings` (Helix 1.1.2 and later): what was drawn by hand on the plot, in the order drawn (the last over
  the others), each
  with its `kind` (`"line"`, `"arrow"`, `"rect"`, `"ellipse"` or `"text"`) and its place at
  values of the axes (a value on a log axis, never its log; on a pie or donut, Helix 1.1.6
  and later, 0 to 100 from one side of its sheet to the other, under its title, y up): `x0`, `y0`, and `x1`, `y1` for
  a line's ends (an arrow's head at `x1`, `y1`) or a rectangle's or ellipse's opposite
  corners. Its line: `color` (none: the axes' ink), `width` (0.5 to 6 pixels; from 0, no outline, for a rectangle or an ellipse), `dash` (as a
  series' `dash`; an arrow is always drawn solid); its fill: `fill` (none: none) and
  `opacity` (0 to 1); its `text` (along a line, inside a shape, or the text drawn; a "\n" breaks its line),
  `fontSize` (8 to 72, before Helix 1.1.4 28; none: the graph's) and `textColor` (none: its
  line's); `textStyle` (Helix 1.1.6): how its words are written, a list of `"bold"`,
  `"italic"`, `"underline"` (none: plain; others left out); `align` (Helix 1.1.7, `"left"` or
  `"right"`; none: centered): where its words are set, a text's lines in its box, a shape's words
  at its side, a line's at its end; `behind` (Helix 1.1.4, `true`
  or absent): a line, rectangle or ellipse drawn
  under the graph's data. A drawing of an unknown kind, or without a place, is left out
  alone.
- `xTitleGap`, `yTitleGap`: the space in pixels between each axis title and its tick
  labels, 0 to 40.
- `titleStyle`, `xTitleStyle`, `yTitleStyle`, `y2TitleStyle` (Helix 1.1.6 and later): how
  the graph's title and each axis title are written, all of it, as a list of `"bold"`,
  `"italic"`, `"underline"` (none: plain; others left out).
- `xScale`, `yScale` (Helix 1.0.9 and later): `"linear"`, `"log10"` or `"log2"`, each axis's
  scale (Y is the value axis; X only where it holds numbers). On a log axis, `xMin`/`yMin`
  and `xMax`/`yMax` are values above 0, and the step is not used.
- `xNumbers`, `yNumbers`, `y2Numbers` (Helix 1.1.6 and later): how each axis of values
  writes its numbers: `"plain"` (in full, 1000000; the default), `"power"` (1×10⁶) or `"e"`
  (1E+6), the last two from 1000 and under 0.001 (on a log axis, every power).
- `y2Sets` (Helix 1.1.3 and later): the data sets drawn against a right Y axis, by name, on
  the graphs that offer one (XY scatter or line, bars and area; connected lines); without
  it, none. That axis has its own `y2Label` (its title; none: no title), `y2TitleGap` (as
  `yTitleGap`), `y2Scale` (as `yScale`) and `y2Min`, `y2Max`, `y2Step` (as `yMin`…). An axis
  holding a single data set is drawn in its color.
- `noTitles` (Helix 1.1.3 and later): the axes (`"x"`, `"y"`, `"y2"`) whose title was
  deleted, drawn without one. Otherwise an axis with no title typed (`xLabel`, `yLabel`,
  `y2Label` empty) takes its default one where it has one: an XY graph's X its column's
  name, its Y the name of its only data set.
- `xMin`, `xMax`, `xStep`, `yMin`, `yMax`, `yStep`: each axis of values' range and the step
  between its ticks; without them, automatic. An axis of categories (columns, rows) takes
  none. On horizontal bars, the y keys are those of the value axis, though it is drawn
  across.
- `whiskers` (Helix 1.1.1 and later): a box's whiskers, `"minmax"` (to the minimum and
  maximum) or `"tukey"` (to the furthest values within 1.5 × IQR of the quartiles, the
  values beyond drawn one by one). `whiskerWidth` (Helix 1.1.5 and later): their ends'
  width, a share of the box's (0 to 1; 0.5 by default).
- `rowsAt` (Helix 1.1.1 and later): connected lines place their rows `"order"`, one after
  another, or at their titles' `"values"`, on a numeric X axis, when every row holding
  data is titled by a number.
- `error`: `"none"`, `"sd"`, `"sem"` or `"ci"` (the 95% CI of the mean, Helix 1.0.9 and later).
- `stackAs` (Helix 1.0.9 and later): stacked bars show each group's `"values"`, or its
  `"percent"` of the row's total; a histogram each data set's counts (`"values"`), or
  their percent of its values.
- `xyReplicates` (Helix 1.0.9 and later): an XY scatter of replicates draws each X's
  `"mean"` (its `center`, mean or median, with its `error`), or `"each"` replicate.
- `binWidth` (Helix 1.0.9 and later): a `"histogram"` graph's bin width, in the values'
  units; without it (or at 0 and under), R's own bins.

The other settings, each by graph type where it applies:

- `title` (the graph's title; empty: none), `axisWidth` (the axes' and ticks' thickness, 0.5
  to 6 pixels) and `background` (`"white"` or `"transparent"`: the sheet, as exported; a
  JPEG stays white).
- `center`: a graph's centers, `"mean"` or `"median"`; `shape`, how a Mean or median and error
  graph draws them: `"bar"`, `"point"` or `"line"`; `kind`, how a Box and violin graph draws its
  values: `"box"` or `"violin"`.
- `xyStyle`: an XY scatter's `"points"`, `"line"` or `"points+line"`.
- `pieValue`: a slice is its column's `"sum"` or `"mean"`; `pieShowPercent`: slices
  labeled by their percent (`true`) or their value.
- `groupLayout`: a grouped table's groups `"interleaved"` within each row, or
  `"separated"`, each its own block.
- `axisHolds` (Helix 1.1.6 and later): what a grouped graph's category axis holds,
  `"rows"` (the default: each group a series) or `"groups"` (each row a series, named by
  its title; a right Y axis is then not drawn).
- `sigAnalysisId` (an analysis's id: the stars come from its comparisons), `sigPairs` (the
  comparisons bracketed, by key; empty: none) and `sigDisplay` (`"stars"`, `"pvalue"` or
  `"letters"`, a compact letter display over every group).
- `regAnalysisId` (an analysis's id: the regression or fitted curve drawn on an XY
  scatter), `regShowLine`, `regShowBand` (its 95% band), `regBand` (`"confidence"` or
  `"prediction"`) and `regShowEquation` (its note). An analysis the file doesn't have is
  forgotten as the file is read: nothing is drawn of it.
- `residualsAs`: a residual plot's residuals against `"x"`, or their `"qq"` plot.
- `xVariable`, `yVariable`: a Multiple Variables table's scatter's (or histogram's) variables,
  by column name; without them, the first two holding numbers.
- `heatmapShowValues`: each cell's value written on it.
- `survivalMode`: a survival curve's cells are event `"codes"` (1 event, 0 censored) or
  survivor `"counts"`; `survivalShowCensors` (ticks at censored subjects), `survivalShowBand`
  (each curve's 95% band) and `survivalAtRisk` (the number at risk under the plot).
- A volcano's columns by name: `volcanoX` (the effect), `volcanoY` (its significance) and
  `volcanoLabel` (the genes' names; without it, the row titles); on a grouped table, the
  two groups compared, `volcanoGroupA` and `volcanoGroupB`, its X `volcanoEffect`
  (`"log2ratio"` of the means, or their `"difference"`) and its Y `volcanoSignificance`
  (Welch's `"pvalue"` or its Benjamini-Hochberg `"fdr"`). `volcanoYIsPValue`: Y holds P
  values, plotted as −log10 (`true`), or −log10 already. Its cutoffs, `volcanoFcThreshold`
  (on X, 0 and above) and `volcanoPThreshold` (on the plotted −log10 scale: 1.3 is
  P = 0.05), drawn when `volcanoShowThresholds`; `volcanoLabelCount` (0 to 50): how many of
  the most significant genes are named.

A `"dose-response"` graph (before Helix 1.0.7) fitted its own curve, from `doseY` (its data
set) and `doseModel`. It opens as an `"xy-scatter"` drawing the curve of a new
`"nonlinear-regression"` analysis of the same data set and model, placed just before it.

A graph without `palette` comes from Helix 1.0.2 or before: it takes the Helix
palette, its table's `seriesColors`, its old `heatmapColorScale` or
`volcanoColorUp` / `volcanoColorDown` / `volcanoPointSize`, fills at 0.5 (a pie's at 1,
a volcano's points at 0.75), its type's point size and outline, and bars side by side
(`barGap` 0), so it looks as it did.

### Figure

Helix 1.1.4 and later. A page holding graphs of the project, each drawn as the graph
itself is; Helix before 1.1.4 leaves a figure out.

```json
{
  "id": "figure_r7s8", "type": "figure", "name": "Figure 1", "parentId": null,
  "figure": {
    "page": "a4", "landscape": false,
    "panels": [
      { "graph": "graph_p5q6", "x": 40, "y": 40, "width": 357 },
      { "image": { "path": "/Users/me/Lab/Blots/blot.png", "relative": "../Blots/blot.png",
                   "width": 800, "height": 400 }, "x": 420, "y": 40, "width": 300 }
    ],
    "drawings": [{ "kind": "text", "x0": 30, "y0": 30, "text": "A", "fontSize": 20 }]
  }
}
```

- `page`: `"a4"` (794 × 1123 px) or `"letter"` (816 × 1056 px), px at 96 per inch;
  `landscape` turns it.
- `panels`: the graphs placed on it, the first under the others: `graph`, a graph's id; its
  top left corner (`x`, `y`) and `width` on the page, px (40 to 2000). Its height keeps the
  graph's own proportions. A graph may be placed several times; a panel of a graph the file
  doesn't have is left out. From Helix 1.1.5, a panel may hold an `image` instead (PNG, JPEG
  or TIFF), never copied into the file: where it is on the disk (`path`), and from the
  project file's folder (`relative`, written at each save with "/" between folders, looked at
  first; kept as it was when none can be written: another disk), and its size in
  px (`width`, `height`, 1 to 100000: its height on the page keeps its proportions, found or not). An
  image found nowhere is shown as an empty box. Helix before 1.1.5 leaves such a panel out.
- `drawings` (optional): what was drawn by hand on the page (panel letters, arrows…), as a
  graph's `drawings`, at px of the page (y down), over the graphs.
