//! The commands the frontend calls. Each one is a thin wrapper: it runs the work on a
//! blocking thread (reading a repository or running git can take a while), and reports
//! progress and activity as events. Each is in the command list too (`list.rs`), which the
//! app's handler, the preview and the TypeScript types are made from.

mod app;
mod changing;
mod hosting;
mod list;
mod reading;

pub use app::*;
pub use changing::*;
pub use hosting::*;
pub use list::{APP_ONLY, camel, dispatch, handler};
#[cfg(test)]
pub(crate) use list::{signatures, visit_types};
pub use reading::*;

use crate::error::{Error, Result};

/// How many commits to load when the frontend doesn't ask for a specific amount.
const DEFAULT_LIMIT: usize = 10_000;

/// Run `work` on a thread that may block, without holding up the async runtime.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Error::Message(format!("The work stopped unexpectedly ({e})")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_in_the_work_comes_back_as_an_error() {
        let result = tauri::async_runtime::block_on(blocking(|| -> Result<()> {
            panic!("the texture's header is broken")
        }));
        let Err(Error::Message(message)) = result else {
            panic!("no error: {result:?}");
        };
        assert!(
            message.starts_with("The work stopped unexpectedly")
                && message.contains("the texture's header is broken"),
            "{message}"
        );
    }
}
