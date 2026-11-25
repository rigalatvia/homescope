# HomeScope GTA AdSense readiness — November 15, 2026

## A. Initial findings (before implementation)

Audit: public route inventory; home; six city pages; shared community template/data; listing/search/map templates and visibility queries; all nine guide routes; tools; About/Contact/Privacy/Terms; header/footer; metadata/JSON-LD; robots and four sitemaps. Live homepage was readable without login through web fetch and browser. Desktop and 390px mobile navigation inspected. This is a template audit and sampled live review, not a production database crawl or Search Console inspection.

Confirmed issues:
- City introductions are brief and interchangeable; inventory dominates the pages. Community pages likewise use brief descriptions.
- Home lacks durable instructions connecting search, comparison, alerts and showing requests.
- Document-organization guide claims document storage that the inspected dashboard does not implement.
- JSON-LD declares the platform a RealEstateAgent despite About describing a search platform.
- Sitemap modification dates reflect request time, including invalid-date fallbacks. Home/About/Contact are absent.
- Rental-guide lease links open unfiltered listings.
- Mobile Guides dropdown has a fixed width at an inline position that can extend beyond narrow screens; no skip link.
- Guides would benefit from concrete comparison exercises and authoritative references.

Already correct: server-rendered public content; canonical metadata; existing substantial guides and calculators; About/contact/privacy/terms navigation; genuine logo; noindex/follow filtered listings and map searches; private dashboard/unsubscribe/thank-you noindex; public listing visibility checks and notFound handling; source descriptions, photos, school context, showing requests; stored listing update dates. Toronto tax calculator brackets match official April 2026 rates. Preserve AdSense publisher ca-pub-1732788958122407.

Hypotheses only: syndicated inventory may outweigh distinctive editorial value, and generic location copy/misleading feature claims may weaken usefulness. Google has not provided page-level evidence. No article-count or traffic threshold guarantees approval.

Not verified: production duplicate/missing-description counts, every expired URL, Googlebot rendering, consent/CMP account configuration, field Core Web Vitals, Form 410 licensing and professional-profile claims. No production scan performed.

Sources consulted: https://support.google.com/adsense/answer/7299563?hl=en ; https://support.google.com/publisherpolicies/answer/11112688?hl=en ; https://support.google.com/adsense/answer/48182?hl=en ; https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps . These support original value, usable navigation, accurate modification dates and restrictions on ads on empty/behavioral screens. No deployment authorized.
## November 25 implementation and verification

### A. Initial findings

The live homepage and a featured Vaughan property both exposed readable public content. The property already offered a gallery, showing controls, a map, nearby schools with an eligibility caveat, a mortgage calculator and related guides. The November build produced 20,667 unique listing URLs compared with 19 entries in the general pages sitemap. This establishes the relative scale of inventory. It does not reveal which pages Google evaluated or the amount of traffic they attracted.

Public discovery routes include the homepage, listings, individual listings, map search, schools and individual school profiles, six city pages, their community pages, six sale and six rental landing pages, city market summaries and dated market reports. Educational routes include the guide directory, buying, first-time buying, Toronto buyer documents, document organization, leasing, lease documents, Form 410, mortgage payments and land transfer tax. The tools directory links to both standalone calculators. About, Contact, Privacy and Terms complete the public information pages. Dashboard, admin, showing confirmation and the two unsubscribe flows serve operational purposes. The repository has no separate blog route. Robots points to a four-part sitemap index. The navigation uses the existing logo and trust-page links.

### B. Changes and files

| Files | Change |
|---|---|
| app/page.tsx and components/home/search-workflow.tsx | Existing workspace changes, included and verified. Four public steps connect search, schools, saved homes and showings with links to both calculators. |
| lib/locations/markets.ts | Six city-specific introductions and the King Township title. |
| app/guides/page.tsx and app/guides/organize-real-estate-documents-canada/page.tsx | Accurate guide labels and a practical rental submission log. |
| app/guides/buying/page.tsx, app/guides/first-time-home-buyer-ontario/page.tsx and app/guides/documents-needed-buy-house-toronto/page.tsx | Corrected descriptions of the platform and added signed-version and amendment filing guidance. |
| app/guides/leasing/page.tsx and app/guides/lease-documents/page.tsx | Rental links now open in lease mode. Corrected a claim about keeping leasing files on the site. |
| app/guides/mortgage-payment-calculator-ontario/page.tsx | Two-address comparison exercise and a federal preapproval reference. |
| lib/listings/firestore-data.ts and app/listings/[slug]/page.tsx | Public display fallback for absent remarks and a prompt for questions before a visit. Original remarks pass through. No writes or feed changes. |
| app/layout.tsx and components/layout/site-header.tsx | Focusable skip link and a mobile Guides menu bounded by the navigation width. |
| components/seo/site-structured-data.tsx | Removed the platform-level RealEstateAgent assertion. Organization and WebSite remain. |
| lib/seo/xml-sitemap.ts and app/sitemap-{guides,locations,schools}.xml/route.ts | Included four omitted discovery pages and removed invented modification dates. Valid supplied dates still render. |
| tests/rental-application-page.test.ts | Repaired two outdated source assertions to check lease search and the actual results-page save control. |
| docs/adsense-readiness-2026-11-15.md | Preserved the prior audit above and added this dated implementation report. |

