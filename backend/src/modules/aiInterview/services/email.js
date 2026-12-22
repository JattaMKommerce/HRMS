/**
 * Candidate emails for AI interviews, sent through the HRMS's own mail account and drawn in the HRMS's
 * email design (services/email/layout.js), so they look like every other candidate email the company sends.
 */
const emailService = require('../../../services/emailService');
const { renderEmail } = require('../../../services/email/layout');
const { config } = require('../config');

const isConfigured = () => !!emailService.getTransporter();

function fmtDate(d) {
  return new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const firstNameOf = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

const brandFor = (organizationId) => emailService.brandFor(organizationId || null, { team: 'Hiring Team' });

/** The invitation email: { subject, text, html }. */
async function inviteEmail({ organizationId, candidateName, role, link, expiresAt, questionCount, minutes }) {
  const brand = await brandFor(organizationId);
  const roleText = role || 'the role you applied for';
  const subject = `Your online interview for ${roleText} at ${brand.company}`;
  const deadline = fmtDate(expiresAt);
  const mail = renderEmail({
    event: 'recruit_interview',
    audience: 'candidate',
    brand,
    title: subject,
    poster: { headline: 'Your online interview is ready', sub: `${roleText} · ${brand.company}` },
    preheader: `Take it any time before ${deadline} (India time).`,
    greeting: `Hi ${firstNameOf(candidateName)},`,
    paragraphs: [
      `Thank you for applying for ${roleText}. The next step is a short online interview that you can take at any time before ${deadline} (India time).`,
    ],
    details: {
      title: 'About the interview',
      rows: [
        ['Questions', String(questionCount)],
        ['Time', `About ${minutes} minutes`],
        ['Take it before', `${deadline} (India time)`],
      ],
    },
    steps: {
      title: 'You will need',
      items: [
        'A laptop or desktop with Google Chrome or Microsoft Edge',
        'A working camera and microphone',
        'A quiet, well-lit place',
        'A stable internet connection',
      ],
    },
    cta: { label: 'Start my interview', url: link },
    ctaNote: `If the button does not work, copy this address into Chrome or Edge: ${link}`,
    note: {
      tone: 'info',
      text: 'Your video, audio and answers are recorded and reviewed by our hiring team. You can take the interview once, so please start when you are ready. This link is personal to you; please do not share it.',
    },
    banner: false,
  });
  return { subject, text: mail.text, html: mail.html };
}

async function otpEmail({ organizationId, candidateName, code, minutes }) {
  const brand = await brandFor(organizationId);
  const subject = `${code} is your interview verification code`;
  const mail = renderEmail({
    event: 'recruit_interview',
    audience: 'candidate',
    brand,
    title: subject,
    poster: { headline: 'Your verification code', sub: `Online interview · ${brand.company}` },
    greeting: `Hi ${firstNameOf(candidateName)},`,
    paragraphs: [`Your code to start your ${brand.company} online interview is below.`],
    details: { title: 'Verification code', rows: [['Code', code], ['Works for', `${minutes} minutes`]] },
    note: { tone: 'info', text: 'If you did not ask for this code, you can ignore this email.' },
    banner: false,
  });
  return { subject, text: mail.text, html: mail.html };
}

async function sendMail({ organizationId, to, subject, text, html }) {
  const t = emailService.getTransporter();
  if (!t) {
    const err = new Error('Email is not set up on the server');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }
  const brand = await brandFor(organizationId);
  const from = emailService.candidateFromAddress(`${brand.company} Hiring`);
  const info = await t.sendMail({ from, to, subject, text, html, replyTo: config.hrContactEmail || undefined });
  return { messageId: info.messageId, response: info.response };
}

/** Plain-text invite for WhatsApp/SMS, sent by HR from their own phone via a wa.me link. */
async function inviteText({ organizationId, candidateName, role, link, expiresAt }) {
  const brand = await brandFor(organizationId);
  return `Hi ${firstNameOf(candidateName)}, thank you for applying for ${role || 'the role'} at ${brand.company}. Please take your short online interview before ${fmtDate(expiresAt)} (India time), on a laptop or phone with Chrome or Edge: ${link}  This link is personal to you.`;
}

/** The rows shown for the next round: only the details HR filled in. */
function nextRoundRows(next) {
  return [
    ['Next round', next.round],
    ['When', next.when],
    ['Where / how', next.where],
  ].filter(([, v]) => String(v || '').trim());
}

/** "You are through to the next round": { subject, text, html }. */
async function nextRoundEmail({ organizationId, candidateName, role, next }) {
  const brand = await brandFor(organizationId);
  const roleText = role || 'the role you applied for';
  const round = String(next?.round || '').trim() || 'the next round';
  const subject = `Good news: you are through to ${round.toLowerCase().startsWith('the ') ? round : `the ${round}`} for ${roleText} at ${brand.company}`;
  const rows = nextRoundRows(next || {});
  const mail = renderEmail({
    event: 'recruit_screening',
    audience: 'candidate',
    brand,
    title: subject,
    poster: { headline: 'You’re through to the next round!', sub: `${roleText} · ${brand.company}` },
    preheader: `Thank you for your online interview. Here is what happens next.`,
    greeting: `Hi ${firstNameOf(candidateName)},`,
    paragraphs: [
      `Thank you for taking the online interview for ${roleText}. Our hiring team has reviewed your answers, and we are happy to tell you that you are through to ${round.toLowerCase().startsWith('the ') ? round : `the ${round}`}.`,
      ...(String(next?.note || '').trim() ? [String(next.note).trim()] : []),
    ],
    details: rows.length ? { title: 'Your next round', rows } : undefined,
    note: {
      tone: 'info',
      text: rows.some(([k]) => k === 'When')
        ? 'Please reply to this email to confirm, or if you need another time.'
        : 'We will contact you soon with the date and time. You can reply to this email if you have any questions.',
    },
  });
  return { subject, text: mail.text, html: mail.html };
}

/** The same news as plain text, for HR to send from their own WhatsApp. */
async function nextRoundText({ organizationId, candidateName, role, next }) {
  const brand = await brandFor(organizationId);
  const round = String(next?.round || '').trim() || 'the next round';
  const parts = [`Hi ${firstNameOf(candidateName)}, good news from ${brand.company}! You are through to ${round.toLowerCase().startsWith('the ') ? round : `the ${round}`} for ${role || 'the role you applied for'}.`];
  for (const [label, value] of nextRoundRows(next || {}).slice(1)) parts.push(`${label}: ${String(value).trim()}.`);
  if (String(next?.note || '').trim()) parts.push(String(next.note).trim());
  return parts.join(' ');
}

const companyName = async (organizationId) => (await brandFor(organizationId)).company;
const mailStatus = (opts) => emailService.mailStatus(opts);

module.exports = { isConfigured, inviteEmail, otpEmail, inviteText, nextRoundEmail, nextRoundText, sendMail, companyName, mailStatus };
