// A project window: the sidebar, the item shown (Workspace), and the dialogs that make a
// table, an analysis or a graph (the pickers and an analysis's wizard). It builds the menu
// bar and follows the project's document (open, save, close).
import * as React from "react";
import { ProjectSidebar, SidebarToggle } from "./project-sidebar";
import { Workspace } from "./workspace";
import { useAppMenu } from "../app-menu";
import { useDocument } from "../store/use-document";
import { useProjectStore } from "../store/use-project-store";
import { useLayout } from "../store/use-layout";
import { SearchProvider } from "../store/use-search";
import { onFillChange, setMinWidth } from "../native";
import { Picker } from "../ui/picker";
import { TABLE_TYPE_OPTIONS } from "../views/tables";
import { summaryOf, TableDetail, type Entry } from "../views/tables/table-detail";
import { analysisOptions } from "../views/analyses";
import { AnalysisWizard } from "../views/analyses/analysis-wizard";
import { useStartAnalysis } from "../views/analyses/use-analysis-launcher";
import { graphOptions } from "../views/graphs";
import { overlaidTitleBar } from "../lib/platform";

// The traffic lights sit at x 20–80, centered in the 52 px toolbars (`trafficLightPosition`
// in tauri.conf.json). With the sidebar hidden, its button follows them (or starts the
// toolbar in full screen, where they're gone, and on a PC), and toolbars start after it.
const HIDDEN_SIDEBAR = {
  window: { button: "left-[92px]", inset: "132px" },
  fullscreen: { button: "left-3", inset: "52px" },
};

export function AppShell() {
  useAppMenu(useDocument());
  const { sidebar, minWidth } = useLayout();
  const [fullscreen, setFullscreen] = React.useState(false);
  const [maximized, setMaximized] = React.useState(false);
  React.useEffect(
    () =>
      onFillChange((full, max) => {
        setFullscreen(full);
        setMaximized(max);
      }),
    [],
  );
  // A panel opened in a window too narrow for it widens the window; asked again once the
  // window no longer fills the screen (the shell leaves one that does alone).
  React.useEffect(() => setMinWidth(minWidth), [fullscreen, maximized, minWidth]);
  const lights = overlaidTitleBar && !fullscreen;
  const hidden = HIDDEN_SIDEBAR[lights ? "window" : "fullscreen"];
  const { nodes, selector, closeSelector, createTable, createGraph } = useProjectStore();
  const startAnalysis = useStartAnalysis();
  // The New Analysis / New Graph pickers list what fits the target table's type.
  const target = selector && "tableId" in selector ? nodes[selector.tableId] : undefined;
  const tableType = target?.tableType ?? "column";
  const summary = target?.data?.summary;
  // What New Table's next table holds: values, or summaries (values again each time it opens).
  const [entry, setEntry] = React.useState<Entry>("values");
  const closeNewTable = () => {
    setEntry("values");
    closeSelector();
  };

  return (
    <SearchProvider>
      <div className="flex h-full">
        {!sidebar && <SidebarToggle className={`fixed top-3 z-10 ${hidden.button}`} />}
        <ProjectSidebar lights={lights} />
        <main
          className="flex min-w-0 flex-1 flex-col"
          style={{ "--toolbar-inset": sidebar ? "16px" : hidden.inset } as React.CSSProperties}
        >
          <Workspace />
        </main>

        <Picker
          open={selector?.kind === "new-table"}
          title="New Table"
          description="Choose a data table type."
          options={TABLE_TYPE_OPTIONS}
          detail={(type) => <TableDetail type={type} entry={entry} onEntry={setEntry} />}
          onSelect={(type) => {
            createTable(type, summaryOf(type, entry));
            closeNewTable();
          }}
          onClose={closeNewTable}
        />

        <Picker
          open={selector?.kind === "new-analysis"}
          title="New Analysis"
          description="Choose a statistical test."
          options={analysisOptions(tableType, summary)}
          onSelect={(type) => {
            // A test with options moves on to its wizard; otherwise the picker is done.
            if (selector?.kind === "new-analysis" && startAnalysis(selector.tableId, type, selector.forGraph)) return;
            closeSelector();
          }}
          onClose={closeSelector}
        />

        <AnalysisWizard />

        <Picker
          open={selector?.kind === "new-graph"}
          title="New Graph"
          description="Choose a graph type."
          options={graphOptions(tableType, summary)}
          onSelect={(type) => {
            if (selector?.kind === "new-graph") createGraph(selector.tableId, type);
            closeSelector();
          }}
          onClose={closeSelector}
        />
      </div>
    </SearchProvider>
  );
}
