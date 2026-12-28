import crypto from 'crypto';
import { participantRepository } from './participants.repository.js';
import { userRepository } from '../users/users.repository.js';
import { teamRepository } from '../teams/teams.repository.js';
import { assignmentRepository } from '../assignments/assignments.repository.js';
import { hashPassword } from '../../utils/password.js';
import { ApiError } from '../../utils/ApiError.js';
import { env } from '../../config/env.js';
import { SYSTEM_ROLES } from '@codeathon/shared';
import { parseCsv } from '../../utils/csv.js';

const sanitizeParticipant = (p) => {
  if (!p) return p;
  const { plainPasswordPreview, password, ...safe } = p;
  return safe;
};

const getContestIdsArray = (p) => {
  const set = new Set();
  if (Array.isArray(p?.contestIds)) {
    p.contestIds.forEach((id) => {
      if (id) set.add(String(id));
    });
  }
  if (p?.contestId) {
    set.add(String(p.contestId));
  }
  return Array.from(set);
};

export class ParticipantsService {
  async getAllParticipants(options = {}) {
    let list = await participantRepository.find({});
    const allTeams = await teamRepository.find({});

    if (options.contestId && options.contestId !== 'all') {
      const cid = String(options.contestId);
      const assignments = await assignmentRepository.findByContest(cid);
      const assignedIds = new Set();
      for (const a of assignments) {
        if (a.participantId) assignedIds.add(String(a.participantId));
        if (a.teamId) {
          const team = allTeams.find((t) => String(t.id || t._id) === String(a.teamId));
          (team?.memberIds || []).forEach((mId) => assignedIds.add(String(mId)));
        }
      }

      list = list.filter((p) => {
        const pid = String(p.id || p._id || p.userId || '');
        const cIds = getContestIdsArray(p);
        return cIds.includes(cid) || assignedIds.has(pid);
      });
    }

    list = list.map((p) => {
      const team = p.teamId ? allTeams.find((t) => String(t.id) === String(p.teamId)) : null;
      return {
        ...p,
        contestIds: getContestIdsArray(p),
        teamName: team ? team.name : (p.teamName || null),
      };
    });
    if (options.search) {
      const q = options.search.toLowerCase();
      list = list.filter(
        (p) =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.rollNumber || '').toLowerCase().includes(q) ||
          (p.email || '').toLowerCase().includes(q)
      );
    }
    if (options.teamId) {
      list = list.filter((p) => p.teamId === options.teamId);
    }
    return list.map(sanitizeParticipant);
  }

  async getParticipantById(id) {
    const item = await participantRepository.findById(id);
    if (!item) throw ApiError.notFound('Participant not found');
    return sanitizeParticipant(item);
  }

  async createParticipant(data) {
    if (!data.email || !data.email.trim()) {
      throw ApiError.badRequest('Email address is required');
    }
    const emailLower = data.email.toLowerCase().trim();
    const targetContestId = data.contestId ? String(data.contestId).trim() : null;
    const initialContestIds = Array.isArray(data.contestIds)
      ? data.contestIds.map(String).filter(Boolean)
      : [];
    if (targetContestId && !initialContestIds.includes(targetContestId)) {
      initialContestIds.push(targetContestId);
    }

    // Auto-derive name from email if not provided
    let name = (data.name || '').trim();
    if (!name) {
      const emailUserPart = emailLower.split('@')[0].replace(/[._-]/g, ' ');
      name = emailUserPart.charAt(0).toUpperCase() + emailUserPart.slice(1);
    }

    // Auto-generate or derive rollNumber (Superset ID) if not provided
    const rawRollInput = (data.rollNumber || data.supersetId || data.employeeId || '').trim();
    const hasExplicitRoll = Boolean(rawRollInput);
    let rollUpper = rawRollInput.toUpperCase();
    if (!rollUpper) {
      rollUpper = ('EMP' + Math.floor(100000 + Math.random() * 900000)).toUpperCase();
    }

    const existingEmail = await userRepository.findByEmail(emailLower);
    const existingParticipant = await participantRepository.findByEmail(emailLower);
    const existingByRoll = hasExplicitRoll
      ? await participantRepository.findByRollNumber(rollUpper)
      : null;

    if (
      existingByRoll &&
      (!existingParticipant || String(existingByRoll.id) !== String(existingParticipant.id))
    ) {
      throw ApiError.conflict(
        `Duplicate Superset ID "${rollUpper}": already belongs to ${existingByRoll.name} (${existingByRoll.email}).`,
        'DUPLICATE_PARTICIPANT',
        { reason: 'superset_id', duplicate: sanitizeParticipant(existingByRoll) }
      );
    }

    if (existingParticipant) {
      const existingContestIds = getContestIdsArray(existingParticipant);
      const alreadyEnrolledInTarget = targetContestId
        ? existingContestIds.includes(targetContestId) ||
          (await assignmentRepository.isAssigned(targetContestId, existingParticipant.id))
        : true;

      if (alreadyEnrolledInTarget) {
        throw ApiError.conflict(
          targetContestId
            ? `Duplicate candidate: ${existingParticipant.name} (${emailLower}) is already registered in this contest.`
            : `Duplicate candidate: ${existingParticipant.name} (${emailLower}) already exists in the roster.`,
          'DUPLICATE_PARTICIPANT',
          {
            reason: targetContestId ? 'contest_duplicate' : 'global_duplicate',
            duplicate: sanitizeParticipant(existingParticipant),
          }
        );
      }

      const mergedContestIds = Array.from(new Set([...existingContestIds, ...initialContestIds]));
      const updated = await participantRepository.update(existingParticipant.id, {
        contestIds: mergedContestIds,
      });
      return {
        ...sanitizeParticipant(updated),
        alreadyExistedGlobally: true,
      };
    }

    if (existingEmail && existingEmail.role !== SYSTEM_ROLES.STUDENT) {
      throw ApiError.conflict(
        `Email "${emailLower}" belongs to a staff/admin account and cannot be registered as a candidate.`,
        'DUPLICATE_PARTICIPANT',
        { reason: 'staff_email' }
      );
    }

    let user = existingEmail;
    if (!user) {
      const plainPassword =
        data.password && data.password.trim().length >= 6
          ? data.password.trim()
          : env.DEFAULT_STUDENT_PASSWORD || crypto.randomBytes(9).toString('base64url');
      const hashedPassword = await hashPassword(plainPassword);

      // Create participant user login
      user = await userRepository.create({
        name,
        email: emailLower,
        rollNumber: rollUpper,
        password: hashedPassword,
        role: SYSTEM_ROLES.STUDENT,
        roleId: SYSTEM_ROLES.STUDENT,
        roleName: 'Student',
        isActive: true,
      });
    }

    const participant = await participantRepository.create({
      id: user.id,
      userId: user.id,
      rollNumber: rollUpper,
      name,
      email: emailLower,
      department: data.department || 'General',
      yearOrSemester: data.yearOrSemester || 'Final Year',
      teamId: data.teamId || null,
      contestIds: initialContestIds,
      createdForContestId: targetContestId || null,
    });

    return sanitizeParticipant(participant);
  }

  async bulkImportCsv(csvString, contestId = null) {
    const rows = parseCsv(csvString);
    if (!rows.length) {
      throw ApiError.badRequest('CSV content is empty or headers are missing. Required: email');
    }

    const scopedContestId = contestId && contestId !== 'all' ? String(contestId).trim() : null;

    const results = {
      imported: 0,
      skippedDuplicates: 0,
      duplicates: [],
      errors: [],
    };

    // Pre-calculate default student password hash ONCE for the entire batch
    const defaultPlainPassword = env.DEFAULT_STUDENT_PASSWORD || 'Hackpro@2026';
    const defaultHashedPassword = await hashPassword(defaultPlainPassword);

    // Pre-fetch all existing users & participants into memory maps for O(1) instant checking
    const allUsers = await userRepository.find({});
    const allParticipants = await participantRepository.find({});
    const existingContestAssignments = scopedContestId
      ? await assignmentRepository.findByContest(scopedContestId)
      : [];
    const assignedIdsInScopedContest = new Set(
      existingContestAssignments.map((a) => String(a.participantId)).filter(Boolean)
    );

    const existingUserMap = new Map();
    for (const u of allUsers) {
      if (u.email) existingUserMap.set(u.email.toLowerCase().trim(), u);
    }

    const existingParticipantMap = new Map();
    const existingParticipantByRollMap = new Map();
    for (const p of allParticipants) {
      if (p.email) existingParticipantMap.set(p.email.toLowerCase().trim(), p);
      if (p.rollNumber) existingParticipantByRollMap.set(p.rollNumber.toUpperCase().trim(), p);
    }

    const seenEmailsInCsv = new Set();
    const seenRollsInCsv = new Set();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        const email = (
          row.email ||
          row['Email'] ||
          row['EMAIL'] ||
          row['Email Address'] ||
          row['emailAddress'] ||
          row['Email ID'] ||
          row['email id'] ||
          row['Mail ID'] ||
          row['mail id'] ||
          row['MailId'] ||
          row['mailId'] ||
          row['Mail'] ||
          row['mail'] ||
          row['e-mail'] ||
          Object.values(row).find((v) => typeof v === 'string' && v.includes('@')) ||
          ''
        ).trim().toLowerCase();

        if (!email) {
          continue;
        }

        let name = (
          row.name ||
          row['Name'] ||
          row['NAME'] ||
          row['Candidate Name'] ||
          row['candidateName'] ||
          row['Student Name'] ||
          row['studentName'] ||
          row.fullName ||
          row['Full Name'] ||
          ''
        ).trim();

        if (!name) {
          const emailUserPart = email.split('@')[0].replace(/[._-]/g, ' ');
          name = emailUserPart.charAt(0).toUpperCase() + emailUserPart.slice(1);
        }

        let explicitRollUpper = (
          row.supersetId ||
          row.superset_id ||
          row['Superset ID'] ||
          row['Superset Id'] ||
          row['superset id'] ||
          row['SUPERSET ID'] ||
          row['Super Set ID'] ||
          row['super set id'] ||
          row['Super Set Id'] ||
          row.employeeId ||
          row['Employee ID'] ||
          row['EmployeeId'] ||
          row.empId ||
          row['Emp ID'] ||
          row.rollNumber ||
          row['Roll Number'] ||
          row.roll_no ||
          row['Roll No'] ||
          row.id ||
          ''
        ).trim().toUpperCase();

        // Check in-CSV duplicates first
        if (seenEmailsInCsv.has(email)) {
          results.skippedDuplicates++;
          results.duplicates.push({
            row: i + 2,
            name,
            email,
            rollNumber: explicitRollUpper || '—',
            reason: 'Duplicate email in uploaded CSV',
          });
          continue;
        }
        if (explicitRollUpper && seenRollsInCsv.has(explicitRollUpper)) {
          results.skippedDuplicates++;
          results.duplicates.push({
            row: i + 2,
            name,
            email,
            rollNumber: explicitRollUpper,
            reason: `Duplicate Superset ID (${explicitRollUpper}) in uploaded CSV`,
          });
          continue;
        }

        const existingByEmail = existingParticipantMap.get(email);
        const existingByRoll = explicitRollUpper
          ? existingParticipantByRollMap.get(explicitRollUpper)
          : null;

        if (
          existingByRoll &&
          (!existingByEmail || String(existingByRoll.id) !== String(existingByEmail.id))
        ) {
          seenEmailsInCsv.add(email);
          seenRollsInCsv.add(explicitRollUpper);
          results.skippedDuplicates++;
          results.duplicates.push({
            row: i + 2,
            id: existingByRoll.id,
            name,
            email,
            rollNumber: explicitRollUpper,
            reason: `Superset ID ${explicitRollUpper} already belongs to ${existingByRoll.email}`,
          });
          continue;
        }

        const rowContestId = (row.contestId || row['Contest ID'] || row['contest_id'] || scopedContestId || '').trim() || null;

        if (existingByEmail) {
          const existingCIds = getContestIdsArray(existingByEmail);
          const alreadyInScope = rowContestId
            ? existingCIds.includes(rowContestId) ||
              (rowContestId === scopedContestId && assignedIdsInScopedContest.has(String(existingByEmail.id)))
            : true;

          if (alreadyInScope) {
            seenEmailsInCsv.add(email);
            if (explicitRollUpper) seenRollsInCsv.add(explicitRollUpper);
            results.skippedDuplicates++;
            results.duplicates.push({
              row: i + 2,
              id: existingByEmail.id,
              name: existingByEmail.name,
              email,
              rollNumber: existingByEmail.rollNumber,
              reason: rowContestId ? 'Already registered in this contest' : 'Already exists in global roster',
            });
            continue;
          }
        }

        seenEmailsInCsv.add(email);
        if (explicitRollUpper) seenRollsInCsv.add(explicitRollUpper);

        let rollUpper = explicitRollUpper;
        if (!rollUpper) {
          rollUpper = ('EMP' + Math.floor(100000 + Math.random() * 900000)).toUpperCase();
        }

        const department = (row.department || row['Department'] || 'General').trim();
        const customPassword = (row.password || row['Password'] || '').trim();

        let hashedPassword = defaultHashedPassword;
        if (customPassword && customPassword.length >= 6) {
          hashedPassword = await hashPassword(customPassword);
        }

        // Check if user already exists
        let user = existingUserMap.get(email);
        if (!user) {
          user = await userRepository.create({
            name,
            email,
            rollNumber: rollUpper,
            password: hashedPassword,
            role: SYSTEM_ROLES.STUDENT,
            roleId: SYSTEM_ROLES.STUDENT,
            roleName: 'Student',
            isActive: true,
          });
          existingUserMap.set(email, user);
        } else if (user.role !== SYSTEM_ROLES.STUDENT) {
          results.skippedDuplicates++;
          results.duplicates.push({
            row: i + 2,
            name,
            email,
            rollNumber: rollUpper,
            reason: 'Email belongs to a staff/admin account',
          });
          continue;
        }

        // Check if participant already exists (not yet linked to rowContestId)
        let participant = existingParticipantMap.get(email);
        if (!participant) {
          participant = await participantRepository.create({
            id: user.id,
            userId: user.id,
            rollNumber: rollUpper,
            name,
            email,
            department,
            yearOrSemester: 'Final Year',
            teamId: null,
            contestIds: rowContestId ? [rowContestId] : [],
            createdForContestId: rowContestId || null,
          });
          existingParticipantMap.set(email, participant);
          existingParticipantByRollMap.set(rollUpper.toUpperCase(), participant);
        } else {
          const existingCIds = getContestIdsArray(participant);
          const mergedCIds = rowContestId && !existingCIds.includes(rowContestId)
            ? [...existingCIds, rowContestId]
            : existingCIds;
          const contestChanged = mergedCIds.length !== existingCIds.length;

          if (contestChanged) {
            await participantRepository.update(participant.id, {
              contestIds: mergedCIds,
            });
            participant.contestIds = mergedCIds;
          }
        }

        results.imported++;
      } catch (err) {
        results.errors.push({ row: i + 2, error: err.message });
      }
    }

    return results;
  }

  async deleteAllParticipants(contestId = null) {
    const scopedContestId = contestId && contestId !== 'all' ? String(contestId).trim() : null;
    const allParticipants = await participantRepository.find({});

    if (scopedContestId) {
      const assignments = await assignmentRepository.findByContest(scopedContestId);
      const assignedIds = new Set(assignments.map((a) => String(a.participantId || '')));
      let removedCount = 0;

      for (const a of assignments) {
        if (a.participantId && a.id) {
          await assignmentRepository.delete(a.id);
        }
      }

      for (const p of allParticipants) {
        const pid = String(p.id || p._id || p.userId);
        const cIds = getContestIdsArray(p);
        if (!cIds.includes(scopedContestId) && !assignedIds.has(pid)) continue;

        const remaining = cIds.filter((id) => id !== scopedContestId);
        if (remaining.length === 0 && p.createdForContestId === scopedContestId) {
          await participantRepository.delete(p.id || p._id);
          await userRepository.delete(pid);
        } else if (cIds.includes(scopedContestId)) {
          await participantRepository.update(p.id || p._id, { contestIds: remaining });
        }
        removedCount++;
      }

      return {
        deletedCount: removedCount,
        message: `Successfully removed ${removedCount} candidate records from this contest.`,
      };
    }

    const participantIds = allParticipants.map((p) => String(p.id || p._id || p.userId));

    for (const p of allParticipants) {
      await participantRepository.delete(p.id || p._id);
    }

    for (const pId of participantIds) {
      await userRepository.delete(pId);
    }

    return {
      deletedCount: participantIds.length,
      message: `Successfully deleted all ${participantIds.length} candidate records.`,
    };
  }

  async updateParticipant(id, updates) {
    const item = await participantRepository.findById(id);
    if (!item) throw ApiError.notFound('Participant not found');

    if (updates.name || updates.department || updates.teamId !== undefined) {
      await participantRepository.update(id, {
        ...(updates.name ? { name: updates.name } : {}),
        ...(updates.department ? { department: updates.department } : {}),
        ...(updates.teamId !== undefined ? { teamId: updates.teamId } : {}),
      });
      await userRepository.update(id, {
        ...(updates.name ? { name: updates.name } : {}),
      });
    }

    return sanitizeParticipant(await participantRepository.findById(id));
  }

  async deleteParticipant(id, contestId = null) {
    const item = await participantRepository.findById(id);
    if (!item) throw ApiError.notFound('Participant not found');

    const scopedContestId = contestId && contestId !== 'all' ? String(contestId).trim() : null;
    if (scopedContestId) {
      const existingAssignment = await assignmentRepository.findOne({ contestId: scopedContestId, participantId: id });
      if (existingAssignment) {
        await assignmentRepository.delete(existingAssignment.id);
      }
      const cIds = getContestIdsArray(item);
      const remaining = cIds.filter((c) => c !== scopedContestId);
      if (remaining.length === 0 && item.createdForContestId === scopedContestId) {
        await participantRepository.delete(id);
        await userRepository.delete(id);
      } else if (cIds.includes(scopedContestId)) {
        await participantRepository.update(id, { contestIds: remaining });
      }
      return true;
    }

    await participantRepository.delete(id);
    await userRepository.delete(id);
    return true;
  }
}

export const participantsService = new ParticipantsService();
