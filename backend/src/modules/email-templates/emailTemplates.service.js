import { emailTemplatesRepository } from './emailTemplates.repository.js';
import { ApiError } from '../../utils/ApiError.js';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const HACKPRO_LOGO_URL = 'https://contest.hackpro.in/logo.png';
const PRODUCTION_PORTAL_URL = 'https://contest.hackpro.in/login';

export function resolveCandidatePortalUrl(configuredUrl) {
  const raw = String(configuredUrl || '').trim();
  if (raw && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(raw)) {
    const clean = raw.replace(/\/+$/, '');
    return clean.endsWith('/login') ? clean : `${clean}/login`;
  }
  return PRODUCTION_PORTAL_URL;
}

export function wrapWithHackproEmailLayout({ headline = '', bodyHtml = '', footerEmail = '' }) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(headline || 'HACKPRO Assessment')}</title>
</head>
<body style="margin:0;padding:28px 12px;background-color:#EEF2F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#1E293B;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#EEF2F6;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#FFFFFF;border-radius:14px;border:1px solid #E2E8F0;overflow:hidden;box-shadow:0 6px 20px -4px rgba(15,23,42,0.08);">
          <!-- Top Gradient Bar -->
          <tr>
            <td style="height:5px;line-height:5px;font-size:0;background:#3760F8;background:linear-gradient(90deg,#06B6D4 0%,#3760F8 58%,#0F172A 100%);">&nbsp;</td>
          </tr>
          <!-- Centered Brand Logo Header -->
          <tr>
            <td align="center" style="padding:26px 32px 22px 32px;background-color:#FFFFFF;border-bottom:1px solid #E2E8F0;">
              <img src="${HACKPRO_LOGO_URL}" alt="HACKPRO" height="52" style="display:block;margin:0 auto;height:52px;width:auto;max-width:200px;border:0;outline:none;text-decoration:none;" />
            </td>
          </tr>
          <!-- Main Content -->
          <tr>
            <td style="padding:30px 34px 28px 34px;font-size:14px;line-height:1.7;color:#334155;">
              ${headline ? `<h2 style="margin:0 0 18px 0;font-size:17px;font-weight:800;color:#0F172A;line-height:1.35;">${escapeHtml(headline)}</h2>` : ''}
              ${bodyHtml}
              <!-- Clean Signature Footer -->
              <div style="margin-top:28px;padding-top:18px;border-top:1px solid #E2E8F0;font-size:12px;color:#475569;line-height:1.6;">
                <p style="margin:0;color:#64748B;">Regards,</p>
                <p style="margin:2px 0 0 0;font-weight:800;color:#0F172A;">HACKPRO Assessment Team</p>
                ${
                  footerEmail
                    ? `<p style="margin:10px 0 0 0;font-size:11px;color:#94A3B8;">Sent to <strong style="color:#64748B;">${escapeHtml(footerEmail)}</strong> &bull; &copy; ${year} HACKPRO</p>`
                    : `<p style="margin:10px 0 0 0;font-size:11px;color:#94A3B8;">&copy; ${year} HACKPRO Assessment Platform</p>`
                }
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const TEMPLATE_EXTRA_FIELDS = [
  'companyName',
  'assessmentDate',
  'startTime',
  'endTime',
  'durationText',
  'supportedOs',
  'sebGuideUrl',
  'sebDownloadUrl',
  'supportEmail',
  'supportPhone',
  'supportUrl',
  'companyWebsite',
];

function extractExtraFields(data = {}) {
  const out = {};
  for (const key of TEMPLATE_EXTRA_FIELDS) {
    if (data[key] !== undefined) {
      out[key] = String(data[key] ?? '').trim();
    }
  }
  return out;
}

