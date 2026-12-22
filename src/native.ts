// The only module that talks to the native shell (Tauri): dialogs, files, the R engine,
// the window, the project windows and what they open, and the menus. Everything else in
// the app is plain web code.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, LogicalPosition } from "@tauri-apps/api/window";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getVersion, setTheme as setAppTheme } from "@tauri-apps/api/app";
import { Image } from "@tauri-apps/api/image";
import { CheckMenuItem, Menu, Submenu, type MenuOptions } from "@tauri-apps/api/menu";
import { emit, listen } from "@tauri-apps/api/event";
import { message, open, save } from "@tauri-apps/plugin-dialog";
import type { RVector } from "./stats/webr";
import { reason } from "./lib/format";
import { isShortcut, macMenus } from "./lib/platform";
import { typedIn } from "./lib/typing";

/** False when the UI runs in a plain browser (`npm run web`, for development) or in the tests. */
export const isNative = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const win = () => getCurrentWindow();

// ── Dialogs ────────────────────────────────────────────────────────────

/** Native alert: `title` in bold, `detail` below it. */
export async function alert(title: string, detail = "", kind: "info" | "warning" | "error" = "warning") {
  if (isNative) await message(detail, { title, kind });
  else window.alert(`${title}\n\n${detail}`);
}

/** The Save / Don't Save / Cancel prompt shown before unsaved work is discarded. */
export async function askToSave(): Promise<"save" | "discard" | "cancel"> {
  const answer = await message("Your changes will be lost if you don't save them.", {
    title: "Do you want to save the changes you made to your project?",
    kind: "warning",
    buttons: { yes: "Save", no: "Don't Save", cancel: "Cancel" },
  });
  if (answer === "Save" || answer === "Yes") return "save";
  if (answer === "Don't Save" || answer === "No") return "discard";
  return "cancel";
}

/** What to do of a save over the file `name`, changed (or `gone`) since it was opened. */
export async function askToOverwrite(name: string, gone: boolean): Promise<"save" | "save as" | "cancel"> {
  const answer = await message(
    gone
      ? "It was moved, renamed or deleted. Saving anyway writes it there again."
      : "Another computer or app changed it. Saving anyway replaces what it holds now.",
    {
      title: gone ? `“${name}” is no longer where it was opened` : `“${name}” has changed since you opened it`,
      kind: "warning",
      buttons: { yes: "Save As…", no: "Save Anyway", cancel: "Cancel" },
    },
  );
  if (answer === "Save As…" || answer === "Yes") return "save as";
  if (answer === "Save Anyway" || answer === "No") return "save";
  return "cancel";
}

/** A Delete / Cancel confirmation. */
export async function confirmDelete(title: string, detail: string): Promise<boolean> {
  if (!isNative) return window.confirm(`${title}\n\n${detail}`);
  const answer = await message(detail, { title, kind: "warning", buttons: { ok: "Delete", cancel: "Cancel" } });
  return answer === "Delete" || answer === "Ok";
}

/** What to do about a newer version of Helix. One that can't install it itself (`installs`
 *  false: portable) offers its page, where it is downloaded. */
export async function askToInstall(
  version: string,
  current: string,
  installs: boolean,
): Promise<"install" | "page" | "later"> {
  const title = `Helix ${version} is available`;
  if (!installs) {
    const detail = `You have ${current}. Download the new portable version to replace it.`;
    const answer = await message(detail, { title, kind: "info", buttons: { ok: "Download", cancel: "Later" } });
    return answer === "Download" || answer === "Ok" ? "page" : "later";
  }
  const answer = await message(`You have ${current}. Helix will reopen your projects.`, {
    title,
    kind: "info",
    buttons: { yes: "Install and Relaunch", no: "Release Notes", cancel: "Later" },
  });
  if (answer === "Install and Relaunch" || answer === "Yes") return "install";
  if (answer === "Release Notes" || answer === "No") return "page";
  return "later";
}

/** The newer version of Helix out ("1.0.8") and whether this one can install it, null when
 *  this one is the latest. Rejects with "offline" (GitHub can't be reached) or "unavailable"
 *  (no update details to read). */
export const checkUpdate = () => invoke<[version: string, installs: boolean] | null>("check_update");

/** Downloads and installs the version `checkUpdate` found, then relaunches Helix. */
export const installUpdate = () => invoke<void>("install_update");

/** This app's version ("1.0.0"), from its bundle. */
export const appVersion = getVersion;

/** `defaultPath` may be a bare file name; the panel then picks the folder. */
export function pickSavePath(title: string, defaultPath: string, name: string, ext: string) {
  return save({ title, defaultPath, filters: [{ name, extensions: [ext] }] });
}

