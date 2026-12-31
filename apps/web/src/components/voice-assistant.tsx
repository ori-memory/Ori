"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import type { VoiceNavigate } from "@/lib/voice/use-workspace-voice";
import type { VoiceView } from "@/lib/voice/routing";
import styles from "./voice-assistant.module.css";

const VoicePanel = dynamic(
  () => import("./voice-panel").then((module) => module.VoicePanel),
  { ssr: false },
);

export function VoiceAssistant({
  navigate,
  changed,
  activeSection,
}: {
  navigate: VoiceNavigate;
  changed: () => void;
  activeSection: VoiceView;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  }
  return (
    <>
      {open && (
        <VoicePanel
          close={close}
          navigate={navigate}
          changed={changed}
          activeSection={activeSection}
        />
      )}
      <button
        ref={button}
        type="button"
        className={styles.launcher}
        aria-expanded={open}
        aria-controls={open ? "ori-voice-panel" : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <rect x="9" y="2" width="6" height="13" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6" />
        </svg>
        <span>Ori Voice</span>
      </button>
    </>
  );
}
