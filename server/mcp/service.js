import { createHash } from 'node:crypto';
import { FieldValue, FieldPath, Timestamp } from 'firebase-admin/firestore';
import { DEFAULT_ATA, serializeAtaForFirestore, deserializeAtaFromFirestore } from '../../src/services/ataData.js';
import { getDefaultMeetingMode, filterMembersByAge } from '../../src/utils/meetingRules.js';
import { authorize } from './policy.js';
import { validateMutation, settings, id as idSchema } from './schemas.js';

const stable = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
const hash = value => createHash('sha256').update(stable(value)).digest('hex');
const revision = snap => snap.exists ? `${snap.updateTime.seconds}:${snap.updateTime.nanoseconds}` : null;
const domain = (resource, data) => resource === 'atas' ? deserializeAtaFromFirestore(data) : data;

export function resourceRef(db, unitId, resource, id) {
  idSchema.parse(unitId);
  idSchema.parse(id);
  const root = db.collection('units').doc(unitId);
  if (resource === 'unit') return root;
  return settings.has(resource) ? root.collection('settings').doc(resource) : root.collection(resource).doc(id);
}

export class EditService {
  constructor(db) { this.db = db; }

  async read(actor, { unitId, resource, id, after, limit = 25, ageGroup = '11+', includeInactive = false }) {
    authorize(actor, unitId, resource, 'read');
    if (id || resource === 'unit' || settings.has(resource)) {
      const snap = await resourceRef(this.db, unitId, resource, id || resource).get();
      return snap.exists ? { id: snap.id, revision: revision(snap), data: domain(resource, snap.data()) } : null;
    }
    let query = this.db.collection('units').doc(idSchema.parse(unitId)).collection(resource)
      .orderBy(FieldPath.documentId()).limit(limit);
    if (after) query = query.startAfter(idSchema.parse(after));
    const snap = await query.get();
    let items = snap.docs.map(d => ({ id: d.id, revision: revision(d), data: domain(resource, d.data()) }));
    if (resource === 'members') items = items.filter(i => (includeInactive || i.data.active !== false) && filterMembersByAge([i.data], ageGroup).length);
    return { items, nextCursor: snap.size === limit ? snap.docs.at(-1).id : null };
  }

