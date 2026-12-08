import type { ArtworkFraming, ArtworkLogo } from './creator-artwork';

export type SavedArtworkLayer = Omit<ArtworkLogo, 'image'> & { file?: File };
export type ArtworkRecipe = { background: File; layers: SavedArtworkLayer[]; framing?: ArtworkFraming };

const STORE = 'covers';
const MAX_RECIPES = 8;
const MAX_RECIPE_BYTES = 24 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
type Record = ArtworkRecipe & { id: string; size: number; saved: number };

async function recipeId(scope: string, coverUrl: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([scope, coverUrl])));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('intendant-cover-recipes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readArtworkRecipe(scope: string, coverUrl: string): Promise<ArtworkRecipe | undefined> {
  const id = await recipeId(scope, coverUrl);
  const db = await database();
  try {
    return await new Promise<ArtworkRecipe | undefined>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      request.onsuccess = () => {
        const entry = request.result as Record | undefined;
        resolve(entry && { background: entry.background, layers: entry.layers, framing: entry.framing });
      };
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveArtworkRecipe(scope: string, coverUrl: string, recipe: ArtworkRecipe): Promise<void> {
  const size = recipe.background.size + recipe.layers.reduce((sum, layer) => sum + (layer.file?.size ?? 0), 0);
  if (size > MAX_RECIPE_BYTES) throw new Error('The original image layers are too large to keep on this browser.');
  const id = await recipeId(scope, coverUrl);
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const previous = store.getAll();
      previous.onsuccess = () => {
        let count = 1, bytes = size;
        const entries = (previous.result as Record[]).filter(entry => entry.id !== id).sort((a, b) => b.saved - a.saved);
        for (const entry of entries) {
          if (count >= MAX_RECIPES || bytes + entry.size > MAX_TOTAL_BYTES) store.delete(entry.id);
          else { count++; bytes += entry.size; }
        }
        store.put({ ...recipe, id, size, saved: Date.now() } satisfies Record);
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
