/**
 * Records one answer and uploads it in numbered pieces while it records, so a long answer never has to
 * upload all at once and a dropped connection loses nothing: each piece carries its SHA-256, is retried
 * until the server confirms it, and pieces go strictly in order.
 */

const VIDEO_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export function pickMime(withVideo) {
  if (typeof MediaRecorder === 'undefined') return null;
  return (withVideo ? VIDEO_TYPES : AUDIO_TYPES).find((t) => MediaRecorder.isTypeSupported(t)) || null;
}

async function sha256Hex(buf) {
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class AnswerRecorder {
  /**
   * @param {MediaStream} stream  camera+mic, or mic only
   * @param {object} opts { withVideo, upload(ordinal, buffer, sha, mime) -> Promise<{received}>, onState(state), onRetry() }
   */
  constructor(stream, { withVideo, upload, onState = () => {}, onRetry = () => {} }) {
    this.withVideo = withVideo;
    this.mime = pickMime(withVideo);
    if (!this.mime) throw new Error('This browser cannot record. Please use the latest Chrome or Edge.');
    const tracks = withVideo ? stream.getTracks() : stream.getAudioTracks();
    this.stream = new MediaStream(tracks);
    this.upload = upload;
    this.onState = onState;
    this.onRetry = onRetry;
    this.queue = [];
    this.nextOrdinal = 0;
    this.confirmed = 0;
    this.pumping = false;
    this.failed = null;
    this.stopped = false;
  }

  start() {
    this.recorder = new MediaRecorder(this.stream, {
      mimeType: this.mime,
      videoBitsPerSecond: this.withVideo ? 700_000 : undefined,
      audioBitsPerSecond: 64_000,
    });
    this.mime = this.recorder.mimeType || this.mime;
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.queue.push({ ordinal: this.nextOrdinal++, blob: e.data });
        this.pump();
      }
    };
    this.stoppedPromise = new Promise((resolve) => {
      this.recorder.onstop = resolve;
    });
    this.recorder.start(4000); // a piece every 4 seconds
    this.startedAt = performance.now();
  }

  elapsedMs() {
    return this.startedAt ? performance.now() - this.startedAt : 0;
  }

  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length) {
        const item = this.queue[0];
        const buf = await item.blob.arrayBuffer();
        const sum = await sha256Hex(buf);
        let attempt = 0;
        for (;;) {
          try {
            await this.upload(item.ordinal, buf, sum, this.mime);
            break;
          } catch (err) {
            // The server already has it (a retry after a lost reply), or asks for an earlier piece.
            if (err.code === 'CHUNK_GAP' && Number.isInteger(err.body?.expected) && err.body.expected < item.ordinal) {
              throw Object.assign(new Error('A piece of the recording was lost.'), { fatal: true });
            }
            if (err.status && err.status >= 400 && err.status < 500 && !['CHECKSUM_MISMATCH'].includes(err.code) && err.status !== 429 && err.status !== 408) {
              throw Object.assign(err, { fatal: true });
            }
            attempt++;
            this.onRetry(attempt, err);
            this.onState({ uploading: true, retrying: true });
            await sleep(Math.min(15000, 800 * 2 ** Math.min(attempt, 5)));
          }
        }
        this.queue.shift();
        this.confirmed = item.ordinal + 1;
        this.onState({ uploading: this.queue.length > 0, retrying: false, confirmed: this.confirmed });
      }
    } catch (err) {
      this.failed = err;
      this.onState({ uploading: false, failed: err.message });
    } finally {
      this.pumping = false;
    }
  }

  /** Stops recording and waits (up to waitMs) for every piece to upload. Returns { expected, received }. */
  async finish(waitMs = 60000) {
    if (!this.stopped && this.recorder && this.recorder.state !== 'inactive') {
      this.stopped = true;
      this.recorder.stop();
      await this.stoppedPromise;
      await sleep(50); // the last dataavailable fires just before stop
    }
    const deadline = Date.now() + waitMs;
    while ((this.queue.length || this.pumping) && !this.failed && Date.now() < deadline) {
      if (!this.pumping && this.queue.length) this.pump();
      await sleep(250);
    }
    return { expected: this.nextOrdinal, received: this.confirmed, failed: this.failed };
  }

  abort() {
    this.stopped = true;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* already stopped */
    }
    this.queue = [];
  }
}

/** Live microphone level 0..1 for the device check and the recording indicator. */
export function micLevel(stream, onLevel) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !stream.getAudioTracks().length) return () => {};
  const ctx = new Ctx();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  src.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let raf;
  const tick = () => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(raf);
    ctx.close().catch(() => {});
  };
}
