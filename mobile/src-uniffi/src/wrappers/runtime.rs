// Helper for running async work on the process tokio runtime.
//
// UniFFI's proc-macro mode wraps each `#[uniffi::export] async fn` in a
// `RustFuture` that is polled from a foreign thread (the JNI thread that
// resumed the Kotlin coroutine). The core crate's I/O is itself async and
// calls `tokio::spawn` internally; that requires a tokio runtime to be active
// on the polling thread, which JNI threads do not provide.
//
// `run_on_runtime` schedules the work on the process-static tokio runtime
// (installed by `rust_runtime()` in `crate::rust_runtime`) and bridges the
// result back through a oneshot. The returned future is `Send + 'static` and
// does not hold a non-`Send` `EnterGuard` across an `.await`, which is
// required by `uniffi::rust_future_new`. The spawned task runs on a runtime
// worker, so any `tokio::spawn` from inside the core finds a reactor.

use std::future::Future;

use crate::rust_runtime;

pub async fn run_on_runtime<F, T>(fut: F) -> T
where
    F: Future<Output = T> + Send + 'static,
    T: Send + 'static,
{
    let (tx, rx) = tokio::sync::oneshot::channel();
    rust_runtime().spawn(async move {
        let result = fut.await;
        let _ = tx.send(result);
    });
    rx.await.expect("runtime task cancelled")
}
