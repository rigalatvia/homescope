const assert = require("node:assert/strict");
const test = require("node:test");

function browser(storage = new Map(), blocked = false) {
  const queues = new Map();
  const locks = {
    request(name, fn) {
      const result = (queues.get(name) || Promise.resolve()).then(fn);
      queues.set(name, result.catch(() => {}));
      return result;
    }
  };
  Object.defineProperty(global, "navigator", { configurable: true, value: { locks } });
  global.window = {
    addEventListener() {}, removeEventListener() {},
    localStorage: {
      getItem: key => storage.get(key) || null,
      setItem(key, value) {
        if (blocked) throw Error("Storage blocked");
        storage.set(key, value);
      },
      removeItem: key => storage.delete(key)
    }
  };
  const path = require.resolve("../lib/guestHomes");
  delete require.cache[path];
  const module = require(path);
  module.guestHomes.subscribe(() => {});
  return module;
}

const current = () => true;
test("guest IDs survive restart and deduplicate, remove, and recover from corrupt storage", async () => {
  const disk = new Map();
  let guest = browser(disk);
  disk.set(guest.GUEST_HOMES_KEY, "{");
  await guest.editGuestHome("home-1", true, current);
  await guest.editGuestHome("home-1", true, current);
  guest = browser(disk);
  assert.deepEqual(guest.guestHomes.snapshot().ids, ["home-1"]);
  await guest.editGuestHome("home-1", false, current);
  assert.equal(disk.size, 0);
  await assert.rejects(guest.editGuestHome("../unsafe", true, current));
});

test("a blocked write keeps the guest session usable and reports temporary storage", async () => {
  const guest = browser(new Map(), true);
  await guest.editGuestHome("home-1", true, current);
  assert.deepEqual(guest.guestHomes.snapshot(), { ids: ["home-1"], temporary: true, ready: true });
});

test("partial imports remain account-bound and retry only missing IDs, including across restart", async () => {
  const disk = new Map();
  let guest = browser(disk);
  for (const id of ["existing", "new-1", "new-2"]) await guest.editGuestHome(id, true, current);
  await guest.claimGuestHomes("account-A", current);
  const confirmed = new Set(["existing", "private-account-home"]);
  await assert.rejects(guest.importGuestHomes("account-A", current, () => confirmed, async ids => {
    assert.deepEqual(ids.sort(), ["new-1", "new-2"]);
    confirmed.add("new-1");
    throw Error("Interrupted");
  }));
  const raw = disk.get(guest.GUEST_HOMES_KEY);
  assert.ok(raw.includes("new-1") && raw.includes("new-2"));
  assert.ok(!raw.includes("account-A") && !raw.includes("private-account-home"));
  guest = browser(disk);
  assert.deepEqual(guest.guestHomes.snapshot().ids, []);
  await guest.claimGuestHomes("account-B", current);
  await guest.importGuestHomes("account-B", current, () => new Set(), () => assert.fail("cross-account import"));
  let calls = 0;
  const retry = () => guest.importGuestHomes("account-A", current, () => confirmed, async ids => {
    assert.deepEqual(ids, ["new-2"]);
    calls++;
  });
  await Promise.all([retry(), retry()]);
  assert.equal(calls, 1);
  assert.equal(disk.size, 0);
});

test("cancelled sign-in and mid-import sign-out retain the original IDs", async () => {
  const disk = new Map();
  const guest = browser(disk);
  await guest.editGuestHome("home", true, current);
  await guest.claimGuestHomes("A", () => false);
  assert.deepEqual(guest.guestHomes.snapshot().ids, ["home"]);
  let active = true;
  await guest.claimGuestHomes("A", current);
  await guest.importGuestHomes("A", () => active, () => new Set(), async () => { active = false; });
  assert.ok(disk.get(guest.GUEST_HOMES_KEY).includes("home"));
});

test("import endpoint authenticates, accepts IDs only, and preserves prior documents on replay", async () => {
  const Module = require("node:module");
  const original = Module._load;
  const records = new Map([["A_existing", { notes: "private", createdAt: 1 }]]);
  let failOnce = true;
  Module._load = function(id, ...rest) {
    if (id === "@/lib/auth/server-user") return { getAuthenticatedUser: async r => r.headers.has("authorization") ? { uid: "A" } : null };
    if (id === "@/lib/firebase/admin") return { getFirebaseAdminFirestore: () => ({
      collection(name) {
        assert.equal(name, "savedHomes");
        return { doc: key => ({ async create(record) {
          if (records.has(key)) throw Object.assign(Error(), { code: 6 });
          if (key === "A_retry" && failOnce) { failOnce = false; throw Error("offline"); }
          records.set(key, record);
        } }) };
      }
    }) };
    return original.call(this, id, ...rest);
  };
  let post;
  try { post = require("../app/api/saved-homes/import/route").POST; } finally { Module._load = original; }
  const send = (ids, auth = true) => post(new Request("https://fixture.invalid", { method: "POST",
    headers: auth ? { authorization: "fixture" } : {}, body: JSON.stringify({ userId: "B", listingIds: ids })
  }));
  assert.equal((await send(["new"], false)).status, 401);
  assert.equal((await send(["invalid/id"])).status, 400);
  const partial = await send(["existing", "new", "retry"]);
  assert.equal(partial.status, 503);
  assert.deepEqual((await partial.json()).confirmed, ["existing", "new"]);
  assert.equal((await send(["retry", "new", "retry"])).status, 200);
  assert.equal(records.size, 3);
  assert.deepEqual(records.get("A_existing"), { notes: "private", createdAt: 1 });
  assert.equal(records.get("A_retry").userId, "A");
});
