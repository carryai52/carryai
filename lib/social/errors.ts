export type SocialAgentErrorCode =
  | "forbidden"
  | "postiz_auth_failed"
  | "postiz_invalid_configuration"
  | "postiz_invalid_response"
  | "postiz_not_configured"
  | "postiz_rate_limited"
  | "postiz_request_rejected"
  | "postiz_timeout"
  | "postiz_unavailable"
  | "social_agent_disabled"
  | "social_agent_failed"
  | "social_external_comment_rejected"
  | "social_invalid_input"
  | "social_publishing_disabled"
  | "social_reply_generation_failed"
  | "social_reply_rejected"
  | "social_reply_timeout"
  | "unauthorized"

/** Error whose message is deliberately safe to surface across a server action. */
export class SocialAgentError extends Error {
  constructor(readonly code: SocialAgentErrorCode) {
    super(code)
    this.name = "SocialAgentError"
  }
}

export function toSafeSocialAgentError(error: unknown, fallback: SocialAgentErrorCode) {
  return error instanceof SocialAgentError ? error : new SocialAgentError(fallback)
}
