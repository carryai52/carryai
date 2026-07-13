"use client"

import { useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import { countries, type Country } from "@/lib/countries"
import { ChevronDown, Loader2, Phone, Search, Send, ShieldCheck } from "lucide-react"
import { useRouter } from "next/navigation"
import { buildTelegramLoginUrl } from "@/lib/telegram-login"
import { useI18n } from "@/lib/i18n"

const TELEGRAM_BOT_USERNAME = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ?? "aicarrybot"
const DEFAULT_TELEGRAM_BOT_URL = buildTelegramLoginUrl(TELEGRAM_BOT_USERNAME, null)

type Step = "phone" | "code"

export function PhoneAuthForm({ mode = "login" }: { mode?: "login" | "signup" }) {
  const { t, lang } = useI18n()
  const router = useRouter()
  const [step, setStep] = useState<Step>("phone")
  const [country, setCountry] = useState<Country>(countries[0])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [localNumber, setLocalNumber] = useState("")
  const [code, setCode] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [legalAccepted, setLegalAccepted] = useState(false)
  const [telegramBotUrl, setTelegramBotUrl] = useState(DEFAULT_TELEGRAM_BOT_URL)
  const codeInputRef = useRef<HTMLInputElement>(null)

  const fullPhone = `${country.dial}${localNumber.replace(/\D/g, "")}`

  const displayNames = useMemo(() => new Intl.DisplayNames([lang], { type: "region" }), [lang])

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return countries
    return countries.filter((c) => (displayNames.of(c.code) ?? c.name).toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.dial.includes(q))
  }, [displayNames, search])

  const requestCode = async () => {
    setError(null)
    if (!legalAccepted) return
    if (!/^\+[1-9]\d{6,14}$/.test(fullPhone)) {
      setError(t("phoneRequired"))
      return
    }
    setLoading(true)
    try {
      const { error: err } = await authClient.phoneNumber.sendOtp({ phoneNumber: fullPhone })
      if (err) {
        setError(err.message ?? t("codeRequestError"))
      } else {
        const linkResponse = await fetch("/api/telegram/login-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: fullPhone }),
        })
        if (linkResponse.ok) {
          const link = (await linkResponse.json()) as { startToken?: string }
          if (link.startToken) {
            setTelegramBotUrl(buildTelegramLoginUrl(TELEGRAM_BOT_USERNAME, link.startToken))
          }
        }
        setStep("code")
        requestAnimationFrame(() => codeInputRef.current?.focus())
      }
    } catch {
      setError(t("codeRequestError"))
    } finally {
      setLoading(false)
    }
  }

  const verifyCode = async () => {
    setError(null)
    if (code.trim().length < 4) {
      setError(t("enterTelegramCode"))
      return
    }
    setLoading(true)
    try {
      const { error: err } = await authClient.phoneNumber.verify({
        phoneNumber: fullPhone,
        code: code.trim(),
      })
      if (err) {
        setError(err.message === "Invalid OTP" ? t("invalidCode") : (err.message ?? t("codeVerifyError")))
      } else {
        await fetch("/api/telegram/confirm", { method: "POST" }).catch(() => null)
        router.push("/")
        router.refresh()
      }
    } catch {
      setError(t("codeVerifyError"))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-2xl">
      <div className="flex flex-col items-center gap-2 mb-8 text-center">
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary text-primary-foreground mb-2">
          <Phone className="w-5 h-5" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold text-foreground text-balance">
          {mode === "signup" ? t("signUpTitle") : t("signInTitle")}
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {step === "phone" ? t("phoneIntro") : t("codeIntro")}
        </p>
      </div>

      {step === "phone" && (
        <div className="flex flex-col gap-4">
          <div className="relative">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPickerOpen((o) => !o)}
                className="flex items-center gap-2 h-11 px-3 rounded-lg border border-border bg-secondary text-foreground text-sm shrink-0 hover:bg-accent transition-colors"
                aria-haspopup="listbox"
                aria-expanded={pickerOpen}
              >
                <span className={`fi fi-${country.code.toLowerCase()} rounded-sm`} aria-hidden="true" />
                <span className="font-medium">{country.dial}</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              </button>
              <input
                type="tel"
                inputMode="numeric"
                value={localNumber}
                onChange={(e) => setLocalNumber(e.target.value.replace(/[^\d\s-]/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) requestCode()
                }}
                placeholder="999 123-45-67"
                className="flex-1 h-11 px-3 rounded-lg border border-border bg-secondary text-foreground text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                aria-label={t("phoneLabel")}
              />
            </div>

            {pickerOpen && (
              <div className="absolute z-30 top-full left-0 mt-2 w-full rounded-xl border border-border bg-popover shadow-xl overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
                  <Search className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <input
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t("countrySearch")}
                    className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                    aria-label={t("countrySearchLabel")}
                  />
                </div>
                <ul role="listbox" className="country-scrollbar max-h-64 overflow-y-auto">
                  {filteredCountries.map((c) => (
                    <li key={`${c.code}-${c.dial}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={c.code === country.code}
                        onClick={() => {
                          setCountry(c)
                          setPickerOpen(false)
                          setSearch("")
                        }}
                        className="flex items-center gap-3 w-full px-3 py-2 text-sm text-foreground hover:bg-accent transition-colors text-left"
                      >
                        <span className={`fi fi-${c.code.toLowerCase()} rounded-sm`} aria-hidden="true" />
                        <span className="flex-1 truncate">{displayNames.of(c.code) ?? c.name}</span>
                        <span className="text-muted-foreground">{c.dial}</span>
                      </button>
                    </li>
                  ))}
                  {filteredCountries.length === 0 && (
                    <li className="px-3 py-4 text-sm text-muted-foreground text-center">{t("countryEmpty")}</li>
                  )}
                </ul>
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-secondary/60 p-3 text-xs leading-5 text-muted-foreground"><span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-border bg-background"><input type="checkbox" checked={legalAccepted} onChange={(event) => setLegalAccepted(event.target.checked)} className="peer absolute inset-0 cursor-pointer opacity-0" />{legalAccepted && <ShieldCheck className="h-3.5 w-3.5 text-foreground" />}</span><span>{t("welcomeLegalPrefix")} <a className="underline underline-offset-2 hover:text-foreground" href="/terms" target="_blank">{t("termsOfService")}</a> {t("welcomeLegalAnd")} <a className="underline underline-offset-2 hover:text-foreground" href="/privacy" target="_blank">{t("privacyPolicy")}</a>.</span></label>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <Button onClick={requestCode} disabled={loading || !legalAccepted} className="btn-3d btn-glow h-11 w-full">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : t("getCode")}
          </Button>

          <div className="rounded-lg bg-secondary/60 border border-border p-3 text-xs text-muted-foreground leading-relaxed">
            {t("codeTelegramHint")} {" "}
            <a
              href={telegramBotUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground font-medium underline underline-offset-2"
            >
              @{TELEGRAM_BOT_USERNAME}
            </a>
          </div>
        </div>
      )}

      {step === "code" && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {t("codeSent")} <span className="text-foreground font-medium">{fullPhone}</span>
            </span>
          </div>

          <input
            ref={codeInputRef}
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) verifyCode()
            }}
            placeholder="123456"
            className="h-12 w-full text-center text-2xl tracking-[0.5em] rounded-lg border border-border bg-secondary text-foreground placeholder:text-muted-foreground placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-ring"
            aria-label={t("codeLabel")}
          />

          {error && <p className="text-sm text-destructive">{error}</p>}

          <Button onClick={verifyCode} disabled={loading} className="btn-3d btn-glow h-11 w-full">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : t("login")}
          </Button>

          <Button asChild variant="outline" className="h-11 w-full">
            <a href={telegramBotUrl} target="_blank" rel="noopener noreferrer">
              <Send className="w-4 h-4" aria-hidden="true" />
              {t("openTelegram")}
            </a>
          </Button>

          <div className="rounded-lg bg-secondary/60 border border-border p-3 text-xs text-muted-foreground leading-relaxed">
            {t("noCodeHint")} {" "}
            <a
              href={telegramBotUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground font-medium underline underline-offset-2"
            >
              @{TELEGRAM_BOT_USERNAME}
            </a>
          </div>

          <button
            type="button"
            onClick={() => {
              setStep("phone")
              setCode("")
              setError(null)
              setTelegramBotUrl(DEFAULT_TELEGRAM_BOT_URL)
            }}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            {t("changePhone")}
          </button>
        </div>
      )}
    </div>
  )
}
