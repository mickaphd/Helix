import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ProjectProvider } from "./store/use-project-store";
import { LayoutProvider } from "./store/use-layout";
import { AppShell } from "./components/app-shell";
import { connectR } from "./stats/webr";
import { accentColor, evalR, isNative, onFocusChange, setSpinner } from "./native";
import { checkForUpdatesDaily } from "./updates";
import { catchContextMenus } from "./text-menu";
import { fitWindow } from "./lib/platform";
import "./styles.css";

// Highlights take the accent color chosen in System Settings, read again whenever
// the window comes to the front (it can only change while System Settings is).
const syncAccent = () =>
  void accentColor().then((color) => color && document.documentElement.style.setProperty("--accent", color));
onFocusChange((focused) => focused && syncAccent());

// Analyses run in the app's one R, in the engine window (engine.ts). In a plain
// browser (`npm run web`), this page starts its own R at the first analysis.
if (isNative) connectR(evalR);
// A wheel left by a page reloaded while an analysis ran (the window keeps it) goes.
if (isNative) setSpinner(null);

// What a window needs on a PC (its ground); nothing on a Mac.
if (isNative) fitWindow();

// A right-click shows Helix's own menus, never WebKit's.
if (isNative) catchContextMenus();

// Whether a newer Helix is out, at most once a day.
void checkForUpdatesDaily();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProjectProvider>
      <LayoutProvider>
        <AppShell />
      </LayoutProvider>
    </ProjectProvider>
  </StrictMode>,
);
