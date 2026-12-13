import { useState } from 'react';

export default function McpKeyForm({ availableScopes, activeCount, maxActiveKeys, busy, locked, onCreate }) {
  const [label, setLabel] = useState('');
  const [access, setAccess] = useState('read');
  const [allowDelete, setAllowDelete] = useState(false);
  const [days, setDays] = useState(90);
  const full = activeCount >= maxActiveKeys;
  const effectiveAccess = availableScopes.includes('ata:write') ? access : 'read';
  const effectiveDelete = effectiveAccess === 'write' && availableScopes.includes('ata:delete') && allowDelete;
  async function submit(event) {
    event.preventDefault();
    if (busy || full || locked) return;
    if (await onCreate({ label: label.trim(), access: effectiveAccess, allowDelete: effectiveDelete, days })) setLabel('');
  }
  return (
    <form className="mcp-key-form" onSubmit={submit}>
      <div className="mcp-field">
        <label htmlFor="mcp-label">Nome da chave</label>
        <input id="mcp-label" required maxLength={80} value={label} onChange={e => setLabel(e.target.value)} placeholder="Ex.: Claude no meu computador" disabled={busy} />
      </div>
      <div className="mcp-field">
        <label htmlFor="mcp-access">Permissões</label>
        <select id="mcp-access" value={effectiveAccess} onChange={e => setAccess(e.target.value)} disabled={busy}>
          <option value="read">Somente consultar</option>
          {availableScopes.includes('ata:write') && <option value="write">Consultar e editar</option>}
        </select>
      </div>
      <div className="mcp-field">
        <label htmlFor="mcp-days">Validade</label>
        <select id="mcp-days" value={days} onChange={e => setDays(Number(e.target.value))} disabled={busy}>
          <option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option>
        </select>
      </div>
      {availableScopes.includes('ata:delete') && <label className="mcp-checkbox"><input type="checkbox" checked={effectiveDelete} onChange={e => setAllowDelete(e.target.checked)} disabled={busy || effectiveAccess !== 'write'} />Permitir exclusões conforme meu perfil</label>}
      <p className="mcp-note">A chave fica vinculada à sua conta e unidade e nunca concede permissões superiores às suas. Você confirmará seu login antes da emissão.</p>
      {full && <p role="status">Limite de {maxActiveKeys} chaves ativas atingido. Revogue uma para liberar espaço.</p>}
      {locked && <p>Guarde a chave exibida acima antes de criar outra.</p>}
      <button className="btn btn-primary" type="submit" disabled={busy || full || locked || !label.trim()}>{busy ? 'Aguarde…' : 'Criar minha chave'}</button>
    </form>
  );
}
