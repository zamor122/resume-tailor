import { headers } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function SuccessDynamicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await headers();
  return <>{children}</>;
}