  async change(actor, input, expectedHash = null, receiptId = null) {
    const edit = validateMutation(input);
    return this.db.runTransaction(async tx => {
      // Re-read permissions inside the same transaction as the mutation.
      const profile = await tx.get(this.db.collection('users').doc(actor.uid));
      if (!profile.exists) throw new Error('FORBIDDEN');
      const currentActor = { ...actor, ...profile.data(), scopes: actor.scopes, uid: actor.uid };
      authorize(currentActor, edit.unitId, edit.resource, edit.action);
      const receipt = receiptId ? this.db.collection('mcpReceipts').doc(idSchema.parse(receiptId)) : null;
      if (receipt) {
        const previous = await tx.get(receipt);
        if (previous.exists) {
          if (previous.data().uid !== actor.uid || previous.data().digest !== expectedHash) throw new Error('FORBIDDEN');
          return { applied: true, changed: previous.data().changed };
        }
      }
      const ref = resourceRef(this.db, edit.unitId, edit.resource, edit.id);
      const snap = await tx.get(ref);
      if (edit.action === 'create' ? snap.exists : !snap.exists) throw new Error('CONFLICT');
      const before = snap.exists ? domain(edit.resource, snap.data()) : null;
      let next = edit.action === 'delete' ? null : { ...before, ...edit.data };
      const changes = [];
      const versions = [{ path: ref.path, revision: revision(snap) }, { path: profile.ref.path, revision: revision(profile) }];
      const put = (target, data, old = null) => changes.push({ path: target.path, before: old, after: data });
      const read = async target => {
        const s = await tx.get(target);
        versions.push({ path: target.path, revision: revision(s) });
        return s;
      };
      const musicMemory = async () => {
        const memory = await read(ref.parent.parent.collection('settings').doc('memory'));
        if (memory.exists) return { regente: memory.data().regente || '', pianista: memory.data().pianista || '' };
        const recent = await tx.get(ref.parent.parent.collection('atas').where('status', '==', 'finalized').orderBy('data', 'desc').limit(5));
        const music = { regente: '', pianista: '' };
        for (const ata of recent.docs) {
          versions.push({ path: ata.ref.path, revision: revision(ata) });
          music.regente ||= ata.data().regente || '';
          music.pianista ||= ata.data().pianista || '';
        }
        return music;
      };
      if (edit.action === 'merge') {
        const target = await read(ref.parent.doc(edit.data.targetId));
        if (!target.exists || target.data().active === false) throw new Error('HOUSEHOLD_NOT_FOUND');
        const members = await tx.get(ref.parent.parent.collection('members').where('householdId', '==', edit.id).limit(201));
        if (members.size > 200) throw new Error('TOO_MANY_MEMBERS');
        for (const member of members.docs) {
          versions.push({ path: member.ref.path, revision: revision(member) });
          put(member.ref, { ...member.data(), householdId: target.id }, member.data());
        }
        next = { ...before, active: false };
      }
      if (edit.action === 'delete' && ['members', 'households'].includes(edit.resource)) {
        const queries = edit.resource === 'households'
          ? [ref.parent.parent.collection('members').where('householdId', '==', edit.id)]
          : [ref.parent.parent.collection('discourseInvites').where('memberId', '==', edit.id), ref.parent.parent.collection('speakerLog').where('memberId', '==', edit.id), ref.parent.parent.collection('attendance').where('presentMemberIds', 'array-contains', edit.id)];
        for (const query of queries) if (!(await tx.get(query.limit(1))).empty) throw new Error('HAS_REFERENCES');
      }
      if (edit.resource === 'atas' && next) {
        if (edit.action === 'create' || (edit.data.data && edit.data.data !== before?.data)) {
          const matching = await tx.get(ref.parent.where('data', '==', next.data).limit(1));
          if (!matching.empty) throw new Error('DUPLICATE_ATA_DATE');
        }
        if (edit.action === 'create') next = { ...DEFAULT_ATA, ...await musicMemory(), ...next, mode: next.mode || getDefaultMeetingMode(next.data), status: 'draft' };
        if (edit.action === 'finalize' && before.status !== 'finalized') {
          next.status = 'finalized';
          next.finalizedBy = actor.uid;
        }
        if (next.status === 'finalized' && stable(next) !== stable(before)) {
          const previousLogs = await tx.get(ref.parent.parent.collection('speakerLog').where('ataId', '==', edit.id).limit(101));
          if (previousLogs.size > 100) throw new Error('TOO_MANY_MEMBERS');
          const nextLogs = new Set();
          if (next.mode === 'disc') {
            for (const [index, row] of (next.rowsDisc || []).entries()) {
              if (!row[0]) continue;
              const logRef = ref.parent.parent.collection('speakerLog').doc(`${edit.id}_${index}`);
              const previousLog = await read(logRef);
              const member = await tx.get(ref.parent.parent.collection('members').where('name', '==', row[0]).limit(1));
              for (const m of member.docs) versions.push({ path: m.ref.path, revision: revision(m) });
              nextLogs.add(logRef.path);
              put(logRef, { ataId: edit.id, data: next.data, name: row[0], topic: row[1] || null, duration: Number(row[2]) || null, memberId: member.docs[0]?.id || null }, previousLog.exists ? previousLog.data() : null);
            }
          }
          for (const log of previousLogs.docs) {
            versions.push({ path: log.ref.path, revision: revision(log) });
            if (!nextLogs.has(log.ref.path)) put(log.ref, null, log.data());
          }
        }
        if (edit.data.sectionEnabled) next.sectionEnabled = { ...(before?.sectionEnabled || DEFAULT_ATA.sectionEnabled), ...edit.data.sectionEnabled };
        if (edit.data.rowsDisc) next.rowsDiscOwners = edit.data.rowsDisc.map(() => null);
      }
      if (edit.resource === 'atas' && edit.action === 'delete') {
        const logs = await tx.get(ref.parent.parent.collection('speakerLog').where('ataId', '==', edit.id).limit(101));
        if (logs.size > 100) throw new Error('TOO_MANY_MEMBERS');
        for (const log of logs.docs) {
          versions.push({ path: log.ref.path, revision: revision(log) });
          put(log.ref, null, log.data());
        }
      }
      if (['members', 'households'].includes(edit.resource) && next) {
        if (edit.action === 'create') next.active ??= true;
        if (next.householdId) {
          const household = await read(resourceRef(this.db, edit.unitId, 'households', next.householdId));
          if (!household.exists) throw new Error('HOUSEHOLD_NOT_FOUND');
        }
      }
      if (edit.resource === 'attendance' && next) {
        next.date = edit.id;
        const ids = [...new Set(next.presentMemberIds || [])];
        // Bound transaction reads/costs. Larger directories use multiple explicit edits.
        if (ids.length > 200) throw new Error('TOO_MANY_MEMBERS');
        for (const memberId of ids) {
          if (!(await read(resourceRef(this.db, edit.unitId, 'members', memberId))).exists) throw new Error('MEMBER_NOT_FOUND');
        }
        if (next.presentMemberIds || next.visitors) {
          next.presentMemberIds = ids;
          next.detailedTotal = ids.length + (next.visitors || []).reduce((sum, v) => sum + v.count, 0);
          next.detailedCountBy = actor.uid;
        }
        if (edit.data.simpleCount !== undefined) next.simpleCountBy = actor.uid;
      }
      if (edit.resource === 'discourseInvites') {
        if (next) {
          if (next.isExternal) {
            if (next.memberId || !next.memberName) throw new Error('INVITE_FIELDS_REQUIRED');
            next.memberId = null;
          } else {
            if (!next.memberId) throw new Error('MEMBER_NOT_FOUND');
            const member = await read(resourceRef(this.db, edit.unitId, 'members', next.memberId));
            if (!member.exists) throw new Error('MEMBER_NOT_FOUND');
            if (next.memberId !== before?.memberId && (member.data().active === false || !filterMembersByAge([member.data()], '11+').length)) throw new Error('INELIGIBLE_SPEAKER');
            next.memberName = member.data().name;
          }
          next.status ??= 'pendente';
        }
        // Include invite synchronization in the same atomic preview and commit.
        const dates = [...new Set([before?.dataAlvo, next?.dataAlvo].filter(Boolean))];
        const drafts = [];
        for (const date of dates) {
          const q = ref.parent.parent.collection('atas').where('data', '==', date).limit(2);
          const result = await tx.get(q);
          if (result.size > 1) throw new Error('DUPLICATE_ATA_DATE');
          let d = result.docs[0];
          let draftRef;
          let old = null;
          if (d) {
            versions.push({ path: d.ref.path, revision: revision(d) });
            if (d.data().status !== 'draft') continue;
            draftRef = d.ref;
            old = deserializeAtaFromFirestore(d.data());
          } else {
            if (date !== next?.dataAlvo) continue;
            draftRef = ref.parent.parent.collection('atas').doc(`mcp_${date}`);
            d = await read(draftRef);
            if (d.exists) throw new Error('CONFLICT');
          }
          let data = old ? { ...old } : { ...structuredClone(DEFAULT_ATA), data: date, mode: getDefaultMeetingMode(date), status: 'draft' };
          if (!old) {
            data = { ...data, ...await musicMemory() };
          }
          const rows = (data.rowsDisc || []).map(r => [...r]);
          const owners = [...(data.rowsDiscOwners || [])];
          const index = Number(before?.position) - 1;
          const active = next && ['aceito', 'concluido'].includes(next.status);
          if (before?.dataAlvo === date && index >= 0 && owners[index]?.linkedInviteId === edit.id && (!active || next.dataAlvo !== date || next.position !== before.position)) {
            rows[index] = ['', '', '']; owners[index] = null;
          }
          if (next?.dataAlvo === date && active && next.position) {
            const slot = next.position - 1;
            if (!rows[slot]?.some(Boolean) || owners[slot]?.linkedInviteId === edit.id) {
              while (rows.length <= slot) rows.push(['', '', '']);
              while (owners.length <= slot) owners.push(null);
              rows[slot] = [next.memberName, next.topic || '', next.duration ? String(next.duration) : ''];
              owners[slot] = { linkedInviteId: edit.id };
            }
          }
          data = { ...data, rowsDisc: rows, rowsDiscOwners: owners };
          if (stable(data) !== stable(old)) drafts.push({ ref: draftRef, data, old });
        }
        for (const d of drafts) put(d.ref, serializeAtaForFirestore(d.data), d.old && serializeAtaForFirestore(d.old));
      }
      if (stable(next) !== stable(before)) put(ref, edit.resource === 'atas' && next ? serializeAtaForFirestore(next) : next, edit.resource === 'atas' && before ? serializeAtaForFirestore(before) : before);
      const digest = hash({ edit, versions, changes });
      if (expectedHash && digest !== expectedHash) throw new Error('STALE_PREVIEW');
      if (expectedHash && changes.length) {
        for (const c of changes) {
          const target = this.db.doc(c.path);
          if (c.after === null) tx.delete(target);
          else tx.set(target, { ...c.after, updatedAt: FieldValue.serverTimestamp(), ...(!c.before ? { createdAt: FieldValue.serverTimestamp() } : {}), ...(edit.action === 'finalize' && c.path === ref.path ? { finalizedAt: FieldValue.serverTimestamp() } : {}) });
        }
        // No names, contact details, content, or credentials in audit records.
        tx.create(this.db.collection('mcpAudit').doc(), { uid: actor.uid, keyId: actor.keyId || null, unitId: edit.unitId, action: edit.action, resource: edit.resource, targetId: edit.id, digest, paths: changes.map(c => c.path), at: FieldValue.serverTimestamp() });
      }
      if (expectedHash && receipt && changes.length) tx.create(receipt, { uid: actor.uid, digest, changed: true, expiresAt: Timestamp.fromMillis(Date.now() + 600_000) });
      return { digest, changes, applied: Boolean(expectedHash), changed: changes.length > 0 };
    });
  }
}
