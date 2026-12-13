import { act, renderHook, waitFor } from '@testing-library/react';
import { AuthContext } from '../contexts/AuthContext';
import { useMcpKeys } from './useMcpKeys';
import { listMcpKeys, createMcpKey } from '../services/mcp';

vi.mock('../services/mcp', () => ({ listMcpKeys: vi.fn(), createMcpKey: vi.fn(), revokeMcpKey: vi.fn() }));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
let identity;
function Wrapper({ children }) { return <AuthContext.Provider value={{ firebaseUser: { uid: identity } }}>{children}</AuthContext.Provider>; }
beforeEach(() => { vi.clearAllMocks(); identity = 'first'; listMcpKeys.mockResolvedValue({ keys: [] }); });

it('cancels pending issuance when the account changes during login confirmation', async () => {
  const login = deferred();
  const { result, rerender } = renderHook(useMcpKeys, { wrapper: Wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let pending;
  act(() => { pending = result.current.create({ label: 'Client' }, () => login.promise); });
  identity = 'second';
  rerender();
  await act(async () => { login.resolve(); await pending; });
  expect(createMcpKey).not.toHaveBeenCalled();
  expect(result.current.newKey).toBeNull();
});

it('never exposes a late secret response to the next signed-in account', async () => {
  const response = deferred();
  createMcpKey.mockReturnValue(response.promise);
  const { result, rerender } = renderHook(useMcpKeys, { wrapper: Wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let pending;
  act(() => { pending = result.current.create({}, async () => {}); });
  await waitFor(() => expect(createMcpKey).toHaveBeenCalled());
  identity = 'second';
  rerender();
  await act(async () => { response.resolve({ token: 'first-user-secret' }); await pending; });
  expect(result.current.newKey).toBeNull();
});

it('suppresses simultaneous duplicate submissions', async () => {
  const response = deferred();
  createMcpKey.mockReturnValue(response.promise);
  const { result } = renderHook(useMcpKeys, { wrapper: Wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  let first, second;
  act(() => { first = result.current.create({}, async () => {}); second = result.current.create({}, async () => {}); });
  await act(async () => { response.resolve({ token: 'one-key-only' }); await Promise.all([first, second]); });
  expect(createMcpKey).toHaveBeenCalledTimes(1);
});
