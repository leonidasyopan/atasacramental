// @vitest-environment node
import { EditService } from './service.js';
import { authorize } from './policy.js';
import { validateMutation } from './schemas.js';
import { createAdminFirestoreMock } from '../../test/harness/adminFirestore.js';

const actor = { uid: 'u', unitId: 'a', role: 'user', scopes: ['ata:read', 'ata:write', 'ata:delete'] };
const base = { 'users/u': { role: 'user', unitId: 'a' } };
const edit = (resource, id, data = {}, action = 'update') => ({ unitId: 'a', resource, id, action, data });
const setup = extra => {
  const mock = createAdminFirestoreMock({ ...base, ...extra });
  return { ...mock, service: new EditService(mock.db) };
};

describe('MCP authorization and input boundaries', () => {
  it('rejects cross-unit access, missing scopes, read-only roles and privilege edits', () => {
    for (const [who, unit, resource, action] of [
      [actor, 'b', 'members', 'read'], [{ ...actor, scopes: [] }, 'a', 'members', 'read'],
      [{ ...actor, role: 'music' }, 'a', 'atas', 'update'], [actor, 'a', 'leaders', 'update'],
      [{ ...actor, role: 'counter' }, 'a', 'members', 'read'], [actor, 'a', 'atas', 'delete'],
      [{ ...actor, role: 'unknown' }, 'a', 'members', 'read'],
    ]) expect(() => authorize(who, unit, resource, action)).toThrow();
    expect(() => authorize({ ...actor, role: 'counter' }, 'a', 'attendance', 'update')).not.toThrow();
  });
  it('rejects path injection, unknown fields, metadata and impossible dates', () => {
    for (const value of [edit('members', '../x', { name: 'A' }), edit('members', 'm', { role: 'superadmin' }), edit('atas', 'x', { status: 'finalized' }), edit('atas', 'x', { data: '2026-02-30' }), edit('memory', 'other', { regente: 'A' }), edit('attendance', '2026-01-01', { simpleCount: -1 })]) {
      expect(() => validateMutation(value)).toThrow();
    }
  });
});

