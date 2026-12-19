/**
 * Live captions from the browser's speech recognition (Chrome and Edge), kept as timed segments so a
 * reviewer can click a sentence and jump to that moment in the recording. The recording is the record;
 * the transcript is a convenience and may contain recognition mistakes.
 */
export const speechSupported = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export class Captions {
  constructor({ lang, clock, onChange = () => {}, onError = () => {} }) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.supported = !!SR;
    this.lang = lang;
    this.clock = clock; // () => ms since the recording started
    this.onChange = onChange;
    this.onError = onError;
    this.segments = [];
    this.interim = '';
    this.active = false;
    this.segStart = null;
    if (!SR) return;
    this.rec = new SR();
    this.rec.lang = lang;
    this.rec.continuous = true;
    this.rec.interimResults = true;
    this.rec.maxAlternatives = 1;
    this.rec.onresult = (e) => this.handle(e);
    this.rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.onError(e.error);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.active = false;
    };
    // Chrome ends recognition after a pause or about a minute; keep it going while the answer runs.
    this.rec.onend = () => {
      if (this.active) {
        try {
          this.rec.start();
        } catch {
          /* already starting */
        }
      }
    };
  }

  handle(e) {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const text = r[0].transcript.trim();
      if (!text) continue;
      if (this.segStart == null) this.segStart = Math.max(0, this.clock() - 1500);
      if (r.isFinal) {
        this.segments.push({ start_ms: Math.round(this.segStart), end_ms: Math.round(this.clock()), text });
        this.segStart = null;
      } else {
        interim += `${text} `;
      }
    }
    this.interim = interim.trim();
    this.onChange(this.segments, this.interim);
  }

  start() {
    if (!this.supported) return;
    this.active = true;
    try {
      this.rec.start();
    } catch {
      /* already started */
    }
  }

  /** Stops listening and keeps whatever was still being recognised as a last segment. */
  async stop() {
    if (!this.supported) return this.segments;
    this.active = false;
    await new Promise((resolve) => {
      const done = () => resolve();
      this.rec.addEventListener('end', done, { once: true });
      try {
        this.rec.stop();
      } catch {
        resolve();
      }
      setTimeout(done, 1500);
    });
    if (this.interim) {
      this.segments.push({ start_ms: Math.round(this.segStart ?? Math.max(0, this.clock() - 3000)), end_ms: Math.round(this.clock()), text: this.interim });
      this.interim = '';
    }
    return this.segments;
  }
}

/** Reads a question aloud in the chosen language. Resolves when finished (or at once if unavailable). */
export function speak(text, lang) {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return resolve(false);
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const voices = synth.getVoices();
    const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang?.startsWith(lang.split('-')[0]));
    if (voice) u.voice = voice;
    u.rate = 0.95;
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    // Some browsers never fire onend; don't hold the candidate up.
    setTimeout(() => finish(true), Math.min(60000, 2500 + text.length * 90));
    synth.speak(u);
  });
}

export const stopSpeaking = () => window.speechSynthesis?.cancel();
