import { getCollection } from "astro:content";
import { parseMurmurs } from "../scripts/murmurs";

export async function GET() {
  const postEntries = (
    await getCollection(
      "posts",
      ({ data }) =>
        data &&
        !data.hidden &&
        (import.meta.env.PROD ? data.draft !== true : true),
    )
  ).sort(
    (a, b) =>
      (b.data.updated ?? b.data.published).valueOf() -
      (a.data.updated ?? a.data.published).valueOf(),
  );

  const posts = postEntries.map((entry) => {
    const cleaned = (entry.body ?? "")
      .replace(/^---[\s\S]*?---/, "")
      .replace(/[#*`>\[\]!\-_]/g, "")
      .replace(/\s+/g, "");
    const d = entry.data.published;
    const published =
      d instanceof Date
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
        : String(d ?? "");
    return {
      slug: entry.slug,
      title: entry.data.title,
      description: entry.data.description ?? "",
      published,
      category: entry.data.category ?? "随笔",
      tags: entry.data.tags ?? [],
      text: cleaned,
    };
  });

  const specials = await getCollection("specials");
  const murmurEntry = specials.find((item) => item.slug === "murmur");
  const murmurs = parseMurmurs(murmurEntry?.body ?? "").map((m) => ({
    date: m.date,
    text: m.rawText,
  }));

  return Response.json({ posts, murmurs });
}
