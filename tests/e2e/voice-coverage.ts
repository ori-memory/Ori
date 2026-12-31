import { writeFile } from "node:fs/promises";
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

type CoveredWindow = Window & { __oriVoiceControls?: Set<string> };

export async function visibleNumber(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  let number: string | null | undefined;
  await expect
    .poll(async () => {
      const box = await control.boundingBox();
      number = await page.locator("[data-voice-number]").evaluateAll(
        (labels, rect) =>
          labels.find((label) => {
            const marker = label.getBoundingClientRect();
            return (
              rect &&
              Math.abs(marker.x + marker.width / 2 - Math.max(13, rect.x + 8)) <
                2 &&
              Math.abs(
                marker.y + marker.height / 2 - Math.max(13, rect.y + 8),
              ) < 2
            );
          })?.textContent,
        box,
      );
      return Number(number) > 0;
    })
    .toBe(true);
  return number;
}

export async function installVoiceCoverage(page: Page) {
  await page.addInitScript(() => {
    const storageKey = "ori-e2e-voice-coverage";
    const controls = new Set<string>();
    try {
      for (const id of JSON.parse(sessionStorage.getItem(storageKey) ?? "[]"))
        if (typeof id === "string") controls.add(id);
    } catch {
      // A document without session storage can still record this page.
    }
    Object.defineProperty(window, "__oriVoiceControls", { value: controls });
    for (const type of ["click", "input", "change"]) {
      document.addEventListener(
        type,
        (event) => {
          if (event.isTrusted || !(event.target instanceof Element)) return;
          const id = event.target.closest<HTMLElement>("[data-voice-control]")
            ?.dataset.voiceControl;
          if (id && !controls.has(id)) {
            controls.add(id);
            try {
              sessionStorage.setItem(storageKey, JSON.stringify([...controls]));
            } catch {
              // Keep controls in memory when storage is unavailable.
            }
          }
        },
        true,
      );
    }
  });
}

export async function recordVoiceCoverage(page: Page, info: TestInfo) {
  if (info.status !== "passed") return;
  const controls = await page.evaluate(() =>
    Array.from((window as CoveredWindow).__oriVoiceControls ?? []).sort(),
  );
  await writeFile(
    info.outputPath("voice-controls.json"),
    JSON.stringify(controls),
  );
}