### C. Content improvements

Vaughan now suggests comparing Maple and Woodbridge on equal filters. Richmond Hill starts with a school and verifies the address and grade. Aurora gives visitors a showing itinerary and entry/storage checks. Newmarket provides a rental cost comparison. King distinguishes the township and its communities and suggests property servicing questions. Toronto compares daily journeys and condo inclusions. Place names come from the existing community directory. No new market numbers or travel times were introduced.

Existing guides now distinguish private document storage from listing notes. A renter can track the address, recipient, file version and follow-up. A buyer can organize amendments alongside the signed agreement. The mortgage exercise holds financing assumptions constant while comparing address-specific costs. No new articles were needed.

### D. Crawlability and navigation

The general sitemap now contains the homepage, About, Contact and unfiltered listings. Undated pages omit lastmod. The site retains the existing indexable city, community, school and active property routes, and the existing filtered search policies. Broad deindexing would remove public entry points without evidence about their performance. A deliberately missing listing returned HTTP 200 with noindex under the streaming listings layout. An invalid city returned HTTP 404 with noindex. Check expired listing samples in Search Console before changing the shared loading behavior.

### E. Readiness checklist

| Status | Item and evidence |
|---|---|
| FIXED | City guidance, guide accuracy, rental navigation, platform schema, sitemap coverage and dates, narrow-screen Guides menu, keyboard skip link. |
| PASS | Accessible public homepage, guides and tools, four trust pages, listing canonical metadata in the sample, original logo, source remarks and existing publisher script. |
| PASS | No new ad placements, campaign activation, deployment, schema changes, security-rule changes or DDF sync changes. |
| NEEDS ATTENTION | Streamed missing listing responses, production index coverage, and ongoing editorial review of the most visited inventory and school profiles. |
| NOT VERIFIED | Account-level Auto ads and consent settings, production sign-in and email delivery, showing submission, field Core Web Vitals, rights to redistribute Form 410, professional profile details, visitor engagement and Google's eventual decision. |

### F. Testing results

- TypeScript passed. Final production build passed, including lint/type validation and 75 of 75 static pages generated. Browserslist emitted a stale-data warning.
- All 70 Node tests passed across isolated suite runs after the Form 410 assertion correction. The mocked PowerShell scheduler test passed. No live form submissions were made.
- Local production HTTP checks covered 30 routes, including all six cities, all 19 general sitemap entries, and samples of listing, school, community, sale and rental pages. Each returned 200, an H1, a description and the expected canonical. All 241 distinct internal link paths collected matched a route pattern or public file. This did not fetch all 241 destinations.
- XML parsing found four child sitemaps and no repeated URL within any child. Counts were 20,667 listing URLs, 1,008 school URLs including the directory, 68 location URLs and 19 general pages. Counts describe this build only. The lease-filtered results route returned 200 with noindex.
- Headless Edge tested the homepage at 320, 390 and 1,280 pixels. The opened mobile Guides menu stayed between x=16 and x=289 at 320 pixels and between x=16 and x=359 at 390 pixels. The desktop breakpoint hid the mobile nav. The skip link accepted focus at each size. These checks do not constitute a full accessibility or performance certification.

### G. Remaining manual actions

After a reviewed release, inspect the homepage, a guide, city, active listing and expired listing using Search Console URL Inspection. Check Google-selected canonicals, rendered content, indexing and soft-404 reports. Resubmit the sitemap index and check processing. Use production field data for performance and engagement. Confirm account-level ad exclusions for account, confirmation, error, empty-results and other behavioral screens before enabling placements. Confirm document redistribution rights and business-profile details with the owner. Exercise authenticated saving, alerts and showing delivery in a test account before release.

### H. Deployment recommendation

Suitable for a reviewed release after a staging conversion smoke test. Scope is public content, display, navigation, metadata and tests. Production has not been deployed.

### I. Reconsideration recommendation

Wait until the reviewed changes are live and Google can retrieve them. Inspect a sample of the high-volume inventory alongside the updated decision tools and guides, then request review if the production checks agree. Google decides approval. The policy focuses on original value, usable navigation and appropriate ad inventory. No numerical threshold was used.

