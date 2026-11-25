"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { CleanupProgress } from "@/lib/mls/types";

type SyncMode = "full" | "incremental" | "cleanup";

interface SyncCounts {
  fetched: number;
  filtered: number;
  created: number;
  updated: number;
  deleted?: number;
  archived: number;
  failed: number;
}

interface SyncResponse {
  success: boolean;
  counts?: SyncCounts;
  result?: {
    complete?: boolean;
    cleanupProgress?: CleanupProgress;
    mode?: string;
    startedAt?: string;
    finishedAt?: string;
    notes?: string[];
    stats?: {
      fetched?: number;
      filtered?: number;
      normalized?: number;
      included?: number;
      excluded?: number;
      excludedPermToAdvertiseFalse?: number;
      hiddenByReason?: Record<string, number>;
      created?: number;
      updated?: number;
      archived?: number;
      upserted?: number;
      hidden?: number;
      unchanged?: number;
      snapshotsWritten?: number;
      failed?: number;
    };
  };
  error?: string;
  detail?: string;
}

interface SecretsCheckResponse {
  success: boolean;
  logs?: string[];
  error?: string;
  detail?: string;
}

interface ListingsStatsResponse {
  success: boolean;
  stats?: {
    manualCleanup?: CleanupProgress;
    totalRows: number;
    visibleRows: number;
    checkedAt: string;
    fullSyncNextPage: number;
    fullSyncCursorUpdatedAt: string | null;
    incrementalSinceIso: string | null;
    incrementalNextPage: number;
    incrementalCursorUpdatedAt: string | null;
    incrementalSweepStartedAt: string | null;
    cleanupNextPage: number;
    cleanupCursorUpdatedAt: string | null;
    schedulerLastRunAt: string | null;
    schedulerLastRunMode: string | null;
    schedulerLastRunStatus: string | null;
    schedulerLastRunUpdated: number;
    schedulerLastRunCreated: number;
    schedulerLastRunHidden: number;
    schedulerLastRunDeleted: number | null;
    schedulerLastRunFetched: number;
    schedulerLastRunFiltered: number;
    schedulerLastError: string | null;
    schedulerLastNote: string | null;
    manualLastRunAt: string | null;
    manualLastRunMode: string | null;
    manualLastRunStatus: string | null;
    manualLastRunUpdated: number;
    manualLastRunCreated: number;
    manualLastRunHidden: number;
    manualLastRunDeleted: number | null;
    manualLastRunFetched: number;
    manualLastRunFiltered: number;
    manualLastError: string | null;
  };
  error?: string;
}

async function parseApiResponse<T>(response: Response): Promise<T | null> {
  const raw = await response.text();
  if (!raw.trim()) return null;

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(summarizeNonJsonResponse(raw, response.status));
  }
}

function summarizeNonJsonResponse(raw: string, status: number): string {
  const trimmed = raw.trim();
  if (/<!doctype html>|<html/i.test(trimmed)) {
    if (/Internal Server Error/i.test(trimmed)) {
      return `The server returned an HTML Internal Server Error page (HTTP ${status}). This usually means the request hit a platform or upstream failure before JSON could be returned.`;
    }
    return `The server returned an unexpected HTML response (HTTP ${status}) instead of JSON.`;
  }

  return trimmed;
}

function mergeSyncCounts(current: SyncCounts | null, incoming: SyncCounts | null | undefined): SyncCounts | null {
  if (!incoming) return current;
  if (!current) {
    return {
      ...incoming,
      deleted: incoming.deleted
    };
  }

  return {
    fetched: current.fetched + incoming.fetched,
    filtered: current.filtered + incoming.filtered,
    created: current.created + incoming.created,
    updated: current.updated + incoming.updated,
    deleted: current.deleted == null || incoming.deleted == null ? undefined : current.deleted + incoming.deleted,
    archived: current.archived + incoming.archived,
    failed: current.failed + incoming.failed
  };
}

