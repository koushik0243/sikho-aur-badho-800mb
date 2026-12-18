import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";
import "bootstrap/dist/css/bootstrap.min.css";
import ReduxProvider from "../redux/ReduxProvider";
import { Toaster } from "sonner";
import PlatformSecurity from "../Components/PlatformSecurity";
import GlobalPageLoader from "../Components/GlobalPageLoader";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  // One product name; each page adds its own title in front: "Organizations | SikhoAurBadho".
  title: { default: "SikhoAurBadho", template: "%s | SikhoAurBadho" },
  description: "SikhoAurBadho: learning for your organization.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

// Every page is rendered per request, so it carries that request's CSP nonce (src/proxy.js).
export default async function RootLayout({ children }) {
  await connection();
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body suppressHydrationWarning>
        {/* The per-tab "Log in as store owner" login is set up in src/instrumentation-client.js. */}
        <ReduxProvider>
          <PlatformSecurity />
          <GlobalPageLoader />
          {children}
          <Toaster position="top-right" richColors closeButton />
        </ReduxProvider>
      </body>
    </html>
  );
}
