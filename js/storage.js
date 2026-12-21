/* Almacenamiento local persistente en IndexedDB para las pistas grabadas */
(function (global) {
  const DB_NAME = "tuba_studio_db";
  const DB_VERSION = 1;
  const STORE_TRACKS = "tracks";

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in global)) {
        reject(new Error("IndexedDB no disponible"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_TRACKS)) {
          const store = db.createObjectStore(STORE_TRACKS, { keyPath: "id" });
          store.createIndex("createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function saveTrack(track) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TRACKS, "readwrite");
        tx.objectStore(STORE_TRACKS).put(track);
        tx.oncomplete = () => resolve(track);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn("No se pudo guardar en IndexedDB:", err);
      return track;
    }
  }

  async function getAllTracks() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TRACKS, "readonly");
        const req = tx.objectStore(STORE_TRACKS).getAll();
        req.onsuccess = () => {
          const list = Array.isArray(req.result) ? req.result : [];
          list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          resolve(list);
        };
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn("No se pudieron leer pistas de IndexedDB:", err);
      return [];
    }
  }

  async function renameTrack(id, newName) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TRACKS, "readwrite");
        const store = tx.objectStore(STORE_TRACKS);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          const item = getReq.result;
          if (!item) {
            resolve(null);
            return;
          }
          item.name = newName;
          store.put(item);
          tx.oncomplete = () => resolve(item);
        };
        getReq.onerror = () => reject(getReq.error);
      });
    } catch (err) {
      console.warn("Error al renombrar pista:", err);
      return null;
    }
  }

  async function deleteTrack(id) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TRACKS, "readwrite");
        tx.objectStore(STORE_TRACKS).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn("Error al eliminar pista:", err);
      return false;
    }
  }

  global.TubaStorage = {
    saveTrack,
    getAllTracks,
    renameTrack,
    deleteTrack,
  };
})(window);
