import { createClient } from "@supabase/supabase-js";
import { PhoneCheck } from "./phone-check";

// Temporary connection test page. It is replaced when the real app is built.
export const dynamic = "force-dynamic";

type Item = { id: number; name_lo: string; price_kip: number };

export default async function ConnectionTestPage() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return <main style={{ padding: 24 }}>ยังไม่ได้ตั้งค่า Supabase</main>;

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const [items, time] = await Promise.all([
    supabase.from("connection_check").select("id, name_lo, price_kip").order("id").returns<Item[]>(),
    supabase.rpc("connection_check_time"),
  ]);
  const ok = !items.error && !time.error && items.data.length > 0;

  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, lineHeight: 1.7 }}>
      <h1 style={{ fontSize: 24 }}>HAKMAAN ແຮກໝານ</h1>
      <p>หน้าทดสอบการเชื่อมต่อ (ชั่วคราว) · อัปเดตจาก GitHub</p>
      <p>1. เปิดเว็บ: ผ่าน ✅</p>
      <p>2. เว็บอ่านฐานข้อมูล: {ok ? "ผ่าน ✅" : "ไม่ผ่าน ❌"}</p>
      <PhoneCheck url={url} publishableKey={key} />
      <h2 style={{ fontSize: 18 }}>ข้อมูลจริงจาก Supabase</h2>
      <ul>
        {(items.data ?? []).map((item) => (
          <li key={item.id}>
            {item.name_lo} {item.price_kip.toLocaleString("en-US")} ກີບ
          </li>
        ))}
      </ul>
      <p>เวลาในฐานข้อมูล (เวียงจันทน์): {time.data ?? "-"}</p>
    </main>
  );
}
