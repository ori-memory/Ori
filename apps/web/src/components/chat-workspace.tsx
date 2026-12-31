"use client";

import { voiceControl } from "@/lib/voice/workspace-capabilities";

import Link from "next/link";
import {
  FormEvent,
  KeyboardEvent,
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
  type TurnAttachmentInput,
  type CitationResponse,
  type ReminderResponse,
} from "@/lib/api";
import { readTurnStream } from "@/lib/turn-stream";
import { initialStreamState, streamReducer } from "@/lib/chat-state";
import { GoalsWorkspace } from "./goals-workspace";
import { TasksWorkspace } from "./tasks-workspace";
import { NotesWorkspace } from "./notes-workspace";
import { RemindersWorkspace } from "./reminders-workspace";
import { VoiceAssistant } from "./voice-assistant";
import { Dialog } from "./ui/dialog";
import { Icon, type IconName } from "./ui/icon";
import styles from "./chat-workspace.module.css";

const navigation = [
  { id: "chat", label: "Conversations", icon: "chat" },
  { id: "documents", label: "Documents", icon: "document" },
  { id: "notes", label: "Notes", icon: "notes" },
  { id: "tasks", label: "Tasks", icon: "tasks" },
  { id: "goals", label: "Goals", icon: "goals" },
  { id: "reminders", label: "Reminders", icon: "reminders" },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  icon: IconName;
}>;

type WorkspaceTab = (typeof navigation)[number]["id"];

const documentStatuses: Record<string, string> = {
  uploaded: "Uploaded",
  queued: "Queued",
  processing: "Processing",
  ready: "Ready to reference",
  failed: "Processing failed",
  deleting: "Deleting",
};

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

