import { useState } from 'react';
import AppHeader from '../components/layout/AppHeader';
import McpKeyForm from '../components/mcp/McpKeyForm';
import McpSecretPanel from '../components/mcp/McpSecretPanel';
import McpSetupGuide from '../components/mcp/McpSetupGuide';
import ConfirmDialog from '../components/shared/ConfirmDialog';
import { useMcpKeys } from '../hooks/useMcpKeys';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../contexts/ToastContext';
import { reauthenticateForMcp, sendMcpVerificationEmail, translateAuthError } from '../services/auth';
import '../styles/mcp.css';

function McpContent() {
  const keys = useMcpKeys();
  const { firebaseUser } = useAuth();
  const { showToast } = useToast();
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [password, setPassword] = useState('');
  const needsPassword = !firebaseUser?.providerData?.some(provider => provider.providerId === 'google.com');
  const confirmLogin = async () => {
    try { await reauthenticateForMcp(password); }
    catch (error) { throw new Error(error.code ? translateAuthError(error.code) : error.message); }
    finally { setPassword(''); }
  };
  const activeCount = keys.data?.keys.filter(key => key.status === 'active').length || 0;
  async function revoke() {
    if (keys.busy) return;
    const target = revokeTarget;
    setRevokeTarget(null);
    if (await keys.revoke(target.keyId, confirmLogin)) showToast('Chave revogada. A IA não poderá fazer novas chamadas com ela.');
  }
  return (
    <>
      <AppHeader />
      <main className="app-content"><div className="form-wrap mcp-page">
        <div className="mcp-intro"><h1>Conectar IA (MCP)</h1><p>Conecte seu assistente de IA ao Ata Sacramental com uma chave pessoal. Gerencie aqui o acesso e as permissões de cada aplicativo.</p></div>
        {keys.error && <div className="auth-error" role="alert"><p>{keys.error}</p><button className="btn btn-secondary" type="button" onClick={keys.reload} disabled={keys.busy || keys.loading}>Tentar novamente</button></div>}
        {firebaseUser?.emailVerified === false && <section className="card"><div className="card-body"><p>Confirme seu e-mail para criar chaves de acesso.</p><button type="button" className="btn btn-secondary" onClick={async () => { try { await sendMcpVerificationEmail(); showToast('Confira o e-mail de verificação na sua caixa de entrada.'); } catch { showToast('Não foi possível enviar o e-mail. Tente novamente.'); } }}>Enviar e-mail de verificação</button><p>Depois de confirmar, saia e entre novamente na aplicação.</p></div></section>}
        {keys.newKey && <McpSecretPanel key={keys.newKey.keyId} credential={keys.newKey} onClose={keys.discardSecret} />}
        <section className="card" aria-labelledby="mcp-create-heading">
          <div className="card-header"><h2 id="mcp-create-heading">Criar chave pessoal</h2></div>
          <div className="card-body">
            {keys.loading && !keys.data && <p role="status">Carregando suas chaves…</p>}
            {keys.data && <>
              <p>Unidade vinculada: <strong>{keys.data.unitId}</strong>. {activeCount} de {keys.data.maxActiveKeys} chaves ativas.</p>
              {needsPassword && <div className="mcp-field"><label htmlFor="mcp-password">Confirme sua senha para criar ou revogar uma chave</label><input id="mcp-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={keys.busy} /></div>}
              <McpKeyForm availableScopes={keys.data.availableScopes} activeCount={activeCount} maxActiveKeys={keys.data.maxActiveKeys} busy={keys.busy} locked={Boolean(keys.newKey)} onCreate={input => keys.create(input, confirmLogin)} />
            </>}
          </div>
        </section>
        <section className="card" aria-labelledby="mcp-keys-heading">
          <div className="card-header"><h2 id="mcp-keys-heading">Minhas chaves</h2></div>
          <div className="card-body">
            {keys.data?.keys.length === 0 && <p>Você ainda não tem chaves. Crie uma para conectar seu primeiro assistente.</p>}
            <ul className="mcp-key-list">{keys.data?.keys.map(key => <li key={key.keyId}>
              <div><strong>{key.label}</strong><span className={`mcp-badge mcp-badge--${key.status}`}>{key.status === 'active' ? 'Ativa' : key.status === 'revoked' ? 'Revogada' : 'Expirada'}</span><p>{key.scopes.includes('ata:write') ? 'Consulta e edição' : 'Somente consulta'}{key.scopes.includes('ata:delete') ? ' · Exclusões permitidas pelo perfil' : ''}</p><small>Validade: {new Date(key.expiresAt).toLocaleDateString('pt-BR')} · Identificador: {key.keyId}</small>{key.unitId && key.unitId !== keys.data.unitId && <p>Esta chave pertence a uma unidade anterior. Revogue e crie outra para a unidade atual.</p>}</div>
              {key.status === 'active' && <button type="button" className="btn btn-secondary" aria-label={`Revogar chave ${key.label}`} disabled={keys.busy} onClick={() => setRevokeTarget(key)}>Revogar</button>}
            </li>)}</ul>
          </div>
        </section>
        <McpSetupGuide />
      </div></main>
      <ConfirmDialog isOpen={Boolean(revokeTarget)} title="Revogar chave MCP" message={`Revogar “${revokeTarget?.label || ''}”? O cliente de IA perderá acesso em novas chamadas. Alterações anteriores serão preservadas.`} confirmText="Revogar chave" onConfirm={revoke} onCancel={() => { if (!keys.busy) setRevokeTarget(null); }} />
    </>
  );
}

export default function McpPage() {
  if (window.top !== window.self) return <p role="alert">Para gerenciar suas chaves com segurança, <a href="https://sacramentalmeeting.web.app/conectar-ia" target="_blank" rel="noopener noreferrer">abra o Ata Sacramental em uma nova aba</a>.</p>;
  return <McpContent />;
}
