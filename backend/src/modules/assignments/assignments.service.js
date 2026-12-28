import { assignmentRepository } from './assignments.repository.js';
import { participantRepository } from '../participants/participants.repository.js';
import { teamRepository } from '../teams/teams.repository.js';
import { attemptRepository } from '../attempts/attempts.repository.js';
import { answerRepository } from '../attempts/answers.repository.js';
import { submissionRepository } from '../submissions/submissions.repository.js';
import { attendanceRepository } from '../attendance/attendance.repository.js';
import { invitationsService } from '../invitations/invitations.service.js';
import { sebLaunchTokenRepository } from '../seb/sebLaunchToken.repository.js';
import { userRepository } from '../users/users.repository.js';

export class AssignmentsService {
  /**
   * Check whether a candidate user is currently enrolled (individually or via team)
   * in the given contest, checking both user.userId and linked participant.id/teamId.
   */
  async isUserEnrolled(contestId, user) {
    const cid = String(contestId || '');
    const userId = user?.userId || user?.id;
    const email = user?.email ? String(user.email).trim().toLowerCase() : null;

    if (!cid) return false;

    if (userId && (await assignmentRepository.isAssigned(cid, String(userId), null))) {
      return true;
    }

    let participant = userId ? await participantRepository.findById(String(userId)) : null;
    if (!participant && email) {
      participant = await participantRepository.findByEmail(email);
    }

    if (!participant) return false;

    const teamId = participant.teamId ? String(participant.teamId) : null;
    const pId = String(participant.id || participant._id || '');
    if (pId && (await assignmentRepository.isAssigned(cid, pId, teamId))) {
      return true;
    }
    if (participant.userId && (await assignmentRepository.isAssigned(cid, String(participant.userId), teamId))) {
      return true;
    }
    if (teamId && (await assignmentRepository.isAssigned(cid, '__team_only__', teamId))) {
      return true;
    }

    return false;
  }
  async getAssignmentsByContest(contestId) {
    const list = await assignmentRepository.findByContest(contestId);
    const allParticipants = await participantRepository.find({});
    const allTeams = await teamRepository.find({});

    const validList = [];
    for (const a of list) {
      let participant = null;
      let team = null;
      if (a.participantId) {
        participant = allParticipants.find((p) => p.id === a.participantId) || null;
      }
      if (a.teamId) {
        team = allTeams.find((t) => t.id === a.teamId) || null;
      }
      // If candidate/team was deleted, remove the stale assignment
      if (!participant && !team) {
        if (a.id) assignmentRepository.delete(a.id).catch(() => {});
        continue;
      }
      validList.push({
        ...a,
        participant,
        team,
      });
    }

    return validList;
  }

