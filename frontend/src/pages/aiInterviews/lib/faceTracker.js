/**
 * Face and eye tracking during the AI interview, in the candidate's browser (MediaPipe Face Landmarker:
 * 478 face points including the irises, plus eye-movement scores). Nothing leaves the browser except
 * the summary at the end of each answer. The candidate is told about it in the terms.
 *
 * What a normal webcam can measure well, and what this reports:
 *   - whether a face is visible, and whether more than one person is in view;
 *   - where the head is turned (left / right / down / up);
 *   - where the eyes look (towards the screen, or clearly away from it).
 * It cannot tell the exact point on the screen someone looks at (that needs eye-tracking hardware).
 *
 * Accuracy: before the questions, each candidate looks at the screen for a few seconds (calibration).
 * Head turn and eye direction are measured against that baseline, so glasses, a camera placed to one
 * side or someone's usual posture do not count as "looking away". Short glances are ignored: only a
 * state that lasts (about 2 s for looking away, 1 s for no face / another person) is recorded.
 */
import { FaceDetector, FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const BASE = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
const FPS = 5;

// How far from the candidate's own baseline counts as "away" (tuned on real interview recordings).
// Head turn and eye turn add up: a head turned a little with the eyes still on the screen is "looking".
export const LIMITS = {
  side: 0.16, // head turn left/right (nose offset / face width) plus EYE_WEIGHT x eye turn
  down: 0.2, // head down (nose drop / eyes-to-chin distance) plus EYE_WEIGHT x eyes down
  up: 0.22,
  eyesSide: 0.55, // eyes alone, far to the side
  eyesDown: 0.55,
  eyesUp: 0.6,
  eyesClosed: 0.62,
  personScore: 0.6, // long-range face finder: confidence for "a person is there"
  personMinPx: 18, // ...and the smallest face size (pixels) that counts
};
const EYE_WEIGHT = 0.3;
const SMOOTH = 0.45; // moving average of the measurements (removes flicker between frames)
const HOLD_MS = { no_face: 1000, multiple_faces: 1000, looking_away: 2000, eyes_closed: 2500 };
const RELEASE_MS = 600;
export { EPISODE_LABEL } from './format';

let modelPromise = null;

/**
 * Loads the face models once (about 19 MB the first time, then cached by the browser): the detailed
 * face model (head and eyes) and a long-range face finder that also sees people further back.
 */
export function loadFaceModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(`${BASE}mediapipe/wasm`);
      const landmarks = (delegate) =>
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: `${BASE}mediapipe/face_landmarker.task`, delegate },
          runningMode: 'VIDEO',
          numFaces: 2,
          outputFaceBlendshapes: true,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      const people = (delegate) =>
        FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: `${BASE}mediapipe/blaze_face_full_range.tflite`, delegate },
          runningMode: 'VIDEO',
          minDetectionConfidence: 0.5,
        });
      let face;
      try {
        face = await landmarks('GPU');
      } catch {
        face = await landmarks('CPU');
      }
      const finder = await people('CPU').catch(() => null);
      return { face, finder };
    })();
    modelPromise.catch(() => {
      modelPromise = null;
    });
  }
  return modelPromise;
}

/** How many people the long-range face finder sees (null when it is not available). */
export function countPeople(detections) {
  if (!detections) return null;
  return detections.filter((d) => (d.categories?.[0]?.score || 0) >= LIMITS.personScore && Math.min(d.boundingBox.width, d.boundingBox.height) >= LIMITS.personMinPx).length;
}

/** Head turn and eye direction of one face, as plain numbers. */
export function measure(points, blend) {
  const P = (i) => points[i];
  // Head: nose tip (1) between the face sides (234, 454); nose height between the eyes line and the chin.
  const left = P(234), right = P(454), nose = P(1), chin = P(152);
  const eyeMid = { x: (P(33).x + P(263).x) / 2, y: (P(33).y + P(263).y) / 2 };
  const width = Math.hypot(right.x - left.x, right.y - left.y) || 1e-6;
  const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const yaw = (nose.x - mid.x) / width;
  const pitch = (nose.y - eyeMid.y) / (Math.abs(chin.y - eyeMid.y) || 1e-6);
  // Eyes: MediaPipe eye-movement scores ("Left" = the person's own left eye).
  const s = {};
  for (const c of blend?.categories || []) s[c.categoryName] = c.score;
  const g = (k) => s[k] || 0;
  const gazeH = (g('eyeLookOutLeft') + g('eyeLookInRight') - g('eyeLookInLeft') - g('eyeLookOutRight')) / 2;
  const gazeV = (g('eyeLookUpLeft') + g('eyeLookUpRight') - g('eyeLookDownLeft') - g('eyeLookDownRight')) / 2;
  const blink = (g('eyeBlinkLeft') + g('eyeBlinkRight')) / 2;
  return { yaw, pitch, gazeH, gazeV, blink };
}

