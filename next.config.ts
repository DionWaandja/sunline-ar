import type { NextConfig } from "next";

/*
 * Security headers for every response.
 *
 * The Content-Security-Policy is built for this app:
 *  - Next.js writes inline bootstrap and hydration scripts, and the app uses
 *    inline style attributes, so script-src and style-src allow 'unsafe-inline'.
 *    ('unsafe-eval' is added only in development, where Next.js needs it.)
 *  - Camera and geolocation stay on this origin only (Permissions-Policy).
 *  - The 3D globe loads Esri tiles from https://services.arcgisonline.com,
 *    and MapLibre uses a same-origin worker plus blob: workers.
 *  - The camera preview is a MediaStream (blob:/mediastream:), never a remote URL.
 */
function contentSecurityPolicy(isDev: boolean): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://services.arcgisonline.com",
    "font-src 'self' data:",
    `connect-src 'self' https://services.arcgisonline.com${isDev ? " ws: http://localhost:* http://127.0.0.1:*" : ""}`,
    "media-src 'self' blob: mediastream:",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (!isDev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

const permissionsPolicy = [
  "camera=(self)",
  "geolocation=(self)",
  "accelerometer=(self)",
  "gyroscope=(self)",
  "magnetometer=(self)",
  "microphone=()",
  "payment=()",
  "usb=()",
].join(", ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy(process.env.NODE_ENV === "development") },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: permissionsPolicy },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Content-Type", value: "application/manifest+json; charset=utf-8" }],
      },
    ];
  },
};

export default nextConfig;
