/**
 * Email themes: what the top of each email looks like for the event that happened.
 *
 * Every email shares one layout (layout.js); the theme picks the colour family, the hero
 * illustration (a PNG in /email/hero/<key>.png, made by scripts/build-email-assets.js),
 * the headline and the closing banner. An approval celebrates, a declined request stays calm
 * and kind, a farewell says thank you.
 */

const BRAND_BLUE = '#0A8FF5';

/**
 * Colour families. accent: buttons, kicker, rules (white text on it passes contrast).
 * tint/grad: hero background. soft: icon chips and banner. line: tile borders.
 * blob: the two colours of the illustration's background shape.
 */
const FAMILIES = {
  brand:  { accent: '#0B6FCF', ink: '#0B1736', tint: '#EEF5FF', grad: 'linear-gradient(135deg,#F4F8FF 0%,#E6F0FF 55%,#EEF0FF 100%)', soft: '#EAF2FE', line: '#DCE6F5', blob: ['#CFE3FF', '#E4DCFF'], confetti: ['#0A8FF5', '#7C6CF2', '#F5B544', '#34C38F'] },
  violet: { accent: '#5B45B0', ink: '#1E1640', tint: '#F4F1FF', grad: 'linear-gradient(135deg,#FAF8FF 0%,#EEE9FF 55%,#F7EEFF 100%)', soft: '#EFEBFD', line: '#E3DDF6', blob: ['#DDD3FF', '#F6D9F0'], confetti: ['#7C5CE6', '#EC6FB0', '#F5B544', '#0A8FF5'] },
  green:  { accent: '#0B7A55', ink: '#0C2A20', tint: '#EDFAF3', grad: 'linear-gradient(135deg,#F5FDF9 0%,#E3F7EC 55%,#E8F6FB 100%)', soft: '#E3F5EC', line: '#D3EBDF', blob: ['#C9EEDB', '#D4ECFA'], confetti: ['#22B07D', '#0A8FF5', '#F5B544', '#7C6CF2'] },
  amber:  { accent: '#A2520A', ink: '#2B1A06', tint: '#FFF7E8', grad: 'linear-gradient(135deg,#FFFCF5 0%,#FFF2D9 60%,#FFF6EA 100%)', soft: '#FDF0D9', line: '#F2E3C6', blob: ['#FFE3B0', '#FFEFD6'], confetti: ['#F5A524', '#F97316', '#0A8FF5', '#22B07D'] },
  slate:  { accent: '#3F4C63', ink: '#101828', tint: '#F2F5F9', grad: 'linear-gradient(135deg,#FAFBFD 0%,#EEF2F7 60%,#F3F4F8 100%)', soft: '#EBEFF5', line: '#DFE5EE', blob: ['#DCE3EE', '#E8E6F1'], confetti: ['#94A3B8', '#A5B4FC', '#CBD5E1', '#93C5FD'] },
  rose:   { accent: '#B4402A', ink: '#2E120B', tint: '#FFF2EC', grad: 'linear-gradient(135deg,#FFF9F6 0%,#FFEBDF 55%,#FFEFF3 100%)', soft: '#FCEAE1', line: '#F3DDD2', blob: ['#FFD5C2', '#FFD8E4'], confetti: ['#F97316', '#EC4899', '#F5B544', '#7C6CF2'] },
  teal:   { accent: '#0B6F6A', ink: '#0B2524', tint: '#ECF9F7', grad: 'linear-gradient(135deg,#F5FCFB 0%,#E0F4F1 55%,#E8F3FB 100%)', soft: '#E1F3F0', line: '#D2E9E5', blob: ['#C7ECE6', '#D6E8FA'], confetti: ['#14B8A6', '#0A8FF5', '#F5B544', '#7C6CF2'] }
};

/** t(family, art icon, kicker, headline, emoji, banner [icon, title, text], celebrate?) */
function t(family, art, kicker, headline, emoji, banner, celebrate = false) {
  return { family, ...FAMILIES[family], art, kicker, headline, emoji, celebrate, banner: banner && { icon: banner[0], title: banner[1], text: banner[2] } };
}

