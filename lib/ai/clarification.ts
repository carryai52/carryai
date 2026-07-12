import type { ClarificationOption } from "./types"

export type ClarificationAction =
  | { kind: "send"; text: string }
  | { kind: "input"; placeholder?: string }

export function resolveClarificationAction(option: ClarificationOption): ClarificationAction {
  if (option.kind === "send") {
    return { kind: "send", text: option.value.trim() }
  }
  return { kind: "input", placeholder: option.placeholder }
}
