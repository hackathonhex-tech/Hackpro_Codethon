import { emailTemplatesRepository } from './emailTemplates.repository.js';
import { ApiError } from '../../utils/ApiError.js';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
      createdAt: now,
      updatedAt: now,
    });
  }

  async update(id, data) {
    const existing = await emailTemplatesRepository.findById(id);
    if (!existing) throw ApiError.notFound('Email template not found');
    const cleanUpdates = { ...data, updatedAt: new Date().toISOString() };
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
   * Renders an admin-authored email template with candidate & credentials placeholders.
   * Never interpolates batchCode so batch codes stay undisclosed until live start.
   */
  renderTemplate(template, vars = {}) {
    const replacements = {
      '{{candidateName}}': String(vars.candidateName || 'Candidate'),
      '{{assessmentTitle}}': String(vars.assessmentTitle || 'Technical Assessment'),
      '{{contestTitle}}': String(vars.assessmentTitle || 'Technical Assessment'),
      '{{email}}': String(vars.email || ''),
      '{{password}}': String(vars.password || ''),
      '{{portalUrl}}': String(vars.portalUrl || ''),
      '{{durationMinutes}}': String(vars.durationMinutes || 60),
    };

    const rawContent = String(template.content || '');
    const looksLikeHtml = /<(p|div|table|tr|td|br|h[1-6]|ul|ol|li|strong|em|a|span|html|body)\b/i.test(rawContent);

    let subject = String(template.subject || 'Assessment Invitation');
    let body = rawContent;
    for (const [token, val] of Object.entries(replacements)) {
      subject = subject.split(token).join(val);
      body = body.split(token).join(looksLikeHtml ? escapeHtml(val) : val);
    }

    const formattedBody = looksLikeHtml
      ? body
      : escapeHtml(body).replace(/\r?\n/g, '<br />');

    const credentialBlock = vars.password
      ? `
      <div style="margin-top:20px;padding:16px 20px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">
        <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.5px;">Candidate Portal Credentials</p>
        <p style="margin:4px 0;font-size:14px;color:#0F172A;"><strong>Portal Link:</strong> <a href="${replacements['{{portalUrl}}']}" style="color:#3760F8;">${replacements['{{portalUrl}}']}</a></p>
        <p style="margin:4px 0;font-size:14px;color:#0F172A;"><strong>Email:</strong> <code>${escapeHtml(vars.email)}</code></p>
        <p style="margin:4px 0;font-size:14px;color:#0F172A;"><strong>Unique Password:</strong> <code style="background:#EEF2FF;color:#3730A3;padding:2px 8px;border-radius:6px;font-weight:700;">${escapeHtml(vars.password)}</code></p>
        <p style="margin:8px 0 0 0;font-size:12px;color:#64748B;"><em>Note: Your Batch Code will be shared right before the assessment starts. Enter Email + Password + Batch Code on login.</em></p>
      </div>`
      : '';

    const htmlContent = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0F172A;">
  <div style="max-width:620px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:28px 32px;">
    <div style="font-size:14px;line-height:1.65;color:#1E293B;">${formattedBody}</div>
    ${body.includes(String(vars.password || '__NONE__')) ? '' : credentialBlock}
  </div>
</body>
</html>`;

    return { subject, htmlContent };
  }
}

export const emailTemplatesService = new EmailTemplatesService();
