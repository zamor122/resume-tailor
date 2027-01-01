import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAllPosts } from "@/app/utils/blog";
import BlogCtaBanner from "@/app/components/BlogCtaBanner";

import type { Metadata } from "next";

export const revalidate = 300;
const POSTS_PER_PAGE = 16;

export async function generateStaticParams() {
  const allPosts = await getAllPosts().catch(() => []);
  const totalPages = Math.max(1, Math.ceil(allPosts.length / POSTS_PER_PAGE));
  return Array.from({ length: totalPages }, (_, idx) => ({ page: String(idx + 1) }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ page: string }>;
}): Promise<Metadata> {
  const { page } = await params;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const canonicalUrl =
    pageNum === 1 ? "https://airesumetailor.com/blog" : `https://airesumetailor.com/blog/page/${pageNum}`;
  const title = `Resume Engineering Manual — Page ${pageNum}`;
  const description = `Browse ATS resume tailoring guides and keyword articles (Page ${pageNum}) in our Career & ATS Optimization Field Manual.`;
  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      images: ["https://airesumetailor.com/opengraph-image"],
    },
  };
}

export default async function BlogPaginatedPage({
  params,
}: {
  params: Promise<{ page: string }>;
}) {
  const { page } = await params;
  const pageNum = parseInt(page, 10);
  if (!Number.isFinite(pageNum) || pageNum < 1) notFound();

  const allPosts = await getAllPosts();
  const totalPages = Math.max(1, Math.ceil(allPosts.length / POSTS_PER_PAGE));
  if (pageNum > totalPages) notFound();

  const start = (pageNum - 1) * POSTS_PER_PAGE;
  const posts = allPosts.slice(start, start + POSTS_PER_PAGE);

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-10">
        <div className="neo-box bg-[#F4F1EA] p-6 sm:p-8 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl">
          <h1 className="text-3xl font-extrabold font-mono text-[#1C2028] mb-2">
            The Resume Engineering Manual — Page {pageNum}
          </h1>
          <p className="text-sm text-gray-700">
            Showing articles {start + 1}–{Math.min(start + posts.length, allPosts.length)} of {allPosts.length}.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {posts.map((post) => (
            <article
              key={post.id}
              className="neo-box bg-white p-6 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl flex flex-col justify-between"
            >
              <div className="space-y-3">
                <time dateTime={post.published_at} className="text-xs font-mono text-gray-500">
                  {new Date(post.published_at).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </time>
                <h2 className="text-lg font-bold font-mono text-[#1C2028] hover:text-[#FF5722]">
                  <Link href={`/blog/${post.slug}`}>{post.title}</Link>
                </h2>
                <p className="text-xs sm:text-sm text-gray-600 line-clamp-3">{post.description}</p>
              </div>
              <div className="pt-4 mt-4 border-t border-gray-200">
                <Link href={`/blog/${post.slug}`} className="text-xs font-mono font-bold text-[#FF5722] hover:underline">
                  READ MANUAL →
                </Link>
              </div>
            </article>
          ))}
        </div>

        <nav aria-label="Blog pagination" className="flex items-center justify-between pt-4">
          {pageNum > 1 ? (
            <Link
              href={pageNum === 2 ? "/blog" : `/blog/page/${pageNum - 1}`}
              className="neo-btn inline-flex items-center min-h-[44px] px-4 py-2 text-xs font-mono font-bold uppercase bg-white border-2 border-[#1C2028]"
            >
              ← Previous Page
            </Link>
          ) : (
            <span />
          )}
          <span className="text-xs font-mono text-gray-600">
            Page {pageNum} of {totalPages}
          </span>
          {pageNum < totalPages ? (
            <Link
              href={`/blog/page/${pageNum + 1}`}
              className="neo-btn inline-flex items-center min-h-[44px] px-4 py-2 text-xs font-mono font-bold uppercase bg-white border-2 border-[#1C2028]"
            >
              Next Page →
            </Link>
          ) : (
            <span />
          )}
        </nav>

        <BlogCtaBanner
          title="Ready to Boost Your ATS Score?"
          subtitle="Run 2 free ATS audits and inspect missing keywords before applying."
          buttonText="⚡ OPTIMIZE MY RESUME NOW"
        />
      </div>
    </div>
  );
}
