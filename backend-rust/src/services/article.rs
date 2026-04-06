use std::time::Duration;

/// Fetch article content with multiple extraction strategies.
/// Returns (text, source) where source is "original", "google", or "".
pub async fn fetch_article_content(url: &str, title: &str) -> (String, String) {
    if !url.is_empty() {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let resp = client
            .get(url)
            .header(
                "User-Agent",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            )
            .send()
            .await;

        if let Ok(r) = resp {
            let html = r.text().await.unwrap_or_default();

            let ld_text = extract_ld_json(&html);
            if ld_text.len() > 200 {
                return (truncate(&ld_text, 8000), "original".into());
            }

            let next_text = extract_next_data(&html);
            if next_text.len() > 200 {
                return (truncate(&next_text, 8000), "original".into());
            }

            let meta_text = extract_meta_content(&html);
            if meta_text.len() > 100 {
                return (truncate(&meta_text, 8000), "original".into());
            }

            let text = extract_article_text(&html);
            if text.len() > 200 && !is_likely_boilerplate(&text) {
                return (truncate(&text, 8000), "original".into());
            }
        }
    }

    if !title.is_empty() {
        let snippets = fetch_google_snippets(title).await;
        if snippets.len() > 200 {
            return (truncate(&snippets, 6000), "google".into());
        }
    }

    (String::new(), String::new())
}

