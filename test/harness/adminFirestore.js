// Admin SDK transaction double. Writes are staged until the callback succeeds.
// Deliberately fails read-after-write to catch Firestore transaction mistakes.
export function createAdminFirestoreMock(initial = {}) {
  const store = new Map(Object.entries(initial).map(([path, data]) => [path, { data, version: 1 }]));
  let sequence = 0;
  const ref = path => ({ path, id: path.split('/').at(-1),
    get parent() { return collection(path.split('/').slice(0, -1).join('/')); },
    collection: child => collection(`${path}/${child}`),
    get: async () => snapshot(path),
  });
  const snapshot = path => ({ ref: ref(path), id: ref(path).id, exists: store.has(path), data: () => store.get(path)?.data, updateTime: { seconds: store.get(path)?.version || 0, nanoseconds: 0 } });
  const collection = (path, filters = [], max = 1000, cursor = null) => ({
    path, parent: ref(path.split('/').slice(0, -1).join('/')),
    doc: id => ref(`${path}/${id || `auto-${++sequence}`}`),
    where: (key, op, value) => collection(path, [...filters, [key, op, value]], max, cursor),
    limit: value => collection(path, filters, value, cursor),
    orderBy: () => collection(path, filters, max, cursor),
    startAfter: value => collection(path, filters, max, value),
    get: async () => {
      const docs = [...store.keys()].sort().filter(p => p.split('/').slice(0, -1).join('/') === path)
        .filter(p => !cursor || ref(p).id > cursor)
        .filter(p => filters.every(([key, op, value]) => op === 'array-contains' ? store.get(p).data[key]?.includes(value) : store.get(p).data[key] === value)).slice(0, max).map(snapshot);
      return { docs, size: docs.length, empty: !docs.length };
    },
  });
  const db = {
    collection, doc: ref,
    runTransaction: async callback => {
      const writes = [];
      const outcome = await callback({
        get: async target => {
          if (writes.length) throw new Error('READ_AFTER_WRITE');
          return target.get();
        },
        set: (target, data) => writes.push({ target, data }),
        create: (target, data) => {
          if (store.has(target.path)) throw new Error('ALREADY_EXISTS');
          writes.push({ target, data });
        },
        delete: target => writes.push({ target, data: null }),
      });
      for (const { target, data } of writes) {
        if (data === null) store.delete(target.path);
        else store.set(target.path, { data, version: (store.get(target.path)?.version || 0) + 1 });
      }
      return outcome;
    },
  };
  return { db, store, set: (path, data) => store.set(path, { data, version: (store.get(path)?.version || 0) + 1 }) };
}
