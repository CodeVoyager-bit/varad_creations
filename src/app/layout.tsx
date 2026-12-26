import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { getSettings } from "@/server/storefront";
import { Suspense } from "react";
import { ColourTest } from "@/components/colour-test";
import { ConfirmBox } from "@/components/confirm-box";
import { NavProgress } from "@/components/nav-progress";
import { SwRegister } from "@/components/sw-register";
import { isIndexable, siteUrl } from "@/lib/site";
import "./globals.css";

const body = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });
const heading = Plus_Jakarta_Sans({ variable: "--font-heading", subsets: ["latin"], weight: ["600", "700", "800"], display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    metadataBase: new URL(siteUrl),
    title: { default: s.seo.title, template: `%s | ${s.businessName}` },
    description: s.seo.description,
    applicationName: s.businessName,
    openGraph: { type: "website", siteName: s.businessName, locale: "en_IN" }, // each page fills in its own title and description,
    twitter: { card: "summary_large_image" },
    appleWebApp: { capable: true, title: s.businessName, statusBarStyle: "default" },
    formatDetection: { telephone: false },
    robots: isIndexable ? undefined : { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#ffffff", // matches the header surface
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${body.variable} ${heading.variable} h-full antialiased`} suppressHydrationWarning /* the colour test below sets data-colour */>
      <body className="flex min-h-full flex-col">
        {/* colour test: before anything is painted, so that the other colour never flashes */}
        <script dangerouslySetInnerHTML={{ __html: `try{var c=localStorage.getItem("test-colour")||(new URLSearchParams(location.search).has("colour")?"blue":"");if(c){document.documentElement.dataset.colour=c;localStorage.setItem("test-colour",c)}}catch(e){}` }} />
        {children}
        <ConfirmBox />
        <ColourTest />
        <SwRegister />
        {/* reads the address, which is request data */}
        <Suspense>
          <NavProgress />
        </Suspense>
      </body>
    </html>
  );
}
