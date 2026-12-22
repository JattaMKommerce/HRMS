import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleStop,
  Clock,
  Eye,
  Keyboard,
  ListChecks,
  Lock,
  Mic,
  Pencil,
  Plus,
  Save,
  Send,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import { api } from '../../lib/api';
import hrmsApi from '../../../../services/api';
import { useAuth } from '../../lib/auth';
import { LANG_LABEL, fmtDateTime } from '../../lib/format';
import { speak, stopSpeaking } from '../../lib/speech';
import { Badge, Field, Loading, Modal, More, Notice, useAction } from '../../components/ui';
import { SET_STATE } from './QuestionSets';

const B = '/app/ai-interviews';
const TIMES = [
  [30, '30 seconds'],
  [60, '1 minute'],
  [90, '1½ minutes'],
  [120, '2 minutes'],
  [150, '2½ minutes'],
  [180, '3 minutes'],
  [300, '5 minutes'],
  [600, '10 minutes'],
];
/** The blueprint's rating guide: question-specific descriptions at 1, 3 and 5; 2 and 4 sit between them. */
const GUIDE = [
  ['5', 'Strong', 'e.g. a specific plan with numbers, owners and a follow-up'],
  ['3', 'Competent', 'e.g. a clear personal action and its result'],
  ['1', 'Weak', 'e.g. vague, no real example'],
];
const OLD_LEVELS = ['4', '2', '0'];
const MARK_MODES = [
  ['equal', 'Every question the same'],
  ['skill', 'By skill'],
  ['manual', 'Per question'],
];

const blankQuestion = (type = 'spoken') => ({
  type,
  prompt: '',
  competency: '',
  weight: '',
  scored: true,
  required: true,
  time_limit_sec: type === 'mcq' ? 60 : 150,
  prep_sec: '',
  options: type === 'mcq' ? ['', '', ''] : null,
  correct_option: null,
  anchors: {},
  expected_answer: '',
  guidance: '',
  clarifications: [],
});

const skillOf = (q) => q.competency?.trim() || 'General';
const round2 = (n) => Math.round(n * 100) / 100;
const near = (xs) => !xs.length || Math.max(...xs) - Math.min(...xs) <= 0.02;

/** Splits `total` marks over `n` questions in hundredths, the last one taking the remainder, so they add up exactly. */
function split(total, n) {
  if (!n) return [];
  const each = Math.floor((total / n) * 100) / 100;
  return Array.from({ length: n }, (_, k) => (k === n - 1 ? round2(total - each * (n - 1)) : each));
}

/** Which way the marks were given, read back from saved weights. */
function detectMarks(questions) {
  const scored = questions.filter((q) => q.scored);
  const w = scored.map((q) => Number(q.weight) || 0);
  if (!w.length || w.every((x) => x === 0) || near(w)) return { mode: 'equal', skills: {} };
  const groups = {};
  for (const q of scored) (groups[skillOf(q)] ||= []).push(Number(q.weight) || 0);
  if (Object.values(groups).every(near)) return { mode: 'skill', skills: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, round2(v.reduce((s, x) => s + x, 0))])) };
  return { mode: 'manual', skills: {} };
}

/**
 * The questions of one role. Shown on the role's page (embedded, with onNext going to "choose candidates")
 * or on its own at /question-sets/:id. Laid out as the blueprint's template editor: draft, preview, checks,
 * publish (by sending) and archive.
 */
