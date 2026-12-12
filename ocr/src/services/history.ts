export interface HistoryRecord {
  id: string;
  fileName: string;
  thumbnailDataUrl: string;
  imageDataUrl: string;
  text: string;
  confidence: number;
  durationMs: number;
  charCount: number;
  wordCount: number;
  lineCount: number;
  language: string;
  textAlign?: 'left' | 'center' | 'right';
  createdAt: number;
}

const DB_NAME = 'van_ocr_history_db';
const DB_VERSION = 1;
const STORE_NAME = 'history_items';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {keyPath: 'id'});
        store.createIndex('createdAt', 'createdAt', {unique: false});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Failed to open IndexedDB.'));
  });
}

export async function addHistoryRecord(record: HistoryRecord): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save OCR history.'));
    };
  });
}

export async function getAllHistoryRecords(): Promise<HistoryRecord[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => {
      const items = (request.result as HistoryRecord[]) || [];
      items.sort((a, b) => b.createdAt - a.createdAt);
      db.close();
      resolve(items);
    };
    request.onerror = () => {
      db.close();
      reject(request.error || new Error('Failed to read OCR history.'));
    };
  });
}

export async function deleteHistoryRecord(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to delete history entry.'));
    };
  });
}

export async function clearAllHistory(): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to clear history.'));
    };
  });
}
