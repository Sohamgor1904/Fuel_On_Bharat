import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Company Research Agent — Source-Verified B2B Briefs",
  description:
    "Live web research agent producing a source-verified one-page B2B brief with inline citations and PDF/CSV export.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="scroll-smooth">
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
