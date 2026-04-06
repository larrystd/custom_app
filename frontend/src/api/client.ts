import axios from 'axios'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

// ── Types ──────────────────────────────────────────────────────────────────────

export interface DailyForecast {
  date: string
  temp_max: number
  temp_min: number
  icon: string
  desc: string
}

export interface WeatherData {
  city: string
  country: string
  temperature: number
  feels_like: number
  humidity: number
  description: string
  icon: string
  wind_speed: number
  forecast: DailyForecast[]
}

export interface StockData {
  symbol: string
  name: string
  price: number
  change: number
  change_percent: number
  open: number
  high: number
  low: number
  volume: number
  market_cap: number
  exchange: string
  currency: string
}

export interface Article {
  title: string
  description: string
  url: string
  image_url: string
  source: string
  published_at: string
}

export interface NewsData {
  total_results: number
  articles: Article[]
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResponse {
  reply: string
  model: string
}

// ── API functions ──────────────────────────────────────────────────────────────

export const fetchWeather = (city: string): Promise<WeatherData> =>
  apiClient.get<WeatherData>('/api/weather', { params: { city } }).then(r => r.data)

export const fetchStockQuote = (symbol: string): Promise<StockData> =>
  apiClient.get<StockData>('/api/stocks/quote', { params: { symbol } }).then(r => r.data)

export const fetchMultipleQuotes = (symbols: string[]): Promise<{ stocks: StockData[] }> =>
  apiClient
    .get<{ stocks: StockData[] }>('/api/stocks/quotes', { params: { symbols: symbols.join(',') } })
    .then(r => r.data)

export const fetchHeadlines = (
  category?: string,
  country?: string,
  pageSize = 10,
): Promise<NewsData> =>
  apiClient
    .get<NewsData>('/api/news/headlines', { params: { category, country, page_size: pageSize } })
    .then(r => r.data)

export const searchNews = (q: string, pageSize = 10): Promise<NewsData> =>
  apiClient
    .get<NewsData>('/api/news/search', { params: { q, page_size: pageSize } })
    .then(r => r.data)

export const sendChatMessage = (messages: ChatMessage[]): Promise<ChatResponse> =>
  apiClient.post<ChatResponse>('/api/ai/chat', { messages }).then(r => r.data)

// ── Currency ───────────────────────────────────────────────────────────────────

export interface CurrencyData {
  base: string
  rates: Record<string, number>
  changes?: Record<string, number>
  date: string
}

export const fetchCurrencyRates = (base = 'USD'): Promise<CurrencyData> =>
  apiClient.get<CurrencyData>('/api/currency/rates', { params: { base } }).then(r => r.data)

// ── Crypto ─────────────────────────────────────────────────────────────────────

export interface CryptoData {
  id: string
  symbol: string
  name: string
  image: string
  current_price: number
  market_cap: number
  price_change_24h: number
  price_change_percentage_24h: number
  total_volume: number
  high_24h: number
  low_24h: number
}

export const fetchCryptoMarkets = (currency = 'usd'): Promise<{ coins: CryptoData[] }> =>
  apiClient.get<{ coins: CryptoData[] }>('/api/crypto/markets', { params: { currency } }).then(r => r.data)

// ── Commodities ────────────────────────────────────────────────────────────────

export const fetchCommodities = (): Promise<{ commodities: StockData[] }> =>
  apiClient.get<{ commodities: StockData[] }>('/api/commodities').then(r => r.data)

// ── Trending / Hot Search ─────────────────────────────────────────────────────

export interface TrendingItem {
  title: string
  url?: string
  hot?: string
}

export const fetchTrending = (platform = 'all'): Promise<Record<string, TrendingItem[]>> =>
  apiClient.get('/api/trending', { params: { platform } }).then(r => r.data)

// ── X / Twitter ───────────────────────────────────────────────────────────────

export interface XTweet {
  id: string
  text: string
  created_at: string
  author_name: string
  author_username: string
  author_avatar: string
}

export interface XFollowingUser {
  username: string
  name: string
  avatar: string
}

export const getXFollowing = (): Promise<{ users: XFollowingUser[]; count: number }> =>
  apiClient.get('/api/twitter/following').then(r => r.data)

export interface XTimelineUser {
  username: string
  name: string
  avatar: string
  count: number
  tweets: XTweet[]
}

export const getXTimeline = (period = 'week'): Promise<{ updated_at: string; users: XTimelineUser[] }> =>
  apiClient.get('/api/twitter/timeline', { params: { period } }).then(r => r.data)

export const syncXFollowing = (): Promise<{ users: XFollowingUser[]; count: number }> =>
  apiClient.post('/api/twitter/sync', {}, { timeout: 60000 }).then(r => r.data)

export const getXUserTweets = (username: string, period = 'week'): Promise<{ tweets: XTweet[]; total: number }> =>
  apiClient.get('/api/twitter/user-tweets', { params: { username, period } }).then(r => r.data)

// ── Notes / Sync ──────────────────────────────────────────────────────────────

export interface NoteFile {
  name: string
  size: number
  modified_at: string
}

export const listNotes = (): Promise<{ files: NoteFile[] }> =>
  apiClient.get<{ files: NoteFile[] }>('/api/notes').then(r => r.data)

export const getNote = (name: string): Promise<{ name: string; content: string; modified_at: string }> =>
  apiClient.get(`/api/notes/${encodeURIComponent(name)}`).then(r => r.data)

export const saveNote = (name: string, content: string): Promise<{ name: string; message: string }> =>
  apiClient.post('/api/notes', { name, content }).then(r => r.data)

export const deleteNote = (name: string): Promise<{ message: string }> =>
  apiClient.delete(`/api/notes/${encodeURIComponent(name)}`).then(r => r.data)

export default apiClient


// ── Todos ────────────────────────────────────────────────────────────────────

export interface TodoItem {
  id: string
  text: string
  done: boolean
  createdAt: number
}

export const getTodos = (): Promise<TodoItem[]> =>
  apiClient.get('/api/todos').then(r => r.data ?? [])

export const saveTodosAPI = (todos: TodoItem[]): Promise<void> =>
  apiClient.put('/api/todos', todos).then(() => {})

// ── Layout Settings ──────────────────────────────────────────────────────────

export interface LayoutItem {
  id: string
  collapsed: boolean
}

export interface LayoutConfig {
  order: LayoutItem[]
}

export const getLayout = (): Promise<LayoutConfig> =>
  apiClient.get('/api/settings/layout').then(r => r.data)

export const saveLayout = (config: LayoutConfig): Promise<void> =>
  apiClient.put('/api/settings/layout', config).then(() => {})

// ── Auth ─────────────────────────────────────────────────────────────────────

export const checkAuth = (): Promise<{ authenticated: boolean }> =>
  apiClient.get('/api/auth/check').then(r => r.data).catch(() => ({ authenticated: false }))

export const login = (password: string): Promise<{ ok: boolean }> =>
  apiClient.post('/api/login', { password }).then(r => r.data)
