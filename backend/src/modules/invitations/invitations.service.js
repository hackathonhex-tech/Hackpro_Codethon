import crypto from 'crypto';
import { invitationLogRepository } from './invitationLog.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { participantRepository } from '../participants/participants.repository.js';
import { assignmentRepository } from '../assignments/assignments.repository.js';
import { teamRepository } from '../teams/teams.repository.js';
import { userRepository } from '../users/users.repository.js';
import { auditRepository } from '../audit/audit.repository.js';
import {
  emailTemplatesService,
  resolveCandidatePortalUrl,
  wrapWithHackproEmailLayout,
} from '../email-templates/emailTemplates.service.js';
import { hashPassword } from '../../utils/password.js';
import { SYSTEM_ROLES } from '@codeathon/shared';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';

function generatePortalPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(8);
  let token = '';
  for (let i = 0; i < 8; i++) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return `HP@${token}`;
}

export class InvitationsService {
  async prepareCandidatePortalCredentials(participant) {
    const email = String(participant?.email || '').trim().toLowerCase();
    if (!email) return null;

    const user = await userRepository.findByEmail(email);
    const isStaff =
      user &&
      user.role !== SYSTEM_ROLES.STUDENT &&
      user.role !== 'candidate' &&
      user.role !== 'participant';
    if (isStaff) {
      return null;
    }

    const plainPassword = generatePortalPassword();
    const passwordHash = await hashPassword(plainPassword);

    return {
      plainPassword,
      passwordHash,
      existingUser: user,
      createPayload: user
        ? null
        : {
            id: participant.userId || participant.participantId || participant.id,
            name: participant.name || email.split('@')[0],
            email,
            rollNumber:
              participant.rollNumber && participant.rollNumber !== '—'
                ? participant.rollNumber
                : `EMP${Math.floor(100000 + Math.random() * 900000)}`,
            password: passwordHash,
            role: SYSTEM_ROLES.STUDENT,
            roleId: SYSTEM_ROLES.STUDENT,
            roleName: 'Student',
            isActive: true,
          },
    };
  }

  async commitCandidatePortalCredentials(prepared) {
    if (!prepared) return;
    if (prepared.existingUser) {
      await userRepository.update(prepared.existingUser.id || prepared.existingUser._id, {
        password: prepared.passwordHash,
        isActive: true,
      });
    } else if (prepared.createPayload) {
      await userRepository.create(prepared.createPayload);
    }
  }

  async provisionCandidatePortalPassword(participant) {
    const prepared = await this.prepareCandidatePortalCredentials(participant);
    if (!prepared) return null;
    await this.commitCandidatePortalCredentials(prepared);
    return prepared.plainPassword;
  }

