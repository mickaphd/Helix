// What the project has to warn of, in the toolbar: a discreet ⚠ while there is something,
// its native menu below it saying each (a click shows the item), each followed by what
// fixes it, if anything does ("→ …"), and set apart from the next by a line.
import { WarningIcon } from "@phosphor-icons/react";
import { IconButton } from "../ui/controls";
import { popupMenu } from "../native";
import { separator } from "../menus";
import { useOutline, useProjectStore } from "../store/use-project-store";
import { commaDecimals, convertCommaDecimals } from "../views/tables/table-data";
import { imageName, locate, useImages } from "../views/figures/images";
import { withImage } from "../views/figures/figure";

// What fixes the warning above it.
const FIX = "→ ";
// What couldn't be read, at most.
const MAX_ISSUES = 12;

export function Warnings() {
  const { nodes, issues, filePath, setActiveNode, updateTable, updateFigure, get } = useProjectStore();
  const { tables, figures } = useOutline();
  // The images of every figure, each read once.
  const placed = figures.flatMap(({ id }) =>
    (nodes[id].figure?.panels ?? []).flatMap((p, k) => (p.image ? [{ node: nodes[id], k, image: p.image }] : [])),
  );
  const found = useImages(
    placed.map((p) => p.image),
    filePath,
  );
  const groups = [
    ...issues.slice(0, MAX_ISSUES).map((text) => [{ text, enabled: false }]),
    ...(issues.length > MAX_ISSUES ? [[{ text: `…and ${issues.length - MAX_ISSUES} more`, enabled: false }]] : []),
    // A table's numbers typed with a decimal comma are text to Helix (a computed table's aren't typed).
    ...tables.flatMap(({ id }) => {
      const n = nodes[id];
      const count = n.data && !n.transform ? commaDecimals(n.data) : 0;
      if (!count) return [];
      const fix = "Convert Decimal Commas to Points";
      return [
        [
          {
            text: `“${n.name}”: ${count} number${count > 1 ? "s" : ""} with a comma (1,5) read as text`,
            action: () => setActiveNode(n.id),
          },
          { text: `${FIX}${fix}`, action: () => updateTable(n.id, convertCommaDecimals(n.data!), fix) },
        ],
      ];
    }),
    // An image of a figure moved or deleted since it was placed.
    ...placed.flatMap(({ node, k, image }, i) =>
      found[i] === null
        ? [
            [
              { text: `“${node.name}”: “${imageName(image)}” can't be found`, action: () => setActiveNode(node.id) },
              {
                text: `${FIX}Locate “${imageName(image)}”…`,
                action: async () => {
                  const found = await locate(image);
                  const now = get().nodes[node.id]?.figure;
                  if (found && now?.panels[k]?.image) updateFigure(node.id, withImage(now, k, found));
                },
              },
            ],
          ]
        : [],
    ),
  ];
  if (!groups.length) return null;
  const items = groups.flatMap((group, i) => (i ? [separator, ...group] : group));
  return (
    <IconButton
      aria-label="Warnings"
      onClick={(e) => {
        const { left, bottom } = e.currentTarget.getBoundingClientRect();
        void popupMenu(items, { x: left, y: bottom + 4 });
      }}
    >
      <WarningIcon />
    </IconButton>
  );
}
