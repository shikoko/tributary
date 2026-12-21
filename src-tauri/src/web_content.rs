//! The window's page runs in a process of its own: WebKit's web content process on macOS and
//! Linux, WebView2's renderer on Windows. When that process stops (it crashed, or ran out of
//! memory), Tributary goes on, but the window is left empty, or with the web view's own error
//! page on Windows. It's loaded again, noted in the problems log and said once it's back, and
//! left alone if it keeps happening.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::problems;

/// The window was loaded again, and the interface hasn't said so yet.
static LOADED_AGAIN: AtomicBool = AtomicBool::new(false);
/// When it was, lately, to stop if it keeps happening.
static RELOADS: Mutex<Vec<Instant>> = Mutex::new(Vec::new());
/// More than this many reloads in a minute, and the window is left as it is.
const MAX_RELOADS: usize = 3;

/// The process stopped: note it, with `why` when the system says, and load the window again.
pub fn stopped(why: Option<&str>, load_again: impl FnOnce() -> tauri::Result<()>) {
    problems::note(&describe_stop(why));
    // macOS writes a crash report a few seconds later, if it crashed (rather than being
    // stopped for using too much memory): copy it once it's there.
    #[cfg(target_os = "macos")]
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(20));
        problems::save_crash_reports();
    });
    if !may_load_again() {
        problems::note("not loading the window again: it stopped too often in the last minute");
        return;
    }
    problems::note("loading the window again");
    LOADED_AGAIN.store(true, Ordering::Relaxed);
    if let Err(error) = load_again() {
        problems::note(&format!("couldn't load the window again: {error}"));
    }
}

/// Whether the window was loaded again, once: for the interface to say so when it's back.
pub fn take_loaded_again() -> bool {
    LOADED_AGAIN.swap(false, Ordering::Relaxed)
}

/// Whether to load the window again now: not when that already happened a few times in the
/// last minute.
fn may_load_again() -> bool {
    let Ok(mut reloads) = RELOADS.lock() else {
        return false;
    };
    let now = Instant::now();
    reloads.retain(|at| now.duration_since(*at) < Duration::from_secs(60));
    if reloads.len() >= MAX_RELOADS {
        return false;
    }
    reloads.push(now);
    true
}

/// The process stopping, as a line of the log: "the window's web content process stopped (it
/// crashed), so the window was empty".
fn describe_stop(why: Option<&str>) -> String {
    let why = why.map(|why| format!(" ({why})")).unwrap_or_default();
    format!("the window's web content process stopped{why}, so the window was empty")
}

