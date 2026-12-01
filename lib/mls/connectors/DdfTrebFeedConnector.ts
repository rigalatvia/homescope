import { createHash } from "node:crypto";
import { logSyncInfo, logSyncWarn } from "@/lib/mls/utils/logger";
import { verifiedDdfOffice } from "@/lib/mls/config/listing-offices";
import { withRetry } from "@/lib/mls/utils/retry";
import { remainingSyncTime } from "@/lib/mls/sync/execution";
import type {
  MLSConnectorHealth,
  MLSFetchOptions,
  MLSFetchedPage,
  MLSListingMedia,
  RawMLSFeedListing
} from "@/lib/mls/types";
import type { MLSFeedConnector } from "@/lib/mls/connectors/MLSFeedConnector";

type JsonObject = Record<string, unknown>;

interface DdfConfig {
  sourceSystem: string;
  tokenUrl: string;
  listingsUrl: string;
  replicationUrl: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  requestTimeoutMs: number;
  pageSize: number;
  maxRetries: number;
  topParam: string;
  sinceFilterField: string;
  baseFilter: string | null;
  orderBy: string;
}

export class DdfTrebFeedConnector implements MLSFeedConnector {
  readonly connectorName = "ddf-treb";
  readonly sourceSystem: string;
  private readonly config: DdfConfig;
  private accessToken: string | null = null;

  constructor() {
    this.config = {
      sourceSystem: process.env.MLS_SOURCE_SYSTEM || "toronto-board-ddf",
      tokenUrl: requiredEnv("DDF_TOKEN_URL"),
      listingsUrl: requiredEnv("DDF_LISTINGS_URL"),
      replicationUrl: process.env.DDF_REPLICATION_URL || buildReplicationUrl(requiredEnv("DDF_LISTINGS_URL")),
      clientId: requiredEnv("DDF_CLIENT_ID"),
      clientSecret: requiredEnv("DDF_CLIENT_SECRET"),
      scope: process.env.DDF_SCOPE || "DDFApi_Read",
      requestTimeoutMs: Number(process.env.DDF_REQUEST_TIMEOUT_MS || 60000),
      pageSize: Math.min(Number(process.env.DDF_PAGE_SIZE || process.env.MLS_PAGE_SIZE || 100), 100),
      maxRetries: Number(process.env.DDF_MAX_RETRIES || 3),
      topParam: process.env.DDF_TOP_PARAM || "$top",
      sinceFilterField: process.env.DDF_SINCE_FILTER_FIELD || "ModificationTimestamp",
      baseFilter: process.env.DDF_BASE_FILTER || buildDefaultResidentialFilter(),
      orderBy: process.env.DDF_ORDER_BY || "ListingId"
    };
    this.sourceSystem = this.config.sourceSystem;
  }

  async fetchAllListings(options?: MLSFetchOptions): Promise<RawMLSFeedListing[]> {
    const responseItems = await this.fetchPaginated(undefined, options, undefined, true);
    return responseItems.map((item, index) => this.mapDdfRecordToRawListing(item, index));
  }

