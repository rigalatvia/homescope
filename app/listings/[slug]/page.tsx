import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LeadCaptureModal, ListingQuestionModal } from "@/components/leads/lead-capture-modal";
import { BackToListingsButton } from "@/components/listings/back-to-listings-button";
import { FavoriteButton } from "@/components/listings/favorite-button";
import { ListingGallery } from "@/components/listings/gallery";
import { PropertyLocationMap } from "@/components/listings/property-location-map";
import { PropertyViewTracker } from "@/components/listings/property-view-tracker";
import { MortgagePaymentCalculator } from "@/components/guides/mortgage-payment-calculator";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/guides/breadcrumbs";
import { formatPrice } from "@/lib/utils/format";
import { getPublicListingBySlug, getSimilarListingsForListing } from "@/lib/listings/service";
import { getMarketByCity } from "@/lib/locations/markets";
import { getNeighborhoodForListing } from "@/lib/locations/neighborhoods";
import { getNearbySchoolsForProperty } from "@/lib/schools/service";
import { buildListingMetadata, formatListingAddress } from "@/lib/seo/listing-metadata";
import { SITE_CONFIG } from "@/config/site";
import type { Listing } from "@/types/listing";
import type { School } from "@/types/school";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const listing = await getPublicListingBySlug(params.slug);
  if (!listing) {
    return { title: "Listing Not Found" };
  }

  const listingMetadata = buildListingMetadata(
    {
      address: listing.address,
      city: listing.city,
      postalCode: listing.postalCode,
      price: listing.price,
      bedrooms: listing.bedrooms,
      bathrooms: listing.bathrooms,
      propertyType: listing.propertyType,
      listingUrlSlug: listing.listingUrlSlug,
      primaryImage: listing.images[0],
      description: listing.description
    },
    SITE_CONFIG.baseUrl
  );

  return {
    title: {
      absolute: listingMetadata.title
    },
    description: listingMetadata.description,
    alternates: {
      canonical: listingMetadata.canonicalUrl
    },
    openGraph: {
      title: listingMetadata.openGraph.title,
      description: listingMetadata.openGraph.description,
      url: listingMetadata.openGraph.url,
      type: "article",
      images: listingMetadata.openGraph.image ? [{ url: listingMetadata.openGraph.image }] : undefined
    },
    twitter: {
      card: "summary_large_image",
      title: listingMetadata.twitter.title,
      description: listingMetadata.twitter.description,
      images: listingMetadata.twitter.image ? [listingMetadata.twitter.image] : undefined
    }
  };
}

