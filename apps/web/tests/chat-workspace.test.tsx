import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatWorkspace } from "@/components/chat-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ChatWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("keeps a pending send owned by its original conversation", async () => {
    const first = { id: "conversation-a", title: "Conversation A" };
    const second = { id: "conversation-b", title: "Conversation B" };
    let resolveTurn: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      resolveTurn = resolve;
    });
    const stream = vi.fn();
    const post = vi.fn(() => pending);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/conversations"))
        return jsonResponse([first, second]);
      if (url.endsWith(first.id))
        return jsonResponse({ ...first, messages: [] });
      if (url.endsWith(second.id)) {
        return jsonResponse({
          ...second,
          messages: [
            { id: "existing", role: "user", content: "B has its own history" },
          ],
        });
      }
      if (url.endsWith(`${first.id}/turns`) && init?.method === "POST")
        return post();
      if (url.includes("/events")) stream();
      return jsonResponse([]);
    });
    render(<ChatWorkspace />);
    const composer = await screen.findByLabelText("Message ORI");
    await waitFor(() => expect(composer).toBeEnabled());
    fireEvent.change(composer, { target: { value: "A only" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText(second.title));
    await screen.findByText("B has its own history");
    await act(async () =>
      resolveTurn(
        jsonResponse({ id: "turn-a", user_message_id: "message-a" }, 202),
      ),
    );
    expect(screen.queryByText("A only")).toBeNull();
    expect(screen.getByText("B has its own history")).toBeVisible();
    expect(stream).not.toHaveBeenCalled();
  });

  it("creates the first conversation and renders a usable empty state", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/documents")) {
        return jsonResponse([]);
      }
      if (url.includes("/v1/reminders")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/v1/conversations") && method === "GET") {
        return jsonResponse([]);
      }
      if (url.endsWith("/v1/conversations") && method === "POST") {
        return jsonResponse(
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "New conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
          201,
        );
      }
      if (
        url.includes("/v1/conversations/00000000-0000-4000-8000-000000000001")
      ) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "New conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    expect(
      await screen.findByRole("heading", { name: "Room to think." }),
    ).toBeVisible();
    expect(screen.getByLabelText("Message ORI")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("displays due reminder badge and alert banner when triggered reminders exist", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) return jsonResponse([]);
      if (url.includes("/v1/reminders")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000099",
            title: "Doctor appointment",
            status: "triggered",
            remind_at: "2026-09-19T10:00:00Z",
            triggered_at: "2026-09-19T10:00:00Z",
            dismissed_at: null,
            created_at: "2026-09-19T09:00:00Z",
            updated_at: "2026-09-19T10:00:00Z",
          },
        ]);
      }
      if (url.endsWith("/v1/conversations")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "Test conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (
        url.includes("/v1/conversations/00000000-0000-4000-8000-000000000001")
      ) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "Test conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    // 1. Verify nav tab has badge
    const badge = await screen.findByTestId("nav-reminders-due-badge");
    expect(badge).toHaveTextContent("1");

    // 2. Verify banner is rendered
    const banner = await screen.findByTestId("reminder-due-banner");
    expect(banner).toBeVisible();
    expect(banner).toHaveTextContent("Doctor appointment");

    // 3. Click View Reminders button and verify tab switches
    const viewBtn = screen.getByTestId("view-due-reminder-btn");
    fireEvent.click(viewBtn);

    expect(screen.getByTestId("nav-tab-reminders")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("renders citation badge and fetches actual chunk text instead of slicing assistant content", async () => {
    const docId = "00000000-0000-4000-8000-000000000010";
    const chunkId = "00000000-0000-4000-8000-000000000020";

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith("/v1/documents")) {
          return jsonResponse([
            {
              id: docId,
              filename: "architecture_spec.txt",
              status: "ready",
              error_code: null,
              error_message: null,
              created_at: "2026-08-02T00:00:00Z",
              updated_at: "2026-08-02T00:00:00Z",
            },
          ]);
        }
        if (url.endsWith("/v1/conversations")) {
          return jsonResponse([
            {
              id: "00000000-0000-4000-8000-000000000001",
              title: "RAG Conversation",
              created_at: "2026-08-02T00:00:00Z",
              updated_at: "2026-08-02T00:00:00Z",
            },
          ]);
        }
        if (url.includes("/v1/conversations/")) {
          return jsonResponse({
            id: "00000000-0000-4000-8000-000000000001",
            title: "RAG Conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
            messages: [
              {
                id: "00000000-0000-4000-8000-000000000030",
                role: "assistant",
                content: "ORI answer sentence that should not be sliced.",
                citations: [
                  {
                    source_id: docId,
                    document_id: docId,
                    chunk_id: chunkId,
                    start: 0,
                    end: 10,
                  },
                ],
              },
            ],
          });
        }
        if (url.includes(`/v1/documents/${docId}/chunks/${chunkId}`)) {
          return jsonResponse({
            id: chunkId,
            document_id: docId,
            text: "Actual raw document chunk content from the stored passage.",
            ordinal: 0,
          });
        }
        return jsonResponse({}, 404);
      });

    render(<ChatWorkspace />);

    // 1. Verify citation badge renders with document name
    const citationBadge = await screen.findByRole("button", {
      name: /architecture_spec\.txt/i,
    });
    expect(citationBadge).toBeVisible();

    // 2. Click citation badge
    fireEvent.click(citationBadge);

    // 3. Verify chunk lookup API was called
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/documents/${docId}/chunks/${chunkId}`),
        expect.anything(),
      ),
    );

    // 4. Verify actual chunk text is displayed in modal, NOT sliced assistant text
    expect(
      await screen.findByText(
        /"Actual raw document chunk content from the stored passage\."/i,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/"ORI answer"/i)).toBeNull();
  });

  it("handles missing or deleted source gracefully with 'Source unavailable'", async () => {
    const docId = "00000000-0000-4000-8000-000000000010";
    const chunkId = "00000000-0000-4000-8000-000000000020";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/v1/conversations")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "Conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/v1/conversations/")) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "Conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [
            {
              id: "00000000-0000-4000-8000-000000000030",
              role: "assistant",
              content: "Answer with deleted chunk citation.",
              citations: [
                {
                  source_id: docId,
                  document_id: docId,
                  chunk_id: chunkId,
                },
              ],
            },
          ],
        });
      }
      if (url.includes(`/v1/documents/${docId}/chunks/${chunkId}`)) {
        return jsonResponse(
          { error: { code: "chunk_not_found", message: "Not found" } },
          404,
        );
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    const citationBadge = await screen.findByRole("button", {
      name: /Source document/i,
    });
    fireEvent.click(citationBadge);

    expect(await screen.findByText(/"Source unavailable"/i)).toBeVisible();
  });

  it("renders multiple chat sessions and switches between them", async () => {
    const conv1 = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "First Conversation",
      created_at: "2026-08-02T00:00:00Z",
      updated_at: "2026-08-02T00:00:00Z",
    };
    const conv2 = {
      id: "00000000-0000-4000-8000-000000000002",
      title: "Second Conversation",
      created_at: "2026-08-02T01:00:00Z",
      updated_at: "2026-08-02T01:00:00Z",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) return jsonResponse([]);
      if (url.includes("/v1/reminders")) return jsonResponse([]);
      if (url.endsWith("/v1/conversations"))
        return jsonResponse([conv1, conv2]);
      if (url.includes(`/v1/conversations/${conv1.id}`)) {
        return jsonResponse({
          ...conv1,
          messages: [
            {
              id: "msg-1",
              role: "user",
              content: "Hello in conversation 1",
            },
          ],
        });
      }
      if (url.includes(`/v1/conversations/${conv2.id}`)) {
        return jsonResponse({
          ...conv2,
          messages: [
            {
              id: "msg-2",
              role: "user",
              content: "Hello in conversation 2",
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    // Check that both sessions appear in the sidebar
    expect(await screen.findByText("First Conversation")).toBeVisible();
    expect(screen.getByText("Second Conversation")).toBeVisible();

    // Currently showing conversation 1 message
    expect(await screen.findByText("Hello in conversation 1")).toBeVisible();

    // Click conversation 2
    fireEvent.click(screen.getByText("Second Conversation"));

    // Now conversation 2 message is displayed
    expect(await screen.findByText("Hello in conversation 2")).toBeVisible();
  });

  it("creates a new chat session when + New chat is clicked", async () => {
    const initialConv = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Initial Conversation",
      created_at: "2026-08-02T00:00:00Z",
      updated_at: "2026-08-02T00:00:00Z",
    };
    const newConv = {
      id: "00000000-0000-4000-8000-000000000002",
      title: "New conversation",
      created_at: "2026-08-02T02:00:00Z",
      updated_at: "2026-08-02T02:00:00Z",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/documents")) return jsonResponse([]);
      if (url.includes("/v1/reminders")) return jsonResponse([]);
      if (url.endsWith("/v1/conversations") && method === "GET") {
        return jsonResponse([initialConv]);
      }
      if (url.endsWith("/v1/conversations") && method === "POST") {
        return jsonResponse(newConv, 201);
      }
      if (url.includes(`/v1/conversations/${initialConv.id}`)) {
        return jsonResponse({
          ...initialConv,
          messages: [{ id: "m1", role: "user", content: "Initial message" }],
        });
      }
      if (url.includes(`/v1/conversations/${newConv.id}`)) {
        return jsonResponse({
          ...newConv,
          messages: [],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    expect(await screen.findByText("Initial Conversation")).toBeVisible();

    // Click "+ New chat" button
    const newChatBtn = screen.getByTestId("new-chat-btn");
    fireEvent.click(newChatBtn);

    // Expect "New conversation" to appear in sidebar and empty state to show
    expect(await screen.findByText("New conversation")).toBeVisible();
    expect(
      await screen.findByRole("heading", { name: "Room to think." }),
    ).toBeVisible();
  });

  it("deletes a chat session when delete button is clicked", async () => {
    const conv1 = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Keep Conversation",
      created_at: "2026-08-02T00:00:00Z",
      updated_at: "2026-08-02T00:00:00Z",
    };
    const conv2 = {
      id: "00000000-0000-4000-8000-000000000002",
      title: "Delete Conversation",
      created_at: "2026-08-02T01:00:00Z",
      updated_at: "2026-08-02T01:00:00Z",
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.endsWith("/v1/documents")) return jsonResponse([]);
        if (url.includes("/v1/reminders")) return jsonResponse([]);
        if (url.endsWith("/v1/conversations") && method === "GET") {
          return jsonResponse([conv1, conv2]);
        }
        if (
          url.includes(`/v1/conversations/${conv2.id}`) &&
          method === "DELETE"
        ) {
          return new Response(null, { status: 204 });
        }
        if (url.includes(`/v1/conversations/${conv1.id}`)) {
          return jsonResponse({
            ...conv1,
            messages: [{ id: "m1", role: "user", content: "Keep this" }],
          });
        }
        if (url.includes(`/v1/conversations/${conv2.id}`)) {
          return jsonResponse({
            ...conv2,
            messages: [{ id: "m2", role: "user", content: "To be deleted" }],
          });
        }
        return jsonResponse({}, 404);
      });

    render(<ChatWorkspace />);

    expect(await screen.findByText("Delete Conversation")).toBeVisible();

    // Click delete on conv2
    const delBtn = screen.getByTestId(`delete-chat-${conv2.id}`);
    fireEvent.click(delBtn);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/conversations/${conv2.id}`),
        expect.objectContaining({ method: "DELETE" }),
      ),
    );

    // After deletion, conv2 is removed from the DOM
    await waitFor(() => {
      expect(screen.queryByText("Delete Conversation")).toBeNull();
    });
  });
});