  /**
   * Generate an improvised, high-impact, bulletproof HTML email for candidate contest invitations.
   * Uses 100% inline CSS and table layout for full compatibility across Gmail, Outlook, Apple Mail, and mobile clients.
   * NOTE: Never includes batchCode — batch codes are shared live right before the assessment starts.
   */
  generateInvitationHtml({ candidateName, email, portalPassword, contestTitle, portalUrl, durationMinutes }) {
    const cleanName = candidateName || 'Candidate';
    const cleanContest = contestTitle || 'Technical Assessment';
    const cleanUrl = resolveCandidatePortalUrl(portalUrl || env.STUDENT_PORTAL_URL);
    const cleanDuration = Number(durationMinutes) || 60;

    const bodyHtml = `
      <p style="font-size:15px;font-weight:700;color:#0F172A;margin:0 0 10px 0;">
        Dear ${cleanName},
      </p>
      <p style="font-size:14px;line-height:1.65;color:#475569;margin:0 0 20px 0;">
        You have been enrolled to participate in <strong>${cleanContest}</strong>. Review your credentials below and sign in when your assessment begins.
      </p>

      <!-- Credentials & Details Card -->
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;margin-bottom:20px;overflow:hidden;">
        <tr>
          <td style="padding:12px 18px;border-bottom:1px solid #E2E8F0;font-size:13px;">
            <strong style="color:#64748B;">Assessment:</strong> <span style="color:#0F172A;font-weight:700;">${cleanContest}</span>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 18px;border-bottom:1px solid #E2E8F0;font-size:13px;">
            <strong style="color:#64748B;">Duration:</strong> <span style="color:#3760F8;font-weight:700;">${cleanDuration} Minutes</span>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 18px;border-bottom:1px solid #E2E8F0;font-size:13px;">
            <strong style="color:#64748B;">Portal URL:</strong> <a href="${cleanUrl}" style="color:#3760F8;font-weight:600;text-decoration:underline;">${cleanUrl}</a>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 18px;${portalPassword ? 'border-bottom:1px solid #E2E8F0;' : ''}font-size:13px;">
            <strong style="color:#64748B;">Registered Email:</strong> <code style="font-family:monospace;color:#0F172A;font-weight:700;">${email}</code>
          </td>
        </tr>
        ${
          portalPassword
            ? `<tr>
          <td style="padding:12px 18px;font-size:13px;">
            <strong style="color:#64748B;">Unique Portal Password:</strong>
            <code style="background:#EEF2FF;color:#3730A3;padding:2px 8px;border-radius:6px;font-weight:800;font-family:monospace;">${portalPassword}</code>
          </td>
        </tr>`
            : ''
        }
      </table>

      <div style="background-color:#EEF2FF;border:1px dashed #6366F1;border-radius:12px;padding:14px 18px;margin-bottom:20px;text-align:center;">
        <p style="margin:0;font-size:12px;font-weight:800;color:#4338CA;text-transform:uppercase;letter-spacing:0.8px;">
          Live Batch Code Notice
        </p>
        <p style="margin:4px 0 0 0;font-size:13px;color:#1E293B;font-weight:600;">
          Your Batch Code will be announced right before the assessment starts. Enter Email + Unique Password + Batch Code on login.
        </p>
      </div>

      <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#0F172A;">Login Steps:</p>
      <ol style="margin:0 0 18px 0;padding-left:18px;font-size:13px;color:#334155;line-height:1.7;">
        <li>Open <a href="${cleanUrl}" style="color:#3760F8;font-weight:600;">${cleanUrl}</a> in Google Chrome or Microsoft Edge.</li>
        <li>Enter your Registered Email and Unique Portal Password above.</li>
        <li>Enter the Batch Code announced by your coordinator to enter the assessment.</li>
      </ol>
    `;

    return wrapWithHackproEmailLayout({
      headline: `Assessment Invitation: ${cleanContest}`,
      bodyHtml,
      footerEmail: email,
    });
  }

  /**
   * Send single invitation via Brevo SMTP API
   */
  async sendSingleEmail({
    toEmail,
    toName,
    portalPassword,
    contestTitle,
    portalUrl,
    durationMinutes,
    contestStartTime = null,
    contestEndTime = null,
    customTemplate = null,
  }) {
    const apiKey = env.BREVO_API_KEY;
    const senderEmail = env.BREVO_SENDER_EMAIL;

    if (!apiKey || !senderEmail) {
      throw ApiError.badRequest('Email service is not configured. Set BREVO_API_KEY and BREVO_SENDER_EMAIL in backend/.env.');
    }

    let subject = `[Invitation] Assessment Access: ${contestTitle}`;
    let htmlContent = '';

    if (customTemplate) {
      const rendered = emailTemplatesService.renderTemplate(customTemplate, {
        candidateName: toName,
        assessmentTitle: contestTitle,
        email: toEmail,
        password: portalPassword || '',
        portalUrl,
        durationMinutes,
        contestStartTime,
        contestEndTime,
      });
      subject = rendered.subject;
      htmlContent = rendered.htmlContent;
    } else {
      htmlContent = this.generateInvitationHtml({
        candidateName: toName,
        email: toEmail,
        portalPassword,
        contestTitle,
        portalUrl,
        durationMinutes,
      });
    }

    const payload = {
      sender: {
        name: 'HACKPRO Assessment',
        email: senderEmail,
      },
      to: [
        {
          email: toEmail,
          name: toName || 'Candidate',
        },
      ],
      subject,
      htmlContent,
    };

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const resJson = await response.json();

    if (!response.ok) {
      throw new Error(resJson.message || `Brevo API error (${response.status})`);
    }

    return resJson.messageId || 'msg_' + Date.now();
  }

  /**
   * Get all participants assigned to a contest with their live invitation status
   */
  async getContestParticipantsWithInvitationStatus(contestId, query = {}) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    const assignments = await assignmentRepository.findByContest(contestId);
    const allParticipants = await participantRepository.find({});
    const allTeams = await teamRepository.find({});
    const logs = await invitationLogRepository.findByContest(contestId);

    // Identify all assigned participant IDs
    const assignedParticipantIds = new Set();
    const teamMap = new Map();
    allTeams.forEach((t) => teamMap.set(t.id || t._id, t));

