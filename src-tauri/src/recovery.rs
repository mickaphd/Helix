// Recovery copies: while a project has changes to save, its window copies it here every
// minute (use-document.ts), so a crash or a power cut loses a minute's work at most. One
// `.hlx` file per window ("project-3.hlx", in Helix's data folder, each copy over the last),
// deleted once its project is saved or its window closed. One still there at launch, or when
// a window's page starts again, is what was never saved: its window opens it.
use crate::files::write_atomically;
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

/// A copy opened, until its window writes a new one: "project-3.opened.hlx". Still there
/// the next time, Helix stopped as it opened it.
const OPENED: &str = ".opened.hlx";
const SET_ASIDE: &str = "Set Aside";

/// The copies' folder, taken by one Helix at a time (another running, from another place,
/// keeps none): the lock goes with it.
pub struct Copies {
    dir: PathBuf,
    _lock: fs::File,
}

/// What a copy says of its project (`Recovery`, project-file.ts).
#[derive(Deserialize, Default)]
struct Source {
    /// Its file, if it was saved once.
    path: Option<String>,
    title: String,
}

pub struct Copy {
    pub file: PathBuf,
    /// The project's file, if it is still there.
    pub path: Option<String>,
    pub title: String,
    pub state: State,
}

#[derive(Debug, PartialEq)]
pub enum State {
    Kept,
    /// Its project's file has changed, moved or gone since: saving must ask where.
    FileChanged,
    /// Helix already stopped as it opened this copy: it is left in `SET_ASIDE`.
    SetAside,
}

impl Copies {
    pub fn open(dir: PathBuf) -> Option<Self> {
        fs::create_dir_all(&dir).ok()?;
        let lock = fs::File::create(dir.join("lock")).ok()?;
        lock.try_lock().ok()?;
        Some(Copies { dir, _lock: lock })
    }

    /// The numbers of the windows ("project-3") whose project was never saved, in order.
    pub fn left(&self) -> Vec<u32> {
        let files = fs::read_dir(&self.dir).into_iter().flatten().flatten();
        let number =
            |f: fs::DirEntry| f.file_name().to_str()?.strip_prefix("project-")?.split('.').next()?.parse().ok();
        let mut numbers: Vec<u32> = files.filter_map(number).collect();
        numbers.sort();
        numbers.dedup();
        numbers
    }

    fn file(&self, label: &str) -> PathBuf {
        self.dir.join(format!("{label}.hlx"))
    }

    fn opened(&self, label: &str) -> PathBuf {
        self.dir.join(format!("{label}{OPENED}"))
    }

    pub fn write(&self, label: &str, data: &[u8]) -> Result<(), String> {
        write_atomically(&self.file(label), data)?;
        let _ = fs::remove_file(self.opened(label));
        Ok(())
    }

    pub fn delete(&self, label: &str) {
        let _ = fs::remove_file(self.file(label));
        let _ = fs::remove_file(self.opened(label));
    }

    /// A copy opened whose window closes, or Helix quits, before it was read: it is to open
    /// again, as nothing went wrong.
    pub fn put_back(&self, label: &str) {
        let (file, opened) = (self.file(label), self.opened(label));
        if !file.exists() {
            let _ = fs::rename(opened, file);
        }
    }

    /// The copy the window `label` left, to open.
    pub fn take(&self, label: &str) -> Option<Copy> {
        let (file, opened) = (self.file(label), self.opened(label));
        let retried = !file.exists();
        if !retried {
            fs::rename(&file, &opened).ok()?;
        }
        let Source { path, title } = source(&opened)?;
        let title = if title.is_empty() { "Untitled".into() } else { title };
        let saved_once = path.is_some();
        let path = path.filter(|p| Path::new(p).is_file());
        if retried {
            let aside = self.set_aside();
            fs::create_dir_all(&aside).ok()?;
            let name = title.replace('/', "-");
            let mut file = aside.join(format!("{name}.hlx"));
            for n in 2.. {
                if !file.exists() {
                    break;
                }
                file = aside.join(format!("{name} {n}.hlx")); // never over another
            }
            fs::rename(&opened, &file).ok()?;
            return Some(Copy { file, path, title, state: State::SetAside });
        }
        let date = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok();
        let unchanged = path.as_ref().is_some_and(|p| date(Path::new(p)) <= date(&opened));
        let state = if saved_once && !unchanged { State::FileChanged } else { State::Kept };
        Some(Copy { file: opened, path: path.filter(|_| unchanged), title, state })
    }

