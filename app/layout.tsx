import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, Space_Grotesk } from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BLACKSWAN — Quantitative Crypto Risk Intelligence",
  description:
    "Institutional cryptocurrency portfolio risk analytics, constrained optimization, Monte Carlo simulation, Solana DEX liquidity observatory, and verifiable on-chain risk proofs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${spaceGrotesk.variable} ${ibmPlexMono.variable} dark`}
    >
      <body className="min-h-screen bg-[#07090D] text-[#F1F4F8] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
