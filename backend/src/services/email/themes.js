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
 * Two quiet colour families (the user asked for a subtle look). accent: buttons, kicker, rules (white text on it passes contrast).
 * tint/grad: hero background. soft: icon chips and banner. line: tile borders.
 * blob: the two colours of the illustration's background shape.
 */
const FAMILIES = {
  // Muted indigo for good news and everyday updates.
  brand: { accent: '#4F4A86', ink: '#1F1D3A', tint: '#F7F6FA', grad: 'linear-gradient(135deg,#FBFAFD 0%,#F3F1F8 100%)', soft: '#EFEDF6', line: '#E7E4EF', blob: ['#ECE9F4', '#F4F2F8'], confetti: ['#D4CEE6', '#E1DCEE', '#CDD3E6'] },
  // Quiet slate for declined requests, warnings and difficult news.
  slate: { accent: '#4A5366', ink: '#1C2230', tint: '#F6F7F9', grad: 'linear-gradient(135deg,#FAFBFC 0%,#F1F3F6 100%)', soft: '#EEF0F4', line: '#E4E7EC', blob: ['#EAEDF2', '#F3F4F7'], confetti: ['#D5DAE3', '#E2E5EB', '#D9DCE6'] }
};

/** t(family, art icon, kicker, headline, emoji, banner [icon, title, text], celebrate?) */
function t(family, art, kicker, headline, emoji, banner, celebrate = false) {
  return { family, ...FAMILIES[family], art, kicker, headline, emoji, celebrate, banner: banner && { icon: banner[0], title: banner[1], text: banner[2] } };
}