    pub fn set_aside(&self) -> PathBuf {
        self.dir.join(SET_ASIDE)
    }
}

/// None if there is no such file; a copy that can't be read is still a copy.
fn source(file: &Path) -> Option<Source> {
    #[derive(Deserialize)]
    struct Copied {
        recovery: Source,
    }
    let text = fs::read(file).ok()?;
    Some(serde_json::from_slice::<Copied>(&text).map(|c| c.recovery).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::{Copies, State};
    use std::{fs, path::PathBuf, thread::sleep, time::Duration};

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("helix-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn copy_of(path: Option<&str>, title: &str) -> Vec<u8> {
        serde_json::json!({ "app": "helix", "recovery": { "path": path, "title": title } }).to_string().into_bytes()
    }

    #[test]
    fn a_copy_is_opened_once_then_set_aside() {
        let dir = folder("copies");
        let project = dir.join("Data.hlx").to_string_lossy().into_owned();
        fs::write(&project, "saved").unwrap();
        let copies = Copies::open(dir.join("Recovery")).unwrap();
        assert!(Copies::open(dir.join("Recovery")).is_none()); // one Helix at a time
        assert!(copies.take("project-3").is_none());
        copies.write("project-3", &copy_of(Some(&project), "Data")).unwrap();
        copies.write("project-3", &copy_of(Some(&project), "Data")).unwrap(); // over the last
        assert_eq!(copies.left(), [3]);
        let copy = copies.take("project-3").unwrap();
        assert_eq!((copy.state, copy.path.as_ref(), copy.title.as_str()), (State::Kept, Some(&project), "Data"));
        assert!(copy.file.is_file());
        // Copied again by its window: it opened well, and can be opened again.
        copies.write("project-3", &copy_of(Some(&project), "Data")).unwrap();
        assert_eq!(copies.take("project-3").unwrap().state, State::Kept);
        // Stopped again before that: the saved project opens, the copy is kept apart.
        assert_eq!(copies.left(), [3]);
        let copy = copies.take("project-3").unwrap();
        assert_eq!((copy.state, copy.path), (State::SetAside, Some(project)));
        assert_eq!(copy.file, copies.set_aside().join("Data.hlx"));
        assert!(copy.file.is_file() && copies.left().is_empty());
        // Another of the same name is kept beside it.
        copies.write("project-5", &copy_of(None, "Data")).unwrap();
        copies.take("project-5");
        assert_eq!(copies.take("project-5").unwrap().file, copies.set_aside().join("Data 2.hlx"));
        // Closed before it was read, a copy opens again.
        copies.write("project-6", &copy_of(None, "Data")).unwrap();
        copies.take("project-6");
        copies.put_back("project-6");
        assert_eq!(copies.take("project-6").unwrap().state, State::Kept);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_copy_never_goes_over_a_file_changed_since() {
        let dir = folder("changed");
        let project = dir.join("Data.hlx").to_string_lossy().into_owned();
        let copies = Copies::open(dir.join("Recovery")).unwrap();
        copies.write("project-1", &copy_of(Some(&project), "Data")).unwrap();
        sleep(Duration::from_millis(20));
        fs::write(&project, "a colleague's").unwrap();
        let copy = copies.take("project-1").unwrap();
        assert_eq!((copy.state, copy.path), (State::FileChanged, None));
        copies.write("project-2", &copy_of(Some("/gone/Data.hlx"), "Data")).unwrap();
        let copy = copies.take("project-2").unwrap();
        assert_eq!((copy.state, copy.path), (State::FileChanged, None));
        copies.write("project-4", &copy_of(None, "Untitled")).unwrap();
        assert_eq!(copies.take("project-4").unwrap().state, State::Kept);
        copies.delete("project-1");
        copies.delete("project-2");
        copies.delete("project-4");
        assert!(copies.left().is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }
}
