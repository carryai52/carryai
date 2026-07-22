export type SocialPlatform = "x" | "threads"
export type SocialPrediction = { sport: string; league: string; homeTeam: string; awayTeam: string; startsAt: string; prediction: string; probability?: number; reasons: string[] }
export type SocialDraft = { platform: SocialPlatform; content: string }
export type PostizDraftResult = { platform: SocialPlatform; postId: string; integrationId: string }