References: [Google site readiness](https://support.google.com/adsense/answer/7299563), [Google publisher inventory policy](https://support.google.com/publisherpolicies/answer/11112688), [FCAC mortgage preapproval](https://www.canada.ca/en/financial-consumer-agency/services/mortgages/preapproval-qualify-mortgage.html), [Toronto municipal land transfer tax](https://www.toronto.ca/services-payments/property-taxes-utilities/municipal-land-transfer-tax-mltt/), [Ontario first-time buyer refunds](https://www.ontario.ca/document/land-transfer-tax/land-transfer-tax-refunds-first-time-homebuyers), [Ontario standard lease guide](https://www.ontario.ca/page/guide-ontarios-standard-lease).

## Final predeployment verification, November 25

**Decision: the web changes passed local verification. Hold production sign-off until the manual cleanup evidence and the deployed weekly schedule are confirmed.**

### Change in this verification pass

Moved the existing loading view from `app/listings/loading.tsx` to `components/listings/listings-loading.tsx`. Only the search-results page, `app/listings/page.tsx`, wraps its asynchronous results in that Suspense fallback. Previously the route-wide fallback also wrapped detail pages and could flush HTTP 200 before the existing lookup called notFound(). The detail page now resolves visibility before committing the response. Search still has its loading UI. The fix adds no query, write, preflight lookup, middleware or cache invalidation.

### Evidence

| Check | Result |
|---|---|
| Active detail pages | Both fixture properties returned HTTP 200, an exact self-canonical and no robots noindex directive. |
| Inactive, removed, unknown slugs | All three returned HTTP 404 and noindex. The removed fixture represented a property hidden after reconciliation. A never-imported slug exercised the absent-document path. |
| Listing sitemap | The production route returned exactly the two active fixture URLs. Neither hidden record appeared. The existing projection requires isVisible and an allowed municipality. The normalization policy only allows active status. Reconciliation hides records absent from a completed feed, and deleted records cannot be returned by the query. This depends on cleanup accurately maintaining visibility. |
| Production cleanup | No current completion export or affected-slug list was found. The earlier local sitemap snapshot cannot establish cleanup completion. No production database calls were made for this verification. Sitemap route and data caches both revalidate on a 3,600-second interval. Regeneration and CDN caching can delay removal. |
| Search and save | Headless Edge submitted the Toronto filter and found a fixture listing. Save Search + Alerts produced the expected city and alert payload and displayed the success confirmation. |
| Compare | Edge selected two saved homes, verified both addresses in the comparison table and cleared the comparison. |
| Showing | Edge opened the sale showing form, entered a message, acknowledged preapproval and submitted. The intercepted request contained the expected listing ID, pending status and showing intent. The browser reached the showing thank-you route. |
| Test boundaries | Separate temporary UI copy, synthetic signed-in identity and saved homes, in-memory listing queries and intercepted API responses. Real identity verification, persistence, email and production notifications were outside this test. |
| Release checks | Workspace TypeScript passed. All 70 Node tests and the mocked PowerShell scheduler test passed. An isolated copy of the actual release sources passed the Next.js production build with all 75 static pages generated against a local read-only Firestore protocol fixture. Synthetic-project Secret Manager warnings were nonfatal. Temporary builds are test artifacts. |

### Release gates and procedure

1. Use the existing manual cleanup output to confirm completion, record its timestamp and retain a few affected slugs. In Cloud Scheduler, inspect the existing DDF job's schedule, time zone and enabled state without running it. The repository's scheduler setup script targets a daily cron. Exclude scheduler setup, function deployments and database configuration from this release.
2. Review the web diff, including new components and the removed route-level loading file. Record the current production web revision for rollback. Use the existing site's established web-host pipeline and its normal production environment. The repository identifies no definitive production web deployment target; its firebase.json configures functions and Firestore. The web build command is `npm run build` on Node 22. A standalone Node host runs `npm run start`. Never publish a fixture build.
3. Once live, use normal cached public GETs for one known active URL and one removed URL. Expect 200 with an exact canonical and no noindex for the active page; expect 404 with noindex for the removed page after normal cache turnover. Check the full GET response because streaming is relevant here.
4. After normal sitemap regeneration, inspect the existing published listing XML for the sampled active and removed slugs. Avoid a cache purge, cache-busting loop or full inventory crawl. Confirm the index still references all four children. Check Search Console URL Inspection and the sitemap processing report.
5. Smoke-test search and the showing form without submitting a real request. Confirm the weekly job retained its schedule, the prior publisher ID is present and placements remain under the owner's existing settings. Roll back the web revision if confirmed active listings fail or the search-to-showing path regresses. Submit for AdSense review after the production checks pass.
