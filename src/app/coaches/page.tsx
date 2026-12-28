"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/app/contexts/AuthContext";

const BULK_PACKS: Array<{ qty: 10 | 25 | 100; discount: string; unit: string; total: string }> = [
  { qty: 10, discount: "40% OFF", unit: "$17.40 / pass", total: "$174" },
  { qty: 25, discount: "50% OFF", unit: "$14.50 / pass", total: "$362.50" },
  { qty: 100, discount: "60% OFF", unit: "$11.60 / pass", total: "$1,160" },
];

export default function CoachesPage() {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [loadingQty, setLoadingQty] = useState<number | null>(null);
  const [redeemCode, setRedeemCode] = useState("");
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);
  const [redeemErr, setRedeemErr] = useState<string | null>(null);
  const [buyErr, setBuyErr] = useState<string | null>(null);
  const [codes, setCodes] = useState<Array<{ id: string; code: string; tier: string; redeemed_at: string | null }>>([]);

  useEffect(() => {
    if (!user) return;
    fetch("/api/b2b/bulk-codes", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.codes) setCodes(data.codes);
      })
      .catch(() => {});
  }, [user]);

  const handleBuyBatch = async (quantity: 10 | 25 | 100) => {
    setBuyErr(null);
    setLoadingQty(quantity);
    try {
      const res = await fetch("/api/b2b/bulk-codes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_batch",
          quantity,
          email: user?.email || email.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to start bulk checkout");
      if (data.url) window.location.href = data.url;
    } catch (err) {
      setBuyErr(err instanceof Error ? `${err.message} — you have not been charged.` : "Failed to start checkout — you have not been charged. Please try again.");
    } finally {
      setLoadingQty(null);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setRedeemErr(null);
    setRedeemMsg(null);
    try {
      const res = await fetch("/api/b2b/bulk-codes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "redeem", code: redeemCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Invalid code");
      setRedeemMsg(`Pass activated (${data.tier}) through ${new Date(data.expiresAt).toLocaleDateString()}!`);
      setRedeemCode("");
    } catch (err) {
      setRedeemErr(err instanceof Error ? err.message : "Failed to redeem code");
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-10 px-4">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-2">
          <span className="neo-tag bg-[#1C2028] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            CAREER COACHES · UNIVERSITIES · WORKFORCE CENTERS
          </span>
          <h1 className="text-3xl sm:text-4xl font-mono font-extrabold text-[#1C2028]">
            Bulk 30-Day All-Access Passes (40%–60% Off)
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151]">
            Give every client, graduating class, or outplacement cohort private single-use 30-Day All-Access codes—with strict privacy and zero student subscriptions. Qualified <code>.edu</code> and <code>.mil</code> institutions receive 50% off bulk pricing ($14.50/pass vs. $29 standard, 10-pass minimum = $145) by emailing <a href="mailto:support@airesumetailor.com?subject=Education%20%2F%20Military%20Bulk%20Code%20Request" className="underline font-semibold text-[#1C2028]">support@airesumetailor.com</a> from their institutional address.
          </p>
        </div>

        {!user && (
          <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-4">
            <label htmlFor="coach-email" className="block text-xs font-mono font-bold uppercase mb-1">
              Work / Institution Email for Code Delivery
            </label>
            <input
              id="coach-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="director@university.edu"
              className="w-full max-w-md px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
            />
          </div>
        )}

        <div className="grid md:grid-cols-3 gap-6">
          {BULK_PACKS.map((pack) => (
            <div key={pack.qty} className="neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 flex flex-col justify-between">
              <div className="space-y-2 mb-6">
                <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold">
                  {pack.discount}
                </span>
                <h2 className="text-2xl font-mono font-extrabold">{pack.qty} × 30-Day Passes</h2>
                <p className="text-3xl font-mono font-extrabold text-[#1C2028]">{pack.total}</p>
                <p className="text-xs font-mono text-gray-700">{pack.unit} · Codes expire 12 months after purchase</p>
              </div>
              <button
                type="button"
                disabled={loadingQty !== null}
                onClick={() => handleBuyBatch(pack.qty)}
                className="neo-btn min-h-[44px] w-full py-3 bg-[#B8320A] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028]"
              >
                {loadingQty === pack.qty ? "Connecting..." : `Buy ${pack.qty}-Pass Pack`}
              </button>
            </div>
          ))}
        </div>

        {/* Redeem single-use code */}
        {buyErr && (<p role="alert" className="text-sm font-mono font-bold text-[#B91C1C] bg-[#FEE2E2] border-2 border-[#B91C1C] rounded-lg px-3 py-2 mb-4">{buyErr}</p>)}
        <form onSubmit={handleRedeem} className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-3">
          <h2 className="text-lg font-mono font-bold">Have a Coach or University Code?</h2>
          <div className="flex flex-col sm:flex-row gap-2 max-w-lg">
            <input
              type="text"
              required
              value={redeemCode}
              onChange={(e) => setRedeemCode(e.target.value)}
              placeholder="ART-XXXXXXXX"
              className="flex-1 px-3 py-2 text-sm font-mono uppercase border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
            />
            <button
              type="submit"
              className="neo-btn min-h-[44px] px-5 py-2 bg-[#1C2028] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028]"
            >
              Redeem Code
            </button>
          </div>
          {redeemMsg && <p className="text-xs font-mono font-bold text-[#065F46]">{redeemMsg}</p>}
          {redeemErr && <p className="text-xs font-mono font-bold text-[#B91C1C]">{redeemErr}</p>}
        </form>

        {codes.length > 0 && (
          <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-mono font-bold">Your Issued Bulk Pass Codes</h2>
              <p className="text-xs font-mono text-[#374151]">
                Issued: <strong>{codes.length}</strong> · Redeemed:{" "}
                <strong>{codes.filter((c) => Boolean(c.redeemed_at)).length}</strong> · Remaining:{" "}
                <strong className="text-[#0D7A58]">{codes.filter((c) => !c.redeemed_at).length}</strong>
              </p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs font-mono">
              {codes.map((c) => (
                <div key={c.id} className="p-2.5 border border-[#1C2028] rounded bg-[#FAF7F0] flex justify-between">
                  <span className="font-bold">{c.code}</span>
                  <span className={c.redeemed_at ? "text-gray-500" : "text-[#065F46] font-bold"}>
                    {c.redeemed_at ? "Redeemed" : "Available"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
