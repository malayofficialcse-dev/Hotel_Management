import type { Metadata } from "next";
import "./globals.css";
import { BookingProvider } from "@/components/booking-provider";
import { AiConcierge } from "@/components/ai-concierge";
import { CookieBanner } from "@/components/cookie-banner";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: "StayEase — Effortless getaways",
  description: "Find a stay that feels just right with StayEase.",
  icons: { icon: "/icon.svg", shortcut: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `(()=>{try{const saved=localStorage.getItem('stayease-theme');const theme=saved==='dark'||saved==='light'?saved:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme}catch{}})()` }} />
      </head>
      <body>
        <BookingProvider>
          {children}
          <AiConcierge />
          <CookieBanner />
          <ThemeToggle />
        </BookingProvider>
      </body>
    </html>
  );
}
