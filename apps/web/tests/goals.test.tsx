import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalsWorkspace } from "@/components/goals-workspace";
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
  {
    id: "00000000-0000-4000-8000-000000000002",
    title: "Complete ORI Project",
    description: "Finish all milestones",
    status: "completed" as const,
    priority: "medium" as const,
    deadline: null,
    created_at: "2026-08-01T00:00:00Z",
    updated_at: "2026-08-01T12:00:00Z",
  },
];

describe("GoalsWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders empty state when there are no goals", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse([]));

    render(<GoalsWorkspace />);

    expect(await screen.findByText("No goals found.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Create your first goal" }),
    ).toBeVisible();
  });

  it("renders list of goals with title, description, priority and status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(mockGoals),
    );

    render(<GoalsWorkspace />);

    expect(await screen.findByText("Crack CAT")).toBeVisible();
    expect(screen.getByText("Score 99+ percentile in CAT 2026")).toBeVisible();
    expect(screen.getByText("HIGH")).toBeVisible();
    expect(screen.getByText("active")).toBeVisible();

    expect(screen.getByText("Complete ORI Project")).toBeVisible();
    expect(screen.getByText("MEDIUM")).toBeVisible();
    expect(screen.getByText("completed")).toBeVisible();
  });

  it("filters goals when clicking status pills", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("status=active")) {
          return jsonResponse([mockGoals[0]]);
        }
        return jsonResponse(mockGoals);
      });

    render(<GoalsWorkspace />);

    expect(await screen.findByText("Crack CAT")).toBeVisible();

    // Click Active filter pill
    const activeTab = screen.getByRole("tab", { name: "Active" });
    fireEvent.click(activeTab);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/goals?status=active"),
        expect.anything(),
      );
    });
  });

  it("opens create goal modal, rejects whitespace-only title, and creates goal", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const goalsMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([])) // initial fetch
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: "00000000-0000-4000-8000-000000000003",
            title: "Learn LangChain",
            description: null,
            status: "active",
            priority: "medium",
            deadline: null,
            created_at: "2026-08-03T00:00:00Z",
            updated_at: "2026-08-03T00:00:00Z",
          },
          201,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000003",
            title: "Learn LangChain",
            description: null,
            status: "active",
            priority: "medium",
            deadline: null,
            created_at: "2026-08-03T00:00:00Z",
            updated_at: "2026-08-03T00:00:00Z",
          },
        ]),
      );
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("/v1/goals") ? goalsMock() : jsonResponse([]),
    );

    render(<GoalsWorkspace />);
    expect(await screen.findByText("No goals found.")).toBeVisible();

    // Open modal
    fireEvent.click(screen.getByRole("button", { name: "Create new goal" }));
    expect(screen.getByRole("heading", { name: "Create Goal" })).toBeVisible();

    const titleInput = screen.getByLabelText("Title *");

    // Whitespace only attempt
    fireEvent.change(titleInput, { target: { value: "    " } });
    fireEvent.submit(screen.getByRole("button", { name: "Create Goal" }));

    expect(
      await screen.findByText("Title must not be empty or whitespace only"),
    ).toBeVisible();

    // Valid title
    fireEvent.change(titleInput, { target: { value: "Learn LangChain" } });
    fireEvent.submit(screen.getByRole("button", { name: "Create Goal" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/goals"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            title: "Learn LangChain",
            description: null,
            priority: "medium",
            deadline: null,
          }),
        }),
      );
    });

    expect(await screen.findByText("Learn LangChain")).toBeVisible();
  });

  it("toggles goal completion status", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse([mockGoals[0]])) // initial
      .mockResolvedValueOnce(
        jsonResponse({
          ...mockGoals[0],
          status: "completed",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse([
          {
            ...mockGoals[0],
            status: "completed",
          },
        ]),
      );

    render(<GoalsWorkspace />);
    expect(await screen.findByText("Crack CAT")).toBeVisible();

    const completeBtn = screen.getByRole("button", {
      name: "Complete Crack CAT",
    });
    fireEvent.click(completeBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/goals/${mockGoals[0].id}`),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ status: "completed" }),
        }),
      );
    });
  });

  it("deletes goal on confirm", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse([mockGoals[0]])) // initial
      .mockResolvedValueOnce(jsonResponse(mockGoals[0])) // delete
      .mockResolvedValueOnce(jsonResponse([])); // refresh

    render(<GoalsWorkspace />);
    expect(await screen.findByText("Crack CAT")).toBeVisible();

    const deleteBtn = screen.getByRole("button", { name: "Delete Crack CAT" });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/goals/${mockGoals[0].id}`),
        expect.objectContaining({
          method: "DELETE",
        }),
      );
    });
  });

  it("switches between Chat and Goals in ChatWorkspace", async () => {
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
      return jsonResponse({});
    });

    render(<ChatWorkspace />);

    // Initially in Chat view
    expect(
      await screen.findByRole("heading", { name: "Room to think." }),
    ).toBeVisible();

    // Click Goals navigation tab
    const goalsTab = screen.getByRole("tab", { name: "Goals" });
    fireEvent.click(goalsTab);

    // Now Goals view is shown
    expect(await screen.findByText("Crack CAT")).toBeVisible();
    expect(
      screen.getByText(
        "Track key outcomes, target milestones, and personal objectives.",
      ),
    ).toBeVisible();

    // Switch back to Chat
    const chatTab = screen.getByRole("tab", { name: "Conversations" });
    fireEvent.click(chatTab);

    expect(
      await screen.findByRole("heading", { name: "Room to think." }),
    ).toBeVisible();
  });
});