  async fetchAllListingsPage(options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>> {
    const page = await this.fetchPage(undefined, options, undefined, true);
    return {
      items: page.items.map((item, index) => this.mapDdfRecordToRawListing(item, index)),
      nextCursor: page.nextCursor
    };
  }

  async fetchActiveListingsPage(options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>> {
    let page: { items: JsonObject[]; nextCursor: string | null };
    try {
      page = await this.fetchPage(undefined, options, buildDefaultResidentialFilter(), true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown cleanup feed error";
      logSyncWarn("DDF current listings endpoint rejected cleanup query; retrying via replication endpoint", {
        page: options?.page ?? 1,
        message
      });
      page = await this.fetchPage(undefined, options, buildDefaultResidentialFilter(), false);
    }
    const isInitialRequest = !(typeof options?.cursor === "string" && options.cursor.trim());
    if (isInitialRequest && page.items.length === 0 && !page.nextCursor) {
      logSyncInfo("DDF current listings endpoint returned no cleanup rows; retrying via replication endpoint", {
        page: options?.page ?? 1
      });
      page = await this.fetchPage(undefined, options, buildDefaultResidentialFilter(), false);
    }
    return {
      items: page.items.map((item, index) => this.mapDdfRecordToRawListing(item, index)),
      nextCursor: page.nextCursor
    };
  }

  async fetchNonActiveListingsPage(options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>> {
    let page: { items: JsonObject[]; nextCursor: string | null };
    try {
      page = await this.fetchPage(undefined, options, buildNonActiveResidentialFilter(), true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown current-feed error";
      logSyncWarn("DDF current listings endpoint rejected non-active query; retrying via replication endpoint", {
        page: options?.page ?? 1,
        message
      });
      page = await this.fetchPage(undefined, options, buildNonActiveResidentialFilter(), false);
    }
    const isInitialRequest = !(typeof options?.cursor === "string" && options.cursor.trim());
    if (isInitialRequest && page.items.length === 0 && !page.nextCursor) {
      logSyncInfo("DDF current listings endpoint returned no non-active rows; retrying via replication endpoint", {
        page: options?.page ?? 1
      });
      page = await this.fetchPage(undefined, options, buildNonActiveResidentialFilter(), false);
    }
    return {
      items: page.items.map((item, index) => this.mapDdfRecordToRawListing(item, index)),
      nextCursor: page.nextCursor
    };
  }

  async fetchUpdatedListings(since?: Date, options?: MLSFetchOptions): Promise<RawMLSFeedListing[]> {
    // Incremental sync should use the current listings endpoint. In practice the
    // replication feed is better for full-feed reconciliation, but the
    // date-filtered incremental query has been returning 400s upstream there.
    // Cleanup/full sync now own the authoritative removal path for non-active
    // rows, so incremental can safely focus on current changed listings.
    const responseItems = await this.fetchPaginated(since, options, undefined, true);
    return responseItems.map((item, index) => this.mapDdfRecordToRawListing(item, index));
  }

  async fetchUpdatedListingsPage(since?: Date, options?: MLSFetchOptions): Promise<MLSFetchedPage<RawMLSFeedListing>> {
    const page = await this.fetchPage(since, options, undefined, true);
    return {
      items: page.items.map((item, index) => this.mapDdfRecordToRawListing(item, index)),
      nextCursor: page.nextCursor
    };
  }

  cleanupScope() {
    const base = new URL(this.config.listingsUrl);
    if (base.search || base.hash || base.username || base.password || !/\/Property\/?$/i.test(base.pathname)) {
      throw new Error("Manual cleanup requires an unfiltered DDF Property endpoint.");
    }
    return createHash("sha256").update(JSON.stringify([this.config.listingsUrl, this.config.tokenUrl,
      this.config.clientId, this.config.scope, this.sourceSystem, this.activeCleanupFilter()])).digest("hex");
  }

  private activeCleanupFilter() {
    // DDF rejects a StandardStatus predicate. fetchVerifiedActivePage checks
    // every returned status before the page can enter the cleanup manifest.
    return buildDefaultResidentialFilter();
  }

  private async countedPropertyPage(url: URL) {
    const payload = await this.fetchListingsPage(url.toString(), undefined, true);
    if (!isJsonObject(payload) || !Array.isArray(payload.value) ||
        typeof payload["@odata.count"] !== "number" || !Number.isSafeInteger(payload["@odata.count"]) ||
        payload["@odata.count"] < 0) throw new Error("Expected a counted DDF Property page.");
    const continuation = payload["@odata.nextLink"];
    if (continuation !== undefined && (typeof continuation !== "string" || !continuation.trim())) {
      throw new Error("Invalid DDF continuation.");
    }
    return { rows: extractListingsArray(payload), next: continuation as string | undefined, total: payload["@odata.count"] };
  }

  private checkedCleanupUrl(raw: string) {
    const base = new URL(this.config.listingsUrl);
    const url = new URL(raw, base);
    if (url.origin !== base.origin || url.pathname !== base.pathname || url.username || url.password ||
        url.searchParams.get("$filter") !== this.activeCleanupFilter() ||
        url.searchParams.get("$orderby") !== "ListingKey asc") throw new Error("DDF cleanup coverage changed.");
    return url;
  }

  async fetchVerifiedActivePage(cursor: string | null) {
    const url = cursor ? this.checkedCleanupUrl(cursor) : new URL(this.config.listingsUrl);
    if (!cursor) {
      url.searchParams.set("$filter", this.activeCleanupFilter());
      url.searchParams.set("$orderby", "ListingKey asc");
      url.searchParams.set("$count", "true");
    }
    const page = await this.countedPropertyPage(url);
    const items = page.rows.map((row, i) => {
      if (typeof row.ListingKey !== "string" || !row.ListingKey.trim() || row.StandardStatus !== "Active") {
        throw new Error("DDF returned an unexpected active listing identity or status.");
      }
      return this.mapDdfRecordToRawListing(row, i);
    });
    return { items, total: page.total, next: page.next ? this.checkedCleanupUrl(page.next).toString() : null };
  }

  async confirmAbsentKeys(keys: string[], witness: string) {
    const url = new URL(this.config.listingsUrl);
    const requested = new Set([...keys, witness]);
    url.searchParams.set("$filter", [...requested].map(key => "ListingKey eq '" + key.replaceAll("'", "''") + "'").join(" or "));
    url.searchParams.set("$select", "ListingKey,StandardStatus");
    url.searchParams.set("$count", "true");
    url.searchParams.set("$top", String(requested.size));
    const { rows, next, total } = await this.countedPropertyPage(url);
    if (next || total !== rows.length) throw new Error("Incomplete DDF candidate recheck.");
    const absent = new Set(keys);
    const returned = new Set<string>();
    let witnessActive = false;
    for (const row of rows) {
      const key = row.ListingKey;
      if (typeof key !== "string" || !requested.has(key) || returned.has(key)) throw new Error("Unexpected DDF recheck identity.");
      returned.add(key);
      if (key === witness && row.StandardStatus === "Active") witnessActive = true;
      // Retain any returned property, including ambiguous or transitional statuses.
      absent.delete(key);
    }
    if (!witnessActive) throw new Error("DDF recheck could not confirm the active control listing.");
    return absent;
  }

  async healthCheck(): Promise<MLSConnectorHealth> {
    try {
      const rows = await this.fetchPaginated(undefined, { page: 1, pageSize: 1 });
      return {
        ok: true,
        connector: "ddf-treb",
        message: `DDF connector healthy. Sample rows fetched: ${rows.length}.`,
        checkedAt: new Date().toISOString()
      };
    } catch (error) {
      return {
        ok: false,
        connector: "ddf-treb",
        message: error instanceof Error ? error.message : "Health check failed",
        checkedAt: new Date().toISOString()
      };
    }
  }

  private async fetchPaginated(
    since?: Date,
    options?: MLSFetchOptions,
    baseFilterOverride?: string | null,
    forceCurrentListingsEndpoint = false
  ): Promise<JsonObject[]> {
    const rows: JsonObject[] = [];
    const limitPageSize = options?.pageSize ?? this.config.pageSize;
    const requestedPage = options?.page && options.page > 0 ? options.page : null;
    const requestedCursor = typeof options?.cursor === "string" && options.cursor.trim() ? options.cursor.trim() : null;

    if (requestedPage != null || requestedCursor != null) {
      const url =
        requestedCursor ||
        this.buildListingsUrl(limitPageSize, since, true, requestedPage ?? 1, baseFilterOverride, forceCurrentListingsEndpoint);
      const payload = await this.fetchListingsPage(url, since);
      const items = extractListingsArray(payload);
      logSyncInfo("DDF page fetched", { requestedPage, requestedCursor: requestedCursor ? "provided" : null, count: items.length });
      return items;
    }

    let nextUrl: string | null = null;
    let isFirstPage = true;

    while (true) {
      const url =
        nextUrl || this.buildListingsUrl(limitPageSize, since, isFirstPage, 1, baseFilterOverride, forceCurrentListingsEndpoint);
      const payload = await this.fetchListingsPage(url, since);
      const items = extractListingsArray(payload);
      rows.push(...items);
      isFirstPage = false;

      nextUrl = extractNextUrl(payload);
      if (!nextUrl) {
        if (items.length < limitPageSize) break;
        break;
      }

      if (items.length === 0) break;
    }

    logSyncInfo("DDF fetch completed", { fetched: rows.length });
    return rows;
  }

  private async fetchPage(
    since?: Date,
    options?: MLSFetchOptions,
    baseFilterOverride?: string | null,
    forceCurrentListingsEndpoint = false
  ): Promise<{ items: JsonObject[]; nextCursor: string | null }> {
    const limitPageSize = options?.pageSize ?? this.config.pageSize;
    const requestedPage = options?.page && options.page > 0 ? options.page : null;
    const requestedCursor = typeof options?.cursor === "string" && options.cursor.trim() ? options.cursor.trim() : null;
    const isFirstPage = !requestedCursor;
    const url =
      requestedCursor ||
      this.buildListingsUrl(
        limitPageSize,
        since,
        isFirstPage,
        requestedPage ?? 1,
        baseFilterOverride,
        forceCurrentListingsEndpoint
      );
    const payload = await this.fetchListingsPage(url, since);
    const items = extractListingsArray(payload);
    const nextCursor = extractNextUrl(payload);
    logSyncInfo("DDF cursor page fetched", {
      requestedPage,
      requestedCursor: requestedCursor ? "provided" : null,
      count: items.length,
      hasNextCursor: Boolean(nextCursor)
    });
    return { items, nextCursor };
  }

  private buildListingsUrl(
    pageSize: number,
    since?: Date,
    isFirstPage = true,
    page = 1,
    baseFilterOverride?: string | null,
    forceCurrentListingsEndpoint = false
  ): string {
    // The replication endpoint exposes PropertyIdentifier rows and rejects
    // full Property filters such as PropertySubType. Use the current listings
    // endpoint whenever a caller needs full listing records.
    const baseUrl = forceCurrentListingsEndpoint ? this.config.listingsUrl : this.config.replicationUrl;
    const url = new URL(baseUrl);
    url.searchParams.set(this.config.topParam, String(pageSize));
    const skip = Math.max(0, page - 1) * pageSize;
    if (skip > 0) {
      url.searchParams.set("$skip", String(skip));
    }
    if (this.config.orderBy) {
      url.searchParams.set("$orderby", this.config.orderBy);
    }
    const filters: string[] = [];
    const baseFilter = baseFilterOverride ?? this.config.baseFilter;
    if (baseFilter) {
      filters.push(baseFilter);
    }
    if (since && isFirstPage) {
      const iso = since.toISOString();
      filters.push(`${this.config.sinceFilterField} gt ${iso}`);
    }
    if (filters.length > 0) {
      url.searchParams.set("$filter", filters.map((part) => `(${part})`).join(" and "));
    }
    return url.toString();
  }

  private async fetchListingsPage(url: string, since?: Date, verifiedCleanup = false): Promise<unknown> {
    const token = await this.getValidAccessToken();
    const attemptRequest = async (): Promise<unknown> => {
      const response = await this.fetchWithTimeout(url, {
        method: "GET",
        ...(verifiedCleanup && { redirect: "error" }),
        headers: {
          ...(verifiedCleanup && { Prefer: "odata.maxpagesize=50" }),
          Accept: "application/json",
          Authorization: `Bearer ${token}`
        }
      }, since ? "incremental listings request" : "listings request");

      if (response.status === 401) {
        this.accessToken = null;
        const refreshedToken = await this.getValidAccessToken();
        const retryResponse = await this.fetchWithTimeout(url, {
          method: "GET",
          ...(verifiedCleanup && { redirect: "error" }),
          headers: {
            ...(verifiedCleanup && { Prefer: "odata.maxpagesize=50" }),
            Accept: "application/json",
            Authorization: `Bearer ${refreshedToken}`
          }
        }, since ? "incremental listings retry after token refresh" : "listings retry after token refresh");
        if (!retryResponse.ok) {
          throw new Error(`DDF listings request failed after token refresh (${retryResponse.status}).`);
        }
        return retryResponse.json();
      }

      if (!response.ok) {
        throw new Error(`DDF listings request failed (${response.status})${since ? " during incremental sync" : ""}.`);
      }
      return response.json();
    };

    return withRetry(attemptRequest, {
      retries: this.config.maxRetries,
      shouldRetry: (error) => remainingSyncTime() > 5000 && shouldRetryDdfError(error)
    });
  }

  private async getValidAccessToken(): Promise<string> {
    if (this.accessToken) return this.accessToken;
    this.accessToken = await this.requestAccessToken();
    return this.accessToken;
  }

  private async requestAccessToken(): Promise<string> {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      scope: this.config.scope
    });

    const response = await this.fetchWithTimeout(this.config.tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json"
      },
      body: body.toString()
    }, "token request");

    if (!response.ok) {
      throw new Error(`DDF token request failed (${response.status}).`);
    }

    const payload = (await response.json()) as JsonObject;
    const token = pickString(payload, ["access_token", "token", "jwt", "id_token"]);
    if (!token) {
      throw new Error("DDF token response did not include an access token.");
    }

    logSyncInfo("DDF token acquired", { provider: "ddf", sourceSystem: this.sourceSystem });
    return token;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, operationLabel: string): Promise<Response> {
    const controller = new AbortController();
    const timeoutMs = Math.min(this.config.requestTimeoutMs, remainingSyncTime());
    if (timeoutMs <= 0) throw new Error("MLS runtime budget reached; resume from saved cursor.");
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
    } catch (error) {
      if (isAbortError(error)) {
        throw new Error(`DDF ${operationLabel} timed out after ${timeoutMs}ms.`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private mapDdfRecordToRawListing(record: JsonObject, index: number): RawMLSFeedListing {
    const sourceListingKey =
      pickString(record, ["ListingKey", "listingKey", "Id", "id", "ListingId"]);
    if (!sourceListingKey) throw new Error(`DDF record ${index} has no stable listing identifier; checkpoint retained.`);
    const leaseAmount = pickNumber(record, ["LeaseAmount", "LeasePrice"]);
    const leasePrice = pickNumber(record, ["LeasePrice"]);
    const totalActualRent = pickNumber(record, ["TotalActualRent"]);
    const leaseAmountFrequency = pickString(record, ["LeaseAmountFrequency"]);
    const leasePerUnit = pickString(record, ["LeasePerUnit"]);
    const existingLeaseType = pickString(record, ["ExistingLeaseType", "LeaseType"]);
    const listPrice = pickNumber(record, ["ListPrice", "Price"]);

    return {
      sourceSystem: this.sourceSystem,
      sourceListingKey,
      mlsNumber: pickString(record, ["MlsNumber", "MLSNumber", "ListingNumber", "ListingId", "Id"]),
      listAgentNationalAssociationId: pickString(record, ["ListAgentNationalAssociationId"]),
      listAgentKey: pickString(record, ["ListAgentKey"]),
      propertyClass: pickString(record, [
        "PropertyClass",
        "PropertyClassName",
        "PropertyCategory",
        "PropertyTypeGroup",
        "PropertyTypeDetail",
        "PropertyUse",
        "OwnershipType",
        "Class",
        "PropertyType",
        "PropertySubType",
        "TypeOwn1Out",
        "TypeOwn",
        "BuildingType",
        "BuildingTypeName"
      ]),
      transactionType: inferTransactionType(record),
      permToAdvertise: pickPermToAdvertise(record),
      permissionSignals: {
        permToAdvertise: readRawPermissionSignal(record, "PermToAdvertise"),
        permToAdvertiseYN: readRawPermissionSignal(record, "PermToAdvertiseYN"),
        permitToAdvertise: readRawPermissionSignal(record, "PermitToAdvertise"),
        internetEntireListingDisplayYN: readRawPermissionSignal(record, "InternetEntireListingDisplayYN"),
        internetAddressDisplayYN: readRawPermissionSignal(record, "InternetAddressDisplayYN")
      },
      municipality: pickString(record, ["City", "Municipality", "CommunityName"]),
      area: pickString(record, ["Area", "Community", "Neighbourhood"]),
      address: {
        streetNumber: pickString(record, ["StreetNumber", "StreetNum"]),
        streetName: pickString(record, ["StreetName", "Street"]),
        unit: pickString(record, ["UnitNumber", "UnitNum", "Apt"]),
        fullAddress: pickString(record, ["UnparsedAddress", "Address", "FullAddress"]),
        postalCode: pickString(record, ["PostalCode", "Postcode", "Zip"])
      },
      listPrice,
      leaseAmount,
      leasePrice,
      totalActualRent,
      leaseAmountFrequency,
      leasePerUnit,
      existingLeaseType,
      bedrooms: pickNumber(record, ["BedroomsTotal", "Bedrooms", "Beds"]),
      bathrooms: pickNumber(record, ["BathroomsTotalInteger", "Bathrooms", "Baths"]),
      livingArea: pickNumber(record, ["LivingArea"]),
      livingAreaUnits: pickString(record, ["LivingAreaUnits"]),
      livingAreaMinimum: pickNumber(record, ["LivingAreaMinimum"]),
      livingAreaMaximum: pickNumber(record, ["LivingAreaMaximum"]),
      propertyType: pickString(record, [
        "PropertyType",
        "PropertySubType",
        "PropertyTypeDetail",
        "Type",
        "TypeOwn1Out",
        "BuildingType",
        "BuildingTypeName"
      ]),
      commonInterest: pickString(record, ["CommonInterest"]),
      structureType: pickStringArray(record, ["StructureType", "BuildingType", "BuildingTypeName"]),
      propertyAttached: pickBoolean(record, ["PropertyAttachedYN"]),
      style: pickString(record, ["ArchitecturalStyle", "Style"]),
      publicRemarks: pickString(record, ["PublicRemarks", "Remarks", "Description"]),
      images: mapImages(record),
      coordinates: {
        latitude: pickNumber(record, ["Latitude", "Lat"]),
        longitude: pickNumber(record, ["Longitude", "Lng", "Lon"])
      },
      brokerageName: verifiedDdfOffice(pickString(record, ["ListOfficeKey"]), this.sourceSystem) || pickString(record, ["ListOfficeName", "BrokerageName"]),
      listingOfficeName: verifiedDdfOffice(pickString(record, ["ListOfficeKey"]), this.sourceSystem) || pickString(record, ["ListOfficeName"]),
      listingOfficeKey: pickString(record, ["ListOfficeKey"]),
      socialRestricted: ["PermToAdvertise", "PermToAdvertiseYN", "PermitToAdvertise", "InternetEntireListingDisplayYN", "InternetAddressDisplayYN"].some((key) => {
        const value = record[key];
        return value === false || value === 0 || (typeof value === "string" && ["no", "n", "false", "0"].includes(value.trim().toLowerCase()));
      }),
      status: pickString(record, ["StandardStatus", "Status"]),
      sourceUpdatedAt: pickString(record, ["ModificationTimestamp", "SourceUpdatedAt", "UpdatedAt", "Timestamp"])
    };
  }
}

function buildReplicationUrl(listingsUrl: string): string {
  return listingsUrl.endsWith("/") ? `${listingsUrl}PropertyReplication()` : `${listingsUrl}/PropertyReplication()`;
}

function readRawPermissionSignal(record: JsonObject, key: string): string | boolean | null {
  const value = record[key];
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value;
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : String(value);
  return null;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required server env var: ${name}`);
  }
  return value;
}

function pickString(record: JsonObject, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

function pickNumber(record: JsonObject, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.replace(/[,$]/g, ""));
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function pickStringArray(record: JsonObject, keys: string[]): string[] | null {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      const items = value
        .map((item) => (typeof item === "string" ? item.trim() : typeof item === "number" ? String(item) : ""))
        .filter(Boolean);
      if (items.length > 0) return items;
    }
    if (typeof value === "string" && value.trim()) return [value.trim()];
  }
  return null;
}

function pickPermToAdvertise(record: JsonObject): "Yes" | "No" | boolean | null {
  // For this feed, use InternetEntireListingDisplayYN as the authoritative public-display permission signal.
  const internetEntire = pickBoolean(record, ["InternetEntireListingDisplayYN"]);
  if (internetEntire != null) return internetEntire;

  return null;
}

function pickBoolean(record: JsonObject, keys: string[]): boolean | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (value === 1) return true;
      if (value === 0) return false;
    }
    if (typeof value === "string" && value.trim()) {
      const normalized = value.trim().toLowerCase();
      if (["true", "yes", "y", "1"].includes(normalized)) return true;
      if (["false", "no", "n", "0"].includes(normalized)) return false;
    }
  }
  return null;
}

function mapImages(record: JsonObject): RawMLSFeedListing["images"] {
  const media = record["Media"];
  if (!Array.isArray(media)) return [];

  const items = media
    .map((entry): MLSListingMedia | null => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as JsonObject;
      const url = pickString(row, ["MediaURL", "Url", "url"]);
      if (!url) return null;
      const mediaCategory = pickString(row, ["MediaCategory", "Category", "MediaType"]) || "";
      if (!isDisplayableImage(url, mediaCategory)) return null;
      return {
        url,
        type: "photo",
        caption: pickString(row, ["LongDescription", "Caption", "caption"]),
        sortOrder: pickNumber(row, ["Order", "SortOrder", "MediaOrder"])
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return items;
}

function isDisplayableImage(url: string, mediaCategory: string): boolean {
  const normalizedCategory = mediaCategory.trim().toLowerCase();
  if (normalizedCategory !== "property photo") {
    return false;
  }

  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return /\.(jpg|jpeg|png|webp|avif|gif)$/i.test(pathname);
  } catch {
    return false;
  }
}

function extractListingsArray(payload: unknown): JsonObject[] {
  const validate = (rows: unknown[]): JsonObject[] => {
    if (!rows.every(isJsonObject)) throw new Error("DDF page contains malformed records; checkpoint retained.");
    return rows;
  };
  if (Array.isArray(payload)) return validate(payload);
  if (!isJsonObject(payload)) throw new Error("Invalid DDF response; checkpoint retained.");

  const candidates = ["value", "results", "data", "listings", "Listings", "items"];
  for (const key of candidates) {
    const value = payload[key];
    if (Array.isArray(value)) {
      return validate(value);
    }
  }

  if (isJsonObject(payload["d"]) && Array.isArray((payload["d"] as JsonObject)["results"])) {
    return validate((payload["d"] as JsonObject)["results"] as unknown[]);
  }

  throw new Error("DDF response has no listing array; checkpoint retained.");
}

function extractNextUrl(payload: unknown): string | null {
  if (!isJsonObject(payload)) return null;
  const next = pickString(payload, ["@odata.nextLink", "next", "nextLink", "next_page_url"]);
  if (next) return next;
  if (isJsonObject(payload["d"])) {
    return pickString(payload["d"] as JsonObject, ["__next"]);
  }
  return null;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function shouldRetryDdfError(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  const message = error.message || "";
  if (/401/.test(message)) {
    logSyncWarn("DDF auth token expired; retrying with refresh.");
    return true;
  }
  return /429|5\d\d|timeout|network|fetch|abort|aborted/i.test(message);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function inferTransactionType(record: JsonObject): string {
  const listPrice = pickNumber(record, ["ListPrice", "Price"]);
  const totalActualRent = pickNumber(record, ["TotalActualRent"]);

  // Strict business rule from product requirement:
  // Lease:  ListPrice null + TotalActualRent not null
  // Sale:   ListPrice not null + TotalActualRent null
  if (listPrice == null && totalActualRent != null) return "lease";
  if (listPrice != null && totalActualRent == null) return "sale";

  // Fallbacks for rare inconsistent records:
  if (totalActualRent != null) return "lease";
  return "sale";
}

function buildDefaultResidentialFilter(): string {
  const residentialSubTypes = ["Single Family", "Multi-family"];
  const subTypeFilter = residentialSubTypes.map((value) => `PropertySubType eq '${value}'`).join(" or ");
  // Do not filter by active status at the feed level. We need non-active rows too so
  // incremental and full syncs can hide listings that changed from active to sold,
  // suspended, terminated, expired, or similar non-displayable states.
  return `(${subTypeFilter})`;
}

function buildNonActiveResidentialFilter(): string {
  const residentialFilter = buildDefaultResidentialFilter();
  return `${residentialFilter} and (StandardStatus ne 'Active')`;
}