/// Search Google and extract result snippets.
pub async fn fetch_google_snippets(query: &str) -> String {
    let search_url = format!(
        "https://www.google.com/search?q={}&num=8&hl=zh-CN",
        query.replace(' ', "+")
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let resp = client
        .get(&search_url)
        .header("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
        .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
        .send()
        .await;

    let html = match resp {
        Ok(r) => r.text().await.unwrap_or_default(),
        Err(_) => return String::new(),
    };

    let cleaned = remove_tag_block(&html, "script");
    let cleaned = remove_tag_block(&cleaned, "style");
    let mut text = extract_article_text(&cleaned);

    for noise in &[
        "Google", "搜索结果", "下一页", "上一页", "相关搜索",
        "About", "results", "seconds", "Sign in", "Settings",
        "Privacy", "Terms", "Advertising", "Business",
    ] {
        text = text.replace(noise, "");
    }
    while text.contains("  ") {
        text = text.replace("  ", " ");
    }
    text.trim().to_string()
}

/// Build AI analysis prompt based on extracted content.
pub fn build_analysis_prompt(title: &str, body_text: &str, source: &str) -> String {
    let base_format = "严格按以下Markdown格式输出，每个标题前必须有空行：\n\n\
        ## 核心摘要\n\n用2-3句话概括要点和背景。\n\n\
        ## 关键信息\n\n用bullet list列出涉及的关键数据、人物、事件、时间线。\n\n\
        ## 影响分析\n\n分析可能带来的影响（经济/社会/行业）。\n\n\
        ## 投资启示\n\n如果与金融市场相关，分析可能的投资影响；否则写\"无直接投资关联\"。\n\n\
        ---\n\n";

    let source_note = match source {
        "original" => "> 📄 数据来源：原始链接\n\n",
        _ => "> 🔍 数据来源：Google搜索结果\n\n",
    };

    let has_content = body_text.trim().len() >= 200 && !is_likely_boilerplate(body_text);

    if !has_content {
        format!(
            "请根据以下标题，结合你的知识进行深度分析。\n\n\
             **请在开头输出以下来源说明：**\n{}\n{}标题：{}",
            source_note, base_format, title,
        )
    } else {
        format!(
            "请阅读以下内容并进行深度分析。\n\n\
             **请在开头输出以下来源说明：**\n{}\n{}标题：{}\n\n相关内容：\n{}",
            source_note, base_format, title, body_text,
        )
    }
}

pub fn truncate(s: &str, max_len: usize) -> String {
    if s.len() > max_len { s[..max_len].to_string() } else { s.to_string() }
}

pub fn is_likely_boilerplate(text: &str) -> bool {
    let lower = text.to_lowercase();
    let markers = [
        "cookie", "privacy policy", "terms of service", "sign in", "subscribe",
        "all rights reserved", "copyright", ".modal", ".container", "font-size",
        "margin:", "padding:", "display:", "background-color",
    ];
    markers.iter().filter(|m| lower.contains(**m)).count() >= 3
}

// --- HTML extraction helpers ---

fn extract_ld_json(html: &str) -> String {
    let lower = html.to_lowercase();
    let mut texts = Vec::new();
    let marker = r#"type="application/ld+json""#;
    let mut search_from = 0;

    loop {
        let idx = match lower[search_from..].find(marker) {
            Some(i) => search_from + i,
            None => break,
        };
        let start = match html[idx..].find('>') { Some(s) => idx + s + 1, None => break };
        let end = match lower[start..].find("</script>") { Some(e) => start + e, None => break };
        let json_str = html[start..end].trim();

        for field in &["articleBody", "description", "text", "headline"] {
            let key = format!(r#""{}""#, field);
            if let Some(ki) = json_str.find(&key) {
                let after_key = &json_str[ki + key.len()..];
                if let Some(vi) = after_key.find('"') {
                    let val_start = vi + 1;
                    if let Some(val_end) = after_key[val_start..].find('"') {
                        let mut val = after_key[val_start..val_start + val_end].to_string();
                        val = val.replace("\\n", "\n").replace("\\\"", "\"");
                        if val.len() > 50 { texts.push(val); }
                    }
                }
            }
        }
        search_from = end;
    }
    texts.join("\n\n")
}

fn extract_next_data(html: &str) -> String {
    let marker = r#"id="__NEXT_DATA__""#;
    let idx = match html.find(marker) { Some(i) => i, None => return String::new() };
    let start = match html[idx..].find('>') { Some(s) => idx + s + 1, None => return String::new() };
    let end = match html[start..].to_lowercase().find("</script>") { Some(e) => start + e, None => return String::new() };

    let json_str = &html[start..end];
    let mut texts = Vec::new();
    let mut in_str = false;
    let mut current = String::new();
    let mut escaped = false;

    for r in json_str.chars() {
        if escaped { current.push(r); escaped = false; continue; }
        if r == '\\' { escaped = true; current.push(r); continue; }
        if r == '"' {
            if in_str {
                if current.replace("\\n", "").len() > 200 {
                    let s = current.replace("\\n", "\n").replace("\\\"", "\"");
                    texts.push(s);
                }
                current.clear();
            }
            in_str = !in_str;
            continue;
        }
        if in_str { current.push(r); }
    }

    texts.into_iter().max_by_key(|t| t.len()).unwrap_or_default()
}

fn extract_meta_content(html: &str) -> String {
    let lower = html.to_lowercase();
    let attrs = [
        r#"name="description""#, r#"property="og:description""#,
        r#"name="twitter:description""#, r#"property="og:title""#,
    ];

    let mut texts = Vec::new();
    for attr in &attrs {
        let idx = match lower.find(&attr.to_lowercase()) { Some(i) => i, None => continue };
        let region_start = idx.saturating_sub(200);
        let region_end = std::cmp::min(html.len(), idx + 500);
        let region = &html[region_start..region_end];

        if let Some(ci) = region.to_lowercase().find(r#"content=""#) {
            let val_start = ci + 9;
            if let Some(val_end) = region[val_start..].find('"') {
                let val = region[val_start..val_start + val_end].trim().to_string();
                if val.len() > 20 { texts.push(val); }
            }
        }
    }
    texts.join("\n\n")
}

pub fn extract_article_text(html: &str) -> String {
    let mut content = html.to_string();

    for tag in &["article", "main"] {
        let lower = content.to_lowercase();
        if let Some(start) = lower.find(&format!("<{}", tag)) {
            if let Some(end) = lower[start..].find(&format!("</{}>", tag)) {
                content = content[start..start + end].to_string();
                break;
            }
        }
    }

    for tag in &["script", "style", "noscript", "nav", "header", "footer"] {
        content = remove_tag_block(&content, tag);
    }

    let mut result = String::new();
    let mut in_tag = false;
    let mut prev_space = false;
    for ch in content.chars() {
        if ch == '<' { in_tag = true; continue; }
        if ch == '>' { in_tag = false; if !prev_space { result.push(' '); prev_space = true; } continue; }
        if !in_tag {
            if ch == '\n' || ch == '\r' || ch == '\t' {
                if !prev_space { result.push(' '); prev_space = true; }
            } else {
                result.push(ch);
                prev_space = ch == ' ';
            }
        }
    }

    let mut text = result;
    for (from, to) in &[("&amp;","&"),("&lt;","<"),("&gt;",">"),("&quot;","\""),("&#39;","'"),("&nbsp;"," ")] {
        text = text.replace(from, to);
    }
    while text.contains("  ") { text = text.replace("  ", " "); }
    text.trim().to_string()
}

pub fn remove_tag_block(html: &str, tag: &str) -> String {
    let mut result = html.to_string();
    let open_tag = format!("<{}", tag);
    let close_tag = format!("</{}>", tag);

    loop {
        let lower = result.to_lowercase();
        let start = match lower.find(&open_tag) { Some(s) => s, None => break };
        if let Some(end_offset) = lower[start..].find(&close_tag) {
            let end = start + end_offset + close_tag.len();
            result = format!("{}{}", &result[..start], &result[end..]);
        } else if let Some(close_angle) = result[start..].find('>') {
            result = format!("{}{}", &result[..start], &result[start + close_angle + 1..]);
        } else {
            break;
        }
    }
    result
}
