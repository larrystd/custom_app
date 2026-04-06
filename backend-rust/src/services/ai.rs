use futures::stream::Stream;
use serde::{Deserialize, Serialize};

const QWEN_API_URL: &str = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const QWEN_MODEL: &str = "qwen3.5-flash";

const SYSTEM_PROMPT: &str = "You are a helpful assistant embedded in a personal dashboard. Support both English and Chinese. \
Format responses in proper Markdown: \
- Each heading (## or ###) must be on its OWN line, preceded by a blank line. \
- Each bullet point (- item) must be on its own line. \
- Do NOT place ## or ### inline within a sentence. \
- Use **bold** for emphasis, never place it at the start of a heading line. \
- Separate sections with a blank line. Be concise and well-structured.";

/// A single chat turn.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub role: String,
    pub content: String,
}

/// Request body sent by the frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatRequest {
    pub messages: Vec<Message>,
    #[serde(default)]
    pub model: Option<String>,
}

#[derive(Serialize)]
struct OpenAIRequest {
    model: String,
    messages: Vec<Message>,
    stream: bool,
    enable_thinking: bool,
}

/// AIService handles calls to Qwen API (OpenAI-compatible).
#[derive(Clone)]
pub struct AIService {
    api_key: String,
    /// A client without timeout for streaming connections.
    stream_client: reqwest::Client,
}

impl AIService {
    pub fn new(_client: reqwest::Client) -> Self {
        let api_key = std::env::var("QWEN_API_KEY").unwrap_or_default();
        let stream_client = reqwest::Client::builder()
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self { api_key, stream_client }
    }

    fn build_messages(&self, messages: Vec<Message>) -> Vec<Message> {
        let mut all = vec![Message {
            role: "system".to_string(),
            content: SYSTEM_PROMPT.to_string(),
        }];
        all.extend(messages);
        all
    }

    fn resolve_model(&self, model: &Option<String>) -> String {
        match model {
            Some(m) if !m.is_empty() => m.clone(),
            _ => QWEN_MODEL.to_string(),
        }
    }

    /// Stream chat response as a stream of String chunks (incremental text tokens).
    pub fn stream_chat(
        &self,
        messages: Vec<Message>,
        model: Option<String>,
    ) -> impl Stream<Item = Result<String, String>> + Send + 'static {
        let api_key = self.api_key.clone();
        let client = self.stream_client.clone();
        let resolved_model = self.resolve_model(&model);
        let all_messages = self.build_messages(messages);

        async_stream::try_stream! {
            if api_key.is_empty() {
                Err("QWEN_API_KEY is not set".to_string())?;
                return;
            }

            let payload = OpenAIRequest {
                model: resolved_model,
                messages: all_messages,
                stream: true,
                enable_thinking: false,
            };

            let resp = client
                .post(QWEN_API_URL)
                .header("Content-Type", "application/json")
                .header("Authorization", format!("Bearer {}", api_key))
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("failed to call Qwen API: {}", e))?;

            let mut stream = resp.bytes_stream();
            let mut buffer = String::new();

            use futures::StreamExt;
            while let Some(chunk_result) = stream.next().await {
                let chunk = chunk_result.map_err(|e| format!("stream read error: {}", e))?;
                buffer.push_str(&String::from_utf8_lossy(&chunk));

                // Process complete lines from buffer
                while let Some(newline_pos) = buffer.find('\n') {
                    let line = buffer[..newline_pos].trim().to_string();
                    buffer = buffer[newline_pos + 1..].to_string();

                    if !line.starts_with("data:") {
                        continue;
                    }
                    let data = line.trim_start_matches("data:").trim();
                    if data == "[DONE]" {
                        return;
                    }

                    // Parse JSON chunk
                    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(data) {
                        if let Some(content) = parsed
                            .get("choices")
                            .and_then(|c| c.get(0))
                            .and_then(|c| c.get("delta"))
                            .and_then(|d| d.get("content"))
                            .and_then(|c| c.as_str())
                        {
                            if !content.is_empty() {
                                yield content.to_string();
                            }
                        }
                    }
                }
            }
        }
    }

}
