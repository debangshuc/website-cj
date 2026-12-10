import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Retro Chibi Inventory",
    template: "%s · Retro Chibi Inventory",
  },
  description: "Internal inventory and sales tool for Retro Chibi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>{children}</Providers>
        <noscript>
          <p className="p-4 text-center text-small text-ink-muted">
            Retro Chibi Inventory needs JavaScript enabled.
          </p>
        </noscript>
      </body>
    </html>
  );
}
