"use client";

import {
  hasWorkspaceConfirmation,
  publishVoiceCompletion,
  takeWorkspaceConfirmation,
  type WorkspaceConfirmation,
  voiceControl,
} from "@/lib/voice/workspace-capabilities";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiFailure,
  createTask,
  deleteTask,
  listGoals,
  listReminders,
  listTasks,
  updateTask,
  type GoalResponse,
  type ReminderResponse,
  type TaskCreateRequest,
  type TaskResponse,
  type TaskUpdateRequest,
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

export function TasksWorkspace() {
  const [tasks, setTasks] = useState<TaskResponse[]>([]);
  const [goals, setGoals] = useState<GoalResponse[]>([]);
  const [reminders, setReminders] = useState<ReminderResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<
    "all" | TaskResponse["status"]
  >("all");
  const [goalFilter, setGoalFilter] = useState<string>("all");

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [status, setStatus] = useState<TaskResponse["status"]>("pending");
  const [goalId, setGoalId] = useState<string>("");
  const [dueAt, setDueAt] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tasksData, goalsData, remindersData] = await Promise.all([
        listTasks(
          statusFilter === "all" ? undefined : statusFilter,
          goalFilter === "all" ? undefined : goalFilter,
        ),
        listGoals(),
        listReminders().catch(() => []),
      ]);
      setTasks(tasksData);
      setGoals(goalsData);
      setReminders(remindersData);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, goalFilter]);

  useEffect(() => {
    const initial = setTimeout(() => void fetchData(), 0);
    return () => clearTimeout(initial);
  }, [fetchData]);

  const openCreateModal = () => {
    setTitle("");
    setDescription("");
    setPriority("medium");
    setStatus("pending");
    setGoalId(goalFilter !== "all" ? goalFilter : "");
    setDueAt("");
    setFormError(null);
    setIsCreateOpen(true);
  };

  const openEditModal = (task: TaskResponse) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description ?? "");
    setPriority(task.priority);
    setStatus(task.status);
    setGoalId(task.goal_id ?? "");
    setDueAt(task.due_at ? task.due_at.slice(0, 16) : "");
    setFormError(null);
  };

  const closeModals = () => {
    setIsCreateOpen(false);
    setEditingTask(null);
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
      const payload: TaskCreateRequest = {
        title: trimmedTitle,
        description: description.trim() || null,
        priority,
        goal_id: goalId ? goalId : null,
        due_at: dueAt ? new Date(dueAt).toISOString() : null,
      };
      await createTask(payload);
      closeModals();
      await fetchData();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Title must not be empty or whitespace only");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: TaskUpdateRequest = {
        title: trimmedTitle,
        description: description.trim() || null,
        priority,
        status,
        expected_updated_at: editingTask.updated_at,
        goal_id: goalId ? goalId : null,
        due_at: dueAt ? new Date(dueAt).toISOString() : null,
      };
      await updateTask(editingTask.id, payload);
      closeModals();
      await fetchData();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleComplete = async (
    task: TaskResponse,
    voiceConfirmed?: WorkspaceConfirmation,
  ) => {
    const nextStatus =
      voiceConfirmed?.restore?.control === "task.toggle"
        ? voiceConfirmed.restore.status
        : task.status === "completed"
          ? "pending"
          : "completed";
    try {
      const updated = await updateTask(task.id, {
        status: nextStatus,
        expected_updated_at: voiceConfirmed ? task.updated_at : undefined,
      });
      if (voiceConfirmed)
        publishVoiceCompletion({
          control: "task.toggle",
          record: updated.id,
          revision: updated.updated_at,
          status: task.status,
        });
      await fetchData();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleDelete = async (
    taskId: string,
    taskTitle: string,
    voiceConfirmed: boolean,
  ) => {
    if (
      !voiceConfirmed &&
      !window.confirm(`Are you sure you want to delete "${taskTitle}"?`)
    ) {
      return;
    }
    try {
      await deleteTask(taskId);
      await fetchData();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const formatDueDate = (due: string | null) => {
    if (!due) return null;
    try {
      const date = new Date(due);
      return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return due;
    }
  };

  const goalMap = new Map(goals.map((g) => [g.id, g.title]));

  return (
    <div className={collectionStyles.view}>
      {/* Workspace Header */}
      <div className="goals-header">
        <div>
          <h2 className="goals-title">Tasks</h2>
          <p className="goals-subtitle">
            Track actionable items, daily to-dos, and goal-linked executions.
          </p>
        </div>
        <button
          className="create-goal-btn"
          {...voiceControl("task.new")}
          onClick={openCreateModal}
          aria-label="Create new task"
        >
          <Icon name="plus" size={16} /> New Task
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="status-filter-bar">
        <div role="tablist" aria-label="Task status filter">
          {(
            ["all", "pending", "in_progress", "completed", "cancelled"] as const
          ).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={statusFilter === s}
              className={`filter-pill ${statusFilter === s ? "active" : ""}`}
              {...voiceControl("task.filter")}
              onClick={() => setStatusFilter(s)}
            >
              {s === "in_progress"
                ? "In Progress"
                : s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>

        {goals.length > 0 && (
          <div className="goal-filter">
            <label htmlFor="goal-filter-select">Goal:</label>
            <select
              {...voiceControl("task.goal_filter")}
              id="goal-filter-select"
              value={goalFilter}
              onChange={(e) => setGoalFilter(e.target.value)}
            >
              <option value="all">All Goals</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Global Error Banner */}
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button
            {...voiceControl("workspace.retry")}
            onClick={() => void fetchData()}
          >
            Retry
          </button>
        </div>
      )}

      {/* Tasks Content */}
      {loading ? (
        <div className="empty-state">Loading tasks…</div>
      ) : tasks.length === 0 ? (
        <div className="empty-state">
          <p>No tasks found.</p>
          <button
            className="create-goal-inline-btn"
            {...voiceControl("task.new")}
            onClick={openCreateModal}
          >
            Create your first task
          </button>
        </div>
      ) : (
        <ul className="goals-list" aria-label="Tasks list">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="goal-card"
              data-voice-result={task.id}
              data-voice-revision={task.updated_at}
              tabIndex={-1}
              data-status={task.status}
            >
              <div className="goal-card-main">
                <div className="goal-card-header">
                  <h3 className="goal-title">{task.title}</h3>
                  <div className="goal-badges">
                    {(() => {
                      const taskRems = reminders.filter(
                        (r) => r.task_id === task.id,
                      );
                      if (taskRems.length === 0) return null;
                      const tooltip = taskRems
                        .map(
                          (r) =>
                            `${new Date(r.remind_at).toLocaleString()}${r.description ? ` — ${r.description}` : ""}`,
                        )
                        .join("\n");
                      return (
                        <span
                          title={tooltip}
                          aria-label="Has reminder"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            opacity: 0.85,
                          }}
                        >
                          <Icon name="reminders" size={14} />
                        </span>
                      );
                    })()}
                    {task.goal_id && (
                      <span
                        className="status-badge"
                        title={`Linked Goal: ${goalMap.get(task.goal_id) ?? task.goal_id}`}
                      >
                        <Icon name="goals" size={13} />{" "}
                        {goalMap.get(task.goal_id) ?? "Linked Goal"}
                      </span>
                    )}
                    <span
                      className={`priority-badge priority-${task.priority}`}
                    >
                      {task.priority.toUpperCase()}
                    </span>
                    <span className={`status-badge status-${task.status}`}>
                      {task.status.replace("_", " ")}
                    </span>
                  </div>
                </div>

                {task.description && (
                  <p className="goal-description">{task.description}</p>
                )}

                <div className="goal-meta">
                  {task.due_at && (
                    <span className="goal-deadline" title={task.due_at}>
                      <Icon name="calendar" size={13} /> Due{" "}
                      {formatDueDate(task.due_at)}
                    </span>
                  )}
                  <span className="goal-date">
                    Created {new Date(task.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="goal-actions">
                <button
                  className="action-btn toggle-btn"
                  {...voiceControl("task.toggle", task.id)}
                  onClick={(event) =>
                    void handleToggleComplete(
                      task,
                      takeWorkspaceConfirmation(event.nativeEvent),
                    )
                  }
                  title={
                    task.status === "completed"
                      ? "Mark as Pending"
                      : "Mark as Completed"
                  }
                  aria-label={
                    task.status === "completed"
                      ? `Reopen ${task.title}`
                      : `Complete ${task.title}`
                  }
                >
                  {task.status === "completed" ? "Reopen" : "Complete"}
                </button>
                <button
                  className="action-btn edit-btn"
                  {...voiceControl("task.edit", task.id)}
                  onClick={() => openEditModal(task)}
                  aria-label={`Edit ${task.title}`}
                >
                  <Icon name="edit" size={14} /> Edit
                </button>
                <button
                  className="action-btn delete-btn"
                  {...voiceControl("task.delete", task.id)}
                  onClick={(event) =>
                    void handleDelete(
                      task.id,
                      task.title,
                      hasWorkspaceConfirmation(event.nativeEvent),
                    )
                  }
                  aria-label={`Delete ${task.title}`}
                >
                  <Icon name="trash" size={14} /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Create / Edit Task Modal */}
      {(isCreateOpen || editingTask) && (
        <Dialog
          title={isCreateOpen ? "Create Task" : "Edit Task"}
          onClose={closeModals}
        >
          <form
            data-voice-edit={editingTask?.id}
            data-voice-revision={editingTask?.updated_at}
            onSubmit={isCreateOpen ? handleCreateSubmit : handleEditSubmit}
            className="goal-form"
          >
            <div className="form-group">
              <label htmlFor="task-title">Title *</label>
              <input
                {...voiceControl("form.title")}
                id="task-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Complete Arithmetic revision, Solve 50 VARC questions"
                maxLength={200}
                required
                autoFocus
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-description">Description</label>
              <textarea
                {...voiceControl("form.description")}
                id="task-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional details or context…"
                rows={3}
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="task-priority">Priority</label>
                <select
                  {...voiceControl("form.priority")}
                  id="task-priority"
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as "low" | "medium" | "high")
                  }
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>

              {editingTask && (
                <div className="form-group">
                  <label htmlFor="task-status">Status</label>
                  <select
                    {...voiceControl("form.status")}
                    id="task-status"
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as TaskResponse["status"])
                    }
                  >
                    <option value="pending">Pending</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              )}
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="task-goal">Linked Goal</label>
                <select
                  {...voiceControl("form.goal")}
                  id="task-goal"
                  value={goalId}
                  onChange={(e) => setGoalId(e.target.value)}
                >
                  <option value="">None (Standalone)</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="task-due">Due Date</label>
                <input
                  {...voiceControl("form.date")}
                  id="task-due"
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </div>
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
                {...voiceControl("form.cancel")}
                onClick={closeModals}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                {...voiceControl("form.submit")}
                type="submit"
                className="submit-btn"
                disabled={submitting || !title.trim()}
              >
                {submitting
                  ? "Saving…"
                  : isCreateOpen
                    ? "Create Task"
                    : "Save Changes"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
