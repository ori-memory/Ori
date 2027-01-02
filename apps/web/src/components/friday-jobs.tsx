"use client";

import { useEffect, useState } from "react";
import type { components } from "@/generated/api";
import { apiUrl, requestJson } from "@/lib/api";
import { addIdentity } from "@/lib/auth";
import styles from "./friday-assistant.module.css";

type Job = components["schemas"]["FridayJobStatus"];

export function FridayJobs({ latestJob }: { latestJob?: string | null }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const items = await requestJson<Job[]>("/v1/friday/jobs", {
          signal: abort.signal,
        });
        if (!abort.signal.aborted) {
          setJobs(items);
          setLoaded(true);
        }
      } catch {
        if (!abort.signal.aborted)
          setNotice("Background job status is temporarily unavailable.");
      } finally {
        if (!abort.signal.aborted)
          timer = setTimeout(() => void refresh(), 2500);
      }
    }
    void refresh();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [latestJob]);

  async function act(job: Job, action: "cancel" | "download") {
    setBusy(job.id);
    setNotice("");
    try {
      if (action === "cancel") {
        const updated = await requestJson<Job>(
          `/v1/friday/jobs/${job.id}/cancel`,
          {
            method: "POST",
          },
        );
        setJobs((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } else {
        const headers = new Headers();
        await addIdentity(headers);
        const response = await fetch(
          apiUrl(`/v1/friday/jobs/${job.id}/artifact`),
          { headers },
        );
        if (!response.ok) throw new Error("Download unavailable");
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = job.filename ?? "friday-research.pdf";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setNotice("Friday could not complete that job action.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <details className={styles.activity} open={Boolean(latestJob)}>
      <summary>Background jobs</summary>
      {notice && <p role="status">{notice}</p>}
      {jobs.length === 0 && (
        <p>{loaded ? "No background jobs yet." : "Loading jobs…"}</p>
      )}
      {jobs.length > 0 && (
        <ul>
          {jobs.map((job) => (
            <li key={job.id}>
              <span>{job.title}</span> <strong>{job.status}</strong>
              <p>{job.progress}</p>
              {(job.status === "queued" || job.status === "running") && (
                <button
                  type="button"
                  disabled={busy !== null}
                  aria-label={`Cancel ${job.title}`}
                  onClick={() => void act(job, "cancel")}
                >
                  Cancel
                </button>
              )}
              {job.filename && (
                <button
                  type="button"
                  disabled={busy !== null}
                  aria-label={`Download ${job.title}`}
                  onClick={() => void act(job, "download")}
                >
                  Download PDF
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
