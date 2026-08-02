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
} from "@/lib/api";
import { initialStreamState, streamReducer } from "@/lib/chat-state";

type UiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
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
  const [conversation, setConversation] = useState<ConversationView | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(streamReducer, initialStreamState);
  const sourceRef = useRef<EventSource | null>(null);
  const eventIds = useRef(new Set<string>());

  const loadConversation = useCallback(async (conversationId: string) => {
    const detail = await getConversation(conversationId);
    setConversation({
      id: detail.id,
      title: detail.title,
      messages: detail.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
      })),
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const conversations = await listConversations();
        const selected = conversations[0] ?? (await createConversation());
        if (active) {
          await loadConversation(selected.id);
        }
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
  }, [loadConversation]);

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
    <main className="workspace">
      <header className="product-header">
        <div>
          <p className="eyebrow">Private personal workspace</p>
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
              <li className="message" data-role={message.role} key={message.id}>
                <span className="sr-only">
                  {message.role === "user" ? "You" : "ORI"}:{" "}
                </span>
                {message.content}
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
    </main>
  );
}
