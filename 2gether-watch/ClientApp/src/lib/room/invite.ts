/**
 * Invite link helpers. The link carries the inviter's language (`?l=tr`) so the preview card
 * WhatsApp, Telegram or Discord shows is in their words; English links stay bare.
 */
export function inviteLink(origin: string, pathname: string, lang: string): string {
  return `${origin}${pathname}${lang && lang !== "en" ? `?l=${encodeURIComponent(lang)}` : ""}`;
}

export function whatsappUrl(text: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
}

export function telegramUrl(text: string, url: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

/** A QR code as one SVG path (unit squares) and its side length in modules, quiet zone included. */
export async function qrPath(text: string, margin = 2): Promise<{ d: string; size: number }> {
  const { default: qrcode } = await import("qrcode-generator");
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
  return { d, size: n + margin * 2 };
}