// ── Files ──────────────────────────────────────────────────────────────

/** A project file's text; rejects with `GONE` when there is no such file, else why. */
export const readText = (path: string) => invoke<string>("read_text", { path });
export const GONE = "gone";

/** The first of `paths` (images) there is on the disk. */
export const firstFound = (paths: string[]) => invoke<string | null>("first_found", { paths });

/** An image's bytes (a figure's: PNG, JPEG or TIFF). */
export const readImage = (path: string) => invoke<ArrayBuffer>("read_image", { path });

/** The images chosen in an Open panel (none if cancelled). */
export async function chooseImages(title: string, extensions: string[], multiple = true): Promise<string[]> {
  const chosen = await open({ title, multiple, filters: [{ name: "Images", extensions }] });
  return chosen === null ? [] : [chosen].flat();
}

/** Atomic write (temp file + rename). Bytes go as a raw body, not JSON. */
export function writeFile(path: string, data: string | Uint8Array) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return invoke("write_file", bytes, { headers: { path: encodeURIComponent(path) } });
}

/** A PDF of `svg` made by macOS (macos/pdf.rs): a page of `width` × `height` points. */
export const pdfOf = (svg: string, width: number, height: number) =>
  invoke<ArrayBuffer>("pdf_of", { svg, width, height });

/** My Palettes' file in Helix's data folder: its text ("" before the first), and a new one. */
export const readMyPalettes = () => invoke<string>("read_my_palettes");
export const writeMyPalettes = (text: string) => invoke("write_my_palettes", { text });

// ── R engine ───────────────────────────────────────────────────────────
// One R for the whole app, in the hidden "engine" window. The native shell
// passes each request there and its answer back (see r_engine.rs, `REngine`).

/** From a project window: runs R code in the engine. */
export function evalR(code: string): Promise<RVector> {
  return invoke<RVector>("eval_r", { code }).catch((err: unknown) => {
    throw new Error(String(err));
  });
}

/** In the engine window: answers every request with `evaluate`. */
export async function serveR(evaluate: (code: string) => Promise<RVector>) {
  await getCurrentWebviewWindow().listen<[number, string]>("r-eval", ({ payload: [id, code] }) =>
    evaluate(code).then(
      (values) => invoke("r_result", { id, values }),
      (err: unknown) => invoke("r_result", { id, error: reason(err) }),
    ),
  );
  await invoke("r_ready");
}

// ── Window ─────────────────────────────────────────────────────────────

/** The window's title, and what the shell needs to know of its project: its file,
 *  its unsaved changes (the dot in the close button), and whether it is blank. */
export function setDocument(title: string, path: string | null, edited: boolean, blank: boolean) {
  if (!isNative) return;
  void invoke("set_document", { title, path, edited, blank });
}

/** Whether something is being typed in the window that its page hasn't kept yet. */
export const setTyping = (typing: boolean) => void (isNative && invoke("set_typing", { typing }));

/** Recent projects (newest first), also listed by macOS in the Dock icon's menu. */
export function setRecentDocuments(paths: string[]) {
  if (isNative) void invoke("set_recent_documents", { paths });
}

/** Helix ▸ Quit Helix where the system doesn't ask Helix first (a PC): each project window
 *  asks about its unsaved changes, then Helix ends. */
export const quit = () => void invoke("quit");

/** Run `canClose` whenever the window is about to close (red button, ⌘W, ⌘Q). A window
 *  that stays open while Helix quits stops the quitting. */
export function onCloseRequested(canClose: () => Promise<boolean>) {
  if (!isNative) return () => {};
  const off = win().onCloseRequested(async (event) => {
    if (await canClose()) return;
    event.preventDefault();
    void invoke("cancel_quit");
  });
  return () => void off.then((f) => f());
}

/** The accent color chosen in System Settings ▸ Appearance (#RRGGBB), or null. */
export const accentColor = () => (isNative ? invoke<string | null>("accent_color") : Promise.resolve(null));

/** The text on the clipboard, read for a command of Helix's own (a paste gets it with its
 *  event); in a browser, as it allows. */
export const clipboardText = () =>
  isNative ? invoke<string | null>("clipboard_text") : navigator.clipboard.readText().catch(() => null);

// One request at a time: two sent together may reach the shell in either order, and a
// wheel shown after it was taken away would spin for ever.
let spinner = Promise.resolve();

/** macOS's spinning wheel over this window, centered at `at` (x, y from its top left); null takes it away. */
export function setSpinner(at: [number, number] | null) {
  spinner = spinner.then(() => invoke<void>("set_spinner", { at })).catch(() => {});
}

