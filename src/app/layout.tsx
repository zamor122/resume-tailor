import type { Metadata, Viewport } from "next";
import {
  Geist,
  Geist_Mono,
  Fredoka,
  Plus_Jakarta_Sans,
  Fraunces,
} from "next/font/google";
import "./globals.css";
import {Analytics} from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import Footer from './components/Footer';
import SiteLinks from './components/SiteLinks';
import Navigation from "./components/Navigation";
import MobileBottomNav from "./components/MobileBottomNav";
import { ThemeProvider } from './components/ThemeProvider'
import { AuthProvider } from './contexts/AuthContext';
import { GamificationProvider } from './contexts/GamificationContext';
import { FeedbackProvider } from './contexts/FeedbackContext';
import ExitSurveyProvider from './components/ExitSurveyProvider';
import UmamiVerifier from './components/UmamiVerifier';
import UtmTracker from './components/UtmTracker';
import AffiliateTracker from './components/AffiliateTracker';
import Script from "next/script";
import { headers } from "next/headers";
import { RootStructuredData } from './components/StructuredData';
import { FREE_RESUME_LIMIT, FREE_AUDIT_LIMIT } from './config/pricing';

const META_FREE_DESCRIPTION =
  FREE_RESUME_LIMIT > 0
    ? `Free AI-powered resume tailoring tool with real-time relevancy scoring. Sign in for free to get started—your first ${FREE_RESUME_LIMIT} tailored ${FREE_RESUME_LIMIT === 1 ? "resume is" : "resumes are"} free. Tailor your resume for each job so recruiters see the right match in seconds. No credit card required.`
    : `AI-powered resume tailoring tool with real-time ATS relevancy scoring. Run ${FREE_AUDIT_LIMIT} free ATS audits & previews—sign in free, no credit card required. Full tailored PDFs from $9 one-time.`;

const OG_FREE_DESCRIPTION =
  FREE_RESUME_LIMIT > 0
    ? `Free AI resume tool that tailors your resume for each job with real-time relevancy scoring. Your first ${FREE_RESUME_LIMIT} tailored ${FREE_RESUME_LIMIT === 1 ? "resume is" : "resumes are"} free. See exactly how your resume matches job descriptions. Get more interviews with perfectly tailored applications.`
    : `AI resume tool that tailors your resume for each job with real-time ATS relevancy scoring. Includes ${FREE_AUDIT_LIMIT} free ATS audits & previews—no credit card required. One-time passes from $9.`;

const TWITTER_FREE_DESCRIPTION =
  FREE_RESUME_LIMIT > 0
    ? `Free AI resume tool that tailors your resume for each job and job description. Your first ${FREE_RESUME_LIMIT} tailored ${FREE_RESUME_LIMIT === 1 ? "resume is" : "resumes are"} free. Get more interviews with perfectly tailored applications.`
    : `AI resume tool with real-time ATS match scoring. Run ${FREE_AUDIT_LIMIT} free ATS audits & previews, then unlock full tailored PDFs from $9 one-time.`;

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const fredoka = Fredoka({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-pomegranate-display",
  display: "swap",
  preload: false,
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-prototype-sans",
  display: "swap",
  preload: false,
});

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-riso-serif",
  display: "swap",
  preload: false,
});

const DESIGN_INIT_SCRIPT = `(function(){try{var p=(new URLSearchParams(window.location.search).get('design')||'').toLowerCase();var s=(window.localStorage.getItem('airesumetailor_design')||'').toLowerCase();var m=function(v){return(v==='risograph'||v==='classic')?'risograph':((v==='pomegranate'||v==='modern')?'pomegranate':null);};var d=m(p)||m(s)||'pomegranate';document.documentElement.setAttribute('data-design',d);document.documentElement.style.setProperty('--design-mode',d);}catch(e){}})();`;

