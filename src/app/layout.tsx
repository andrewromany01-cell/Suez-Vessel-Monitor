import Link from "next/link";
import "./globals.css";
export const metadata = { title: "Suez Vessel Monitor" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><header><Link href="/">Suez Vessel Monitor</Link></header><main>{children}</main></body></html>;
}
