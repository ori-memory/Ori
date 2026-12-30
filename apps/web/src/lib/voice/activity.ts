/** Conservative activity gate for the opt-in, headphones-only interruption mode. */
export class VoiceActivityGate {
  private started: number | undefined;
  private floor = 0.005;
  private activeSince: number | undefined;

  sample(
    frame: Float32Array,
    now: number,
  ): { level: number; detected: boolean } {
    this.started ??= now;
    let energy = 0;
    let crossings = 0;
    for (let i = 0; i < frame.length; i++) {
      energy += frame[i] * frame[i];
      if (i && frame[i - 1] > 0 !== frame[i] > 0) crossings++;
    }
    const rms = Math.sqrt(energy / frame.length);
    const level = Math.min(1, rms * 4);
    const rate = crossings / frame.length;
    const speechBand = rate >= 0.008 && rate <= 0.22;
    if (
      now - this.started < 350 ||
      !speechBand ||
      rms < Math.max(0.021, this.floor * 3.5)
    ) {
      this.floor = 0.94 * this.floor + 0.06 * Math.min(rms, 0.025);
      this.activeSince = undefined;
      return { level, detected: false };
    }
    this.activeSince ??= now;
    return { level, detected: now - this.activeSince >= 180 };
  }
}