/** Helix's website, GitHub page, releases or Buy Me a Coffee page, in the default browser. */
export const openLink = (link: "website" | "github" | "releases" | "coffee") => void invoke("open_link", { link });

/** How narrow this window can be made; one narrower widens, staying on its screen. */
export function setMinWidth(width: number) {
  if (isNative) void invoke("set_min_width", { width });
}

/** Calls `handler` now and whenever the window enters or leaves full screen, or is maximized
 *  (zoomed, on a Mac) or brought back. */
export function onFillChange(handler: (fullscreen: boolean, maximized: boolean) => void) {
  if (!isNative) return () => {};
  const check = () => void invoke<[boolean, boolean]>("fills_screen").then(([f, m]) => handler(f, m));
  check();
  const off = win().onResized(check);
  return () => void off.then((f) => f());
}

/** View ▸ Full Screen where the system has no such item (a PC). */
export const toggleFullScreen = async () => win().setFullscreen(!(await win().isFullscreen()));

/** Calls `handler` now and whenever the window comes to the front or goes behind another. */
export function onFocusChange(handler: (focused: boolean) => void) {
  if (!isNative) return () => {};
  // Listening first, then asking: a window focused between the two (Windows) is never missed.
  const off = win().onFocusChanged(({ payload }) => handler(payload));
  void off.then(() => win().isFocused()).then(handler);
  return () => void off.then((f) => f());
}

export type Theme = "system" | "light" | "dark";

/** The appearance of every window. */
export function setTheme(theme: Theme) {
  if (isNative) void setAppTheme(theme === "system" ? null : theme);
}

// ── Projects ───────────────────────────────────────────────────────────
// Each project has its own window. The shell knows which window holds which
// file, so it decides where a project opens (see projects.rs, `Projects`).

/** What a window opens: the file to read (`from`; none: a blank project), the project's own
 *  file (`path`; none: a new document, like the sample, under `title` or its file's), and
 *  what to say of a recovery copy (see recovery.rs); its `path` is then there, maybe changed. */
export type Opening = {
  from: string | null;
  path: string | null;
  title: string | null;
  notice: "recovered" | "set-aside" | null;
};

/** Keeps `text`, the project with its unsaved changes, as this window's recovery copy. */
export const writeCopy = (text: string) =>
  isNative ? invoke("write_copy", new TextEncoder().encode(text)) : Promise.resolve();

/** Shows in the Finder the copies Helix couldn't open. */
export const showSetAside = () => void invoke("show_set_aside");

/** Why projects didn't open: a file that is gone (moved or deleted since), or a window that
 *  couldn't be made. */
export type OpenFailure = { kind: "gone"; path: string } | { kind: "failed"; message: string };

/** Opens projects: in their window if they're open, in this one if it's blank, else in new
 *  ones. Rejects with an `OpenFailure`; a file gone opens nothing. */
export const openProjects = (paths: string[]) => invoke("open_projects", { paths });

/** Whether another window holds the project file at `path`. */
export const openElsewhere = (path: string) => invoke<boolean>("open_elsewhere", { path });

/** True for the first window that asks in this launch: the one that checks for updates. */
export const firstLaunchCheck = () => (isNative ? invoke<boolean>("first_launch_check") : Promise.resolve(false));

/** The sample project, which ships inside the app, as a new document. */
export const openSample = () => invoke("open_sample");

/** A new window with a new project. */
export const newProject = () => invoke("new_project");

/** File ▸ Open…: the Open panel, then the chosen project opens as `openProjects` decides. */
export const chooseProject = () => invoke("choose_project");

/** In the engine window: calls `handler` when the last project window has closed. */
export function onNoWindows(handler: () => void) {
  if (!isNative) return () => {};
  const off = getCurrentWebviewWindow().listen("no-windows", handler);
  return () => void off.then((f) => f());
}

/** Calls `handler` with what this window should open: once its page is ready, and
 *  whenever the shell gives it more (⌘O, Open Recent, the Finder, the Dock). */
export function onOpening(handler: (opening: Opening) => void) {
  if (!isNative) return () => {};
  const take = () => invoke<Opening | null>("take_opening").then((opening) => opening && handler(opening));
  // Listening first: an opening given while this window takes the first is not lost.
  const off = getCurrentWebviewWindow().listen("opening", take);
  void off.then(take);
  return () => void off.then((f) => f());
}