export default function QuestionSetEditor({ id: idProp, embedded = false, onNext, onSetChange }) {
  const params = useParams();
  const id = idProp ?? params.id;
  const nav = useNavigate();
  const { can } = useAuth();
  const [set, setSet] = useState(null);
  const [draft, setDraft] = useState(null);
  const [marks, setMarks] = useState('equal');
  const [skillMarks, setSkillMarks] = useState({});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [run, busy] = useAction();
  const [jobs, setJobs] = useState([]);
  const [roles, setRoles] = useState([]);

  useEffect(() => {
    // The roles candidates applied for, so the job title matches how the Candidates page sorts them.
    api('/admin/candidates/people/roles').then((r) => setRoles(r.roles.map((x) => x.role).filter(Boolean))).catch(() => setRoles([]));
  }, []);

  useEffect(() => {
    // HRMS job openings: candidates invited with this set are filed under the one chosen here.
    hrmsApi.get('/recruitment/jobs').then((r) => setJobs(r.data?.data || [])).catch(() => setJobs([]));
  }, []);

  const loaded = (s) => {
    setSet(s);
    onSetChange?.(s);
    setDraft(toForm(s));
    const m = detectMarks(s.questions);
    setMarks(m.mode);
    setSkillMarks(m.skills);
    setDirty(false);
  };
  useEffect(() => {
    setSet(null);
    api(`/admin/question-sets/${id}`)
      .then((r) => loaded(r.set))
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    const warn = (e) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const editable = set?.status === 'draft' && can('manage_sets');
  const patch = (p) => {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
  };
  const patchQ = (i, p) => patch({ questions: draft.questions.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  const moveQ = (i, d) => {
    const qs = [...draft.questions];
    [qs[i], qs[i + d]] = [qs[i + d], qs[i]];
    patch({ questions: qs });
  };
  const addQ = (type) => patch({ questions: [...draft.questions, blankQuestion(type)] });

  // The form exactly as it would be saved, and the same checks the server runs before sending.
  const saved = useMemo(() => (draft ? fromForm(draft, marks, skillMarks) : null), [draft, marks, skillMarks]);
  const problems = useMemo(() => (saved ? checkPlan(saved) : []), [saved]);
  const skills = useMemo(() => {
    const m = new Map();
    for (const q of saved?.questions || []) {
      if (!q.scored) continue;
      const s = m.get(q.competency) || { name: q.competency, count: 0, marks: 0 };
      s.count += 1;
      s.marks = round2(s.marks + (Number(q.weight) || 0));
      m.set(q.competency, s);
    }
    return [...m.values()];
  }, [saved]);
  const competencies = useMemo(() => [...new Set((draft?.questions || []).map((q) => q.competency?.trim()).filter(Boolean))], [draft]);

  const changeMarks = (mode) => {
    if (mode === marks) return;
    // Keep what the admin sees: start the new way from the marks each question has now.
    if (mode === 'skill') setSkillMarks(Object.fromEntries(skills.map((s) => [s.name, s.marks])));
    if (mode === 'manual') setDraft((d) => ({ ...d, questions: d.questions.map((q, i) => ({ ...q, weight: q.scored ? saved.questions[i].weight : 0 })) }));
    setMarks(mode);
    setDirty(true);
  };

  const saveNow = async () => {
    const r = await api(`/admin/question-sets/${id}`, { method: 'PUT', body: saved });
    setSet(r.set);
    onSetChange?.(r.set);
    setDirty(false);
    return r.set;
  };
  const save = () => run(saveNow, 'Saved');

  const saveAndSend = () =>
    run(async () => {
      const s = dirty ? await saveNow() : set;
      if (s.problems.length) throw new Error('A few things still need fixing: see “Checks” on the right.');
      if (onNext) onNext(s);
      else nav(`${B}/roles/${s.id}?step=candidates`);
    });

  const newVersion = () =>
    run(async () => {
      try {
        const r = await api(`/admin/question-sets/${id}/new-version`, { method: 'POST' });
        nav(`${B}/roles/${r.set.id}?step=questions`);
      } catch (e) {
        if (e.body?.draft_id) nav(`${B}/roles/${e.body.draft_id}?step=questions`);
        else throw e;
      }
    });

  const archive = () =>
    window.confirm('Stop hiring for this role? Nobody new can be sent these questions. Candidates who already have them are not affected.') &&
    run(async () => loaded((await api(`/admin/question-sets/${id}/archive`, { method: 'POST' })).set), 'Stopped');

  const remove = () =>
    window.confirm('Delete this role and its questions?') &&
    run(async () => {
      await api(`/admin/question-sets/${id}`, { method: 'DELETE' });
      nav(`${B}/roles`);
    }, 'Deleted');

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!set || !draft) return <Loading />;
  const st = SET_STATE[set.status];
  const single = skills.filter((s) => s.count === 1).map((s) => s.name);
  const skillTotal = round2(skills.reduce((s, x) => s + x.marks, 0));

  return (
    <div className="stack" style={{ gap: 16 }}>
      {!embedded && (
        <Link to={`${B}/roles`} className="small">
          <ArrowLeft size={14} style={{ verticalAlign: -2 }} /> Roles
        </Link>
      )}
      {!embedded && (
        <div className="row">
          <h1>{set.job_role || set.title}</h1>
          <Badge tone={st.tone}>{st.label}</Badge>
        </div>
      )}

      <div className="qs-layout">
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {(set.status === 'published' || set.interview_count > 0 || set.versions.length > 1) && (
            <p className="help">
              {set.status === 'published' && `First sent ${fmtDateTime(set.published_at)}. `}
              {set.interview_count > 0 && `${set.interview_count} candidate${set.interview_count === 1 ? '' : 's'} got these questions. `}
              {set.versions.length > 1 && (
                <>
                  Versions:{' '}
                  {set.versions.map((v) => (
                    <Link key={v.id} to={`${B}/roles/${v.id}?step=questions`} style={{ marginRight: 6, fontWeight: v.id === set.id ? 700 : 400 }}>
                      {v.version}
                    </Link>
                  ))}
                </>
              )}
            </p>
          )}

          {set.status !== 'draft' && (
            <div className={`next-step ${set.status === 'published' ? 'ok' : ''}`}>
              <div className="ns-text">
                <b>{set.status === 'published' ? 'These questions have been sent to candidates' : 'These questions are not used any more'}</b>
                <span>
                  {set.status === 'published'
                    ? 'They are locked so every candidate gets exactly the same questions. To change them, click “Change questions”: you edit a new copy, and candidates you send it to from then on get the new version.'
                    : 'Nobody new can be sent them. To use them again, click “Change questions”.'}
                </span>
              </div>
              {can('manage_sets') && (
                <div className="row">
                  <button className="btn primary" onClick={newVersion} disabled={busy}>
                    <Pencil size={15} /> Change questions
                  </button>
                  {set.status === 'published' && (
                    <button className="btn" onClick={archive} disabled={busy}>
                      <CircleStop size={15} /> Stop hiring for this role
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
            {/* 1 */}
            <div className="section-title">
              <span className="step-num">1</span>
              <h2>About the role</h2>
            </div>
            <div className="card pad stack">
              <Field label="Role" hint="the job you are hiring for, as in the Excel “Job Applied” column; candidates see it">
                <input className="input" list="aib-roles" value={draft.job_role} onChange={(e) => patch({ job_role: e.target.value, title: e.target.value })} placeholder="e.g. IT Coordinator" />
                <datalist id="aib-roles">
                  {roles.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </Field>
              <Field label="Job opening in Recruitment" hint="optional: invited candidates are added to it">
                <select className="input" value={draft.job_opening_id || ''} onChange={(e) => patch({ job_opening_id: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">None</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                      {j.status && j.status !== 'Open' ? ` (${j.status})` : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Message for candidates" hint="optional, shown before they start">
                <textarea className="input" rows={2} value={draft.instructions} onChange={(e) => patch({ instructions: e.target.value })} placeholder="e.g. Answer in English or Hindi. Talk about your real work experience." />
              </Field>
              <More title="More settings (languages, answer types, thinking time, recording again, leaving the page)">
                <label className="check small">
                  <input type="checkbox" checked={draft.end_on_tab_switch} onChange={(e) => patch({ end_on_tab_switch: e.target.checked })} /> End the interview if the candidate opens another tab or app (told to them in the terms)
                </label>
                <label className="check small">
                  <input type="checkbox" checked={draft.face_tracking} onChange={(e) => patch({ face_tracking: e.target.checked })} /> Face and eye tracking (camera required, so candidates answer on video; told to them in the terms)
                </label>
                <Field label="Let candidates record a spoken answer again" hint="after recording, they see their answer and can submit it or record it once more; earlier recordings are kept for you">
                  <select className="input" value={draft.answer_redos} onChange={(e) => patch({ answer_redos: Number(e.target.value) })} style={{ maxWidth: 260 }}>
                    <option value={0}>No, the first recording is final</option>
                    <option value={1}>Yes, once per question</option>
                    <option value={2}>Yes, up to twice per question</option>
                  </select>
                </Field>
                <div className="grid2">
                  <Field label="Brand / team" hint="optional">
                    <input className="input" value={draft.brand} onChange={(e) => patch({ brand: e.target.value })} />
                  </Field>
                  <Field label="Thinking time before each spoken answer" hint="seconds">
                    <input className="input" type="number" min={0} max={120} value={draft.prep_sec} onChange={(e) => patch({ prep_sec: e.target.value })} />
                  </Field>
                </div>
                <div className="stack tight">
                  <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Languages candidates may answer in</span>
                  <div className="row">
                    {Object.entries(LANG_LABEL).map(([code, label]) => (
                      <label key={code} className="check small">
                        <input
                          type="checkbox"
                          checked={draft.languages.includes(code)}
                          onChange={(e) => patch({ languages: e.target.checked ? [...draft.languages, code] : draft.languages.filter((l) => l !== code) })}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="stack tight">
                  <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Candidates may answer with</span>
                  <div className="row">
                    <label className="check small"><input type="checkbox" checked disabled /> Video and voice</label>
                    <label className="check small"><input type="checkbox" checked={draft.allow_audio_only} onChange={(e) => patch({ allow_audio_only: e.target.checked })} /> Voice only</label>
                    <label className="check small"><input type="checkbox" checked={draft.allow_text_mode} onChange={(e) => patch({ allow_text_mode: e.target.checked })} /> Typing (for people who can't speak)</label>
                  </div>
                </div>
                <Field label="Notes for your team" hint="never shown to candidates">
                  <textarea className="input" rows={2} value={draft.description} onChange={(e) => patch({ description: e.target.value })} />
                </Field>
              </More>
            </div>

            {/* 2 */}
            <div className="section-title">
              <span className="step-num">2</span>
              <h2>Questions</h2>
              <span className="muted small">
                {draft.questions.length} so far
                {draft.questions.length > 0 && ` · asked in this order, the same for every candidate`}
              </span>
            </div>
            <datalist id="competencies">
              {competencies.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {draft.questions.length === 0 && (
              <div className="card pad muted" style={{ textAlign: 'center' }}>
                No questions yet. Add the first one below.
              </div>
            )}
            {draft.questions.map((q, i) => (
              <QuestionEditor
                key={i}
                q={q}
                i={i}
                total={draft.questions.length}
                manualMarks={marks === 'manual'}
                marksNow={saved.questions[i]?.weight}
                onChange={(p) => patchQ(i, p)}
                onMove={(d) => moveQ(i, d)}
                onRemove={() => patch({ questions: draft.questions.filter((_, j) => j !== i) })}
                editable={editable}
              />
            ))}
            {editable && (
              <div className="row">
                <button type="button" className="btn" onClick={() => addQ('spoken')}>
                  <Plus size={15} /> <Mic size={15} /> Add a spoken question
                </button>
                <button type="button" className="btn" onClick={() => addQ('mcq')}>
                  <Plus size={15} /> <ListChecks size={15} /> Add a multiple-choice question
                </button>
              </div>
            )}

            {/* 3 */}
            {skills.length > 0 && (
              <>
                <div className="section-title">
                  <span className="step-num">3</span>
                  <h2>Skills and marks</h2>
                  <span className="muted small">out of 100</span>
                </div>
                <div className="card pad stack">
                  <div className="row between">
                    <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Give marks</span>
                    <div className="seg" role="radiogroup" aria-label="How marks are given">
                      {MARK_MODES.map(([k, label]) => (
                        <button key={k} type="button" role="radio" aria-checked={marks === k} className={marks === k ? 'on' : ''} onClick={() => changeMarks(k)}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="help">
                    {marks === 'equal' && 'Each scored question gets the same marks.'}
                    {marks === 'skill' && 'Type the marks for each skill; they are shared equally between its questions.'}
                    {marks === 'manual' && 'Type the marks on each question above.'} The lowest marks are optional: a candidate below them on a skill is never shown as a “Strong match”, and people decide.
                  </p>
                  <div className="table-wrap">
                    <table className="table skills-table">
                      <thead>
                        <tr>
                          <th>Skill</th>
                          <th className="right">Questions</th>
                          <th className="right">Marks</th>
                          <th className="right">Lowest marks for “Strong match”</th>
                        </tr>
                      </thead>
                      <tbody>
                        {skills.map((s) => (
                          <tr key={s.name}>
                            <td className="name">{s.name}</td>
                            <td className="right">{s.count}</td>
                            <td className="right">
                              {marks === 'skill' ? (
                                <input
                                  className="input sm"
                                  type="number"
                                  min={0}
                                  step="0.5"
                                  style={{ width: 90, textAlign: 'right' }}
                                  aria-label={`Marks for ${s.name}`}
                                  value={skillMarks[s.name] ?? ''}
                                  onChange={(e) => {
                                    setSkillMarks((m) => ({ ...m, [s.name]: e.target.value }));
                                    setDirty(true);
                                  }}
                                />
                              ) : (
                                <b>{s.marks}</b>
                              )}
                            </td>
                            <td className="right">
                              <input
                                className="input sm"
                                type="number"
                                min={0}
                                style={{ width: 90, textAlign: 'right' }}
                                aria-label={`Lowest marks for ${s.name}`}
                                placeholder="none"
                                value={draft.competency_minima[s.name] ?? ''}
                                onChange={(e) => patch({ competency_minima: { ...draft.competency_minima, [s.name]: e.target.value } })}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>Total</td>
                          <td className="right">{skills.reduce((n, s) => n + s.count, 0)}</td>
                          <td className="right" style={{ color: Math.abs(skillTotal - 100) > 0.01 ? 'var(--red)' : 'var(--green)' }}>
                            <b>{skillTotal}</b> of 100
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  {single.length > 0 && skills.length > 1 && (
                    <p className="help">Tip: two questions per skill give a fairer score. {single.join(', ')} {single.length === 1 ? 'has' : 'have'} one.</p>
                  )}
                </div>
              </>
            )}

            {/* 4 */}
            {set.status === 'draft' && (
              <>
                <div className="section-title">
                  <span className="step-num">{skills.length ? 4 : 3}</span>
                  <h2>Next: choose the candidates</h2>
                </div>
                <div className="card pad stack">
                  {problems.length ? (
                    <Notice tone="warn">
                      <b>Almost done. Please fix:</b>
                      <ul className="problems">
                        {problems.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    </Notice>
                  ) : (
                    <Notice tone="ok">
                      The questions are ready. {dirty ? 'Save them, then' : 'Next,'} choose the candidates for this role and send them the link. Sending locks the questions so every candidate gets the same ones.
                    </Notice>
                  )}
                  <More title="Scoring settings (most people leave these alone)">
                    <p className="help">
                      Each answer is rated 0–5 against the expected answer or the rating guide, and a person checks the ratings. A question's marks × (rating ÷ 5) is added up to a score out of 100. The labels below only sort the list; they never hire or reject anyone.
                    </p>
                    <div className="grid2">
                      <Field label="Below this score: “Weak match”">
                        <input className="input" type="number" value={draft.thresholds.low_match} onChange={(e) => patch({ thresholds: { ...draft.thresholds, low_match: e.target.value } })} />
                      </Field>
                      <Field label="From this score: “Strong match”">
                        <input className="input" type="number" value={draft.thresholds.priority} onChange={(e) => patch({ thresholds: { ...draft.thresholds, priority: e.target.value } })} />
                      </Field>
                    </div>
                    <div className="stack tight">
                      <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Final score across hiring rounds (must add up to 100)</span>
                      <div className="grid3">
                        <Field label="This AI interview"><input className="input" type="number" value={draft.stage_weights.ai} onChange={(e) => patch({ stage_weights: { ...draft.stage_weights, ai: e.target.value } })} /></Field>
                        <Field label="Founder interview"><input className="input" type="number" value={draft.stage_weights.founder} onChange={(e) => patch({ stage_weights: { ...draft.stage_weights, founder: e.target.value } })} /></Field>
                        <Field label="Practical task"><input className="input" type="number" value={draft.stage_weights.practical} onChange={(e) => patch({ stage_weights: { ...draft.stage_weights, practical: e.target.value } })} /></Field>
                      </div>
                    </div>
                  </More>
                  {editable && (
                    <div className="row between">
                      {set.interview_count === 0 ? (
                        <button type="button" className="btn ghost danger" onClick={remove} disabled={busy}>
                          <Trash2 size={15} /> Delete this role
                        </button>
                      ) : (
                        <span />
                      )}
                      <div className="row">
                        <button type="button" className="btn" onClick={() => setPreview(true)} disabled={!draft.questions.length}>
                          <Eye size={15} /> Preview
                        </button>
                        <button type="button" className="btn primary lg" onClick={saveAndSend} disabled={busy || !draft.questions.length}>
                          <Send size={16} /> Save and choose candidates
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </fieldset>
        </div>

        <PlanPanel
          set={set}
          draft={draft}
          saved={saved}
          skills={skills}
          problems={problems}
          dirty={dirty}
          editable={editable}
          busy={busy}
          onPreview={() => setPreview(true)}
          onSave={save}
          onSend={saveAndSend}
        />
      </div>

      {preview && <PreviewInterview form={saved} role={draft.job_role || set.title} onClose={() => setPreview(false)} />}
    </div>
  );
}

/** Rough interview length: reading + thinking + answering time per question, plus a few minutes to get set up. */
function estimateMinutes(form) {
  const sec = form.questions.reduce((s, q) => {
    const prep = q.type === 'mcq' ? 0 : q.prep_sec === '' || q.prep_sec == null ? Number(form.prep_sec) || 0 : Number(q.prep_sec) || 0;
    return s + 15 + prep + (Number(q.time_limit_sec) || 0);
  }, 0);
  return Math.max(5, Math.round(sec / 60) + 4);
}

/** The side panel: where the questions stand (draft → checked → published), the interview at a glance, and the checks. */
function PlanPanel({ set, draft, saved, skills, problems, dirty, editable, busy, onPreview, onSave, onSend }) {
  const qs = saved.questions;
  const setup = qs.filter((q) => !q.scored).length;
  const checked = set.status === 'draft' ? !problems.length : true;
  const stages = [
    { k: 'draft', label: 'Draft', sub: 'being written', done: set.status !== 'draft' || checked, now: set.status === 'draft' && !checked },
    { k: 'checked', label: 'Checked', sub: 'ready to send', done: set.status !== 'draft', now: set.status === 'draft' && checked },
    set.status === 'archived'
      ? { k: 'archived', label: 'Stopped', sub: 'not sent to anyone new', done: false, now: true }
      : { k: 'published', label: 'Published', sub: 'sent, locked', done: false, now: set.status === 'published' },
  ];
  const answers = [
    ['Video', Video, true],
    ['Voice', Mic, draft.allow_audio_only],
    ['Typing', Keyboard, draft.allow_text_mode],
  ].filter((x) => x[2]);
  const top = Math.max(1, ...skills.map((s) => s.marks));

  return (
    <aside className="plan" aria-label="Interview plan">
      <div className="plan-head">
        <span className="eyebrow">Interview plan</span>
        <b>{draft.job_role || 'New role'}</b>
        <span>Version {set.version}</span>
      </div>

      <ol className="life">
        {stages.map((s) => (
          <li key={s.k} className={s.done ? 'done' : s.now ? 'now' : ''}>
            <span className="d">{s.done ? <CheckCircle2 size={14} /> : s.k === 'published' ? <Lock size={12} /> : s.k === 'archived' ? <CircleStop size={13} /> : stages.indexOf(s) + 1}</span>
            <span>
              <b>{s.label}</b>
              <small>{s.sub}</small>
            </span>
          </li>
        ))}
      </ol>

      <div className="plan-facts">
        <div>
          <b>{qs.length}</b>
          <span>question{qs.length === 1 ? '' : 's'}{setup ? ` · ${setup} setup` : ''}</span>
        </div>
        <div>
          <b>~{estimateMinutes(saved)}</b>
          <span>minutes</span>
        </div>
        <div>
          <b>{skills.length}</b>
          <span>skill{skills.length === 1 ? '' : 's'} scored</span>
        </div>
      </div>
      <div className="plan-line">
        {answers.map(([label, Icon]) => (
          <span key={label}>
            <Icon size={13} /> {label}
          </span>
        ))}
        <span>· {draft.languages.map((l) => (LANG_LABEL[l] || l).split(' ')[0]).join(', ') || 'no language'}</span>
      </div>

      {skills.length > 0 && (
        <div className="plan-skills">
          {skills.map((s) => (
            <div key={s.name}>
              <span className="nm">{s.name}</span>
              <span className="bar">
                <span style={{ width: `${(s.marks / top) * 100}%` }} />
              </span>
              <span className="mk">{s.marks}</span>
            </div>
          ))}
        </div>
      )}

      {set.status === 'draft' && (
        <div className="plan-checks">
          <b>Checks</b>
          {problems.length ? (
            <ul>
              {problems.slice(0, 5).map((p) => (
                <li key={p}>
                  <AlertTriangle size={13} /> {p}
                </li>
              ))}
              {problems.length > 5 && <li className="more-n">and {problems.length - 5} more (see the bottom of the page)</li>}
            </ul>
          ) : (
            <p className="ok">
              <CheckCircle2 size={14} /> All checks pass
            </p>
          )}
        </div>
      )}

      <div className="plan-actions">
        <button type="button" className="btn block" onClick={onPreview} disabled={!qs.length}>
          <Eye size={15} /> Preview as the candidate
        </button>
        {editable && (
          <>
            <button type="button" className="btn block" onClick={onSave} disabled={busy || !dirty}>
              <Save size={15} /> {dirty ? 'Save draft' : 'Saved'}
            </button>
            <button type="button" className="btn primary block" onClick={onSend} disabled={busy || !qs.length || problems.length > 0}>
              <Send size={15} /> Save and choose candidates
            </button>
          </>
        )}
      </div>
      <p className="plan-note">Candidates never see marks, skills, expected answers or the rating guide. The AI suggests ratings; people make every decision.</p>
    </aside>
  );
}

/** What the candidate will see, question by question, in the candidate page's look. Nothing is recorded or sent. */
function PreviewInterview({ form, role, onClose }) {
  const [page, setPage] = useState(0);
  const qs = form.questions;
  const q = page > 0 ? qs[page - 1] : null;
  const lang = form.languages[0] || 'en-IN';
  const [reading, setReading] = useState(false);

  useEffect(() => () => stopSpeaking(), []);
  const go = (p) => {
    stopSpeaking();
    setReading(false);
    setPage(p);
  };
  const readAloud = async () => {
    setReading(true);
    await speak(q.prompt, lang);
    setReading(false);
  };
  const prep = q && q.type !== 'mcq' ? (q.prep_sec === '' || q.prep_sec == null ? Number(form.prep_sec) || 0 : Number(q.prep_sec) || 0) : 0;
  const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} seconds`);

  return (
    <Modal
      title="Preview: what the candidate sees"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {page === 0 ? 'Start page' : `Question ${page} of ${qs.length}`}
          </span>
          <button className="btn" onClick={() => go(page - 1)} disabled={page === 0}>
            <ChevronLeft size={15} /> Back
          </button>
          {page < qs.length ? (
            <button className="btn primary" onClick={() => go(page + 1)}>
              {page === 0 ? 'First question' : 'Next question'} <ChevronRight size={15} />
            </button>
          ) : (
            <button className="btn primary" onClick={onClose}>
              Close preview
            </button>
          )}
        </>
      }
    >
      <div className="cand cand-preview">
        {page === 0 ? (
          <div className="cand-card stack" style={{ gap: 14 }}>
            <span className="eyebrow">Video interview</span>
            <h1>{role || 'Role'}</h1>
            <p className="lead">
              {qs.length} question{qs.length === 1 ? '' : 's'} · about {estimateMinutes(form)} minutes · one at a time
            </p>
            {form.instructions?.trim() && (
              <div className="hr-note">
                <b>A note from the hiring team</b>
                {form.instructions}
              </div>
            )}
            <ol className="how">
              <li>
                <span className="n">1</span>
                <span>
                  <b>An AI interviewer asks</b>Each question is shown and read aloud. It is automated, not a person.
                </span>
              </li>
              <li>
                <span className="n">2</span>
                <span>
                  <b>You answer, then check</b>Answer in your own words, see what you recorded, then submit.
                </span>
              </li>
              <li>
                <span className="n">3</span>
                <span>
                  <b>People decide</b>The hiring team reviews your answers. The AI never makes the decision.
                </span>
              </li>
            </ol>
          </div>
        ) : (
          <div className="cand-card stack" style={{ gap: 14 }}>
            <div className="ai-who">
              <span className="av">
                <Bot size={16} />
              </span>
              <span>
                <b>AI interviewer</b> · automated, not a person
              </span>
              <span className="qn">
                Q {String(page).padStart(2, '0')} of {qs.length}
              </span>
            </div>
            <div className="q-progress">
              {qs.map((_, k) => (
                <span key={k} className={k + 1 < page ? 'done' : k + 1 === page ? 'now' : ''} />
              ))}
            </div>
            <div>
              <span className="q-label">{q.type === 'mcq' ? 'Choose one answer' : 'Spoken answer'}</span>
              <p className="question-text">{q.prompt || <span className="muted">(The question is empty.)</span>}</p>
            </div>
            <div className="q-tools">
              <button type="button" className="btn" onClick={readAloud} disabled={reading || !q.prompt}>
                <Volume2 size={14} /> {reading ? 'Reading…' : 'Hear it read aloud'}
              </button>
              <span className="pv-time">
                <Clock size={14} /> {fmt(Number(q.time_limit_sec))} to answer{prep ? ` · ${prep} seconds to think first` : ''}
              </span>
            </div>
            {q.type === 'mcq' ? (
              <div className="stack tight">
                {(q.options || []).map((o, k) => (
                  <div key={k} className="mcq-opt">
                    <span className="key">{String.fromCharCode(65 + k)}</span>
                    {o || <span className="muted">(empty choice)</span>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="live audio-only pv-rec">
                <span>
                  <Mic size={20} /> The candidate's camera and microphone record here, with live captions.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
      {q && (
        <div className="pv-admin">
          <b>Only you see this:</b>{' '}
          {q.scored ? (
            <>
              {q.competency} · {q.weight} marks · rated against {q.type === 'mcq' ? 'the right choice' : q.expected_answer?.trim() ? 'your expected answer' : 'your rating guide'}
            </>
          ) : (
            'a setup question: the answer is recorded for you but gives no marks'
          )}
        </div>
      )}
    </Modal>
  );
}

function QuestionEditor({ q, i, total, manualMarks, marksNow, onChange, onMove, onRemove, editable }) {
  const isMcq = q.type === 'mcq';
  const times = TIMES.some(([s]) => s === Number(q.time_limit_sec)) ? TIMES : [...TIMES, [Number(q.time_limit_sec), `${q.time_limit_sec} seconds`]];
  const switchType = (type) => {
    if (type === q.type) return;
    onChange(type === 'mcq' ? { type, options: ['', '', ''], correct_option: null, time_limit_sec: 60 } : { type, options: null, correct_option: null, time_limit_sec: 150 });
  };
  const guideUsed = GUIDE.some(([k]) => String(q.anchors[k] || '').trim());
  const oldLevels = OLD_LEVELS.filter((k) => String(q.anchors[k] || '').trim());
  return (
    <div className={`qedit ${q.scored ? '' : 'setup-q'}`}>
      <div className="qedit-head">
        <div className="qedit-num">{i + 1}</div>
        <div className="seg">
          <button type="button" className={!isMcq ? 'on' : ''} onClick={() => switchType('spoken')}>
            <Mic size={13} style={{ verticalAlign: -2 }} /> Spoken answer
          </button>
          <button type="button" className={isMcq ? 'on' : ''} onClick={() => switchType('mcq')}>
            <ListChecks size={13} style={{ verticalAlign: -2 }} /> Multiple choice
          </button>
        </div>
        {q.scored ? <Badge tone="blue">{q.competency?.trim() || 'General'}{marksNow ? ` · ${marksNow} marks` : ''}</Badge> : <Badge>Setup question · no marks</Badge>}
        <div className="spacer" />
        {editable && (
          <>
            <button type="button" className="btn ghost sm" disabled={i === 0} onClick={() => onMove(-1)} aria-label="Move up" title="Move up"><ArrowUp size={15} /></button>
            <button type="button" className="btn ghost sm" disabled={i === total - 1} onClick={() => onMove(1)} aria-label="Move down" title="Move down"><ArrowDown size={15} /></button>
            <button type="button" className="btn ghost sm" onClick={() => window.confirm('Remove this question?') && onRemove()} aria-label="Remove" title="Remove"><Trash2 size={15} /></button>
          </>
        )}
      </div>

      <Field label="Question" hint="shown and read aloud to the candidate, exactly as written">
        <textarea className="input" rows={2} value={q.prompt} onChange={(e) => onChange({ prompt: e.target.value })} placeholder={isMcq ? 'Write the question' : 'e.g. Tell us about a time you solved a problem for a customer.'} />
      </Field>

      <div className="row" style={{ alignItems: 'flex-end' }}>
        <Field label="Time to answer">
          <select className="input" style={{ width: 'auto' }} value={Number(q.time_limit_sec)} onChange={(e) => onChange({ time_limit_sec: Number(e.target.value) })}>
            {times.map(([s, label]) => (
              <option key={s} value={s}>{label}</option>
            ))}
          </select>
        </Field>
        {q.scored && (
          <Field label="Skill this checks" hint="optional">
            <input className="input" list="competencies" style={{ width: 200 }} value={q.competency} onChange={(e) => onChange({ competency: e.target.value })} placeholder="General" />
          </Field>
        )}
        {manualMarks && q.scored && (
          <Field label="Marks" hint="of 100">
            <input className="input" type="number" min={0} step="0.5" style={{ width: 100 }} value={q.weight} onChange={(e) => onChange({ weight: e.target.value })} />
          </Field>
        )}
        <label className="check small" style={{ paddingBottom: 9 }} title="Untick for setup questions such as notice period or expected salary: the answer is kept for you, but gives no marks.">
          <input type="checkbox" checked={q.scored} onChange={(e) => onChange({ scored: e.target.checked, weight: e.target.checked ? q.weight : 0 })} /> Counts toward the score
        </label>
      </div>
      {!q.scored && <p className="help" style={{ marginTop: -4 }}>A setup question, e.g. notice period or expected salary: the answer is kept for you to read, but it gives no marks.</p>}

      {isMcq ? (
        <div className="stack tight">
          <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Answer choices · click the circle next to the right one</span>
          {q.options.map((o, k) => (
            <div key={k} className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="radio" name={`correct-${i}`} checked={q.correct_option === k} onChange={() => onChange({ correct_option: k })} aria-label={`Choice ${k + 1} is the right answer`} style={{ width: 18, height: 18 }} />
              <input className="input" value={o} onChange={(e) => onChange({ options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} placeholder={`Choice ${k + 1}`} />
              {q.correct_option === k && <Badge tone="green">Right answer</Badge>}
              {editable && q.options.length > 2 && (
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => onChange({ options: q.options.filter((_, j) => j !== k), correct_option: q.correct_option === k ? null : q.correct_option > k ? q.correct_option - 1 : q.correct_option })}
                  aria-label="Remove choice"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
          {editable && q.options.length < 8 && (
            <div>
              <button type="button" className="btn sm" onClick={() => onChange({ options: [...q.options, ''] })}><Plus size={14} /> Add a choice</button>
            </div>
          )}
        </div>
      ) : !q.scored ? null : (
        <div className="rate-box">
          <Field label="Expected answer" hint="what a good answer should say; never shown to the candidate">
            <textarea
              className="input"
              rows={3}
              value={q.expected_answer}
              onChange={(e) => onChange({ expected_answer: e.target.value })}
              placeholder="e.g. Listens to the customer calmly, says sorry, finds the problem, fixes it or tells the manager, and follows up the next day."
            />
          </Field>
          <More title="Rating guide: what a weak, competent and strong answer sounds like (optional)" open={guideUsed || oldLevels.length > 0}>
            <div className="guide">
              {GUIDE.map(([k, label, ph]) => (
                <div key={k} className="guide-row">
                  <span className={`lv lv${k}`}>{k}</span>
                  <span className="gl">{label}</span>
                  <input className="input sm" value={q.anchors[k] || ''} onChange={(e) => onChange({ anchors: { ...q.anchors, [k]: e.target.value } })} placeholder={ph} />
                </div>
              ))}
              {oldLevels.map((k) => (
                <div key={k} className="guide-row">
                  <span className="lv">{k}</span>
                  <span className="gl">Level {k}</span>
                  <input className="input sm" value={q.anchors[k] || ''} onChange={(e) => onChange({ anchors: { ...q.anchors, [k]: e.target.value } })} />
                </div>
              ))}
            </div>
            <p className="help">2 and 4 sit between these. 0 means the candidate answered but said nothing relevant. A recording that failed or can't be understood is marked “could not rate”, never 0.</p>
          </More>
        </div>
      )}

      <More>
        {!isMcq && (
          <div className="grid2">
            <Field label="Thinking time" hint="seconds; empty = the role's default">
              <input className="input" type="number" min={0} max={120} value={q.prep_sec} onChange={(e) => onChange({ prep_sec: e.target.value })} />
            </Field>
            <Field label="If the candidate asks “what do you mean?”" hint="optional; a neutral rewording that doesn't give the answer away">
              <input className="input" value={q.clarifications[0] || ''} onChange={(e) => onChange({ clarifications: e.target.value ? [e.target.value] : [] })} placeholder="e.g. Could you explain what you personally did?" />
            </Field>
          </div>
        )}
        <label className="check small"><input type="checkbox" checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} /> Must be rated before the check is finished</label>
        {!isMcq && (
          <Field label="Notes for whoever rates it" hint="optional; never shown to candidates">
            <textarea className="input" rows={2} value={q.guidance} onChange={(e) => onChange({ guidance: e.target.value })} />
          </Field>
        )}
      </More>
    </div>
  );
}

/** The server's checks before a role can be sent (scoringEngine.validateForPublish), run live on the form. */
function checkPlan(form) {
  const problems = [];
  const qs = form.questions;
  if (!qs.length) problems.push('Add at least one question.');
  const scored = qs.filter((q) => q.scored);
  const sum = scored.reduce((s, q) => s + (Number(q.weight) || 0), 0);
  if (scored.length && Math.abs(sum - 100) > 0.01) problems.push(`The marks add up to ${+sum.toFixed(2)}; they must add up to 100.`);
  qs.forEach((q, i) => {
    const label = `Question ${i + 1}`;
    if (!String(q.prompt || '').trim()) problems.push(`${label}: write the question.`);
    const t = Number(q.time_limit_sec);
    if (!(t >= 15 && t <= 1200)) problems.push(`${label}: the time to answer must be between 15 seconds and 20 minutes.`);
    if (q.type === 'mcq') {
      const opts = q.options || [];
      if (opts.length < 2 || opts.some((o) => !String(o).trim())) problems.push(`${label}: fill in at least two answer choices (remove empty ones).`);
      if (!Number.isInteger(q.correct_option) || q.correct_option < 0 || q.correct_option >= opts.length) problems.push(`${label}: mark the correct choice (click the circle next to it).`);
    }
    if (q.scored) {
      if (!(Number(q.weight) > 0)) problems.push(`${label}: give it some marks, or untick “Counts toward the score”.`);
      if (q.type === 'spoken' && !String(q.expected_answer || '').trim() && ['5', '3', '1'].some((k) => !String(q.anchors?.[k] || '').trim())) {
        problems.push(`${label}: write the expected answer, so the answers can be rated.`);
      }
    }
  });
  for (const [name, min] of Object.entries(form.competency_minima || {})) {
    const weight = scored.filter((q) => q.competency === name).reduce((s, q) => s + Number(q.weight || 0), 0);
    if (Number(min) > weight + 0.01) problems.push(`The lowest marks for "${name}" (${min}) are more than its questions give (${round2(weight)}).`);
  }
  const lo = Number(form.thresholds?.low_match);
  const hi = Number(form.thresholds?.priority);
  if (!(lo >= 0 && hi <= 100 && lo <= hi)) problems.push('Scoring settings: the “Weak match” score must be below the “Strong match” score, both between 0 and 100.');
  const sw = Object.values(form.stage_weights || {}).reduce((s, v) => s + Number(v || 0), 0);
  if (Math.abs(sw - 100) > 0.01) problems.push(`Scoring settings: the hiring rounds add up to ${sw}; they must add up to 100.`);
  return problems;
}

function toForm(set) {
  return {
    title: set.title || '',
    job_role: set.job_role || '',
    brand: set.brand || '',
    job_opening_id: set.job_opening_id || null,
    description: set.description || '',
    instructions: set.instructions || '',
    languages: set.languages || ['en-IN'],
    allow_audio_only: set.allow_audio_only,
    allow_text_mode: set.allow_text_mode,
    end_on_tab_switch: set.end_on_tab_switch !== false,
    face_tracking: set.face_tracking !== false,
    answer_redos: set.answer_redos ?? 1,
    prep_sec: set.prep_sec ?? 15,
    thresholds: { ...set.thresholds },
    competency_minima: { ...set.competency_minima },
    stage_weights: { ...set.stage_weights },
    questions: set.questions.map((q) => ({
      ...blankQuestion(q.type),
      ...q,
      weight: q.weight ?? '',
      prep_sec: q.prep_sec ?? '',
      guidance: q.guidance || '',
      competency: q.competency || '',
      options: q.type === 'mcq' ? q.options || ['', ''] : null,
      anchors: q.anchors || {},
      expected_answer: q.expected_answer || '',
      clarifications: q.clarifications || [],
    })),
  };
}

/** The form as the server wants it: marks worked out for the chosen way, and "General" as the skill when none is given. */
function fromForm(d, mode, skillMarks) {
  const questions = d.questions.map((q) => ({ ...q, competency: skillOf(q), weight: q.scored ? q.weight : 0, correct_option: q.type === 'mcq' ? q.correct_option : null }));
  const scoredIdx = questions.map((q, i) => (q.scored ? i : -1)).filter((i) => i >= 0);
  if (mode === 'equal') {
    split(100, scoredIdx.length).forEach((w, k) => (questions[scoredIdx[k]].weight = w));
  } else if (mode === 'skill') {
    const groups = {};
    for (const i of scoredIdx) (groups[questions[i].competency] ||= []).push(i);
    for (const [name, idx] of Object.entries(groups)) split(Number(skillMarks[name]) || 0, idx.length).forEach((w, k) => (questions[idx[k]].weight = w));
  }
  const names = new Set(questions.filter((q) => q.scored).map((q) => q.competency));
  return {
    ...d,
    competency_minima: Object.fromEntries(Object.entries(d.competency_minima).filter(([k, v]) => names.has(k) && v !== '' && v != null)),
    questions,
  };
}
