export interface CachedScenarioEntry {
  readonly key: string;
  readonly filename: string;
  readonly updatedAt: number;
  readonly payload: ArrayBuffer;
}

export interface ScenarioCacheStore {
  get(key: string): Promise<CachedScenarioEntry | null>;
  put(entry: CachedScenarioEntry): Promise<void>;
  delete(key: string): Promise<void>;
}

const DB_NAME = 'marathon94-cache';
const DB_VERSION = 1;
const STORE_NAME = 'scenarios';

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open IndexedDB cache.'));
    };
  });
}

export class IndexedDbScenarioCache implements ScenarioCacheStore {
  async get(key: string): Promise<CachedScenarioEntry | null> {
    const db = await openCacheDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);

      req.onsuccess = () => {
        const result = req.result as CachedScenarioEntry | undefined;
        resolve(result ?? null);
      };
      req.onerror = () => {
        reject(req.error ?? new Error('Failed to read cached scenario.'));
      };
      tx.oncomplete = () => {
        db.close();
      };
    });
  }

  async put(entry: CachedScenarioEntry): Promise<void> {
    const db = await openCacheDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to write cached scenario.'));
      };
    });
  }

  async delete(key: string): Promise<void> {
    const db = await openCacheDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to delete cached scenario.'));
      };
    });
  }
}
