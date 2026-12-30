import { db, loadLedger, message, persist, saveMovie } from "./data";
import type { Movie, Report } from "./domain";

type Ledger = Awaited<ReturnType<typeof loadLedger>>;
type Change = { movie: Movie } | { row: Report; ack: boolean; file?: File };
type State = Ledger & { queue: Change[] };
export type Snapshot = Ledger & {
  pending: number;
  issue?: string;
  local: boolean;
};
const store = "accounts";
const scope = import.meta.env.VITE_SUPABASE_URL + "|";
export const deviceAccount = scope + "offline-owner";
let opened: Promise<IDBDatabase> | undefined;
function database() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("cinema-checker", 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function read(uid: string): Promise<State | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const req = db
      .transaction(store)
      .objectStore(store)
      .get(scope + uid);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function write(uid: string, state?: State) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const records = tx.objectStore(store);
    if (state) records.put(state, scope + uid);
    else records.delete(scope + uid);
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        Error("Device save failed. Check free space and retry before leaving."),
      );
  });
}

function enqueue(state: State, change: Change) {
  const item = "movie" in change ? change.movie : change.row;
  const previous = ("movie" in change ? state.movies : state.rows).find(
    (r) => r.id === item.id,
  );
  if ((previous?.version ?? 0) !== item.version)
    throw Error(
      "This device has a newer version. Refresh records before editing.",
    );
  if ("movie" in change) {
    const m = change.movie;
    state.movies = [
      { ...m, version: m.version + 1 },
      ...state.movies.filter((v) => v.id !== m.id),
    ].sort((a, b) => b.start_date.localeCompare(a.start_date));
  } else {
    const r = change.row;
    if (!r.verified) throw Error("Verify the report before saving.");
    if (
      state.rows.some(
        (v) =>
          v.assignment_id === r.assignment_id &&
          v.date === r.date &&
          v.id !== r.id,
      )
    )
      throw Error("This date already has a report. Refresh records.");
    state.rows = [
      ...state.rows.filter((v) => v.id !== r.id),
      { ...r, version: r.version + 1 },
    ].sort((a, b) => a.date.localeCompare(b.date));
  }
  state.queue.push(change);
}
async function session(uid: string) {
  const { data, error } = await db.auth.getSession();
  if (error || data.session?.user.id !== uid)
    throw Error("Reconnect and sign in to the same account to sync.");
}
async function send(uid: string, change: Change) {
  await session(uid);
  if ("movie" in change) {
    const m = change.movie;
    try {
      await saveMovie(m);
    } catch (error) {
      // A previous response may have been lost after the write committed.
      const saved = (await loadLedger()).movies.find((v) => v.id === m.id);
      if (
        !saved ||
        saved.version !== m.version + 1 ||
        Object.keys(m).some(
          (k) =>
            k !== "version" && m[k as keyof Movie] !== saved[k as keyof Movie],
        )
      )
        throw error;
    }
  } else {
    const { row, file, ack } = change;
    if (file && row.path) {
      if (!row.path.startsWith(uid + "/"))
        throw Error("Check the printout account.");
      const { error } = await db.storage
        .from("printouts")
        .upload(row.path, file);
      if (
        error &&
        error.name !== "Duplicate" &&
        String((error as { statusCode?: string }).statusCode) !== "409"
      )
        throw error;
    }
    await session(uid);
    await persist(row, ack);
  }
}
function snapshot(state: State, local: boolean, issue?: string): Snapshot {
  return {
    movies: state.movies,
    rows: state.rows,
    pending: state.queue.length,
    local,
    issue,
  };
}
function exclusive<T>(uid: string, action: () => Promise<T>) {
  if (!navigator.locks)
    throw Error("Open Cinema Checker in an up-to-date browser over HTTPS.");
  return navigator.locks.request(scope + uid, action);
}
export function syncLedger(uid: string, change?: Change) {
  return exclusive(uid, async () => {
    let state = await read(uid);
    if (change) {
      if (!state) throw Error("Connect once to load your records first.");
      enqueue(state, change);
      // One durable transaction for the updated view, original versions and photos.
      await write(uid, state);
    }
    if (!navigator.onLine) {
      if (!state)
        throw Error("Connect once to download your records on this device.");
      return snapshot(state, true);
    }
    try {
      while (state?.queue.length) {
        await send(uid, state.queue[0]);
        const next = { ...state, queue: state.queue.slice(1) };
        await write(uid, next);
        state = next;
      }
      await session(uid);
      const fresh = await loadLedger();
      await session(uid);
      const synced = { ...fresh, queue: [] };
      await write(uid, synced);
      return snapshot(synced, false);
    } catch (error) {
      if (!state) throw error;
      return snapshot(state, true, message(error));
    }
  });
}
// Never queue a permanent deletion to run later without a fresh review.
export function deleteArchivedMovie(
  uid: string,
  movie: Movie,
  reports: Report[],
) {
  return exclusive(uid, async () => {
    const state = await read(uid);
    if (!navigator.onLine || !state || state.queue.length)
      throw Error("Connect and sync changes before deleting a movie.");
    if (
      !movie.archived ||
      !state.movies.some(
        (m) => m.id === movie.id && m.archived && m.version === movie.version,
      )
    )
      throw Error("Archived movie changed. Refresh records.");
    await session(uid);
    const { data, error } = await db.rpc("delete_archived_movie_and_tab", {
      movie_id: movie.id,
      expected_version: movie.version,
      report_versions: Object.fromEntries(
        reports.map((r) => [r.id, r.version]),
      ),
    });
    if (error) throw error;
    state.movies = state.movies.filter((m) => m.id !== movie.id);
    state.rows = state.rows.filter((r) => r.assignment_id !== movie.id);
    await write(uid, state);
    const photos: string[] = data ?? [];
    let warning = "";
    try {
      for (let i = 0; i < photos.length; i += 100) {
        await session(uid);
        const batch = photos.slice(i, i + 100);
        const result = await db.storage.from("printouts").remove(batch);
        if (result.error || result.data?.length !== batch.length)
          throw Error("Incomplete cleanup");
      }
    } catch {
      warning = " Some private printout files may still be in storage.";
    }
    return { ledger: snapshot(state, false), warning };
  });
}
export async function pendingPhoto(path: string) {
  const uid = path.split("/")[0];
  if (localStorage.getItem(deviceAccount) !== uid) return;
  const state = await read(uid);
  for (const item of state?.queue ?? [])
    if ("row" in item && item.row.path === path && item.file) return item.file;
}
export function clearSynced(uid: string) {
  return exclusive(uid, async () => {
    const saved = await read(uid);
    if (saved?.queue.length)
      throw Error("Sync pending changes before signing out.");
    await write(uid);
  });
}
export async function backup(uid: string) {
  const saved = await read(uid);
  if (!saved?.queue.length) throw Error("No pending changes.");
  const { zipSync, strToU8 } = await import("fflate");
  const files: Record<string, Uint8Array> = {
    "records.json": strToU8(JSON.stringify(saved, null, 2)),
  };
  for (const [i, item] of saved.queue.entries())
    if ("file" in item && item.file)
      files["photo-" + (i + 1) + "." + item.file.type.split("/")[1]] =
        new Uint8Array(await item.file.arrayBuffer());
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(zipSync(files, { level: 0 }))]),
  );
  a.download = "Cinema Checker private backup.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return saved.queue;
}
export function useServer(uid: string, expected: Change[]) {
  return exclusive(uid, async () => {
    await session(uid);
    const state = await read(uid);
    if (!state || JSON.stringify(state.queue) !== JSON.stringify(expected))
      throw Error("Changes have been made. Refresh and try again.");
    const fresh = await loadLedger();
    await session(uid);
    const synced = { ...fresh, queue: [] };
    await write(uid, synced);
    return snapshot(synced, false);
  });
}
