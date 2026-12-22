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

/**
 * Text to speech with the smoothest voice the browser has. Browsers ship both old "robotic" voices and
 * natural (neural) ones: Edge has "Microsoft … Online (Natural)" voices (e.g. Neerja for Indian
 * English), Chrome has Google's online voices. The natural ones are chosen first.
 */
let voicesPromise = null;
function loadVoices(synth) {
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  if (!voicesPromise) {
    voicesPromise = new Promise((resolve) => {
      const done = () => resolve(synth.getVoices());
      const t = setTimeout(done, 1500); // some browsers never fire voiceschanged
      synth.addEventListener?.(
        'voiceschanged',
        () => {
          clearTimeout(t);
          done();
        },
        { once: true },
      );
    }).finally(() => {
      voicesPromise = null;
    });
  }
  return voicesPromise;
}

const SMOOTH_NAMES = /neerja|aarav|prabhat|ava|emma|aria|jenny|sonia|libby|natasha|clara|swara|madhur|kavya/i;

/** Scores every voice; the highest is the most natural-sounding one for this language. */
export function rankVoices(voices, lang) {
  const base = String(lang || 'en-IN').split('-')[0].toLowerCase();
  const score = (v) => {
    const name = `${v.name} ${v.voiceURI || ''}`;
    const vl = String(v.lang || '').replace('_', '-');
    let s = 0;
    if (vl.toLowerCase() === String(lang).toLowerCase()) s += 40;
    else if (vl.toLowerCase().startsWith(base)) s += 25;
    else return -1000; // another language
    if (/natural|neural|online|premium|enhanced/i.test(name)) s += 100; // Edge / Safari high-quality voices
    if (/^google/i.test(v.name)) s += 60; // Chrome's online voices
    if (SMOOTH_NAMES.test(name)) s += 10;
    if (/desktop|espeak|robot|compact/i.test(name)) s -= 30; // older system voices
    if (base === 'en' && /en-(in|gb)/i.test(vl)) s += 5; // closer accent for candidates in India
    return s;
  };
  return voices.map((v) => ({ v, s: score(v) })).filter((x) => x.s > -1000).sort((a, b) => b.s - a.s).map((x) => x.v);
}

/** Splits text into sentences (long ones cut at commas) so no single piece is too long to read. */
function pieces(text) {
  const out = [];
  for (const sentence of String(text).match(/[^.!?।]+[.!?।]*\s*/g) || [String(text)]) {
    if (sentence.length <= 200) out.push(sentence);
    else out.push(...(sentence.match(/[^,;:]+[,;:]?\s*/g) || [sentence]));
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

let speakRun = 0;

/** Reads a question aloud in the chosen language. Resolves when finished (or at once if unavailable). */
export async function speak(text, lang) {
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
  synth.cancel();
  const run = ++speakRun;
  const voice = rankVoices(await loadVoices(synth), lang)[0] || null;
  const natural = voice && /natural|neural|online|^google/i.test(`${voice.name}`);
  for (const part of pieces(text)) {
    if (run !== speakRun) return false; // stopped, or a newer question started
    const ok = await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = voice?.lang || lang;
      if (voice) u.voice = voice;
      // Natural voices already sound calm at normal speed; older voices are easier to follow a little slower.
      u.rate = natural ? 0.96 : 0.9;
      u.pitch = 1;
      u.volume = 1;
      let settled = false;
      const finish = (r) => {
        if (!settled) {
          settled = true;
          resolve(r);
        }
      };
      u.onend = () => finish(true);
      u.onerror = (e) => finish(e?.error === 'interrupted' || e?.error === 'canceled' ? 'stopped' : false);
      // Some browsers never fire onend; don't hold the candidate up.
      setTimeout(() => finish(true), Math.min(30000, 2500 + part.length * 95));
      synth.speak(u);
    });
    if (ok === 'stopped') return false;
    if (ok === false) return false;
  }
  return run === speakRun;
}

export const stopSpeaking = () => {
  speakRun += 1;
  window.speechSynthesis?.cancel();
};