function formatIstDate(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatIstTime(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export class EmailTemplatesService {
  async getAll() {
    const all = await emailTemplatesRepository.find({});
    return all
      .map((t) => ({ ...t, id: String(t.id || t._id) }))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  async getById(id) {
    const tpl = await emailTemplatesRepository.findById(id);
    if (!tpl) throw ApiError.notFound('Email template not found');
    return tpl;
  }

  async findByTemplateIdOrId(ref) {
    if (!ref) return null;
    return (await emailTemplatesRepository.findByTemplateId(ref)) || (await emailTemplatesRepository.findById(ref));
  }

  async create(data) {
    const cleanId = String(data.templateId || '').trim().toUpperCase();
    const dup = await emailTemplatesRepository.findByTemplateId(cleanId);
    if (dup) {
      throw ApiError.conflict(`Email template ID "${cleanId}" already exists`);
    }
    const now = new Date().toISOString();
    return emailTemplatesRepository.create({
      templateId: cleanId,
      subject: data.subject.trim(),
      content: data.content,
      ...extractExtraFields(data),
      createdAt: now,
      updatedAt: now,
    });
  }

  async update(id, data) {
    const existing = await emailTemplatesRepository.findById(id);
    if (!existing) throw ApiError.notFound('Email template not found');
    const cleanUpdates = { ...data, ...extractExtraFields(data), updatedAt: new Date().toISOString() };
    if (data.templateId) {
      const cleanId = String(data.templateId).trim().toUpperCase();
      const dup = await emailTemplatesRepository.findByTemplateId(cleanId);
      if (dup && String(dup.id || dup._id) !== String(id)) {
        throw ApiError.conflict(`Email template ID "${cleanId}" already exists`);
      }
      cleanUpdates.templateId = cleanId;
    }
    return emailTemplatesRepository.update(id, cleanUpdates);
  }

  async delete(id) {
    const existing = await emailTemplatesRepository.findById(id);
    if (!existing) throw ApiError.notFound('Email template not found');
    return emailTemplatesRepository.delete(id);
  }

  /**
   * Renders an admin-authored email template with candidate, contest, SEB & support placeholders.
   * Never interpolates batchCode so batch codes stay undisclosed until live start.
   */
  renderTemplate(template, vars = {}) {
    const resolvedPortal = resolveCandidatePortalUrl(vars.portalUrl);
    const durationNum = Number(vars.durationMinutes) || 60;

    const companyName = String(vars.companyName || template.companyName || 'Hackpro Partner').trim();
    const assessmentTitle = String(vars.assessmentTitle || 'Technical Assessment').trim();
    const candidateName = String(vars.candidateName || 'Candidate').trim();
    const assessmentDate = String(
      vars.assessmentDate || template.assessmentDate || formatIstDate(vars.contestStartTime) || 'As Scheduled'
    ).trim();
    const startTime = String(
      vars.startTime || template.startTime || formatIstTime(vars.contestStartTime) || 'As Scheduled'
    ).trim();
    const endTime = String(
      vars.endTime || template.endTime || formatIstTime(vars.contestEndTime) || 'As Scheduled'
    ).trim();
    const durationText = String(vars.durationText || template.durationText || `${durationNum} Minutes`).trim();
    const supportedOs = String(
      vars.supportedOs || template.supportedOs || 'Windows 10 / 11 (64-bit) or macOS 12+'
    ).trim();
    const sebGuideUrl = String(
      vars.sebGuideUrl || template.sebGuideUrl || 'https://contest.hackpro.in/seb-setup'
    ).trim();
    const sebDownloadUrl = String(
      vars.sebDownloadUrl || template.sebDownloadUrl || 'https://safeexambrowser.org/download_en.html'
    ).trim();
    const supportEmail = String(vars.supportEmail || template.supportEmail || 'support@hackpro.in').trim();
    const supportPhone = String(vars.supportPhone || template.supportPhone || 'Available via Support Portal').trim();
    const supportUrl = String(vars.supportUrl || template.supportUrl || 'https://contest.hackpro.in').trim();
    const companyWebsite = String(vars.companyWebsite || template.companyWebsite || 'https://hackpro.in').trim();
    const email = String(vars.email || '').trim();
    const password = String(vars.password || '').trim();

    const safeReplacements = {
      // Curly brace placeholders
      '{{candidateName}}': candidateName,
      '{{companyName}}': companyName,
      '{{assessmentTitle}}': assessmentTitle,
      '{{contestTitle}}': assessmentTitle,
      '{{assessmentDate}}': assessmentDate,
      '{{startTime}}': startTime,
      '{{endTime}}': endTime,
      '{{durationMinutes}}': String(durationNum),
      '{{duration}}': durationText,
      '{{email}}': email,
      '{{password}}': password,
      '{{portalUrl}}': resolvedPortal,
      '{{supportedOs}}': supportedOs,
      '{{sebGuideUrl}}': sebGuideUrl,
      '{{sebDownloadUrl}}': sebDownloadUrl,
      '{{supportEmail}}': supportEmail,
      '{{supportPhone}}': supportPhone,
      '{{supportUrl}}': supportUrl,
      '{{companyWebsite}}': companyWebsite,
      // Square bracket aliases (matching user's exact invitation draft!)
      '[Candidate Name]': candidateName,
      '[Company Name]': companyName,
      '[Assessment Name]': assessmentTitle,
      '[Date]': assessmentDate,
      '[Start Time]': startTime,
      '[End Time]': endTime,
      '[Duration]': durationText,
      '[Candidate Email]': email,
      '[Unique Password]': password,
      '[Supported OS]': supportedOs,
      '[SEB Installation Guide URL]': sebGuideUrl,
      '[SEB Download URL]': sebDownloadUrl,
      '[Support Email]': supportEmail,
      '[Support Contact Number]': supportPhone,
      '[Technical Support URL]': supportUrl,
      '[Company Website]': companyWebsite,
    };

    const rawContent = String(template.content || '');
    const looksLikeHtml = /<(p|div|table|tr|td|br|h[1-6]|ul|ol|li|strong|em|a|span|html|body)\b/i.test(rawContent);

    let subject = String(template.subject || 'Assessment Invitation');
    let body = rawContent;
    for (const [token, val] of Object.entries(safeReplacements)) {
      subject = subject.split(token).join(val);
      body = body.split(token).join(looksLikeHtml ? escapeHtml(val) : val);
    }

    const formattedBody = looksLikeHtml
      ? body
      : escapeHtml(body)
          .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#3760F8;text-decoration:underline;font-weight:600;">$1</a>')
          .replace(/\r?\n/g, '<br />');

    const credentialBlock = password
      ? `
      <div style="margin-top:20px;padding:16px 20px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">
        <p style="margin:0 0 8px 0;font-size:11px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:0.6px;">Candidate Portal Credentials</p>
        <p style="margin:4px 0;font-size:13px;color:#0F172A;"><strong>Portal Login URL:</strong> <a href="${resolvedPortal}" style="color:#3760F8;font-weight:600;">${resolvedPortal}</a></p>
        <p style="margin:4px 0;font-size:13px;color:#0F172A;"><strong>Registered Email:</strong> <code style="font-family:monospace;">${escapeHtml(email)}</code></p>
        <p style="margin:4px 0;font-size:13px;color:#0F172A;"><strong>Unique Portal Password:</strong> <code style="background:#EEF2FF;color:#3730A3;padding:2px 8px;border-radius:6px;font-weight:700;font-family:monospace;">${escapeHtml(password)}</code></p>
        <p style="margin:10px 0 0 0;font-size:12px;color:#64748B;"><em>Note: Your Batch Code will be announced right before the assessment starts. Enter Email + Password + Batch Code on login.</em></p>
      </div>`
      : '';

    const hasInlinePassword = password && body.includes(password);
    const bodyHtml = `
      <div style="font-size:14px;line-height:1.7;color:#334155;">${formattedBody}</div>
      ${hasInlinePassword ? '' : credentialBlock}
    `;

    const htmlContent = wrapWithHackproEmailLayout({
      headline: subject,
      bodyHtml,
      footerEmail: email,
    });

    return { subject, htmlContent };
  }
}

export const emailTemplatesService = new EmailTemplatesService();