    for (const a of assignments) {
      if (a.participantId) {
        assignedParticipantIds.add(String(a.participantId));
      }
      if (a.teamId) {
        const team = teamMap.get(a.teamId);
        if (team && Array.isArray(team.memberIds)) {
          team.memberIds.forEach((mId) => assignedParticipantIds.add(String(mId)));
        }
      }
    }

    const logMap = new Map();
    const logRank = { delivered: 3, failed: 2, pending: 1 };
    logs.forEach((log) => {
      const pid = String(log.participantId || '');
      if (!pid) return;
      const prev = logMap.get(pid);
      if (!prev || (logRank[log.status] || 0) >= (logRank[prev.status] || 0)) {
        logMap.set(pid, log);
      }
    });

    // Strictly match the same contest roster scoping as Live Attendance:
    // assigned participants OR contestIds includes contestId OR matching batchCode,
    // deduplicated by normalized email / rollNumber / ID.
    const cidStr = String(contestId);
    const contestBatchLower = String(contest.batchCode || '').trim().toLowerCase();
    const matchedParticipants = allParticipants.filter((p) => {
      const pids = [p.id, p.userId, p._id].filter(Boolean).map(String);
      const cIds = Array.isArray(p.contestIds) ? p.contestIds.map(String) : [];
      const pBatch = String(p.batchCode || '').trim().toLowerCase();
      return (
        pids.some((id) => assignedParticipantIds.has(id)) ||
        cIds.includes(cidStr) ||
        (contestBatchLower && pBatch && pBatch === contestBatchLower)
      );
    });

