"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiFailure,
  createGoal,
  deleteGoal,
  listGoals,
  updateGoal,
  type GoalCreateRequest,
  type GoalResponse,
  type GoalUpdateRequest,
} from "@/lib/api";

function errorMessage(error: unknown): string {
  if (error instanceof ApiFailure || error instanceof Error) {
    return error.message;
  }
  return "An unexpected error occurred.";
}

export function GoalsWorkspace() {
  const [goals, setGoals] = useState<GoalResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<
    "all" | GoalResponse["status"]
  >("all");

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [deadline, setDeadline] = useState("");
  const [status, setStatus] = useState<GoalResponse["status"]>("active");

  const fetchGoals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listGoals(
        statusFilter === "all" ? undefined : statusFilter,
      );
      setGoals(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchGoals();
  }, [fetchGoals]);

  const openCreateModal = () => {
    setTitle("");
    setDescription("");
    setPriority("medium");
    setDeadline("");
    setStatus("active");
    setFormError(null);
    setIsCreateOpen(true);
  };

  const openEditModal = (goal: GoalResponse) => {
    setEditingGoal(goal);
    setTitle(goal.title);
    setDescription(goal.description ?? "");
    setPriority(goal.priority);
    setDeadline(goal.deadline ? goal.deadline.slice(0, 16) : "");
    setStatus(goal.status);
    setFormError(null);
  };

  const closeModals = () => {
    setIsCreateOpen(false);
    setEditingGoal(null);
    setFormError(null);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: GoalCreateRequest = {
        title: trimmedTitle,
        description: description.trim() || null,
        priority,
        deadline: deadline ? new Date(deadline).toISOString() : null,
      };
      await createGoal(payload);
      closeModals();
      await fetchGoals();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingGoal) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: GoalUpdateRequest = {
        title: trimmedTitle,
        description: description.trim() || null,
        priority,
        status,
        deadline: deadline ? new Date(deadline).toISOString() : null,
      };
      await updateGoal(editingGoal.id, payload);
      closeModals();
      await fetchGoals();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleComplete = async (goal: GoalResponse) => {
    const nextStatus = goal.status === "completed" ? "active" : "completed";
    try {
      await updateGoal(goal.id, { status: nextStatus });
      await fetchGoals();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleDelete = async (goalId: string, goalTitle: string) => {
    if (!window.confirm(`Are you sure you want to delete "${goalTitle}"?`)) {
      return;
    }
    try {
      await deleteGoal(goalId);
      await fetchGoals();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const formatDeadline = (dl: string | null) => {
    if (!dl) return null;
    try {
      const date = new Date(dl);
      return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return dl;
    }
  };

  return (
    <div className="goals-view">
      {/* Workspace Header */}
      <div className="goals-header">
        <div>
          <h2 className="goals-title">Goals</h2>
          <p className="goals-subtitle">
            Track key outcomes, target milestones, and personal objectives.
          </p>
        </div>
        <button
          className="create-goal-btn"
          onClick={openCreateModal}
          aria-label="Create new goal"
        >
          <span>➕</span> New Goal
        </button>
      </div>

      {/* Status Filter Tabs */}
      <div className="status-filter-bar" role="tablist" aria-label="Goal status filter">
        {(["all", "active", "completed", "paused", "cancelled"] as const).map(
          (s) => (
            <button
              key={s}
              role="tab"
              aria-selected={statusFilter === s}
              className={`filter-pill ${statusFilter === s ? "active" : ""}`}
              onClick={() => setStatusFilter(s)}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ),
        )}
      </div>

      {/* Global Error Banner */}
      {error && (
        <div className="error-banner" role="alert">
          <span>⚠️ {error}</span>
          <button onClick={() => void fetchGoals()}>Retry</button>
        </div>
      )}

      {/* Goals Content */}
      {loading ? (
        <div className="empty-state">Loading goals…</div>
      ) : goals.length === 0 ? (
        <div className="empty-state">
          <p>No goals found.</p>
          <button
            className="create-goal-inline-btn"
            onClick={openCreateModal}
          >
            Create your first goal
          </button>
        </div>
      ) : (
        <ul className="goals-list" aria-label="Goals list">
          {goals.map((goal) => (
            <li key={goal.id} className="goal-card" data-status={goal.status}>
              <div className="goal-card-main">
                <div className="goal-card-header">
                  <h3 className="goal-title">{goal.title}</h3>
                  <div className="goal-badges">
                    <span
                      className={`priority-badge priority-${goal.priority}`}
                    >
                      {goal.priority.toUpperCase()}
                    </span>
                    <span className={`status-badge status-${goal.status}`}>
                      {goal.status}
                    </span>
                  </div>
                </div>

                {goal.description && (
                  <p className="goal-description">{goal.description}</p>
                )}

                <div className="goal-meta">
                  {goal.deadline && (
                    <span className="goal-deadline" title={goal.deadline}>
                      📅 Due {formatDeadline(goal.deadline)}
                    </span>
                  )}
                  <span className="goal-date">
                    Created {new Date(goal.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="goal-actions">
                <button
                  className="action-btn toggle-btn"
                  onClick={() => void handleToggleComplete(goal)}
                  title={
                    goal.status === "completed"
                      ? "Mark as Active"
                      : "Mark as Completed"
                  }
                  aria-label={
                    goal.status === "completed"
                      ? `Reopen ${goal.title}`
                      : `Complete ${goal.title}`
                  }
                >
                  {goal.status === "completed" ? "↩️ Reopen" : "✅ Complete"}
                </button>
                <button
                  className="action-btn edit-btn"
                  onClick={() => openEditModal(goal)}
                  aria-label={`Edit ${goal.title}`}
                >
                  ✏️ Edit
                </button>
                <button
                  className="action-btn delete-btn"
                  onClick={() => void handleDelete(goal.id, goal.title)}
                  aria-label={`Delete ${goal.title}`}
                >
                  🗑️ Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Create / Edit Goal Modal */}
      {(isCreateOpen || editingGoal) && (
        <div className="modal-overlay" onClick={closeModals}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                {isCreateOpen ? "Create Goal" : "Edit Goal"}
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
                <label htmlFor="goal-title">Title *</label>
                <input
                  id="goal-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Crack CAT, Learn LangChain"
                  maxLength={200}
                  required
                  autoFocus
                />
              </div>

              <div className="form-group">
                <label htmlFor="goal-description">Description</label>
                <textarea
                  id="goal-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional details or context…"
                  rows={3}
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="goal-priority">Priority</label>
                  <select
                    id="goal-priority"
                    value={priority}
                    onChange={(e) =>
                      setPriority(
                        e.target.value as "low" | "medium" | "high",
                      )
                    }
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>

                {editingGoal && (
                  <div className="form-group">
                    <label htmlFor="goal-status">Status</label>
                    <select
                      id="goal-status"
                      value={status}
                      onChange={(e) =>
                        setStatus(
                          e.target.value as GoalResponse["status"],
                        )
                      }
                    >
                      <option value="active">Active</option>
                      <option value="completed">Completed</option>
                      <option value="paused">Paused</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="goal-deadline">Target Deadline</label>
                <input
                  id="goal-deadline"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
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
                  disabled={submitting || !title.trim()}
                >
                  {submitting
                    ? "Saving…"
                    : isCreateOpen
                      ? "Create Goal"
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
