import type { Place } from "./places.ts";
import type { Shot } from "./wiki.ts";
import type { Where } from "./where.ts";

// A picture to send somebody, drawn in the visitor's own browser, and a link that lands them at the same place.
const W = 1080;
const H = 1350;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
export const linkTo = (p: Place) => `${location.origin}${location.pathname}?at=${p.q}`;

/** Breaks text into lines that fit. The last one allowed ends in dots if there is more. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number, most: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && ctx.measureText(`${line} ${word}`).width > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  out.push(line);
  if (out.length <= most) return out;
  let last = out[most - 1];
  while (ctx.measureText(`${last}…`).width > width) last = last.slice(0, last.lastIndexOf(" "));
  return [...out.slice(0, most - 1), `${last}…`];
}
const load = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const i = new Image();
  i.crossOrigin = "anonymous"; // or the finished card couldn't be saved
  i.onload = () => done(i);
  i.onerror = () => done(null);
  i.src = src;
});

async function draw(p: Place, by: string, fact: string, shot: Shot | undefined, where: Where): Promise<HTMLCanvasElement> {
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = c.getContext("2d")!;
  const [photo] = await Promise.all([shot ? load(shot.src) : null, document.fonts.load('400 80px "Averia Serif Libre"'), document.fonts.load('600 34px "Hanken Grotesk Variable"')]);
  ctx.fillStyle = "#f4f7f5";
  ctx.fillRect(0, 0, W, H);
  const top = 730;
  if (photo) {
    const k = Math.max(W / photo.width, top / photo.height);
    const [w, h] = [W / k, top / k];
    ctx.drawImage(photo, (photo.width - w) / 2, (photo.height - h) * 0.4, w, h, 0, 0, W, top);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, top);
    g.addColorStop(0, "#c3ced1");
    g.addColorStop(1, "#eff3f2");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, top);
  }
  const globe = Object.assign(document.createElement("canvas"), { width: 340, height: 340 });
  where.drawGlobe(globe, p.lat, p.lon);
  ctx.beginPath();
  ctx.arc(W - 64 - 125, top + 6, 139, 0, 7);
  ctx.fillStyle = "#f4f7f5";
  ctx.fill();
  ctx.drawImage(globe, W - 64 - 250, top - 119, 250, 250);
  ctx.textBaseline = "alphabetic";
  const x = 64;
  let y = top + 74;
  ctx.fillStyle = "#47595e";
  ctx.font = '500 32px "Hanken Grotesk Variable"';
  ctx.fillText(p.kind[0].toUpperCase() + p.kind.slice(1), x, y);
  ctx.fillStyle = "#16282d";
  let size = 86;
  do ctx.font = `400 ${(size -= 6)}px "Averia Serif Libre"`;
  while (size > 50 && lines(ctx, p.name, W - 400, 9).length > 2);
  for (const l of lines(ctx, p.name, W - 400, 2)) ctx.fillText(l, x, (y += size * 1.08));
  ctx.font = '400 42px "Averia Serif Libre"';
  y = Math.max(y + 20, top + 176);
  for (const l of lines(ctx, fact, W - 128, 4)) ctx.fillText(l, x, (y += 54));
  ctx.fillStyle = "#b93a17";
  ctx.font = '650 36px "Hanken Grotesk Variable"';
  ctx.fillText(`First discovered by ${by}`, x, H - 104);
  ctx.fillStyle = "#47595e";
  ctx.font = '500 26px "Hanken Grotesk Variable"';
  const at = `${Math.abs(p.lat).toFixed(2)}° ${p.lat < 0 ? "south" : "north"}, ${Math.abs(p.lon).toFixed(2)}° ${p.lon < 0 ? "west" : "east"}`;
  ctx.fillText(`${at}. Found under the fog at ${location.host}`, x, H - 62);
  if (photo && shot) {
    ctx.font = '500 20px "Hanken Grotesk Variable"';
    ctx.fillText(lines(ctx, `Photo: ${shot.by}, cropped`, W - 128, 1)[0], x, H - 28);
  }
  return c;
}

/** Shows the card with ways to send it. */
export async function postcard(p: Place, by: string, fact: string, shot: Shot | undefined, where: Where) {
  const box = el("dialog", "sending");
  box.setAttribute("aria-label", `A postcard from ${p.name}`);
  const pic = el("div", "paper");
  const row = el("div", "ways");
  const says = el("p", "says", "Drawing it…");
  says.setAttribute("role", "status");
  const shut = el("button", "plain", "Close");
  shut.onclick = () => box.close();
  box.onclose = () => box.remove();
  box.onclick = (e) => e.target === box && box.close();
  box.append(pic, says, row);
  row.append(shut);
  document.body.append(box);
  box.showModal();
  const c = await draw(p, by, fact, shot, where);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  if (!box.isConnected || !blob) return;
  const url = URL.createObjectURL(blob);
  box.onclose = () => (URL.revokeObjectURL(url), box.remove());
  pic.append(Object.assign(el("img"), { src: url, alt: `Postcard: ${p.name}. First discovered by ${by}.` }));
  says.textContent = "The link drops them right there.";
  const file = new File([blob], `${p.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.jpg`, { type: "image/jpeg" });
  const copy = el("button", "go", "Copy link");
  copy.onclick = async () => {
    const ok = await navigator.clipboard.writeText(linkTo(p)).then(() => true, () => false);
    says.textContent = ok ? "Link copied." : linkTo(p);
  };
  const save = Object.assign(el("a", "plain", "Save picture"), { href: url, download: file.name });
  row.prepend(copy, save);
  if (navigator.canShare?.({ files: [file] })) {
    const send = el("button", "go", "Send");
    send.onclick = () => navigator.share({ files: [file], text: `${p.name}, first discovered by ${by}. ${linkTo(p)}` }).catch(() => {});
    copy.className = "plain";
    row.prepend(send);
  }
  row.querySelector<HTMLElement>(".go")?.focus();
}
