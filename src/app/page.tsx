import type { Metadata } from "next";
import HomeClient from "./HomeClient";
import HomepageSEOSection from "./components/HomepageSEOSection";

export const metadata: Metadata = {
  title: {
    absolute: "Free AI Resume Tailor — Honest ATS Match Optimization",
  },
  alternates: {
    canonical: "https://airesumetailor.com",
  },
};

export default function Home() {
  return (
    <>
      <HomeClient />
      <HomepageSEOSection />
    </>
  );
}
