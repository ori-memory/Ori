"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiFailure,
  createNote,
  deleteNote,
  listNotes,
  updateNote,
  type NoteCreateRequest,
  type NoteResponse,
  type NoteUpdateRequest,
} from "@/lib/api";

function errorMessage(error: unknown): string {
  if (error instanceof ApiFailure || error instanceof Error) {
    return error.message;
  }
  return "An unexpected error occurred.";
}

export function NotesWorkspace() {
  const [notes, setNotes] = useState<NoteResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  const fetchNotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listNotes();
      setNotes(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNotes();
  }, [fetchNotes]);

  const openCreateModal = () => {
    setTitle("");
    setContent("");
    setFormError(null);
    setIsCreateOpen(true);
  };

  const openEditModal = (note: NoteResponse) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setFormError(null);
  };

  const closeModals = () => {
    setIsCreateOpen(false);
    setEditingNote(null);
    setFormError(null);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only");
      return;
    }
    if (!content.trim()) {
      setFormError("Content must not be empty or whitespace only");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: NoteCreateRequest = {
        title: trimmedTitle,
        content,
      };
      await createNote(payload);
      closeModals();
      await fetchNotes();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingNote) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only");
      return;
    }
    if (!content.trim()) {
      setFormError("Content must not be empty or whitespace only");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: NoteUpdateRequest = {
        title: trimmedTitle,
        content,
      };
      await updateNote(editingNote.id, payload);
      closeModals();
      await fetchNotes();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (noteId: string, noteTitle: string) => {
    if (!window.confirm(`Are you sure you want to delete "${noteTitle}"?`)) {
      return;
    }
    try {
      await deleteNote(noteId);
      await fetchNotes();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="goals-view">
      {/* Workspace Header */}
      <div className="goals-header">
        <div>
          <h2 className="goals-title">Notes</h2>
          <p className="goals-subtitle">
            Capture personal thoughts, study summaries, and reference ideas.
          </p>
        </div>
        <button
          className="create-goal-btn"
          onClick={openCreateModal}
          aria-label="Create new note"
        >
          <span>➕</span> New Note
        </button>
      </div>

      {/* Global Error Banner */}
      {error && (
        <div className="error-banner" role="alert">
          <span>⚠️ {error}</span>
          <button onClick={() => void fetchNotes()}>Retry</button>
        </div>
      )}

      {/* Notes Content */}
      {loading ? (
        <div className="empty-state">Loading notes…</div>
      ) : notes.length === 0 ? (
        <div className="empty-state">
          <p>No notes found.</p>
          <button
            className="create-goal-inline-btn"
            onClick={openCreateModal}
          >
            Create your first note
          </button>
        </div>
      ) : (
        <ul className="goals-list" aria-label="Notes list">
          {notes.map((note) => (
            <li key={note.id} className="goal-card">
              <div className="goal-card-main">
                <div className="goal-card-header">
                  <h3 className="goal-title">{note.title}</h3>
                </div>

                <div
                  style={{
                    whiteSpace: "pre-wrap",
                    margin: "8px 0",
                    color: "var(--color-muted, #94a3b8)",
                    fontSize: "0.92rem",
                    lineHeight: "1.5",
                  }}
                >
                  {note.content}
                </div>

                <div className="goal-meta">
                  <span className="goal-date">
                    Created {new Date(note.created_at).toLocaleDateString()}
                  </span>
                  <span className="goal-date">
                    Updated {new Date(note.updated_at).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="goal-actions">
                <button
                  className="action-btn edit-btn"
                  onClick={() => openEditModal(note)}
                  aria-label={`Edit ${note.title}`}
                >
                  ✏️ Edit
                </button>
                <button
                  className="action-btn delete-btn"
                  onClick={() => void handleDelete(note.id, note.title)}
                  aria-label={`Delete ${note.title}`}
                >
                  🗑️ Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Create / Edit Note Modal */}
      {(isCreateOpen || editingNote) && (
        <div className="modal-overlay" onClick={closeModals}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                {isCreateOpen ? "Create Note" : "Edit Note"}
              </h3>
              <button
                className="modal-close-btn"
                onClick={closeModals}
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>

            <form
              onSubmit={isCreateOpen ? handleCreateSubmit : handleEditSubmit}
              className="goal-form"
            >
              <div className="form-group">
                <label htmlFor="note-title">Title *</label>
                <input
                  id="note-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. DBMS Normalization summary, CAT QA formulas"
                  maxLength={200}
                  required
                  autoFocus
                />
              </div>

              <div className="form-group">
                <label htmlFor="note-content">Content *</label>
                <textarea
                  id="note-content"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write your thoughts, summary, or reference notes here…"
                  rows={6}
                  required
                />
              </div>

              {formError && (
                <p className="error" role="alert">
                  {formError}
                </p>
              )}

              <div className="modal-footer">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={closeModals}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="submit-btn"
                  disabled={submitting || !title.trim() || !content.trim()}
                >
                  {submitting
                    ? "Saving…"
                    : isCreateOpen
                      ? "Create Note"
                      : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
