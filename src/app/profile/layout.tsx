import type { Metadata } from "next";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your Profile & Pass Status",
  description: "Manage your active pass status, resume history, receipts, and account deletion settings.",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

export default async function ProfileLayout({ children }: { children: React.ReactNode }) {
  await headers();
  return <>{children}</>;
}
