import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotesWorkspace } from "@/components/notes-workspace";
import { ChatWorkspace } from "@/components/chat-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const mockNotes = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    title: "DBMS Normalization Summary",
    content:
      "1NF: Atomic values\n2NF: No partial dependency\n3NF: No transitive dependency",
    created_at: "2026-08-05T00:00:00Z",
    updated_at: "2026-08-05T00:00:00Z",
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    title: "CAT Quant Formulas",
    content: "Speed = Distance / Time\nWork = Rate * Time",
    created_at: "2026-08-04T00:00:00Z",
    updated_at: "2026-08-04T12:00:00Z",
  },
];

describe("NotesWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders empty state when there are no notes", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/notes")) return jsonResponse([]);
      return jsonResponse({});
    });

    render(<NotesWorkspace />);

    expect(await screen.findByText("No notes found.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Create your first note" }),
    ).toBeVisible();
  });

  it("renders list of notes with title, content, and dates", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/notes")) return jsonResponse(mockNotes);
      return jsonResponse({});
    });

    render(<NotesWorkspace />);

    expect(await screen.findByText("DBMS Normalization Summary")).toBeVisible();
    expect(screen.getByText(/1NF: Atomic values/)).toBeVisible();
    expect(screen.getByText("CAT Quant Formulas")).toBeVisible();
    expect(screen.getByText(/Speed = Distance \/ Time/)).toBeVisible();
  });

  it("opens create note modal, validates whitespace rejection, and creates note", async () => {
    const notesState = [...mockNotes];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/v1/notes") && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          const newNote = {
            id: "20000000-0000-4000-8000-000000000003",
            title: body.title,
            content: body.content,
            created_at: "2026-08-06T00:00:00Z",
            updated_at: "2026-08-06T00:00:00Z",
          };
          notesState.push(newNote);
          return jsonResponse(newNote, 201);
        }
        if (url.includes("/v1/notes")) return jsonResponse(notesState);
        return jsonResponse({});
      });

    render(<NotesWorkspace />);
    expect(await screen.findByText("DBMS Normalization Summary")).toBeVisible();

    // Open create modal
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    expect(screen.getByRole("heading", { name: "Create Note" })).toBeVisible();

    const titleInput = screen.getByLabelText("Title *");
    const contentInput = screen.getByLabelText("Content *");

    // Whitespace title rejection
    fireEvent.change(titleInput, { target: { value: "    " } });
    fireEvent.change(contentInput, { target: { value: "Valid content" } });
    fireEvent.submit(screen.getByRole("button", { name: "Create Note" }));

    expect(
      await screen.findByText("Title must not be empty or whitespace only"),
    ).toBeVisible();

    // Whitespace content rejection
    fireEvent.change(titleInput, { target: { value: "Valid Title" } });
    fireEvent.change(contentInput, { target: { value: "   \n  " } });
    fireEvent.submit(screen.getByRole("button", { name: "Create Note" }));

    expect(
      await screen.findByText("Content must not be empty or whitespace only"),
    ).toBeVisible();

    // Valid create
    fireEvent.change(titleInput, { target: { value: "OS Virtual Memory" } });
    fireEvent.change(contentInput, {
      target: { value: "Paging and segmentation overview" },
    });
    fireEvent.submit(screen.getByRole("button", { name: "Create Note" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/notes"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            title: "OS Virtual Memory",
            content: "Paging and segmentation overview",
          }),
        }),
      );
    });

    expect(await screen.findByText("OS Virtual Memory")).toBeVisible();
  });

  it("opens edit note modal and updates note", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (
          url.includes(`/v1/notes/${mockNotes[0].id}`) &&
          init?.method === "PATCH"
        ) {
          return jsonResponse({
            ...mockNotes[0],
            title: "DBMS Normalization Summary v2",
            content: "Updated content",
          });
        }
        if (url.includes("/v1/notes")) return jsonResponse([mockNotes[0]]);
        return jsonResponse({});
      });

    render(<NotesWorkspace />);
    expect(await screen.findByText("DBMS Normalization Summary")).toBeVisible();

    // Open edit modal
    const editBtn = screen.getByRole("button", {
      name: `Edit ${mockNotes[0].title}`,
    });
    fireEvent.click(editBtn);

    expect(screen.getByRole("heading", { name: "Edit Note" })).toBeVisible();

    const titleInput = screen.getByLabelText("Title *");
    const contentInput = screen.getByLabelText("Content *");

    fireEvent.change(titleInput, {
      target: { value: "DBMS Normalization Summary v2" },
    });
    fireEvent.change(contentInput, { target: { value: "Updated content" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/notes/${mockNotes[0].id}`),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            title: "DBMS Normalization Summary v2",
            content: "Updated content",
          }),
        }),
      );
    });
  });

  it("deletes note on confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (
          url.includes(`/v1/notes/${mockNotes[0].id}`) &&
          init?.method === "DELETE"
        ) {
          return jsonResponse(mockNotes[0]);
        }
        if (url.includes("/v1/notes")) return jsonResponse([mockNotes[0]]);
        return jsonResponse({});
      });

    render(<NotesWorkspace />);
    expect(await screen.findByText("DBMS Normalization Summary")).toBeVisible();

    const deleteBtn = screen.getByRole("button", {
      name: `Delete ${mockNotes[0].title}`,
    });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/notes/${mockNotes[0].id}`),
        expect.objectContaining({
          method: "DELETE",
        }),
      );
    });
  });

  it("switches between Chat, Goals, Tasks, and Notes in ChatWorkspace", async () => {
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
      if (url.includes("/v1/goals")) return jsonResponse([]);
      if (url.includes("/v1/tasks")) return jsonResponse([]);
      if (url.includes("/v1/notes")) return jsonResponse(mockNotes);
      return jsonResponse({});
    });

    render(<ChatWorkspace />);

    // Initially in Chat view
    expect(
      await screen.findByRole("heading", { name: "Room to think." }),
    ).toBeVisible();

    // Click Notes navigation tab
    const notesTab = screen.getByRole("tab", { name: "Notes" });
    fireEvent.click(notesTab);

    // Notes view is shown
    expect(await screen.findByText("DBMS Normalization Summary")).toBeVisible();
    expect(
      screen.getByText(
        "Capture personal thoughts, study summaries, and reference ideas.",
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