const median = (xs) => {
  const a = [...xs].sort((p, q) => p - q);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};

/** What one frame shows, compared with the candidate's baseline. people: count from the long-range finder. */
export function classify(result, base, people = null, smoothed = null) {
  const faces = result.faceLandmarks || [];
  if (!faces.length && !people) return { state: 'no_face', faces: 0 };
  const count = Math.max(people ?? 0, faces.length);
  if (count > 1) return { state: 'multiple_faces', faces: count };
  if (!faces.length) return { state: 'no_face', faces: 0 };
  const m = smoothed || measure(faces[0], result.faceBlendshapes?.[0]);
  if (!base) return { state: 'ok', faces: 1, m };
  if (m.blink > LIMITS.eyesClosed) return { state: 'eyes_closed', faces: 1, m };
  // Image is not mirrored: nose to the left of the face centre = head turned to the person's right;
  // positive eye scores = eyes turned to the person's left. They cancel when the eyes look back.
  const side = m.yaw - base.yaw + EYE_WEIGHT * (m.gazeH - base.gazeH);
  const down = m.pitch - base.pitch - EYE_WEIGHT * (m.gazeV - base.gazeV);
  const eyesH = m.gazeH - base.gazeH;
  const eyesV = m.gazeV - base.gazeV;
  const away =
    Math.abs(side) > LIMITS.side || down > LIMITS.down || -down > LIMITS.up || Math.abs(eyesH) > LIMITS.eyesSide || -eyesV > LIMITS.eyesDown || eyesV > LIMITS.eyesUp;
  return { state: away ? 'looking_away' : 'ok', faces: 1, m, side, down };
}

/**
 * Runs the face model on a camera stream. One tracker per interview: calibrate() once, then
 * startAnswer() / endAnswer() around each answer. onLive(state) reports what the candidate should see.
 */
export class FaceTracker {
  constructor(stream, { onLive } = {}) {
    this.stream = stream;
    this.onLive = onLive || (() => {});
    this.base = null;
    this.timer = null;
    this.lastTs = 0;
  }

  async init() {
    this.model = await loadFaceModel();
    if (!this.video) {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = this.stream;
      await v.play().catch(() => {});
      this.video = v;
    }
  }

  /** One look at the camera: the face model every time, the long-range finder every other time. */
  detect() {
    const v = this.video;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const ts = Math.max(performance.now(), this.lastTs + 1);
    this.lastTs = ts;
    try {
      const r = this.model.face.detectForVideo(v, ts);
      this.n = (this.n || 0) + 1;
      if (this.model.finder && (this.n % 2 === 0 || this.people == null)) this.people = countPeople(this.model.finder.detectForVideo(v, ts).detections);
      // Smooth head and eye measurements over the last frames.
      if (r.faceLandmarks?.length) {
        const m = measure(r.faceLandmarks[0], r.faceBlendshapes?.[0]);
        this.avg = this.avg ? Object.fromEntries(Object.keys(m).map((k) => [k, this.avg[k] + SMOOTH * (m[k] - this.avg[k])])) : m;
      } else this.avg = null;
      return { r, people: this.people, m: this.avg };
    } catch {
      return null;
    }
  }

