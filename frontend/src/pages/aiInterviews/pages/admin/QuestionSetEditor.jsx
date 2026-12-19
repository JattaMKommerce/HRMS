import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, CircleStop, ListChecks, Mic, Pencil, Plus, Save, Send, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import hrmsApi from '../../../../services/api';
import { useAuth } from '../../lib/auth';
import { LANG_LABEL, fmtDateTime } from '../../lib/format';
import { Badge, Field, Loading, More, Notice, useAction, useToast } from '../../components/ui';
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

/** Marks are "all equal" when every scored question has the same weight (or none set yet). */
const equalMarks = (questions) => {
  const w = questions.filter((q) => q.scored).map((q) => Number(q.weight) || 0);
  return !w.length || w.every((x) => x === 0) || Math.max(...w) - Math.min(...w) <= 0.02;
};

/**
 * The questions of one role. Shown on the role's page (embedded, with onNext going to "choose candidates")
 * or on its own at /question-sets/:id.
 */
export default function QuestionSetEditor({ id: idProp, embedded = false, onNext, onSetChange }) {
  const params = useParams();
  const id = idProp ?? params.id;
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const [set, setSet] = useState(null);
  const [draft, setDraft] = useState(null);
  const [autoMarks, setAutoMarks] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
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
    setAutoMarks(equalMarks(s.questions));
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

  const weightSum = useMemo(() => (draft?.questions || []).filter((q) => q.scored).reduce((s, q) => s + (Number(q.weight) || 0), 0), [draft]);
  const competencies = useMemo(() => [...new Set((draft?.questions || []).map((q) => q.competency?.trim()).filter(Boolean))], [draft]);

  const saveNow = async () => {
    const r = await api(`/admin/question-sets/${id}`, { method: 'PUT', body: fromForm(draft, autoMarks) });
    setSet(r.set);
    onSetChange?.(r.set);
    setDirty(false);
    return r.set;
  };
  const save = () => run(saveNow, 'Saved');

  const saveAndSend = () =>
    run(async () => {
      const saved = dirty ? await saveNow() : set;
      if (saved.problems.length) throw new Error('A few things still need fixing: see the list above the buttons.');
      if (onNext) onNext(saved);
      else nav(`${B}/roles/${saved.id}?step=candidates`);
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

  return (
    <div className="stack" style={{ maxWidth: 940, gap: 16 }}>
      {!embedded && (
        <Link to={`${B}/roles`} className="small">
          <ArrowLeft size={14} style={{ verticalAlign: -2 }} /> Roles
        </Link>
      )}
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          {!embedded && (
            <div className="row">
              <h1>{set.job_role || set.title}</h1>
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
          )}
          <p>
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
        </div>
        {editable && (
          <button className="btn" onClick={save} disabled={busy || !dirty}>
            <Save size={15} /> {dirty ? 'Save draft' : 'Saved'}
          </button>
        )}
      </div>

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
        {/* Step 1 */}
        <div className="section-title">
          {!embedded && <span className="step-num">1</span>}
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
          <More title="More settings (languages, answer types, thinking time, leaving the page)">
            <label className="check small">
              <input type="checkbox" checked={draft.end_on_tab_switch} onChange={(e) => patch({ end_on_tab_switch: e.target.checked })} /> End the interview if the candidate opens another tab or app (told to them in the terms)
            </label>
            <label className="check small">
              <input type="checkbox" checked={draft.face_tracking} onChange={(e) => patch({ face_tracking: e.target.checked })} /> Face and eye tracking (camera required, so candidates answer on video; told to them in the terms)
            </label>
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

        {/* Step 2 */}
        <div className="section-title">
          {!embedded && <span className="step-num">2</span>}
          <h2>Questions</h2>
          <span className="muted small">{draft.questions.length} so far</span>
        </div>
        {draft.questions.length > 0 && (
          <div className="card pad row" style={{ gap: 14 }}>
            <span className="small" style={{ fontWeight: 600 }}>Marks:</span>
            <label className="check small">
              <input type="radio" checked={autoMarks} onChange={() => { setAutoMarks(true); setDirty(true); }} /> Every question counts the same
            </label>
            <label className="check small">
              <input type="radio" checked={!autoMarks} onChange={() => { setAutoMarks(false); setDirty(true); }} /> I'll give marks myself
            </label>
            {!autoMarks && (
              <span className="small" style={{ color: Math.abs(weightSum - 100) > 0.01 ? 'var(--red)' : 'var(--green)', fontWeight: 600 }}>
                {+weightSum.toFixed(2)} of 100 marks given
              </span>
            )}
          </div>
        )}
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
            autoMarks={autoMarks}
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

        {/* Step 3 */}
        {set.status === 'draft' && (
          <>
            <div className="section-title">
              {!embedded && <span className="step-num">3</span>}
              <h2>Next: choose the candidates</h2>
            </div>
            <div className="card pad stack">
              {dirty ? (
                <p className="help">You have changes that are not saved yet.</p>
              ) : set.problems.length ? (
                <Notice tone="warn">
                  <b>Almost done. Please fix:</b>
                  <ul className="problems">
                    {set.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </Notice>
              ) : (
                <Notice tone="ok">The questions are ready. Next, choose the candidates for this role and send them the link.</Notice>
              )}
              <More title="Scoring settings (most people leave these alone)">
                <p className="help">Each answer is rated 0–5 against the expected answer. A question's marks × (rating ÷ 5) is added up to a score out of 100.</p>
                <div className="grid2">
                  <Field label="Below this score: “Weak match”">
                    <input className="input" type="number" value={draft.thresholds.low_match} onChange={(e) => patch({ thresholds: { ...draft.thresholds, low_match: e.target.value } })} />
                  </Field>
                  <Field label="From this score: “Strong match”">
                    <input className="input" type="number" value={draft.thresholds.priority} onChange={(e) => patch({ thresholds: { ...draft.thresholds, priority: e.target.value } })} />
                  </Field>
                </div>
                {competencies.length > 0 && (
                  <div className="stack tight">
                    <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Lowest marks needed per skill for “Strong match” (optional)</span>
                    <div className="grid3">
                      {competencies.map((c) => (
                        <Field key={c} label={c}>
                          <input className="input" type="number" value={draft.competency_minima[c] ?? ''} onChange={(e) => patch({ competency_minima: { ...draft.competency_minima, [c]: e.target.value } })} />
                        </Field>
                      ))}
                    </div>
                  </div>
                )}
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
                    <button type="button" className="btn" onClick={save} disabled={busy || !dirty}>
                      <Save size={15} /> Save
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
  );
}

function QuestionEditor({ q, i, total, autoMarks, onChange, onMove, onRemove, editable }) {
  const isMcq = q.type === 'mcq';
  const times = TIMES.some(([s]) => s === Number(q.time_limit_sec)) ? TIMES : [...TIMES, [Number(q.time_limit_sec), `${q.time_limit_sec} seconds`]];
  const switchType = (type) => {
    if (type === q.type) return;
    onChange(type === 'mcq' ? { type, options: ['', '', ''], correct_option: null, time_limit_sec: 60 } : { type, options: null, correct_option: null, time_limit_sec: 150 });
  };
  return (
    <div className="qedit">
      <div className="qedit-head">
        <div className="step-num" style={{ width: 28, height: 28, fontSize: 13, background: 'var(--grey-soft)', color: 'var(--ink-2)' }}>{i + 1}</div>
        <div className="seg">
          <button type="button" className={!isMcq ? 'on' : ''} onClick={() => switchType('spoken')}>
            <Mic size={13} style={{ verticalAlign: -2 }} /> Spoken answer
          </button>
          <button type="button" className={isMcq ? 'on' : ''} onClick={() => switchType('mcq')}>
            <ListChecks size={13} style={{ verticalAlign: -2 }} /> Multiple choice
          </button>
        </div>
        {!q.scored && <Badge>No marks</Badge>}
        <div className="spacer" />
        {editable && (
          <>
            <button type="button" className="btn ghost sm" disabled={i === 0} onClick={() => onMove(-1)} aria-label="Move up" title="Move up"><ArrowUp size={15} /></button>
            <button type="button" className="btn ghost sm" disabled={i === total - 1} onClick={() => onMove(1)} aria-label="Move down" title="Move down"><ArrowDown size={15} /></button>
            <button type="button" className="btn ghost sm" onClick={() => window.confirm('Remove this question?') && onRemove()} aria-label="Remove" title="Remove"><Trash2 size={15} /></button>
          </>
        )}
      </div>

      <Field label="Question" hint="shown and read aloud to the candidate">
        <textarea className="input" rows={2} value={q.prompt} onChange={(e) => onChange({ prompt: e.target.value })} placeholder={isMcq ? 'Write the question' : 'e.g. Tell us about a time you solved a problem for a customer.'} />
      </Field>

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
      ) : (
        <Field label="Expected answer" hint="what a good answer should say; never shown to the candidate">
          <textarea
            className="input"
            rows={3}
            value={q.expected_answer}
            onChange={(e) => onChange({ expected_answer: e.target.value })}
            placeholder="e.g. Listens to the customer calmly, says sorry, finds the problem, fixes it or tells the manager, and follows up the next day."
          />
        </Field>
      )}

      <div className="row">
        <Field label="Time to answer">
          <select className="input" style={{ width: 'auto' }} value={Number(q.time_limit_sec)} onChange={(e) => onChange({ time_limit_sec: Number(e.target.value) })}>
            {times.map(([s, label]) => (
              <option key={s} value={s}>{label}</option>
            ))}
          </select>
        </Field>
        {!autoMarks && q.scored && (
          <Field label="Marks" hint="out of 100 for all questions">
            <input className="input" type="number" min={0} step="0.5" style={{ width: 110 }} value={q.weight} onChange={(e) => onChange({ weight: e.target.value })} />
          </Field>
        )}
      </div>

      <More>
        <div className="grid2">
          <Field label="Skill this checks" hint="optional; groups the score, e.g. Communication">
            <input className="input" list="competencies" value={q.competency} onChange={(e) => onChange({ competency: e.target.value })} placeholder="General" />
          </Field>
          {!isMcq && (
            <Field label="Thinking time" hint="seconds; empty = the set's default">
              <input className="input" type="number" min={0} max={120} value={q.prep_sec} onChange={(e) => onChange({ prep_sec: e.target.value })} />
            </Field>
          )}
        </div>
        <div className="row">
          <label className="check small"><input type="checkbox" checked={q.scored} onChange={(e) => onChange({ scored: e.target.checked, weight: e.target.checked ? q.weight : 0 })} /> Gives marks</label>
          <label className="check small"><input type="checkbox" checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} /> Must be rated before the check is finished</label>
        </div>
        {!isMcq && (
          <>
            <span className="help">Optional: instead of (or as well as) the expected answer, describe each level.</span>
            <div className="anchors" style={{ gridTemplateColumns: '130px 1fr' }}>
              {[
                ['5', 'Great answer'],
                ['4', 'Good answer'],
                ['3', 'OK answer'],
                ['2', 'Poor answer'],
                ['1', 'Weak answer'],
                ['0', 'No real answer'],
              ].map(([k, label]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <span className="small" style={{ fontWeight: 600 }}>{label}</span>
                  <input className="input sm" value={q.anchors[k] || ''} onChange={(e) => onChange({ anchors: { ...q.anchors, [k]: e.target.value } })} placeholder="optional" />
                </div>
              ))}
            </div>
            <Field label="Notes for whoever rates it" hint="optional; never shown to candidates">
              <textarea className="input" rows={2} value={q.guidance} onChange={(e) => onChange({ guidance: e.target.value })} />
            </Field>
            <Field label="If the candidate asks “what do you mean?”" hint="optional; the same question in other words, without giving the answer away">
              <input className="input" value={q.clarifications[0] || ''} onChange={(e) => onChange({ clarifications: e.target.value ? [e.target.value] : [] })} />
            </Field>
          </>
        )}
      </More>
    </div>
  );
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

/** The form as the server wants it: equal marks when chosen, and "General" as the skill when none is given. */
function fromForm(d, autoMarks) {
  const scored = d.questions.filter((q) => q.scored);
  const each = scored.length ? Math.floor((100 / scored.length) * 100) / 100 : 0;
  const last = scored.length ? Math.round((100 - each * (scored.length - 1)) * 100) / 100 : 0;
  let seen = 0;
  const questions = d.questions.map((q) => {
    let weight = q.scored ? q.weight : 0;
    if (q.scored && autoMarks) {
      seen += 1;
      weight = seen === scored.length ? last : each;
    }
    return {
      ...q,
      competency: q.competency.trim() || 'General',
      weight,
      correct_option: q.type === 'mcq' ? q.correct_option : null,
    };
  });
  const names = new Set(questions.filter((q) => q.scored).map((q) => q.competency));
  return {
    ...d,
    competency_minima: Object.fromEntries(Object.entries(d.competency_minima).filter(([k, v]) => names.has(k) && v !== '' && v != null)),
    questions,
  };
}
