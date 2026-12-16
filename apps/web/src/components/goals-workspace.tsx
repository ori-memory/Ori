"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiFailure,
  createGoal,
  deleteGoal,
  listGoals,
  listNotes,
  listReminders,
  listTasks,
  updateGoal,
  updateTask,
  type GoalCreateRequest,
  type GoalResponse,
  type GoalUpdateRequest,
  type NoteResponse,
  type ReminderResponse,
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

export function GoalsWorkspace() {
  const [goals, setGoals] = useState<GoalResponse[]>([]);
  const [allReminders, setAllReminders] = useState<ReminderResponse[]>([]);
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

  // Goal detail view states
  const [selectedGoal, setSelectedGoal] = useState<GoalResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [goalTasks, setGoalTasks] = useState<TaskResponse[]>([]);
  const [goalReminders, setGoalReminders] = useState<ReminderResponse[]>([]);
  const [goalNotes, setGoalNotes] = useState<NoteResponse[]>([]);
  const [detailTaskFilter, setDetailTaskFilter] = useState<
    "all" | TaskResponse["status"]
  >("all");
  const [editingGoalTask, setEditingGoalTask] = useState<TaskResponse | null>(
    null,
  );
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high">(
    "medium",
  );
  const [taskStatus, setTaskStatus] = useState<TaskResponse["status"]>("todo");

  const openGoalDetail = useCallback(async (goal: GoalResponse) => {
    setSelectedGoal(goal);
    setDetailLoading(true);
    try {
      const [allTasks, allReminders, allNotes] = await Promise.all([
        listTasks(),
        listReminders(),
        listNotes(),
      ]);
      const matchingTasks = allTasks.filter((t) => t.goal_id === goal.id);
      const taskIds = new Set(matchingTasks.map((t) => t.id));
      const matchingReminders = allReminders.filter(
        (r) => r.goal_id === goal.id || (r.task_id && taskIds.has(r.task_id)),
      );
      const goalTitleLower = goal.title.toLowerCase();
      const matchingNotes = allNotes.filter(
        (n) =>
          n.goal_id === goal.id ||
          n.title.toLowerCase().includes(goalTitleLower) ||
          n.content.toLowerCase().includes(goalTitleLower),
      );
      setGoalTasks(matchingTasks);
      setGoalReminders(matchingReminders);
      setGoalNotes(matchingNotes);
    } catch {
      setGoalTasks([]);
      setGoalReminders([]);
      setGoalNotes([]);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleToggleTaskInDetail = async (task: TaskResponse) => {
    const nextStatus = task.status === "completed" ? "todo" : "completed";
    try {
      const updated = await updateTask(task.id, { status: nextStatus });
      setGoalTasks((prev) =>
        prev.map((t) => (t.id === task.id ? updated : t)),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const openEditGoalTask = (task: TaskResponse) => {
    setEditingGoalTask(task);
    setTaskTitle(task.title);
    setTaskDescription(task.description ?? "");
    setTaskPriority(task.priority);
    setTaskStatus(task.status);
  };

  const handleSaveGoalTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingGoalTask || !taskTitle.trim()) return;
    try {
      const updated = await updateTask(editingGoalTask.id, {
        title: taskTitle.trim(),
        description: taskDescription.trim() || null,
        priority: taskPriority,
        status: taskStatus,
      });
      setGoalTasks((prev) =>
        prev.map((t) => (t.id === updated.id ? updated : t)),
      );
      setEditingGoalTask(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const fetchGoals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, rems] = await Promise.all([
        listGoals(statusFilter === "all" ? undefined : statusFilter),
        listReminders().catch(() => []),
      ]);
      setGoals(data);
      setAllReminders(rems);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const initial = setTimeout(() => void fetchGoals(), 0);
    if (selectedGoal) {
    const completedCount = goalTasks.filter((t) => t.status === "completed").length;
    const totalCount = goalTasks.length;
    const progressPct =
      totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    const filteredGoalTasks =
      detailTaskFilter === "all"
        ? goalTasks
        : goalTasks.filter((t) => t.status === detailTaskFilter);

    return (
      <div className={collectionStyles.view}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "16px",
          }}
        >
          <button
            type="button"
            className="filter-pill"
            onClick={() => {
              setSelectedGoal(null);
              setDetailTaskFilter("all");
            }}
          >
            ← Back to Goals
          </button>
          <div className="goal-badges">
            <span className={`priority-badge priority-${selectedGoal.priority}`}>
              {selectedGoal.priority.toUpperCase()}
            </span>
            <span className={`status-badge status-${selectedGoal.status}`}>
              {selectedGoal.status}
            </span>
          </div>
        </div>

        <div className="goal-card" data-status={selectedGoal.status} style={{ marginBottom: "20px" }}>
          <div className="goal-card-main">
            <div className="goal-card-header">
              <h2 className="goal-title" style={{ fontSize: "1.25rem" }}>
                {selectedGoal.title}
              </h2>
            </div>
            {selectedGoal.description && (
              <p className="goal-description">{selectedGoal.description}</p>
            )}
            {selectedGoal.deadline && (
              <div className="goal-meta" style={{ marginBottom: "12px" }}>
                <span className="goal-deadline" title={selectedGoal.deadline}>
                  <Icon name="calendar" size={13} /> Due{" "}
                  {formatDeadline(selectedGoal.deadline)}
                </span>
              </div>
            )}

            <div style={{ marginTop: "8px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.85rem",
                  marginBottom: "6px",
                }}
              >
                <span>
                  Progress: {completedCount} of {totalCount} tasks completed
                </span>
                <strong>{progressPct}%</strong>
              </div>
              <div
                style={{
                  height: "8px",
                  borderRadius: "999px",
                  background: "rgba(128, 128, 128, 0.2)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: "100%",
                    borderRadius: "999px",
                    background:
                      progressPct === 100
                        ? "var(--accent-success, #22c55e)"
                        : "var(--accent-primary, #3b82f6)",
                    transition: "width 250ms ease",
                  }}
                />
              </div>
              {totalCount > 0 && progressPct === 100 && (
                <p
                  style={{
                    margin: "8px 0 0",
                    fontSize: "0.85rem",
                    color: "var(--accent-success, #22c55e)",
                  }}
                >
                  All tasks completed! Great momentum.
                </p>
              )}
            </div>
          </div>
        </div>

        {detailLoading ? (
          <p>Loading goal details…</p>
        ) : (
          <div style={{ display: "grid", gap: "24px" }}>
            <section>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  marginBottom: "12px",
                }}
              >
                <h3 style={{ margin: 0, fontSize: "1rem" }}>
                  Tasks ({filteredGoalTasks.length})
                </h3>
                <div role="tablist" aria-label="Filter goal tasks" style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {(["all", "todo", "in_progress", "completed"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={detailTaskFilter === s}
                      className={`filter-pill ${detailTaskFilter === s ? "active" : ""}`}
                      onClick={() => setDetailTaskFilter(s)}
                    >
                      {s === "all"
                        ? "All"
                        : s === "todo"
                          ? "To Do"
                          : s === "in_progress"
                            ? "In Progress"
                            : "Completed"}
                    </button>
                  ))}
                </div>
              </div>
              {filteredGoalTasks.length === 0 ? (
                <div className="empty-state">
                  <p>No tasks match this filter.</p>
                </div>
              ) : (
                <ul className="goals-list" aria-label="Goal tasks list">
                  {filteredGoalTasks.map((task) => (
                    <li key={task.id} className="goal-card" data-status={task.status}>
                      <div className="goal-card-main" style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <input
                          type="checkbox"
                          checked={task.status === "completed"}
                          onChange={() => void handleToggleTaskInDetail(task)}
                          aria-label={`Mark ${task.title} as ${task.status === "completed" ? "todo" : "completed"}`}
                        />
                        <div style={{ flex: 1 }}>
                          <div className="goal-card-header">
                            <span
                              className="goal-title"
                              style={{
                                textDecoration:
                                  task.status === "completed" ? "line-through" : "none",
                                opacity: task.status === "completed" ? 0.65 : 1,
                              }}
                            >
                              {task.title}
                            </span>
                            <div className="goal-badges">
                              {(() => {
                                const taskRems = goalReminders.filter(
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
                              <span className={`priority-badge priority-${task.priority}`}>
                                {task.priority.toUpperCase()}
                              </span>
                              <span className={`status-badge status-${task.status}`}>
                                {task.status.replace("_", " ")}
                              </span>
                              <button
                                type="button"
                                className="filter-pill"
                                onClick={() => openEditGoalTask(task)}
                                aria-label={`Edit ${task.title}`}
                              >
                                Edit
                              </button>
                            </div>
                          </div>
                          {task.description && (
                            <p className="goal-description">{task.description}</p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "1rem" }}>
                Reminders ({goalReminders.length})
              </h3>
              {goalReminders.length === 0 ? (
                <div className="empty-state">
                  <p>No reminders for this goal or its tasks.</p>
                </div>
              ) : (
                <ul className="goals-list" aria-label="Goal reminders list">
                  {goalReminders.map((rem) => (
                    <li key={rem.id} className="goal-card" data-status={rem.status}>
                      <div className="goal-card-main">
                        <div className="goal-card-header">
                          <span className="goal-title">{rem.title}</span>
                          <span className={`status-badge status-${rem.status}`}>
                            {rem.status}
                          </span>
                        </div>
                        <div className="goal-meta">
                          <span className="goal-deadline">
                            <Icon name="calendar" size={13} />{" "}
                            {new Date(rem.remind_at).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "1rem" }}>
                Related Notes ({goalNotes.length})
              </h3>
              {goalNotes.length === 0 ? (
                <div className="empty-state">
                  <p>No related notes found.</p>
                </div>
              ) : (
                <ul className="goals-list" aria-label="Goal notes list">
                  {goalNotes.map((note) => (
                    <li key={note.id} className="goal-card">
                      <div className="goal-card-main">
                        <div className="goal-card-header">
                          <span className="goal-title">{note.title}</span>
                        </div>
                        <p className="goal-description">{note.content}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {editingGoalTask && (
          <Dialog
            onClose={() => setEditingGoalTask(null)}
            title="Edit Task"
          >
          <form onSubmit={(e) => void handleSaveGoalTask(e)} style={{ display: "grid", gap: "12px" }}>
            <label>
              Title
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                required
              />
            </label>
            <label>
              Description
              <textarea
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                rows={3}
              />
            </label>
            <label>
              Priority
              <select
                value={taskPriority}
                onChange={(e) =>
                  setTaskPriority(e.target.value as "low" | "medium" | "high")
                }
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
            <label>
              Status
              <select
                value={taskStatus}
                onChange={(e) =>
                  setTaskStatus(e.target.value as TaskResponse["status"])
                }
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="filter-pill"
                onClick={() => setEditingGoalTask(null)}
              >
                Cancel
              </button>
              <button type="submit" className="filter-pill active">
                Save
              </button>
            </div>
          </form>
        </Dialog>
        )}
      </div>
    );
  }

  return () => clearTimeout(initial);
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

  if (selectedGoal) {
    const completedCount = goalTasks.filter((t) => t.status === "completed").length;
    const totalCount = goalTasks.length;
    const progressPct =
      totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    const filteredGoalTasks =
      detailTaskFilter === "all"
        ? goalTasks
        : goalTasks.filter((t) => t.status === detailTaskFilter);

    return (
      <div className={collectionStyles.view}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "16px",
          }}
        >
          <button
            type="button"
            className="filter-pill"
            onClick={() => {
              setSelectedGoal(null);
              setDetailTaskFilter("all");
            }}
          >
            ← Back to Goals
          </button>
          <div className="goal-badges">
            <span className={`priority-badge priority-${selectedGoal.priority}`}>
              {selectedGoal.priority.toUpperCase()}
            </span>
            <span className={`status-badge status-${selectedGoal.status}`}>
              {selectedGoal.status}
            </span>
          </div>
        </div>

        <div className="goal-card" data-status={selectedGoal.status} style={{ marginBottom: "20px" }}>
          <div className="goal-card-main">
            <div className="goal-card-header">
              <h2 className="goal-title" style={{ fontSize: "1.25rem" }}>
                {selectedGoal.title}
              </h2>
            </div>
            {selectedGoal.description && (
              <p className="goal-description">{selectedGoal.description}</p>
            )}
            {selectedGoal.deadline && (
              <div className="goal-meta" style={{ marginBottom: "12px" }}>
                <span className="goal-deadline" title={selectedGoal.deadline}>
                  <Icon name="calendar" size={13} /> Due{" "}
                  {formatDeadline(selectedGoal.deadline)}
                </span>
              </div>
            )}

            <div style={{ marginTop: "8px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.85rem",
                  marginBottom: "6px",
                }}
              >
                <span>
                  Progress: {completedCount} of {totalCount} tasks completed
                </span>
                <strong>{progressPct}%</strong>
              </div>
              <div
                style={{
                  height: "8px",
                  borderRadius: "999px",
                  background: "rgba(128, 128, 128, 0.2)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: "100%",
                    borderRadius: "999px",
                    background:
                      progressPct === 100
                        ? "var(--accent-success, #22c55e)"
                        : "var(--accent-primary, #3b82f6)",
                    transition: "width 250ms ease",
                  }}
                />
              </div>
              {totalCount > 0 && progressPct === 100 && (
                <p
                  style={{
                    margin: "8px 0 0",
                    fontSize: "0.85rem",
                    color: "var(--accent-success, #22c55e)",
                  }}
                >
                  All tasks completed! Great momentum.
                </p>
              )}
            </div>
          </div>
        </div>

        {detailLoading ? (
          <p>Loading goal details…</p>
        ) : (
          <div style={{ display: "grid", gap: "24px" }}>
            <section>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  marginBottom: "12px",
                }}
              >
                <h3 style={{ margin: 0, fontSize: "1rem" }}>
                  Tasks ({filteredGoalTasks.length})
                </h3>
                <div role="tablist" aria-label="Filter goal tasks" style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {(["all", "todo", "in_progress", "completed"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={detailTaskFilter === s}
                      className={`filter-pill ${detailTaskFilter === s ? "active" : ""}`}
                      onClick={() => setDetailTaskFilter(s)}
                    >
                      {s === "all"
                        ? "All"
                        : s === "todo"
                          ? "To Do"
                          : s === "in_progress"
                            ? "In Progress"
                            : "Completed"}
                    </button>
                  ))}
                </div>
              </div>
              {filteredGoalTasks.length === 0 ? (
                <div className="empty-state">
                  <p>No tasks match this filter.</p>
                </div>
              ) : (
                <ul className="goals-list" aria-label="Goal tasks list">
                  {filteredGoalTasks.map((task) => (
                    <li key={task.id} className="goal-card" data-status={task.status}>
                      <div className="goal-card-main" style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <input
                          type="checkbox"
                          checked={task.status === "completed"}
                          onChange={() => void handleToggleTaskInDetail(task)}
                          aria-label={`Mark ${task.title} as ${task.status === "completed" ? "todo" : "completed"}`}
                        />
                        <div style={{ flex: 1 }}>
                          <div className="goal-card-header">
                            <span
                              className="goal-title"
                              style={{
                                textDecoration:
                                  task.status === "completed" ? "line-through" : "none",
                                opacity: task.status === "completed" ? 0.65 : 1,
                              }}
                            >
                              {task.title}
                            </span>
                            <div className="goal-badges">
                              {(() => {
                                const taskRems = goalReminders.filter(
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
                              <span className={`priority-badge priority-${task.priority}`}>
                                {task.priority.toUpperCase()}
                              </span>
                              <span className={`status-badge status-${task.status}`}>
                                {task.status.replace("_", " ")}
                              </span>
                              <button
                                type="button"
                                className="filter-pill"
                                onClick={() => openEditGoalTask(task)}
                                aria-label={`Edit ${task.title}`}
                              >
                                Edit
                              </button>
                            </div>
                          </div>
                          {task.description && (
                            <p className="goal-description">{task.description}</p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "1rem" }}>
                Reminders ({goalReminders.length})
              </h3>
              {goalReminders.length === 0 ? (
                <div className="empty-state">
                  <p>No reminders for this goal or its tasks.</p>
                </div>
              ) : (
                <ul className="goals-list" aria-label="Goal reminders list">
                  {goalReminders.map((rem) => (
                    <li key={rem.id} className="goal-card" data-status={rem.status}>
                      <div className="goal-card-main">
                        <div className="goal-card-header">
                          <span className="goal-title">{rem.title}</span>
                          <span className={`status-badge status-${rem.status}`}>
                            {rem.status}
                          </span>
                        </div>
                        <div className="goal-meta">
                          <span className="goal-deadline">
                            <Icon name="calendar" size={13} />{" "}
                            {new Date(rem.remind_at).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "1rem" }}>
                Related Notes ({goalNotes.length})
              </h3>
              {goalNotes.length === 0 ? (
                <div className="empty-state">
                  <p>No related notes found.</p>
                </div>
              ) : (
                <ul className="goals-list" aria-label="Goal notes list">
                  {goalNotes.map((note) => (
                    <li key={note.id} className="goal-card">
                      <div className="goal-card-main">
                        <div className="goal-card-header">
                          <span className="goal-title">{note.title}</span>
                        </div>
                        <p className="goal-description">{note.content}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {editingGoalTask && (
          <Dialog
            onClose={() => setEditingGoalTask(null)}
            title="Edit Task"
          >
          <form onSubmit={(e) => void handleSaveGoalTask(e)} style={{ display: "grid", gap: "12px" }}>
            <label>
              Title
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                required
              />
            </label>
            <label>
              Description
              <textarea
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                rows={3}
              />
            </label>
            <label>
              Priority
              <select
                value={taskPriority}
                onChange={(e) =>
                  setTaskPriority(e.target.value as "low" | "medium" | "high")
                }
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
            <label>
              Status
              <select
                value={taskStatus}
                onChange={(e) =>
                  setTaskStatus(e.target.value as TaskResponse["status"])
                }
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="filter-pill"
                onClick={() => setEditingGoalTask(null)}
              >
                Cancel
              </button>
              <button type="submit" className="filter-pill active">
                Save
              </button>
            </div>
          </form>
        </Dialog>
        )}
      </div>
    );
  }

  return (
    <div className={collectionStyles.view}>
      {/* Workspace Header */}
      <div className="goals-header">
        <div>
          <p className="section-kicker">Looking ahead</p>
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
          <Icon name="plus" size={16} /> New Goal
        </button>
      </div>

      {/* Status Filter Tabs */}
      <div
        className="status-filter-bar"
        role="tablist"
        aria-label="Goal status filter"
      >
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
          <span>{error}</span>
          <button onClick={() => void fetchGoals()}>Retry</button>
        </div>
      )}

      {/* Goals Content */}
      {loading ? (
        <div className="empty-state">Loading goals…</div>
      ) : goals.length === 0 ? (
        <div className="empty-state">
          <p>No goals found.</p>
          <button className="create-goal-inline-btn" onClick={openCreateModal}>
            Create your first goal
          </button>
        </div>
      ) : (
        <ul className="goals-list" aria-label="Goals list">
          {goals.map((goal) => (
            <li key={goal.id} className="goal-card" data-status={goal.status}>
              <div
                className="goal-card-main"
                onClick={() => void openGoalDetail(goal)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void openGoalDetail(goal);
                  }
                }}
                style={{ cursor: "pointer" }}
              >
                <div className="goal-card-header">
                  <h3 className="goal-title">{goal.title}</h3>
                  <div className="goal-badges">
                    {(() => {
                      const goalRems = allReminders.filter(
                        (r) => r.goal_id === goal.id,
                      );
                      if (goalRems.length === 0) return null;
                      const tooltip = goalRems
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
                      <Icon name="calendar" size={13} /> Due{" "}
                      {formatDeadline(goal.deadline)}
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
                  {goal.status === "completed" ? "Reopen" : "Complete"}
                </button>
                <button
                  className="action-btn edit-btn"
                  onClick={() => openEditModal(goal)}
                  aria-label={`Edit ${goal.title}`}
                >
                  <Icon name="edit" size={14} /> Edit
                </button>
                <button
                  className="action-btn delete-btn"
                  onClick={() => void handleDelete(goal.id, goal.title)}
                  aria-label={`Delete ${goal.title}`}
                >
                  <Icon name="trash" size={14} /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Create / Edit Goal Modal */}
      {(isCreateOpen || editingGoal) && (
        <Dialog
          title={isCreateOpen ? "Create Goal" : "Edit Goal"}
          onClose={closeModals}
        >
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
                    setPriority(e.target.value as "low" | "medium" | "high")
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
                      setStatus(e.target.value as GoalResponse["status"])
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
        </Dialog>
      )}
    </div>
  );
}
