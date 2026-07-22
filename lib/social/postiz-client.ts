import type { PostizDraftResult, SocialDraft, SocialPlatform } from "./types"

type PostizCreateResponse = Array<{ postId: string; integration: string }>

export async function createPostizDrafts(drafts: SocialDraft[]): Promise<PostizDraftResult[]> {
  const apiUrl = process.env.POSTIZ_API_URL?.replace(/\/$/, "")
  const apiKey = process.env.POSTIZ_API_KEY
  const integrations: Record<SocialPlatform, string | undefined> = { x: process.env.POSTIZ_X_INTEGRATION_ID, threads: process.env.POSTIZ_THREADS_INTEGRATION_ID }
  if (!apiUrl || !apiKey) throw new Error("Postiz API is not configured")
  const posts = drafts.map((draft) => {
    const integrationId = integrations[draft.platform]
    if (!integrationId) throw new Error(`Postiz ${draft.platform} integration is not configured`)
    return { integration: { id: integrationId }, value: [{ content: draft.content, image: [] }], settings: draft.platform === "x" ? { __type: "x", who_can_reply_post: "everyone", made_with_ai: true } : { __type: "threads" } }
  })
  const response = await fetch(`${apiUrl}/posts`, {
    method: "POST", headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "draft", date: new Date().toISOString(), shortLink: false, tags: [], posts }), cache: "no-store",
  })
  if (!response.ok) throw new Error(`Postiz draft request failed (${response.status}): ${(await response.text()).slice(0, 500)}`)
  const created = (await response.json()) as PostizCreateResponse
  return created.map((item, index) => ({ platform: drafts[index]?.platform ?? "x", postId: item.postId, integrationId: item.integration }))
}