    const seenKeys = new Set();
    const targetParticipants = [];
    for (const p of matchedParticipants) {
      const normEmail = String(p.email || '').trim().toLowerCase();
      const normRoll = String(p.rollNumber || '').trim().replace(/^EMP/i, '').toLowerCase();
      const pid = String(p.id || p.userId || p._id || '');
      const key =
        (normEmail && normEmail !== '—' && `email:${normEmail}`) ||
        (normRoll && normRoll !== '—' && `roll:${normRoll}`) ||
        `id:${pid}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      targetParticipants.push(p);
    }

    const list = targetParticipants.map((p) => {
      const pid = String(p.id || p.userId || p._id);
      const candidateIds = [p.id, p.userId, p._id].filter(Boolean).map(String);
      let log = null;
      for (const id of candidateIds) {
        const found = logMap.get(id);
        if (found && (!log || (logRank[found.status] || 0) >= (logRank[log.status] || 0))) {
          log = found;
        }
      }

      return {
        participantId: pid,
        name: p.name || 'Candidate',
        email: p.email,
        rollNumber: p.rollNumber || '—',
        department: p.department || '—',
        college: p.college || '—',
        batchCode: contest.batchCode || '—',
        invitationStatus: log?.status || 'pending', // 'pending' | 'delivered' | 'failed'
        lastSentAt: log?.sentAt || null,
        errorMsg: log?.errorMsg || null,
      };
    });

    const total = list.length;
    const delivered = list.filter((item) => item.invitationStatus === 'delivered').length;
    const failed = list.filter((item) => item.invitationStatus === 'failed').length;
    const pending = total - delivered - failed;

    // Optional server-side filtering & pagination
    let filtered = list;
    const statusFilter = String(query.status || '').trim().toLowerCase();
    if (statusFilter && statusFilter !== 'all') {
      filtered = filtered.filter((item) => item.invitationStatus === statusFilter);
    }
    const searchQ = String(query.search || '').trim().toLowerCase();
    if (searchQ) {
      filtered = filtered.filter((item) =>
        (item.name && item.name.toLowerCase().includes(searchQ)) ||
        (item.email && item.email.toLowerCase().includes(searchQ)) ||
        (item.rollNumber && item.rollNumber.toLowerCase().includes(searchQ))
      );
    }

    const totalFiltered = filtered.length;
    let paginatedList = filtered;
    let pagination = {
      page: 1,
      limit: totalFiltered || 10,
      total: totalFiltered,
      totalPages: 1,
    };

    if (query.page || query.limit) {
      const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
      const limit = Math.min(200, Math.max(1, parseInt(query.limit || '10', 10) || 10));
      const skip = (page - 1) * limit;
      paginatedList = filtered.slice(skip, skip + limit);
      pagination = {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
      };
    }

    return {
      contest: {
        id: contest.id,
        title: contest.title,
        batchCode: contest.batchCode,
        durationMinutes: contest.durationMinutes,
        startTime: contest.startTime,
        endTime: contest.endTime,
        portalUrl: resolveCandidatePortalUrl(env.STUDENT_PORTAL_URL),
      },
      stats: {
        total,
        delivered,
        pending,
        failed,
      },
      participants: paginatedList,
      pagination,
    };
  }

  /**
   * Send invitations to all or selected participants for a contest
   */
  async sendInvitations(contestId, user, { participantIds = null, templateId = null } = {}) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    const customTemplate = templateId
      ? await emailTemplatesService.findByTemplateIdOrId(templateId)
      : null;

    const data = await this.getContestParticipantsWithInvitationStatus(contestId);
    let targets = data.participants;

    if (participantIds && Array.isArray(participantIds) && participantIds.length > 0) {
      const idSet = new Set(participantIds.map(String));
      targets = targets.filter((p) => idSet.has(String(p.participantId)));
    }

    if (targets.length === 0) {
      throw ApiError.badRequest('No eligible participants found to send invitations.');
    }

    if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) {
      throw ApiError.badRequest(
        'Email service is not configured. Set BREVO_API_KEY and BREVO_SENDER_EMAIL in backend/.env.'
      );
    }

    const portalUrl = resolveCandidatePortalUrl(env.STUDENT_PORTAL_URL);
    let successCount = 0;
    let failCount = 0;
    const results = [];

    // Send in controlled concurrent chunks of 5 for optimal speed and API rate-limit adherence
    const CONCURRENCY = 5;
    for (let i = 0; i < targets.length; i += CONCURRENCY) {
      const chunk = targets.slice(i, i + CONCURRENCY);
      await Promise.all(
        chunk.map(async (p) => {
          try {
            // Prepare credentials in memory first; persist password ONLY after Brevo confirms delivery
            const prepared = await this.prepareCandidatePortalCredentials(p);
            const messageId = await this.sendSingleEmail({
              toEmail: p.email,
              toName: p.name,
              portalPassword: prepared?.plainPassword || '',
              contestTitle: contest.title,
              portalUrl,
              durationMinutes: contest.durationMinutes,
              contestStartTime: contest.startTime,
              contestEndTime: contest.endTime,
              customTemplate,
            });

            await this.commitCandidatePortalCredentials(prepared);

            await invitationLogRepository.upsertLog(contestId, p.participantId, {
              email: p.email,
              name: p.name,
              rollNumber: p.rollNumber,
              batchCode: contest.batchCode || '—',
              templateId: customTemplate?.templateId || 'DEFAULT',
              status: 'delivered',
              messageId,
              errorMsg: null,
              sentAt: new Date().toISOString(),
            });

            successCount++;
            results.push({ participantId: p.participantId, email: p.email, status: 'delivered', messageId });
          } catch (err) {
            logger.error(`Failed to send invitation to ${p.email}:`, err);
            const errorMsg = err.message || 'Unknown delivery failure';

            await invitationLogRepository.upsertLog(contestId, p.participantId, {
              email: p.email,
              name: p.name,
              rollNumber: p.rollNumber,
              batchCode: contest.batchCode || '—',
              templateId: customTemplate?.templateId || 'DEFAULT',
              status: 'failed',
              messageId: null,
              errorMsg,
              sentAt: new Date().toISOString(),
            });

            failCount++;
            results.push({ participantId: p.participantId, email: p.email, status: 'failed', error: errorMsg });
          }
        })
      );
    }

    // Log action to audit logs
    try {
      await auditRepository.create({
        userId: user?.userId || 'admin',
        userName: user?.name || 'Administrator',
        action: 'invitations.sent',
        resource: 'contest_invitations',
        resourceId: contestId,
        metadata: {
          total: targets.length,
          successful: successCount,
          failed: failCount,
        },
      });
    } catch (auditErr) {
      logger.warn(`Failed to record audit log for invitations: ${auditErr.message}`);
    }

    return {
      total: targets.length,
      successful: successCount,
      failed: failCount,
      results,
    };
  }

  /**
   * Resend failed invitations for a contest
   */
  async resendFailedInvitations(contestId, user) {
    const data = await this.getContestParticipantsWithInvitationStatus(contestId);
    const failedParticipants = data.participants.filter((p) => p.invitationStatus === 'failed');

    if (failedParticipants.length === 0) {
      return { total: 0, successful: 0, failed: 0, message: 'No failed invitations to resend.' };
    }

    const failedIds = failedParticipants.map((p) => p.participantId);
    return this.sendInvitations(contestId, user, { participantIds: failedIds });
  }
}

export const invitationsService = new InvitationsService();
