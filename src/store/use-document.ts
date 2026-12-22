import * as React from "react";
import { flushSync } from "react-dom";
import { useProjectStore, type ProjectNode } from "./use-project-store";
import { isEdited, sameContent, type Content } from "./project";
import {
  fileStamp,
  parseProjectFile,
  serializeProjectFile,
  PROJECT_FILE_EXTENSION,
  type ProjectIssue,
  type Recovery,
} from "./project-file";
import * as native from "../native";
import { DROP_IMAGES, isImage, located } from "../views/figures/images";
import { loadRecents, MAX_RECENTS, saveRecents } from "./recents";
import { openProjectsOrSay, sayGone } from "../menus";
import { fileName, fileTitle } from "../lib/paths";

const UNTITLED = "Untitled";

// Unsaved changes are copied every minute (recovery.rs), and a copy just opened soon after:
// that says Helix could open it.
const COPY_EVERY = 60_000;
const COPY_OPENED = 5_000;

/** What the toolbar's warnings say of a recovery copy. */
const notices: Record<NonNullable<native.Opening["notice"]> | "file-changed", (title: string) => ProjectIssue> = {
  recovered: () => ({ message: "Recovered after Helix closed unexpectedly: not saved yet" }),
  // Its project's file isn't the one it knew: a new document, so saving asks where.
  "file-changed": (title) => ({
    message: `Recovered after Helix closed unexpectedly: “${title}” has changed or moved since, so saving asks where`,
  }),
  "set-aside": (title) => ({ message: `Unsaved changes to “${title}” couldn't be opened`, setAside: true }),
};

const isProjectFile = (path: string) => path.toLowerCase().endsWith(`.${PROJECT_FILE_EXTENSION}`);

/**
 * The window's project, from opening to saving: what the shell gives it to open (a
 * file, the sample, a project still open when Helix last quit), files dropped on it,
 * Save / Save As, Open Recent, the title and unsaved-changes dot of the window, and the
 * Save / Don't Save / Cancel prompt when it closes, and the copy of unsaved changes a crash
 * would lose. Each project has its own window:
 * the shell decides where a project opens (native.openProjects).
 */
