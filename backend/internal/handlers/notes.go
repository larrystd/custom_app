package handlers

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const notesDir = "data/notes"

// NotesHandler handles sync notes CRUD
type NotesHandler struct{}

func NewNotesHandler() *NotesHandler {
	os.MkdirAll(notesDir, 0755)
	return &NotesHandler{}
}

// sanitize prevents path traversal
func sanitize(name string) string {
	name = filepath.Base(name)
	name = strings.ReplaceAll(name, "..", "")
	return name
}

// ListNotes GET /api/notes
func (h *NotesHandler) ListNotes(c *gin.Context) {
	entries, err := os.ReadDir(notesDir)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"files": []any{}})
		return
	}

	type fileInfo struct {
		Name       string `json:"name"`
		Size       int64  `json:"size"`
		ModifiedAt string `json:"modified_at"`
	}

	var files []fileInfo
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		files = append(files, fileInfo{
			Name:       e.Name(),
			Size:       info.Size(),
			ModifiedAt: info.ModTime().Format(time.RFC3339),
		})
	}

	// Sort by modified time descending
	sort.Slice(files, func(i, j int) bool {
		return files[i].ModifiedAt > files[j].ModifiedAt
	})

	c.JSON(http.StatusOK, gin.H{"files": files})
}

// GetNote GET /api/notes/:name
func (h *NotesHandler) GetNote(c *gin.Context) {
	name := sanitize(c.Param("name"))
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name is required"})
		return
	}

	path := filepath.Join(notesDir, name)
	data, err := os.ReadFile(path)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "file not found"})
		return
	}

	info, _ := os.Stat(path)
	modTime := ""
	if info != nil {
		modTime = info.ModTime().Format(time.RFC3339)
	}

	c.JSON(http.StatusOK, gin.H{
		"name":        name,
		"content":     string(data),
		"modified_at": modTime,
	})
}

// SaveNote POST /api/notes
func (h *NotesHandler) SaveNote(c *gin.Context) {
	var req struct {
		Name    string `json:"name" binding:"required"`
		Content string `json:"content"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name is required"})
		return
	}

	name := sanitize(req.Name)
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid name"})
		return
	}

	// Add .md extension if none
	if !strings.Contains(name, ".") {
		name += ".md"
	}

	path := filepath.Join(notesDir, name)
	if err := os.WriteFile(path, []byte(req.Content), 0644); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": fmt.Sprintf("failed to save: %v", err)})
		return
	}

	c.JSON(http.StatusOK, gin.H{"name": name, "message": "saved"})
}

// DeleteNote DELETE /api/notes/:name
func (h *NotesHandler) DeleteNote(c *gin.Context) {
	name := sanitize(c.Param("name"))
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name is required"})
		return
	}

	path := filepath.Join(notesDir, name)
	if err := os.Remove(path); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "file not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "deleted"})
}

// RawNote GET /api/notes/raw/:name — serves the file directly (for images etc.)
func (h *NotesHandler) RawNote(c *gin.Context) {
	name := sanitize(c.Param("name"))
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name is required"})
		return
	}
	path := filepath.Join(notesDir, name)
	if _, err := os.Stat(path); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "file not found"})
		return
	}
	c.File(path)
}

// UploadNote POST /api/notes/upload (multipart file upload)
func (h *NotesHandler) UploadNote(c *gin.Context) {
	file, header, err := c.Request.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "file is required"})
		return
	}
	defer file.Close()

	name := sanitize(header.Filename)
	if name == "" {
		name = "upload.txt"
	}

	path := filepath.Join(notesDir, name)
	out, err := os.Create(path)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create file"})
		return
	}
	defer out.Close()

	io.Copy(out, file)
	c.JSON(http.StatusOK, gin.H{"name": name, "message": "uploaded"})
}
