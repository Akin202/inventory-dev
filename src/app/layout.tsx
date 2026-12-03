import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { AmbientBackdrop } from "@/components/brand/ambient-backdrop";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans-ui",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-code",
});

export const metadata: Metadata = {
  title: "inventory.dev | FlagIQ Engineering Registry",
  description:
    "Internal FlagIQ developer inventory linking projects, accounts, subscriptions, and encrypted environment keys.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-dvh text-fg">
        <AmbientBackdrop />
        {children}
      </body>
    </html>
  );
}
