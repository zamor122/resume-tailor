/**
 * JSON-LD structured data for SEO (schema.org).
 * Injected into layout/pages for rich results in search.
 */
import {
  TIME_BASED_TIERS,
  FREE_RESUME_LIMIT,
  FREE_AUDIT_LIMIT,
  NON_SUBSCRIPTION_MESSAGE,
} from "@/app/config/pricing";
import { safeJsonLd } from "@/app/utils/safeJsonLd";

const BASE_URL = "https://airesumetailor.com";

/**
 * Owned public profiles for the Organization `sameAs` entity lock.
 * ONLY profiles the business controls belong here — answer engines use
 * `sameAs` to decide which entity a brand name refers to, so a wrong or
 * third-party URL would actively misattribute the brand.
 */
export const OWNED_PROFILE_URLS = [
  "https://www.youtube.com/@airesumetailor1",
  "https://www.tiktok.com/@airesumetailor",
  "https://www.instagram.com/airesumetailor/",
  "https://www.producthunt.com/@shayne_zamora1",
] as const;

const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "AI Resume Tailor",
  url: BASE_URL,
  logo: `${BASE_URL}/icon-512.png`,
  sameAs: [...OWNED_PROFILE_URLS],
};

const webSiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "AI Resume Tailor",
  url: BASE_URL,
  publisher: {
    "@type": "Organization",
    name: "AI Resume Tailor",
    url: BASE_URL,
  },
};

const softwareApplicationSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "AI Resume Tailor",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: BASE_URL,
  image: `${BASE_URL}/opengraph-image`,
  description:
    FREE_RESUME_LIMIT > 0
      ? `Free AI-powered resume tailoring tool with LangGraph agent intelligence and real-time relevancy scoring. Tailor your resume for each job in under 4 seconds. Your first ${FREE_RESUME_LIMIT} tailored resume is free.`
      : `AI-powered resume tailoring tool with real-time ATS relevancy scoring. Run ${FREE_AUDIT_LIMIT} free ATS audits & previews, then unlock full downloads starting at $9 one-time.`,
  // Every offer is fully described (duration, one-time, no auto-renew) so an
  // extractor or answer engine cannot collapse the product to its first,
  // free offer and report "Price: 0 USD" as the product's price. The paid
  // ladder is derived from TIME_BASED_TIERS — the same source Stripe charges.
  offers: [
    {
      "@type": "Offer",
      name: "Starter — Free ATS Audits",
      description: `${FREE_AUDIT_LIMIT} free ATS audits and a no-login guest preview with sample tailored bullets. No credit card required.`,
      url: BASE_URL,
      price: "0",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      category: "Free tier",
    },
    ...TIME_BASED_TIERS.map((tier) => ({
      "@type": "Offer",
      name: tier.label,
      description: `${tier.description}. One-time payment for ${tier.durationLabel} of access; never auto-renews.`,
      url: `${BASE_URL}/pricing`,
      price: tier.price.toFixed(2),
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      category: "One-time access pass",
    })),
  ],
  featureList: [
    "LangGraph AI resume tailoring agent",
    "Job description matcher & live job discovery",
    "Controlling levers: Minimal polish to complete experience overhaul",
    "Smart metrics and impact placeholder generator",
    "Free ATS resume checker & score scanner",
    "Human-sounding output with zero formatting drift",
  ],
};

export function RootStructuredData() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(organizationSchema),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(webSiteSchema),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(softwareApplicationSchema),
        }}
      />
    </>
  );
}

interface FAQItem {
  q: string;
  a: string;
}

export function BlogArticleStructuredData({
  title,
  description,
  slug,
  publishedAt,
  modifiedAt,
}: {
  title: string;
  description: string;
  slug: string;
  publishedAt: string;
  modifiedAt?: string;
}) {
  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: title,
    description,
    url: `${BASE_URL}/blog/${slug}`,
    datePublished: publishedAt,
    dateModified: modifiedAt || publishedAt,
    author: {
      "@type": "Organization",
      name: "AI Resume Tailor",
      url: BASE_URL,
    },
    publisher: {
      "@type": "Organization",
      name: "AI Resume Tailor",
      url: BASE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${BASE_URL}/icon-512.png`,
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `${BASE_URL}/blog/${slug}`,
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(articleSchema) }}
    />
  );
}

export function FAQStructuredData({ items }: { items: FAQItem[] }) {
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: {
        "@type": "Answer",
        text: a,
      },
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: safeJsonLd(faqSchema),
      }}
    />
  );
}

/**
 * SoftwareApplication + Offer structured data for the pricing page.
 *
 * Uses `SoftwareApplication` (not `Product`) so Google Search Console does not
 * classify this SaaS web app as a physical Merchant Listing requiring
 * `shippingDetails`, `hasMerchantReturnPolicy`, or fabricated `review`/`aggregateRating`.
 *
 * Prices are DERIVED from TIME_BASED_TIERS (the same object that carries the
 * Stripe price id) so the machine-readable offer can never drift from what we
 * actually charge.
 */
export function ProductOfferStructuredData() {
  const softwarePricingSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "AI Resume Tailor",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    image: `${BASE_URL}/opengraph-image`,
    description:
      FREE_RESUME_LIMIT > 0
        ? `Web app that tailors an existing resume to a specific job description with ATS-friendly, human-sounding output. Your first ${FREE_RESUME_LIMIT} tailored ${FREE_RESUME_LIMIT === 1 ? "resume is" : "resumes are"} free. ${NON_SUBSCRIPTION_MESSAGE}`
        : `Web app that tailors an existing resume to a specific job description with ATS-friendly, human-sounding output. Includes ${FREE_AUDIT_LIMIT} free ATS audits & previews. ${NON_SUBSCRIPTION_MESSAGE}`,
    url: `${BASE_URL}/pricing`,
    publisher: {
      "@type": "Organization",
      name: "AI Resume Tailor",
      url: BASE_URL,
    },
    offers: [
      {
        "@type": "Offer",
        name: "Starter — Free ATS Audits",
        description: `${FREE_AUDIT_LIMIT} free ATS audits & previews with sample tailored bullets. No credit card required.`,
        url: BASE_URL,
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        category: "Free tier",
      },
      ...TIME_BASED_TIERS.map((tier) => ({
        "@type": "Offer",
        name: tier.label,
        description: `${tier.description}. ${tier.durationLabel} of unlimited resume tailoring & Futureproof AI Experience Builder access. One-time payment, no subscription.`,
        url: `${BASE_URL}/pricing`,
        price: tier.price.toFixed(2),
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        category: "One-time access pass",
      })),
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(softwarePricingSchema) }}
    />
  );
}

export interface BreadcrumbItem {
  name: string;
  item?: string;
}

/**
 * BreadcrumbList structured data. Pass the same crumbs rendered visibly on the
 * page — the markup must mirror the visible hierarchy, not a hidden variant.
 */
export function BreadcrumbListStructuredData({
  items,
}: {
  items: BreadcrumbItem[];
}) {
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((crumb, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: crumb.name,
      ...(crumb.item ? { item: crumb.item } : {}),
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbSchema) }}
    />
  );
}

export function HowToStructuredData({
  name,
  description,
  steps,
}: {
  name: string;
  description: string;
  steps: Array<{ name: string; text: string }>;
}) {
  const howToSchema = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name,
    description,
    step: steps.map((step, idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: step.name,
      text: step.text,
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: safeJsonLd(howToSchema),
      }}
    />
  );
}
