package handlers

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	readability "github.com/go-shiori/go-readability"
	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// AIHandler handles AI chat HTTP endpoints
type AIHandler struct {
	service *services.AIService
}

func NewAIHandler(service *services.AIService) *AIHandler {
	return &AIHandler{service: service}
}

// AnalyzeNews fetches article content and streams AI analysis.
// POST /api/news/analyze  Body: {"url":"...", "title":"...", "model":"..."}
func (h *AIHandler) AnalyzeNews(c *gin.Context) {
	var req struct {
		URL       string `json:"url"`
		Title     string `json:"title"`
		Model     string `json:"model"`
		TitleOnly bool   `json:"title_only"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request: " + err.Error()})
		return
	}
	if req.URL == "" && req.Title == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "url or title required"})
		return
	}

	var bodyText, source string
	if !req.TitleOnly {
		bodyText, source = h.fetchArticleContent(req.URL, req.Title)
	}
	// Ensure at least Google search results are used
	if source == "" && req.Title != "" {
		snippets := fetchGoogleSnippets(req.Title)
		if len(snippets) > 100 {
			bodyText = truncate(snippets, 6000)
			source = "google"
		}
	}
	if source == "" {
		source = "google"
	}

	prompt := h.buildAnalysisPrompt(req.Title, bodyText, source)

	messages := []services.Message{
		{Role: "user", Content: prompt},
	}

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")

	model := req.Model
	c.Stream(func(w io.Writer) bool {
		err := h.service.StreamChat(messages, model, func(text string) {
			c.SSEvent("delta", text)
			c.Writer.Flush()
		})
		if err != nil {
			c.SSEvent("error", err.Error())
		} else {
			c.SSEvent("done", fmt.Sprintf(`{"model":"%s"}`, model))
		}
		c.Writer.Flush()
		return false
	})
}

// fetchArticleContent tries to extract article text from a URL.
// Returns (text, source) where source is "original", "google", or "".
func (h *AIHandler) fetchArticleContent(rawURL string, title string) (string, string) {
	if rawURL != "" {
		// 1. Try go-readability
		article, err := readability.FromURL(rawURL, 10*time.Second)
		if err == nil {
			text := strings.TrimSpace(article.TextContent)
			if len(text) > 200 && !isLikelyBoilerplate(text) {
				return truncate(text, 8000), "original"
			}
		}

		// 2. Fetch raw HTML and try multiple extraction strategies
		client := &http.Client{Timeout: 10 * time.Second}
		httpReq, _ := http.NewRequest("GET", rawURL, nil)
		httpReq.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
		resp, ferr := client.Do(httpReq)
		if ferr == nil {
			defer resp.Body.Close()
			bodyBytes, _ := io.ReadAll(resp.Body)
			html := string(bodyBytes)

			// 2a. Try extracting from ld+json (structured data, works on many JS-rendered sites)
			if text := extractLDJSON(html); len(text) > 200 {
				return truncate(text, 8000), "original"
			}

			// 2b. Try extracting from __NEXT_DATA__ (Next.js sites)
			if text := extractNextData(html); len(text) > 200 {
				return truncate(text, 8000), "original"
			}

			// 2c. Try extracting from <meta> description/og tags
			if text := extractMetaContent(html); len(text) > 100 {
				return truncate(text, 8000), "original"
			}

			// 2d. Plain HTML text extraction
			text := extractArticleText(html)
			if len(text) > 200 && !isLikelyBoilerplate(text) {
				return truncate(text, 8000), "original"
			}
		}
	}

	// 3. Fallback: Google search
	if title != "" {
		snippets := fetchGoogleSnippets(title)
		if len(snippets) > 200 {
			return truncate(snippets, 6000), "google"
		}
	}

	return "", ""
}

func truncate(s string, maxLen int) string {
	if len(s) > maxLen {
		return s[:maxLen]
	}
	return s
}

// extractLDJSON extracts article text from <script type="application/ld+json"> blocks
func extractLDJSON(html string) string {
	var texts []string
	lower := strings.ToLower(html)
	searchFrom := 0
	for {
		marker := `type="application/ld+json"`
		idx := strings.Index(lower[searchFrom:], marker)
		if idx < 0 {
			break
		}
		idx += searchFrom
		// Find the > after the marker
		start := strings.Index(html[idx:], ">")
		if start < 0 {
			break
		}
		start += idx + 1
		end := strings.Index(lower[start:], "</script>")
		if end < 0 {
			break
		}
		jsonStr := strings.TrimSpace(html[start : start+end])

		// Extract articleBody, description, or text fields
		for _, field := range []string{"articleBody", "description", "text", "headline"} {
			key := fmt.Sprintf(`"%s"`, field)
			ki := strings.Index(jsonStr, key)
			if ki < 0 {
				continue
			}
			// Find the value after ":"
			vi := strings.Index(jsonStr[ki+len(key):], `"`)
			if vi < 0 {
				continue
			}
			valStart := ki + len(key) + vi + 1
			valEnd := strings.Index(jsonStr[valStart:], `"`)
			if valEnd < 0 {
				continue
			}
			val := jsonStr[valStart : valStart+valEnd]
			val = strings.ReplaceAll(val, `\n`, "\n")
			val = strings.ReplaceAll(val, `\"`, `"`)
			if len(val) > 50 {
				texts = append(texts, val)
			}
		}
		searchFrom = start + end
	}
	return strings.Join(texts, "\n\n")
}

