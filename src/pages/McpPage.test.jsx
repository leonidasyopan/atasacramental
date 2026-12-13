import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import McpPage from './McpPage';
import { renderWithProviders } from '../../test/harness';
import { listMcpKeys, createMcpKey, revokeMcpKey } from '../services/mcp';
import { reauthenticateForMcp } from '../services/auth';

vi.mock('../services/mcp', () => ({ listMcpKeys: vi.fn(), createMcpKey: vi.fn(), revokeMcpKey: vi.fn() }));
vi.mock('../services/auth', () => ({ reauthenticateForMcp: vi.fn(), sendMcpVerificationEmail: vi.fn(), translateAuthError: () => 'Não foi possível confirmar seu login.' }));
const metadata = { keys: [], maxActiveKeys: 3, unitId: 'unit-test-1', availableScopes: ['ata:read', 'ata:write'] };
const key = { keyId: '0123456789abcdef', label: 'Meu Claude', scopes: ['ata:read'], status: 'active', expiresAt: '2027-03-13T00:00:00Z' };
const secret = 'ata_pat_v1_0123456789abcdef_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const renderPage = () => renderWithProviders(<McpPage />, { auth: { firebaseUser: { uid: 'test-user-123', email: 'leader@example.com', emailVerified: true, providerData: [{ providerId: 'google.com' }] } } });
beforeEach(() => {
  vi.clearAllMocks();
  listMcpKeys.mockResolvedValue(metadata);
  createMcpKey.mockResolvedValue({ ...key, token: secret });
  reauthenticateForMcp.mockResolvedValue();
  revokeMcpKey.mockResolvedValue();
});

it('guides the user, confirms login, creates a personal key and discards the one-time secret', async () => {
  const user = userEvent.setup();
  renderPage();
  expect(await screen.findByText('Você ainda não tem chaves. Crie uma para conectar seu primeiro assistente.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Baixe a extensão Ata Sacramental' })).toHaveAttribute('href', '/mcp/ata-sacramental.mcpb');
  await user.type(screen.getByLabelText('Nome da chave'), 'Meu Claude');
  await user.click(screen.getByRole('button', { name: 'Criar minha chave' }));
  expect(reauthenticateForMcp).toHaveBeenCalled();
  expect(createMcpKey).toHaveBeenCalledWith({ label: 'Meu Claude', access: 'read', days: 90, allowDelete: false });
  const token = await screen.findByLabelText('Chave pessoal de acesso');
  expect(token).toHaveAttribute('type', 'password');
  expect(token).toHaveValue(secret);
  expect(localStorage.getItem('mcpToken')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Já guardei minha chave' }));
  expect(screen.queryByLabelText('Chave pessoal de acesso')).not.toBeInTheDocument();
});

it('lists metadata without recovering secrets and confirms revocation', async () => {
  const user = userEvent.setup();
  listMcpKeys.mockResolvedValue({ ...metadata, keys: [key] });
  renderPage();
  await user.click(await screen.findByRole('button', { name: 'Revogar chave Meu Claude' }));
  expect(screen.getByRole('dialog', { name: 'Revogar chave MCP' })).toBeInTheDocument();
  expect(revokeMcpKey).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Revogar chave', exact: true }));
  await waitFor(() => expect(revokeMcpKey).toHaveBeenCalledWith(key.keyId));
  expect(screen.queryByDisplayValue(secret)).not.toBeInTheDocument();
});

it('does not issue a key when reauthentication is cancelled', async () => {
  const user = userEvent.setup();
  reauthenticateForMcp.mockRejectedValue({ code: 'auth/popup-closed-by-user' });
  renderPage();
  await user.type(await screen.findByLabelText('Nome da chave'), 'Meu Claude');
  await user.click(screen.getByRole('button', { name: 'Criar minha chave' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível confirmar seu login.');
  expect(createMcpKey).not.toHaveBeenCalled();
});

it('recovers from a key-list network error without enabling issuance before authorization loads', async () => {
  const user = userEvent.setup();
  listMcpKeys.mockRejectedValueOnce(new Error('Não foi possível acessar o serviço MCP.'));
  renderPage();
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível acessar o serviço MCP.');
  expect(screen.queryByRole('button', { name: 'Criar minha chave' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  expect(await screen.findByRole('button', { name: 'Criar minha chave' })).toBeDisabled();
});

it('shows role-allowed choices and the active key limit', async () => {
  listMcpKeys.mockResolvedValue({ ...metadata, availableScopes: ['ata:read'], keys: [key, { ...key, keyId: '2' }, { ...key, keyId: '3' }] });
  renderPage();
  await screen.findByText('Limite de 3 chaves ativas atingido. Revogue uma para liberar espaço.');
  expect(screen.queryByRole('option', { name: 'Consultar e editar' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Permitir exclusões conforme meu perfil')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Criar minha chave' })).toBeDisabled();
});
