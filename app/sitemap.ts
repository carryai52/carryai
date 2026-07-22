import type { MetadataRoute } from "next"
import { absoluteUrl } from "../lib/seo"

const routes: Array<{
  path: string
  lastModified: string
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>
  priority: number
}> = [
  { path: "/", lastModified: "2026-07-22", changeFrequency: "weekly", priority: 1 },
  { path: "/terms", lastModified: "2026-07-14", changeFrequency: "yearly", priority: 0.3 },
  { path: "/privacy", lastModified: "2026-07-14", changeFrequency: "yearly", priority: 0.3 },
  { path: "/refund", lastModified: "2026-07-14", changeFrequency: "yearly", priority: 0.3 },
]

export default function sitemap(): MetadataRoute.Sitemap {
  return routes.map(({ path, lastModified, changeFrequency, priority }) => ({
    url: absoluteUrl(path),
    lastModified: new Date(lastModified + "T00:00:00.000Z"),
    changeFrequency,
    priority,
  }))
}
