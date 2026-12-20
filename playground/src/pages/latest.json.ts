import { getCollection } from "astro:content";
import { parseMurmurs } from "../scripts/murmurs";

export async function GET() {
  const specials = await getCollection("specials");
  const entry = specials.find((item) => item.slug === "murmur");
  const [latest] = parseMurmurs(entry?.body ?? "");
  if (!latest) return Response.json({});
  const chars = Array.from(latest.rawText || "新照片");
  const title = chars.slice(0, 22).join("") + (chars.length > 22 ? "…" : "");
  return Response.json({ title, date: latest.date });
}
