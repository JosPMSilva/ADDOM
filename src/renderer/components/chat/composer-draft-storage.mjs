const DATABASE = 'addom-composer-drafts'
const STORE = 'drafts'
let databasePromise

function database() {
  if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); databasePromise = null }
      resolve(db)
    }
  }).catch(error => { databasePromise = null; throw error })
  return databasePromise
}

async function transaction(mode, action) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = action(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('draft_storage_failed'))
  })
}

// Per-thread ordering prevents a slow save from replacing a later cleared draft.
export function createComposerDraftStorage(adapter = {
  get: key => transaction('readonly', store => store.get(key)),
  put: (key, value) => transaction('readwrite', store => store.put(value, key)),
}) {
  const pending = new Map()
  return {
    write(key, draft) {
      const snapshot = structuredClone(draft)
      const operation = (pending.get(key) || Promise.resolve()).catch(() => {}).then(() => adapter.put(key, snapshot))
      pending.set(key, operation)
      void operation.finally(() => { if (pending.get(key) === operation) pending.delete(key) }).catch(() => {})
      return operation
    },
    async read(key) {
      await pending.get(key)
      return adapter.get(key)
    },
  }
}

export const composerDraftStorage = createComposerDraftStorage()
