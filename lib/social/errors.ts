export type SocialAgentErrorCode =
  | "forbidden"
  | "social_agent_disabled"
  | "social_agent_failed"
  | "social_external_comment_rejected"
  | "social_invalid_input"
  | "social_publishing_disabled"
  | "social_reply_generation_failed"
  | "social_reply_rejected"
  | "social_reply_timeout"
  | "threads_auth_failed"
  | "threads_auth_required"
  | "threads_invalid_configuration"
  | "threads_invalid_response"
  | "threads_not_configured"
  | "threads_publish_failed"
  | "threads_rate_limited"
  | "threads_request_rejected"
  | "threads_search_failed"
  | "threads_timeout"
  | "threads_unavailable"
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
