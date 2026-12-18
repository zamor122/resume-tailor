import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your Profile & Pass Status",
  description: "Manage your active pass status, resume history, receipts, and account deletion settings.",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
