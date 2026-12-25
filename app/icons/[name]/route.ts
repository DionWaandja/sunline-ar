import { ICON_NAMES, isIconName, renderIcon } from "@/lib/icon-art";

// Icons are generated once at build time and served as static files.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return ICON_NAMES.map((name) => ({ name }));
}

export async function GET(_request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  if (!isIconName(name)) {
    return new Response("Not found", { status: 404 });
  }
  const png = renderIcon(name);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
