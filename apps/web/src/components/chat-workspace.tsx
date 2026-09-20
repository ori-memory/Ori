"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  ApiFailure,
  createConversation,
  createTurn,
  getConversation,
  listConversations,
  parseStreamEvent,
  turnEventsUrl,
  listDocuments,
  initiateDocumentUpload,
  completeDocumentUpload,
  deleteDocument,
  deleteConversation,
  uploadFileToStorage,
  getDocumentChunk,
  listReminders,
  updateReminder,
  type ConversationSummary,
  type DocumentSummary,
  type CitationResponse,
  type ReminderResponse,
} from "@/lib/api";
import { initialStreamState, streamReducer } from "@/lib/chat-state";
import { GoalsWorkspace } from "./goals-workspace";
import { TasksWorkspace } from "./tasks-workspace";
import { NotesWorkspace } from "./notes-workspace";
import { RemindersWorkspace } from "./reminders-workspace";

type UiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: CitationResponse[] | null;
};

type ConversationView = {
  id: string;
  title: string;
  messages: UiMessage[];
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiFailure || error instanceof Error) {
    return error.message;
  }
  return "ORI could not complete the request.";
}

export function ChatWorkspace() {
  const [activeTab, setActiveTab] = useState<
    "chat" | "goals" | "tasks" | "notes" | "reminders"
  >("chat");
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [sidebarTab, setSidebarTab] = useState<"chats" | "documents">("chats");
  const [conversation, setConversation] = useState<ConversationView | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(streamReducer, initialStreamState);
  const sourceRef = useRef<EventSource | null>(null);
  const eventIds = useRef(new Set<string>());

  // Document management states
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [uploading, setUploading] = useState(false);

  // Due reminders notification state
  const [dueReminders, setDueReminders] = useState<ReminderResponse[]>([]);
  const notifiedReminderIds = useRef(new Set<string>());

  const refreshDueReminders = useCallback(async () => {
    try {
      const data = await listReminders("triggered");
      setDueReminders(data);
      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        for (const r of data) {
          if (!notifiedReminderIds.current.has(r.id)) {
            notifiedReminderIds.current.add(r.id);
            try {
              new Notification("ORI Reminder", { body: r.title });
            } catch {
              // Ignore notification errors
            }
          }
        }
      }
    } catch {
      // Ignore polling errors
    }
  }, []);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      void Notification.requestPermission();
    }
    void refreshDueReminders();
    const interval = setInterval(() => {
      void refreshDueReminders();
    }, 15000);
    return () => clearInterval(interval);
  }, [refreshDueReminders]);

  const handleDismissBannerReminder = async (reminderId: string) => {
    try {
      await updateReminder(reminderId, { status: "dismissed" });
      setDueReminders((prev) => prev.filter((r) => r.id !== reminderId));
    } catch {
      setDueReminders((prev) => prev.filter((r) => r.id !== reminderId));
    }
  };
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Active citation details modal state
  const [activeCitation, setActiveCitation] = useState<{
    documentName: string;
    passage: string;
  } | null>(null);

  const handleCitationClick = useCallback(
    async (cit: CitationResponse) => {
      const docId = cit.document_id || cit.source_id;
      const chunkId = cit.chunk_id;
      const doc = documents.find((d) => d.id === docId);
      const filename = doc ? doc.filename : "Source Document";

      if (!chunkId || !docId) {
        setActiveCitation({
          documentName: filename,
          passage: "Source unavailable",
        });
        return;
      }

      setActiveCitation({
        documentName: filename,
        passage: "Loading source passage...",
      });

      try {
        const chunk = await getDocumentChunk(docId, chunkId);
        setActiveCitation({
          documentName: filename,
          passage: chunk.text,
        });
      } catch {
        setActiveCitation({
          documentName: filename,
          passage: "Source unavailable",
        });
      }
    },
    [documents],
  );

  const fetchDocuments = useCallback(async () => {
    try {
      const docList = await listDocuments();
      setDocuments(docList);
    } catch (err) {
      console.error("Failed to load documents", err);
    }
  }, []);

  const fetchConversations = useCallback(async () => {
    try {
      const list = await listConversations();
      setConversations(list);
      return list;
    } catch (err) {
      console.error("Failed to load conversations", err);
      return [];
    }
  }, []);

  const loadConversation = useCallback(async (conversationId: string) => {
    const detail = await getConversation(conversationId);
    setConversation({
      id: detail.id,
      title: detail.title,
      messages: detail.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        citations: message.citations,
      })),
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const convList = await listConversations();
        if (!active) return;
        setConversations(convList);
        const selected = convList[0] ?? (await createConversation());
        if (convList.length === 0) {
          setConversations([selected]);
        }
        await loadConversation(selected.id);
        await fetchDocuments();
      } catch (error) {
        if (active) setLoadError(errorMessage(error));
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => {
      active = false;
      sourceRef.current?.close();
    };
  }, [loadConversation, fetchDocuments]);

  const handleNewChat = async () => {
    try {
      sourceRef.current?.close();
      dispatch({ type: "reset" });
      setDraft("");
      const newConv = await createConversation();
      setConversations((prev) => [
        newConv,
        ...prev.filter((c) => c.id !== newConv.id),
      ]);
      await loadConversation(newConv.id);
      setSidebarTab("chats");
    } catch (err) {
      console.error("Failed to create new conversation", err);
    }
  };

  const handleSelectChat = async (convId: string) => {
    if (conversation?.id === convId) return;
    sourceRef.current?.close();
    dispatch({ type: "reset" });
    setDraft("");
    await loadConversation(convId);
  };

  const handleDeleteChat = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    try {
      await deleteConversation(convId);
      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);
      if (conversation?.id === convId) {
        sourceRef.current?.close();
        dispatch({ type: "reset" });
        if (remaining.length > 0) {
          await loadConversation(remaining[0].id);
        } else {
          const fresh = await createConversation();
          setConversations([fresh]);
          await loadConversation(fresh.id);
        }
      }
    } catch (err) {
      console.error("Failed to delete conversation", err);
    }
  };

  // Polling hook to monitor pending document statuses
  useEffect(() => {
    const hasPending = documents.some(
      (doc) => doc.status === "queued" || doc.status === "processing",
    );
    if (!hasPending) return;

    const interval = setInterval(() => {
      void fetchDocuments();
    }, 2500);

    return () => clearInterval(interval);
  }, [documents, fetchDocuments]);

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];

    setUploading(true);
    setUploadError(null);

    try {
      // 1. Request presigned upload link or local upload slot
      const uploadResp = await initiateDocumentUpload(file.name);
      // 2. Transfer file bytes directly to the local storage adapter
      await uploadFileToStorage(uploadResp.upload_url, file);
      // 3. Complete and enqueue backend processing
      await completeDocumentUpload(uploadResp.document_id);
      // 4. Refresh local documents state
      await fetchDocuments();
    } catch (err) {
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function handleDeleteDocument(docId: string) {
    try {
      await deleteDocument(docId);
      await fetchDocuments();
    } catch (err) {
      console.error("Failed to delete document", err);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (
      !conversation ||
      !content ||
      stream.phase === "sending" ||
      stream.phase === "streaming"
    ) {
      return;
    }

    dispatch({ type: "send" });
    setDraft("");
    try {
      const turn = await createTurn(conversation.id, content);
      if (conversation.title === "New conversation") {
        const firstLine = content.split("\n")[0].trim().slice(0, 40);
        if (firstLine) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversation.id ? { ...c, title: firstLine } : c,
            ),
          );
          setConversation((curr) =>
            curr ? { ...curr, title: firstLine } : curr,
          );
        }
      }
      setConversation((current) =>
        current
          ? {
              ...current,
              messages: [
                ...current.messages,
                { id: turn.user_message_id, role: "user", content },
              ],
            }
          : current,
      );

      eventIds.current.clear();
      const source = new EventSource(turnEventsUrl(turn.id));
      sourceRef.current = source;

      source.addEventListener("assistant.delta", (rawEvent) => {
        if (
          !(rawEvent instanceof MessageEvent) ||
          eventIds.current.has(rawEvent.lastEventId)
        )
          return;
        eventIds.current.add(rawEvent.lastEventId);
        const streamedEvent = parseStreamEvent(String(rawEvent.data));
        if (streamedEvent.event_type === "assistant.delta") {
          dispatch({ type: "delta", text: streamedEvent.payload.text });
        }
      });

      source.addEventListener("turn.completed", (rawEvent) => {
        if (
          !(rawEvent instanceof MessageEvent) ||
          eventIds.current.has(rawEvent.lastEventId)
        )
          return;
        eventIds.current.add(rawEvent.lastEventId);
        source.close();
        dispatch({ type: "complete" });
        void loadConversation(conversation.id);
        void fetchConversations();
      });

      source.addEventListener("turn.failed", (rawEvent) => {
        if (
          !(rawEvent instanceof MessageEvent) ||
          eventIds.current.has(rawEvent.lastEventId)
        )
          return;
        eventIds.current.add(rawEvent.lastEventId);
        const streamedEvent = parseStreamEvent(String(rawEvent.data));
        source.close();
        if (streamedEvent.event_type === "turn.failed") {
          dispatch({ type: "fail", message: streamedEvent.payload.message });
        }
        void loadConversation(conversation.id);
      });

      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) return;
        source.close();
        dispatch({
          type: "fail",
          message: "The response stream was interrupted.",
        });
      };
    } catch (error) {
      dispatch({ type: "fail", message: errorMessage(error) });
    }
  }

  const busy = stream.phase === "sending" || stream.phase === "streaming";

  return (
    <div className="app-container">
      {/* Sidebar Workspace: Chats & Documents */}
      <aside className="sidebar" aria-label="Sidebar workspace">
        {/* New Chat Primary Action */}
        <button
          type="button"
          className="new-chat-btn"
          onClick={() => void handleNewChat()}
          data-testid="new-chat-btn"
        >
          <span>➕</span> New chat
        </button>

        {/* Sidebar Subtabs */}
        <div
          className="sidebar-subtabs"
          role="tablist"
          aria-label="Sidebar sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "chats"}
            className={`sidebar-subtab ${sidebarTab === "chats" ? "active" : ""}`}
            onClick={() => setSidebarTab("chats")}
            data-testid="sidebar-tab-chats"
          >
            💬 Chats{" "}
            {conversations.length > 0 ? `(${conversations.length})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "documents"}
            className={`sidebar-subtab ${sidebarTab === "documents" ? "active" : ""}`}
            onClick={() => setSidebarTab("documents")}
            data-testid="sidebar-tab-docs"
          >
            📄 Docs {documents.length > 0 ? `(${documents.length})` : ""}
          </button>
        </div>

        {sidebarTab === "chats" ? (
          <ul className="chat-session-list" aria-label="Chat history">
            {conversations.map((conv) => {
              const isActive = conversation?.id === conv.id;
              return (
                <li
                  key={conv.id}
                  className={`chat-session-item ${isActive ? "active" : ""}`}
                  onClick={() => void handleSelectChat(conv.id)}
                  data-testid={`chat-session-${conv.id}`}
                >
                  <span className="chat-session-icon">💬</span>
                  <span className="chat-session-title" title={conv.title}>
                    {conv.title}
                  </span>
                  <button
                    type="button"
                    className="delete-chat-btn"
                    onClick={(e) => void handleDeleteChat(e, conv.id)}
                    title="Delete chat"
                    aria-label={`Delete ${conv.title}`}
                    data-testid={`delete-chat-${conv.id}`}
                  >
                    🗑️
                  </button>
                </li>
              );
            })}
            {conversations.length === 0 && (
              <div className="empty-state" style={{ minHeight: "120px" }}>
                No chat history.
              </div>
            )}
          </ul>
        ) : (
          <div className="documents-section">
            {/* Upload Zone */}
            <div className="upload-section">
              <label htmlFor="file-uploader" className="file-input-label">
                <span>➕</span> Upload document
              </label>
              <input
                id="file-uploader"
                type="file"
                accept=".pdf,.txt,.md"
                onChange={handleFileUpload}
                disabled={uploading}
                className="sr-only"
              />
              {uploading && (
                <div className="uploading-state">Uploading file…</div>
              )}
              {uploadError && <p className="error">{uploadError}</p>}
            </div>

            {/* Documents List */}
            <ul className="document-list">
              {documents.map((doc) => (
                <li key={doc.id} className="document-item">
                  <div className="document-info">
                    <span className="document-name" title={doc.filename}>
                      {doc.filename}
                    </span>
                    <span className="document-status" data-status={doc.status}>
                      {doc.status === "queued" && "⏳ Queued"}
                      {doc.status === "processing" && "⚙️ Processing"}
                      {doc.status === "ready" && "✅ Ready"}
                      {doc.status === "failed" && "❌ Failed"}
                    </span>
                  </div>
                  <button
                    className="delete-doc-btn"
                    onClick={() => void handleDeleteDocument(doc.id)}
                    title="Delete document"
                    aria-label={`Delete ${doc.filename}`}
                  >
                    🗑️
                  </button>
                </li>
              ))}
              {documents.length === 0 && !uploading && (
                <div className="empty-state" style={{ minHeight: "120px" }}>
                  No documents yet.
                </div>
              )}
            </ul>
          </div>
        )}
      </aside>

      {/* Main Workspace chat component */}
      <main className="workspace">
        <header className="product-header">
          <div>
            <p className="eyebrow">
              {conversation?.title
                ? `Chat / ${conversation.title}`
                : "Private personal workspace"}
            </p>
            <h1>ORI</h1>
          </div>
          <span className="connection-state" aria-live="polite">
            {loading
              ? "Connecting…"
              : busy
                ? "Responding…"
                : "Foundation connected"}
          </span>
        </header>

        <nav
          className="workspace-nav"
          aria-label="Main navigation"
          role="tablist"
        >
          <button
            role="tab"
            aria-selected={activeTab === "chat"}
            className={`nav-tab ${activeTab === "chat" ? "active" : ""}`}
            onClick={() => setActiveTab("chat")}
          >
            💬 Chat & Docs
          </button>
          <button
            role="tab"
            aria-selected={activeTab === "goals"}
            className={`nav-tab ${activeTab === "goals" ? "active" : ""}`}
            onClick={() => setActiveTab("goals")}
          >
            🎯 Goals
          </button>
          <button
            role="tab"
            aria-selected={activeTab === "tasks"}
            className={`nav-tab ${activeTab === "tasks" ? "active" : ""}`}
            onClick={() => setActiveTab("tasks")}
          >
            ✅ Tasks
          </button>
          <button
            role="tab"
            aria-selected={activeTab === "notes"}
            className={`nav-tab ${activeTab === "notes" ? "active" : ""}`}
            onClick={() => setActiveTab("notes")}
          >
            📝 Notes
          </button>
          <button
            role="tab"
            aria-selected={activeTab === "reminders"}
            className={`nav-tab ${activeTab === "reminders" ? "active" : ""}`}
            onClick={() => setActiveTab("reminders")}
            data-testid="nav-tab-reminders"
          >
            🔔 Reminders
            {dueReminders.length > 0 && (
              <span
                className="nav-badge"
                style={{
                  marginLeft: "0.5rem",
                  padding: "0.1rem 0.45rem",
                  borderRadius: "9999px",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  backgroundColor: "#ef4444",
                  color: "#ffffff",
                }}
                data-testid="nav-reminders-due-badge"
              >
                {dueReminders.length}
              </span>
            )}
          </button>
        </nav>

        {dueReminders.length > 0 && activeTab !== "reminders" && (
          <aside
            className="reminder-due-banner"
            role="alert"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "0.75rem 1.25rem",
              margin: "0 0 1rem 0",
              backgroundColor: "#fef2f2",
              border: "1px solid #f87171",
              borderRadius: "0.5rem",
              color: "#991b1b",
            }}
            data-testid="reminder-due-banner"
          >
            <div
              style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
            >
              <span style={{ fontSize: "1.25rem" }}>⚠️</span>
              <span>
                <strong>Reminder Due:</strong> {dueReminders[0].title}
                {dueReminders.length > 1 &&
                  ` (+${dueReminders.length - 1} more)`}
              </span>
            </div>
            <div
              style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}
            >
              <button
                type="button"
                className="action-btn"
                style={{
                  padding: "0.25rem 0.75rem",
                  fontSize: "0.85rem",
                  backgroundColor: "#dc2626",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "0.375rem",
                  cursor: "pointer",
                }}
                onClick={() => setActiveTab("reminders")}
                data-testid="view-due-reminder-btn"
              >
                View Reminders
              </button>
              <button
                type="button"
                aria-label="Dismiss banner"
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  fontSize: "0.9rem",
                  color: "#991b1b",
                  fontWeight: 600,
                }}
                onClick={() => handleDismissBannerReminder(dueReminders[0].id)}
                data-testid="dismiss-due-banner-btn"
              >
                ✕ Dismiss
              </button>
            </div>
          </aside>
        )}

        {activeTab === "goals" ? (
          <GoalsWorkspace />
        ) : activeTab === "tasks" ? (
          <TasksWorkspace />
        ) : activeTab === "notes" ? (
          <NotesWorkspace />
        ) : activeTab === "reminders" ? (
          <RemindersWorkspace />
        ) : (
          <>
            <section className="conversation" aria-label="Conversation">
              {loading ? (
                <div className="empty-state">Loading conversation…</div>
              ) : loadError ? (
                <div className="empty-state" role="alert">
                  {loadError}
                </div>
              ) : conversation?.messages.length === 0 && !stream.text ? (
                <div className="empty-state">
                  No messages yet. Start with what is on your mind.
                </div>
              ) : (
                <ol className="message-list" aria-live="polite">
                  {conversation?.messages.map((message) => (
                    <li
                      className="message"
                      data-role={message.role}
                      key={message.id}
                    >
                      <span className="sr-only">
                        {message.role === "user" ? "You" : "ORI"}:{" "}
                      </span>
                      <div>{message.content}</div>

                      {/* Message Grounding Citations */}
                      {message.role === "assistant" &&
                        message.citations &&
                        message.citations.length > 0 && (
                          <div className="citations-container">
                            <span className="citations-label">
                              Sources used:
                            </span>
                            {message.citations.map((cit, idx) => {
                              const docId = cit.document_id || cit.source_id;
                              const doc = documents.find((d) => d.id === docId);
                              const filename = doc
                                ? doc.filename
                                : "Source Document";
                              return (
                                <button
                                  key={idx}
                                  className="citation-badge"
                                  onClick={() => void handleCitationClick(cit)}
                                >
                                  📄 {filename}
                                </button>
                              );
                            })}
                          </div>
                        )}
                    </li>
                  ))}
                  {stream.text ? (
                    <li
                      className="message"
                      data-role="assistant"
                      data-streaming="true"
                    >
                      <span className="sr-only">ORI: </span>
                      {stream.text}
                    </li>
                  ) : null}
                </ol>
              )}
            </section>

            <form className="composer" onSubmit={send}>
              <label htmlFor="message" className="sr-only">
                Message ORI
              </label>
              <div className="composer-row">
                <textarea
                  id="message"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Tell ORI what is happening…"
                  disabled={loading || !conversation || busy}
                />
                <button
                  type="submit"
                  disabled={loading || !conversation || busy || !draft.trim()}
                >
                  {busy ? "Working" : "Send"}
                </button>
              </div>
              {stream.error ? (
                <p className="error" role="alert">
                  {stream.error}
                </p>
              ) : null}
            </form>
          </>
        )}
      </main>

      {/* Citation Passage Modal Overlay */}
      {activeCitation && (
        <div className="modal-overlay" onClick={() => setActiveCitation(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                Source: {activeCitation.documentName}
              </h3>
              <button
                className="modal-close-btn"
                onClick={() => setActiveCitation(null)}
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: "0 0 10px", color: "var(--text-muted)" }}>
                Cited passage:
              </p>
              <blockquote className="citation-text-block">
                "{activeCitation.passage}"
              </blockquote>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