/** Calls `handler` with the files dropped on the window, and where (px of the page). */
export function onDrop(handler: (paths: string[], at: { x: number; y: number }) => void) {
  if (!isNative) return () => {};
  const off = getCurrentWebviewWindow().onDragDropEvent(({ payload }) => {
    if (payload.type !== "drop") return;
    const { x, y } = payload.position.toLogical(devicePixelRatio);
    handler(payload.paths, { x, y });
  });
  return () => void off.then((f) => f());
}

// ── Menus ──────────────────────────────────────────────────────────────

export type MenuItems = NonNullable<MenuOptions["items"]>;

// The menu bar is made once, then changed in place: macOS redraws it, a flash across the
// screen, only when the menus themselves are replaced, as when another window (or the
// engine) set its own, which it tells every window. A menu whose items keep their kinds
// and order gets its items' words, states and shortcuts set one by one; one whose items
// changed gets them anew. An item's action is found by its place at the moment it is
// chosen, so it is always the latest.
type Spec = {
  text?: string;
  item?: unknown;
  items?: Spec[];
  action?: () => void;
  enabled?: boolean;
  checked?: boolean;
  accelerator?: string;
};
type Live = { menu: Menu; specs: Spec[]; shown: boolean };
let live: Live | null = null;
const MENU_BAR = "menu-bar";
if (isNative)
  void listen<string>(MENU_BAR, ({ payload }) => {
    if (live && payload !== win().label) live.shown = false;
  });
const actions = new Map<string, () => void>();
// One menu bar is set at a time, in the order asked: an earlier one, slower, never ends up
// over a later one. Context menus wait their turn too: while one is open Tauri holds its
// menus' lock, so a menu bar changed then would wait on it forever (Helix hung).
let menuWork: Promise<void> = Promise.resolve();
const inTurn = (work: () => Promise<void>) => (menuWork = menuWork.then(work, work));

/** What can't change in place: its kind, its predefined item, its items' shapes. */
const shape = (s: Spec): string =>
  s.item !== undefined
    ? `item ${JSON.stringify(s.item)} ${s.text ?? ""}`
    : s.items
      ? `menu(${s.items.map(shape).join(",")})`
      : s.checked === undefined
        ? "text"
        : "check";
const sameShapes = (a: Spec[], b: Spec[]) => a.length === b.length && a.every((s, i) => shape(s) === shape(b[i]));

/** A menu's words: "&" said twice, as one alone is taken for a keyboard mark. */
const words = (text: string) => text.replaceAll("&", "&&");

/** `items` as made, their actions found at `path` when chosen. */
const routed = (items: Spec[], path: string): Spec[] =>
  items.map((s, i) => {
    const at = `${path}/${i}`;
    if (s.text) s = { ...s, text: words(s.text) };
    if (s.items) return { ...s, items: routed(s.items, at) };
    return s.action ? { ...s, action: () => actions.get(at)?.() } : s;
  });
function keepActions(items: Spec[], path: string) {
  items.forEach((s, i) => {
    if (s.items) keepActions(s.items, `${path}/${i}`);
    else if (s.action) actions.set(`${path}/${i}`, s.action);
  });
}

/** Menu `menu`, showing `before`, made to show `after`. */
async function update(menu: Menu | Submenu, before: Spec[], after: Spec[], path: string) {
  if (!sameShapes(before, after)) {
    for (const old of await menu.items()) {
      await menu.remove(old);
      void old.close();
    }
    return menu.append(routed(after, path) as never);
  }
  const items = await menu.items();
  for (const [i, s] of after.entries()) {
    const was = before[i];
    const item = items[i] as Submenu & CheckMenuItem;
    if (s.item !== undefined) continue;
    if (s.text !== was.text) await item.setText(words(s.text ?? ""));
    if ((s.enabled ?? true) !== (was.enabled ?? true)) await item.setEnabled(s.enabled ?? true);
    if (s.items) await update(item, was.items!, s.items, `${path}/${i}`);
    else {
      if (s.checked !== undefined && s.checked !== was.checked) await item.setChecked(s.checked);
      if (s.accelerator !== was.accelerator) await item.setAccelerator(s.accelerator ?? null);
    }
  }
}

/** Sets the app's menu bar: `menus`, then Window and Help, which macOS fills with the open
 *  windows and its menu search. */
