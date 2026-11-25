import { createHash, randomUUID } from "node:crypto";
import { FieldPath, type DocumentSnapshot } from "firebase-admin/firestore";
import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { allowedMunicipalities } from "@/lib/mls/config";
import type { MLSFeedConnector } from "@/lib/mls/connectors/MLSFeedConnector";
import { normalizeListing } from "@/lib/mls/normalize/normalizeListing";
import type { CleanupProgress, MLSSyncStats } from "@/lib/mls/types";
import { upsertNormalizedListings } from "@/lib/mls/upsert/upsertListings";
import { recordReads, remainingSyncTime, writeSyncDocuments, commitCleanupBatch } from "./execution";

const BATCH = 200;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
type State = CleanupProgress & {
  started: number; source: string; scope: string; cursor: string | null;
  manifestPage: number; after: string; lastKey: string; witness: string; cities: string[];
  expected: number; chain: string; pendingConfirmed: number;
};
const progressRef = () => getFirebaseAdminFirestore().collection("settings").doc("mlsManualSyncStatus");
const pageRef = (n: number) => progressRef().collection("pages").doc(String(n));
const digest = (previous: string, keys: string[]) => createHash("sha256").update(JSON.stringify([previous, keys])).digest("hex");
const compare = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));

export function publicProgress(s: State | undefined) {
  if (!s) return undefined;
  const { run, phase, pages, feedRows, checked, deleted, failures, estimatedTotal, pendingConfirmed } = s;
  return { run, phase, pages, feedRows, checked, deleted, failures, estimatedTotal, pendingConfirmed };
}

async function save(s: State) {
  await writeSyncDocuments([{ ref: progressRef(), data: { cleanupSweep: s } }]);
}

class InvalidSweep extends Error {}

async function pageKeys(s: State, number: number) {
  const page = await pageRef(number).get();
  recordReads(1);
  const data = page.data();
  if (!data || data.run !== s.run || data.number !== number || !Array.isArray(data.keys) ||
      !data.keys.every((k: unknown) => typeof k === "string") ||
      digest(data.previous, data.keys) !== data.hash) throw new InvalidSweep("Missing or damaged cleanup manifest page.");
  return data as { keys: string[]; previous: string; hash: string };
}

// Verify the complete persisted manifest once before examining deletion candidates.
async function verifyManifest(s: State) {
  let chain = "", count = 0;
  for (let i = 1; i <= s.pages; i += 32) {
    const pages = await Promise.all(Array.from({ length: Math.min(32, s.pages - i + 1) }, (_, offset) => pageKeys(s, i + offset)));
    for (const page of pages) {
      if (page.previous !== chain) throw new InvalidSweep("Cleanup manifest chain is incomplete.");
      chain = page.hash;
      count += page.keys.length;
    }
  }
  if (!count || count !== s.expected || count !== s.feedRows || chain !== s.chain ||
      !allowedMunicipalities.every(city => s.cities.includes(city))) {
    throw new InvalidSweep("Active feed count or six-municipality coverage could not be verified.");
  }
}

async function scanFeed(s: State, connector: MLSFeedConnector, stats: MLSSyncStats) {
  const page = await connector.fetchVerifiedActivePage!(s.cursor);
  const normalized = page.items.map(item => normalizeListing(item, new Date().toISOString()));
  const keys = normalized.map(item => item.sourceListingKey);
  let last = s.lastKey;
  for (const item of normalized) {
    if (item.sourceSystem !== s.source || item.status !== "active" || !item.sourceListingKey ||
        compare(item.sourceListingKey, last) <= 0) throw new InvalidSweep("Unexpected source, duplicate or unordered DDF key.");
    last = item.sourceListingKey;
  }
  if ((s.pages && page.total !== s.expected) || (page.next && (!keys.length || page.next === s.cursor)) ||
      s.feedRows + keys.length > page.total || (!page.next && s.feedRows + keys.length !== page.total)) {
    throw new InvalidSweep("DDF count or continuation changed; fresh cleanup required.");
  }
  const updates = await upsertNormalizedListings(normalized, new Date().toISOString(), { existingOnly: true });
  Object.assign(stats, updates, { archived: updates.hidden, fetched: keys.length, filtered: keys.length,
    normalized: keys.length, included: normalized.filter(item => item.isVisible).length });
  stats.excluded = normalized.length - stats.included;
  const previous = s.chain;
  Object.assign(s, { pages: s.pages + 1, feedRows: s.feedRows + keys.length, lastKey: last,
    expected: page.total, witness: s.witness || keys[0] || "", cursor: page.next, chain: digest(previous, keys),
    cities: [...new Set([...s.cities, ...normalized.map(item => item.municipality).filter(Boolean)])] });
  if (!page.next) s.phase = "verify";
  await writeSyncDocuments([{ ref: pageRef(s.pages), data: { number: s.pages, run: s.run, keys, previous, hash: s.chain } },
    { ref: progressRef(), data: { cleanupSweep: s } }]);
}

