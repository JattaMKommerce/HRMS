const nodemailer = require('nodemailer');
const { renderEmail, appUrl, DEFAULT_BRAND } = require('./email/layout');

class EmailService {
  constructor() {
    this.transporter = null;
    this.initTransporter();
  }

  initTransporter() {
    // 1. Check for standard SMTP configuration or Gmail SMTP
    const host = process.env.SMTP_HOST;
    const port = parseInt(process.env.SMTP_PORT || '465', 10);
    const user = process.env.SMTP_USER || process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;

    // Direct Gmail configuration (User: hr.jattamkommerce@gmail.com)
    // Credentials come only from the environment (GMAIL_USER + GMAIL_APP_PASSWORD, or SMTP_*).
    const rawGmailPass = process.env.GMAIL_APP_PASSWORD || (process.env.SMTP_USER && process.env.SMTP_USER.includes('@gmail.com') ? process.env.SMTP_PASS : pass);
    const gmailPass = rawGmailPass ? rawGmailPass.replace(/\s+/g, '') : '';
    const isGmail = (user && user.toLowerCase().includes('@gmail.com')) || (!host && (process.env.GMAIL_USER || gmailPass));

    if (isGmail && gmailPass) {
      console.log(`[EmailService] Initializing Gmail transporter for ${user}`);
      this.transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: user.trim(),
          pass: gmailPass
        }
      });
      return;
    }

    if (host && pass) {
      console.log(`[EmailService] Initializing SMTP transporter: ${host}:${port} (${user})`);
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        tls: { rejectUnauthorized: false }
      });
      return;
    }

    // 3. Fallback to local server sendmail / exim on Linux/cPanel (sends as hr.jattamkommerce@gmail.com)
    if (process.platform === 'linux' || process.env.NODE_ENV === 'production') {
      try {
        console.log(`[EmailService] Initializing local sendmail transport for hr.jattamkommerce@gmail.com`);
        this.transporter = nodemailer.createTransport({
          sendmail: true,
          newline: 'unix',
          path: '/usr/sbin/sendmail'
        });
        return;
      } catch (err) {
        console.warn(`[EmailService] Local sendmail fallback error:`, err.message);
      }
    }

    this.transporter = null;
  }

  getTransporter() {
    if (!this.transporter) {
      this.initTransporter();
    }
    return this.transporter;
  }

  /**
   * Website "Book a Demo": notify the sales inbox and confirm to the requester.
   * Never throws; returns { notified, confirmed } so the API can respond regardless.
   */
  fromAddress() {
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    return process.env.SMTP_FROM && process.env.SMTP_HOST && process.env.SMTP_PASS ? process.env.SMTP_FROM : `"JMK HRMS" <${gmailUser}>`;
  }


  /** Company details for the email footer (name, address, website) of an organisation, cached. */
  async brandFor(organizationId, overrides = {}) {
    const base = { ...DEFAULT_BRAND };
    if (organizationId) {
      this._brands = this._brands || new Map();
      let row = this._brands.get(organizationId);
      if (!row || row.at < Date.now() - 10 * 60 * 1000) {
        try {
          const db = require('../config/db');
          const [[o]] = await db.query('SELECT name, website, address FROM organizations WHERE id = ?', [organizationId]);
          row = { at: Date.now(), o: o || null };
          this._brands.set(organizationId, row);
        } catch (e) { row = { at: Date.now(), o: null }; }
      }
      if (row.o) {
        if (row.o.name) base.company = row.o.name;
        if (row.o.website) base.website = row.o.website;
        if (row.o.address) base.address = row.o.address;
      }
    }
    return { ...base, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v)) };
  }

  /** Joining date, department, designation and manager for the welcome email ([] when unknown). */
  async joiningDetails(organizationId, employeeCode) {
    if (!employeeCode) return [];
    try {
      const db = require('../config/db');
      const [[e]] = await db.query(
        `SELECT DATE_FORMAT(e.joining_date, '%Y-%m-%d') AS joining_date, d.name AS department, g.name AS designation,
                TRIM(CONCAT(COALESCE(m.first_name, ''), ' ', COALESCE(m.last_name, ''))) AS manager
           FROM employees e
           LEFT JOIN departments d ON d.id = e.department_id
           LEFT JOIN designations g ON g.id = e.designation_id
           LEFT JOIN employees m ON m.id = e.reporting_manager_id
          WHERE e.employee_code = ? ${organizationId ? 'AND e.organization_id = ?' : ''} LIMIT 1`,
        organizationId ? [employeeCode, organizationId] : [employeeCode]);
      if (!e) return [];
      const date = e.joining_date ? new Date(`${e.joining_date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null;
      return [['Joining date', date], ['Department', e.department], ['Designation', e.designation], ['Reporting manager', e.manager]]
        .filter(([, v]) => v);
    } catch (err) {
      return [];
    }
  }

  /** One-time sign-in code. Returns true when the mail was accepted by the SMTP server. */
  async sendLoginCode(to, code, name) {
    const transporter = this.getTransporter();
    if (!transporter || !to) return false;
    try {
      const mail = renderEmail({
        event: 'login_code', audience: 'account',
        poster: { sub: 'Use it to finish signing in. It expires in 5 minutes.' },
        greeting: `Hi ${name || 'there'},`,
        paragraphs: ['Here is your one-time code for JMK HRMS:'],
        details: { rows: [['Sign-in code', String(code), { big: true, mono: true }], ['Valid for', '5 minutes']] },
        note: { tone: 'warn', text: 'If you did not try to sign in, ignore this email. Never share this code with anyone, including HR.' },
        signoff: '— JMK HRMS'
      });
      await transporter.sendMail({
        from: this.fromAddress(),
        to,
        subject: `${code} is your JMK HRMS sign-in code`,
        text: mail.text,
        html: mail.html
      });
      return true;
    } catch (err) {
      console.warn('[EmailService] Sign-in code email failed:', err.message);
      return false;
    }
  }

  async sendDemoRequestEmails(lead) {
    const transporter = this.getTransporter();
    if (!transporter) {
      console.warn('[EmailService] Demo request stored, but SMTP is not configured; no emails sent.');
      return { notified: false, confirmed: false };
    }

    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const fromAddress = process.env.SMTP_FROM && process.env.SMTP_HOST && process.env.SMTP_PASS
      ? process.env.SMTP_FROM
      : `"JMK HRMS" <${gmailUser}>`;
    const salesInbox = process.env.SALES_NOTIFY_EMAIL || 'hr.jattamkommerce@gmail.com';
    const result = { notified: false, confirmed: false };
    const brand = await this.brandFor(null);

    const rows = [
      ['Segment', lead.segment === 'individual' ? 'Individual / Household (B2C)' : 'Business (B2B)'],
      ['Name', lead.full_name],
      ['Email', lead.email],
      ['Phone', lead.phone],
      ['Company', lead.company_name],
      ['Team size', lead.team_size],
      ['Industry', lead.industry],
      ['Interests', lead.interests],
      ['Preferred slot', [lead.preferred_date, lead.preferred_slot].filter(Boolean).join(' ')],
      ['Message', lead.message]
    ].filter(([, v]) => v);

    try {
      const mail = renderEmail({
        event: 'sales_new_lead', audience: 'internal', brand,
        poster: { sub: `Stella AI score ${lead.ai_score}/100 · ${String(lead.ai_priority || 'warm').toUpperCase()}` },
        greeting: 'Hi Sales team,',
        paragraphs: [`${lead.full_name || 'Someone'}${lead.company_name ? ` from ${lead.company_name}` : ''} asked for a JMK HRMS demo.`],
        details: { title: 'Request details', rows },
        note: { tone: 'info', text: `Stella AI summary: ${lead.ai_summary || '—'}\nNext action: ${lead.ai_next_action || '—'}` },
        cta: { label: 'Open the Leads CRM', url: `${appUrl()}/app/leads` },
        signoff: 'Reply to this email to answer the requester directly.'
      });
      await transporter.sendMail({
        from: fromAddress,
        to: salesInbox,
        replyTo: lead.email,
        subject: `[${String(lead.ai_priority || 'warm').toUpperCase()} · ${lead.ai_score}/100] Demo request: ${lead.company_name || lead.full_name}`,
        text: mail.text,
        html: mail.html
      });
      result.notified = true;
    } catch (err) {
      console.warn('[EmailService] Demo request sales notification failed:', err.message);
    }

    try {
      const firstName = String(lead.full_name || '').split(' ')[0] || 'there';
      const mail = renderEmail({
        event: 'demo_received', audience: 'customer', brand: { ...brand, team: 'Team JMK HRMS' },
        poster: { sub: 'Our team will contact you within one business day.' },
        greeting: `Hi ${firstName},`,
        paragraphs: ['Thanks for requesting a demo of JMK HRMS. Our team will contact you within one business day to confirm a time that suits you.'],
        details: { title: 'What you asked for', rows: [['Company', lead.company_name], ['Team size', lead.team_size], ['Preferred slot', [lead.preferred_date, lead.preferred_slot].filter(Boolean).join(' ')]] },
        steps: { title: 'What happens next', items: ['We review your request and pick the right product expert.', 'We call or email you to confirm the demo time.', 'You see JMK HRMS live, with your own questions answered.'] },
        signoff: 'Warm regards,\nTeam JMK HRMS'
      });
      await transporter.sendMail({
        from: fromAddress,
        to: lead.email,
        replyTo: salesInbox,
        subject: 'We received your JMK HRMS demo request',
        text: mail.text,
        html: mail.html
      });
      result.confirmed = true;
    } catch (err) {
      console.warn('[EmailService] Demo request confirmation failed:', err.message);
    }

    return result;
  }

  /**
   * Careers website application: tell HR and confirm to the applicant. Never throws.
   */
  async sendCareerApplicationEmails(app) {
    const transporter = this.getTransporter();
    if (!transporter) {
      console.warn('[EmailService] Job application stored, but SMTP is not configured; no emails sent.');
      return { notified: false, confirmed: false };
    }
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const fromAddress = process.env.SMTP_FROM && process.env.SMTP_HOST && process.env.SMTP_PASS
      ? process.env.SMTP_FROM
      : `"Jatta M Kommerce Careers" <${gmailUser}>`;
    const hrInbox = process.env.CAREERS_NOTIFY_EMAIL || process.env.SALES_NOTIFY_EMAIL || 'hr.jattamkommerce@gmail.com';
    const result = { notified: false, confirmed: false };
    const brand = await this.brandFor(app.organization_id || null, { team: 'Careers Team' });
    const rows = [
      ['Reference', app.reference], ['Role', app.applied_role], ['Name', app.name], ['Email', app.email],
      ['Phone', app.phone], ['City', app.location], ['Portfolio', app.portfolio_url], ['LinkedIn', app.linkedin_url],
      ['Notice period', app.notice_period], ['Expected pay', app.expected_salary], ['Note', app.cover_note]
    ].filter(([, v]) => v);
    try {
      const mail = renderEmail({
        event: 'hr_new_application', audience: 'internal', brand,
        poster: { sub: `${app.name} applied for ${app.applied_role}` },
        greeting: 'Hi HR team,',
        paragraphs: [`A new application came in from the careers page${app.source ? ` (via ${app.source})` : ''}. The resume is attached to the candidate in Recruitment.`],
        details: { title: 'Applicant', rows },
        cta: { label: 'Review in Recruitment', url: `${appUrl()}/app/recruitment${app.candidate_id ? `?candidate=${app.candidate_id}` : ''}` },
        signoff: 'Reply to this email to write to the applicant directly.'
      });
      await transporter.sendMail({
        from: fromAddress, to: hrInbox, replyTo: app.email,
        subject: `New application: ${app.name} for ${app.applied_role} (${app.reference})`,
        text: mail.text,
        html: mail.html
      });
      result.notified = true;
    } catch (err) { console.warn('[EmailService] Careers HR notification failed:', err.message); }
    try {
      const firstName = String(app.name || '').split(' ')[0] || 'there';
      const mail = renderEmail({
        event: 'application_received', audience: 'candidate', brand,
        poster: { sub: `Thank you for applying for ${app.applied_role}.` },
        greeting: `Hi ${firstName},`,
        paragraphs: [`Thank you for applying for ${app.applied_role} at ${brand.company}. Our team reviews every application and will contact you if your profile matches.`],
        details: { title: 'Your application', rows: [['Reference', app.reference, { mono: true }], ['Role', app.applied_role], ['Received', new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' })]] },
        steps: { title: 'What happens next', items: ['Our hiring team reviews your profile.', 'If it matches, we email you to set up a short screening call.', 'Every update about your application comes to this email address.'] },
        note: { tone: 'info', text: `Please keep your reference ${app.reference} for any questions.` },
        secondary: [{ label: 'See other openings', url: process.env.CAREERS_URL || 'https://jattamkommerce.com/careers.html' }]
      });
      await transporter.sendMail({
        from: fromAddress, to: app.email, replyTo: hrInbox,
        subject: `We received your application (${app.reference})`,
        text: mail.text,
        html: mail.html
      });
      result.confirmed = true;
    } catch (err) { console.warn('[EmailService] Careers confirmation failed:', err.message); }
    return result;
  }

  /** The address candidate emails go out from (shown to HR before sending). */
  candidateFromAddress(fromName) {
    const gmailUser = process.env.GMAIL_USER || "hr.jattamkommerce@gmail.com";
    return process.env.SMTP_FROM && process.env.SMTP_HOST && process.env.SMTP_PASS
      ? process.env.SMTP_FROM
      : `"${String(fromName || "Careers").replace(/"/g, "")}" <${gmailUser}>`;
  }

  /**
   * Is outgoing mail really working? Logs in to the mail server (Gmail) and caches the answer for
   * 10 minutes. { connected, provider, from_email, error }
   */
  async mailStatus({ fresh = false } = {}) {
    const now = Date.now();
    if (!fresh && this._mailStatus && now - this._mailStatus.at < 10 * 60 * 1000) return this._mailStatus.value;
    const transporter = this.getTransporter();
    const opts = (transporter && transporter.options) || {};
    const provider = !transporter ? null : opts.service === "gmail" ? "Gmail" : opts.sendmail ? "Server mail" : "SMTP";
    const fromEmail = (this.candidateFromAddress("x").match(/<([^>]+)>/) || [])[1] || process.env.SMTP_FROM || null;
    let value;
    if (!transporter) {
      value = { connected: false, provider: null, from_email: null, error: "No mail account is set up on the server." };
    } else if (opts.sendmail) {
      value = { connected: true, provider, from_email: fromEmail, error: null };
    } else {
      try {
        await Promise.race([transporter.verify(), new Promise((_, rej) => setTimeout(() => rej(new Error("The mail server did not answer in time.")), 12000))]);
        value = { connected: true, provider, from_email: fromEmail, error: null };
      } catch (err) {
        const msg = String(err.message || err);
        value = { connected: false, provider, from_email: fromEmail,
          error: /Invalid login|Username and Password not accepted|535/i.test(msg) ? "Gmail refused the login: the app password is wrong or was revoked." : msg.slice(0, 200) };
      }
    }
    this._mailStatus = { at: now, value };
    return value;
  }

  /**
   * A recruitment update to a candidate (shortlisted, interview, offer, welcome, regret).
   * The body is plain text written or approved by HR; it is placed in the branded design with the
   * poster for the stage. Returns what the mail server answered, kept as proof that the candidate
   * was told: { from, status: 'sent'|'failed'|'not_configured', messageId, accepted, error }.
   */
  async sendCandidateUpdate({ to, subject, body, fromName, replyTo, stage, organizationId, details }) {
    const transporter = this.getTransporter();
    if (!transporter) return { status: 'not_configured', error: 'Email is not configured on the server' };
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const from = this.candidateFromAddress(fromName);
    const mail = await this.renderCandidateUpdate({ subject, body, stage, organizationId, details });
    try {
      const info = await transporter.sendMail({
        from, to, subject, text: mail.text, html: mail.html,
        replyTo: replyTo || process.env.CAREERS_NOTIFY_EMAIL || gmailUser
      });
      const accepted = (info.accepted || []).map(String);
      return {
        from,
        status: accepted.length || !info.rejected?.length ? 'sent' : 'failed',
        messageId: info.messageId || null,
        accepted,
        error: info.rejected?.length ? `Rejected: ${info.rejected.join(', ')}` : null
      };
    } catch (err) {
      this._mailStatus = null; // re-check the connection next time
      return { from, status: 'failed', error: String(err.message || err).slice(0, 280) };
    }
  }

  /** The designed candidate email for a stage (also used for the preview HR sees before sending). */
  async renderCandidateUpdate({ subject, body, stage, organizationId, details }) {
    const event = { Screening: 'recruit_screening', Interview: 'recruit_interview', Offered: 'recruit_offer', Hired: 'recruit_hired', Rejected: 'recruit_rejected' }[stage] || 'recruit_update';
    const brand = await this.brandFor(organizationId || null, { team: 'Careers Team' });
    // Lines the details card already shows ("When: …", "Type: …") are not repeated in the text.
    const shown = new Set((details || []).map(r => String(r[0]).toLowerCase()));
    const parts = String(body || '').replace(/\r/g, '').split(/\n{2,}/)
      .map(p => p.split('\n').filter(l => { const m = /^([A-Za-z]+):\s/.exec(l.trim()); return !(m && shown.has(m[1].toLowerCase())); }).join('\n').trim())
      .filter(Boolean);
    // "Hi Name," as the greeting and the closing lines ("Regards, …") as the sign-off.
    const greeting = parts.length && /^(hi|hello|dear)\b/i.test(parts[0]) && parts[0].length < 80 ? parts.shift() : null;
    const signoff = parts.length > 1 && /^(regards|warm regards|best|thanks|thank you|sincerely|cheers)/i.test(parts[parts.length - 1]) ? parts.pop() : '';
    return renderEmail({
      event, audience: 'candidate', brand, title: subject,
      // The role under the greeting reads better than repeating the subject line.
      poster: { sub: (() => { const r = (details || []).find(x => /^role$/i.test(x[0])); return r ? `${r[1]} · ${brand.company}` : subject; })() },
      greeting, paragraphs: parts,
      details: details && details.length ? { title: event === 'recruit_interview' ? 'Interview details' : 'Your application', rows: details } : null,
      secondary: event === 'recruit_rejected' ? [{ label: 'See other openings', url: process.env.CAREERS_URL || 'https://jattamkommerce.com/careers.html' }] : [],
      signoff
    });
  }

  /**
   * A designed email about an event in someone's employment (leave, payslip, farewell, anniversary …).
   * Used for the in-app notifications that also go out by email. Never throws.
   * opts: { to, subject, event, organizationId, ...renderEmail options }
   */
  async sendEventEmail({ to, subject, event, organizationId, replyTo, ...render }) {
    const transporter = this.getTransporter();
    if (!transporter || !to) return { status: 'not_configured' };
    try {
      const brand = await this.brandFor(organizationId || null);
      const mail = renderEmail({ event, brand, title: subject, ...render });
      const info = await transporter.sendMail({
        from: `"${brand.company.replace(/"/g, '')} HR" <${process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com'}>`,
        to, subject, text: mail.text, html: mail.html,
        replyTo: replyTo || process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com'
      });
      return { status: 'sent', messageId: info.messageId || null };
    } catch (err) {
      console.warn(`[EmailService] ${event} email failed:`, err.message);
      return { status: 'failed', error: err.message };
    }
  }

  async sendOnboardingEmail({
    toEmail,
    employeeName,
    employeeCode,
    activationLink,
    token = null,
    appDownloadUrl = null,
    organizationName = 'Jatta M Kommerce',
    temporaryPassword = null,
    organizationId = null
  }) {
    // Ensure compatible From address for Gmail SMTP
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    let fromAddress = process.env.SMTP_FROM || `"${organizationName} HR" <hr.jattamkommerce@gmail.com>`;
    if (gmailUser && (!process.env.SMTP_HOST || !process.env.SMTP_PASS)) {
      fromAddress = `"${organizationName} HR" <${gmailUser}>`;
    }
    const subject = `Welcome to ${organizationName} - Your HRMS Account Credentials (${employeeCode})`;

    const portal = appUrl();
    const resolvedDownloadUrl = appDownloadUrl || process.env.APP_DOWNLOAD_URL || `${portal}/download`;
    const resolvedToken = token || (activationLink && activationLink.includes('token=') ? activationLink.split('token=')[1] : '');
    const firstName = String(employeeName || '').trim().split(/\s+/)[0] || 'there';
    const brand = await this.brandFor(organizationId, { company: organizationName });

    const joining = await this.joiningDetails(organizationId, employeeCode);
    const mail = renderEmail({
      event: 'welcome', audience: 'employee', brand,
      title: `Welcome to ${organizationName}`,
      preheader: `Your JMK HRMS account is ready. Employee ID ${employeeCode}.`,
      poster: { sub: `We’re excited to have you join ${organizationName}. Your skills and perspective will add great value to our journey ahead.` },
      greeting: `Hi ${firstName},`,
      paragraphs: [`Your official employee profile and HRMS account are ready. Use the details below to sign in on your phone or computer.`],
      details: [
        joining.length ? { title: 'Your joining details', icon: 'user', rows: joining } : null,
        {
          title: 'Your sign-in details',
          icon: 'key-round',
          rows: [
            ['Employee ID', employeeCode, { mono: true }],
            ['Temporary password', temporaryPassword || '(provided by HR)', temporaryPassword ? { mono: true, highlight: true } : {}],
            ['Login email', toEmail, { full: true }],
            ['Web portal', `${portal}/login`, { link: `${portal}/login` }]
          ]
        }
      ].filter(Boolean),
      cta: { label: 'Explore Your HRMS Portal', url: `${portal}/login` },
      ctaNote: 'Complete your profile, upload documents, and get started with your onboarding.',
      steps: {
        title: 'Get started in 3 steps',
        items: [
          'Install the app: Android users tap “Download Android app” below; iPhone users open the web portal in Safari, tap Share and “Add to Home Screen”.',
          'Sign in with your official email (or Employee ID) and the temporary password above.',
          'Create your own password when asked. You cannot continue until you do.'
        ]
      },
      secondary: [
        { label: 'Download Android app', url: `${portal}/jmk-hrms.apk` },
        { label: 'iPhone setup', url: `${resolvedDownloadUrl}?os=ios` }
      ],
      note: {
        tone: 'warn',
        text: 'Keep your password private. HR will never ask for it. If the app does not open, set your password here instead: ' + activationLink
      },
      after: [`App setup guide: ${resolvedDownloadUrl}`],
      signoff: `Warm regards,\nHR & People Operations Team\n${brand.company === organizationName && organizationName === 'Jatta M Kommerce' ? 'Jatta M Kommerce Pvt. Ltd.' : organizationName}`
    });
    const textContent = mail.text;

    const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(toEmail)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(textContent.trim())}`;

    // Always log the outgoing invitation attempt for audit trail with tokens redacted
    console.log(`[EmailService] Attempting to send onboarding invitation to ${toEmail} (${employeeCode}) [activation token redacted]`);

    const transporter = this.getTransporter();
    if (!transporter) {
      const errMessage = 'SMTP / Gmail credentials not configured in environment (GMAIL_USER or SMTP_HOST missing)';
      console.warn(`[EmailService] ${errMessage}`);
      return {
        success: false,
        error: errMessage,
        activationLink,
        token: resolvedToken,
        appDownloadUrl: resolvedDownloadUrl,
        gmailComposeUrl
      };
    }

    try {
      const info = await transporter.sendMail({
        from: fromAddress,
        to: toEmail,
        replyTo: 'hr.jattamkommerce@gmail.com',
        subject,
        text: textContent,
        html: mail.html
      });

      console.log(`[EmailService] Email sent successfully to ${toEmail}. MessageId: ${info.messageId}`);
      return {
        success: true,
        messageId: info.messageId,
        activationLink,
        token: resolvedToken,
        appDownloadUrl: resolvedDownloadUrl,
        gmailComposeUrl
      };
    } catch (error) {
      console.error(`[EmailService] Failed to send email to ${toEmail}:`, error.message);
      return {
        success: false,
        error: error.message,
        activationLink,
        token: resolvedToken,
        appDownloadUrl: resolvedDownloadUrl,
        gmailComposeUrl
      };
    }
  }
}

module.exports = new EmailService();
