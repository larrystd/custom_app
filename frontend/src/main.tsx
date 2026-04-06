import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'

// Reset default browser margins/paddings and set a clean base font
const style = document.createElement('style')
style.textContent = `
  :root {
    --bg: #f0f2f5; --card: #fff; --card-inner: #f8f9fa;
    --text: #333; --text2: #555; --text3: #888; --text4: #aaa; --text5: #ccc;
    --border: #e0e0e0; --border2: #eee; --border3: #f5f5f5;
    --shadow: rgba(0,0,0,0.08);
    --hover: #fafafa;
  }
  .dark {
    --bg: #0f1117; --card: #1a1d28; --card-inner: #232736;
    --text: #e0e0e0; --text2: #bbb; --text3: #888; --text4: #666; --text5: #444;
    --border: #333; --border2: #2a2a2a; --border3: #222;
    --shadow: rgba(0,0,0,0.3);
    --hover: #232736;
  }
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen,
      Ubuntu, Cantarell, 'Helvetica Neue', sans-serif;
    -webkit-font-smoothing: antialiased;
    background: var(--bg);
    color: var(--text);
    transition: background 0.3s, color 0.3s;
  }
  @media (max-width: 900px) {
    .dashboard-grid { grid-template-columns: 1fr !important; }
  }
  /* Markdown styles inside AI chat bubbles */
  .md p { margin: 0 0 8px; }
  .md p:last-child { margin-bottom: 0; }
  .md h1,.md h2,.md h3 { margin: 8px 0 4px; font-size: 1em; font-weight: 700; }
  .md ul,.md ol { margin: 4px 0; padding-left: 20px; }
  .md li { margin: 2px 0; }
  .md code { background: rgba(0,0,0,0.08); padding: 1px 5px; border-radius: 4px; font-size: 0.9em; font-family: monospace; }
  .md pre { background: rgba(0,0,0,0.08); padding: 10px; border-radius: 8px; overflow-x: auto; margin: 6px 0; }
  .md pre code { background: none; padding: 0; }
  .md strong { font-weight: 700; }
  .md em { font-style: italic; }
  .md blockquote { border-left: 3px solid rgba(0,0,0,0.2); margin: 6px 0; padding-left: 10px; opacity: 0.8; }
  .md table { border-collapse: collapse; width: 100%; margin: 6px 0; font-size: 13px; }
  .md th,.md td { border: 1px solid rgba(0,0,0,0.15); padding: 4px 8px; }
  .md th { background: rgba(0,0,0,0.06); font-weight: 600; }
  .md a { color: #667eea; }
  .news-analysis-md p { margin: 0 0 6px; }
  .news-analysis-md p:last-child { margin-bottom: 0; }
  .news-analysis-md h1,.news-analysis-md h2,.news-analysis-md h3 { margin: 10px 0 4px; font-size: 1em; font-weight: 700; }
  .news-analysis-md ul,.news-analysis-md ol { margin: 4px 0; padding-left: 20px; }
  .news-analysis-md li { margin: 2px 0; }
  .news-analysis-md strong { font-weight: 700; }
  .news-analysis-md blockquote { border-left: 3px solid #667eea; margin: 6px 0; padding-left: 10px; opacity: 0.8; }
  .news-analysis-md code { background: rgba(0,0,0,0.06); padding: 1px 4px; border-radius: 3px; font-size: 0.9em; }
  .news-analysis-md a { color: #667eea; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

  /* Dark mode overrides for inline-styled components */
  .dark div[style*="background: rgb(255, 255, 255)"],
  .dark div[style*="background:#fff"],
  .dark div[style*="background: #fff"] {
    background: var(--card) !important;
    color: var(--text) !important;
  }
  .dark div[style*="background: rgb(248, 249, 250)"],
  .dark div[style*="background:#f8f9fa"],
  .dark div[style*="background: #f8f9fa"] {
    background: var(--card-inner) !important;
  }
  .dark input, .dark select, .dark textarea {
    background: var(--card-inner) !important;
    color: var(--text) !important;
    border-color: var(--border) !important;
  }
  .dark h2 { color: var(--text) !important; }
  .dark a { color: var(--text) !important; }
  .dark .md code, .dark .news-analysis-md code { background: rgba(255,255,255,0.1) !important; }
  .dark .md pre, .dark .news-analysis-md pre { background: rgba(255,255,255,0.08) !important; }
  .dark .md th, .dark .news-analysis-md th { background: rgba(255,255,255,0.06) !important; }
  .dark .md blockquote, .dark .news-analysis-md blockquote { border-left-color: rgba(255,255,255,0.2) !important; }
`
document.head.appendChild(style)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