  async assign(contestId, participantIds = [], teamIds = [], options = {}) {
    const created = [];
    const duplicateParticipants = [];
    const newlyAssignedIds = [];
    const existingAssignments = await assignmentRepository.findByContest(contestId);
    const existingParticipantSet = new Set(
      existingAssignments.map((a) => String(a.participantId)).filter(Boolean)
    );
    const existingTeamSet = new Set(
      existingAssignments.map((a) => String(a.teamId)).filter(Boolean)
    );

    const allLookupIds = Array.from(
      new Set([
        ...existingParticipantSet,
        ...participantIds.map((id) => String(id)).filter(Boolean),
      ])
    );

    const participantMap = new Map();
    if (allLookupIds.length > 0) {
      const BATCH = 200;
      for (let i = 0; i < allLookupIds.length; i += BATCH) {
        const slice = allLookupIds.slice(i, i + BATCH);
        const found = await participantRepository.find({ id: { $in: slice } });
        for (const row of found) {
          if (row?.id) participantMap.set(String(row.id), row);
          if (row?._id) participantMap.set(String(row._id), row);
        }
      }
    }

    const enrolledEmails = new Set();
    const enrolledRolls = new Set();
    for (const existingId of existingParticipantSet) {
      const existingP = participantMap.get(String(existingId));
      if (existingP?.email) enrolledEmails.add(String(existingP.email).toLowerCase().trim());
      if (existingP?.rollNumber) enrolledRolls.add(String(existingP.rollNumber).toUpperCase().trim());
    }

    const now = new Date().toISOString();
    const toCreate = [];

    for (const pId of participantIds) {
      const sId = String(pId);
      const p = participantMap.get(sId) || null;
      const pEmail = p?.email ? String(p.email).toLowerCase().trim() : '';
      const pRoll = p?.rollNumber ? String(p.rollNumber).toUpperCase().trim() : '';

      const duplicateById = existingParticipantSet.has(sId);
      const duplicateByEmail = Boolean(pEmail && enrolledEmails.has(pEmail));
      const duplicateByRoll = Boolean(pRoll && enrolledRolls.has(pRoll));

      if (duplicateById || duplicateByEmail || duplicateByRoll) {
        duplicateParticipants.push({
          id: sId,
          participantId: sId,
          name: p?.name || 'Candidate',
          email: p?.email || '',
          rollNumber: p?.rollNumber || '',
          reason: duplicateById
            ? 'Already assigned to this contest'
            : duplicateByEmail
            ? `Duplicate email (${p.email}) already assigned`
            : `Duplicate Superset ID (${p.rollNumber}) already assigned`,
        });
        continue;
      }

      existingParticipantSet.add(sId);
      if (pEmail) enrolledEmails.add(pEmail);
      if (pRoll) enrolledRolls.add(pRoll);
      newlyAssignedIds.push(sId);
      toCreate.push({ sId, p });
    }

    const WRITE_CHUNK = 25;
    for (let i = 0; i < toCreate.length; i += WRITE_CHUNK) {
      const slice = toCreate.slice(i, i + WRITE_CHUNK);
      const createdSlice = await Promise.all(
        slice.map(async ({ sId, p }) => {
          const item = await assignmentRepository.create({
            contestId,
            participantId: sId,
            teamId: null,
            assignedAt: now,
          });
          if (p) {
            const existingCIds = Array.isArray(p.contestIds) ? p.contestIds.map(String) : [];
            if (!existingCIds.includes(String(contestId))) {
              await participantRepository
                .update(p.id || sId, {
                  contestIds: [...existingCIds, String(contestId)],
                })
                .catch(() => {});
            }
          }
          return item;
        })
      );
      created.push(...createdSlice);
    }

    for (const tId of teamIds) {
      const sId = String(tId);
      if (!existingTeamSet.has(sId)) {
        const item = await assignmentRepository.create({
          contestId,
          participantId: null,
          teamId: sId,
          assignedAt: now,
        });
        existingTeamSet.add(sId);
        created.push(item);
      }
    }

    let invitationResult = null;
    if (options.sendInvitation && newlyAssignedIds.length > 0) {
      try {
        invitationResult = await invitationsService.sendInvitations(contestId, options.user, {
          participantIds: newlyAssignedIds,
          templateId: options.templateId || null,
        });
      } catch (err) {
        invitationResult = {
          total: newlyAssignedIds.length,
          successful: 0,
          failed: newlyAssignedIds.length,
          error: err.message || 'Failed to dispatch invitation emails',
        };
      }
    }

    if (options.sendInvitation || options.includeMeta) {
      return {
        assignments: created,
        invitationResult,
        skippedDuplicates: duplicateParticipants.length,
        duplicateParticipants,
      };
    }

    return created;
  }

  async unassign(contestId, participantId = null, teamId = null) {
    const cid = String(contestId);
    if (participantId) {
      const pIdStr = String(participantId);
      const participant = await participantRepository.findById(pIdStr);
      const linkedUser = participant?.email
        ? await userRepository.findByEmail(String(participant.email).toLowerCase())
        : await userRepository.findById(pIdStr);

      const candidateIds = Array.from(
        new Set(
          [pIdStr, participant?.id, participant?.userId, linkedUser?.id]
            .filter(Boolean)
            .map(String)
        )
      );

      for (const id of candidateIds) {
        await assignmentRepository.deleteMany({ contestId: cid, participantId: id });
      }

      // Clean up attempts, answers, submissions, attendance, and SEB launch tokens for all linked IDs
      for (const id of candidateIds) {
        const attempt = await attemptRepository.findByContestAndUser(cid, id);
        if (attempt) {
          await attemptRepository.delete(attempt.id);
          await answerRepository.deleteMany({ attemptId: attempt.id });
          await submissionRepository.deleteMany({ attemptId: attempt.id });
        }
        const att = await attendanceRepository.findByContestAndUser(cid, id);
        if (att) await attendanceRepository.delete(att.id);
        await sebLaunchTokenRepository.deleteMany({ contestId: cid, userId: id });
      }
    }
    if (teamId) {
      const tIdStr = String(teamId);
      await assignmentRepository.deleteMany({ contestId: cid, teamId: tIdStr });
      const team = await teamRepository.findById(tIdStr);
      for (const mId of team?.memberIds || []) {
        await sebLaunchTokenRepository.deleteMany({ contestId: cid, userId: String(mId) });
      }
    }
    return true;
  }
}

export const assignmentsService = new AssignmentsService();