// extractNextData extracts content from Next.js __NEXT_DATA__ script
func extractNextData(html string) string {
	marker := `id="__NEXT_DATA__"`
	idx := strings.Index(html, marker)
	if idx < 0 {
		return ""
	}
	start := strings.Index(html[idx:], ">")
	if start < 0 {
		return ""
	}
	start += idx + 1
	end := strings.Index(html[start:], "</script>")
	if end < 0 {
		return ""
	}
	jsonStr := html[start : start+end]

	// Extract any text-like values longer than 100 chars
	var texts []string
	// Simple approach: find long string values in the JSON
	inStr := false
	var current strings.Builder
	escaped := false
	for _, r := range jsonStr {
		if escaped {
			current.WriteRune(r)
			escaped = false
			continue
		}
		if r == '\\' {
			escaped = true
			current.WriteRune(r)
			continue
		}
		if r == '"' {
			if inStr {
				s := current.String()
				// Keep strings that look like article content (Chinese or long English)
				cleanLen := len(strings.ReplaceAll(s, `\n`, ""))
				if cleanLen > 200 {
					s = strings.ReplaceAll(s, `\n`, "\n")
					s = strings.ReplaceAll(s, `\"`, `"`)
					texts = append(texts, s)
				}
				current.Reset()
			}
			inStr = !inStr
			continue
		}
		if inStr {
			current.WriteRune(r)
		}
	}
	if len(texts) == 0 {
		return ""
	}
	// Return the longest text
	best := texts[0]
	for _, t := range texts[1:] {
		if len(t) > len(best) {
			best = t
		}
	}
	return best
}

