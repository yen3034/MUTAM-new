import type { Metadata } from "next";
import "./globals.css";
import "./monochrome.css";
export const metadata: Metadata = { title: "MUTAM — Think beyond agreement", description: "An AI assistant designed to reason clearly, challenge assumptions and help you build." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }