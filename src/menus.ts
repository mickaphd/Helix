// The parts of the menu bar that don't depend on a project, shared by the project
// windows' menu bar (app-menu.ts) and the one the engine window sets while no
// project window is open (engine.ts).
import {
  alert,
  chooseProject,
  installMenuBar,
  newProject,
  openLink,
  openProjects,
  openSample,
  quit,
  type MenuItems,
  type OpenFailure,
} from "./native";
import { fileName } from "./lib/paths";
import { macMenus } from "./lib/platform";
import { checkForUpdates } from "./updates";
import { version } from "../package.json";

export const separator = { item: "Separator" } as const;

// The icon comes from the app bundle. The website and GitHub are in the Help menu.
const ABOUT = {
  name: "Helix", // spelled out: in development the process is named "helix"
  version,
  ...(macMenus && { shortVersion: "" }), // empty: no "(1.0.0)" after the version
  credits: "Scientific data analysis, simplified.",
  copyright: "Copyright © 2026 mickaphd\nFree and open source. No warranty.",
};

/** Says a project file is gone (moved or deleted since). */
export const sayGone = (path: string) =>
  alert("Couldn't Open Project", `“${fileName(path)}” couldn't be found. It may have been moved or deleted.`, "error");

/** Opens projects (native.openProjects); one that is gone is said, and `forget` drops it. */
export function openProjectsOrSay(paths: string[], forget: (path: string) => void = () => {}) {
  openProjects(paths).catch((failure: OpenFailure) => {
    if (failure.kind === "failed") return void alert("Couldn't Open Project", failure.message, "error");
    void sayGone(failure.path);
    forget(failure.path);
  });
}

/** File ▸ New Project, Open…, Open Recent: how every File menu starts. `forgetRecent`
 *  drops a recent project that is gone. */
export function projectItems(
  recents: string[],
  forgetRecent: (path: string) => void,
  clearRecents: () => void,
): MenuItems {
  const recentItems = recents.length
    ? [
        ...recents.map((path) => ({
          text: fileName(path),
          action: () => openProjectsOrSay([path], forgetRecent),
        })),
        separator,
        { text: "Clear Menu", action: clearRecents },
      ]
    : [{ text: "No Recent Projects", enabled: false }];
  return [
    { text: "New Project", accelerator: "CmdOrCtrl+N", action: () => void newProject() },
    { text: "Open…", accelerator: "CmdOrCtrl+O", action: () => void chooseProject() },
    { text: "Open Recent", items: recentItems },
  ];
}

/** Sets the app's menu bar: the Helix menu, `menus`, then Window and Help. */
export function setMenuBar(menus: MenuItems) {
  const helix = {
    text: "Helix",
    items: [
      { item: { About: ABOUT }, text: "About Helix" },
      { text: "Check for Updates…", action: () => void checkForUpdates() },
      separator,
      // Every project window closes first: each asks about its unsaved changes.
      ...(macMenus
        ? [
            { item: "Services" },
            separator,
            { item: "Hide", text: "Hide Helix" },
            { item: "HideOthers" },
            { item: "ShowAll" },
            separator,
            { item: "Quit", text: "Quit Helix" },
          ]
        : [{ text: "Quit Helix", accelerator: "CmdOrCtrl+Q", action: quit }]),
    ],
  } as const;
  return installMenuBar(
    [helix, ...menus],
    [
      { item: "Minimize" },
      { item: "Maximize" },
      ...(macMenus ? [separator, { item: "BringAllToFront" } as const] : []),
    ],
    [
      { text: "Helix Website", action: () => openLink("website") },
      { text: "Helix on GitHub", action: () => openLink("github") },
      { text: "Buy Me a Coffee", action: () => openLink("coffee") },
      separator,
      { text: "Sample Project", action: () => void openSample() },
    ],
  );
}
