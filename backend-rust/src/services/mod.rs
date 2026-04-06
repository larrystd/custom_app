pub mod ai;
pub mod article;
pub mod crypto;
pub mod currency;
pub mod news;
pub mod stocks;
pub mod trending;
pub mod twitter;
pub mod weather;

pub use weather::WeatherService;
pub use stocks::StocksService;
pub use news::NewsService;
pub use ai::{AIService, ChatRequest, Message};
pub use currency::{CurrencyService, CurrencyData};
pub use crypto::{CryptoService, CryptoData};
pub use trending::{TrendingService, TrendingItem};
pub use twitter::{TwitterService, Tweet};
