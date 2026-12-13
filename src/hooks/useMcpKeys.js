import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './useAuth';
import { listMcpKeys, createMcpKey, revokeMcpKey } from '../services/mcp';

export function useMcpKeys() {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid;
  const generation = useRef(0);
  const lock = useRef(false);
  const [snapshot, setSnapshot] = useState(null);
  const [issued, setIssued] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const reload = useCallback(async () => {
    const current = generation.current;
    setLoading(true);
    setError(null);
    try {
      const data = await listMcpKeys();
      if (current === generation.current) setSnapshot({ uid, data });
    } catch (err) { if (current === generation.current) setError(err.message); }
    finally { if (current === generation.current) setLoading(false); }
  }, [uid]);
  useEffect(() => {
    generation.current += 1;
    setIssued(null);
    setSnapshot(null);
    lock.current = false;
    setBusy(false);
    if (uid) void reload();
    return () => { generation.current += 1; };
  }, [uid, reload]);
  const mutate = async (operation, confirmLogin, createsKey = false) => {
    if (lock.current) return;
    lock.current = true;
    const current = generation.current;
    setBusy(true);
    setError(null);
    try {
      await confirmLogin();
      if (current !== generation.current) return;
      const result = await operation();
      if (current !== generation.current) return;
      if (createsKey) setIssued({ uid, key: result });
      else setIssued(null);
      await reload();
      return true;
    } catch (err) { if (current === generation.current) setError(err.message); }
    finally { if (current === generation.current) { lock.current = false; setBusy(false); } }
  };
  return {
    data: snapshot?.uid === uid ? snapshot.data : null,
    newKey: issued?.uid === uid ? issued.key : null,
    loading, busy, error, reload,
    create: (input, confirmLogin) => mutate(() => createMcpKey(input), confirmLogin, true),
    revoke: (keyId, confirmLogin) => mutate(() => revokeMcpKey(keyId), confirmLogin),
    discardSecret: () => setIssued(null),
  };
}