export function ChatWorkspace({
  onSignOut,
}: {
  onSignOut?: () => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("chat");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const tabHistory = useRef<{ entries: WorkspaceTab[]; index: number }>({
    entries: ["chat"],
    index: 0,
  });
  const [voiceRevision, setVoiceRevision] = useState(0);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversation, setConversation] = useState<ConversationView | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(streamReducer, initialStreamState);
  const turnController = useRef<AbortController | null>(null);
  const selection = useRef(0);
  const pendingSends = useRef(
    new Map<string, { content: string; key: string }>(),
  );
  const changeSelection = useCallback(() => {
    turnController.current?.abort();
    turnController.current = null;
    setConversation(null);
    dispatch({ type: "reset" });
    setDraft("");
    return ++selection.current;
  }, []);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatAttachmentInputRef = useRef<HTMLInputElement>(null);
  const [pendingAttachments, setPendingAttachments] = useState<
    Array<TurnAttachmentInput & { previewUrl?: string }>
  >([]);
  const [sentAttachmentsByMessageId, setSentAttachmentsByMessageId] = useState<
    Record<
      string,
      Array<{ filename: string; mime_type: string; previewUrl?: string }>
    >
  >({});
  const conversationRef = useRef<HTMLElement>(null);
  const followMessagesRef = useRef(true);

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
    const initial = setTimeout(() => void refreshDueReminders(), 0);
    const interval = setInterval(() => {
      void refreshDueReminders();
    }, 15000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [refreshDueReminders]);

  const handleDismissBannerReminder = async (reminderId: string) => {
    try {
      await updateReminder(reminderId, { status: "dismissed" });
      setDueReminders((prev) => prev.filter((r) => r.id !== reminderId));
    } catch (error) {
      setWorkspaceError(errorMessage(error));
    }
  };
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);

  // Active citation details modal state
  const [activeCitation, setActiveCitation] = useState<{
    documentName: string;
    passage: string;
    page?: number;
  } | null>(null);
  const citationRequest = useRef(0);

  async function handleCitationClick(cit: CitationResponse) {
    const request = ++citationRequest.current;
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
      if (request !== citationRequest.current) return;
      setActiveCitation({
        documentName: filename,
        passage: chunk.text,
        page:
          typeof chunk.locator?.page === "number"
            ? chunk.locator.page
            : undefined,
      });
    } catch {
      if (request !== citationRequest.current) return;
      setActiveCitation({
        documentName: filename,
        passage: "Source unavailable",
      });
    }
  }

  const fetchDocuments = useCallback(async () => {
    try {
      const docList = await listDocuments();
      setDocuments(docList);
      setDocumentError(null);
    } catch (err) {
      setDocumentError(errorMessage(err));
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

  const loadConversation = useCallback(
    async (conversationId: string, generation: number) => {
      const detail = await getConversation(conversationId);
      if (generation !== selection.current) return;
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
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const generation = selection.current;
    async function initialize() {
      try {
        const convList = await listConversations();
        if (!active) return;
        setConversations(convList);
        const selected = convList[0] ?? (await createConversation());
        if (!active || generation !== selection.current) return;
        if (convList.length === 0) {
          setConversations([selected]);
        }
        await loadConversation(selected.id, generation);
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
      if (selection.current === generation) selection.current = generation + 1;
      turnController.current?.abort();
    };
  }, [loadConversation, fetchDocuments]);

  const handleNewChat = async () => {
    const generation = changeSelection();
    try {
      const newConv = await createConversation();
      if (generation !== selection.current) return;
      setConversations((prev) => [
        newConv,
        ...prev.filter((c) => c.id !== newConv.id),
      ]);
      await loadConversation(newConv.id, generation);
      if (generation !== selection.current) return;
      setActiveTab("chat");
      setMobileNavigationOpen(false);
      setWorkspaceError(null);
      followMessagesRef.current = true;
    } catch (err) {
      if (generation === selection.current)
        setWorkspaceError(errorMessage(err));
    }
  };

  const handleSelectChat = async (convId: string) => {
    setActiveTab("chat");
    setMobileNavigationOpen(false);
    if (conversation?.id === convId) return;
    const generation = changeSelection();
    try {
      followMessagesRef.current = true;
      await loadConversation(convId, generation);
      if (generation === selection.current) setWorkspaceError(null);
    } catch (error) {
      if (generation === selection.current)
        setWorkspaceError(errorMessage(error));
    }
  };

  const handleDeleteChat = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    const generation = selection.current;
    try {
      await deleteConversation(convId);
      pendingSends.current.delete(convId);
      setConversations((items) => items.filter((item) => item.id !== convId));
      if (generation === selection.current && conversation?.id === convId) {
        const next = conversations.find((item) => item.id !== convId);
        if (next) await handleSelectChat(next.id);
        else await handleNewChat();
      }
    } catch (err) {
      if (generation === selection.current)
        setWorkspaceError(errorMessage(err));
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
      setDocumentError(errorMessage(err));
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!conversation || !content || turnController.current) return;
    const generation = selection.current;
    const controller = new AbortController();
    turnController.current = controller;
    const previous = pendingSends.current.get(conversation.id);
    const key =
      previous?.content === content ? previous.key : crypto.randomUUID();
    pendingSends.current.set(conversation.id, { content, key });
    dispatch({ type: "send" });
    followMessagesRef.current = true;
    const attachmentsToSend = pendingAttachments.map(
      ({ filename, mime_type, data_base64 }) => ({
        filename,
        mime_type,
        data_base64,
      }),
    );
    const attachmentPreviews = pendingAttachments.map(
      ({ filename, mime_type, previewUrl }) => ({
        filename,
        mime_type,
        previewUrl,
      }),
    );
    setDraft("");
    setPendingAttachments([]);
    let acknowledged = false;
    try {
      const turn = await createTurn(
        conversation.id,
        content,
        key,
        attachmentsToSend,
      );
      acknowledged = true;
      if (generation !== selection.current) return;
      if (attachmentPreviews.length > 0) {
        setSentAttachmentsByMessageId((prev) => ({
          ...prev,
          [turn.user_message_id]: attachmentPreviews,
        }));
      }
      pendingSends.current.delete(conversation.id);
      setConversation((current) =>
        current?.id === conversation.id &&
        !current.messages.some((m) => m.id === turn.user_message_id)
          ? {
              ...current,
              messages: [
                ...current.messages,
                { id: turn.user_message_id, role: "user", content },
              ],
            }
          : current,
      );
      let failure: string | null = null;
      await readTurnStream(
        turn.id,
        controller.signal,
        (event) => {
          if (controller.signal.aborted) return;
          if (event.event_type === "assistant.delta")
            dispatch({ type: "delta", text: event.payload.text });
          if (event.event_type === "turn.failed")
            failure = event.payload.message;
        },
        () => dispatch({ type: "reconnect" }),
      );
      if (generation !== selection.current) return;
      await loadConversation(conversation.id, generation);
      if (generation !== selection.current) return;
      dispatch(
        failure === null
          ? { type: "complete" }
          : { type: "fail", message: failure },
      );
      void fetchConversations();
    } catch (error) {
      if (generation !== selection.current) return;
      if (!acknowledged) setDraft(content);
      dispatch({ type: "fail", message: errorMessage(error) });
      if (acknowledged) {
        await loadConversation(conversation.id, generation).catch(
          () => undefined,
        );
      }
    } finally {
      if (turnController.current === controller) turnController.current = null;
    }
  }

  const busy = ["sending", "streaming", "reconnecting"].includes(stream.phase);

  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [draft, activeTab]);

  useEffect(() => {
    const container = conversationRef.current;
    if (container && followMessagesRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [conversation?.id, conversation?.messages.length, stream.text, activeTab]);

  useEffect(() => {
    if (!mobileNavigationOpen) return;
    const sidebar = sidebarRef.current;
    const menuButton = menuButtonRef.current;
    sidebar?.querySelector<HTMLButtonElement>("button")?.focus();

    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileNavigationOpen(false);
      }
      if (event.key !== "Tab" || !sidebar) return;
      const controls = sidebar.querySelectorAll<HTMLElement>(
        'button:not(:disabled):not([tabindex="-1"]), a[href], input:not(:disabled)',
      );
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      menuButton?.focus();
    };
  }, [mobileNavigationOpen]);

  function selectTab(tab: WorkspaceTab) {
    const history = tabHistory.current;
    if (history.entries[history.index] !== tab) {
      history.entries = [
        ...history.entries.slice(
          Math.max(0, history.index - 39),
          history.index + 1,
        ),
        tab,
      ];
      history.index = history.entries.length - 1;
    }
    setActiveTab(tab);
    setMobileNavigationOpen(false);
  }

  function navigateByVoice(
    tab: WorkspaceTab | "back" | "forward",
    conversationId?: string,
  ) {
    if (tab !== "back" && tab !== "forward") {
      selectTab(tab);
      if (tab === "chat" && conversationId)
        void handleSelectChat(conversationId);
      return;
    }
    const history = tabHistory.current;
    const next = history.index + (tab === "back" ? -1 : 1);
    if (next >= 0 && next < history.entries.length) {
      history.index = next;
      setActiveTab(history.entries[next]);
    }
    setMobileNavigationOpen(false);
  }

  function handleNavigationKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + tabs.length) %
            tabs.length;
    event.preventDefault();
    tabs[next]?.focus();
    tabs[next]?.click();
  }

  const readyDocuments = documents.filter(
    (document) => document.status === "ready",
  ).length;
  const currentSection = navigation.find(
    (item) => item.id === activeTab,
  )?.label;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem("ori-theme") === "dark") {
          document.documentElement.dataset.oriTheme = "dark";
          setTheme("dark");
        }
      } catch {
        // The theme can still be changed for the current page.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const alternateTheme = theme === "dark" ? "light" : "dark";
  function toggleTheme() {
    document.documentElement.dataset.oriTheme = alternateTheme;
    setTheme(alternateTheme);
    try {
      localStorage.setItem("ori-theme", alternateTheme);
    } catch {
      // Browsers can block storage while still allowing local controls.
    }
  }
  const isEmpty =
    !loading &&
    !loadError &&
    conversation?.messages.length === 0 &&
    !stream.text;

  return (
    <div className={styles.app}>
      <a
        {...voiceControl("navigation.main")}
        className={styles.skipLink}
        href="#main-content"
      >
        Skip to content
      </a>
      {mobileNavigationOpen && (
        <button
          type="button"
          className={styles.backdrop}
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => setMobileNavigationOpen(false)}
        />
      )}
      <aside
        ref={sidebarRef}
        id="workspace-navigation"
        className={styles.sidebar}
        data-open={mobileNavigationOpen}
        aria-label="Workspace navigation"
        role={mobileNavigationOpen ? "dialog" : undefined}
        aria-modal={mobileNavigationOpen || undefined}
      >
        <div className={styles.brandRow}>
          <Link
            className={styles.wordmark}
            href="/"
            {...voiceControl("navigation.home")}
            aria-label="ORI home"
          >
            ori<span>.</span>
          </Link>
          {onSignOut && (
            <button
              type="button"
              {...voiceControl("session.identity")}
              onClick={() => void onSignOut()}
            >
              Sign out
            </button>
          )}
          <button
            type="button"
            className={styles.closeNavigation}
            {...voiceControl("navigation.sidebar")}
            aria-label="Close menu"
            onClick={() => setMobileNavigationOpen(false)}
          >
            <Icon name="close" />
          </button>
        </div>
        <button
          type="button"
          className={styles.newChat}
          {...voiceControl("conversation.new")}
          onClick={() => void handleNewChat()}
          disabled={loading}
          data-testid="new-chat-btn"
        >
          <Icon name="plus" size={17} />
          New conversation
        </button>
        <nav aria-label="Main navigation" className={styles.navigation}>
          <div
            role="tablist"
            aria-label="Workspace sections"
            aria-orientation="vertical"
            onKeyDown={handleNavigationKey}
          >
            {navigation.map((item) => (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                type="button"
                role="tab"
                tabIndex={activeTab === item.id ? 0 : -1}
                aria-selected={activeTab === item.id}
                aria-controls="workspace-panel"
                className={styles.navItem}
                {...voiceControl("navigation.section", item.id)}
                onClick={() => selectTab(item.id)}
                data-testid={
                  item.id === "chat"
                    ? "sidebar-tab-chats"
                    : item.id === "documents"
                      ? "sidebar-tab-docs"
                      : `nav-tab-${item.id}`
                }
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {item.id === "documents" && documents.length > 0 && (
                  <span className={styles.navCount}>{documents.length}</span>
                )}
                {item.id === "reminders" && dueReminders.length > 0 && (
                  <span
                    className={styles.dueCount}
                    data-testid="nav-reminders-due-badge"
                  >
                    {dueReminders.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </nav>
        <div className={styles.history}>
          <div className={styles.sectionLabel}>
            <span>Recent conversations</span>
            <span>{conversations.length || ""}</span>
          </div>
          <ul className={styles.historyList} aria-label="Chat history">
            {conversations.map((summary) => (
              <li
                key={summary.id}
                className={styles.historyItem}
                data-active={
                  activeTab === "chat" && conversation?.id === summary.id
                }
                data-testid={`chat-session-${summary.id}`}
              >
                <button
                  type="button"
                  className={styles.historyLink}
                  {...voiceControl("conversation.open", summary.id)}
                  onClick={() => void handleSelectChat(summary.id)}
                  aria-current={
                    activeTab === "chat" && conversation?.id === summary.id
                      ? "page"
                      : undefined
                  }
                  title={summary.title}
                >
                  <span className={styles.historyDot} />
                  <span>{summary.title}</span>
                </button>
                <button
                  type="button"
                  className={styles.deleteChat}
                  {...voiceControl("conversation.delete", summary.id)}
                  onClick={(event) => void handleDeleteChat(event, summary.id)}
                  aria-label={`Delete ${summary.title}`}
                  data-testid={`delete-chat-${summary.id}`}
                >
                  <Icon name="trash" size={15} />
                </button>
              </li>
            ))}
            {!conversations.length && (
              <li className={styles.historyEmpty}>
                {loading
                  ? "Loading your conversations…"
                  : "Your conversations will live here."}
              </li>
            )}
          </ul>
        </div>
        <div className={styles.sidebarFooter}>
          <span className={styles.footerMark} aria-hidden="true">
            o
          </span>
          <div>
            <strong>Your workspace</strong>
            <span>Conversations, with context.</span>
          </div>
        </div>
      </aside>

      <main
        id="main-content"
        tabIndex={-1}
        className={styles.main}
        inert={mobileNavigationOpen}
      >
        <header className={styles.header}>
          <div className={styles.breadcrumb}>
            <button
              ref={menuButtonRef}
              type="button"
              className={styles.menuButton}
              {...voiceControl("navigation.sidebar")}
              aria-label="Open navigation"
              aria-controls="workspace-navigation"
              aria-expanded={mobileNavigationOpen}
              onClick={() => setMobileNavigationOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <span className={styles.breadcrumbRoot}>Workspace</span>
            <span className={styles.breadcrumbSlash} aria-hidden="true">
              /
            </span>
            <h1>{currentSection}</h1>
          </div>
          <div className={styles.headerActions}>
            <button
              {...voiceControl("workspace.theme")}
              className={styles.themeToggle}
              type="button"
              aria-label={"Use " + alternateTheme + " theme"}
              onClick={toggleTheme}
            >
              {alternateTheme === "dark" ? "Dark" : "Light"}
            </button>
            <span
              className={styles.connection}
              data-state={
                loadError ? "error" : loading || busy ? "busy" : "connected"
              }
              role="status"
            >
              <span aria-hidden="true" />
              {loadError
                ? "Connection unavailable"
                : loading
                  ? "Connecting"
                  : busy
                    ? "Responding"
                    : "Connected"}
            </span>
          </div>
        </header>
        {workspaceError && (
          <div className={styles.notice} role="alert">
            <span>{workspaceError}</span>
            <button
              type="button"
              onClick={() => setWorkspaceError(null)}
              {...voiceControl("workspace.dismiss")}
              aria-label="Dismiss error"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {dueReminders.length > 0 && activeTab !== "reminders" && (
          <aside
            className={styles.reminderNotice}
            role="alert"
            data-testid="reminder-due-banner"
          >
            <Icon name="reminders" size={17} />
            <span>
              <strong>Due now</strong> · {dueReminders[0].title}
              {dueReminders.length > 1 && ` (+${dueReminders.length - 1} more)`}
            </span>
            <button
              type="button"
              {...voiceControl("notifications.reminders")}
              onClick={() => selectTab("reminders")}
              data-testid="view-due-reminder-btn"
            >
              View reminders <Icon name="right" size={14} />
            </button>
            <button
              type="button"
              onClick={() =>
                void handleDismissBannerReminder(dueReminders[0].id)
              }
              {...voiceControl("notifications.dismiss", dueReminders[0].id)}
              data-voice-revision={dueReminders[0].updated_at}
              aria-label="Dismiss due reminder"
              data-testid="dismiss-due-reminder-btn"
            >
              <Icon name="close" size={16} />
            </button>
          </aside>
        )}
        <input
          ref={fileInputRef}
          id="file-uploader"
          type="file"
          accept=".pdf,.txt,.md"
          onChange={handleFileUpload}
          disabled={uploading}
          hidden
          aria-label="Choose a document"
        />
        <div
          id="workspace-panel"
          className={styles.panel}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          tabIndex={0}
          data-voice-scroll={activeTab !== "chat" ? "" : undefined}
          data-chat={activeTab === "chat"}
          data-voice-conversation={
            activeTab === "chat" ? conversation?.id : undefined
          }
        >
          {activeTab === "goals" ? (
            <GoalsWorkspace key={voiceRevision} />
          ) : activeTab === "tasks" ? (
            <TasksWorkspace key={voiceRevision} />
          ) : activeTab === "notes" ? (
            <NotesWorkspace key={voiceRevision} />
          ) : activeTab === "reminders" ? (
            <RemindersWorkspace key={voiceRevision} />
          ) : activeTab === "documents" ? (
            <section className={styles.library} aria-label="Document library">
              <div className={styles.libraryHeader}>
                <div>
                  <h2>Documents</h2>
                  <p>Keep the source material close to the conversation.</p>
                </div>
                <button
                  type="button"
                  className={styles.primaryButton}
                  {...voiceControl("documents.upload")}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Icon name="plus" size={17} />
                  {uploading ? "Uploading…" : "Upload document"}
                </button>
              </div>
              <div className={styles.librarySummary}>
                <span>
                  {documents.length}{" "}
                  {documents.length === 1 ? "document" : "documents"}
                  {documents.length > 0 && ` · ${readyDocuments} ready`}
                </span>
                <span>PDF, TXT & Markdown</span>
              </div>
              {(documentError || uploadError) && (
                <div className={styles.notice} role="alert">
                  <span>{documentError || uploadError}</span>
                  <button
                    type="button"
                    onClick={() =>
                      documentError
                        ? void fetchDocuments()
                        : fileInputRef.current?.click()
                    }
                  >
                    Try again
                  </button>
                </div>
              )}
              {uploading && (
                <p className={styles.uploadStatus} role="status">
                  Uploading your document… It will be available after
                  processing.
                </p>
              )}
              {documents.length === 0 ? (
                <div className={styles.libraryEmpty}>
                  <Icon name="document" size={38} />
                  <h3>A little context goes a long way.</h3>
                  <p>
                    Add a document to reference in your conversations.
                    <br />
                    You’ll see its processing status and any cited passages
                    here.
                  </p>
                  <button
                    type="button"
                    className={styles.textButton}
                    {...voiceControl("documents.upload")}
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    Choose a document <Icon name="right" size={16} />
                  </button>
                </div>
              ) : (
                <ul className={styles.documentList} aria-label="Documents">
                  {documents.map((document) => (
                    <li
                      key={document.id}
                      data-voice-result={document.id}
                      tabIndex={-1}
                      className={styles.documentItem}
                    >
                      <div className={styles.documentIcon}>
                        <Icon name="document" size={22} />
                      </div>
                      <div className={styles.documentInfo}>
                        <h3>{document.filename}</h3>
                        <span
                          className={styles.documentStatus}
                          data-status={document.status}
                        >
                          {documentStatuses[document.status] ?? document.status}
                        </span>
                        {document.status === "failed" &&
                          document.error_message && (
                            <p>{document.error_message}</p>
                          )}
                      </div>
                      <button
                        type="button"
                        className={styles.iconButton}
                        {...voiceControl("documents.delete", document.id)}
                        onClick={() => void handleDeleteDocument(document.id)}
                        aria-label={`Delete ${document.filename}`}
                      >
                        <Icon name="trash" size={17} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            <div className={styles.chatPanel}>
              <section
                ref={conversationRef}
                className={styles.conversation}
                aria-label="Conversation"
                data-voice-scroll
                data-empty={isEmpty}
                onScroll={(event) => {
                  const container = event.currentTarget;
                  followMessagesRef.current =
                    container.scrollHeight -
                      container.scrollTop -
                      container.clientHeight <
                    100;
                }}
              >
                {loading ? (
                  <div className={styles.loadingState} role="status">
                    Opening your workspace…
                  </div>
                ) : loadError ? (
                  <div className={styles.welcome} role="alert">
                    <h2>We couldn’t connect.</h2>
                    <p>{loadError}</p>
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() => window.location.reload()}
                    >
                      Retry connection <Icon name="right" size={16} />
                    </button>
                  </div>
                ) : isEmpty ? (
                  <div className={styles.welcome}>
                    <div className={styles.orbit} aria-hidden="true">
                      <span />
                      <span />
                    </div>
                    <h2>Room to think.</h2>
                    <p>
                      A question, a half-formed idea, a plan.
                      <br />
                      Start with whatever’s on your mind.
                    </p>
                    <button
                      type="button"
                      className={styles.contextLink}
                      {...voiceControl("documents.open")}
                      onClick={() => selectTab("documents")}
                    >
                      <Icon name="document" size={16} />
                      Add document context
                      <Icon name="right" size={14} />
                    </button>
                  </div>
                ) : (
                  <ol
                    className={styles.messageList}
                    aria-live="polite"
                    aria-label="Messages"
                  >
                    {conversation?.messages.map((message) => (
                      <li
                        className={styles.message}
                        data-role={message.role}
                        key={message.id}
                      >
                        <div className={styles.messageAuthor}>
                          {message.role === "user" ? (
                            "You"
                          ) : (
                            <>
                              <span
                                className={styles.assistantMark}
                                aria-hidden="true"
                              >
                                o
                              </span>
                              ORI
                            </>
                          )}
                        </div>
                        <div className={styles.messageBody}>
                          {sentAttachmentsByMessageId[message.id]?.length ? (
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "8px",
                                marginBottom: "8px",
                              }}
                            >
                              {sentAttachmentsByMessageId[message.id].map(
                                (att, idx) => (
                                  <div
                                    key={`${att.filename}-${idx}`}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "6px",
                                      padding: "4px 8px",
                                      borderRadius: "8px",
                                      background: "rgba(0, 0, 0, 0.08)",
                                      fontSize: "12px",
                                    }}
                                  >
                                    {att.previewUrl &&
                                    att.mime_type.startsWith("image/") ? (
                                      <img
                                        src={att.previewUrl}
                                        alt={att.filename}
                                        style={{
                                          width: "28px",
                                          height: "28px",
                                          objectFit: "cover",
                                          borderRadius: "4px",
                                        }}
                                      />
                                    ) : null}
                                    <span>{att.filename}</span>
                                  </div>
                                ),
                              )}
                            </div>
                          ) : null}
                          {message.content}
                        </div>
                        {message.role === "assistant" &&
                          !!message.citations?.length && (
                            <div className={styles.citations}>
                              <span>Sources</span>
                              {message.citations.map((citation, index) => {
                                const sourceId =
                                  citation.document_id || citation.source_id;
                                const source = documents.find(
                                  (document) => document.id === sourceId,
                                );
                                return (
                                  <button
                                    key={`${sourceId}-${index}`}
                                    type="button"
                                    {...voiceControl("conversation.citation")}
                                    onClick={() =>
                                      void handleCitationClick(citation)
                                    }
                                  >
                                    <Icon name="document" size={14} />
                                    {source?.filename ?? "Source document"}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                      </li>
                    ))}
                    {busy && (
                      <li
                        className={styles.message}
                        data-role="assistant"
                        data-streaming="true"
                      >
                        <div className={styles.messageAuthor}>
                          <span
                            className={styles.assistantMark}
                            aria-hidden="true"
                          >
                            o
                          </span>
                          ORI
                        </div>
                        <div className={styles.messageBody}>
                          {stream.phase === "reconnecting" && (
                            <span role="status">Reconnecting�</span>
                          )}
                          {stream.text || (
                            <span className={styles.thinking}>
                              Thinking<span aria-hidden="true">…</span>
                            </span>
                          )}
                        </div>
                      </li>
                    )}
                  </ol>
                )}
              </section>
              <div className={styles.composerDock}>
                <form className={styles.composer} onSubmit={send}>
                  {pendingAttachments.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "8px",
                        padding: "8px 12px 0",
                      }}
                    >
                      {pendingAttachments.map((att, idx) => (
                        <div
                          key={`${att.filename}-${idx}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 8px",
                            borderRadius: "8px",
                            background:
                              "var(--surface-2, rgba(255,255,255,0.08))",
                            fontSize: "12px",
                          }}
                        >
                          {att.previewUrl &&
                          att.mime_type.startsWith("image/") ? (
                            <img
                              src={att.previewUrl}
                              alt={att.filename}
                              style={{
                                width: "24px",
                                height: "24px",
                                objectFit: "cover",
                                borderRadius: "4px",
                              }}
                            />
                          ) : null}
                          <span>{att.filename}</span>
                          <button
                            type="button"
                            {...voiceControl("conversation.remove_attachment")}
                            aria-label={`Remove ${att.filename}`}
                            onClick={() =>
                              setPendingAttachments((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            style={{
                              background: "none",
                              border: "none",
                              color: "inherit",
                              cursor: "pointer",
                              padding: "0 2px",
                              fontSize: "14px",
                              lineHeight: 1,
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <input
                    ref={chatAttachmentInputRef}
                    type="file"
                    multiple
                    accept="image/*,.pdf,.txt,.md,.csv,.json,.py,.ts,.tsx,.js,.jsx"
                    style={{ display: "none" }}
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []).slice(
                        0,
                        5 - pendingAttachments.length,
                      );
                      event.target.value = "";
                      for (const file of files) {
                        const reader = new FileReader();
                        reader.onload = () => {
                          const result =
                            typeof reader.result === "string"
                              ? reader.result
                              : "";
                          const base64 = result.includes(",")
                            ? result.split(",")[1]
                            : result;
                          if (!base64) return;
                          setPendingAttachments((prev) =>
                            prev.length >= 5
                              ? prev
                              : [
                                  ...prev,
                                  {
                                    filename: file.name,
                                    mime_type:
                                      file.type || "application/octet-stream",
                                    data_base64: base64,
                                    previewUrl: file.type.startsWith("image/")
                                      ? result
                                      : undefined,
                                  },
                                ],
                          );
                        };
                        reader.readAsDataURL(file);
                      }
                    }}
                  />
                  <label htmlFor="message" className="sr-only">
                    Message ORI
                  </label>
                  <textarea
                    ref={composerRef}
                    id="message"
                    value={draft}
                    rows={2}
                    {...voiceControl("conversation.message")}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.shiftKey &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        if (draft.trim() && !busy && !loading && conversation)
                          event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Write what’s on your mind…"
                    disabled={loading || !conversation || busy}
                  />
                  <div className={styles.composerToolbar}>
                    <div className={styles.composerTools}>
                      <button
                        type="button"
                        className={styles.attachButton}
                        {...voiceControl("conversation.attach")}
                        onClick={() => chatAttachmentInputRef.current?.click()}
                        aria-label="Attach image or file to message"
                        title="Attach image or file to message"
                        disabled={
                          loading ||
                          !conversation ||
                          busy ||
                          pendingAttachments.length >= 5
                        }
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className={styles.attachButton}
                        {...voiceControl("documents.upload")}
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Upload a document"
                        title="Upload a document"
                        disabled={uploading}
                      >
                        <Icon name="attach" size={18} />
                      </button>
                      <span className={styles.toolbarDivider} />
                      <button
                        type="button"
                        className={styles.contextCount}
                        {...voiceControl("documents.open")}
                        onClick={() => selectTab("documents")}
                      >
                        {readyDocuments
                          ? `${readyDocuments} ${readyDocuments === 1 ? "document" : "documents"} available`
                          : "Add context"}
                      </button>
                    </div>
                    <button
                      className={styles.sendButton}
                      type="submit"
                      disabled={
                        loading || !conversation || busy || !draft.trim()
                      }
                      {...voiceControl("conversation.send")}
                      aria-label={busy ? "Working" : "Send"}
                    >
                      <Icon name="arrow" size={19} />
                    </button>
                  </div>
                </form>
                <div className={styles.composerFootnote}>
                  <span>
                    Enter to send <span aria-hidden="true">·</span> Shift +
                    Enter for a new line
                  </span>
                  <span>Make room for a clearer thought.</span>
                </div>
                {uploading && (
                  <p className={styles.uploadStatus} role="status">
                    Uploading document…
                  </p>
                )}
                {uploadError && (
                  <p className={styles.error} role="alert">
                    {uploadError}
                  </p>
                )}
                {stream.error && (
                  <p className={styles.error} role="alert">
                    {stream.error}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
      {activeCitation && (
        <Dialog
          title={`Source: ${activeCitation.documentName}`}
          onClose={() => {
            citationRequest.current++;
            setActiveCitation(null);
          }}
        >
          <p className={styles.sourceLabel}>
            {activeCitation.page
              ? `Cited passage · page ${activeCitation.page}`
              : "Cited passage"}
          </p>
          <blockquote className={styles.sourcePassage}>
            &quot;{activeCitation.passage}&quot;
          </blockquote>
        </Dialog>
      )}
      {process.env.NEXT_PUBLIC_VOICE_ENABLED === "true" && (
        <VoiceAssistant
          navigate={navigateByVoice}
          activeSection={activeTab}
          changed={() => setVoiceRevision((revision) => revision + 1)}
        />
      )}
    </div>
  );
}
