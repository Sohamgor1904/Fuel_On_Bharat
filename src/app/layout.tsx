import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Company Research Agent",
  description:
    "Live web research agent producing a source-verified one-page B2B brief.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