async function deleteChunk(s: State, connector: MLSFeedConnector, stats: MLSSyncStats) {
  const db = getFirebaseAdminFirestore();
  let q = db.collection("listings").where("sourceSystem", "==", s.source).orderBy(FieldPath.documentId())
    .select("listingId", "sourceListingKey", "municipality", "hiddenReason", "isVisible", "updatedAt", "sourceUpdatedAt", "createdAt").limit(BATCH);
  if (s.after) q = q.startAfter(s.after);
  const rows = await q.get();
  recordReads(Math.max(1, rows.size));
  const candidates: DocumentSnapshot[] = [];
  let index = s.manifestPage;
  let keys = index <= s.pages ? (await pageKeys(s, index)).keys : [];
  for (const doc of rows.docs) {
    const data = doc.data();
    const key = data.sourceListingKey;
    const eligibleArea = allowedMunicipalities.includes(data.municipality) ||
      (data.isVisible === false && data.hiddenReason === "unsupported_municipality");
    if (typeof key !== "string" || doc.id !== s.source + ":" + key || data.listingId !== doc.id ||
        !eligibleArea || !doc.updateTime || doc.updateTime.toMillis() >= s.started ||
        !Number.isFinite(Date.parse(data.updatedAt)) || Date.parse(data.updatedAt) >= s.started ||
        Date.parse(data.createdAt) >= s.started || Date.parse(data.sourceUpdatedAt) >= s.started) continue;
    while (index <= s.pages && (!keys.length || compare(keys[keys.length - 1], key) < 0)) {
      index++;
      keys = index <= s.pages ? (await pageKeys(s, index)).keys : [];
    }
    if (!keys.includes(key)) candidates.push(doc);
  }
  const obsolete: DocumentSnapshot[] = [];
  for (let offset = 0; offset < candidates.length; offset += 20) {
    const group = candidates.slice(offset, offset + 20);
    const absent = await connector.confirmAbsentKeys!(group.map(doc => doc.get("sourceListingKey")), s.witness);
    obsolete.push(...group.filter(doc => absent.has(doc.get("sourceListingKey"))));
  }
  const next: State = { ...s, phase: rows.size < BATCH ? "complete" : "delete", checked: s.checked + rows.size,
    deleted: s.deleted + obsolete.length, pendingConfirmed: 0, after: rows.docs.at(-1)?.id ?? s.after, manifestPage: index };
  try {
    await commitCleanupBatch(progressRef(), next, obsolete);
  } catch (error) {
    // An acknowledgement can be lost after commit. Never roll a checkpoint back.
    const actual = (await progressRef().get()).get("cleanupSweep") as State;
    recordReads(1);
    if (actual.run !== s.run || actual.checked !== s.checked || actual.phase !== s.phase) throw error;
    await save({ ...actual, failures: actual.failures + 1, pendingConfirmed: obsolete.length });
    throw error;
  }
  Object.assign(s, next);
  stats.deleted = obsolete.length;
}

export async function advanceManualCleanup(connector: MLSFeedConnector, stats: MLSSyncStats, expectedRun?: string) {
  stats.deleted = 0;
  if (!connector.fetchVerifiedActivePage || !connector.cleanupScope || !connector.confirmAbsentKeys) {
    throw new Error("This connector cannot verify the current DDF Property feed.");
  }
  const snapshot = await progressRef().get();
  recordReads(1);
  const now = snapshot.readTime.toMillis();
  const scope = digest(connector.cleanupScope(), ["manual-cleanup-v1", ...allowedMunicipalities]);
  let state = snapshot.get("cleanupSweep") as State | undefined;
  if (expectedRun && expectedRun !== state?.run) throw new Error("The cleanup session changed. Reopen Run Cleanup to resume.");
  if (state?.phase === "complete" && expectedRun) return publicProgress(state)!;
  if (state && state.phase !== "complete" && state.phase !== "invalid" &&
      (!Number.isFinite(state.started) || now - state.started >= MAX_AGE_MS || scope !== state.scope || connector.sourceSystem !== state.source)) {
    await save({ ...state, phase: "invalid" });
    throw new Error("Cleanup expired or coverage changed. Start a fresh verified sweep.");
  }
  if (state?.phase === "invalid" && expectedRun) throw new Error("Cleanup invalidated. Start a fresh verified sweep.");
  if (!state || state.phase === "complete" || state.phase === "invalid") {
    state = { run: randomUUID(), source: connector.sourceSystem, scope, started: now, phase: "feed", cursor: null,
      pages: 0, feedRows: 0, checked: 0, deleted: 0, failures: 0, estimatedTotal: 0, expected: 0,
      manifestPage: 1, after: "", lastKey: "", witness: "", cities: [], chain: "", pendingConfirmed: 0 };
  }
  try {
    if (state.phase === "feed") await scanFeed(state, connector, stats);
    else if (state.phase === "verify") {
      await verifyManifest(state);
      const count = await getFirebaseAdminFirestore().collection("listings").where("sourceSystem", "==", state.source).count().get();
      state.estimatedTotal = count.data().count;
      state.phase = "delete";
      await save(state);
    } else if (state.phase === "delete" && remainingSyncTime() > 5000) {
      await deleteChunk(state, connector, stats);
    } else throw new Error("Cleanup cannot advance from the current state.");
  } catch (error) {
    if (error instanceof InvalidSweep) await save({ ...state, phase: "invalid" });
    throw error;
  }
  return publicProgress(state)!;
}
