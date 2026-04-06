use std::convert::Infallible;
use std::time::Duration;

use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use futures::stream::Stream;
use futures::StreamExt;

/// Convert an AI text stream into an SSE response with delta/error/done events.
pub fn stream_to_sse(
    stream: impl Stream<Item = Result<String, String>> + Send + 'static,
    done_data: String,
) -> Response {
    let sse_stream = async_stream::stream! {
        let mut stream = std::pin::pin!(stream);
        while let Some(result) = stream.next().await {
            match result {
                Ok(text) => {
                    yield Ok::<_, Infallible>(Event::default().event("delta").data(text));
                }
                Err(e) => {
                    yield Ok(Event::default().event("error").data(e));
                    return;
                }
            }
        }
        yield Ok(Event::default().event("done").data(done_data));
    };

    Sse::new(sse_stream)
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(15)))
        .into_response()
}
