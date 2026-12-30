/* global AudioWorkletProcessor, sampleRate, registerProcessor */

class OriVoicePcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(Math.max(256, Math.floor(sampleRate / 20)));
    this.count = 0;
    this.finished = false;
    this.port.onmessage = ({ data }) => {
      if (data !== "flush" || this.finished) return;
      this.finished = true;
      this.sendSamples();
      this.port.postMessage("flushed");
    };
  }

  sendSamples() {
    if (!this.count) return;
    const chunk = this.samples.slice(0, this.count);
    this.count = 0;
    this.port.postMessage(chunk, [chunk.buffer]);
  }

  process(inputs) {
    if (this.finished) return false;
    const input = inputs[0]?.[0];
    if (input) {
      for (const sample of input) {
        this.samples[this.count++] = sample;
        if (this.count === this.samples.length) this.sendSamples();
      }
    }
    return true;
  }
}

registerProcessor("ori-voice-pcm", OriVoicePcm);
