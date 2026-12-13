import { auth } from '../config/firebase';
import { MCP_KEYS_URL } from '../config/mcp';

const messages = {
  LOGIN_REQUIRED: 'Entre novamente na sua conta para gerenciar as chaves.',
  EMAIL_VERIFICATION_REQUIRED: 'Verifique seu e-mail antes de criar uma chave MCP.',
  RECENT_LOGIN_REQUIRED: 'Confirme seu login novamente antes de continuar.',
  FORBIDDEN: 'Seu acesso ao MCP não está autorizado. Consulte o administrador da unidade.',
  MAX_ACTIVE_KEYS: 'Você já tem três chaves ativas. Revogue uma antes de criar outra.',
  KEY_NOT_FOUND: 'Essa chave não foi encontrada na sua conta.',
  INVALID_INPUT: 'Confira o nome, as permissões e a validade da chave.',
  PAT_DISABLED: 'As chaves pessoais estão desativadas nesta instalação. Consulte o administrador sobre a conexão OAuth.',
};

async function request(path = '', options = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error(messages.LOGIN_REQUIRED);
  let response;
  try {
    const token = await user.getIdToken(true);
    if (auth.currentUser?.uid !== user.uid) throw new Error('IDENTITY_CHANGED');
    response = await fetch(`${MCP_KEYS_URL}${path}`, { ...options, credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` } });
  } catch { throw new Error('Não foi possível acessar o serviço MCP. Tente novamente.'); }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(messages[body.error] || (response.status === 429 ? 'Muitas tentativas. Aguarde um minuto antes de tentar novamente.' : 'Não foi possível concluir a operação MCP. Tente novamente.'));
  }
  return response.status === 204 ? null : response.json();
}

export const listMcpKeys = () => request();
export const createMcpKey = input => request('', { method: 'POST', body: JSON.stringify(input) });
export const revokeMcpKey = keyId => request(`/${encodeURIComponent(keyId)}`, { method: 'DELETE' });
