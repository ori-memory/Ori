"use client";

import { useEffect, useState } from "react";
import { identityClient, readSession, usesOidc } from "@/lib/auth";
import { ChatWorkspace } from "./chat-workspace";

export function SessionWorkspace() {
  const [status, setStatus] = useState<"loading" | "signed-in" | "signed-out">(
    usesOidc ? "loading" : "signed-in",
  );
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!usesOidc) return;
    let mounted = true;
    const signedOut = () => setStatus("signed-out");
    let unsubscribe: (() => void) | undefined;
    async function start() {
      try {
        const client = identityClient();
        const expired = client.events.addAccessTokenExpired(signedOut);
        const unloaded = client.events.addUserUnloaded(signedOut);
        unsubscribe = () => {
          expired();
          unloaded();
        };
        const user = await readSession();
        if (mounted)
          setStatus(user && !user.expired ? "signed-in" : "signed-out");
      } catch {
        if (mounted) {
          setMessage("ORI could not complete sign-in. Try again.");
          signedOut();
        }
      }
    }
    void start();
    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  async function signOut() {
    const client = identityClient();
    const user = await client.getUser();
    await client.removeUser();
    try {
      await client.signoutRedirect({ id_token_hint: user?.id_token });
    } catch {
      setMessage(
        "ORI signed you out. Your identity provider session may still be active.",
      );
    }
  }

  if (status === "signed-in")
    return <ChatWorkspace onSignOut={usesOidc ? signOut : undefined} />;
  return (
    <main>
      <h1>ORI</h1>
      {status === "loading" ? (
        <p role="status">Checking your session…</p>
      ) : (
        <>
          {message && <p role="alert">{message}</p>}
          <button
            type="button"
            onClick={() =>
              void Promise.resolve()
                .then(() => identityClient().signinRedirect())
                .catch(() =>
                  setMessage("ORI could not start sign-in. Try again."),
                )
            }
          >
            Sign in
          </button>
        </>
      )}
    </main>
  );
}