export function installMenuBar(menus: MenuItems, windowItems: MenuItems, helpItems: MenuItems): Promise<void> {
  if (!isNative) return Promise.resolve();
  const specs = [
    ...(menus as Spec[]),
    { text: "Window", items: windowItems as Spec[] },
    { text: "Help", items: helpItems as Spec[] },
  ];
  const install = async () => {
    actions.clear();
    keepActions(specs, "");
    const titles = (all: Spec[]) => all.map((s) => s.text).join("\n");
    if (live?.shown && titles(live.specs) === titles(specs)) {
      const menus = await live.menu.items();
      for (const [i, s] of specs.entries()) await update(menus[i] as Submenu, live.specs[i].items!, s.items!, `/${i}`);
      live.specs = specs;
      return;
    }
    const menu = await Menu.new({ items: routed(specs, "") as never });
    if (macMenus) {
      await menu.setAsAppMenu();
      const [windows, help] = (await menu.items()).slice(-2) as Submenu[];
      await windows.setAsWindowsMenuForNSApp();
      await help.setAsHelpMenuForNSApp();
    } else await menu.setAsWindowMenu();
    void live?.menu.close();
    live = { menu, specs, shown: true };
    if (macMenus) void emit(MENU_BAR, win().label);
  };
  return inTurn(install);
}

// On a PC, a page with the keyboard keeps it from its window's menu bar: the shortcuts the page
// didn't take are run from here (Ctrl+⌫ in a text stays its own).
if (isNative && !macMenus)
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || (e.key === "Backspace" && typedIn(e.target))) return;
    const all = (specs: Spec[]): Spec[] => specs.flatMap((s) => (s.items ? all(s.items) : s));
    const chosen = all(live?.specs ?? []).find((s) => s.action && s.accelerator && isShortcut(e, s.accelerator));
    if (!chosen) return;
    e.preventDefault();
    if (chosen.enabled !== false) chosen.action!();
  });

/** A menu item's picture: RGBA pixels, shown 18 points high (36 pixels on Retina). */
export type Picture = { rgba: Uint8Array; width: number; height: number };
type PictureItem = { text: string; icon: Picture; action: () => void };
type PopupItem = MenuItems[number] | PictureItem | { text: string; items: PopupItem[] };
const isPicture = (icon: unknown): icon is Picture =>
  typeof icon === "object" && icon !== null && (icon as Picture).rgba instanceof Uint8Array;

// macOS leaves 8 points more right of a menu's pictures than left of them (room for key
// equivalents): in a menu of pictures alone, each gets that much more on its left
// (16 pixels on Retina), so it shows centered.
const CENTERING = 16;

/** `picture` with `by` transparent pixels more on its left. */
function shifted({ rgba, width, height }: Picture, by: number): Picture {
  const wider = new Uint8Array((width + by) * height * 4);
  for (let y = 0; y < height; y++) {
    wider.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), (y * (width + by) + by) * 4);
  }
  return { rgba: wider, width: width + by, height };
}

/** Shows a native context menu at the pointer, or `at` a point of the window (under the
 *  button it drops from); the call returns once it has closed. An item may show a picture
 *  before its text, in a submenu too. The item chosen acts once the menu has closed: an
 *  Open panel asked for while macOS closes it never shows. */
export async function popupMenu(items: PopupItem[], at?: { x: number; y: number }) {
  if (!isNative) return;
  const images: Image[] = [];
  let shown = true;
  const chosen: (() => void)[] = [];
  const later =
    <T>(action: (id: T) => void) =>
    (id: T) =>
      shown ? chosen.push(() => action(id)) : action(id);
  // Each picture becomes an image the menu can show, freed once it has closed; in a menu
  // of pictures alone (as macos/mod.rs tells them: no text; separators aside), centered.
  const withImages = async (list: PopupItem[]): Promise<MenuItems> => {
    const picture = (item: PopupItem) => item.text === "" && "icon" in item && isPicture(item.icon);
    const alone = list.every((item) => !("text" in item) || picture(item));
    return Promise.all(
      list.map(async (item) => {
        if (typeof item.text === "string") item = { ...item, text: words(item.text) } as PopupItem;
        if ("action" in item && typeof item.action === "function") item = { ...item, action: later(item.action) };
        if ("icon" in item && isPicture(item.icon)) {
          const picture = alone ? shifted(item.icon, CENTERING) : item.icon;
          const image = await Image.new(picture.rgba, picture.width, picture.height);
          images.push(image);
          return { ...item, icon: image };
        }
        if ("items" in item && Array.isArray(item.items)) {
          return { ...item, items: await withImages(item.items as PopupItem[]) };
        }
        return item;
      }),
    ) as Promise<MenuItems>;
  };
  return inTurn(async () => {
    const menu = await Menu.new({ items: await withImages(items) });
    await menu.popup(at && new LogicalPosition(at.x, at.y));
    await menu.close();
    for (const image of images) void image.close();
    shown = false;
    for (const act of chosen) act();
  });
}
