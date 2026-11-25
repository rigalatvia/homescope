"use client";

import { Timestamp, collection, onSnapshot, query, where } from "firebase/firestore";
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { auth, db } from "@/lib/firebase";
import { editGuestHome, guestHomes, importGuestHomes, claimGuestHomes } from "@/lib/guestHomes";
import { fetchSavedListings, removeHomeRecord, saveHomeRecord, updateSavedHomeNotes, type SavedHomeDocument, type SavedHomeListing, type SavedHomeRecord } from "@/lib/savedHomes";
import type { Listing } from "@/types/listing";
import { useAuth } from "@/hooks/useAuth";

const EMPTY: SavedHomeRecord[] = [];
const SavedHomesContext = createContext<ReturnType<typeof useHomesState> | null>(null);

function useHomesState() {
  const { user, loading: authLoading } = useAuth();
  const uid = user?.uid;
  const dashboard = usePathname() === "/dashboard";
  const guest = useSyncExternalStore(guestHomes.subscribe, guestHomes.snapshot, guestHomes.serverSnapshot);
  const [account, setAccount] = useState<{ uid: string; homes: SavedHomeRecord[]; error?: string }>();
  const [syncError, setSyncError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [serverReady, setServerReady] = useState<string>();
  const known = useRef(new Set<string>());
  const acknowledged = useRef(new Set<string>());
  const claim = useRef<Promise<void>>();
  const [pending, setPending] = useState<string[]>([]);

  useEffect(() => {
    setAccount(undefined);
    setServerReady(undefined);
    setSyncError(undefined);
    known.current = new Set();
    acknowledged.current = new Set();
    if (!user || !db) return;
    let live = true;
    const current = () => live && auth?.currentUser?.uid === user.uid;
    claim.current = claimGuestHomes(user.uid, current);
    void claim.current.catch(() => { if (current()) setSyncError(user.uid); });
    const unsubscribe = onSnapshot(query(collection(db, "savedHomes"), where("userId", "==", user.uid)),
      { includeMetadataChanges: true }, snapshot => {
        if (!current()) return;
        const homes = snapshot.docs.map(doc => {
          const data = doc.data() as SavedHomeDocument;
          return {
            id: doc.id, userId: user.uid, listingId: data.listingId, notes: data.notes || "",
            createdAt: iso(data.createdAt), updatedAt: iso(data.updatedAt)
          };
        }).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        setAccount({ uid: user.uid, homes });
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          known.current = new Set(homes.map(home => home.listingId));
          setServerReady(user.uid);
        }
      }, () => {
        if (current()) setAccount({ uid: user.uid, homes: [], error: "Could not load your saved homes." });
      });
    return () => { live = false; unsubscribe(); };
  }, [user]);

  useEffect(() => {
    if (!user || serverReady !== user.uid) return;
    let live = true;
    const current = () => live && auth?.currentUser?.uid === user.uid;
    async function merge() {
      await claim.current;
      if (!user || !current()) return;
      // An import response can arrive before the listener sees its writes.
      // Remember acknowledgements across manual retries in this auth session.
      await importGuestHomes(user.uid, current, () => new Set([...known.current, ...acknowledged.current]), async listingIds => {
        const token = await user.getIdToken();
        if (!current()) throw new Error("Account changed.");
        const response = await fetch("/api/saved-homes/import", {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ listingIds })
        });
        const result = await response.json();
        if (current()) for (const id of result.confirmed || []) acknowledged.current.add(id);
        if (!response.ok || result.success !== true) throw new Error("Unable to sync saved homes.");
      });
      if (current()) {
        acknowledged.current.clear();
        setSyncError(undefined);
      }
    }
    void merge().catch(() => { if (current()) setSyncError(user.uid); });
    return () => { live = false; };
  }, [user, serverReady, attempt]);

  const retrySync = () => {
    if (!user) return;
    claim.current = claimGuestHomes(user.uid, () => auth?.currentUser?.uid === user.uid);
    void claim.current.catch(() => undefined);
    setAttempt(n => n + 1);
  };
  const guestRecords = useMemo(() => guest.ids.map(id => ({
    id, userId: "", listingId: id, notes: "", createdAt: null, updatedAt: null
  })), [guest.ids]);
  const savedHomes = uid ? (account?.uid === uid ? account.homes : EMPTY) : authLoading ? EMPTY : guestRecords;
  const savedHomeIds = useMemo(() => savedHomes.map(home => home.listingId), [savedHomes]);
  const [page, setPage] = useState<{ owner?: string; count: number }>();
  const limit = page && page.owner === uid ? page.count : 12;
  const visible = useMemo(() => dashboard ? savedHomes.slice(0, limit) : EMPTY, [dashboard, limit, savedHomes]);
  const idsKey = JSON.stringify(visible.map(home => home.listingId));
  const cache = useMemo(() => new Map<string, Listing | null>(), [uid, dashboard]);
  const [details, setDetails] = useState<{ cache: typeof cache; key: string; failed: boolean }>();
  useEffect(() => {
    if (!dashboard) return;
    let live = true;
    const ids: string[] = JSON.parse(idsKey);
    async function load() {
      const missing = ids.filter(id => !cache.has(id));
      for (let i = 0; i < missing.length; i += 24) {
        const batch = missing.slice(i, i + 24);
        const items = await fetchSavedListings(batch);
        if (!live) return;
        const byId = new Map(items.map(item => [item.id, item]));
        batch.forEach(id => cache.set(id, byId.get(id) || null));
      }
      if (live) setDetails({ cache, key: idsKey, failed: false });
    }
    void load().catch(() => { if (live) setDetails({ cache, key: idsKey, failed: true }); });
    return () => { live = false; };
  }, [cache, dashboard, idsKey]);
  const loaded = details?.cache === cache && details.key === idsKey;
  const savedListings: SavedHomeListing[] = visible.map(home => ({ ...home, listing: cache.get(home.listingId) || null }));

  async function mutate(id: string, add: boolean) {
    if (authLoading) return;
    if (!uid) return editGuestHome(id, add, () => !auth?.currentUser);
    if (!db || auth?.currentUser?.uid !== uid) throw new Error("Account changed.");
    const key = uid + "/" + id;
    setPending(old => [...old, key]);
    try {
      if (add) await saveHomeRecord(db, uid, id);
      else await removeHomeRecord(db, uid, id);
    } finally { setPending(old => old.filter(item => item !== key)); }
  }

  const updateNotes = useCallback(async (id: string, notes: string) => {
    if (!db || !uid || auth?.currentUser?.uid !== uid) throw new Error("Sign in to save notes.");
    await updateSavedHomeNotes(db, uid, id, notes);
  }, [uid]);

  return {
    savedHomeIds, savedHomes, savedListings, temporary: guest.temporary,
    moreHomes: savedHomes.length > limit, loadMore: () => setPage({ owner: uid, count: limit + 12 }),
    loading: authLoading || (uid ? account?.uid !== uid : !guest.ready) || (dashboard && visible.length > 0 && !loaded),
    error: (uid && account?.uid === uid && account.error) || (loaded && details.failed ? "Could not load listing details. Please reload to try again." : null),
    syncFailed: !!uid && syncError === uid, retrySync,
    saveHome: (id: string) => mutate(id, true), removeHome: (id: string) => mutate(id, false), updateNotes,
    toggleSave: (id: string) => mutate(id, !savedHomeIds.includes(id)),
    isSaved: (id: string) => savedHomeIds.includes(id),
    isPending: (id: string) => uid ? account?.uid !== uid || pending.includes(uid + "/" + id) : !guest.ready
  };
}

export function SavedHomesProvider({ children }: { children: React.ReactNode }) {
  return createElement(SavedHomesContext.Provider, { value: useHomesState() }, children);
}

export function useSavedHomes() {
  const context = useContext(SavedHomesContext);
  if (!context) throw new Error("useSavedHomes must be used inside SavedHomesProvider.");
  return context;
}

function iso(value?: Timestamp | null) {
  return value instanceof Timestamp ? value.toDate().toISOString() : null;
}
