import Link from "next/link";

const steps = [
  { title: "Build a search you can repeat", text: "Choose sale or lease, a municipality, a price range and the bedrooms you need. Review the map as well as the photos: two homes in the same city can fit very different daily routines.", href: "/listings", label: "Set your property filters" },
  { title: "Research schools by address", text: "Explore school profiles and nearby homes, then check the exact property address with the relevant school board. Distance is a research clue, not confirmation of admission or attendance boundaries.", href: "/schools", label: "Explore school search" },
  { title: "Keep a shortlist with reasons", text: "Save homes in this browser and compare them in Saved Homes. Sign in to sync your shortlist and keep private notes. Record what each home solves and what still needs checking. Save a search from the results page if you want matching-listing alerts.", href: "/dashboard", label: "Open your dashboard" },
  { title: "Turn a shortlist into showings", text: "Open a property and use Book a Showing to request a visit. Include your preferred timing and questions. A request is not a confirmed appointment; wait for a response before making travel plans.", href: "/guides/buying", label: "Prepare for a showing" }
];

export function SearchWorkflow() {
  return <section className="site-container py-8 sm:py-10" aria-labelledby="search-workflow">
    <h2 id="search-workflow" className="font-heading text-3xl text-brand-900">From a broad GTA search to a useful shortlist</h2>
    <p className="mt-3 max-w-3xl leading-7 text-brand-700">HomeScope GTA connects listings in Toronto, Vaughan, Richmond Hill, Aurora, Newmarket and King with tools for the decisions around them. Public listings, guides and calculators are available without signing in.</p>
    <ol className="mt-6 grid gap-5 md:grid-cols-2">{steps.map((step, index) => <li key={step.title} className="rounded-2xl border border-brand-100 bg-white p-6">
      <p className="text-sm font-semibold text-brand-600">Step {index + 1}</p>
      <h3 className="mt-2 font-heading text-2xl text-brand-900">{step.title}</h3>
      <p className="mt-3 leading-7 text-brand-700">{step.text}</p>
      <Link href={step.href} className="mt-4 inline-block font-semibold text-brand-900 underline underline-offset-4">{step.label}</Link>
    </li>)}</ol>
    <p className="mt-6 max-w-3xl leading-7 text-brand-700">Before touring, use the <Link href="/tools/mortgage-calculator" className="underline">mortgage calculator</Link> to compare estimated carrying costs and the <Link href="/tools/land-transfer-tax-calculator" className="underline">land transfer tax calculator</Link> to plan part of your closing budget. Estimates do not establish mortgage approval, rebate eligibility or final closing costs. Renters can use the <Link href="/guides/leasing" className="underline">leasing checklist</Link> to compare what rent includes.</p>
  </section>;
}
