import React from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { getAllPosts, getPostBySlug, getRelatedPosts } from "@/app/utils/blog";
import { extractFaqItemsFromMarkdown } from "@/app/utils/blogPostParser";
import { BlogArticleStructuredData } from "@/app/components/StructuredData";
import { safeJsonLd } from "@/app/utils/safeJsonLd";
import BlogCtaBanner from "@/app/components/BlogCtaBanner";
import { ROLE_PAGES } from "@/app/keywords/data/roles";
import ArticleReadTracker from "@/app/components/ArticleReadTracker";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const revalidate = 300;
export const dynamicParams = false; // unknown slugs are real 404s, not soft-404s

export async function generateStaticParams() {
  const posts = await getAllPosts().catch(() => []);
  return posts.map((p) => ({ slug: p.slug }));
}

const SITE_URL = "https://airesumetailor.com";

function estimateReadingMinutes(text: string): number {
  const wordsPerMinute = 200;
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(wordCount / wordsPerMinute));
}

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (!post) {
    return { title: "Post Not Found", robots: { index: false, follow: false } };
  }
  const url = `${SITE_URL}/blog/${slug}`;
  // Root layout template appends " | AI Resume Tailor"; clamp slug title cleanly to avoid bloated >75ch SERP titles (ART-140)
  // ART-091: effective title (this + the root template's brand suffix) must
  // stay <= 60 chars, so the post title itself is clamped to 37 chars.
  const conciseTitle =
    post.title.length > 37
      ? `${post.title.slice(0, 34).replace(/\s+\S*$/, "")}...`
      : post.title;
  const ogImage = `${SITE_URL}/opengraph-image`;

  return {
    title: conciseTitle,
    description: post.description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: post.title,
      description: post.description,
      url,
      type: "article",
      publishedTime: post.published_at,
      modifiedTime: post.created_at,
      siteName: "AI Resume Tailor",
      images: [{ url: ogImage, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.description,
      images: [ogImage],
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  if (!post) {
    notFound();
  }
  const readingMinutes = estimateReadingMinutes(post.body);
  const formattedDate = new Date(post.published_at).toLocaleDateString(
    "en-US",
    { year: "numeric", month: "long", day: "numeric" }
  );
  const faqItems = extractFaqItemsFromMarkdown(post.body);
  const relatedPosts = await getRelatedPosts(slug, 3);
  const faqSchema =
    faqItems.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqItems.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer,
            },
          })),
        }
      : null;

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-8 sm:py-12">
      <ArticleReadTracker slug={slug} title={post.title} />
      <BlogArticleStructuredData
        title={post.title}
        description={post.description}
        slug={slug}
        publishedAt={post.published_at}
        modifiedAt={post.created_at}
      />
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(faqSchema) }}
        />
      )}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Breadcrumb HUD */}
        <nav aria-label="Breadcrumb" className="flex items-center justify-between">
          <Link
            href="/blog"
            className="neo-tag bg-white hover:bg-[#F4F1EA] text-[#1C2028] text-xs font-mono font-bold px-3 py-1.5 border border-[#1C2028] inline-flex items-center min-h-[44px] gap-1.5 transition-colors"
          >
            <span aria-hidden>←</span>
            <span>FIELD MANUAL</span>
          </Link>
          <span className="text-xs font-mono text-gray-500">
            {readingMinutes} MIN READ
          </span>
        </nav>

        {/* Article Container */}
        <article
          className="neo-box bg-white p-6 sm:p-10 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl"
          itemScope
          itemType="https://schema.org/Article"
        >
          <header className="mb-8 pb-6 border-b-2 border-[#1C2028]">
            <div className="flex items-center gap-2 mb-3">
              <span className="neo-tag bg-[#FF5722] text-white text-[10px] px-2.5 py-0.5 font-mono font-bold uppercase tracking-wider">
                TACTICAL GUIDE
              </span>
              <time
                dateTime={post.published_at}
                itemProp="datePublished"
                className="text-xs font-mono text-gray-500"
              >
                {formattedDate}
              </time>
            </div>

            <h1
              className="text-2xl sm:text-3xl md:text-4xl font-extrabold font-mono text-[#1C2028] leading-tight tracking-tight mb-4"
              itemProp="headline"
            >
              {post.title}
            </h1>

            <p className="text-sm sm:text-base text-gray-600 font-sans leading-relaxed">
              {post.description}
            </p>
          </header>

          <div
            className="prose prose-slate max-w-none text-[#1C2028] font-sans leading-relaxed space-y-4"
            itemProp="articleBody"
          >
            <ReactMarkdown
              components={{
                // ART-140: Header already renders the sole semantic <h1>; demote any markdown # H1 to <h2>
                h1: ({ children }) => <h2>{children}</h2>,
              }}
            >
              {post.body.replace(/^\s*#\s+[^\n]+\n+/, "")}
            </ReactMarkdown>
          </div>

          {/* ART-055: contextual in-body links to money pages, matched to
              this post's own text (role keyword pages, cover letter,
              LinkedIn, templates) — not a generic footer cluster. */}
          {(() => {
            const haystack = `${post.title} ${post.description} ${post.body}`.toLowerCase();
            const matchedRoles = ROLE_PAGES.filter((r) =>
              haystack.includes(r.title.toLowerCase().replace(/\s*\(.*?\)\s*/g, "").trim())
            ).slice(0, 2);
            const topicLinks: { href: string; label: string }[] = [
              ...matchedRoles.map((r) => ({
                href: `/keywords/${r.slug}`,
                label: `${r.title} resume keywords`,
              })),
              ...(haystack.includes("cover letter")
                ? [{ href: "/cover-letter", label: "Honest cover letter builder" }]
                : []),
              ...(haystack.includes("linkedin")
                ? [{ href: "/linkedin", label: "LinkedIn profile optimizer" }]
                : []),
              ...(haystack.includes("template") || haystack.includes("format")
                ? [{ href: "/templates", label: "ATS resume templates" }]
                : []),
              { href: "/resume-checker", label: "Free ATS resume checker" },
              { href: "/sample-result", label: "Anonymized sample result" },
            ];
            return (
              <nav aria-label="Related tools for this guide" className="mt-8 rounded-lg border border-[#1C2028]/20 bg-[#FAF7F0] p-4 space-y-2">
                <p className="text-xs font-mono font-bold uppercase tracking-wider text-gray-600">
                  Put this guide to work
                </p>
                <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm font-sans">
                  {topicLinks.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="font-bold underline text-[#9A3412]">
                        {l.label} →
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            );
          })()}

          {/* High-Converting Embedded TailorBot CTA Banner */}
          <BlogCtaBanner
            title="Put This Guide Into Practice"
            subtitle="Let TailorBot MK-II scan your target job description and rewrite your resume in 15 seconds."
            buttonText="⚡ RUN FREE RESUME AUDIT"
          />
        </article>

        {/* Internal Link Cluster: Related Guides & SEO Hubs */}
        <aside
          aria-label="Related Guides and Resume Resources"
          className="neo-box bg-[#F4F1EA] p-6 sm:p-8 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl space-y-6"
        >
          {relatedPosts.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[#1C2028]">
                More Resume Tailoring Guides
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {relatedPosts.map((related) => (
                  <Link
                    key={related.slug}
                    href={`/blog/${related.slug}`}
                    className="block bg-white border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:translate-y-[-1px] transition-transform rounded-lg p-3.5 space-y-1.5"
                  >
                    <h3 className="text-xs font-mono font-bold text-[#1C2028] line-clamp-2 leading-snug">
                      {related.title}
                    </h3>
                    <p className="text-[11px] font-sans text-gray-600 line-clamp-2">
                      {related.description}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-[#1C2028]/15 flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="font-bold text-gray-600 uppercase text-[10px]">Explore Hubs:</span>
            <Link
              href="/futureproof"
              className="px-2.5 py-1 bg-[#FFF4EF] border border-[#FF5722] rounded font-bold text-[#1C2028] hover:bg-[#FF5722] hover:text-white transition-colors"
            >
              Futureproof: Frame Real AI Work
            </Link>
            <Link
              href="/resume-optimizer"
              className="px-2.5 py-1 bg-white border border-[#1C2028] rounded font-bold text-[#1C2028] hover:bg-[#FF5722] hover:text-white transition-colors"
            >
              Free Resume Optimizer
            </Link>
            <Link
              href="/keywords"
              className="px-2.5 py-1 bg-white border border-[#1C2028] rounded font-bold text-[#1C2028] hover:bg-[#FF5722] hover:text-white transition-colors"
            >
              ATS Keyword Hubs
            </Link>
            <Link
              href="/alternatives"
              className="px-2.5 py-1 bg-white border border-[#1C2028] rounded font-bold text-[#1C2028] hover:bg-[#FF5722] hover:text-white transition-colors"
            >
              Compare Tools (Jobscan, Teal, Rezi)
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