// extractMetaContent extracts description from <meta> tags
func extractMetaContent(html string) string {
	var texts []string
	for _, attr := range []string{
		`name="description"`, `property="og:description"`,
		`name="twitter:description"`, `property="og:title"`,
	} {
		idx := strings.Index(strings.ToLower(html), strings.ToLower(attr))
		if idx < 0 {
			continue
		}
		// Find content="..." nearby
		region := html[max(0, idx-200) : min(len(html), idx+500)]
		ci := strings.Index(strings.ToLower(region), `content="`)
		if ci < 0 {
			continue
		}
		valStart := ci + 9
		valEnd := strings.Index(region[valStart:], `"`)
		if valEnd < 0 {
			continue
		}
		val := strings.TrimSpace(region[valStart : valStart+valEnd])
		if len(val) > 20 {
			texts = append(texts, val)
		}
	}
	return strings.Join(texts, "\n\n")
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// fetchGoogleSnippets searches Google for a query and extracts result snippets
func fetchGoogleSnippets(query string) string {
	searchURL := fmt.Sprintf("https://www.google.com/search?q=%s&num=8&hl=zh-CN", strings.ReplaceAll(query, " ", "+"))
	client := &http.Client{Timeout: 10 * time.Second}
	req, _ := http.NewRequest("GET", searchURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")

	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(resp.Body)
	html := string(bodyBytes)

	// Extract text from search result snippets
	// Remove script/style blocks first
	cleaned := removeTagBlock(html, "script")
	cleaned = removeTagBlock(cleaned, "style")

	// Extract text from the main content area
	text := extractArticleText(cleaned)

	// Remove common Google UI text
	for _, noise := range []string{
		"Google", "搜索结果", "下一页", "上一页", "相关搜索",
		"About", "results", "seconds", "Sign in", "Settings",
		"Privacy", "Terms", "Advertising", "Business",
	} {
		text = strings.ReplaceAll(text, noise, "")
	}

	// Collapse whitespace
	for strings.Contains(text, "  ") {
		text = strings.ReplaceAll(text, "  ", " ")
	}
	return strings.TrimSpace(text)
}

// buildAnalysisPrompt creates the AI prompt based on whether article content was fetched
func (h *AIHandler) buildAnalysisPrompt(title, bodyText, source string) string {
	baseFormat := "严格按以下Markdown格式输出，每个标题前必须有空行：\n\n" +
		"## 核心摘要\n\n用2-3句话概括要点和背景。\n\n" +
		"## 关键信息\n\n用bullet list列出涉及的关键数据、人物、事件、时间线。\n\n" +
		"## 影响分析\n\n分析可能带来的影响（经济/社会/行业）。\n\n" +
		"## 投资启示\n\n如果与金融市场相关，分析可能的投资影响；否则写\"无直接投资关联\"。\n\n" +
		"---\n\n"

	var sourceNote string
	switch source {
	case "original":
		sourceNote = "> 📄 数据来源：原始链接\n\n"
	default:
		sourceNote = "> 🔍 数据来源：Google搜索结果\n\n"
	}

	hasContent := len(strings.TrimSpace(bodyText)) >= 200 && !isLikelyBoilerplate(bodyText)

	if !hasContent {
		return fmt.Sprintf(
			"请根据以下标题，结合你的知识进行深度分析。\n\n"+
				"**请在开头输出以下来源说明：**\n%s\n%s标题：%s",
			sourceNote, baseFormat, title,
		)
	}
	return fmt.Sprintf(
		"请阅读以下内容并进行深度分析。\n\n"+
			"**请在开头输出以下来源说明：**\n%s\n%s标题：%s\n\n相关内容：\n%s",
		sourceNote, baseFormat, title, bodyText,
	)
}

// extractArticleText tries to extract meaningful text from HTML
func extractArticleText(html string) string {
	// 1. Try to extract <article> or <main> content
	content := html
	for _, tag := range []string{"article", "main"} {
		start := strings.Index(strings.ToLower(content), "<"+tag)
		if start >= 0 {
			end := strings.Index(strings.ToLower(content[start:]), "</"+tag+">")
			if end > 0 {
				content = content[start : start+end]
				break
			}
		}
	}

	// 2. Remove <script> and <style> blocks
	content = removeTagBlock(content, "script")
	content = removeTagBlock(content, "style")
	content = removeTagBlock(content, "noscript")
	content = removeTagBlock(content, "nav")
	content = removeTagBlock(content, "header")
	content = removeTagBlock(content, "footer")

	// 3. Strip remaining HTML tags
	var result strings.Builder
	inTag := false
	prevSpace := false
	for _, r := range content {
		if r == '<' {
			inTag = true
			continue
		}
		if r == '>' {
			inTag = false
			if !prevSpace {
				result.WriteRune(' ')
				prevSpace = true
			}
			continue
		}
		if !inTag {
			if r == '\n' || r == '\r' || r == '\t' {
				if !prevSpace {
					result.WriteRune(' ')
					prevSpace = true
				}
			} else {
				result.WriteRune(r)
				prevSpace = (r == ' ')
			}
		}
	}

	// 4. Decode common HTML entities
	text := result.String()
	text = strings.ReplaceAll(text, "&amp;", "&")
	text = strings.ReplaceAll(text, "&lt;", "<")
	text = strings.ReplaceAll(text, "&gt;", ">")
	text = strings.ReplaceAll(text, "&quot;", "\"")
	text = strings.ReplaceAll(text, "&#39;", "'")
	text = strings.ReplaceAll(text, "&nbsp;", " ")

	// 5. Collapse multiple spaces
	for strings.Contains(text, "  ") {
		text = strings.ReplaceAll(text, "  ", " ")
	}
	return strings.TrimSpace(text)
}

// removeTagBlock removes <tag>...</tag> blocks including content
func removeTagBlock(html, tag string) string {
	lower := strings.ToLower(html)
	result := html
	for {
		start := strings.Index(strings.ToLower(result), "<"+tag)
		if start < 0 {
			break
		}
		_ = lower // suppress unused
		end := strings.Index(strings.ToLower(result[start:]), "</"+tag+">")
		if end < 0 {
			// No closing tag — remove to end of opening tag
			closeAngle := strings.Index(result[start:], ">")
			if closeAngle >= 0 {
				result = result[:start] + result[start+closeAngle+1:]
			} else {
				break
			}
		} else {
			result = result[:start] + result[start+end+len("</"+tag+">"):]
		}
	}
	return result
}

// isLikelyBoilerplate checks if text is mostly navigation/CSS/boilerplate
func isLikelyBoilerplate(text string) bool {
	lower := strings.ToLower(text)
	boilerplateMarkers := []string{
		"cookie", "privacy policy", "terms of service", "sign in", "subscribe",
		"all rights reserved", "copyright", ".modal", ".container", "font-size",
		"margin:", "padding:", "display:", "background-color",
	}
	count := 0
	for _, marker := range boilerplateMarkers {
		if strings.Contains(lower, marker) {
			count++
		}
	}
	// If more than 3 boilerplate markers found and text is short, it's likely noise
	return count >= 3
}

// Chat streams the Qwen response as SSE (text/event-stream).
// POST /api/ai/chat
func (h *AIHandler) Chat(c *gin.Context) {
	var req services.ChatRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body: " + err.Error()})
		return
	}
	if len(req.Messages) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "messages array cannot be empty"})
		return
	}
	if req.Messages[len(req.Messages)-1].Role != "user" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "the last message must have role 'user'"})
		return
	}

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")

	model := req.Model
	c.Stream(func(w io.Writer) bool {
		err := h.service.StreamChat(req.Messages, model, func(text string) {
			c.SSEvent("delta", text)
			c.Writer.Flush()
		})
		if err != nil {
			c.SSEvent("error", err.Error())
		} else {
			c.SSEvent("done", fmt.Sprintf(`{"model":"%s"}`, model))
		}
		c.Writer.Flush()
		return false
	})
}
