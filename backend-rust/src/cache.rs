use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

struct Entry<T> {
    value: T,
    expires_at: Instant,
}

/// Generic TTL cache, safe for concurrent use. Clone-friendly via Arc.
#[derive(Clone)]
pub struct Cache<T> {
    inner: Arc<RwLock<HashMap<String, Entry<T>>>>,
}

impl<T: Clone> Cache<T> {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn get(&self, key: &str) -> Option<T> {
        let map = self.inner.read().ok()?;
        let entry = map.get(key)?;
        if Instant::now() > entry.expires_at {
            return None;
        }
        Some(entry.value.clone())
    }

    pub fn set(&self, key: impl Into<String>, value: T, ttl: Duration) {
        if let Ok(mut map) = self.inner.write() {
            map.insert(
                key.into(),
                Entry {
                    value,
                    expires_at: Instant::now() + ttl,
                },
            );
        }
    }
}
