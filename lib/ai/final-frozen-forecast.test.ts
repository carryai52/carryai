import { describe, expect, it, vi } from "vitest"
import {
  buildFrozenForecastPresentation,
  finalFrozenForecastGeneration,
  frozenReasoningPolicyFor,
  isValidFrozenForecastRender,
  renderFrozenForecastFallback,
} from "./final-frozen-forecast"

const input = {
  locale: "ru",
  mode: "medium" as const,
  exactEvent: {
    eventId: "wnba-fever-aces",
    sport: "basketball",
    sportKey: "basketball_wnba",
    home: "Indiana Fever",
    away: "Las Vegas Aces",
    startTime: "2031-08-19T12:00:00Z",
    isUpcoming: true,
  },
  forecast: {
    eventId: "wnba-fever-aces",
    home: "Indiana Fever",
    away: "Las Vegas Aces",
    formulaVersion: "AiCarry Statistical Rating Model v2" as const,
    marketUsed: false as const,
    probabilities: { "Indiana Fever": 61, "Las Vegas Aces": 39 },
    coverage: 0.4,
    features: {
      model: "elo-rating" as const,
      historyMatchCount: 12,
      homeRating: 1535,
      awayRating: 1490,
      sources: [],
    },
  },
}

describe("final frozen forecast generation", () => {
  it("uses distinct reasoning policies for medium and full analysis", () => {
    expect(frozenReasoningPolicyFor("instant")).toMatchObject({ maxReasoningBlocks: 1, targetWords: [40, 80], trustedFactLimit: 2 })
    expect(frozenReasoningPolicyFor("medium")).toMatchObject({ maxReasoningBlocks: 3, targetWords: [100, 180], trustedFactLimit: 3 })
    expect(frozenReasoningPolicyFor("high")).toMatchObject({ maxReasoningBlocks: 5, targetWords: [180, 300], trustedFactLimit: 5 })
    expect(frozenReasoningPolicyFor("full")).toMatchObject({ maxReasoningBlocks: 8, targetWords: [300, 550], trustedFactLimit: 10 })
  })

  it("renders immutable server probabilities when DeepSeek times out", async () => {
    const generateReasoning = vi.fn(async () => {
      throw new DOMException("generation timed out", "AbortError")
    })

    const result = await finalFrozenForecastGeneration({
      ...input,
      verifiedFacts: ["В подтверждённой истории Indiana Fever: Indiana Fever — Chicago Sky 91:84"],
    }, { generateReasoning })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.generationTimedOut).toBe(true)
    expect(result.answer).toContain("Я считаю, что победит Indiana Fever.")
    expect(result.answer).toContain("**Indiana Fever 61% — Las Vegas Aces 39%**")
    expect(result.answer).toContain("базовой силы")
    expect(result.answer).not.toMatch(/рейтинг|завершённых матчей|подтверждённой истории/iu)
  })

  it("passes no sports tools to final frozen generation", async () => {
    const generateReasoning = vi.fn(async (request: { system: string; prompt: string }) => {
      expect(request).not.toHaveProperty("tools")
      return "• MODEL: Базовая сила Indiana Fever даёт им преимущество, поэтому я выбираю их в этой паре."
    })

    const result = await finalFrozenForecastGeneration(input, { generateReasoning })

    expect(generateReasoning).toHaveBeenCalledOnce()
    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("Базовая сила Indiana Fever")
    expect(result.answer).not.toMatch(/рейтинг|1535|1490/iu)
  })

  it("keeps the server verdict and percentages immutable when wording is unsafe", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => "• Las Vegas Aces 99% по данным API.",
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).toContain("**Indiana Fever 61% — Las Vegas Aces 39%**")
    expect(result.answer).not.toContain("99%")
    expect(isValidFrozenForecastRender(input, result.answer)).toBe(true)
  })

  it("gives full analysis model diagnostics and permits more than two causal reasoning blocks", async () => {
    const generateReasoning = vi.fn(async (request: { system: string; prompt: string }) => {
      expect(request.system).toContain("MODEL REASONS")
      expect(request.system).toContain("CONTEXTUAL EVIDENCE")
      expect(request.prompt).toContain("USER-FACING PRESENTATION SIGNALS")
      expect(request.prompt).not.toContain("historyMatchCount")
      expect(request.prompt).not.toContain("homeRating")
      expect(request.prompt).not.toContain("awayRating")
      expect(request.prompt).not.toContain("formulaVersion")
      return [
        "Почему такой процент",
        "• MODEL: Базовая сила Indiana Fever даёт им преимущество, поэтому я выбираю их в этой паре.",
        "Форма",
        "• MODEL: Домашние условия Indiana Fever дают дополнительный плюс, поэтому они усиливают мой выбор.",
        "Состав и доступность",
        "• CONTEXT: Подтверждённая доступность основы важна для ротации, поэтому она помогает сохранить привычные роли к матчу.",
        "Сопоставление стилей",
        "• CONTEXT: Домашняя площадка помогает Indiana Fever реализовать привычный темп, поэтому этот сценарий поддерживает мой выбор.",
      ].join("\n\n")
    })

    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "full",
      verifiedFacts: [
        "Подтверждённая доступность основы Indiana Fever сохраняет привычную ротацию.",
        "Indiana Fever провели последний матч дома.",
        "Las Vegas Aces сыграли выездной матч накануне.",
      ],
    }, { generateReasoning })

    expect(result.answer).toContain("Почему такой процент")
    expect(result.answer).toContain("Форма")
    expect(result.answer).toContain("Состав и доступность")
    expect(result.answer).toContain("Сопоставление стилей")
    expect(result.answer).toContain("Базовая сила Indiana Fever")
    expect(result.answer).toContain("Домашняя площадка")
    const reasoningBlocks = result.answer.split("\n\n").filter((block) => (
      !block.startsWith("Я считаю") &&
      !block.startsWith("Я оцениваю") &&
      !block.startsWith("###")
    ))
    expect(reasoningBlocks.length).toBeGreaterThan(2)
  })

  it("keeps more than two trusted facts in a full contextual dossier", async () => {
    const generateReasoning = vi.fn(async (request: { prompt: string }) => {
      expect(request.prompt).toContain("Факт один")
      expect(request.prompt).toContain("Факт четыре")
      return "• MODEL: Разница рейтингов важна, потому что она поддерживает перевес Indiana Fever."
    })

    await finalFrozenForecastGeneration({
      ...input,
      mode: "full",
      researchDossier: ["Факт один", "Факт два", "Факт три", "Факт четыре"].join("\n"),
    }, { generateReasoning })

    expect(generateReasoning).toHaveBeenCalledOnce()
  })

  it("rejects a bare external fact and a news claim falsely presented as a mathematical cause", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, mode: "full" }, {
      generateReasoning: async () => [
        "• CONTEXT: Patriots проиграли Seattle 13:29.",
        "• CONTEXT: Новость о травме защитника сформировала мой модельный прогноз.",
        "• MODEL: Новость о травме защитника поддерживает мой прогноз, потому что она важна для команды.",
      ].join("\n"),
    })

    expect(result.answer).not.toContain("Patriots проиграли Seattle 13:29")
    expect(result.answer).not.toContain("сформировала мой модельный прогноз")
    expect(result.answer).not.toContain("Новость о травме защитника поддерживает")
    expect(result.answer).toContain("**Indiana Fever 61% — Las Vegas Aces 39%**")
  })

  it("never lets a successful LLM response expose raw diagnostics or present context as the calculation", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en", mode: "full" }, {
      generateReasoning: async () => [
        "MODEL: Across 12 completed matches, base strength 1535 versus 1490 creates an edge for Indiana Fever, so I pick them.",
        "MODEL: Recent form drives the calculation, and Indiana Fever's base strength supports my pick.",
        "CONTEXT: Recent form creates the edge for Indiana Fever, so I pick them.",
      ].join("\n"),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).not.toMatch(/completed matches|1535|1490|drives the calculation|recent form creates the edge|historymatchcount|elo-rating/iu)
    expect(result.answer).toContain("**Indiana Fever 61% — Las Vegas Aces 39%**")
  })

  it("does not let LLM reasoning replace the server-owned winner", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en", mode: "medium" }, {
      generateReasoning: async () => "MODEL: Las Vegas Aces will win because base strength gives them the decisive advantage in this game.",
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).toContain("I think Indiana Fever will win.")
    expect(result.answer).not.toContain("Las Vegas Aces will win")
  })

  it("keeps a mode-aware contextual section in the full server renderer after a model timeout", async () => {
    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "full",
      verifiedFacts: [
        "В подтверждённой истории Indiana Fever: 2031-08-12 — дома против Chicago Sky, 91:84.",
        "В подтверждённой истории Las Vegas Aces: 2031-08-11 — в гостях у Phoenix Mercury, 86:88.",
        "Подтверждённая доступность основы Indiana Fever сохраняет привычную ротацию.",
      ],
    }, {
      generateReasoning: async () => { throw new DOMException("generation timed out", "AbortError") },
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).toContain("### Почему такой процент")
    expect(result.answer).toContain("### Форма")
    expect(result.answer).toContain("Последние доступные результаты")
    expect(result.answer).toContain("### Состав и доступность")
    expect(result.answer).not.toMatch(/2031-08-12|2031-08-11|подтверждённой истории/iu)
  })

  it("turns raw generic diagnostics into semantic presentation signals", () => {
    expect(buildFrozenForecastPresentation(input)).toMatchObject({
      edgeStrength: "strong",
      ratingGap: "small",
      homeEffect: "small",
      dataDepth: "normal",
    })
  })

  it("keeps instant fallback concise and never exposes history or raw Elo", () => {
    const answer = renderFrozenForecastFallback({
      ...input,
      mode: "instant",
      verifiedFacts: ["В подтверждённой истории Indiana Fever: 2031-08-12 — дома против Chicago Sky, 91:84."],
    })

    expect(answer).toContain("Я считаю, что победит Indiana Fever.")
    expect(answer).not.toMatch(/\b1535\b|\b1490\b|Elo|рейтинг/iu)
    expect(answer).not.toMatch(/завершённых матчей|истории/iu)
    expect(answer.split("\n\n")).toHaveLength(3)
  })

  it("synthesizes full fallback form without technical context boilerplate", () => {
    const answer = renderFrozenForecastFallback({
      ...input,
      mode: "full",
      verifiedFacts: [
        "В подтверждённой истории Indiana Fever: 2031-08-12 — дома против Chicago Sky, 91:84.",
        "В подтверждённой истории Las Vegas Aces: 2031-08-11 — в гостях у Phoenix Mercury, 86:88.",
      ],
    })

    expect(answer).toContain("### Форма")
    expect(answer).toContain("Последние доступные результаты")
    expect(answer).not.toContain("Я учитываю этот факт как актуальный контекст")
    expect(answer).not.toMatch(/подтверждённой истории|не изменяя рассчитанные шансы/iu)
  })

  it("does not turn a shallow set of results into a reliable form run", () => {
    const answer = renderFrozenForecastFallback({
      ...input,
      mode: "full",
      forecast: {
        ...input.forecast,
        features: { ...input.forecast.features, historyMatchCount: 2 },
      },
      verifiedFacts: [
        "Indiana Fever: 2031-08-12 — дома против Chicago Sky, 91:84.",
        "Las Vegas Aces: 2031-08-11 — в гостях у Phoenix Mercury, 86:88.",
      ],
    })

    expect(answer).toContain("### Форма")
    expect(answer).toContain("не формируют убедительной тенденции")
    expect(answer).not.toMatch(/более благоприятным игровым импульсом|положительным импульсом|серия результатов/iu)
  })

  it("does not present low data depth as a reliable run and keeps LLM wording in the same user-facing style", async () => {
    const lowDepthInput = {
      ...input,
      mode: "medium" as const,
      forecast: {
        ...input.forecast,
        features: { ...input.forecast.features, historyMatchCount: 2 },
      },
    }
    const fallback = renderFrozenForecastFallback(lowDepthInput)
    const generated = await finalFrozenForecastGeneration(lowDepthInput, {
      generateReasoning: async () => "MODEL: Базовая сила Indiana Fever даёт им преимущество, поэтому я выбираю их в этой паре.",
    })

    for (const answer of [fallback, generated.answer]) {
      expect(answer).not.toMatch(/серию результатов|завершённых матчей|рейтинг/iu)
      expect(answer).toMatch(/базов/iu)
    }
  })

  it("continues from a timed-out DeepSeek attempt to Gemini without using the renderer", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en" }, {
      providers: [
        {
          provider: "deepseek",
          generateReasoning: async () => { throw new DOMException("timed out", "AbortError") },
        },
        {
          provider: "gemini",
          generateReasoning: async () => "MODEL: Indiana Fever's base strength gives them an advantage in this game, so it supports my pick.",
        },
      ],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("gemini")
    expect(result.providerAttempts).toHaveLength(2)
    expect(result.providerAttempts[0]).toMatchObject({ provider: "deepseek", generationSuccess: false })
    expect(result.answer).toContain("Indiana Fever's base strength")
  })

  it("normalizes a safe model sentence that omits the internal provenance prefix", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en" }, {
      providers: [{
        provider: "deepseek",
        generateReasoning: async () => "Indiana Fever's base strength gives them an advantage in this game, so it supports my pick.",
      }],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.providerAttempts[0]).toMatchObject({ acceptedBlocks: 1, rejectedBlocks: 0 })
    expect(result.answer).toContain("Indiana Fever's base strength")
  })

  it("keeps the four safe FULL paragraphs when one generated paragraph is unsafe", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en", mode: "full" }, {
      providers: [{
        provider: "deepseek",
        generateReasoning: async () => [
          "MODEL: Indiana Fever's base strength gives them an advantage in this game, so it supports my pick.",
          "MODEL: Home conditions give Indiana Fever a small lift, which helps them sustain that advantage.",
          "MODEL: The edge remains meaningful because the overall gap favors Indiana Fever, so I keep them ahead.",
          "MODEL: Indiana Fever's base strength remains the clearest signal, which supports my pick.",
          "MODEL: Las Vegas Aces have a 99% chance according to bookmaker odds.",
        ].join("\n"),
      }],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.providerAttempts[0]).toMatchObject({ acceptedBlocks: 4, rejectedBlocks: 1 })
    expect(result.answer).toContain("Home conditions give Indiana Fever")
    expect(result.answer).not.toContain("99%")
  })

  it("continues to Groq after DeepSeek and Gemini fail", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en" }, {
      providers: [
        { provider: "deepseek", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "gemini", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "groq", generateReasoning: async () => "MODEL: Indiana Fever's base strength gives them an advantage in this game, so it supports my pick." },
      ],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("groq")
    expect(result.providerAttempts).toHaveLength(3)
  })

  it("uses the deterministic renderer only after every provider fails", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "en" }, {
      providers: [
        { provider: "deepseek", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "gemini", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "groq", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "openrouter", generateReasoning: async () => { throw new Error("provider unavailable") } },
      ],
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.fallbackReason).toBe("all_providers_failed")
    expect(result.providerAttempts).toHaveLength(4)
  })
})
