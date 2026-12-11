const nodemailer = require('nodemailer');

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

  /** One-time sign-in code. Returns true when the mail was accepted by the SMTP server. */
  async sendLoginCode(to, code, name) {
    const transporter = this.getTransporter();
    if (!transporter || !to) return false;
    try {
      await transporter.sendMail({
        from: this.fromAddress(),
        to,
        subject: `${code} is your JMK HRMS sign-in code`,
        text: `Hi ${name || 'there'},\n\nYour sign-in code is ${code}. It expires in 5 minutes.\nIf you did not try to sign in, ignore this email.\n\n— JMK HRMS`,
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a">
          <p>Hi ${String(name || 'there').replace(/[<>&]/g, '')},</p>
          <p>Your sign-in code is</p>
          <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:8px 0">${code}</p>
          <p style="color:#475569">It expires in 5 minutes. If you did not try to sign in, ignore this email.</p>
          <p style="color:#94a3b8">— JMK HRMS</p></div>`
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

    const escape = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const fromAddress = process.env.SMTP_FROM && process.env.SMTP_HOST && process.env.SMTP_PASS
      ? process.env.SMTP_FROM
      : `"JMK HRMS" <${gmailUser}>`;
    const salesInbox = process.env.SALES_NOTIFY_EMAIL || 'hr.jattamkommerce@gmail.com';
    const result = { notified: false, confirmed: false };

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
      await transporter.sendMail({
        from: fromAddress,
        to: salesInbox,
        replyTo: lead.email,
        subject: `[${String(lead.ai_priority || 'warm').toUpperCase()} · ${lead.ai_score}/100] Demo request: ${lead.company_name || lead.full_name}`,
        text: `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nStella AI summary: ${lead.ai_summary}\nNext action: ${lead.ai_next_action}`,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px">
          <h2 style="margin:0 0 4px">New demo request</h2>
          <p style="margin:0 0 16px;color:#64748b">Stella AI score <strong>${escape(lead.ai_score)}/100</strong> (${escape(lead.ai_priority)})</p>
          <table style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:6px 10px;color:#64748b;border-bottom:1px solid #eee;width:130px">${escape(k)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${escape(v)}</td></tr>`).join('')}</table>
          <p style="margin:16px 0 4px"><strong>Summary:</strong> ${escape(lead.ai_summary)}</p>
          <p style="margin:0"><strong>Next action:</strong> ${escape(lead.ai_next_action)}</p>
        </div>`
      });
      result.notified = true;
    } catch (err) {
      console.warn('[EmailService] Demo request sales notification failed:', err.message);
    }

    try {
      const firstName = escape(String(lead.full_name || '').split(' ')[0] || 'there');
      await transporter.sendMail({
        from: fromAddress,
        to: lead.email,
        replyTo: salesInbox,
        subject: 'We received your JMK HRMS demo request',
        text: `Hi ${firstName},\n\nThanks for requesting a demo of JMK HRMS. Our team will contact you within one business day to confirm a time.\n\nTeam JMK HRMS`,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;font-size:15px;line-height:1.6;color:#0f172a">
          <p>Hi ${firstName},</p>
          <p>Thanks for requesting a demo of <strong>JMK HRMS</strong>. Our team will contact you within one business day to confirm a time.</p>
          <p style="color:#64748b">Team JMK HRMS</p>
        </div>`
      });
      result.confirmed = true;
    } catch (err) {
      console.warn('[EmailService] Demo request confirmation failed:', err.message);
    }

    return result;
  }

  /**
   * Send HRMS Onboarding Invitation Email
   */
  /**
   * Careers website application: tell HR and confirm to the applicant. Never throws.
   */
  async sendCareerApplicationEmails(app) {
    const transporter = this.getTransporter();
    if (!transporter) {
      console.warn('[EmailService] Job application stored, but SMTP is not configured; no emails sent.');
      return { notified: false, confirmed: false };
    }
    const escape = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const fromAddress = process.env.SMTP_FROM && process.env.SMTP_HOST && process.env.SMTP_PASS
      ? process.env.SMTP_FROM
      : `"Jatta M Kommerce Careers" <${gmailUser}>`;
    const hrInbox = process.env.CAREERS_NOTIFY_EMAIL || process.env.SALES_NOTIFY_EMAIL || 'hr.jattamkommerce@gmail.com';
    const result = { notified: false, confirmed: false };
    const rows = [
      ['Reference', app.reference], ['Role', app.applied_role], ['Name', app.name], ['Email', app.email],
      ['Phone', app.phone], ['City', app.location], ['Portfolio', app.portfolio_url], ['LinkedIn', app.linkedin_url],
      ['Notice period', app.notice_period], ['Expected pay', app.expected_salary], ['Note', app.cover_note]
    ].filter(([, v]) => v);
    try {
      await transporter.sendMail({
        from: fromAddress, to: hrInbox, replyTo: app.email,
        subject: `New application: ${app.name} for ${app.applied_role} (${app.reference})`,
        text: rows.map(([k, v]) => `${k}: ${v}`).join('\n') + '\n\nOpen JMK HRMS > Recruitment to review the resume.',
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px"><h2 style="margin:0 0 12px">New job application</h2>
          <table style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:6px 10px;color:#64748b;border-bottom:1px solid #eee;width:130px">${escape(k)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${escape(v)}</td></tr>`).join('')}</table>
          <p style="margin:16px 0 0;color:#64748b">Open JMK HRMS &rsaquo; Recruitment to review the resume and move the candidate forward.</p></div>`
      });
      result.notified = true;
    } catch (err) { console.warn('[EmailService] Careers HR notification failed:', err.message); }
    try {
      const firstName = escape(String(app.name || '').split(' ')[0] || 'there');
      await transporter.sendMail({
        from: fromAddress, to: app.email, replyTo: hrInbox,
        subject: `We received your application (${app.reference})`,
        text: `Hi ${firstName},\n\nThank you for applying for ${app.applied_role} at Jatta M Kommerce. Your reference is ${app.reference}. Our team reviews every application and will contact you if your profile matches.\n\nJatta M Kommerce Careers`,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;font-size:15px;line-height:1.6;color:#0f172a">
          <p>Hi ${firstName},</p><p>Thank you for applying for <strong>${escape(app.applied_role)}</strong> at Jatta M Kommerce. Your reference is <strong>${escape(app.reference)}</strong>.</p>
          <p>Our team reviews every application and will contact you if your profile matches.</p><p style="color:#64748b">Jatta M Kommerce Careers</p></div>`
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
   * The body is plain text written or approved by HR. Returns what the mail server answered,
   * which is kept as proof that the candidate was told: { status: 'sent'|'failed'|'not_configured', messageId, accepted, error }.
   */
  async sendCandidateUpdate({ to, subject, body, fromName, replyTo }) {
    const transporter = this.getTransporter();
    if (!transporter) return { status: 'not_configured', error: 'Email is not configured on the server' };
    const escape = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    const from = this.candidateFromAddress(fromName);
    const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;font-size:15px;line-height:1.6;color:#0f172a">${
      String(body).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${escape(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
    try {
      const info = await transporter.sendMail({
        from, to, subject, text: body, html,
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

  async sendOnboardingEmail({ 
    toEmail, 
    employeeName, 
    employeeCode, 
    activationLink, 
    token = null,
    appDownloadUrl = null,
    organizationName = 'Jatta M Kommerce',
    temporaryPassword = null
  }) {
    // Ensure compatible From address for Gmail SMTP
    const gmailUser = process.env.GMAIL_USER || 'hr.jattamkommerce@gmail.com';
    let fromAddress = process.env.SMTP_FROM || `"${organizationName} HR" <hr.jattamkommerce@gmail.com>`;
    if (gmailUser && (!process.env.SMTP_HOST || !process.env.SMTP_PASS)) {
      fromAddress = `"${organizationName} HR" <${gmailUser}>`;
    }
    const subject = `Welcome to ${organizationName} - Your HRMS Account Credentials (${employeeCode})`;

    const appUrl = (process.env.APP_URL || 'https://hrms.jattamkommerce.com').replace(/\/+$/, '');
    const resolvedDownloadUrl = appDownloadUrl || process.env.APP_DOWNLOAD_URL || `${appUrl}/download`;
    const resolvedToken = token || (activationLink && activationLink.includes('token=') ? activationLink.split('token=')[1] : '');

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to ${organizationName}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 0; }
    .container { max-width: 600px; margin: 30px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }
    .header { background: linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%); color: #ffffff; padding: 32px 24px; text-align: center; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 700; letter-spacing: -0.5px; }
    .header p { margin: 6px 0 0; opacity: 0.9; font-size: 14px; }
    .content { padding: 32px 24px; }
    .greeting { font-size: 18px; font-weight: 600; margin-bottom: 16px; }
    .badge { display: inline-block; background-color: #eff6ff; color: #1d4ed8; padding: 6px 14px; border-radius: 6px; font-weight: 600; font-size: 14px; margin-bottom: 20px; border: 1px solid #bfdbfe; }
    .instruction { font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 20px; }
    .btn-container { text-align: center; margin: 24px 0 16px; display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
    .btn-activate { display: inline-block; background-color: #2563eb; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: 600; font-size: 15px; box-shadow: 0 4px 10px rgba(37, 99, 235, 0.3); }
    .btn-download-green { display: inline-block; background-color: #059669; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: 700; font-size: 15px; box-shadow: 0 4px 14px rgba(5, 150, 105, 0.35); }
    .credentials-card { background: #f8fafc; border-radius: 10px; padding: 20px; margin: 20px 0; border: 1px solid #cbd5e1; text-align: left; }
    .credentials-card h4 { margin: 0 0 14px; font-size: 13px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.5px; }
    .action-box { background: #fffbeb; border: 1.5px solid #fcd34d; border-radius: 10px; padding: 16px 20px; margin: 20px 0; font-size: 13.5px; line-height: 1.6; color: #92400e; }
    .info-card { background: #f1f5f9; border-radius: 8px; padding: 16px 20px; margin: 20px 0; font-size: 13px; line-height: 1.6; color: #334155; }
    .info-card strong { color: #0f172a; }
    .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 24px; text-align: center; font-size: 12px; color: #64748b; line-height: 1.5; }
    .warning { font-size: 12px; color: #94a3b8; margin-top: 16px; word-break: break-all; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>${organizationName}</h1>
      <p>Human Resource Management System</p>
    </div>
    <div class="content">
      <div class="greeting">Dear ${employeeName},</div>
      <p class="instruction">
        Welcome to <strong>${organizationName}</strong>! Your official employee profile and HRMS user account have been activated.
      </p>
      
      <div>
        <span class="badge">Official Employee ID: ${employeeCode}</span>
      </div>

      <div class="credentials-card">
        <h4>Official Login Credentials</h4>
        <div style="font-size: 13.5px; line-height: 2.1;">
          <div><span style="color: #64748b;">Official Login Email:</span> <strong style="color: #0f172a;">${toEmail}</strong></div>
          <div><span style="color: #64748b;">Official Employee ID:</span> <strong style="color: #1d4ed8;">${employeeCode}</strong></div>
          ${temporaryPassword ? `<div><span style="color: #64748b;">Temporary Password:</span> <code style="background: #fef3c7; color: #92400e; padding: 3px 8px; border-radius: 5px; font-family: monospace; font-size: 14px; font-weight: 700; border: 1px solid #fde68a;">${temporaryPassword}</code></div>` : ''}
          <div><span style="color: #64748b;">Web Portal URL:</span> <a href="${appUrl}/login" style="color: #2563eb; font-weight: 600;">${appUrl}/login</a></div>
          <div style="margin-top: 8px;">
            <span style="color: #64748b;">Mobile Apps:</span>
            <a href="${appUrl}/jmk-hrms.apk" style="display: inline-block; background-color: #059669; color: #ffffff !important; padding: 4px 10px; border-radius: 6px; font-weight: 700; text-decoration: none; font-size: 12px; margin-left: 6px;">🤖 Android APK</a>
            <a href="${resolvedDownloadUrl}?os=ios" style="display: inline-block; background-color: #0f172a; color: #ffffff !important; padding: 4px 10px; border-radius: 6px; font-weight: 700; text-decoration: none; font-size: 12px; margin-left: 6px;">🍎 iPhone (iOS)</a>
          </div>
        </div>
      </div>

      <div class="action-box">
        <strong>⚠️ Mandatory First-Time Action:</strong><br>
        1. Download / install the mobile app (or visit the web portal at <a href="${appUrl}/login" style="color: #b45309; font-weight: 700;">${appUrl}/login</a>).<br>
        2. Sign in using your <strong>Official Email</strong> and the <strong>Temporary Password</strong> provided above.<br>
        3. Right after you sign in, the app asks you to <strong>create your own password</strong>. You cannot continue until you do.
      </div>

      <!-- Prominent Multi-Platform Download & Access Buttons -->
      <div style="text-align: center; margin: 26px 0 20px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto; width: 100%; max-width: 480px;">
          <tr>
            <td align="center" style="padding: 6px; width: 50%;">
              <a href="${appUrl}/jmk-hrms.apk" target="_blank" rel="noopener noreferrer" style="display: block; background-color: #059669; color: #ffffff !important; text-decoration: none; padding: 14px 16px; border-radius: 10px; font-weight: 800; font-size: 14px; box-shadow: 0 4px 14px rgba(5, 150, 105, 0.35); text-align: center;">
                🤖 Download Android APK
              </a>
            </td>
            <td align="center" style="padding: 6px; width: 50%;">
              <a href="${resolvedDownloadUrl}?os=ios" target="_blank" rel="noopener noreferrer" style="display: block; background-color: #0f172a; color: #ffffff !important; text-decoration: none; padding: 14px 16px; border-radius: 10px; font-weight: 800; font-size: 14px; box-shadow: 0 4px 14px rgba(15, 23, 42, 0.35); text-align: center;">
                🍎 Install on iPhone (iOS)
              </a>
            </td>
          </tr>
        </table>
        <div style="margin-top: 14px;">
          <a href="${appUrl}/login" style="color: #2563eb; font-size: 14px; text-decoration: none; font-weight: 600;">
            🌐 Or open directly in Web Browser (${appUrl}/login) &rarr;
          </a>
        </div>
      </div>

      <div class="info-card" style="border-left: 4px solid #2563eb; background: #f8fafc;">
        <strong style="color: #0f172a; font-size: 14px;">📱 Mobile App Installation Guide (Android & iOS):</strong>
        <div style="margin-top: 10px; padding: 12px; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0;">
          <strong style="color: #0f172a;">🍎 For iPhone & iPad (iOS Users):</strong><br>
          <span style="color: #334155; font-size: 13px; line-height: 1.6;">
            1. Tap the black <strong>"Install on iPhone"</strong> button above (or open <strong><a href="${appUrl}/login" style="color: #2563eb;">${appUrl}/login</a></strong> in <strong>Safari</strong>).<br>
            2. Tap Safari's <strong>Share button</strong> [↑] (square with arrow up at the bottom).<br>
            3. Tap <strong>"Add to Home Screen"</strong> and tap <strong>Add</strong>.<br>
            ✓ JMK HRMS will appear on your home screen as a standalone app with 1-tap attendance punch-in!
          </span>
        </div>
        <div style="margin-top: 10px; padding: 12px; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0;">
          <strong style="color: #065f46;">🤖 For Android Smartphone Users:</strong><br>
          <span style="color: #334155; font-size: 13px; line-height: 1.6;">
            Tap the green <strong>"Download Android APK"</strong> button above to download the APK file directly, open it and tap <em>Install</em>. You can also open Chrome and tap <em>"Install App"</em> from the menu (⋮).
          </span>
        </div>
      </div>

      <div class="info-card">
        <strong>🔒 Security Notice:</strong><br>
        • Never share your login credentials or temporary password with anyone.<br>
        • HR will never ask for your account password.<br>
        • Direct web password set shortcut: <a href="${activationLink}" style="color: #2563eb;">${activationLink}</a>
      </div>

      <div class="warning">
        Direct links if needed:<br>
        • <strong>Android Direct APK:</strong> <a href="${appUrl}/jmk-hrms.apk" style="color: #059669; font-weight: 700;">${appUrl}/jmk-hrms.apk</a><br>
        • <strong>App Setup Guide:</strong> <a href="${resolvedDownloadUrl}" style="color: #0f172a; font-weight: 700;">${resolvedDownloadUrl}</a><br>
        • <strong>Web Portal:</strong> <a href="${appUrl}/login" style="color: #64748b;">${appUrl}/login</a>
      </div>
      </div>
    </div>
    <div class="footer">
      &copy; ${new Date().getFullYear()} ${organizationName}. All rights reserved.<br>
      This is an automated system notification. Please do not reply directly to this email.
    </div>
  </div>
</body>
</html>
`;

    const textContent = `
Welcome to ${organizationName} HRMS!

Dear ${employeeName},

Your official employee profile and HRMS account have been created.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
YOUR HRMS LOGIN CREDENTIALS & ACCESS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Official Login Email: ${toEmail}
• Official Employee ID: ${employeeCode}
• Temporary Login Password: ${temporaryPassword || '(Provided by HR administrator)'}
• HRMS Portal Access URL: ${appUrl}/login
• Mobile App Setup Center: ${resolvedDownloadUrl}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

⚠️ MANDATORY ACTION UPON FIRST LOGIN:
1. Open the mobile app or visit ${appUrl}/login
2. Sign in using your Official Email and the Temporary Password above
3. Right after you sign in, the app asks you to create your own password. You cannot continue until you do.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
MOBILE APP INSTALLATION (ANDROID & IPHONE)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Android Users:
  Download the production APK directly: ${appUrl}/jmk-hrms.apk
  Or open Chrome and tap "Install App" from the (⋮) menu.

• iPhone / iPad (iOS Users):
  1. Open Safari and visit: ${appUrl}/login
  2. Tap the Share button [↑] at the bottom of Safari
  3. Tap "Add to Home Screen" and tap "Add"
  (JMK HRMS installs on your iPhone with app icon and 1-tap punch in!)

App Installation Guide: ${resolvedDownloadUrl}

Alternative direct password establishment link:
${activationLink}

If you have any questions, please reach out to your HR department.
`;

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
        html: htmlContent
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
