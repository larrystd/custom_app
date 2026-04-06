package services

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
)

const qwenAPIURL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
const qwenModel = "qwen3.5-flash"

// Message represents a single chat turn
type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// ChatRequest is the request body sent by the frontend
type ChatRequest struct {
	Messages []Message `json:"messages" binding:"required"`
	Model    string    `json:"model"` // optional, falls back to default
}

// ChatResponse is returned to the frontend (non-streaming)
type ChatResponse struct {
	Reply string `json:"reply"`
	Model string `json:"model"`
}

type openAIRequest struct {
	Model          string    `json:"model"`
	Messages       []Message `json:"messages"`
	Stream         bool      `json:"stream"`
	EnableThinking bool      `json:"enable_thinking"` // Qwen3 thinking mode — false = faster, direct output
}

// AIService handles calls to Qwen API (OpenAI-compatible)
type AIService struct {
	apiKey     string
	httpClient *http.Client
}

func NewAIService() *AIService {
	return &AIService{
		apiKey:     os.Getenv("QWEN_API_KEY"),
		httpClient: &http.Client{}, // no timeout — streaming keeps connection alive
	}
}

func (s *AIService) buildRequest(messages []Message, stream bool, model string) (*http.Request, error) {
	if model == "" {
		model = qwenModel
	}
	allMessages := append([]Message{
		{Role: "system", Content: "You are a helpful assistant embedded in a personal dashboard. Support both English and Chinese. " +
			"Format responses in proper Markdown: " +
			"- Each heading (## or ###) must be on its OWN line, preceded by a blank line. " +
			"- Each bullet point (- item) must be on its own line. " +
			"- Do NOT place ## or ### inline within a sentence. " +
			"- Use **bold** for emphasis, never place it at the start of a heading line. " +
			"- Separate sections with a blank line. Be concise and well-structured."},
	}, messages...)

	payload, err := json.Marshal(openAIRequest{
		Model:          model,
		Messages:       allMessages,
		Stream:         stream,
		EnableThinking: false, // disable deep-reasoning phase for faster first-token latency
	})
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequest(http.MethodPost, qwenAPIURL, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+s.apiKey)
	return req, nil
}

// StreamChat calls Qwen with stream=true and calls onChunk for each token.
// onChunk receives incremental text; returns error if the stream fails.
func (s *AIService) StreamChat(messages []Message, model string, onChunk func(text string)) error {
	if s.apiKey == "" {
		return fmt.Errorf("QWEN_API_KEY is not set")
	}

	req, err := s.buildRequest(messages, true, model)
	if err != nil {
		return fmt.Errorf("failed to build request: %w", err)
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("failed to call Qwen API: %w", err)
	}
	defer resp.Body.Close()

	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			break
		}

		var chunk struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}
		if len(chunk.Choices) > 0 && chunk.Choices[0].Delta.Content != "" {
			onChunk(chunk.Choices[0].Delta.Content)
		}
	}
	return scanner.Err()
}

// Chat is the non-streaming fallback (kept for compatibility)
func (s *AIService) Chat(messages []Message, model string) (*ChatResponse, error) {
	if s.apiKey == "" {
		return nil, fmt.Errorf("QWEN_API_KEY is not set")
	}

	req, err := s.buildRequest(messages, false, model)
	if err != nil {
		return nil, fmt.Errorf("failed to build request: %w", err)
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call Qwen API: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	var result struct {
		Model   string `json:"model"`
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Error *struct {
			Message string `json:"message"`
			Code    string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, fmt.Errorf("failed to parse response: %w", err)
	}
	if result.Error != nil {
		return nil, fmt.Errorf("Qwen API error (%s): %s", result.Error.Code, result.Error.Message)
	}
	if len(result.Choices) == 0 {
		return nil, fmt.Errorf("empty response")
	}
	return &ChatResponse{Reply: result.Choices[0].Message.Content, Model: result.Model}, nil
}
