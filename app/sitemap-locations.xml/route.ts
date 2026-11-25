import { SITE_CONFIG } from "@/config/site";
import { PRIMARY_MARKET_PAGES } from "@/lib/locations/markets";
import { NEIGHBORHOOD_PAGES } from "@/lib/locations/neighborhoods";
import { CURRENT_MARKET_REPORT } from "@/lib/market/reports";
import { getAllPropertySearchLandings } from "@/lib/seo/property-search-landings";
import { buildUrlSet, xmlResponse, type XmlSitemapEntry } from "@/lib/seo/xml-sitemap";

export const revalidate = 3600;

export async function GET() {
  const cityEntries: XmlSitemapEntry[] = PRIMARY_MARKET_PAGES.flatMap((market) => [
    {
      url: `${SITE_CONFIG.baseUrl}/locations/${market.slug}`,
      changeFrequency: "daily",
      priority: 0.85
    },
    {
      url: `${SITE_CONFIG.baseUrl}/locations/${market.slug}/market`,
      changeFrequency: "weekly",
      priority: 0.78
    },
    {
      url: `${SITE_CONFIG.baseUrl}/market-reports/${market.slug}/${CURRENT_MARKET_REPORT.slug}`,
      changeFrequency: "weekly",
      priority: 0.72
    }
  ]);

  const neighborhoodEntries: XmlSitemapEntry[] = NEIGHBORHOOD_PAGES.map((neighborhood) => ({
    url: `${SITE_CONFIG.baseUrl}/locations/${slugify(neighborhood.city)}/${neighborhood.slug}`,
    changeFrequency: "daily",
    priority: 0.75
  }));

  const searchLandingEntries: XmlSitemapEntry[] = getAllPropertySearchLandings().map((landing) => ({
    url: `${SITE_CONFIG.baseUrl}/${landing.intentSlug}/${landing.citySlug}`,
    changeFrequency: "daily",
    priority: 0.9
  }));

  return xmlResponse(buildUrlSet([...cityEntries, ...searchLandingEntries, ...neighborhoodEntries]));
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
