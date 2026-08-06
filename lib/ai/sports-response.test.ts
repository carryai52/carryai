import { describe, expect, it } from "vitest"
import { createSportsAnalysisContract, detectSportsAnalysisIntent, inspectSportsAnalysisAnswer } from "./sports-response"
import { createSportsToolEvidence } from "./sports-tool-policy"

describe("sports analysis response contract", () => {
  it("recognizes a broad same-day betting request even without a named team or sport", () => {
    expect(detectSportsAnalysisIntent("Подскажи самую выгодную ставку на сегодня")).toMatchObject({
      isSportsQuery: true,
      isSportsAnalysis: true,
      forceDailyFootballSlate: true,
      contract: {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: false,
      },
    })
  })

  it("does not force prediction fields onto factual match and schedule questions", () => {
    expect(detectSportsAnalysisIntent("Когда следующий матч Реала?")).toMatchObject({
      isSportsQuery: true,
      isSportsAnalysis: false,
      contract: {
        requiresProbabilities: false,
        requiresReasoning: false,
        requiresUncertainty: false,
      },
    })
    expect(detectSportsAnalysisIntent("Какой сейчас счёт матча?")).toMatchObject({
      isSportsQuery: true,
      isSportsAnalysis: false,
      contract: { requiresProbabilities: false },
    })
  })

  it("still forces the daily slate for a factual date-wide football schedule", () => {
    expect(detectSportsAnalysisIntent("Какие футбольные матчи сегодня?")).toMatchObject({
      isSportsQuery: true,
      isSportsAnalysis: false,
      forceDailyFootballSlate: true,
    })
  })

  it("rejects an odds dump with no probabilities, reasoning or uncertainty", () => {
    const answer = `Hangzhou Greentown — Qingdao Jonoon. Победа хозяев: 1.47, ничья: 5.09, победа гостей: 6.38.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
      }),
    ).toEqual(expect.arrayContaining(["probabilities", "reasoning", "uncertainty"]))
  })

  it("rejects a no-matches claim when tool evidence contains upcoming fixtures", () => {
    expect(
      inspectSportsAnalysisAnswer(
        "Сегодня нет запланированных футбольных матчей, по которым я мог бы дать рекомендации.",
        { requiresProbabilities: false, requiresReasoning: false, requiresUncertainty: false },
        [{ totalFixtures: 12, upcomingFixtures: 7, matches: [{ isUpcoming: true }] }],
      ),
    ).toContain("available-matches")
  })

  it("rejects a no-matches claim when fallback coverage cannot confirm absence", () => {
    expect(
      inspectSportsAnalysisAnswer(
        "Сегодня нет запланированных футбольных матчей.",
        { requiresProbabilities: false, requiresReasoning: false, requiresUncertainty: false },
        [{ totalFixtures: 0, fallback: { used: true, absenceConfirmed: false } }],
      ),
    ).toContain("available-matches")
  })

  it("accepts a reasoned, calibrated three-way football estimate", () => {
    const answer = `Ceara — Athletic Club: **Ceara 50% — ничья 29% — Athletic Club 21%**. Рыночная оценка без маржи служит базой, а преимущество хозяев поддерживает их текущая форма; подтверждённых составов пока нет, поэтому корректировка небольшая. Что решит исход — эффективность в атаке; это не гарантия: коэффициенты могут измениться.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
        requiresIndependentModel: false,
      }),
    ).toEqual([])
  })

  it("accepts valid Spanish analysis without forcing an English repair", () => {
    const answer = `Ceará — Athletic Club: **Ceará 50% — empate 29% — Athletic Club 21%**. El mercado sin margen sirve como base, y la forma reciente de los locales sostiene una ventaja moderada. Debido a que la alineación aún no está confirmada, el ajuste es pequeño. Lo que decide el resultado es el ritmo del partido: no es una garantía y las cuotas pueden cambiar.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
        requiresIndependentModel: false,
      }),
    ).toEqual([])
  })

  it("accepts valid German analysis without forcing an English repair", () => {
    const answer = `Ceará — Athletic Club: **Ceará 50% — Unentschieden 29% — Athletic Club 21%**. Der Markt ohne Marge ist die neutrale Basis, während die aktuelle Form der Gastgeber einen kleinen Vorteil stützt. Aufgrund der noch unbestätigten Aufstellung bleibt die Anpassung gering. Entscheidend ist das Tempo im letzten Drittel; es gibt keine Garantie und die Quoten können sich ändern.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
        requiresIndependentModel: false,
      }),
    ).toEqual([])
  })

  it("recognizes multilingual false no-match claims against populated evidence", () => {
    const evidence = [{ upcomingFixtures: 3 }]
    const contract = { requiresProbabilities: false, requiresReasoning: false, requiresUncertainty: false }
    expect(inspectSportsAnalysisAnswer("No hay partidos programados hoy.", contract, evidence)).toContain(
      "available-matches",
    )
    expect(inspectSportsAnalysisAnswer("Heute gibt es keine Spiele.", contract, evidence)).toContain(
      "available-matches",
    )
    expect(inspectSportsAnalysisAnswer("Bugün planlanmış maç yok.", contract, evidence)).toContain(
      "available-matches",
    )
  })

  it("rejects bookmaker-derived percentages even when they sum to 100 and include caveats", () => {
    const answer = "According to bookmakers and market consensus, France gets 40%, Draw 30%, Spain 30%. The market is the baseline for this estimate, while current form does not change the line. The main risk is uncertainty around the lineup; this is not guaranteed and odds can change."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), [])).toEqual(
      expect.arrayContaining(["independent-model", "market-derived-probabilities", "model-attribution"]),
    )
  })

  it("accepts probabilities explicitly attributed to the independent AiCarry formula", () => {
    const evidence = [
      createSportsToolEvidence("searchUpcomingEvents", {
        events: [{
          id: "match-fr-es",
          home: "France",
          away: "Spain",
          status: "scheduled",
          startTime: "2099-07-20T18:00:00Z",
          isUpcoming: true,
        }],
      }),
      createSportsToolEvidence("calculateAiCarryForecast", {
        eventId: "match-fr-es",
        home: "France",
        away: "Spain",
        formulaVersion: "AiCarry Independent Model v1",
        marketUsed: false,
        probabilities: { France: 44, Draw: 28, Spain: 28 },
      }),
    ]
    const answer = "My own AiCarry model estimate is France 44%, Draw 28%, Spain 28%. Recent form and opponent-adjusted strength give France a small edge, while the still-unconfirmed lineup limits how strongly availability can move the forecast. The likely score is 1:0 or 1:1. What decides the outcome is late squad news, so the result is not guaranteed."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), evidence)).toEqual([])
  })

  it("accepts first-person Carry ownership without the phrase 'По моей модели'", () => {
    const evidence = [
      createSportsToolEvidence("searchUpcomingEvents", {
        events: [{
          id: "match-fr-es-first-person",
          home: "France",
          away: "Spain",
          status: "scheduled",
          startTime: "2099-07-20T18:00:00Z",
          isUpcoming: true,
        }],
      }),
      createSportsToolEvidence("calculateAiCarryForecast", {
        eventId: "match-fr-es-first-person",
        home: "France",
        away: "Spain",
        formulaVersion: "AiCarry Independent Model v1",
        marketUsed: false,
        probabilities: { France: 62, Draw: 20, Spain: 18 },
      }),
    ]
    const answer = "Я считаю, что победит France. Я оцениваю шансы так: France 62%, Draw 20%, Spain 18%. Я выбираю France из-за формы и состава. Я предсказываю счёт 2:0. Что решит исход — поздняя новость о составе, это не гарантия."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), evidence)).toEqual([])
  })

  it("rejects source narration and generic risk boilerplate", () => {
    const answer = "I think France will win. I rate it: France 62%, Draw 20%, Spain 18%. Recent form and confirmed availability support France. I checked fresh publications for this match; the links are attached below. Key risk: late team news. I predict 2:0."

    expect(inspectSportsAnalysisAnswer(answer, {
      requiresProbabilities: true,
      requiresReasoning: true,
      requiresUncertainty: true,
      requiresIndependentModel: false,
    })).toContain("boilerplate")
  })

  it("rejects the impersonal Russian model label", () => {
    expect(
      inspectSportsAnalysisAnswer(
        "По моей модели: France 62%, Draw 20%, Spain 18%. Я выбираю France из-за формы и состава. Что решит исход — поздняя новость о составе, это не гарантия.",
        createSportsAnalysisContract(true),
      ),
    ).toContain("model-attribution")
  })

  it("rejects percentages that do not match the deterministic formula result", () => {
    const evidence = [
      createSportsToolEvidence("searchUpcomingEvents", {
        events: [{
          id: "match-fr-es",
          home: "France",
          away: "Spain",
          status: "scheduled",
          startTime: "2099-07-20T18:00:00Z",
          isUpcoming: true,
        }],
      }),
      createSportsToolEvidence("calculateAiCarryForecast", {
        eventId: "match-fr-es",
        home: "France",
        away: "Spain",
        formulaVersion: "AiCarry Independent Model v1",
        marketUsed: false,
        probabilities: { France: 44, Draw: 28, Spain: 28 },
      }),
    ]
    const answer = "My own AiCarry model estimate is France 40%, Draw 30%, Spain 30%. Recent form and lineup availability give France a small edge, but uncertainty remains because team news can change. The likely score is 1:1. The main risk is late injury news, so this result is not guaranteed."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), evidence)).toContain("probability-mismatch")
  })

  it("rejects percentages attached to the wrong outcome labels even when the multiset is unchanged", () => {
    const evidence = [
      createSportsToolEvidence("searchUpcomingEvents", {
        events: [{
          id: "match-fr-es",
          home: "France",
          away: "Spain",
          status: "scheduled",
          startTime: "2099-07-20T18:00:00Z",
          isUpcoming: true,
        }],
      }),
      createSportsToolEvidence("calculateAiCarryForecast", {
        eventId: "match-fr-es",
        home: "France",
        away: "Spain",
        formulaVersion: "AiCarry Independent Model v1",
        marketUsed: false,
        probabilities: { France: 44, Draw: 28, Spain: 28 },
      }),
    ]
    const answer = "My own AiCarry model estimate is France 28%, Draw 44%, Spain 28%. Recent form and opponent-adjusted strength give France a small edge, while lineup availability remains uncertain. The likely score is 1:1. The main risk is late injury news, so this result is not guaranteed."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), evidence)).toContain("probability-mismatch")
  })

  it("rejects a formula result that is not tied to a resolved non-market event", () => {
    const evidence = [{
      eventId: "invented-event",
      home: "France",
      away: "Spain",
      formulaVersion: "AiCarry Independent Model v1",
      marketUsed: false,
      probabilities: { France: 44, Draw: 28, Spain: 28 },
    }]
    const answer = "My own AiCarry model estimate is France 44%, Draw 28%, Spain 28%. Recent form and opponent-adjusted strength give France an edge, while lineup availability remains uncertain. The likely score is 1:0. The main risk is late team news, so this result is not guaranteed."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), evidence)).toContain("forecast-evidence")
  })

  it.each([
    ["a finished fixture", createSportsToolEvidence("searchUpcomingEvents", {
      events: [{
        id: "ineligible-event",
        home: "France",
        away: "Spain",
        status: "finished",
        startTime: "2099-07-20T18:00:00Z",
        isUpcoming: false,
      }],
    })],
    ["a recent result", createSportsToolEvidence("searchFootballMatches", {
      recentResults: [{
        id: "ineligible-event",
        home: "France",
        away: "Spain",
        status: "FT",
        startTime: "2026-07-10T18:00:00Z",
        isUpcoming: false,
      }],
    })],
    ["raw web research", { webResearch: "ineligible-event is described as a future fixture" }],
  ])("rejects forecast authorization from %s", (_label, resolverEvidence) => {
    const evidence = [
      resolverEvidence,
      createSportsToolEvidence("calculateAiCarryForecast", {
        eventId: "ineligible-event",
        home: "France",
        away: "Spain",
        formulaVersion: "AiCarry Independent Model v1",
        marketUsed: false,
        probabilities: { France: 44, Draw: 28, Spain: 28 },
      }),
    ]
    const answer = "My own AiCarry model estimate is France 44%, Draw 28%, Spain 28%. Recent form and opponent-adjusted strength give France a small edge, while lineup availability remains uncertain. The likely score is 1:0. The main risk is late team news, so this result is not guaranteed."

    expect(inspectSportsAnalysisAnswer(answer, createSportsAnalysisContract(true), evidence)).toContain("forecast-evidence")
  })
})