/// On Linux and Windows, listen to each window's web view for its process stopping: Tauri only
/// tells of it on macOS (see `run`).
#[cfg(not(target_os = "macos"))]
pub fn watch(app: &tauri::AppHandle) {
    use tauri::Manager;
    for window in app.webview_windows().values() {
        let listening = window.with_webview(|webview| {
            if let Err(error) = system::listen(&webview) {
                not_listening(&error);
            }
        });
        if let Err(error) = listening {
            not_listening(&error);
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn not_listening(error: &dyn std::fmt::Display) {
    problems::note(&format!(
        "can't tell when the window's web content process stops: {error}"
    ));
}

#[cfg(target_os = "linux")]
mod system {
    use tauri::webview::PlatformWebview;
    use webkit2gtk::{WebProcessTerminationReason as Reason, WebViewExt};

    pub fn listen(webview: &PlatformWebview) -> Result<(), std::convert::Infallible> {
        webview
            .inner()
            .connect_web_process_terminated(|view, reason| {
                super::stopped(why(reason), || {
                    view.reload();
                    Ok(())
                });
            });
        Ok(())
    }

    /// What WebKitGTK says of why the process stopped, for the problems log.
    pub fn why(reason: Reason) -> Option<&'static str> {
        match reason {
            Reason::Crashed => Some("it crashed"),
            Reason::ExceededMemoryLimit => Some("it went over its memory limit"),
            _ => None,
        }
    }
}

// WebView2's own interface has no other way in.
#[cfg(windows)]
#[allow(unsafe_code)]
mod system {
    use tauri::webview::PlatformWebview;
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::ProcessFailedEventHandler;
    use windows::core::{Interface, Result};

    pub fn listen(webview: &PlatformWebview) -> Result<()> {
        let mut token = 0;
        // SAFETY: called on the window's own thread (with_webview), as WebView2 wants.
        unsafe {
            webview.controller().CoreWebView2()?.add_ProcessFailed(
                &ProcessFailedEventHandler::create(Box::new(|view, failed| {
                    if let (Some(view), Some(failed)) = (view, failed)
                        && let Some(reason) = page_stopped(&failed)?
                    {
                        super::stopped(why(reason), || {
                            view.Reload()
                                .map_err(|error| std::io::Error::other(error).into())
                        });
                    }
                    Ok(())
                })),
                &mut token,
            )
        }
    }

    /// Why the page's own process stopped, if that's the one that did: WebView2 also tells of
    /// ones it starts again by itself (graphics, sound), and of a page that's only slow.
    ///
    /// # Safety
    /// `failed` is used on the thread WebView2 gave it on.
    unsafe fn page_stopped(
        failed: &ICoreWebView2ProcessFailedEventArgs,
    ) -> Result<Option<COREWEBVIEW2_PROCESS_FAILED_REASON>> {
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        let mut reason = COREWEBVIEW2_PROCESS_FAILED_REASON::default();
        // SAFETY: both are written to before the calls return.
        unsafe {
            failed.ProcessFailedKind(&mut kind)?;
            if kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                return Ok(None);
            }
            // Older versions of WebView2 don't say why.
            if let Ok(failed) = failed.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
                failed.Reason(&mut reason)?;
            }
        }
        Ok(Some(reason))
    }

    /// What WebView2 says of why the process stopped, for the problems log.
    pub fn why(reason: COREWEBVIEW2_PROCESS_FAILED_REASON) -> Option<&'static str> {
        match reason {
            COREWEBVIEW2_PROCESS_FAILED_REASON_CRASHED => Some("it crashed"),
            COREWEBVIEW2_PROCESS_FAILED_REASON_OUT_OF_MEMORY => Some("it ran out of memory"),
            COREWEBVIEW2_PROCESS_FAILED_REASON_TERMINATED => Some("it was ended"),
            COREWEBVIEW2_PROCESS_FAILED_REASON_LAUNCH_FAILED => Some("it didn't start"),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_why_the_window_was_empty() {
        assert_eq!(
            describe_stop(Some("it crashed")),
            "the window's web content process stopped (it crashed), so the window was empty"
        );
        assert_eq!(
            describe_stop(None),
            "the window's web content process stopped, so the window was empty"
        );
    }

    #[test]
    fn loads_the_window_again_until_it_keeps_happening() {
        assert!(!take_loaded_again(), "nothing happened yet");
        let mut reloads = 0;
        for _ in 0..5 {
            stopped(None, || {
                reloads += 1;
                Ok(())
            });
        }
        assert_eq!(reloads, MAX_RELOADS);
        // Said once.
        assert!(take_loaded_again());
        assert!(!take_loaded_again());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn knows_why_webkit_stopped() {
        use webkit2gtk::WebProcessTerminationReason as Reason;
        for (reason, why) in [
            (Reason::Crashed, Some("it crashed")),
            (
                Reason::ExceededMemoryLimit,
                Some("it went over its memory limit"),
            ),
            (Reason::TerminatedByApi, None),
        ] {
            assert_eq!(system::why(reason), why);
        }
    }

    #[cfg(windows)]
    #[test]
    fn knows_why_webview2_stopped() {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        for (reason, why) in [
            (
                COREWEBVIEW2_PROCESS_FAILED_REASON_CRASHED,
                Some("it crashed"),
            ),
            (
                COREWEBVIEW2_PROCESS_FAILED_REASON_OUT_OF_MEMORY,
                Some("it ran out of memory"),
            ),
            (COREWEBVIEW2_PROCESS_FAILED_REASON_UNEXPECTED, None),
        ] {
            assert_eq!(system::why(reason), why);
        }
    }
}
