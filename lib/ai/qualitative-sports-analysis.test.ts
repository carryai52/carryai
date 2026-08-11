import { describe, expect, it } from "vitest"
import {
  prepareQualitativeSportsFacts,
  validateQualitativeSportsReasoning,
} from "./qualitative-sports-analysis"

describe("qualitative sports analysis grounding", () => {
  it("accepts a causal paraphrase but rejects a claim assigned to another fact", () => {
    const participants = ["Arsenal", "Liverpool"]
    const facts = prepareQualitativeSportsFacts([
      "Arsenal defeated Chelsea 2:1 in their latest match.",
      "Liverpool lost 0:1 to Everton in their latest match.",
    ], participants)

    const valid = validateQualitativeSportsReasoning({
      winner: "Arsenal",
      reasons: [{ factId: "fact_1", text: "Arsenal won its latest match 2:1." }],
    }, facts, participants)
    expect(valid?.winner).toBe("Arsenal")

    expect(validateQualitativeSportsReasoning({
      winner: "Arsenal",
      reasons: [{ factId: "fact_2", text: "Arsenal won its latest match 2:1." }],
    }, facts, participants)).toBeNull()

    const losingFact = prepareQualitativeSportsFacts([
      "Arsenal lost 0:5 to Chelsea in its latest match.",
    ], participants)
    expect(validateQualitativeSportsReasoning({
      winner: "Arsenal",
      reasons: [{ factId: "fact_1", text: "Arsenal lost its latest match 0:5." }],
    }, losingFact, participants)).toBeNull()
  })
})
