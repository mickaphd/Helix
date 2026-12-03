// The project's search, shared by the window: the text searched (typed in the sidebar,
// cells holding it marked in the grid), and a result shown in its item: the sidebar opens
// the item, then asks its view (the table's grid, the graph) to show the cell or drawing
// found. The view may not be drawn yet: the request waits until it is (`useFound` takes it
// when the view comes, or at once).
import * as React from "react";
import type { Target } from "../lib/search";

type Search = [query: string, setQuery: (query: string) => void];
const SearchContext = React.createContext<Search>(["", () => {}]);

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const search = React.useState("");
  return <SearchContext value={search}>{children}</SearchContext>;
}

/** The text searched ("" when none), and its setter. */
export const useSearch = () => React.useContext(SearchContext);

const FOUND = "helix:found";
let pending: { nodeId: string; target: Target } | null = null;

/** Asks the view of item `nodeId` to show `target`. */
export function showFound(nodeId: string, target: Target) {
  pending = { nodeId, target };
  window.dispatchEvent(new Event(FOUND));
}

/** In the view of item `nodeId`: `show` is given each target found in it. */
export function useFound(nodeId: string, show: (target: Target) => void) {
  const onFound = React.useEffectEvent(() => {
    if (pending?.nodeId !== nodeId) return;
    const { target } = pending;
    pending = null;
    show(target);
  });
  React.useEffect(() => {
    onFound();
    window.addEventListener(FOUND, onFound);
    return () => window.removeEventListener(FOUND, onFound);
  }, [nodeId]);
}
