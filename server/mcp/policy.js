import { createHash } from 'node:crypto';

export const identityKey = (issuer, subject) => createHash('sha256').update(JSON.stringify([issuer, subject])).digest('hex');

// Deliberately stricter than public reads: AI clients always need unit membership.
// Admin SDK bypasses rules, so every operation must pass this policy.
export function authorize(actor, unitId, resource, action) {
  const { role, scopes } = actor;
  if (actor.keyId && actor.unitId !== unitId) throw new Error('FORBIDDEN');
  if (!['user', 'counter', 'admin', 'music', 'superadmin'].includes(role)) throw new Error('FORBIDDEN');
  if (actor.unitId !== unitId && role !== 'superadmin') throw new Error('FORBIDDEN');
  if (!scopes.includes('ata:read')) throw new Error('INSUFFICIENT_SCOPE');
  if (role === 'counter' && resource !== 'attendance') throw new Error('FORBIDDEN');
  if (action === 'read') return;
  if (role === 'music' || !scopes.includes('ata:write')) throw new Error('FORBIDDEN');
  if (resource === 'speakerLog' && action === 'update') throw new Error('FORBIDDEN');
  if (['unit', 'leaders'].includes(resource) && !['admin', 'superadmin'].includes(role)) throw new Error('FORBIDDEN');
  if (action === 'delete') {
    if (!scopes.includes('ata:delete')) throw new Error('INSUFFICIENT_SCOPE');
    if (!['members', 'households', 'leaders', 'unit', 'memory', 'calendar', 'recognitions', 'visitors', 'discourseTopics'].includes(resource) && role !== 'superadmin') throw new Error('FORBIDDEN');
    // Avoid orphaning unit trees or erasing authoritative settings via AI.
    if (resource === 'unit') throw new Error('FORBIDDEN');
  }
}
