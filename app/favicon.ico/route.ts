import { renderIcon } from "@/lib/icon-art";

// /favicon.ico is requested by the browser on every visit. It is not a file in
// the repository: it is built from the same 192 px icon art as the app icons and
// wrapped in a one-entry ICO container (PNG payload, 192 x 192, 32-bit).
export const dynamic = "force-static";

function buildIco(png: Buffer): Buffer {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(192, 6); // width
  header.writeUInt8(192, 7); // height
  header.writeUInt8(0, 8); // palette size
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14); // image size
  header.writeUInt32LE(22, 18); // image offset
  return Buffer.concat([header, png]);
}

export async function GET() {
  const ico = buildIco(renderIcon("icon-192.png"));
  return new Response(new Uint8Array(ico), {
    headers: {
      "Content-Type": "image/x-icon",
      "Content-Length": String(ico.byteLength),
      "Cache-Control": "public, max-age=86400",
    },
  });
}
