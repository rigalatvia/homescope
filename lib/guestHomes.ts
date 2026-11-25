export const GUEST_HOMES_KEY = "homescope.savedHomes.v1";

export function validHomeId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 &&
    value.trim() === value && !/[\/\u0000-\u001f]/.test(value);
}

// Bucket names other than "guest" are opaque, account-scoped digests. Values
// contain only IDs originally saved by a guest, including unfinished imports.
type Buckets = Record<string, string[]>;
type Snapshot = { ids: string[]; temporary: boolean; ready: boolean };
const initial: Snapshot = { ids: [], temporary: false, ready: false };
let state = initial;
let buckets: Buckets = {};
let memoryOnly = false;
let persistedGuest = false;
const subscribers = new Set<() => void>();

function read(): Buckets {
  if (memoryOnly) return buckets;
  try {
    const raw = window.localStorage.getItem(GUEST_HOMES_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const result: Buckets = {};
    for (const [key, ids] of Object.entries(parsed)) {
      if ((key === "guest" || /^[0-9a-f]{64}$/.test(key)) && Array.isArray(ids)) {
        result[key] = [...new Set(ids.filter(validHomeId))];
      }
    }
    persistedGuest = !!result.guest?.length;
    return result;
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    memoryOnly = true;
    return buckets;
  }
}

function publish(next: Buckets) {
  buckets = next;
  state = { ids: next.guest || [], temporary: memoryOnly, ready: true };
  subscribers.forEach(notify => notify());
}

function refresh() {
  publish(read());
}

function storageChanged(event: StorageEvent) {
  if (!event.key || event.key === GUEST_HOMES_KEY) refresh();
}

export const guestHomes = {
  subscribe(notify: () => void) {
    subscribers.add(notify);
    if (subscribers.size === 1) {
      // Without cross-tab exclusion, keep this tab's guest data in memory.
      if (!navigator.locks) memoryOnly = true;
      window.addEventListener("storage", storageChanged);
      refresh();
    }
    return () => {
      subscribers.delete(notify);
      if (!subscribers.size) window.removeEventListener("storage", storageChanged);
    };
  },
  snapshot: () => state,
  serverSnapshot: () => initial
};

let fallbackQueue: Promise<unknown> = Promise.resolve();
function locked<T>(name: string, action: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(name, action);
  const next = fallbackQueue.then(action, action);
  fallbackQueue = next.catch(() => undefined);
  return next;
}

async function change(update: (next: Buckets) => void, claiming = false) {
  const action = async () => {
    const next = { ...read() };
    update(next);
    if (!memoryOnly || (claiming && persistedGuest)) {
      try {
        if (Object.keys(next).length) window.localStorage.setItem(GUEST_HOMES_KEY, JSON.stringify(next));
        else window.localStorage.removeItem(GUEST_HOMES_KEY);
        persistedGuest = !!next.guest?.length;
      } catch (error) {
        if (claiming && persistedGuest) throw error;
        memoryOnly = true;
      }
    }
    publish(next);
  };
  // In memory mode changes are synchronous, including inside the merge lock.
  if (!navigator.locks) return action();
  return locked(GUEST_HOMES_KEY, action);
}

export async function editGuestHome(id: string, add: boolean, stillGuest: () => boolean) {
  if (!validHomeId(id)) throw new Error("Invalid listing reference.");
  await change(next => {
    if (!stillGuest()) throw new Error("The signed-in account changed.");
    const ids = (next.guest || []).filter(item => item !== id);
    if (add) ids.unshift(id);
    if (ids.length) next.guest = ids;
    else delete next.guest;
  });
}

async function ownerKey(uid: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(GUEST_HOMES_KEY + ":" + uid));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function claimGuestHomes(uid: string, current: () => boolean) {
  if (!read().guest?.length) return;
  const owner = await ownerKey(uid);
  await change(next => {
    if (!current() || !next.guest?.length) return;
    next[owner] = [...new Set([...(next[owner] || []), ...next.guest])];
    delete next.guest;
  }, true);
}

export async function importGuestHomes(
  uid: string,
  current: () => boolean,
  knownIds: () => ReadonlySet<string>,
  createMissing: (ids: string[]) => Promise<void>
) {
  if (!Object.keys(read()).length) return;
  const owner = await ownerKey(uid);
  await locked(GUEST_HOMES_KEY + ".import", async () => {
    const ids = read()[owner];
    if (!ids?.length || !current()) return;
    const missing = ids.filter(id => !knownIds().has(id));
    for (let i = 0; i < missing.length; i += 24) {
      if (!current()) return;
      await createMissing(missing.slice(i, i + 24));
    }
    if (!current()) return;
    await change(next => {
      const remaining = (next[owner] || []).filter(id => !ids.includes(id));
      if (remaining.length) next[owner] = remaining;
      else delete next[owner];
    });
  });
}
