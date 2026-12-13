import { useEffect, useRef, useState } from 'react';

export default function McpSecretPanel({ credential, onClose }) {
  const [visible, setVisible] = useState(false);
  const [feedback, setFeedback] = useState('');
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(credential.token); setFeedback('Chave copiada. Cole somente na configuração segura do cliente de IA.'); }
    catch { setFeedback('Não foi possível copiar. Use Mostrar chave ou baixe a credencial.'); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(credential, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `ata-mcp-${credential.keyId}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="mcp-secret" aria-labelledby="mcp-secret-heading">
      <h3 id="mcp-secret-heading" tabIndex={-1} ref={heading}>Sua chave foi criada</h3>
      <p>Ela aparece somente agora. Copie ou baixe antes de fechar. Se perder a chave, revogue-a e crie outra.</p>
      <label htmlFor="mcp-new-secret">Chave pessoal de acesso</label>
      <input id="mcp-new-secret" type={visible ? 'text' : 'password'} value={credential.token} readOnly autoComplete="off" spellCheck={false} />
      <div className="mcp-actions">
        <button type="button" className="btn btn-secondary" onClick={() => setVisible(v => !v)}>{visible ? 'Ocultar chave' : 'Mostrar chave'}</button>
        <button type="button" className="btn btn-primary" onClick={copy}>Copiar chave</button>
        <button type="button" className="btn btn-secondary" onClick={download}>Baixar credencial JSON</button>
        <button type="button" className="btn btn-ghost-dark" onClick={onClose}>Já guardei minha chave</button>
      </div>
      <p role="status">{feedback}</p>
      <p className="mcp-note">Não envie essa chave no chat nem compartilhe com outras pessoas. Ela permite agir com as permissões que você concedeu.</p>
    </section>
  );
}
