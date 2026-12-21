import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./style.css";

export const metadata: Metadata = {
  title: "FirstPing · Jobs in India",
  description: "Find jobs and internships on employer career pages across India and track your applications.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
