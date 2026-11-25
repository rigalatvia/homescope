import type { MLSConnectorHealth, MLSFetchOptions, MLSFetchedPage, RawMLSFeedListing } from "@/lib/mls/types";

export interface MLSFeedConnector {
  readonly connectorName: string;
  readonly sourceSystem: string;
  fetchAllListings(options?: MLSFetchOptions): Promise<RawMLSFeedListing[]>;
  fetchAllListingsPage?(options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>>;
  fetchActiveListingsPage?(options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>>;
  fetchNonActiveListingsPage?(options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>>;
  fetchUpdatedListings(since?: Date, options?: MLSFetchOptions): Promise<RawMLSFeedListing[]>;
  fetchUpdatedListingsPage?(since?: Date, options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>>;
  cleanupScope?(): string;
  fetchVerifiedActivePage?(cursor: string | null): Promise<{ items: RawMLSFeedListing[]; next: string | null; total: number }>;
  confirmAbsentKeys?(keys: string[], witness: string): Promise<Set<string>>;
  healthCheck(): Promise<MLSConnectorHealth>;
}