  /** Looks at the candidate for `ms` while they look at the screen; sets their personal baseline. */
  async calibrate(ms = 3000, onProgress) {
    await this.init();
    // Warm up: the first detections after loading are slow (the model is prepared on first use).
    const w0 = performance.now();
    while (performance.now() - w0 < 12000 && !this.detect()) await new Promise((r) => setTimeout(r, 150));
    const samples = [];
    let frames = 0;
    let multi = 0;
    const t0 = performance.now();
    // At least `ms` and at least 12 frames (slow computers take longer), at most 10 s more.
    while (performance.now() - t0 < ms || (frames < 12 && performance.now() - t0 < ms + 10000)) {
      await new Promise((r) => setTimeout(r, 1000 / FPS));
      const d = this.detect();
      if (!d) continue;
      frames += 1;
      const c = classify(d.r, null, d.people, d.m);
      if (c.state === 'multiple_faces') multi += 1;
      if (c.m && c.state === 'ok') samples.push(c.m);
      onProgress?.(Math.min(1, Math.min((performance.now() - t0) / ms, frames / 12)), c.state);
    }
    const seen = frames ? samples.length / frames : 0;
    if (frames < 5 || seen < 0.7) return { ok: false, reason: multi > frames / 3 ? 'multiple_faces' : 'no_face' };
    this.base = {
      yaw: median(samples.map((s) => s.yaw)),
      pitch: median(samples.map((s) => s.pitch)),
      gazeH: median(samples.map((s) => s.gazeH)),
      gazeV: median(samples.map((s) => s.gazeV)),
    };
    return { ok: true, base: this.base };
  }

  /** Starts tracking one answer. clock() gives the time in the recording (ms), so moments line up with the video. */
  startAnswer(clock) {
    this.stopLoop();
    this.clock = clock || ((t0) => () => performance.now() - t0)(performance.now());
    this.seg = { frames: 0, counts: { ok: 0, no_face: 0, multiple_faces: 0, looking_away: 0, eyes_closed: 0 }, maxFaces: 0, episodes: [], raw: null, since: 0, okSince: null, open: null };
    this.timer = setInterval(() => this.tick(), 1000 / FPS);
  }

  tick() {
    const d = this.detect();
    if (!d || !this.seg) return;
    const now = Math.round(this.clock());
    const c = classify(d.r, this.base, d.people, d.m);
    const S = this.seg;
    S.frames += 1;
    S.counts[c.state] += 1;
    S.maxFaces = Math.max(S.maxFaces, c.faces);
    // Smooth: a state counts once it lasts long enough; an episode ends after a short return to normal.
    if (c.state !== S.raw) {
      S.raw = c.state;
      S.since = now;
    }
    if (S.open) {
      if (c.state === S.open.type) S.okSince = null;
      else if (S.okSince == null) S.okSince = now;
      else if (now - S.okSince >= RELEASE_MS) {
        S.open.end_ms = S.okSince;
        S.episodes.push(S.open);
        S.open = null;
        S.okSince = null;
      }
    }
    if (!S.open && c.state !== 'ok' && now - S.since >= HOLD_MS[c.state]) {
      S.open = { type: c.state, start_ms: S.since, end_ms: null };
      S.okSince = null;
    }
    this.onLive(S.open ? S.open.type : 'ok');
  }

  stopLoop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Ends the answer and returns its summary (sent with the answer). */
  endAnswer() {
    this.stopLoop();
    const S = this.seg;
    this.seg = null;
    this.onLive('ok');
    if (!S) return null;
    const end = Math.round(this.clock());
    if (S.open) S.episodes.push({ ...S.open, end_ms: end });
    const f = S.frames || 1;
    const pct = (n) => Math.round((1000 * n) / f) / 10;
    const ms = (type) => S.episodes.filter((e) => e.type === type).reduce((t, e) => t + Math.max(0, e.end_ms - e.start_ms), 0);
    return {
      v: 1,
      calibrated: !!this.base,
      people_check: !!this.model?.finder,
      frames: S.frames,
      duration_ms: end,
      face_visible_pct: pct(f - S.counts.no_face),
      looking_pct: pct(S.counts.ok),
      // Where the rest of the time went (includes short moments that did not become an episode).
      away_pct: pct(S.counts.looking_away),
      no_face_pct: pct(S.counts.no_face),
      multiple_faces_pct: pct(S.counts.multiple_faces),
      eyes_closed_pct: pct(S.counts.eyes_closed),
      max_faces: S.maxFaces,
      no_face_ms: ms('no_face'),
      multiple_faces_ms: ms('multiple_faces'),
      looking_away_ms: ms('looking_away'),
      eyes_closed_ms: ms('eyes_closed'),
      episodes: S.episodes.slice(0, 200),
    };
  }

  stop() {
    this.stopLoop();
    if (this.video) this.video.srcObject = null;
    this.video = null;
  }
}
