"use client";

import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

type Result = "waiting" | "ok" | "failed";

const LABEL: Record<Result, string> = {
  waiting: "กำลังลอง...",
  ok: "ผ่าน ✅",
  failed: "ไม่ผ่าน ❌",
};

// The phone talks to Supabase directly for realtime, so check that path from the phone itself.
export function PhoneCheck({ url, publishableKey }: { url: string; publishableKey: string }) {
  const [direct, setDirect] = useState<Result>("waiting");
  const [realtime, setRealtime] = useState<Result>("waiting");

  useEffect(() => {
    const supabase = createClient(url, publishableKey, { auth: { persistSession: false } });

    supabase
      .from("connection_check")
      .select("id")
      .then(({ data, error }) => setDirect(!error && data.length > 0 ? "ok" : "failed"));

    const timer = setTimeout(() => setRealtime((r) => (r === "ok" ? r : "failed")), 15000);
    const channel = supabase.channel(`check-${crypto.randomUUID()}`, {
      config: { broadcast: { self: true } },
    });
    channel
      .on("broadcast", { event: "ping" }, () => setRealtime("ok"))
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void channel.send({ type: "broadcast", event: "ping", payload: {} });
      });

    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [url, publishableKey]);

  return (
    <>
      <p>3. มือถืออ่านฐานข้อมูลตรง: {LABEL[direct]}</p>
      <p>4. ข้อมูลเปลี่ยนเองแบบสด: {LABEL[realtime]}</p>
    </>
  );
}
