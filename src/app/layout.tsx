import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";

import { AppShell } from "@/components/app-shell";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "EduTrack — Coaching Center Management",
  description:
    "Manage students, fees, and WhatsApp fee reminders for your coaching center.",
};

/**
 * Without this the browser assumes a ~980px desktop canvas and scales the whole
 * page down, which is why every screen read as unusably small on a phone.
 *
 * `maximumScale` is deliberately left at the default so pinch-zoom keeps
 * working — locking it is an accessibility failure, and the layout no longer
 * needs the lock now that inputs are 16px (see globals.css).
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f172a",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={cn(inter.variable, "font-sans antialiased bg-slate-50")}>
        <AppShell>{children}</AppShell>
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
