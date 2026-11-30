const DB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((ok, fail) => {
    const r = indexedDB.open('learn', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('materials', { keyPath: 'id' });
      d.createObjectStore('questions', { keyPath: 'id' });
      d.createObjectStore('outbox', { keyPath: 'id' });
      d.createObjectStore('drafts', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  }));
  const run = async (store, mode, fn) => {
    const db = await open();
    return new Promise((ok, fail) => {
      const req = fn(db.transaction(store, mode).objectStore(store));
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
  };
  return {
    put: (s, v) => run(s, 'readwrite', o => o.put(v)),
    get: (s, k) => run(s, 'readonly', o => o.get(k)),
    all: s => run(s, 'readonly', o => o.getAll()),
    del: (s, k) => run(s, 'readwrite', o => o.delete(k)),
  };
})();
