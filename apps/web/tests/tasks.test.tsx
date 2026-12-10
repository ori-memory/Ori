import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TasksWorkspace } from "@/components/tasks-workspace";
import { ChatWorkspace } from "@/components/chat-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const mockGoals = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    title: "Crack CAT",
    description: "Score 99+ percentile in CAT 2026",
    status: "active" as const,
    priority: "high" as const,
    deadline: "2026-11-28T00:00:00Z",
    created_at: "2026-08-02T00:00:00Z",
    updated_at: "2026-08-02T00:00:00Z",
  },
];

const mockTasks = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    title: "Complete Arithmetic revision",
    description: "Percentages, ratios, and averages",
    status: "pending" as const,
    priority: "high" as const,
    goal_id: "00000000-0000-4000-8000-000000000001",
    due_at: "2026-09-20T00:00:00Z",
    created_at: "2026-08-05T00:00:00Z",
    updated_at: "2026-08-05T00:00:00Z",
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    title: "Solve 50 VARC questions",
    description: null,
    status: "completed" as const,
    priority: "medium" as const,
    goal_id: null,
    due_at: null,
    created_at: "2026-08-04T00:00:00Z",
    updated_at: "2026-08-04T12:00:00Z",
  },
];

describe("TasksWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders empty state when there are no tasks", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/tasks")) return jsonResponse([]);
      if (url.includes("/v1/goals")) return jsonResponse([]);
      return jsonResponse({});
    });

    render(<TasksWorkspace />);

    expect(await screen.findByText("No tasks found.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Create your first task" }),
    ).toBeVisible();
  });

  it("renders list of tasks with title, description, priority, status and linked goal badge", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/tasks")) return jsonResponse(mockTasks);
      if (url.includes("/v1/goals")) return jsonResponse(mockGoals);
      return jsonResponse({});
    });

    render(<TasksWorkspace />);

    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();
    expect(screen.getByText("Percentages, ratios, and averages")).toBeVisible();
    expect(screen.getByText("HIGH")).toBeVisible();
    expect(screen.getByText("pending")).toBeVisible();
    expect(screen.getByTitle("Linked Goal: Crack CAT")).toBeVisible();

    expect(screen.getByText("Solve 50 VARC questions")).toBeVisible();
    expect(screen.getByText("MEDIUM")).toBeVisible();
    expect(screen.getByText("completed")).toBeVisible();
  });

  it("filters tasks when clicking status tabs", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/v1/goals")) return jsonResponse(mockGoals);
        if (url.includes("status=pending")) {
          return jsonResponse([mockTasks[0]]);
        }
        return jsonResponse(mockTasks);
      });

    render(<TasksWorkspace />);

    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();

    const pendingTab = screen.getByRole("tab", { name: "Pending" });
    fireEvent.click(pendingTab);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/tasks?status=pending"),
        expect.anything(),
      );
    });
  });

  it("opens create task modal, rejects whitespace-only title, and creates task", async () => {
    const tasksState = [...mockTasks];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes("/v1/goals")) return jsonResponse(mockGoals);
        if (url.endsWith("/v1/tasks") && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          const newTask = {
            id: "10000000-0000-4000-8000-000000000003",
            title: body.title,
            description: body.description,
            priority: body.priority,
            status: "pending" as const,
            goal_id: body.goal_id,
            due_at: body.due_at,
            created_at: "2026-08-06T00:00:00Z",
            updated_at: "2026-08-06T00:00:00Z",
          };
          tasksState.push(newTask);
          return jsonResponse(newTask, 201);
        }
        if (url.includes("/v1/tasks")) return jsonResponse(tasksState);
        return jsonResponse({});
      });

    render(<TasksWorkspace />);
    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();

    // Open create modal
    fireEvent.click(screen.getByRole("button", { name: "Create new task" }));
    expect(screen.getByRole("heading", { name: "Create Task" })).toBeVisible();

    const titleInput = screen.getByLabelText("Title *");

    // Whitespace only attempt
    fireEvent.change(titleInput, { target: { value: "    " } });
    fireEvent.submit(screen.getByRole("button", { name: "Create Task" }));

    expect(
      await screen.findByText("Title must not be empty or whitespace only"),
    ).toBeVisible();

    // Valid title
    fireEvent.change(titleInput, { target: { value: "Take CAT mock test" } });
    fireEvent.submit(screen.getByRole("button", { name: "Create Task" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/tasks"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            title: "Take CAT mock test",
            description: null,
            priority: "medium",
            goal_id: null,
            due_at: null,
          }),
        }),
      );
    });

    expect(await screen.findByText("Take CAT mock test")).toBeVisible();
  });

  it("toggles task completion status", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes("/v1/goals")) return jsonResponse(mockGoals);
        if (
          url.includes(`/v1/tasks/${mockTasks[0].id}`) &&
          init?.method === "PATCH"
        ) {
          return jsonResponse({
            ...mockTasks[0],
            status: "completed",
          });
        }
        if (url.includes("/v1/tasks")) return jsonResponse([mockTasks[0]]);
        return jsonResponse({});
      });

    render(<TasksWorkspace />);
    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();

    const completeBtn = screen.getByRole("button", {
      name: "Complete Complete Arithmetic revision",
    });
    fireEvent.click(completeBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/tasks/${mockTasks[0].id}`),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ status: "completed" }),
        }),
      );
    });
  });

  it("deletes task on confirm", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes("/v1/goals")) return jsonResponse(mockGoals);
        if (
          url.includes(`/v1/tasks/${mockTasks[0].id}`) &&
          init?.method === "DELETE"
        ) {
          return jsonResponse(mockTasks[0]);
        }
        if (url.includes("/v1/tasks")) return jsonResponse([mockTasks[0]]);
        return jsonResponse({});
      });

    render(<TasksWorkspace />);
    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();

    const deleteBtn = screen.getByRole("button", {
      name: "Delete Complete Arithmetic revision",
    });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/tasks/${mockTasks[0].id}`),
        expect.objectContaining({
          method: "DELETE",
        }),
      );
    });
  });

  it("switches between Chat, Goals, and Tasks in ChatWorkspace", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) return jsonResponse([]);
      if (url.endsWith("/v1/conversations")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "Test Conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/v1/conversations/")) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "Test Conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [],
        });
      }
      if (url.includes("/v1/goals")) {
        return jsonResponse(mockGoals);
      }
      if (url.includes("/v1/tasks")) {
        return jsonResponse(mockTasks);
      }
      return jsonResponse({});
    });

    render(<ChatWorkspace />);

    // Initially in Chat view
    expect(
      await screen.findByRole("heading", { name: "Room to think." }),
    ).toBeVisible();

    // Click Tasks navigation tab
    const tasksTab = screen.getByRole("tab", { name: "Tasks" });
    fireEvent.click(tasksTab);

    // Tasks view is shown
    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Track actionable items, daily to-dos, and goal-linked executions.",
      ),
    ).toBeVisible();

    // Click Goals navigation tab
    const goalsTab = screen.getByRole("tab", { name: "Goals" });
    fireEvent.click(goalsTab);

    // Goals view is shown
    expect(await screen.findByText("Crack CAT")).toBeVisible();

    // Switch back to Tasks
    fireEvent.click(tasksTab);
    expect(
      await screen.findByText("Complete Arithmetic revision"),
    ).toBeVisible();
  });
});