export const metadata: Metadata = {
  metadataBase: new URL('https://airesumetailor.com'),
  title: {
    default: "Free AI Resume Tailor — Honest ATS Match Optimization",
    template: "%s | AI Resume Tailor"
  },
  description: META_FREE_DESCRIPTION,
  keywords: [
    "resume tailoring",
    "job match optimizer",
    "resume relevancy score",
    "job application tool",
    "resume builder",
    "free resume tool",
    "AI resume writer",
    "resume keyword optimization",
    "job description matcher",
    "resume scanner",
    "recruiter-friendly resume",
    "resume formatting tool",
    "job application helper",
    "resume keywords",
    "resume optimization",
    "career change resume",
    "professional resume builder",
    "resume improvement tool",
    "job search helper",
    "resume customization",
    "job-specific resume",
    "resume effectiveness measurement",
    "resume match percentage",
    "free resume analyzer",
    "resume checker",
    "resume score calculator",
    "job application optimizer",
    "resume AI tool",
    "ATS resume checker",
    "free alternative to Jobscan",
    "resume matcher",
    "job posting matcher"
  ],
  applicationName: "AI Resume Tailor",
  referrer: "origin-when-cross-origin",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    title: "AI Resume Tailor - Free Job Match Optimization with Relevancy Scoring",
    description: OG_FREE_DESCRIPTION,
    type: "website",
    locale: "en_US",
    alternateLocale: ["en_GB", "en_CA", "en_AU"],
    siteName: "AI Resume Tailor",
    url: "https://airesumetailor.com",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "AI Resume Tailor - Job Match Optimization Tool with Relevancy Scoring",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "AI Resume Tailor - Free Job Match Optimization Tool",
    description: TWITTER_FREE_DESCRIPTION,
    site: "@airesumetailor",
    images: ["/opengraph-image"],
  },
  // NOTE: deliberately NO root-level `alternates.canonical` here.
  //
  // Next.js metadata is INHERITED by every route, so setting a canonical at the root
  // made every page that did not override it declare the HOMEPAGE as its own canonical —
  // i.e. it told search engines "this page is a duplicate of /, do not index me".
  // That silently de-indexed the six /alternatives/* competitor pages, /blog, /faq,
  // /pricing and /resume-optimizer, which is why months of published content produced no
  // organic traffic. Pages now self-canonicalize, or set their own `alternates.canonical`.
  authors: [{ name: "AI Resume Tailor" }],
  category: "Career Tools",
  classification: "Resume Builder",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  ...(process.env.GOOGLE_SITE_VERIFICATION && {
    verification: { google: process.env.GOOGLE_SITE_VERIFICATION },
    other: { "google-site-verification": process.env.GOOGLE_SITE_VERIFICATION },
  }),
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "AI Resume Tailor",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: "#FAF7F0",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const headerStore = await headers();
  const nonce = headerStore.get("x-nonce") || undefined;

  return (
    <html lang="en" data-design="pomegranate" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: DESIGN_INIT_SCRIPT }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${fredoka.variable} ${plusJakarta.variable} ${fraunces.variable} antialiased min-h-screen flex flex-col pb-20 md:pb-0`}
      >
        <RootStructuredData />
        <Script 
          id="umami-analytics"
          nonce={nonce}
          src="https://cloud.umami.is/script.js" 
          data-website-id="96fc4b45-d8c8-4941-8a4f-330723725623"
          strategy="afterInteractive"
        />
        <Script 
          async 
          nonce={nonce}
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-5839711747501766"
          crossOrigin="anonymous"
          strategy="lazyOnload"
        />
        <ThemeProvider>
          <AuthProvider>
            <GamificationProvider>
              <FeedbackProvider>
                <ExitSurveyProvider>
                  <UmamiVerifier />
                  <UtmTracker />
                  <AffiliateTracker />
                  <a href="#main-content" className="skip-link">
                    Skip to main content
                  </a>
                  <div className="glass-background" />
                  <Navigation />
                  <main id="main-content" tabIndex={-1} className="flex-grow pt-2 relative outline-none">
                    {children}
                  </main>
                  {/* Server-rendered internal link map — guarantees crawlers see a link
                      graph on every page. See SiteLinks.tsx for why this exists. */}
                  <SiteLinks />
                  <Footer />
                  <MobileBottomNav />
                  <Analytics />
                  <SpeedInsights />
                </ExitSurveyProvider>
              </FeedbackProvider>
            </GamificationProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}