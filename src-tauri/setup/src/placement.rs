//! Where the setup's window goes: the middle of the display Tributary's window was on.

use tauri::{AppHandle, Manager, PhysicalPosition, WebviewWindow};

use crate::{APP_ID, SIZE};

/// The middle of Tributary's window, in physical pixels, from where it saves its place
/// (tauri-plugin-window-state, in its settings folder). Tributary saves it just before an
/// update installs.
pub(super) fn app_window_middle(app: &AppHandle) -> Option<(i32, i32)> {
    let file = app
        .path()
        .config_dir()
        .ok()?
        .join(APP_ID)
        .join(".window-state.json");
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
    let main = saved.get("main")?;
    let number = |key: &str| main.get(key).and_then(serde_json::Value::as_i64);
    let x = number("x")? + number("width")? / 2;
    let y = number("y")? + number("height")? / 2;
    Some((i32::try_from(x).ok()?, i32::try_from(y).ok()?))
}

/// Put the window in the middle of the display Tributary's window was on: where it went, or
/// None when no display has that point now.
pub(super) fn center_on_display(
    window: &WebviewWindow,
    point: (i32, i32),
) -> tauri::Result<Option<(i32, i32)>> {
    let displays: Vec<Display> = window
        .available_monitors()?
        .iter()
        .map(|display| Display {
            x: display.position().x,
            y: display.position().y,
            width: display.size().width,
            height: display.size().height,
            scale: display.scale_factor(),
        })
        .collect();
    let place = middle_of_display(&displays, point);
    if let Some((x, y)) = place {
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(place)
}

/// A display: its place and size in physical pixels, and its scale.
#[derive(Debug, Clone, Copy)]
pub(super) struct Display {
    pub(super) x: i32,
    pub(super) y: i32,
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) scale: f64,
}

/// Where the window goes to be in the middle of the display that has `point` on it, or
/// None when no display has it (the one it was on isn't connected now). The window's size
/// there is its size in logical pixels (`SIZE`) at that display's scale, which it takes on
/// as it moves there; a hidden window's own measurements aren't reliable everywhere.
pub(super) fn middle_of_display(displays: &[Display], (x, y): (i32, i32)) -> Option<(i32, i32)> {
    let display = displays.iter().find(|display| {
        i64::from(x) >= i64::from(display.x)
            && i64::from(y) >= i64::from(display.y)
            && i64::from(x) < i64::from(display.x) + i64::from(display.width)
            && i64::from(y) < i64::from(display.y) + i64::from(display.height)
    })?;
    let middle = |start: i32, space: u32, length: f64| {
        start
            + ((f64::from(space) - length * display.scale) / 2.0)
                .max(0.0)
                .round() as i32
    };
    Some((
        middle(display.x, display.width, SIZE.0),
        middle(display.y, display.height, SIZE.1),
    ))
}