export default async function ListingDetailPage({
  params
}: {
  params: { slug: string };
}) {
  const listing = await getPublicListingBySlug(params.slug);
  if (!listing) notFound();

  const [similarListings, nearbySchools] = await Promise.all([
    getSimilarListingsForListing(listing, 8),
    listing.latitude != null && listing.longitude != null
      ? getNearbySchoolsForProperty({
          latitude: listing.latitude,
          longitude: listing.longitude,
          municipality: listing.city,
          radiusKm: 5,
          limit: 8
        })
      : Promise.resolve([])
  ]);
  const listingUrl = `${SITE_CONFIG.baseUrl}/listings/${listing.listingUrlSlug}`;
  const fullAddress = formatListingAddress(listing.address, listing.city, listing.postalCode);
  const market = getMarketByCity(listing.city);
  const neighborhood = getNeighborhoodForListing({
    city: listing.city,
    area: listing.area,
    title: listing.title,
    address: listing.address,
    description: listing.description,
    slug: listing.listingUrlSlug
  });
  const breadcrumbItems = buildListingBreadcrumbItems({
    listing,
    marketSlug: market?.slug,
    neighborhoodSlug: neighborhood?.slug,
    neighborhoodName: neighborhood?.name
  });
  const listingJsonLd = buildListingJsonLd({
    title: listing.title,
    description: listing.description,
    url: listingUrl,
    image: listing.images[0],
    images: listing.images,
    price: listing.price,
    address: listing.address,
    city: listing.city,
    postalCode: listing.postalCode,
    propertyType: listing.propertyType,
    transactionType: listing.transactionType,
    bedrooms: listing.bedrooms,
    bathrooms: listing.bathrooms,
    cityUrl: market ? `${SITE_CONFIG.baseUrl}/locations/${market.slug}` : undefined,
    neighborhoodName: neighborhood?.name,
    neighborhoodUrl:
      market && neighborhood ? `${SITE_CONFIG.baseUrl}/locations/${market.slug}/${neighborhood.slug}` : undefined
  });
  const relatedGuideLinks =
    listing.transactionType === "lease"
      ? [
          { href: "/guides/leasing", label: "Ontario Leasing Guide" },
          { href: "/guides/lease-documents", label: "Documents Needed to Rent in Canada" },
          { href: "/guides/rental-application-ontario", label: "Rental Application Form 410" }
        ]
      : [
          { href: "/guides/first-time-home-buyer-ontario", label: "First-Time Buyer Checklist" },
          { href: "/tools/mortgage-calculator", label: "Mortgage Payment Calculator" },
          { href: "/guides/documents-needed-buy-house-toronto", label: "Buyer Documents Guide" },
          { href: "/guides/organize-real-estate-documents-canada", label: "Organize Real Estate Documents" }
        ];

  return (
    <section className="site-container py-10">
      <PropertyViewTracker propertyId={listing.id} city={listing.city} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(listingJsonLd) }} />
      <Breadcrumbs items={breadcrumbItems} />
      <div className="mb-6">
        <BackToListingsButton />
      </div>
      <div className="grid gap-10 lg:grid-cols-[1.05fr,0.95fr]">
        <ListingGallery images={listing.images} address={listing.address} />
        <div className="space-y-6">
          <div>
            <p className="text-sm uppercase tracking-wide text-brand-600">{listing.city}</p>
            <h1 className="mt-2 font-heading text-4xl text-brand-900">{listing.title}</h1>
            <p className="mt-2 text-2xl font-semibold text-brand-900">{formatPrice(listing.price)}</p>
            <p className="mt-1 text-brand-700">{fullAddress}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p className="text-sm text-brand-600">MLS Number: {listing.mlsNumber}</p>
              <FavoriteButton listingId={listing.id} className="border-brand-300 text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-brand-100 bg-white p-4 shadow-soft sm:grid-cols-[0.9fr_0.9fr_1fr_1fr_1.45fr] lg:gap-2 xl:gap-3">
            <Stat label="Beds" value={listing.bedrooms} />
            <Stat label="Baths" value={listing.bathrooms} />
            <Stat label="Listing" value={listing.transactionType === "lease" ? "For Lease" : "For Sale"} />
            <Stat label="Type" value={listing.propertyType} />
            <Stat label="Square Feet" value={listing.squareFootage || "N/A"} />
          </div>

          <p className="leading-relaxed text-brand-800">{listing.description}</p>
          <p className="text-sm text-brand-700">When requesting a showing, mention any details you still need to confirm, such as parking, storage or move-in timing.</p>

          <div className="flex flex-wrap gap-3">
            <LeadCaptureModal
              listingId={listing.id}
              listingMlsNumber={listing.mlsNumber}
              listingTitle={listing.title}
              listingAddress={fullAddress}
              listingCity={listing.city}
              listingUrl={listingUrl}
              listingImageUrl={listing.images[0]}
              listingTransactionType={listing.transactionType}
            />
            <ListingQuestionModal
              listingId={listing.id}
              listingMlsNumber={listing.mlsNumber}
              listingTitle={listing.title}
              listingAddress={fullAddress}
              listingCity={listing.city}
              listingUrl={listingUrl}
              listingImageUrl={listing.images[0]}
              listingTransactionType={listing.transactionType}
            />
          </div>

          {listing.latitude != null && listing.longitude != null ? (
            <section id="property-location" className="scroll-mt-24 rounded-2xl border border-brand-100 bg-white p-5 shadow-soft">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-600">Location</p>
                  <h2 className="mt-2 font-heading text-2xl text-brand-900">View this property on the map</h2>
                </div>
                <p className="text-sm text-brand-700">{fullAddress}</p>
              </div>
              <PropertyLocationMap
                latitude={listing.latitude}
                longitude={listing.longitude}
                address={listing.address}
                city={listing.city}
              />
            </section>
          ) : null}

          {nearbySchools.length > 0 ? (
            <NearbySchoolsSection
              schools={nearbySchools}
              city={listing.city}
              address={listing.address}
            />
          ) : null}

          {listing.transactionType === "sale" ? (
            <MortgagePaymentCalculator initialPrice={listing.price} compact />
          ) : null}

          <section className="rounded-2xl border border-brand-100 bg-brand-50/50 p-5 shadow-soft">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-600">Helpful Guide</p>
            <h2 className="mt-2 font-heading text-2xl text-brand-900">
              {listing.transactionType === "lease"
                ? "Leasing advice and rental document help"
                : "Buying advice and document help"}
            </h2>
            <p className="mt-3 text-sm leading-7 text-brand-700">
              {listing.transactionType === "lease"
                ? "Before you apply for a rental, it helps to understand the leasing process and have your supporting documents organized."
                : "If you are planning a purchase, it helps to understand the buyer process and keep your financing and closing documents organized."}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {relatedGuideLinks.map((guide, index) => (
                <Link
                  key={guide.href}
                  href={guide.href}
                  className={
                    index === 0
                      ? "inline-flex rounded-full bg-brand-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-800"
                      : "inline-flex rounded-full border border-brand-200 px-4 py-2 text-sm font-semibold text-brand-900 transition hover:border-brand-300 hover:bg-white"
                  }
                >
                  {guide.label}
                </Link>
              ))}
            </div>
          </section>

          {similarListings.length > 0 ? (
            <SimilarHomesSection currentListing={listing} listings={similarListings} neighborhood={neighborhood} marketSlug={market?.slug} />
          ) : null}
        </div>
      </div>
    </section>
  );
}

