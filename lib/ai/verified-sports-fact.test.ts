import { describe, expect, it } from "vitest"
import { classifyVerifiedSportsFact, verifiedSportsFactSupportsClaim } from "./verified-sports-fact"

describe("verified sports fact entity boundaries", () => {
  it("rejects substituted single-word opponents and players", () => {
    const fixtureParticipants = ["Arsenal", "Chelsea"]
    const resultFact = classifyVerifiedSportsFact("Arsenal defeated Chelsea 2:1.", fixtureParticipants)
    expect(resultFact).not.toBeNull()
    expect(verifiedSportsFactSupportsClaim(
      resultFact!,
      "Arsenal's 2:1 win over Tottenham supports their recent form.",
      fixtureParticipants,
    )).toBe(false)

    const availabilityFact = classifyVerifiedSportsFact(
      "Arsenal confirmed Messi is unavailable for the match.",
      fixtureParticipants,
    )
    expect(availabilityFact).not.toBeNull()
    expect(verifiedSportsFactSupportsClaim(
      availabilityFact!,
      "Arsenal confirmed Gauff is unavailable, which weakens their lineup.",
      fixtureParticipants,
    )).toBe(false)

    const sentenceInitialFact = classifyVerifiedSportsFact("Chelsea lost 2:1 to Arsenal.", fixtureParticipants)
    expect(sentenceInitialFact).not.toBeNull()
    expect(verifiedSportsFactSupportsClaim(
      sentenceInitialFact!,
      "Tottenham lost 2:1 to Arsenal.",
      fixtureParticipants,
    )).toBe(false)
    expect(verifiedSportsFactSupportsClaim(
      sentenceInitialFact!,
      "Тоттенхэм проиграл Arsenal 2:1.",
      fixtureParticipants,
    )).toBe(false)
    expect(verifiedSportsFactSupportsClaim(
      resultFact!,
      "For Arsenal, the 2:1 win over Chelsea supports current form.",
      fixtureParticipants,
    )).toBe(true)
  })

  it("binds polarity to an explicit subject and leaves ambiguous multi-team facts unattributed", () => {
    const participants = ["Arsenal", "Chelsea"]
    expect(classifyVerifiedSportsFact("Chelsea lost 2:1 to Arsenal.", participants)).toMatchObject({
      subjectParticipant: "Chelsea",
      subjectState: "loss",
      disposition: "negative",
    })
    const chelseaResult = classifyVerifiedSportsFact("Chelsea lost 2:1 to Arsenal.", participants)
    expect(verifiedSportsFactSupportsClaim(
      chelseaResult!,
      "Chelsea's latest 2:1 defeat works against them and supports the Arsenal selection.",
      participants,
    )).toBe(true)
    expect(classifyVerifiedSportsFact("Arsenal has only 1 day of rest before the match.", participants)).toMatchObject({
      subjectParticipant: "Arsenal",
      disposition: "unknown",
    })

    const ambiguous = classifyVerifiedSportsFact(
      "Arsenal vs Chelsea: Palmer is unavailable.",
      participants,
    )
    expect(ambiguous).toMatchObject({ subjectParticipant: null })
    expect(classifyVerifiedSportsFact(
      "Messi is unavailable against Arsenal.",
      ["Arsenal", "Liverpool"],
    )).toMatchObject({ subjectParticipant: null })
    expect(classifyVerifiedSportsFact(
      "Arsenal defeated Chelsea 2:1 while Saka was unavailable.",
      participants,
    )).toMatchObject({
      claimTypes: ["result"],
      states: ["win"],
      concrete: true,
    })
    expect(classifyVerifiedSportsFact(
      "Arsenal has one day of rest while Messi is unavailable.",
      participants,
    )).toMatchObject({
      claimTypes: ["schedule"],
      concrete: false,
    })
    expect(classifyVerifiedSportsFact(
      "Messi is unavailable. Arsenal is preparing for the match.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Messi is unavailable; Arsenal has trained normally.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Messi is unavailable: Arsenal is ready for the match.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Messi is unavailable.Arsenal is ready for the match.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "New England Patriots: quarterback Drake Maye will not play in the preseason opener.",
      ["New England Patriots", "New York Giants"],
    )).toMatchObject({
      subjectParticipant: "New England Patriots",
      subjectState: "unavailable",
      disposition: "negative",
      concrete: true,
    })
    expect(classifyVerifiedSportsFact(
      "Liverpool faces a road trip. Arsenal is preparing normally.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Liverpool had 60% possession. Arsenal is preparing normally.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Liverpool reached the semifinal. Arsenal is preparing normally.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Arsenal lost 2:1 to Chelsea. Arsenal hosts the next match.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Arsenal won 2:1 against Chelsea. Arsenal faces a long road trip.",
      participants,
    )).toBeNull()
    expect(classifyVerifiedSportsFact(
      "Arsenal lost 2:1 to Chelsea and hosts the next match.",
      participants,
    )).toMatchObject({ concrete: false })
    expect(classifyVerifiedSportsFact(
      "Arsenal won 2:1 against Chelsea and faces a long road trip.",
      participants,
    )).toMatchObject({ concrete: false })
    expect(classifyVerifiedSportsFact(
      "Arsenal won three and lost two of its last five matches.",
      participants,
    )).toMatchObject({
      states: ["win", "loss"],
      subjectState: null,
      disposition: "unknown",
      concrete: true,
    })
    expect(classifyVerifiedSportsFact(
      "Arsenal were defeated 2:1 by Chelsea.",
      participants,
    )).toMatchObject({
      states: ["loss"],
      subjectState: "loss",
      disposition: "negative",
    })
    expect(classifyVerifiedSportsFact(
      "Arsenal was defeated 2:1 by Chelsea.",
      participants,
    )).toMatchObject({
      states: ["loss"],
      subjectState: "loss",
      disposition: "negative",
    })
  })

  it("accepts a safe Russian paraphrase without treating its opening word as an entity", () => {
    const participants = ["Индиана Фивер", "Лас-Вегас Эйсес"]
    const fact = classifyVerifiedSportsFact(
      "Индиана Фивер победила Чикаго Скай 89:77.",
      participants,
    )
    expect(fact).not.toBeNull()
    expect(verifiedSportsFactSupportsClaim(
      fact!,
      "Последняя победа Индиана Фивер 89:77 поддерживает текущую форму.",
      participants,
    )).toBe(true)
  })
})
