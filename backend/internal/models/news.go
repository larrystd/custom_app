package models

import "time"

// Article holds a single news article
type Article struct {
	Title       string    `json:"title"`
	Description string    `json:"description"`
	URL         string    `json:"url"`
	ImageURL    string    `json:"image_url"`
	Source      string    `json:"source"`
	PublishedAt time.Time `json:"published_at"`
}

// NewsData holds the list of articles returned to the client
type NewsData struct {
	TotalResults int       `json:"total_results"`
	Articles     []Article `json:"articles"`
}