export function MlsSyncPanel() {
  const [adminToken, setAdminToken] = useState("");
  const [sinceIso, setSinceIso] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeMode, setActiveMode] = useState<SyncMode | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [lastCounts, setLastCounts] = useState<SyncCounts | null>(null);
  const [diagnosticLogs, setDiagnosticLogs] = useState<string>("");
  const [isCheckingSecrets, setIsCheckingSecrets] = useState(false);
  const [isRunningFullAll, setIsRunningFullAll] = useState(false);
  const [isRunningCleanupAll, setIsRunningCleanupAll] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [fullAllRunsCompleted, setFullAllRunsCompleted] = useState(0);
  const [progress, setProgress] = useState<CleanupProgress>();
  const [cleanupRunsCompleted, setCleanupRunsCompleted] = useState(0);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [listingsStats, setListingsStats] = useState<ListingsStatsResponse["stats"] | null>(null);
  const stopRequestedRef = useRef(false);
  const pagedLoopActiveRef = useRef(false);
  const autoLoadedStatsForTokenRef = useRef<string | null>(null);

  function appendDiagnosticLog(lines: string[]): void {
    const payload = lines.join("\n");
    setDiagnosticLogs((prev) => (prev ? `${prev}\n${payload}` : payload));
  }

  async function runSync(mode: SyncMode, options?: { resetCursorToFirstPage?: boolean; cleanupRun?: string }): Promise<SyncResponse> {
    if (!adminToken.trim()) {
      setErrorMessage("Admin token is required.");
      throw new Error("Admin token is required.");
    }

    setIsSubmitting(true);
    setActiveMode(mode);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const body: Record<string, string | boolean> = { mode, connectorKind: "ddf-treb" };
      if (mode === "cleanup" && options?.cleanupRun) body.cleanupRun = options.cleanupRun;
      if (mode === "incremental" && sinceIso.trim()) {
        body.sinceIso = sinceIso.trim();
      }
      if (mode === "full" && options?.resetCursorToFirstPage) {
        body.resetCursorToFirstPage = true;
      }

      const response = await fetch("/api/admin/mls-sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-sync-token": adminToken.trim()
        },
        body: JSON.stringify(body)
      });

      const json = await parseApiResponse<SyncResponse>(response);
      if (!json || !response.ok || !json.success) {
        const apiError = json?.error || `Sync failed with status ${response.status}.`;
        const apiDetail = json?.detail ? `${apiError} ${json.detail}` : apiError;
        throw new Error(apiDetail);
      }

      setLastCounts(json.counts ?? null);
      if (json.result?.cleanupProgress) setProgress(json.result.cleanupProgress);
      setSuccessMessage(json.result?.complete === false ? "Batch saved. More work remains." : `Sync completed successfully (${mode}).`);
      const stats = json.result?.stats;
      const hiddenByReason = stats?.hiddenByReason ?? {};
      const hiddenByReasonText =
        Object.keys(hiddenByReason).length > 0
          ? Object.entries(hiddenByReason)
              .map(([key, value]) => `${key}:${value}`)
              .join(", ")
          : "none";

      appendDiagnosticLog([
        `[sync] ${new Date().toISOString()} mode=${mode} status=${json.result?.complete === false ? "partial" : "success"}`,
        `[sync] fetched=${stats?.fetched ?? json.counts?.fetched ?? 0} filtered=${stats?.filtered ?? json.counts?.filtered ?? 0} normalized=${stats?.normalized ?? 0}`,
        `[sync] included=${stats?.included ?? 0} excluded=${stats?.excluded ?? 0} excludedPermToAdvertiseFalse=${stats?.excludedPermToAdvertiseFalse ?? 0}`,
        `[sync] created=${stats?.created ?? json.counts?.created ?? 0} updated=${stats?.updated ?? json.counts?.updated ?? 0} upserted=${stats?.upserted ?? 0} unchanged=${stats?.unchanged ?? 0}`,
        `[sync] archived=${stats?.archived ?? json.counts?.archived ?? 0} hidden=${stats?.hidden ?? 0} snapshotsWritten=${stats?.snapshotsWritten ?? 0} failed=${stats?.failed ?? json.counts?.failed ?? 0}`,
        `[sync] hiddenByReason=${hiddenByReasonText}`
      ]);
      if (json.result?.notes && json.result.notes.length > 0) {
        appendDiagnosticLog(json.result.notes.map((note) => `[sync-note] ${note}`));
      }
      if (mode !== "cleanup" || json.result?.complete) await loadListingsStats();
      return json;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync failed.";
      setErrorMessage(message);
      appendDiagnosticLog([`[sync-error] ${new Date().toISOString()} mode=${mode} message=${message}`]);
      throw error;
    } finally {
      setIsSubmitting(false);
      setActiveMode(null);
      if (!pagedLoopActiveRef.current) {
        setIsStopping(false);
        stopRequestedRef.current = false;
      }
    }
  }

  const loadListingsStats = useCallback(async () => {
    if (!adminToken.trim()) return;
    setIsLoadingStats(true);
    try {
      const response = await fetch("/api/admin/listings-stats", {
        method: "GET",
        headers: {
          "x-admin-sync-token": adminToken.trim()
        }
      });
      const json = await parseApiResponse<ListingsStatsResponse>(response);
      if (!json || !response.ok || !json.success || !json.stats) {
        throw new Error(json?.error || `Listings stats failed with status ${response.status}.`);
      }
      setListingsStats(json.stats);
      setProgress(json.stats.manualCleanup);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to load listings stats.";
      appendDiagnosticLog([`[stats-error] ${new Date().toISOString()} message=${message}`]);
    } finally {
      setIsLoadingStats(false);
    }
  }, [adminToken]);

  useEffect(() => {
    const token = adminToken.trim();
    if (!token) {
      autoLoadedStatsForTokenRef.current = null;
      setListingsStats(null);
      return;
    }

    if (autoLoadedStatsForTokenRef.current === token) return;
    autoLoadedStatsForTokenRef.current = token;
    void loadListingsStats();
  }, [adminToken, loadListingsStats]);

  useEffect(() => {
    const token = adminToken.trim();
    if (!token) return;

    const interval = window.setInterval(() => {
      void loadListingsStats();
    }, 30000);

    return () => window.clearInterval(interval);
  }, [adminToken, loadListingsStats]);

  async function runFullUntilEnd() {
    if (isRunningFullAll) return;
    setIsRunningFullAll(true);
    pagedLoopActiveRef.current = true;
    stopRequestedRef.current = false;
    setFullAllRunsCompleted(0);
    setErrorMessage("");
    setSuccessMessage("");

    // Safety guard only. In practice this should never be reached.
    const maxIterations = 5000;
    let cumulativeCounts: SyncCounts | null = null;

    try {
      for (let i = 0; i < maxIterations; i += 1) {
        if (stopRequestedRef.current) {
          setSuccessMessage(`Stop requested. Full sync paused after ${i} completed run(s).`);
          return;
        }
        const json = await runSync("full", { resetCursorToFirstPage: i === 0 });
        cumulativeCounts = mergeSyncCounts(cumulativeCounts, json.counts);
        setLastCounts(cumulativeCounts);
        setFullAllRunsCompleted(i + 1);
        if (stopRequestedRef.current) {
          setSuccessMessage(`Stop requested. Full sync paused after ${i + 1} completed run(s).`);
          return;
        }
        const notes = json.result?.notes || [];
        const reachedEnd = notes.some((note) => /reached end of feed|cursor reset to page 1/i.test(note));
        if (reachedEnd) {
          setSuccessMessage(
            `Full sync completed for all pages (cursor reached end of feed). Runs completed: ${i + 1}. Hidden records: ${cumulativeCounts?.archived ?? 0}. Deleted records: ${cumulativeCounts?.deleted ?? "not recorded"}.`
          );
          return;
        }
      }

      setSuccessMessage(
        "Stopped after safety limit. This is unexpected. Re-run Full (All Pages) to continue from current cursor."
      );
    } catch {
      // runSync already logs and sets error state
    } finally {
      setIsRunningFullAll(false);
      pagedLoopActiveRef.current = false;
      setIsStopping(false);
      stopRequestedRef.current = false;
    }
  }

  const cleanup = progress || listingsStats?.manualCleanup;

  async function runCleanupUntilEnd() {
    if (isRunningCleanupAll) return;
    setIsRunningCleanupAll(true);
    pagedLoopActiveRef.current = true;
    stopRequestedRef.current = false;
    setCleanupRunsCompleted(0);
    let cleanupRun: string | undefined;
    setErrorMessage("");
    setSuccessMessage("");

    const maxIterations = 500;
    let cumulativeCounts: SyncCounts | null = null;

    try {
      for (let i = 0; i < maxIterations; i += 1) {
        if (stopRequestedRef.current) {
          setSuccessMessage(`Stop requested. Cleanup paused after ${i} completed run(s).`);
          return;
        }

        const json = await runSync("cleanup", { cleanupRun });
        cleanupRun = json.result?.cleanupProgress?.run;
        cumulativeCounts = mergeSyncCounts(cumulativeCounts, json.counts);
        setLastCounts(cumulativeCounts);
        setCleanupRunsCompleted(i + 1);

        if (stopRequestedRef.current) {
          setSuccessMessage(`Stop requested. Cleanup paused after ${i + 1} completed run(s).`);
          return;
        }

        if (json.result?.complete && json.result.cleanupProgress?.phase === "complete") {
          setSuccessMessage(
            `Cleanup complete. Permanently deleted across this sweep: ${json.result.cleanupProgress.deleted}.`
          );
          return;
        }
      }

      setSuccessMessage(
        "Cleanup stopped after the safety limit. Re-run Cleanup to continue from the saved cleanup cursor."
      );
    } catch {
      // runSync already logs and sets error state
    } finally {
      setIsRunningCleanupAll(false);
      pagedLoopActiveRef.current = false;
      setIsStopping(false);
      stopRequestedRef.current = false;
    }
  }

  async function checkSecretsAccess() {
    setIsCheckingSecrets(true);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const response = await fetch("/api/admin/secrets-check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-sync-token": adminToken.trim()
        },
        body: JSON.stringify({})
      });

      const json = await parseApiResponse<SecretsCheckResponse>(response);
      if (!json || !response.ok || !json.success) {
        throw new Error(json?.error || json?.detail || `Secrets check failed with status ${response.status}.`);
      }

      const logs = (json.logs ?? []).join("\n");
      if (logs) {
        appendDiagnosticLog([logs]);
      } else {
        appendDiagnosticLog(["[secrets-check] No diagnostics logs returned."]);
      }
      setSuccessMessage("Secrets diagnostics completed.");
    } catch (error) {
      setDiagnosticLogs("");
      setErrorMessage(error instanceof Error ? error.message : "Secrets diagnostics failed.");
    } finally {
      setIsCheckingSecrets(false);
    }
  }

  async function requestStopRun() {
    if (!adminToken.trim()) {
      setErrorMessage("Admin token is required.");
      return;
    }

    setIsStopping(true);
    setErrorMessage("");

    try {
      const response = await fetch("/api/admin/mls-sync", {
        method: "DELETE",
        headers: {
          "x-admin-sync-token": adminToken.trim()
        }
      });

      const json = await parseApiResponse<{ success?: boolean; error?: string }>(response);
      if (!response.ok || !json?.success) {
        throw new Error(json?.error || `Stop request failed with status ${response.status}.`);
      }

      stopRequestedRef.current = true;
      setSuccessMessage("Stop requested. The current sync will pause after the current batch/page boundary.");
      appendDiagnosticLog([`[sync-stop] ${new Date().toISOString()} stop requested by admin`]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Stop request failed.");
      setIsStopping(false);
    }
  }

  function confirmAndRunCleanup() {
    const confirmed = window.confirm(
      "Run Cleanup will reconcile Firestore against the current active feed, continue across multiple batches, and delete listings not present in that active set. Are you sure you want to continue?"
    );
    if (!confirmed) return;
    void runCleanupUntilEnd();
  }

  return (
    <div className="rounded-3xl border border-brand-100 bg-white p-6 shadow-soft sm:p-8">
      <div className="space-y-4">
        <label className="block text-sm font-semibold text-brand-800">
          Admin Sync Token
          <input
            type="password"
            value={adminToken}
            onChange={(event) => setAdminToken(event.target.value)}
            className="mt-1 w-full rounded-lg border border-brand-200 px-3 py-2"
            placeholder="Enter MLS_SYNC_ADMIN_TOKEN"
          />
        </label>

        <label className="block text-sm font-semibold text-brand-800">
          Incremental Since (optional ISO timestamp)
          <input
            type="text"
            value={sinceIso}
            onChange={(event) => setSinceIso(event.target.value)}
            className="mt-1 w-full rounded-lg border border-brand-200 px-3 py-2"
            placeholder="2026-04-10T00:00:00.000Z"
          />
        </label>

        <div className="flex flex-wrap items-center gap-3 text-xs text-brand-700">
          <p>Leave this blank to use the saved incremental cursor. Filling it in overrides the cursor and can make the run much longer.</p>
          {sinceIso.trim() ? (
            <button
              type="button"
              onClick={() => setSinceIso("")}
              className="rounded-full border border-brand-300 px-3 py-1.5 font-semibold text-brand-900"
            >
              Use Saved Cursor
            </button>
          ) : null}
        </div>

        {sinceIso.trim() ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            This manual run will start from <span className="font-mono">{sinceIso.trim()}</span> instead of the saved cursor. That can replay a large backlog and may take much longer than the nightly job.
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => runSync("full")}
            disabled={isSubmitting || isRunningFullAll || isRunningCleanupAll}
            className="rounded-full bg-brand-800 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {isSubmitting && activeMode === "full" ? "Running..." : "Run Full Sync"}
          </button>
          <button
            type="button"
            onClick={runFullUntilEnd}
            disabled={isSubmitting || isRunningFullAll || isRunningCleanupAll}
            className="rounded-full border border-brand-300 px-4 py-2.5 text-sm font-semibold text-brand-900 disabled:opacity-60"
          >
            {isRunningFullAll ? "Running All..." : "Run Full (All Pages)"}
          </button>
          <button
            type="button"
            onClick={() => runSync("incremental")}
            disabled={isSubmitting || isRunningFullAll || isRunningCleanupAll}
            className="rounded-full border border-brand-300 px-4 py-2.5 text-sm font-semibold text-brand-900 disabled:opacity-60"
          >
            {isSubmitting && activeMode === "incremental" ? "Running..." : "Run Incremental"}
          </button>
          <button
            type="button"
            onClick={confirmAndRunCleanup}
            disabled={isSubmitting || isRunningFullAll || isRunningCleanupAll}
            className="rounded-full border border-brand-300 px-4 py-2.5 text-sm font-semibold text-brand-900 disabled:opacity-60"
          >
            {isRunningCleanupAll ? "Running Cleanup..." : isSubmitting && activeMode === "cleanup" ? "Running..." : "Run Cleanup"}
          </button>
        </div>

        <button
          type="button"
          onClick={requestStopRun}
          disabled={(!isSubmitting && !isRunningFullAll && !isRunningCleanupAll) || isStopping}
          className="rounded-full border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-60"
        >
          {isStopping ? "Stopping..." : "Stop Run"}
        </button>

        {isRunningFullAll ? (
          <p className="text-xs text-brand-700">
            Full all-pages run is active. Completed runs in this session: {fullAllRunsCompleted}
          </p>
        ) : null}
        {isRunningCleanupAll ? (
          <p className="text-xs text-brand-700">
            Cleanup active-feed reconciliation is running. Completed runs in this session: {cleanupRunsCompleted}
          </p>
        ) : null}

        <button
          type="button"
          onClick={checkSecretsAccess}
          disabled={isCheckingSecrets}
          className="rounded-full border border-brand-300 px-4 py-2.5 text-sm font-semibold text-brand-900 disabled:opacity-60"
        >
          {isCheckingSecrets ? "Checking Secrets..." : "Check Secrets Access"}
        </button>

        <button
          type="button"
          onClick={loadListingsStats}
          disabled={isLoadingStats}
          className="rounded-full border border-brand-300 px-4 py-2.5 text-sm font-semibold text-brand-900 disabled:opacity-60"
        >
          {isLoadingStats ? "Loading Stats..." : "Refresh Listings Stats"}
        </button>
      </div>

      {successMessage && (
        <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{successMessage}</p>
      )}
      {errorMessage && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{errorMessage}</p>}

      {cleanup && (
        <div className="mt-4 rounded-xl border border-brand-100 p-4 text-sm">
          <p className="font-semibold">Manual cleanup: {cleanup.phase}</p>
          <p>Feed pages: {cleanup.pages} · Feed records: {cleanup.feedRows} · Stored listings checked: {cleanup.checked}</p>
          <p>Confirmed obsolete: {cleanup.deleted + cleanup.pendingConfirmed} · Permanently deleted: {cleanup.deleted} · Failed deletion batches: {cleanup.failures}</p>
          <p>Remaining to check: {cleanup.phase === "complete" ? 0 : cleanup.phase === "delete" ? Math.max(0, cleanup.estimatedTotal - cleanup.checked) + " (estimate)" : "Awaiting verified feed"}</p>
        </div>
      )}
      {lastCounts && (
        <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50/70 p-4">
          <p className="text-sm font-semibold text-brand-900">Last Sync Counts</p>
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm text-brand-800 sm:grid-cols-3">
            <p>Fetched: {lastCounts.fetched}</p>
            <p>Filtered: {lastCounts.filtered}</p>
              <p>Created: {lastCounts.created}</p>
              <p>Updated: {lastCounts.updated}</p>
              <p>Hidden: {lastCounts.archived}</p>
              <p>Deleted: {lastCounts.deleted ?? "Not recorded"}</p>
              <p>Failed: {lastCounts.failed}</p>
            </div>
          </div>
      )}

      {listingsStats && (
        <>
          <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50/70 p-4">
            <p className="text-sm font-semibold text-brand-900">Listings Collection Stats</p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm text-brand-800 sm:grid-cols-3">
              <p>Total Rows: {listingsStats.totalRows}</p>
              <p>Visible Rows: {listingsStats.visibleRows}</p>
              <p>Checked: {new Date(listingsStats.checkedAt).toLocaleString()}</p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50/70 p-4">
            <p className="text-sm font-semibold text-brand-900">Sync Progress</p>
            <div className="mt-2 grid grid-cols-1 gap-2 text-sm text-brand-800 sm:grid-cols-2">
              <p>Full Sync Next Page: {listingsStats.fullSyncNextPage}</p>
              <p>
                Full Cursor Updated: {listingsStats.fullSyncCursorUpdatedAt ? new Date(listingsStats.fullSyncCursorUpdatedAt).toLocaleString() : "-"}
              </p>
              <p>
                Incremental Since: {listingsStats.incrementalSinceIso ? new Date(listingsStats.incrementalSinceIso).toLocaleString() : "-"}
              </p>
              <p>Incremental Next Page: {listingsStats.incrementalNextPage}</p>
              <p>
                Incremental Cursor Updated: {listingsStats.incrementalCursorUpdatedAt ? new Date(listingsStats.incrementalCursorUpdatedAt).toLocaleString() : "-"}
              </p>
              <p>
                Incremental Sweep Started: {listingsStats.incrementalSweepStartedAt ? new Date(listingsStats.incrementalSweepStartedAt).toLocaleString() : "-"}
              </p>
              <p>Scheduled cleanup next page: {listingsStats.cleanupNextPage}</p>
              <p>
                Scheduled cleanup cursor updated: {listingsStats.cleanupCursorUpdatedAt ? new Date(listingsStats.cleanupCursorUpdatedAt).toLocaleString() : "-"}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50/70 p-4">
            <p className="text-sm font-semibold text-brand-900">Last Manual Run</p>
            <div className="mt-2 grid grid-cols-1 gap-2 text-sm text-brand-800 sm:grid-cols-2">
              <p>Last Run At: {listingsStats.manualLastRunAt ? new Date(listingsStats.manualLastRunAt).toLocaleString() : "No manual run recorded yet"}</p>
              <p>Status: {listingsStats.manualLastRunStatus ?? "-"}</p>
              <p>Mode: {listingsStats.manualLastRunMode ?? "-"}</p>
              <p>Updated Records: {listingsStats.manualLastRunUpdated}</p>
              <p>Created Records: {listingsStats.manualLastRunCreated}</p>
              <p>Hidden Records: {listingsStats.manualLastRunHidden}</p>
              <p>Deleted Records: {listingsStats.manualLastRunDeleted ?? "Not recorded"}</p>
              <p>
                Fetched/Filtered: {listingsStats.manualLastRunFetched}/{listingsStats.manualLastRunFiltered}
              </p>
              {listingsStats.manualLastError ? <p className="text-red-700 sm:col-span-2">Last Error: {listingsStats.manualLastError}</p> : null}
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50/70 p-4">
            <p className="text-sm font-semibold text-brand-900">Nightly Incremental + Cleanup Status</p>
            <div className="mt-2 grid grid-cols-1 gap-2 text-sm text-brand-800 sm:grid-cols-2">
              <p>Last Run At: {listingsStats.schedulerLastRunAt ? new Date(listingsStats.schedulerLastRunAt).toLocaleString() : "No run recorded yet"}</p>
              <p>Status: {listingsStats.schedulerLastRunStatus ?? "-"}</p>
              <p>Mode: {listingsStats.schedulerLastRunMode ?? "-"}</p>
              <p>Updated Records: {listingsStats.schedulerLastRunUpdated}</p>
              <p>Created Records: {listingsStats.schedulerLastRunCreated}</p>
              <p>Hidden Records: {listingsStats.schedulerLastRunHidden}</p>
              <p>Deleted Records: {listingsStats.schedulerLastRunDeleted ?? "Not recorded"}</p>
              <p>
                Fetched/Filtered: {listingsStats.schedulerLastRunFetched}/{listingsStats.schedulerLastRunFiltered}
              </p>
              {listingsStats.schedulerLastNote ? <p className="text-brand-700 sm:col-span-2">Last Note: {listingsStats.schedulerLastNote}</p> : null}
              {listingsStats.schedulerLastError ? <p className="text-red-700 sm:col-span-2">Last Error: {listingsStats.schedulerLastError}</p> : null}
            </div>
          </div>
        </>
      )}

      <div className="mt-5">
        <p className="mb-2 text-sm font-semibold text-brand-900">Diagnostics Log</p>
        <textarea
          readOnly
          value={diagnosticLogs}
          placeholder="Run 'Check Secrets Access' to view server secret/env diagnostics."
          rows={10}
          className="w-full rounded-xl border border-brand-200 bg-brand-50/50 p-3 font-mono text-xs text-brand-900"
        />
      </div>
    </div>
  );
}
