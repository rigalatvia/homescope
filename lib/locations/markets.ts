import { SITE_CONFIG } from "@/config/site";

export interface PrimaryMarketPage {
  city: (typeof SITE_CONFIG.primaryMarkets)[number];
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  intro: string;
  highlights: string[];
}

export const PRIMARY_MARKET_PAGES: PrimaryMarketPage[] = [
  {
    city: "Vaughan",
    slug: "vaughan",
    title: "Vaughan Real Estate Listings",
    metaTitle: "Vaughan Real Estate | Homes for Sale & Rent",
    metaDescription:
      "Browse Vaughan real estate listings, homes for sale, rentals, townhomes, condos, and school-focused search tools on HomeScope GTA.",
    intro:
      "Compare Maple and Woodbridge using the same price and bedroom filters. For each shortlisted address, trace the trip to work and the trip home at your usual hours.",
    highlights: ["Detached homes, townhomes, condos, and rentals", "School search for Vaughan families", "Buyer and leasing guides for Ontario"]
  },
  {
    city: "Richmond Hill",
    slug: "richmond-hill",
    title: "Richmond Hill Real Estate Listings",
    metaTitle: "Richmond Hill Real Estate | Homes for Sale & Rent",
    metaDescription:
      "Explore Richmond Hill homes for sale and rent. Browse current property listings, compare neighbourhoods, research nearby schools and save your favourites.",
    intro:
      "If a school guides your Richmond Hill search, open its profile before comparing homes in Jefferson or Oak Ridges. Confirm the exact address and grade with the board before booking a visit.",
    highlights: ["Homes near Richmond Hill schools", "For sale and lease listings", "Local school rankings and nearby-home search"]
  },
  {
    city: "Aurora",
    slug: "aurora",
    title: "Aurora Real Estate Listings",
    metaTitle: "Aurora Real Estate | Homes for Sale & Rent",
    metaDescription:
      "Browse Aurora real estate listings, homes for sale, rentals, and school search tools for buyers and renters in York Region.",
    intro:
      "Use the Aurora Village and Aurora Highlands pages to plan a showing itinerary. At each address, check the route from the parking space to the entrance and where you could store a bike or stroller.",
    highlights: ["Aurora homes for sale and lease", "School-aware home browsing", "Simple showing request flow"]
  },
  {
    city: "Newmarket",
    slug: "newmarket",
    title: "Newmarket Real Estate Listings",
    metaTitle: "Newmarket Real Estate | Homes for Sale & Rent",
    metaDescription:
      "Browse homes for sale and rent in Newmarket, Ontario. Compare current listings, neighbourhoods, prices and nearby schools with HomeScope GTA.",
    intro:
      "For rentals in Central Newmarket and Summerhill Estates, record asking rent, parking and utilities separately. Leave unknown amounts blank and ask about them before comparing monthly totals.",
    highlights: ["Newmarket houses, townhomes, condos, and rentals", "Nearby school matching", "Ontario buyer and renter resources"]
  },
  {
    city: "King",
    slug: "king",
    title: "King Real Estate Listings",
    metaTitle: "King Township Real Estate | Homes for Sale & Rent",
    metaDescription:
      "View King real estate listings, homes for sale, rural properties, rentals, and school-focused search tools on HomeScope GTA.",
    intro:
      "King City, Nobleton and Schomberg have separate searches below. For a larger lot, ask which outdoor areas are included, who maintains the driveway and what water and wastewater services the home uses.",
    highlights: ["King homes and estate properties", "Listings for sale and lease", "Local school and showing tools"]
  },
  {
    city: "Toronto",
    slug: "toronto",
    title: "Toronto Real Estate Listings",
    metaTitle: "Toronto Real Estate | Homes for Sale & Rent",
    metaDescription:
      "Search Toronto homes for sale and lease, including condos, freeholds, rentals, school search, and buyer resources on HomeScope GTA.",
    intro:
      "Compare an address in North York with one downtown using the same destination and departure time. For a condo, check whether parking, a locker and utilities are included before comparing prices.",
    highlights: ["Toronto condos, houses, and rentals", "School-focused home search", "Buyer and lease document guides"]
  }
];

export function getMarketBySlug(slug: string): PrimaryMarketPage | undefined {
  return PRIMARY_MARKET_PAGES.find((market) => market.slug === slug);
}

export function getMarketByCity(city: string): PrimaryMarketPage | undefined {
  return PRIMARY_MARKET_PAGES.find((market) => market.city === city);
}