describe('MCP transactional changes', () => {
  it('previews without writes, rejects stale data and refreshes authorization', async () => {
    const { service, store, set } = setup({ 'units/a/members/m': { name: 'A' } });
    const input = edit('members', 'm', { name: 'B' });
    const preview = await service.change(actor, input);
    expect(store.size).toBe(2);
    expect(store.get('units/a/members/m').data.name).toBe('A');
    set('units/a/members/m', { name: 'Concurrent edit' });
    await expect(service.change(actor, input, preview.digest, 'receipt')).rejects.toThrow('STALE_PREVIEW');
    set('users/u', { role: 'music', unitId: 'a' });
    await expect(service.change(actor, input)).rejects.toThrow('FORBIDDEN');
  });
  it('commits atomically with a metadata-only audit and replay receipt', async () => {
    const { service, store } = setup({ 'units/a/members/m': { name: 'A' } });
    const input = edit('members', 'm', { name: 'B' });
    const preview = await service.change(actor, input);
    await service.change(actor, input, preview.digest, 'once');
    const version = store.get('units/a/members/m').version;
    await service.change(actor, input, preview.digest, 'once');
    expect(store.get('units/a/members/m').version).toBe(version);
    const audits = [...store.entries()].filter(([path]) => path.startsWith('mcpAudit/'));
    expect(audits).toHaveLength(1);
    expect(audits[0][1].data).not.toHaveProperty('data');
    expect(audits[0][1].data).not.toHaveProperty('name');
  });
  it('does not write unchanged fields', async () => {
    const { service, store } = setup({ 'units/a/members/m': { name: 'A' } });
    const input = edit('members', 'm', { name: 'A' });
    const preview = await service.change(actor, input);
    expect(preview.changes).toEqual([]);
    await service.change(actor, input, preview.digest);
    expect(store.size).toBe(2);
  });
  it('preserves defaults and first-Sunday mode using shared domain data', async () => {
    const { service } = setup();
    const preview = await service.change(actor, edit('atas', 'sunday', { data: '2026-12-06' }, 'create'));
    expect(preview.changes[0].after).toMatchObject({ mode: 'test', status: 'draft', sectionEnabled: { abertura: true, apoios: false, ordenacoes: false, confirmacoes: false, bencao: false, assinaturas: false } });
  });
  it('finalizes and writes speaker history in a single transaction, then no-ops', async () => {
    const { service, store } = setup({
      'units/a/atas/s': { data: '2026-12-13', mode: 'disc', status: 'draft', rowsDisc: [{ c0: 'Ana', c1: 'Fé', c2: '10' }] },
      'units/a/members/m': { name: 'Ana' },
    });
    const input = edit('atas', 's', {}, 'finalize');
    const preview = await service.change(actor, input);
    expect(preview.changes).toHaveLength(2);
    await service.change(actor, input, preview.digest);
    expect(store.get('units/a/atas/s').data.status).toBe('finalized');
    expect(store.get('units/a/speakerLog/s_0').data.memberId).toBe('m');
    expect((await service.change(actor, input)).changes).toHaveLength(0);
  });
  it('syncs accepted invites and preserves manually owned speaker slots', async () => {
    const { service, store } = setup({
      'units/a/members/m': { name: 'Ana', active: true },
      'units/a/atas/s': { data: '2026-12-13', status: 'draft', mode: 'test', rowsDisc: [{ c0: 'Manual', c1: '', c2: '' }], rowsDiscOwners: [null] },
    });
    const input = edit('discourseInvites', 'i', { memberId: 'm', dataAlvo: '2026-12-13', position: 1, status: 'aceito' }, 'create');
    const preview = await service.change(actor, input);
    expect(preview.changes).toHaveLength(1);
    await service.change(actor, input, preview.digest);
    expect(store.get('units/a/atas/s').data.rowsDisc[0].c0).toBe('Manual');
    expect(store.get('units/a/atas/s').data.mode).toBe('test');
  });
  it('creates invite draft atomically with music memory and clears owned slots on refusal', async () => {
    const { service, store } = setup({ 'units/a/members/m': { name: 'Ana' }, 'units/a/settings/memory': { regente: 'R', pianista: '' } });
    const input = edit('discourseInvites', 'i', { memberId: 'm', dataAlvo: '2026-12-06', position: 1, status: 'aceito' }, 'create');
    const preview = await service.change(actor, input);
    await service.change(actor, input, preview.digest);
    expect(store.get('units/a/atas/mcp_2026-12-06').data).toMatchObject({ mode: 'test', regente: 'R', pianista: '', rowsDiscOwners: [{ linkedInviteId: 'i' }] });
    const refused = edit('discourseInvites', 'i', { status: 'recusado' });
    const p = await service.change(actor, refused);
    await service.change(actor, refused, p.digest);
    expect(store.get('units/a/atas/mcp_2026-12-06').data.rowsDisc[0].c0).toBe('');
  });
  it('excludes children and inactive members by default, includes unknown ages and preserves inactive invite owners', async () => {
    const { service, store, set } = setup({ 'units/a/members/a': { name: 'Adult' }, 'units/a/members/b': { name: 'Child', age: 10 }, 'units/a/members/c': { name: 'Inactive', active: false } });
    expect((await service.read(actor, { unitId: 'a', resource: 'members' })).items.map(i => i.id)).toEqual(['a']);
    await expect(service.change(actor, edit('discourseInvites', 'i', { memberId: 'b', dataAlvo: '2026-12-13' }, 'create'))).rejects.toThrow('INELIGIBLE_SPEAKER');
    set('units/a/discourseInvites/i', { memberId: 'c', dataAlvo: '2026-12-13', status: 'pendente' });
    const input = edit('discourseInvites', 'i', { topic: 'Fé' });
    const preview = await service.change(actor, input);
    await service.change(actor, input, preview.digest);
    expect(store.get('units/a/discourseInvites/i').data.memberId).toBe('c');
  });
  it('computes detailed attendance and rejects foreign-unit members', async () => {
    const { service } = setup({ 'units/a/members/m': { name: 'Ana' } });
    const preview = await service.change(actor, edit('attendance', '2026-12-13', { presentMemberIds: ['m', 'm'], visitors: [{ description: 'Visita', count: 2 }] }, 'create'));
    expect(preview.changes[0].after).toMatchObject({ detailedTotal: 3, presentMemberIds: ['m'] });
    await expect(service.change(actor, edit('attendance', '2026-12-13', { presentMemberIds: ['foreign'] }, 'create'))).rejects.toThrow('MEMBER_NOT_FOUND');
  });
  it('supports external speakers without creating a fake member', async () => {
    const { service } = setup();
    const preview = await service.change(actor, edit('discourseInvites', 'external', { memberId: null, memberName: 'Visitante', isExternal: true, dataAlvo: '2026-12-13', topic: null, notes: null }, 'create'));
    expect(preview.changes.at(-1).after).toMatchObject({ memberId: null, isExternal: true, memberName: 'Visitante' });
  });
  it('blocks deleting referenced members and households instead of leaving orphan records', async () => {
    const { service } = setup({ 'units/a/members/m': { name: 'Ana', householdId: 'h' }, 'units/a/households/h': { name: 'Família' }, 'units/a/attendance/2026-12-13': { presentMemberIds: ['m'] } });
    await expect(service.change(actor, edit('members', 'm', {}, 'delete'))).rejects.toThrow('HAS_REFERENCES');
    await expect(service.change(actor, edit('households', 'h', {}, 'delete'))).rejects.toThrow('HAS_REFERENCES');
  });
  it('does not reuse an approved preview when a dependent draft changes', async () => {
    const { service, set } = setup({ 'units/a/members/m': { name: 'Ana' }, 'units/a/atas/s': { data: '2026-12-13', status: 'draft', mode: 'disc', rowsDisc: [] } });
    const input = edit('discourseInvites', 'i', { memberId: 'm', dataAlvo: '2026-12-13', position: 1, status: 'aceito' }, 'create');
    const preview = await service.change(actor, input);
    set('units/a/atas/s', { data: '2026-12-13', status: 'draft', mode: 'disc', rowsDisc: [{ c0: 'Outra pessoa' }] });
    await expect(service.change(actor, input, preview.digest, 'receipt')).rejects.toThrow('STALE_PREVIEW');
  });
  it('updates finalized speaker history without leaving duplicate historical entries', async () => {
    const { service, store } = setup({ 'units/a/atas/s': { data: '2026-12-13', mode: 'disc', status: 'finalized', rowsDisc: [{ c0: 'Antes' }] }, 'units/a/speakerLog/legacy': { ataId: 's', name: 'Antes' } });
    const input = edit('atas', 's', { rowsDisc: [['Depois', 'Tema', '5']] });
    const preview = await service.change(actor, input);
    await service.change(actor, input, preview.digest);
    expect(store.has('units/a/speakerLog/legacy')).toBe(false);
    expect(store.get('units/a/speakerLog/s_0').data.name).toBe('Depois');
  });
  it('merges families atomically and preserves member IDs and attendance history', async () => {
    const { service, store } = setup({ 'units/a/households/source': { name: 'Origem', active: true }, 'units/a/households/target': { name: 'Destino', active: true }, 'units/a/members/m': { name: 'Ana', householdId: 'source' } });
    const input = edit('households', 'source', { targetId: 'target' }, 'merge');
    const preview = await service.change(actor, input);
    expect(store.get('units/a/members/m').data.householdId).toBe('source');
    expect(preview.changes).toHaveLength(2);
    await service.change(actor, input, preview.digest, 'merge-receipt');
    expect(store.get('units/a/members/m').data.householdId).toBe('target');
    expect(store.get('units/a/households/source').data.active).toBe(false);
    expect(store.get('units/a/households/target').data.name).toBe('Destino');
  });
});