export function useDocument() {
  const store = useProjectStore();
  const latest = React.useRef(store);
  React.useEffect(() => {
    latest.current = store;
  });
  const [recents, setRecents] = React.useState(loadRecents);
  // The window's title while the project isn't saved anywhere.
  const [untitled, setUntitled] = React.useState(UNTITLED);
  // Other windows change the list too: this one reads it again when it comes to the front.
  React.useEffect(
    () =>
      native.onFocusChange((focused) => {
        if (!focused) return;
        const stored = loadRecents();
        setRecents((list) => (stored.join("\n") === list.join("\n") ? list : stored));
      }),
    [],
  );
  // Changed from the list kept, not this window's: projects opened together each add theirs.
  const keepRecents = (paths: string[]) => {
    saveRecents(paths);
    setRecents(paths);
  };
  const forgetRecent = (path: string) => keepRecents(loadRecents().filter((p) => p !== path));
  const addRecent = (path: string) =>
    keepRecents([path, ...loadRecents().filter((p) => p !== path)].slice(0, MAX_RECENTS));
  const clearRecents = () => keepRecents([]);

  const { filePath, isDirty } = store;
  const title = filePath ? fileTitle(filePath) : untitled;
  const blank = !filePath && !isDirty && untitled === UNTITLED;
  // Told again when an opening fails, so the shell doesn't keep the file it expected here.
  const typing = React.useRef(false);
  const report = () => {
    typing.current = false;
    native.setDocument(title, filePath, isDirty, blank);
  };
  React.useEffect(() => report(), [title, filePath, isDirty, blank]);

  // The project's file as this window last read or wrote it (`fileStamp`): a save over
  // another (a shared folder, another computer) asks first.
  const known = React.useRef<string | null>(null);
  const stampAt = (path: string) =>
    native.readText(path).then(fileStamp, (err) => (err === native.GONE ? native.GONE : "unread"));

  // The project as last copied: one that hasn't changed since isn't written again.
  const copied = React.useRef<Content | null>(null);
  const copy = () => {
    const s = latest.current.get();
    if (!isEdited(s) || sameContent(s, copied.current)) return;
    copied.current = s;
    native
      .writeCopy(serializeProjectFile(s, s.filePath, { path: s.filePath, title, stamp: known.current }))
      .catch(() => (copied.current = null)); // a full disk: tried again in a minute
  };

  // One save at a time, in order: two at once would share a temporary file.
  const saving = React.useRef<Promise<unknown>>(Promise.resolve());
  const save = (saveAs = false): Promise<boolean> => {
    const saved = saving.current.then(() => write(saveAs));
    saving.current = saved.catch(() => {});
    return saved;
  };
  const write = async (saveAs: boolean): Promise<boolean> => {
    const { filePath } = latest.current;
    const target =
      (!saveAs && filePath) ||
      (await native.pickSavePath(
        "Save Project",
        filePath ?? `${untitled}.${PROJECT_FILE_EXTENSION}`,
        "Helix Project",
        PROJECT_FILE_EXTENSION,
      ));
    if (!target) return false;
    if (target === filePath) {
      const now = await stampAt(target);
      const answer =
        now === known.current ? "save" : await native.askToOverwrite(fileName(target), now === native.GONE);
      if (answer !== "save") return answer === "save as" && write(true);
    }
    // Two windows on one file would each save over the other.
    if (target !== filePath && (await native.openElsewhere(target))) {
      const detail = `“${fileName(target)}” is open in another window. Close it first, or save under another name.`;
      await native.alert("Couldn't Save Project", detail, "error");
      return false;
    }
    // Read the project only now, after the dialog: edits made while it was open
    // must end up in the file (one made during the write itself stays unsaved).
    const s = latest.current.get();
    try {
      const text = serializeProjectFile(s, target);
      await native.writeFile(target, text);
      known.current = fileStamp(text);
      latest.current.markProjectSaved(target, s);
      addRecent(target);
      return true;
    } catch (err) {
      const name = fileName(target);
      await native.alert(
        "Couldn't Save Project",
        `“${name}” couldn't be saved there (${err}). Try another folder with Save As….`,
        "error",
      );
      return false;
    }
  };

  /** True when it's fine to discard the project (saved, or the user said so). */
  const confirmDiscard = async (): Promise<boolean> => {
    // What is being typed (a cell, a title) is kept first, as a click away does.
    flushSync(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    if (!latest.current.isDirty) return true;
    const answer = await native.askToSave();
    return answer === "save" ? save() : answer === "discard";
  };

  /** Opens the text of a file (`load`); fails when it isn't a project's. */
  const open = async (text: string, { path, title, notice }: native.Opening, from: string, notes: ProjectIssue[]) => {
    const isCopy = notice === "recovered";
    // Some editors of Windows start a text with a mark JSON doesn't take.
    const raw = JSON.parse(text.replace(/^\uFEFF/, ""));
    const parsed = parseProjectFile(raw);
    if ("error" in parsed) {
      if (isCopy) return location.reload();
      report();
      return native.alert("Couldn't Open Project", parsed.error, "error");
    }
    // A file changed as it was read (repaired, or from an older Helix) opens edited: saving
    // it keeps the project as it is now. The sample stays untitled, never to be saved.
    // What couldn't be read as it was is said by the toolbar's warnings (`Warnings`).
    const edited = isCopy || (parsed.updated && !!path);
    let stamp = fileStamp(text);
    if (isCopy) {
      const of = raw.recovery as Recovery;
      if (path) stamp = await stampAt(path);
      if (of.path && (!path || stamp !== of.stamp)) {
        path = null;
        notes.splice(0, 1, notices["file-changed"](title ?? UNTITLED));
      }
    }
    if (path) known.current = stamp;
    const nodes = path ? await located(parsed.project.nodes, path) : parsed.project.nodes;
    const issues = [...notes, ...parsed.issues];
    latest.current.loadProject({ ...parsed.project, nodes, filePath: path, edited, issues });
    if (path) addRecent(path);
    else setUntitled(title ?? fileTitle(from));
    if (isCopy) setTimeout(() => handlers.current.copy(), COPY_OPENED);
  };

  /** Opens in this window what the shell gives it. */
  const load = async (opening: native.Opening) => {
    const { from, title, notice } = opening;
    const notes = notice ? [notices[notice](title ?? UNTITLED)] : [];
    known.current = null;
    if (!from)
      return latest.current.loadProject({ ...latest.current.get(), filePath: null, edited: false, issues: notes });
    const isCopy = notice === "recovered";
    let text: string;
    try {
      text = await native.readText(from);
    } catch (err) {
      if (isCopy) return location.reload(); // it is then set aside
      report();
      if (err !== native.GONE)
        return native.alert("Couldn't Open Project", `“${fileName(from)}” couldn't be read (${err}).`, "error");
      // Gone since it was opened last: it leaves Open Recent too.
      forgetRecent(from);
      return sayGone(from);
    }
    await open(text, opening, from, notes).catch(() => {
      if (isCopy) return location.reload();
      report();
      return native.alert("Couldn't Open Project", "This file is damaged or isn't a valid Helix project.", "error");
    });
  };

  // Projects dropped open; images go on the figure in sight, if one is.
  const openPaths = (paths: string[], at: { x: number; y: number }) => {
    const projects = paths.filter(isProjectFile);
    const images = paths.filter(isImage);
    const placed =
      images.length > 0 &&
      !window.dispatchEvent(new CustomEvent(DROP_IMAGES, { cancelable: true, detail: { paths: images, at } }));
    if (projects.length + (placed ? images.length : 0) < paths.length)
      void native.alert("Can't Open File", "Helix opens .hlx project files, and places images on a figure.");
    if (projects.length) openProjectsOrSay(projects);
  };

  // Subscribed once; the handlers reach the current versions through this ref.
  const handlers = React.useRef({ confirmDiscard, load, openPaths, copy });
  React.useEffect(() => {
    handlers.current = { confirmDiscard, load, openPaths, copy };
  });
  React.useEffect(() => {
    if (!isDirty) return;
    const timer = setInterval(() => handlers.current.copy(), COPY_EVERY);
    return () => clearInterval(timer);
  }, [isDirty]);
  // Something typed and not kept yet isn't a change, but quitting must ask this page.
  React.useEffect(() => {
    const tell = (now: boolean) => () => {
      if (typing.current !== now) native.setTyping((typing.current = now));
    };
    const [on, off] = [tell(true), tell(false)];
    window.addEventListener("input", on);
    window.addEventListener("focusout", off);
    return () => {
      window.removeEventListener("input", on);
      window.removeEventListener("focusout", off);
    };
  }, []);
  React.useEffect(() => native.onCloseRequested(() => handlers.current.confirmDiscard()), []);
  React.useEffect(() => native.onDrop((paths, at) => handlers.current.openPaths(paths, at)), []);
  React.useEffect(() => native.onOpening((opening) => void handlers.current.load(opening)), []);

  return { save, recents, forgetRecent, clearRecents };
}

export type DocumentActions = ReturnType<typeof useDocument>;

/** Deletes a table (with its analyses and graphs), an analysis or a graph once the
 *  user confirms (Edit ▸ Undo brings it back). */
export async function removeWithConfirm(node: Pick<ProjectNode, "id" | "name" | "type">, remove: (id: string) => void) {
  const detail =
    node.type === "table" ? "Its analyses and graphs will be deleted too. You can undo this." : "You can undo this.";
  if (await native.confirmDelete(`Delete “${node.name}”?`, detail)) remove(node.id);
}