const THEMES = {
  // Joining and growing
  welcome: t('violet', 'party-popper', 'Welcome aboard', 'You’re Part of the Team!', '🎉', ['rocket', 'A new journey begins!', 'We’re looking forward to achieving great things together.'], true),
  probation_confirmed: t('violet', 'badge-check', 'Confirmation', 'Congratulations, You’re Confirmed!', '🏅', ['sparkles', 'Onwards and upwards', 'Thank you for everything you have brought to the team so far.'], true),
  probation_extended: t('amber', 'hourglass', 'Probation update', 'Your Probation Has Been Extended', '⏳', ['handshake', 'We’re in this together', 'Your manager and HR will support you with regular feedback.']),
  anniversary: t('violet', 'trophy', 'Work anniversary', 'Happy Work Anniversary!', '🏆', ['cake', 'Here’s to many more', 'Thank you for your dedication, ideas and energy.'], true),

  // Leaving
  exit_started: t('rose', 'door-open', 'Exit process', 'Your Exit Process Has Started', '🤝', ['handshake', 'A smooth handover', 'HR will guide you through each step, one at a time.']),
  farewell: t('rose', 'hand-heart', 'Farewell', 'Thank You for Everything!', '👋', ['sprout', 'Wishing you the very best', 'It has been a pleasure working with you. Our doors stay open.'], true),

  // Leave
  leave_approved: t('green', 'tree-palm', 'Leave approved', 'Approved! Enjoy Your Time Off', '🌴', ['sun', 'Rest well, recharge', 'Your work is covered. Enjoy the break.'], true),
  leave_rejected: t('slate', 'calendar-x', 'Leave request', 'An Update on Your Leave Request', '🗓️', ['heart-handshake', 'We’re here to help', 'Talk to your manager or HR to plan dates that work.']),
  leave_balance: t('brand', 'calculator', 'Leave balance', 'Your Leave Balance Was Updated', '🧮', ['calendar-days', 'Plan ahead', 'You can see your up-to-date balance any time in the app.']),

  // Attendance
  attendance_updated: t('brand', 'calendar-clock', 'Attendance', 'Your Attendance Was Updated', '🕘', ['clipboard-check', 'All records up to date', 'Let HR know if anything does not look right.']),
  attendance_ok: t('teal', 'calendar-check', 'Attendance correction', 'Correction Approved', '✅', ['clipboard-check', 'All sorted', 'Your attendance record has been corrected.'], true),
  attendance_rejected: t('slate', 'clipboard-check', 'Attendance correction', 'About Your Attendance Correction', '📋', ['heart-handshake', 'Happy to take another look', 'Reply to this email or speak to HR if something was missed.']),
  attendance_late: t('amber', 'clock-alert', 'Attendance', 'You Were Marked Late Today', '⏰', ['coffee', 'It happens', 'If this is wrong, request a correction from the app.']),

  // Pay
  payslip: t('green', 'wallet', 'Payroll', 'Your Payslip Is Ready!', '💰', ['banknote', 'Thank you for your hard work', 'Review your payslip and tell HR if anything looks off.'], true),
  salary_update: t('brand', 'trending-up', 'Payroll', 'Your Salary Details Were Updated', '📈', ['shield-check', 'Kept private and secure', 'Only you and HR can see your salary details.']),

  // Documents, assets, expenses
  documents_pending: t('amber', 'file-warning', 'Documents', 'A Few Documents Are Pending', '📄', ['file-check', 'Almost there', 'Upload them from My Documents in the app.']),
  document_verified: t('green', 'file-check', 'Documents', 'Your Documents Are Verified', '✅', ['shield-check', 'Your file is complete', 'Thank you for sending everything we needed.'], true),
  asset_assigned: t('brand', 'laptop', 'Company asset', 'An Asset Is Assigned to You', '💻', ['shield-check', 'Look after it well', 'Tell HR straight away if it is lost or damaged.']),
  asset_returned: t('teal', 'package-check', 'Company asset', 'Asset Return Recorded', '📦', ['clipboard-check', 'All squared away', 'Thank you for returning it.']),
  expense_approved: t('green', 'receipt', 'Expense claim', 'Your Expense Claim Is Approved', '🧾', ['banknote', 'On its way', 'It will be reimbursed as per company policy.'], true),
  expense_update: t('slate', 'receipt', 'Expense claim', 'An Update on Your Expense Claim', '🧾', ['heart-handshake', 'Questions?', 'Reply to this email or speak to HR.']),

  // Performance and tasks
  goal_assigned: t('brand', 'target', 'New assignment', 'A New Goal Is Assigned to You', '🎯', ['rocket', 'You’ve got this', 'Track your progress any time under My Performance.']),
  review: t('violet', 'star', 'Performance', 'Your Performance Review Is Ready', '⭐', ['trending-up', 'Keep growing', 'Read it in the app and add your comments.'], true),
  pip_started: t('slate', 'compass', 'Performance', 'Your Improvement Plan', '🧭', ['heart-handshake', 'Here to support you', 'Your manager and HR will meet you regularly along the way.']),
  pip_closed: t('green', 'medal', 'Performance', 'Plan Complete. Well Done!', '🌟', ['sparkles', 'Great effort', 'Keep up the excellent work.'], true),
  status_update: t('brand', 'user-check', 'Employment record', 'Your Employment Record Was Updated', '📋', ['clipboard-check', 'Questions?', 'HR is happy to explain anything about your record.']),

  // Recruitment (candidates)
  recruit_screening: t('brand', 'sparkles', 'Application update', 'Great News, You’re Shortlisted!', '⭐', ['calendar-days', 'What happens next', 'We will be in touch soon with the next step.'], true),
  recruit_interview: t('violet', 'calendar-check', 'Interview invitation', 'You’re Invited to an Interview', '📅', ['handshake', 'We look forward to meeting you', 'Reply to this email to confirm or suggest another time.'], true),
  recruit_offer: t('violet', 'gift', 'Job offer', 'We’d Love to Have You on Board!', '🎁', ['rocket', 'An exciting step', 'Reply to this email with any questions about the offer.'], true),
  recruit_hired: t('violet', 'party-popper', 'Welcome aboard', 'You’re Part of the Team!', '🎉', ['rocket', 'A new journey begins!', 'Your onboarding details will follow shortly.'], true),
  recruit_rejected: t('slate', 'handshake', 'Application update', 'Thank You for Your Interest', '🤝', ['compass', 'Keep in touch', 'New roles open often. We would be glad to hear from you again.']),
  recruit_update: t('brand', 'mail-open', 'Application update', 'An Update on Your Application', '📬', ['calendar-days', 'What happens next', 'We will keep you posted at every step.']),
  application_received: t('brand', 'send', 'Application received', 'We’ve Got Your Application!', '📨', ['calendar-days', 'What happens next', 'Our team reviews every application and replies within a few working days.'], true),

  // Internal alerts
  hr_new_application: t('brand', 'inbox', 'New applicant', 'A New Job Application Arrived', '📥', null),
  sales_new_lead: t('brand', 'bell', 'New demo request', 'A New Demo Request Came In', '🔔', null),
  demo_received: t('brand', 'rocket', 'Demo request', 'Your Demo Request Is In!', '🚀', ['calendar-days', 'What happens next', 'Our team will contact you within one working day.'], true),

  // Account
  login_code: t('brand', 'lock-keyhole', 'Sign-in', 'Your Sign-in Code', '🔐', null),
  general: t('brand', 'bell', 'Notification', 'You Have an Update', '🔔', null)
};

function theme(key) {
  return THEMES[key] || THEMES.general;
}

module.exports = { THEMES, FAMILIES, theme, BRAND_BLUE };
