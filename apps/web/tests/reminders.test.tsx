import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RemindersWorkspace } from "@/components/reminders-workspace";
import { ChatWorkspace } from "@/components/chat-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const mockReminders = [
  {
    id: "30000000-0000-4000-8000-000000000001",
    title: "Call accountant regarding taxes",
    description: "Discuss quarterly returns",
    remind_at: "2026-09-16T10:00:00Z",
    status: "triggered",
    triggered_at: "2026-09-16T10:00:00Z",
    dismissed_at: null,
    created_at: "2026-09-15T00:00:00Z",
    updated_at: "2026-09-16T10:00:00Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000002",
    title: "Submit research project report",
    description: "Final PDF submission to portal",
    remind_at: "2026-10-01T15:30:00Z",
    status: "pending",
    triggered_at: null,
    dismissed_at: null,
    created_at: "2026-09-15T00:00:00Z",
    updated_at: "2026-09-15T00:00:00Z",
  },
];

describe("RemindersWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders empty state when there are no reminders", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/reminders")) return jsonResponse([]);
      return jsonResponse({});
    });

    render(<RemindersWorkspace />);

    expect(
      await screen.findByText("No reminders found in this category."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "New reminder" })).toBeVisible();
  });

  it("renders list of reminders and highlights due now items", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/reminders")) return jsonResponse(mockReminders);
      return jsonResponse({});
    });

    render(<RemindersWorkspace />);

    expect(
      await screen.findByText("Call accountant regarding taxes"),
    ).toBeVisible();
    expect(screen.getByText("Submit research project report")).toBeVisible();
    expect(screen.getByTestId("due-now-badge")).toHaveTextContent("1 due now");
    expect(
      screen.getByTestId("reminder-card-30000000-0000-4000-8000-000000000001"),
    ).toHaveTextContent("Due now");
    expect(screen.getByText("Pending")).toBeVisible();
    expect(
      screen.getByTestId(
        "dismiss-reminder-30000000-0000-4000-8000-000000000001",
      ),
    ).toBeVisible();
  });

  it("filters reminders when clicking status pill filter buttons", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/reminders")) return jsonResponse(mockReminders);
      return jsonResponse({});
    });

    render(<RemindersWorkspace />);

    expect(
      await screen.findByText("Call accountant regarding taxes"),
    ).toBeVisible();

    // Click 'Upcoming' filter
    fireEvent.click(screen.getByTestId("filter-pending"));
    expect(screen.queryByText("Call accountant regarding taxes")).toBeNull();
    expect(screen.getByText("Submit research project report")).toBeVisible();

    // Click 'Due Now' filter
    fireEvent.click(screen.getByTestId("filter-triggered"));
    expect(
      await screen.findByText("Call accountant regarding taxes"),
    ).toBeVisible();
    expect(screen.queryByText("Submit research project report")).toBeNull();
  });

  it("opens create reminder modal and submits payload", async () => {
    let postCalledWith: unknown = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/v1/reminders") && init?.method === "POST") {
        postCalledWith = JSON.parse(String(init.body));
        return jsonResponse(mockReminders[1], 201);
      }
      if (url.includes("/v1/reminders")) return jsonResponse([]);
      if (url.includes("/v1/goals") || url.includes("/v1/tasks"))
        return jsonResponse([]);
      return jsonResponse({});
    });

    render(<RemindersWorkspace />);
    await waitFor(() => {
      expect(screen.getByTestId("new-reminder-btn")).toBeVisible();
    });

    fireEvent.click(screen.getByTestId("new-reminder-btn"));
    expect(screen.getByText("Create New Reminder")).toBeVisible();

    fireEvent.change(screen.getByTestId("create-reminder-title-input"), {
      target: { value: "Review semester grades" },
    });
    const future = new Date(Date.now() + 86_400_000);
    const local = new Date(
      future.getTime() - future.getTimezoneOffset() * 60_000,
    )
      .toISOString()
      .slice(0, 16);
    fireEvent.change(screen.getByTestId("create-reminder-time-input"), {
      target: { value: local },
    });
    fireEvent.change(screen.getByTestId("create-reminder-desc-input"), {
      target: { value: "Check portal" },
    });

    fireEvent.click(screen.getByTestId("submit-create-reminder"));

    await waitFor(() => {
      expect(postCalledWith).toEqual({
        title: "Review semester grades",
        description: "Check portal",
        remind_at: new Date(local).toISOString(),
        goal_id: null,
        task_id: null,
      });
    });
  });

  it("dismisses a triggered reminder via quick action button", async () => {
    let patchCalledWith: unknown = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (
        url.includes("/v1/reminders/30000000-0000-4000-8000-000000000001") &&
        init?.method === "PATCH"
      ) {
        patchCalledWith = JSON.parse(String(init.body));
        return jsonResponse({
          ...mockReminders[0],
          status: "dismissed",
          dismissed_at: "2026-09-16T10:05:00Z",
        });
      }
      if (url.includes("/v1/reminders")) return jsonResponse(mockReminders);
      return jsonResponse({});
    });

    render(<RemindersWorkspace />);
    const dismissBtn = await screen.findByTestId(
      "dismiss-reminder-30000000-0000-4000-8000-000000000001",
    );
    fireEvent.click(dismissBtn);

    await waitFor(() => {
      expect(patchCalledWith).toEqual({ status: "dismissed" });
    });
  });
});

describe("ChatWorkspace Navigation Integration", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Reminders tab and switches view when clicked", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/conversations")) {
        return jsonResponse([
          {
            id: "10000000-0000-4000-8000-000000000001",
            title: "Default Conversation",
            created_at: "2026-09-01T00:00:00Z",
            updated_at: "2026-09-01T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/v1/documents")) return jsonResponse([]);
      if (url.includes("/v1/reminders")) return jsonResponse(mockReminders);
      return jsonResponse({
        id: "10000000-0000-4000-8000-000000000001",
        title: "Default Conversation",
        messages: [],
      });
    });

    render(<ChatWorkspace />);

    const remindersTab = await screen.findByRole("tab", { name: "Reminders" });
    expect(remindersTab).toBeVisible();

    // Click Reminders tab
    fireEvent.click(remindersTab);
    expect(await screen.findByTestId("reminders-workspace")).toBeVisible();
    expect(
      await screen.findByText("Call accountant regarding taxes"),
    ).toBeVisible();
  });
});
