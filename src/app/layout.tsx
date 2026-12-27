import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "HAKMAAN",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="lo">
      <body style={{ margin: 0, background: "#fff", color: "#111", fontFamily: "system-ui, sans-serif" }}>
        {children}
      </body>
    </html>
  );
}