const THEMES = {
  // Joining and growing
  welcome: t('brand', 'party-popper', 'Welcome aboard', 'You’re Part of the Team!', '🎉', ['rocket', 'A new journey begins!', 'We’re looking forward to achieving great things together.'], true),
  probation_confirmed: t('brand', 'badge-check', 'Confirmation', 'Congratulations, You’re Confirmed!', '🏅', ['sparkles', 'Onwards and upwards', 'Thank you for everything you have brought to the team so far.'], true),
  probation_extended: t('slate', 'hourglass', 'Probation update', 'Your Probation Has Been Extended', '⏳', ['handshake', 'We’re in this together', 'Your manager and HR will support you with regular feedback.']),
  anniversary: t('brand', 'trophy', 'Work anniversary', 'Happy Work Anniversary!', '🏆', ['cake', 'Here’s to many more', 'Thank you for your dedication, ideas and energy.'], true),
  birthday: t('brand', 'cake', 'Birthday wishes', 'Happy Birthday!', '🎂', ['cake', 'Have a wonderful day', 'Warm wishes from the whole Jatta Family.'], true),
  wedding_anniversary: t('brand', 'heart', 'Wedding anniversary', 'Happy Wedding Anniversary!', '💐', ['sparkles', 'Many more happy years', 'Warm wishes from the whole Jatta Family.'], true),

  // Leaving
  exit_started: t('brand', 'door-open', 'Exit process', 'Your Exit Process Has Started', '🤝', ['handshake', 'A smooth handover', 'HR will guide you through each step, one at a time.']),
  farewell: t('brand', 'hand-heart', 'Farewell', 'Thank You for Everything!', '👋', ['sprout', 'Wishing you the very best', 'It has been a pleasure working with you. Our doors stay open.'], true),

  // Leave
  leave_approved: t('brand', 'tree-palm', 'Leave approved', 'Approved! Enjoy Your Time Off', '🌴', ['sun', 'Rest well, recharge', 'Your work is covered. Enjoy the break.'], true),
  leave_rejected: t('slate', 'calendar-x', 'Leave request', 'An Update on Your Leave Request', '🗓️', ['heart-handshake', 'We’re here to help', 'Talk to your manager or HR to plan dates that work.']),
  leave_balance: t('brand', 'calculator', 'Leave balance', 'Your Leave Balance Was Updated', '🧮', ['calendar-days', 'Plan ahead', 'You can see your up-to-date balance any time in the app.']),

  // Attendance
  attendance_updated: t('brand', 'calendar-clock', 'Attendance', 'Your Attendance Was Updated', '🕘', ['clipboard-check', 'All records up to date', 'Let HR know if anything does not look right.']),
  attendance_ok: t('brand', 'calendar-check', 'Attendance correction', 'Correction Approved', '✅', ['clipboard-check', 'All sorted', 'Your attendance record has been corrected.'], true),
  attendance_rejected: t('slate', 'clipboard-check', 'Attendance correction', 'About Your Attendance Correction', '📋', ['heart-handshake', 'Happy to take another look', 'Reply to this email or speak to HR if something was missed.']),
  attendance_late: t('slate', 'clock-alert', 'Attendance', 'You Were Marked Late Today', '⏰', ['coffee', 'It happens', 'If this is wrong, request a correction from the app.']),

  // Pay
  payslip: t('brand', 'wallet', 'Payroll', 'Your Payslip Is Ready!', '💰', ['banknote', 'Thank you for your hard work', 'Review your payslip and tell HR if anything looks off.'], true),
  salary_update: t('brand', 'trending-up', 'Payroll', 'Your Salary Details Were Updated', '📈', ['shield-check', 'Kept private and secure', 'Only you and HR can see your salary details.']),

  // Documents, assets, expenses
  documents_pending: t('slate', 'file-warning', 'Documents', 'A Few Documents Are Pending', '📄', ['file-check', 'Almost there', 'Upload them from My Documents in the app.']),
  document_verified: t('brand', 'file-check', 'Documents', 'Your Documents Are Verified', '✅', ['shield-check', 'Your file is complete', 'Thank you for sending everything we needed.'], true),
  asset_assigned: t('brand', 'laptop', 'Company asset', 'An Asset Is Assigned to You', '💻', ['shield-check', 'Look after it well', 'Tell HR straight away if it is lost or damaged.']),
  asset_returned: t('brand', 'package-check', 'Company asset', 'Asset Return Recorded', '📦', ['clipboard-check', 'All squared away', 'Thank you for returning it.']),
  expense_approved: t('brand', 'receipt', 'Expense claim', 'Your Expense Claim Is Approved', '🧾', ['banknote', 'On its way', 'It will be reimbursed as per company policy.'], true),
  expense_update: t('slate', 'receipt', 'Expense claim', 'An Update on Your Expense Claim', '🧾', ['heart-handshake', 'Questions?', 'Reply to this email or speak to HR.']),

  // Performance and tasks
  goal_assigned: t('brand', 'target', 'New assignment', 'A New Goal Is Assigned to You', '🎯', ['rocket', 'You’ve got this', 'Track your progress any time under My Performance.']),
  review: t('brand', 'star', 'Performance', 'Your Performance Review Is Ready', '⭐', ['trending-up', 'Keep growing', 'Read it in the app and add your comments.'], true),
  pip_started: t('slate', 'compass', 'Performance', 'Your Improvement Plan', '🧭', ['heart-handshake', 'Here to support you', 'Your manager and HR will meet you regularly along the way.']),
  pip_closed: t('brand', 'medal', 'Performance', 'Plan Complete. Well Done!', '🌟', ['sparkles', 'Great effort', 'Keep up the excellent work.'], true),
  status_update: t('brand', 'user-check', 'Employment record', 'Your Employment Record Was Updated', '📋', ['clipboard-check', 'Questions?', 'HR is happy to explain anything about your record.']),

  // Recruitment (candidates)
  recruit_screening: t('brand', 'sparkles', 'Application update', 'Great News, You’re Shortlisted!', '⭐', ['calendar-days', 'What happens next', 'We will be in touch soon with the next step.'], true),
  recruit_interview: t('brand', 'calendar-check', 'Interview invitation', 'You’re Invited to an Interview', '📅', ['handshake', 'We look forward to meeting you', 'Reply to this email to confirm or suggest another time.'], true),
  recruit_offer: t('brand', 'gift', 'Job offer', 'We’d Love to Have You on Board!', '🎁', ['rocket', 'An exciting step', 'Reply to this email with any questions about the offer.'], true),
  recruit_hired: t('brand', 'party-popper', 'Welcome aboard', 'You’re Part of the Team!', '🎉', ['rocket', 'A new journey begins!', 'Your onboarding details will follow shortly.'], true),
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