function NearbySchoolsSection({
  schools,
  city,
  address
}: {
  schools: Array<{ school: School; distanceKm: number }>;
  city: string;
  address: string;
}) {
  return (
    <section className="rounded-2xl border border-brand-100 bg-white p-5 shadow-soft">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-600">Nearby Schools</p>
          <h2 className="mt-2 font-heading text-2xl text-brand-900">Schools near {address}</h2>
        </div>
        <Link
          href={`/schools?municipality=${encodeURIComponent(city)}`}
          className="text-sm font-semibold text-brand-800 underline decoration-brand-300 underline-offset-4 hover:text-brand-600"
        >
          View all {city} schools
        </Link>
      </div>

      <p className="mt-3 text-sm leading-6 text-brand-700">
        Distances are measured in a straight line from this property.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {schools.map(({ school, distanceKm }) => (
          <Link
            key={school.id}
            href={`/schools/${school.slug}`}
            className="group border border-brand-100 bg-brand-50/50 p-4 transition hover:border-brand-300 hover:bg-white"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-brand-900 group-hover:text-brand-700">{school.name}</p>
                <p className="mt-1 text-xs font-semibold uppercase text-brand-600">
                  {school.level === "elementary" ? "Elementary school" : "Secondary school"}
                  {school.grades ? ` · Grades ${school.grades}` : ""}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-brand-900">{distanceKm.toFixed(1)} km</span>
            </div>
            <p className="mt-3 text-sm text-brand-700">{school.board}</p>
            {school.address ? <p className="mt-1 text-sm text-brand-600">{school.address}</p> : null}
          </Link>
        ))}
      </div>

      <p className="mt-4 border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
        Proximity does not guarantee enrollment eligibility. Verify attendance boundaries and admission requirements with the relevant school board before making a decision.
      </p>
    </section>
  );
}

