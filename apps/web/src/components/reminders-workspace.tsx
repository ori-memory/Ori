"use client";

import {
  hasWorkspaceConfirmation,
  voiceControl,
} from "@/lib/voice/workspace-capabilities";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiFailure,
  createReminder,
  deleteReminder,
  listGoals,
  listReminders,
  listTasks,
  updateReminder,
  type GoalResponse,
  type ReminderCreateRequest,
  type ReminderResponse,
  type ReminderUpdateRequest,
  type TaskResponse,
} from "@/lib/api";
import { Dialog } from "./ui/dialog";
import { Icon } from "./ui/icon";
import collectionStyles from "./collection-workspace.module.css";

function errorMessage(error: unknown): string {
  if (error instanceof ApiFailure || error instanceof Error) {
    return error.message;
  }
  return "An unexpected error occurred.";
}

// Convert UTC ISO string to local input value "YYYY-MM-DDTHH:mm"
function toLocalDatetimeInput(isoString: string): string {
  const d = new Date(isoString);
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function RemindersWorkspace() {
  const [reminders, setReminders] = useState<ReminderResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Status Filter: "all" | "triggered" | "pending" | "dismissed" | "cancelled"
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingReminder, setEditingReminder] =
    useState<ReminderResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [remindAt, setRemindAt] = useState("");
  const [goalId, setGoalId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [goals, setGoals] = useState<GoalResponse[]>([]);
  const [tasks, setTasks] = useState<TaskResponse[]>([]);

  const fetchReminders = useCallback(async (isPolling = false) => {
    if (!isPolling) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await listReminders();
      setReminders(data);
      if (!isPolling) {
        const [goalsData, tasksData] = await Promise.all([
          listGoals().catch(() => []),
          listTasks().catch(() => []),
        ]);
        setGoals(goalsData);
        setTasks(tasksData);
      }
    } catch (err) {
      if (!isPolling) {
        setError(errorMessage(err));
      }
    } finally {
      if (!isPolling) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => void fetchReminders(), 0);
    const interval = setInterval(() => {
      void fetchReminders(true);
    }, 20000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [fetchReminders]);

  const openCreateModal = () => {
    setTitle("");
    setDescription("");
    // Default to 1 hour in future for convenience
    const defaultFuture = new Date(Date.now() + 60 * 60 * 1000);
    setRemindAt(toLocalDatetimeInput(defaultFuture.toISOString()));
    setGoalId("");
    setTaskId("");
    setFormError(null);
    setIsCreateOpen(true);
  };

  const openEditModal = (reminder: ReminderResponse) => {
    setEditingReminder(reminder);
    setTitle(reminder.title);
    setDescription(reminder.description ?? "");
    setRemindAt(toLocalDatetimeInput(reminder.remind_at));
    setFormError(null);
  };

  const closeModals = () => {
    setIsCreateOpen(false);
    setEditingReminder(null);
    setFormError(null);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only.");
      return;
    }
    if (!remindAt) {
      setFormError("Please select a date and time for the reminder.");
      return;
    }

    const isoRemindAt = new Date(remindAt).toISOString();
    const payload: ReminderCreateRequest = {
      title: trimmedTitle,
      description: description.trim() || null,
      remind_at: isoRemindAt,
      goal_id: goalId || null,
      task_id: taskId || null,
    };

    setSubmitting(true);
    try {
      await createReminder(payload);
      closeModals();
      await fetchReminders();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingReminder) return;

    setFormError(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only.");
      return;
    }

    const isoRemindAt = remindAt ? new Date(remindAt).toISOString() : undefined;

    const payload: ReminderUpdateRequest = {
      title: trimmedTitle,
      description: description.trim() || null,
      remind_at: isoRemindAt,
    };

    setSubmitting(true);
    try {
      await updateReminder(editingReminder.id, payload);
      closeModals();
      await fetchReminders();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = async (reminderId: string) => {
    try {
      await updateReminder(reminderId, { status: "dismissed" });
      await fetchReminders();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleCancel = async (reminderId: string) => {
    try {
      await updateReminder(reminderId, { status: "cancelled" });
      await fetchReminders();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleDelete = async (reminderId: string, voiceConfirmed: boolean) => {
    if (
      !voiceConfirmed &&
      !confirm("Are you sure you want to delete this reminder?")
    )
      return;
    try {
      await deleteReminder(reminderId);
      await fetchReminders();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const filteredReminders = reminders.filter((reminder) => {
    if (filterStatus === "all") return true;
    return reminder.status === filterStatus;
  });

  const dueNowCount = reminders.filter((r) => r.status === "triggered").length;

  return (
    <div className={collectionStyles.view} data-testid="reminders-workspace">
      <div className="workspace-subnav">
        <div className="subnav-left">
          <h2>Reminders</h2>
          <p className="goals-subtitle">
            A place for the things you don’t want to miss.
          </p>
          <span className="count-badge">{reminders.length} total</span>
          {dueNowCount > 0 && (
            <span className="badge" data-testid="due-now-badge">
              {dueNowCount} due now
            </span>
          )}
        </div>
        <div className="subnav-right">
          <button
            className="action-btn primary-btn"
            {...voiceControl("reminder.new")}
            onClick={openCreateModal}
            data-testid="new-reminder-btn"
          >
            <Icon name="plus" size={16} /> New reminder
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <div className="filter-group">
          <label htmlFor="status-filter">Filter:</label>
          <div className="pill-filters" id="status-filter" role="group">
            {[
              { label: "All", value: "all" },
              { label: "Due now", value: "triggered" },
              { label: "Upcoming", value: "pending" },
              { label: "Dismissed", value: "dismissed" },
              { label: "Cancelled", value: "cancelled" },
            ].map((f) => (
              <button
                key={f.value}
                type="button"
                className={`pill-btn ${filterStatus === f.value ? "active" : ""}`}
                {...voiceControl("reminder.filter")}
                onClick={() => setFilterStatus(f.value)}
                data-testid={`filter-${f.value}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="empty-state">Loading reminders…</div>
      ) : filteredReminders.length === 0 ? (
        <div className="empty-state" data-testid="reminders-empty-state">
          No reminders found in this category.
        </div>
      ) : (
        <div className="structured-grid">
          {filteredReminders.map((reminder) => {
            const isDueNow = reminder.status === "triggered";
            return (
              <article
                key={reminder.id}
                className={`structured-card reminder-card ${isDueNow ? "due-now-card" : ""}`}
                data-testid={`reminder-card-${reminder.id}`}
                data-voice-result={reminder.id}
                tabIndex={-1}
              >
                <div className="card-header">
                  <div className="badges-row">
                    <span
                      className={`badge status-badge status-${reminder.status}`}
                    >
                      {reminder.status === "triggered" && "Due now"}
                      {reminder.status === "pending" && "Pending"}
                      {reminder.status === "dismissed" && "Dismissed"}
                      {reminder.status === "cancelled" && "Cancelled"}
                    </span>
                  </div>
                  <div className="card-actions">
                    {isDueNow && (
                      <button
                        className="action-btn primary-btn"
                        {...voiceControl("reminder.dismiss", reminder.id)}
                        onClick={() => void handleDismiss(reminder.id)}
                        data-testid={`dismiss-reminder-${reminder.id}`}
                      >
                        Dismiss
                      </button>
                    )}
                    {reminder.status === "pending" && (
                      <>
                        <button
                          className="action-btn text-btn"
                          {...voiceControl("reminder.cancel", reminder.id)}
                          onClick={() => void handleCancel(reminder.id)}
                          data-testid={`cancel-reminder-${reminder.id}`}
                          title="Cancel reminder"
                        >
                          Cancel
                        </button>
                        <button
                          className="action-btn text-btn"
                          {...voiceControl("reminder.edit", reminder.id)}
                          onClick={() => openEditModal(reminder)}
                          data-testid={`edit-reminder-${reminder.id}`}
                          title="Edit reminder"
                        >
                          Edit
                        </button>
                      </>
                    )}
                    {(reminder.status === "dismissed" ||
                      reminder.status === "cancelled") && (
                      <button
                        className="action-btn text-btn"
                        {...voiceControl("reminder.edit", reminder.id)}
                        onClick={() => openEditModal(reminder)}
                        data-testid={`reschedule-reminder-${reminder.id}`}
                        title="Reschedule reminder"
                      >
                        Reschedule
                      </button>
                    )}
                    <button
                      className="action-btn text-btn delete-btn"
                      {...voiceControl("reminder.delete", reminder.id)}
                      onClick={(event) =>
                        void handleDelete(
                          reminder.id,
                          hasWorkspaceConfirmation(event.nativeEvent),
                        )
                      }
                      data-testid={`delete-reminder-${reminder.id}`}
                      title="Delete reminder"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                <h3 className="card-title">{reminder.title}</h3>

                {reminder.description && (
                  <p className="card-description">{reminder.description}</p>
                )}

                <div className="card-footer">
                  <div>
                    <strong>Remind at: </strong>
                    <span>{new Date(reminder.remind_at).toLocaleString()}</span>
                  </div>
                  {reminder.triggered_at && (
                    <div>
                      <strong>Triggered at: </strong>
                      <span>
                        {new Date(reminder.triggered_at).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {reminder.dismissed_at && (
                    <div>
                      <strong>Dismissed at: </strong>
                      <span>
                        {new Date(reminder.dismissed_at).toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create Reminder Modal */}
      {isCreateOpen && (
        <Dialog title="Create New Reminder" onClose={closeModals}>
          <form onSubmit={handleCreateSubmit}>
            <div className="modal-body">
              {formError && (
                <div className="error-banner" role="alert">
                  {formError}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="create-reminder-title">
                  Title <span className="required">*</span>
                </label>
                <input
                  {...voiceControl("form.title")}
                  id="create-reminder-title"
                  type="text"
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Call accountant regarding taxes"
                  required
                  data-testid="create-reminder-title-input"
                />
              </div>
              <div className="form-group">
                <label htmlFor="create-reminder-time">
                  Remind Date & Time <span className="required">*</span>
                </label>
                <input
                  {...voiceControl("form.date")}
                  id="create-reminder-time"
                  type="datetime-local"
                  value={remindAt}
                  onChange={(e) => setRemindAt(e.target.value)}
                  required
                  data-testid="create-reminder-time-input"
                />
              </div>

              <div className="form-group">
                <label htmlFor="create-reminder-goal">
                  Link to Goal (optional)
                </label>
                <select
                  {...voiceControl("form.goal")}
                  id="create-reminder-goal"
                  value={goalId}
                  onChange={(e) => setGoalId(e.target.value)}
                >
                  <option value="">None (Individual reminder)</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="create-reminder-task">
                  Link to Task (optional)
                </label>
                <select
                  {...voiceControl("form.task")}
                  id="create-reminder-task"
                  value={taskId}
                  onChange={(e) => setTaskId(e.target.value)}
                >
                  <option value="">None</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="create-reminder-desc">
                  Description (optional)
                </label>
                <textarea
                  {...voiceControl("form.description")}
                  id="create-reminder-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Add details, links, or notes..."
                  data-testid="create-reminder-desc-input"
                />
              </div>
            </div>
            <footer className="modal-footer">
              <button
                type="button"
                className="action-btn text-btn"
                {...voiceControl("form.cancel")}
                onClick={closeModals}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                {...voiceControl("form.submit")}
                type="submit"
                className="action-btn primary-btn"
                disabled={submitting}
                data-testid="submit-create-reminder"
              >
                {submitting ? "Creating…" : "Create Reminder"}
              </button>
            </footer>
          </form>
        </Dialog>
      )}

      {/* Edit / Reschedule Reminder Modal */}
      {editingReminder && (
        <Dialog
          title={
            editingReminder.status === "dismissed" ||
            editingReminder.status === "cancelled"
              ? "Reschedule Reminder"
              : "Edit Reminder"
          }
          onClose={closeModals}
        >
          <form onSubmit={handleEditSubmit}>
            <div className="modal-body">
              {formError && (
                <div className="error-banner" role="alert">
                  {formError}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="edit-reminder-title">
                  Title <span className="required">*</span>
                </label>
                <input
                  {...voiceControl("form.title")}
                  id="edit-reminder-title"
                  type="text"
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  data-testid="edit-reminder-title-input"
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-reminder-time">
                  Remind Date & Time <span className="required">*</span>
                </label>
                <input
                  {...voiceControl("form.date")}
                  id="edit-reminder-time"
                  type="datetime-local"
                  value={remindAt}
                  onChange={(e) => setRemindAt(e.target.value)}
                  required
                  data-testid="edit-reminder-time-input"
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-reminder-desc">
                  Description (optional)
                </label>
                <textarea
                  {...voiceControl("form.description")}
                  id="edit-reminder-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  data-testid="edit-reminder-desc-input"
                />
              </div>
            </div>
            <footer className="modal-footer">
              <button
                type="button"
                className="action-btn text-btn"
                {...voiceControl("form.cancel")}
                onClick={closeModals}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                {...voiceControl("form.submit")}
                type="submit"
                className="action-btn primary-btn"
                disabled={submitting}
                data-testid="submit-edit-reminder"
              >
                {submitting ? "Saving…" : "Save Changes"}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </div>
  );
}
