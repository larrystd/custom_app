use axum::extract::{Multipart, Path, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::Arc;

use crate::router::AppState;

const NOTES_DIR: &str = "data/notes";

#[derive(Deserialize)]
pub struct SaveNoteRequest {
    pub name: String,
    #[serde(default)]
    pub content: String,
}

/// Prevent path traversal: take only the file name component, strip ".."
fn sanitize(name: &str) -> String {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();
    base.replace("..", "")
}

fn ensure_notes_dir() {
    let _ = std::fs::create_dir_all(NOTES_DIR);
}

/// GET /api/notes
pub async fn list_notes(
    State(_state): State<Arc<AppState>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    ensure_notes_dir();

    let entries = match std::fs::read_dir(NOTES_DIR) {
        Ok(e) => e,
        Err(_) => return Ok(Json(serde_json::json!({ "files": [] }))),
    };

    let mut files: Vec<serde_json::Value> = Vec::new();
    for entry in entries.flatten() {
        let metadata = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if metadata.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let size = metadata.len();
        let modified_at = metadata
            .modified()
            .ok()
            .and_then(|t| {
                let dt: chrono::DateTime<chrono::Utc> = t.into();
                Some(dt.to_rfc3339())
            })
            .unwrap_or_default();

        files.push(serde_json::json!({
            "name": name,
            "size": size,
            "modified_at": modified_at,
        }));
    }

    // Sort by modified_at descending
    files.sort_by(|a, b| {
        let ma = a["modified_at"].as_str().unwrap_or("");
        let mb = b["modified_at"].as_str().unwrap_or("");
        mb.cmp(ma)
    });

    Ok(Json(serde_json::json!({ "files": files })))
}

/// GET /api/notes/:name
pub async fn get_note(
    State(_state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let name = sanitize(&name);
    if name.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "name is required" })),
        ));
    }

    let path = PathBuf::from(NOTES_DIR).join(&name);
    let data = std::fs::read_to_string(&path).map_err(|_| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "file not found" })),
        )
    })?;

    let modified_at = std::fs::metadata(&path)
        .ok()
        .and_then(|m| m.modified().ok())
        .map(|t| {
            let dt: chrono::DateTime<chrono::Utc> = t.into();
            dt.to_rfc3339()
        })
        .unwrap_or_default();

    Ok(Json(serde_json::json!({
        "name": name,
        "content": data,
        "modified_at": modified_at,
    })))
}

/// GET /api/notes-raw/:name
pub async fn raw_note(
    State(_state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<axum::response::Response, (StatusCode, Json<serde_json::Value>)> {
    let name = sanitize(&name);
    if name.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "name is required" })),
        ));
    }

    let path = PathBuf::from(NOTES_DIR).join(&name);
    if !path.exists() {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "file not found" })),
        ));
    }

    let bytes = std::fs::read(&path).map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": "failed to read file" })),
        )
    })?;

    // Guess content type from extension
    let content_type = match path.extension().and_then(|e| e.to_str()) {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("pdf") => "application/pdf",
        Some("md") => "text/markdown; charset=utf-8",
        Some("txt") => "text/plain; charset=utf-8",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    };

    Ok(axum::response::Response::builder()
        .header("Content-Type", content_type)
        .body(axum::body::Body::from(bytes))
        .unwrap())
}

/// POST /api/notes
pub async fn save_note(
    State(_state): State<Arc<AppState>>,
    Json(req): Json<SaveNoteRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    ensure_notes_dir();

    let mut name = sanitize(&req.name);
    if name.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "invalid name" })),
        ));
    }

    // Add .md extension if none
    if !name.contains('.') {
        name.push_str(".md");
    }

    let path = PathBuf::from(NOTES_DIR).join(&name);
    std::fs::write(&path, &req.content).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("failed to save: {}", e) })),
        )
    })?;

    Ok(Json(serde_json::json!({ "name": name, "message": "saved" })))
}

/// DELETE /api/notes/:name
pub async fn delete_note(
    State(_state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let name = sanitize(&name);
    if name.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "name is required" })),
        ));
    }

    let path = PathBuf::from(NOTES_DIR).join(&name);
    std::fs::remove_file(&path).map_err(|_| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "file not found" })),
        )
    })?;

    Ok(Json(serde_json::json!({ "message": "deleted" })))
}

/// POST /api/notes/upload (multipart file upload)
pub async fn upload_note(
    State(_state): State<Arc<AppState>>,
    mut multipart: Multipart,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    ensure_notes_dir();

    while let Ok(Some(field)) = multipart.next_field().await {
        let file_name = field
            .file_name()
            .map(|s| s.to_string())
            .unwrap_or_default();

        let mut name = sanitize(&file_name);
        if name.is_empty() {
            name = "upload.txt".to_string();
        }

        let data = field.bytes().await.map_err(|_| {
            (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "failed to read upload" })),
            )
        })?;

        let path = PathBuf::from(NOTES_DIR).join(&name);
        std::fs::write(&path, &data).map_err(|_| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": "failed to create file" })),
            )
        })?;

        return Ok(Json(
            serde_json::json!({ "name": name, "message": "uploaded" }),
        ));
    }

    Err((
        StatusCode::BAD_REQUEST,
        Json(serde_json::json!({ "error": "file is required" })),
    ))
}