function SimilarHomesSection({
  currentListing,
  listings,
  neighborhood,
  marketSlug
}: {
  currentListing: Listing;
  listings: Listing[];
  neighborhood?: { name: string; slug: string };
  marketSlug?: string;
}) {
  const areaLabel = neighborhood?.name || (currentListing.area && currentListing.area !== "GTA" ? currentListing.area : currentListing.city);
  const neighborhoodHref = neighborhood && marketSlug ? `/locations/${marketSlug}/${neighborhood.slug}` : undefined;

  return (
    <section className="rounded-2xl border border-brand-100 bg-white p-5 shadow-soft">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-600">Similar Homes Nearby</p>
      <h2 className="mt-2 font-heading text-2xl text-brand-900">
        {neighborhoodHref ? (
          <Link href={neighborhoodHref} className="transition hover:text-brand-700 hover:underline">
            More homes in {areaLabel}
          </Link>
        ) : (
          <>More homes in {areaLabel}</>
        )}
      </h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {listings.map((similarListing) => (
          <a
            key={similarListing.id}
            href={`/listings/${similarListing.listingUrlSlug}`}
            className="rounded-xl border border-brand-100 bg-brand-50/50 p-4 transition hover:border-brand-300 hover:bg-white"
          >
            <span className="block text-sm font-semibold leading-6 text-brand-900">
              {formatListingAddress(similarListing.address, similarListing.city)}
            </span>
            <span className="mt-2 block text-sm text-brand-700">
              {formatPrice(similarListing.price)} | {similarListing.bedrooms} bed | {similarListing.propertyType}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

function buildListingBreadcrumbItems(input: {
  listing: Listing;
  marketSlug?: string;
  neighborhoodSlug?: string;
  neighborhoodName?: string;
}): BreadcrumbItem[] {
  return [
    { label: "Home", href: "/" },
    {
      label: input.listing.city,
      href: input.marketSlug
        ? `/${input.listing.transactionType === "lease" ? "homes-for-rent" : "homes-for-sale"}/${input.marketSlug}`
        : undefined
    },
    ...(input.neighborhoodName && input.marketSlug && input.neighborhoodSlug
      ? [
          {
            label: input.neighborhoodName,
            href: `/locations/${input.marketSlug}/${input.neighborhoodSlug}`
          }
        ]
      : []),
    { label: input.listing.address }
  ];
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-brand-50 px-2 py-3 text-center sm:px-3">
      <p className="whitespace-nowrap text-[11px] uppercase tracking-wide text-brand-600">{label}</p>
      <p className="mt-1 font-semibold text-brand-900 whitespace-nowrap">{value}</p>
    </div>
  );
}

function buildListingJsonLd(input: {
  title: string;
  description: string;
  url: string;
  image?: string;
  images: string[];
  price: number;
  address: string;
  city: string;
  postalCode?: string;
  propertyType: string;
  transactionType: string;
  bedrooms: number;
  bathrooms: number;
  cityUrl?: string;
  neighborhoodName?: string;
  neighborhoodUrl?: string;
}) {
  const breadcrumbElements = [
    {
      "@type": "ListItem",
      position: 1,
      name: "Home",
      item: SITE_CONFIG.baseUrl
    },
    {
      "@type": "ListItem",
      position: 2,
      name: input.city,
      item: input.cityUrl || `${SITE_CONFIG.baseUrl}/listings?city=${encodeURIComponent(input.city)}`
    },
    ...(input.neighborhoodName && input.neighborhoodUrl
      ? [
          {
            "@type": "ListItem",
            position: 3,
            name: input.neighborhoodName,
            item: input.neighborhoodUrl
          }
        ]
      : []),
    {
      "@type": "ListItem",
      position: input.neighborhoodName && input.neighborhoodUrl ? 4 : 3,
      name: input.address,
      item: input.url
    }
  ];

  return [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbElements
    },
    {
      "@context": "https://schema.org",
      "@type": "RealEstateListing",
      name: input.title,
      description: input.description,
      url: input.url,
      image: input.images,
      mainEntity: {
        "@type": "Residence",
        name: input.title,
        image: input.images,
        address: {
          "@type": "PostalAddress",
          streetAddress: input.address,
          addressLocality: input.city,
          addressRegion: "ON",
          postalCode: input.postalCode,
          addressCountry: "CA"
        },
        additionalProperty: [
          {
            "@type": "PropertyValue",
            name: "Property type",
            value: input.propertyType
          },
          {
            "@type": "PropertyValue",
            name: "Bedrooms",
            value: input.bedrooms
          },
          {
            "@type": "PropertyValue",
            name: "Bathrooms",
            value: input.bathrooms
          },
          {
            "@type": "PropertyValue",
            name: "Price",
            value: input.price
          }
        ]
      }
    },
    {
      "@context": "https://schema.org",
      "@type": "Residence",
      name: input.title,
      description: input.description,
      url: input.url,
      image: input.images,
      numberOfRooms: input.bedrooms,
      address: {
        "@type": "PostalAddress",
        streetAddress: input.address,
        addressLocality: input.city,
        addressRegion: "ON",
        postalCode: input.postalCode,
        addressCountry: "CA"
      },
      additionalProperty: [
        {
          "@type": "PropertyValue",
          name: "Property type",
          value: input.propertyType
        },
        {
          "@type": "PropertyValue",
          name: "Listing type",
          value: input.transactionType === "lease" ? "For lease" : "For sale"
        },
        {
          "@type": "PropertyValue",
          name: "Bathrooms",
          value: input.bathrooms
        },
        {
          "@type": "PropertyValue",
          name: "Price",
          value: input.price
        }
      ]
    },
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: input.title,
      description: input.description,
      url: input.url,
      image: input.images,
      category: input.propertyType,
      offers: {
        "@type": "Offer",
        price: input.price,
        priceCurrency: "CAD",
        availability: "https://schema.org/InStock",
        url: input.url,
        businessFunction:
          input.transactionType === "lease" ? "https://schema.org/LeaseOut" : "https://schema.org/Sell"
      }
    }
  ];
}
