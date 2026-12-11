/**
 * Event "reactions" for emails: the mini poster at the top of each email (emoji, confetti row,
 * kicker, headline, colours). Every email picks the theme that matches what actually happened,
 * so an approval celebrates, a rejection stays calm and kind, and a farewell says thank you.
 *
 * bg is a solid fallback colour (Outlook ignores gradients); grad is used where supported.
 * ink is the poster text colour; accent colours the button and details card edge.
 */

const BRAND_BLUE = '#0A8FF5';

const celebrate = { ink: '#FFFFFF', sub: 'rgba(255,255,255,.92)' };
const calm = { ink: '#0B1736', sub: '#475569' };

const THEMES = {
  // People joining
  welcome: { ...celebrate, kicker: 'Welcome aboard', emoji: '🎉', confetti: '🎊 ✨ 🥳 ✨ 🎊', bg: BRAND_BLUE, grad: 'linear-gradient(135deg,#0A8FF5 0%,#6D5DF6 55%,#EC4899 100%)', accent: BRAND_BLUE, headline: 'Yay! Welcome to the Team!' },
  probation_confirmed: { ...celebrate, kicker: 'Confirmation', emoji: '🏅', confetti: '🎉 ✨ 👏 ✨ 🎉', bg: '#0EA5E9', grad: 'linear-gradient(135deg,#0EA5E9 0%,#6366F1 100%)', accent: '#4F46E5', headline: 'Congratulations, you are confirmed!' },
  probation_extended: { ...calm, kicker: 'Probation update', emoji: '⏳', confetti: '', bg: '#FEF3C7', grad: 'linear-gradient(135deg,#FEF3C7 0%,#FDE68A 100%)', accent: '#B45309', headline: 'Your probation has been extended' },
  anniversary: { ...celebrate, kicker: 'Work anniversary', emoji: '🏆', confetti: '🎉 🎂 ✨ 🎈 ✨ 🎂 🎉', bg: '#7C3AED', grad: 'linear-gradient(135deg,#7C3AED 0%,#DB2777 55%,#F59E0B 100%)', accent: '#7C3AED', headline: 'Happy Work Anniversary!' },

  // People leaving
  exit_started: { ...calm, kicker: 'Exit process', emoji: '🤝', confetti: '', bg: '#FFEDD5', grad: 'linear-gradient(135deg,#FFEDD5 0%,#FED7AA 100%)', accent: '#C2410C', headline: 'Your exit process has started' },
  farewell: { ...celebrate, kicker: 'Farewell', emoji: '👋', confetti: '💐 🌟 🙏 🌟 💐', bg: '#F97316', grad: 'linear-gradient(135deg,#F59E0B 0%,#F97316 50%,#EC4899 100%)', accent: '#EA580C', headline: 'Thank you for everything!' },

  // Leave
  leave_approved: { ...celebrate, kicker: 'Leave approved', emoji: '🌴', confetti: '✅ ☀️ 🏖️ ☀️ ✅', bg: '#10B981', grad: 'linear-gradient(135deg,#10B981 0%,#059669 60%,#0EA5E9 100%)', accent: '#059669', headline: 'Approved! Enjoy your time off' },
  leave_rejected: { ...calm, kicker: 'Leave request', emoji: '🗓️', confetti: '', bg: '#F1F5F9', grad: 'linear-gradient(135deg,#F8FAFC 0%,#E2E8F0 100%)', accent: '#475569', headline: 'An update on your leave request' },
  leave_balance: { ...calm, kicker: 'Leave balance', emoji: '🧮', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#DBEAFE 100%)', accent: BRAND_BLUE, headline: 'Your leave balance was updated' },

  // Attendance
  attendance_updated: { ...calm, kicker: 'Attendance', emoji: '🕘', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#DBEAFE 100%)', accent: BRAND_BLUE, headline: 'Your attendance was updated' },
  attendance_ok: { ...celebrate, kicker: 'Attendance correction', emoji: '✅', confetti: '🕘 ✨ 🕘', bg: '#14B8A6', grad: 'linear-gradient(135deg,#14B8A6 0%,#0EA5E9 100%)', accent: '#0D9488', headline: 'Correction approved' },
  attendance_rejected: { ...calm, kicker: 'Attendance correction', emoji: '📋', confetti: '', bg: '#F1F5F9', grad: 'linear-gradient(135deg,#F8FAFC 0%,#E2E8F0 100%)', accent: '#475569', headline: 'About your attendance correction' },
  attendance_late: { ...calm, kicker: 'Attendance', emoji: '⏰', confetti: '', bg: '#FEF3C7', grad: 'linear-gradient(135deg,#FEF9C3 0%,#FDE68A 100%)', accent: '#B45309', headline: 'You were marked late today' },

  // Pay
  payslip: { ...celebrate, kicker: 'Payroll', emoji: '💰', confetti: '💸 ✨ 🪙 ✨ 💸', bg: '#059669', grad: 'linear-gradient(135deg,#059669 0%,#10B981 50%,#0EA5E9 100%)', accent: '#059669', headline: 'Your payslip is ready!' },
  salary_update: { ...celebrate, kicker: 'Payroll', emoji: '📈', confetti: '', bg: '#4F46E5', grad: 'linear-gradient(135deg,#4F46E5 0%,#0A8FF5 100%)', accent: '#4F46E5', headline: 'Your salary details were updated' },

  // Expenses
  expense_approved: { ...celebrate, kicker: 'Expense claim', emoji: '🧾', confetti: '✅ ✨ ✅', bg: '#10B981', grad: 'linear-gradient(135deg,#10B981 0%,#0EA5E9 100%)', accent: '#059669', headline: 'Your expense claim is approved' },
  expense_update: { ...calm, kicker: 'Expense claim', emoji: '🧾', confetti: '', bg: '#F1F5F9', grad: 'linear-gradient(135deg,#F8FAFC 0%,#E2E8F0 100%)', accent: '#475569', headline: 'An update on your expense claim' },

  // Documents and assets
  documents_pending: { ...calm, kicker: 'Documents', emoji: '📄', confetti: '', bg: '#FFF7ED', grad: 'linear-gradient(135deg,#FFF7ED 0%,#FFEDD5 100%)', accent: '#C2410C', headline: 'A few documents are pending' },
  document_verified: { ...celebrate, kicker: 'Documents', emoji: '✅', confetti: '📄 ✨ 📄', bg: '#10B981', grad: 'linear-gradient(135deg,#10B981 0%,#0EA5E9 100%)', accent: '#059669', headline: 'Your documents are verified' },
  asset_assigned: { ...celebrate, kicker: 'Company asset', emoji: '💻', confetti: '', bg: '#0EA5E9', grad: 'linear-gradient(135deg,#0EA5E9 0%,#6366F1 100%)', accent: '#0284C7', headline: 'An asset is assigned to you' },
  asset_returned: { ...calm, kicker: 'Company asset', emoji: '📦', confetti: '', bg: '#ECFDF5', grad: 'linear-gradient(135deg,#ECFDF5 0%,#D1FAE5 100%)', accent: '#059669', headline: 'Asset return recorded, thank you' },

  // Performance and tasks
  goal_assigned: { ...celebrate, kicker: 'New assignment', emoji: '🎯', confetti: '', bg: '#4F46E5', grad: 'linear-gradient(135deg,#4F46E5 0%,#0A8FF5 100%)', accent: '#4F46E5', headline: 'A new goal is assigned to you' },
  review: { ...celebrate, kicker: 'Performance', emoji: '⭐', confetti: '✨ ⭐ ✨', bg: '#6366F1', grad: 'linear-gradient(135deg,#6366F1 0%,#8B5CF6 100%)', accent: '#6366F1', headline: 'Your performance review is ready' },
  pip_started: { ...calm, kicker: 'Performance', emoji: '🧭', confetti: '', bg: '#F1F5F9', grad: 'linear-gradient(135deg,#F8FAFC 0%,#E2E8F0 100%)', accent: '#475569', headline: 'Your improvement plan' },
  pip_closed: { ...celebrate, kicker: 'Performance', emoji: '🌟', confetti: '🎉 ✨ 👏 ✨ 🎉', bg: '#10B981', grad: 'linear-gradient(135deg,#10B981 0%,#0EA5E9 100%)', accent: '#059669', headline: 'Plan complete. Well done!' },
  status_update: { ...calm, kicker: 'Employment record', emoji: '📋', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#DBEAFE 100%)', accent: BRAND_BLUE, headline: 'Your employment record was updated' },

  // Recruitment (to candidates)
  recruit_screening: { ...celebrate, kicker: 'Application update', emoji: '⭐', confetti: '✨ 🎉 ✨', bg: BRAND_BLUE, grad: 'linear-gradient(135deg,#0A8FF5 0%,#22D3EE 100%)', accent: BRAND_BLUE, headline: "Great news, you're shortlisted!" },
  recruit_interview: { ...celebrate, kicker: 'Interview invitation', emoji: '📅', confetti: '✨ 🤝 ✨', bg: '#6366F1', grad: 'linear-gradient(135deg,#6366F1 0%,#0A8FF5 100%)', accent: '#6366F1', headline: "You're invited to an interview" },
  recruit_offer: { ...celebrate, kicker: 'Job offer', emoji: '🎁', confetti: '🎉 ✨ 🥳 ✨ 🎉', bg: '#7C3AED', grad: 'linear-gradient(135deg,#7C3AED 0%,#EC4899 60%,#F59E0B 100%)', accent: '#7C3AED', headline: "Congratulations, we'd love to have you!" },
  recruit_hired: { ...celebrate, kicker: 'Welcome aboard', emoji: '🎉', confetti: '🎊 ✨ 🥳 ✨ 🎊', bg: BRAND_BLUE, grad: 'linear-gradient(135deg,#0A8FF5 0%,#6D5DF6 55%,#EC4899 100%)', accent: BRAND_BLUE, headline: 'Yay! Welcome to the Team!' },
  recruit_rejected: { ...calm, kicker: 'Application update', emoji: '🤝', confetti: '', bg: '#F1F5F9', grad: 'linear-gradient(135deg,#F8FAFC 0%,#E2E8F0 100%)', accent: '#475569', headline: 'Thank you for your interest' },
  recruit_update: { ...calm, kicker: 'Application update', emoji: '📬', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#DBEAFE 100%)', accent: BRAND_BLUE, headline: 'An update on your application' },
  application_received: { ...celebrate, kicker: 'Application received', emoji: '📨', confetti: '✨ 🙌 ✨', bg: BRAND_BLUE, grad: 'linear-gradient(135deg,#0A8FF5 0%,#6366F1 100%)', accent: BRAND_BLUE, headline: "We've got your application!" },

  // Internal (to HR / sales)
  hr_new_application: { ...calm, kicker: 'New applicant', emoji: '📥', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#EDE9FE 100%)', accent: BRAND_BLUE, headline: 'A new job application arrived' },
  sales_new_lead: { ...calm, kicker: 'New demo request', emoji: '🔔', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#EDE9FE 100%)', accent: BRAND_BLUE, headline: 'A new demo request came in' },
  demo_received: { ...celebrate, kicker: 'Demo request', emoji: '🚀', confetti: '✨ 🙌 ✨', bg: BRAND_BLUE, grad: 'linear-gradient(135deg,#0A8FF5 0%,#6366F1 100%)', accent: BRAND_BLUE, headline: 'Your demo request is in!' },

  // Account
  login_code: { ...calm, kicker: 'Sign-in', emoji: '🔐', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#DBEAFE 100%)', accent: BRAND_BLUE, headline: 'Your sign-in code' },
  general: { ...calm, kicker: 'Notification', emoji: '🔔', confetti: '', bg: '#E0F2FE', grad: 'linear-gradient(135deg,#E0F2FE 0%,#DBEAFE 100%)', accent: BRAND_BLUE, headline: 'You have an update' }
};

const theme = (key) => THEMES[key] || THEMES.general;

module.exports = { THEMES, theme, BRAND_BLUE };
