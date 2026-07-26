export type SocialPlatform = "threads"
export type SocialPrediction = { sport: string; league: string; homeTeam: string; awayTeam: string; startsAt: string; prediction: string; probability?: number; reasons: string[] }
export type SocialDraft = { platform: SocialPlatform; content: string }
export type ThreadsPublishResult = { platform: SocialPlatform; postId: string; permalink?: string }
export type ThreadsSearchResult = {
  id: string
  permalink?: string | null
  username?: string | null
  text?: string | null
  timestamp?: string | null
  shortcode?: string | null
}
export type ThreadsReplyDraftCandidate = {
  post: ThreadsSearchResult
  draft: SocialDraft
  searchQuery: string
}
export type ThreadsConnectionStatus = {
  connected: boolean
  username?: string | null
  providerUserId?: string | null
  accessTokenExpiresAt?: string | null
  configured: boolean
  publishEnabled: boolean
  redirectUri: string | null
  deauthorizeCallbackUrl: string
  dataDeletionCallbackUrl: string
}
