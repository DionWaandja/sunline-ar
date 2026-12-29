import { test } from "node:test";
import assert from "node:assert/strict";
import nextConfig from "../next.config.ts";

type Header = { key: string; value: string };

async function globalHeaders(): Promise<Map<string, string>> {
  const groups = (await nextConfig.headers?.()) ?? [];
  const group = groups.find((g) => g.source === "/:path*");
  assert.ok(group, "a header rule for every path exists");
  return new Map((group.headers as Header[]).map((h) => [h.key.toLowerCase(), h.value]));
}

test("every response carries the security headers", async () => {
  const headers = await globalHeaders();
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("x-frame-options"), "DENY");
  assert.equal(headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok(headers.get("content-security-policy"), "CSP is set");
  assert.ok(headers.get("permissions-policy"), "Permissions-Policy is set");
});

test("CSP fits the app: self scripts/styles, map tiles, workers and camera", async () => {
  const headers = await globalHeaders();
  const csp = headers.get("content-security-policy") ?? "";
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self' 'unsafe-inline'/);
  assert.match(csp, /style-src 'self' 'unsafe-inline'/);
  assert.match(csp, /img-src [^;]*https:\/\/services\.arcgisonline\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/services\.arcgisonline\.com/);
  assert.match(csp, /worker-src 'self' blob:/);
  assert.match(csp, /media-src [^;]*blob:[^;]*mediastream:/);
  assert.match(csp, /font-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /default-src \*/);
  assert.doesNotMatch(csp, /script-src[^;]*\*/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-eval'/, "no eval in production");
});

test("Permissions-Policy allows camera and geolocation for this origin only", async () => {
  const headers = await globalHeaders();
  const policy = headers.get("permissions-policy") ?? "";
  assert.match(policy, /camera=\(self\)/);
  assert.match(policy, /geolocation=\(self\)/);
  assert.doesNotMatch(policy, /camera=\([^)]*\*/, "camera is not open to all origins");
  assert.doesNotMatch(policy, /geolocation=\([^)]*\*/, "geolocation is not open to all origins");
  assert.match(policy, /microphone=\(\)/);
});

test("service worker and manifest header rules still exist", async () => {
  const groups = (await nextConfig.headers?.()) ?? [];
  const sw = groups.find((g) => g.source === "/sw.js");
  assert.ok(sw, "sw.js rule exists");
  const swHeaders = new Map((sw.headers as Header[]).map((h) => [h.key.toLowerCase(), h.value]));
  assert.equal(swHeaders.get("service-worker-allowed"), "/");
  assert.match(swHeaders.get("content-type") ?? "", /javascript/);
  assert.ok(groups.find((g) => g.source === "/manifest.webmanifest"), "manifest rule exists");
});
