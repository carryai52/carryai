import { describe, expect, it } from "vitest"
import { detectSportsAnalysisIntent, inspectSportsAnalysisAnswer } from "./sports-response"

describe("sports analysis response contract", () => {
  it("recognizes a broad same-day betting request even without a named team or sport", () => {
    expect(detectSportsAnalysisIntent("Подскажи самую выгодную ставку на сегодня")).toMatchObject({
      isSportsQuery: true,
      isSportsAnalysis: true,
      forceDailyFootballSlate: true,
      contract: {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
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
    const answer = `Ceara — Athletic Club: **Ceara 50% — ничья 29% — Athletic Club 21%**. Рыночная оценка без маржи служит базой, а преимущество хозяев поддерживает их текущая форма; подтверждённых составов пока нет, поэтому корректировка небольшая. Главный риск — низкая результативность, и это не гарантия: коэффициенты могут измениться.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
      }),
    ).toEqual([])
  })

  it("accepts valid Spanish analysis without forcing an English repair", () => {
    const answer = `Ceará — Athletic Club: **Ceará 50% — empate 29% — Athletic Club 21%**. El mercado sin margen sirve como base, y la forma reciente de los locales sostiene una ventaja moderada. Debido a que la alineación aún no está confirmada, el ajuste es pequeño. El principal riesgo es un partido cerrado: no es una garantía y las cuotas pueden cambiar.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
      }),
    ).toEqual([])
  })

  it("accepts valid German analysis without forcing an English repair", () => {
    const answer = `Ceará — Athletic Club: **Ceará 50% — Unentschieden 29% — Athletic Club 21%**. Der Markt ohne Marge ist die neutrale Basis, während die aktuelle Form der Gastgeber einen kleinen Vorteil stützt. Aufgrund der noch unbestätigten Aufstellung bleibt die Anpassung gering. Das größte Risiko ist ein torarmes Spiel; es gibt keine Garantie und die Quoten können sich ändern.`

    expect(
      inspectSportsAnalysisAnswer(answer, {
        requiresProbabilities: true,
        requiresReasoning: true,
        requiresUncertainty: true,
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
})
