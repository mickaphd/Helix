// The app's one R engine, in the hidden "engine" window (src/engine.ts): project windows
// send it R code and wait here for its result.
use std::{collections::HashMap, sync::Mutex};
use tauri::{
    async_runtime::{channel, Sender},
    AppHandle, Emitter, State,
};

/// An R result: a named numeric vector (non-finite values as null), or R's error.
type RResult = Result<HashMap<String, Option<f64>>, String>;

/// The app's one R engine runs in the hidden "engine" window (src/engine.ts).
/// Project windows send it R code (`eval_r`); each request waits here, by id, for
/// the engine's `r_result`. A request made before the engine listens, or lost when
/// its page reloads (Tauri reloads a page whose process macOS ended), is sent
/// again when the engine says it is ready.
#[derive(Default)]
pub struct REngine(Mutex<Requests>);

#[derive(Default)]
struct Requests {
    ready: bool,
    next_id: u64,
    waiting: HashMap<u64, (String, Sender<RResult>)>,
}

#[tauri::command]
pub async fn eval_r(app: AppHandle, engine: State<'_, REngine>, code: String) -> RResult {
    let (sender, mut receiver) = channel(1);
    {
        let mut requests = engine.0.lock().unwrap();
        requests.next_id += 1;
        let id = requests.next_id;
        if requests.ready {
            let _ = app.emit_to("engine", "r-eval", (id, &code));
        }
        requests.waiting.insert(id, (code, sender));
    }
    receiver.recv().await.unwrap_or_else(|| Err("R stopped unexpectedly.".into()))
}

#[tauri::command]
pub fn r_result(engine: State<REngine>, id: u64, values: Option<HashMap<String, Option<f64>>>, error: Option<String>) {
    if let Some((_, sender)) = engine.0.lock().unwrap().waiting.remove(&id) {
        let _ = sender.try_send(values.ok_or_else(|| error.unwrap_or_default()));
    }
}

#[tauri::command]
pub fn r_ready(app: AppHandle, engine: State<REngine>) {
    let mut requests = engine.0.lock().unwrap();
    requests.ready = true;
    for (id, (code, _)) in &requests.waiting {
        let _ = app.emit_to("engine", "r-eval", (id, code));
    }
}
