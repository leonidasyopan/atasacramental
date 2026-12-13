import { z } from 'zod';

export const id = z.string().regex(/^[\p{L}\p{N}_@.+-]{1,128}$/u).refine(v => v !== '.' && v !== '..');
const text = z.string().trim().max(5000);
const name = z.string().trim().min(1).max(200);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(`${v}T12:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === v;
});
const rows = z.array(z.array(text).max(6)).max(100);
const partial = shape => z.object(shape).strict().partial();
export const resources = {
  members: partial({ name, active: z.boolean(), householdId: id.nullable(), householdRole: z.enum(['head', 'spouse', 'child', 'other']), age: z.number().int().min(0).max(130).nullable(), birthDate: date.nullable(), phone: text, email: z.union([z.string().email().max(254), z.literal('')]), gender: z.enum(['M', 'F']).nullable() }),
  households: partial({ name, displayName: name, headNames: text, address: text, phone: text, email: text, active: z.boolean() }),
  leaders: partial({ name, calling: text, phone: text, order: z.number().int().min(0).max(1000) }),
  unit: partial({ name, stake: text, type: text }),
  memory: partial({ regente: text, pianista: text }),
  discourseTopics: partial({ topics: z.array(name).max(300) }),
  recognitions: partial({ recognitions: z.array(z.object({ name, calling: text }).strict()).max(300) }),
  visitors: partial({ visitors: z.array(z.object({ name, count: z.number().int().min(1).max(10000) }).strict()).max(300) }),
  calendar: partial({ autoGeneralConference: z.boolean(), specialSundays: z.array(z.object({ date, type: z.enum(['stake_conference', 'general_conference', 'other', 'no_meeting']), title: text, notes: text }).strict()).max(100) }),
  attendance: partial({ simpleCount: z.number().int().min(0).max(100000), presentMemberIds: z.array(id).max(2000), visitors: z.array(z.object({ description: name, count: z.number().int().min(1).max(10000) }).strict()).max(300) }),
  discourseInvites: partial({ memberId: id.nullable(), memberName: name, isExternal: z.boolean(), dataAlvo: date, position: z.number().int().min(1).max(20).nullable(), topic: text.nullable(), duration: z.number().min(0).max(180).nullable(), status: z.enum(['pendente', 'aceito', 'recusado', 'concluido']), notes: text.nullable() }),
  speakerLog: partial({ data: date, name, memberId: id.nullable(), topic: text.nullable(), duration: z.number().min(0).max(180).nullable() }),
  atas: partial({
    data: date, mode: z.enum(['test', 'disc']),
    ...Object.fromEntries(['frequencia', 'presidida', 'presididaOutro', 'dirigida', 'dirigidaOutro', 'regente', 'pianista', 'hAberNum', 'oracao1', 'anuncios', 'hSacrNum', 'bencaoPao', 'bencaoAgua', 'conviteTest', 'obsTest', 'numMusResp', 'numMusTitulo', 'hEncNum', 'oracaoEnc'].map(k => [k, text])),
    ...Object.fromEntries(['rowsRec', 'rowsApoios', 'rowsOrd', 'rowsConf', 'rowsBencao', 'rowsDisc'].map(k => [k, rows])),
    sectionEnabled: partial(Object.fromEntries(['abertura', 'apoios', 'ordenacoes', 'confirmacoes', 'bencao', 'assinaturas'].map(k => [k, z.boolean()]))),
  }),
};
export const resource = z.enum(Object.keys(resources));
export const mutation = z.object({ unitId: id, resource, id, action: z.enum(['create', 'update', 'delete', 'finalize', 'merge']), data: z.record(z.string(), z.unknown()).default({}) }).strict();
export const settings = new Set(['memory', 'discourseTopics', 'recognitions', 'visitors', 'calendar']);

export function validateMutation(input) {
  const value = mutation.parse(input);
  if (value.action === 'finalize' && value.resource !== 'atas') throw new Error('INVALID_ACTION');
  if (value.action === 'merge') {
    if (value.resource !== 'households') throw new Error('INVALID_ACTION');
    value.data = z.object({ targetId: id }).strict().parse(value.data);
    if (value.data.targetId === value.id) throw new Error('CONFLICT');
  } else if (['delete', 'finalize'].includes(value.action)) {
    if (Object.keys(value.data).length) throw new Error('INVALID_DATA');
  } else {
    value.data = resources[value.resource].parse(value.data);
    if (!Object.keys(value.data).length) throw new Error('EMPTY_CHANGE');
    if (value.action === 'create') {
      if (['members', 'households', 'leaders', 'unit'].includes(value.resource) && !value.data.name) throw new Error('NAME_REQUIRED');
      if (value.resource === 'atas' && !value.data.data) throw new Error('DATE_REQUIRED');
      if (value.resource === 'discourseInvites' && ((!value.data.memberId && !(value.data.isExternal && value.data.memberName)) || !value.data.dataAlvo)) throw new Error('INVITE_FIELDS_REQUIRED');
      if (value.resource === 'speakerLog' && (!value.data.name || !value.data.data)) throw new Error('DATE_REQUIRED');
    }
  }
  if (value.resource === 'attendance') date.parse(value.id);
  if (settings.has(value.resource) && value.id !== value.resource) throw new Error('INVALID_SETTINGS_ID');
  if (value.resource === 'unit' && value.id !== value.unitId) throw new Error('INVALID_UNIT_ID');
  return value;
}
