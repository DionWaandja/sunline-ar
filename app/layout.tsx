import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./extra.css";

const siteDescription =
  "Sunline AR is an offline-ready AR Sun and Moon camera tracker for outdoor and canyon photographers. Point your phone at the ridge and see the real Sun and Moon over the sky.";

export const metadata: Metadata = {
  title: "Sunline AR — Sun & Moon camera tracker",
  description: siteDescription,
  applicationName: "Sunline AR",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Sunline AR",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#05080d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
