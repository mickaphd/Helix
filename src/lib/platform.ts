// What differs from one system to another in the page: the key of commands, how a shortcut
// is written, and a few words. The only module that asks which system this is; what the
// shell does its own way is in src-tauri/src/macos/ and windows/.

/** Whether Helix runs on a Mac (the tests too, wherever they run). */
const isMac = typeof navigator === "undefined" || !/Windows|Linux/.test(navigator.userAgent);

type Keys = { metaKey: boolean; ctrlKey: boolean };
type Pressed = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "altKey" | "getModifierState">;

/** Whether the key of commands is held: ⌘, or Ctrl on a PC. */
export const withCommand = (e: Keys) => (isMac ? e.metaKey : e.ctrlKey);

/** A right press; on a Mac, a Control-click is one too. */
export const rightPress = (e: Keys & { button: number }) => e.button === 2 || (isMac && e.ctrlKey);

/** macOS's menus: one menu bar for the whole app, the window in front's, whose Quit is the
 *  system's (it asks Helix first), beside its other items for an app (Services, Hide, Show All,
 *  Bring All to Front). Else (a PC) each window's own bar, always there, Quit Helix's own. */
export const macMenus = isMac;

/** Whether a key pressed is a menu's shortcut ("CmdOrCtrl+Shift+Z"), on a PC, where a page with
 *  the keyboard keeps it from its window's menu bar. Never what AltGr types (€, @), which
 *  Windows says as Ctrl+Alt. */
export function isShortcut(e: Pressed, accelerator: string) {
  const held = accelerator.split("+");
  return (
    e.key.toUpperCase() === held.pop()!.toUpperCase() &&
    e.ctrlKey === held.includes("CmdOrCtrl") &&
    e.shiftKey === held.includes("Shift") &&
    e.altKey === held.includes("Alt") &&
    !e.getModifierState("AltGraph")
  );
}

/** Whether the window's title bar lies over the page, its buttons (the traffic lights) in it. */
export const overlaidTitleBar = isMac;

/** Whether the system draws a wheel over the page while an analysis runs (`setSpinner`). */
export const nativeWheel = isMac;

/** Whether a PDF can be exported: macOS prints one from the SVG (not yet on a PC). */
export const makesPdf = isMac;

/** A command's shortcut as a text says it: "⌘E", "Ctrl+E". */
export const shortcut = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);

/** Where files are seen, as a sentence names it, and the command that shows one there. */
export const FILES = isMac ? "the Finder" : "a folder";
export const SHOW_FILE = isMac ? "Show in Finder" : "Show in Folder";

/** What to try when an update can't be installed: a Mac app updates itself only where it may write. */
export const UPDATE_HINT = isMac
  ? "Try again later. If Helix isn't in the Applications folder, move it there first."
  : "Try again later.";

/** What a file's name can't hold ("/" and, for the Finder, ":"; more on Windows). */
export const NOT_IN_NAMES = isMac ? /[/:]/g : /[/\\:*?"<>|]/g;

/** On a PC, the page is the window itself: a solid ground (a Mac's lets macOS's frosted one
 *  through). The browser's own keys are the shell's to turn off (`os::window_built`). */
export function fitWindow() {
  if (!isMac) document.documentElement.style.setProperty("--bg", "light-dark(#fff, #202020)");
}
