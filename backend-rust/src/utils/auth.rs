pub const AUTH_SECRET: &str = "dashboard-hmac-secret-2026";
pub const AUTH_COOKIE_NAME: &str = "dashboard_auth";

pub fn generate_token(password: &str) -> String {
    let mut mac = hmac_sha256::HMAC::new(AUTH_SECRET.as_bytes());
    mac.update(password.as_bytes());
    hex::encode(mac.finalize())
}
