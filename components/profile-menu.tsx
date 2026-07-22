"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { ArrowLeft, User, Settings, CreditCard, X, MessageSquare, Check, Loader2, Phone, Shield, LifeBuoy, ChevronRight, FileText, Mail, LogIn, UserPlus, Camera, Trash2, Clock3, Languages, SunMoon, Coins, Gift } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useI18n, type Lang, type Theme } from "@/lib/i18n"
import { formatTimeZoneLabel, LANGUAGE_OPTIONS, readTimeZonePreference, saveTimeZonePreference, TIME_ZONE_OPTIONS, TIME_ZONE_PREFERENCE_EVENT } from "@/lib/preferences"
import { formatCatalogPrice } from "@/lib/billing/pricing"
import { useRegionalCurrency } from "@/lib/billing/use-regional-currency"
import { PaymentDialog, type PurchaseItem } from "@/components/payment-dialog"
import { SupportLink } from "@/components/support-link"
import { ReferralContent } from "@/components/referral-content"
import { canPurchasePlan, formatPlanTokenAllowance, PLAN_CATALOG, TOKEN_PACKS, type CatalogProductId } from "@/lib/billing/catalog"

type ModalType = "settings" | "pricing" | "profile" | "referral" | null

const MAX_AVATAR_SOURCE_BYTES = 5 * 1024 * 1024
const AVATAR_SIZE = 256
const TIME_ZONE_COPY: Record<Lang, { label: string; auto: string }> = {
  ru: { label: "Часовой пояс", auto: "Автоматически" },
  en: { label: "Time zone", auto: "Automatic" },
  es: { label: "Zona horaria", auto: "Automático" },
  de: { label: "Zeitzone", auto: "Automatisch" },
  fr: { label: "Fuseau horaire", auto: "Automatique" },
  pt: { label: "Fuso horário", auto: "Automático" },
  tr: { label: "Saat dilimi", auto: "Otomatik" },
}

async function resizeAvatar(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > MAX_AVATAR_SOURCE_BYTES) {
    throw new Error("invalid_avatar")
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const source = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new window.Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error("invalid_avatar"))
      image.src = objectUrl
    })
    if (!source.naturalWidth || !source.naturalHeight || source.naturalWidth > 8192 || source.naturalHeight > 8192) {
      throw new Error("invalid_avatar")
    }

    const canvas = document.createElement("canvas")
    canvas.width = AVATAR_SIZE
    canvas.height = AVATAR_SIZE
    const context = canvas.getContext("2d")
    if (!context) throw new Error("avatar_processing_failed")
    const sourceSize = Math.min(source.naturalWidth, source.naturalHeight)
    const sourceX = (source.naturalWidth - sourceSize) / 2
    const sourceY = (source.naturalHeight - sourceSize) / 2
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
    context.drawImage(source, sourceX, sourceY, sourceSize, sourceSize, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
    return canvas.toDataURL("image/jpeg", 0.86)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export interface ProfileData {
  displayName: string
  image: string | null
  username: string | null
  phone: string | null
  plan: string
  tokens: number
  isAdmin: boolean
  chats: Array<{ id: number; title: string }>
}

export function ProfileMenu({ profile, countryCode }: { profile: ProfileData; countryCode?: string | null }) {
  const { t, lang, setLang, theme, setTheme } = useI18n()
  const [menuOpen, setMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [modal, setModal] = useState<ModalType>(null)
  const [purchase, setPurchase] = useState<PurchaseItem | null>(null)
  const [profileOverride, setProfileOverride] = useState<Pick<ProfileData, "displayName" | "image"> | null>(null)
  const currentProfile = { ...profile, ...profileOverride }

  const openModal = (type: ModalType) => {
    setModal(type)
    setMenuOpen(false)
  }

  return (
    <>
      <div className="fixed bottom-4 left-4 z-40">
        {menuOpen && (
          <div className="absolute bottom-14 left-0 min-w-[220px] rounded-xl border border-border bg-popover p-2 shadow-2xl animate-in fade-in zoom-in-95">
            <button
              className="dropdown-item flex items-center gap-3"
              onClick={() => openModal("profile")}
            >
              <User className="w-4 h-4" />
              {t("profile")}
            </button>
            <button
              className="dropdown-item flex items-center gap-3"
              onClick={() => openModal("settings")}
            >
              <Settings className="w-4 h-4" />
              {t("settings")}
            </button>
            <button
              className="dropdown-item flex items-center gap-3"
              onClick={() => openModal("pricing")}
            >
              <CreditCard className="w-4 h-4" />
              {t("pricing")}
            </button>
            <button
              className="dropdown-item flex items-center gap-3"
              onClick={() => openModal("referral")}
            >
              <Gift className="w-4 h-4" />
              {lang === "ru" ? "\u041f\u0440\u0438\u0433\u043b\u0430\u0441\u0438\u0442\u044c \u0434\u0440\u0443\u0437\u0435\u0439" : "Invite friends"}
            </button>
            {currentProfile.isAdmin && (
              <Link href="/admin" className="dropdown-item flex items-center gap-3">
                <Shield className="w-4 h-4" />
                {t("adminPanel")}
              </Link>
            )}
            <button type="button" className="dropdown-item flex items-center gap-3" onClick={() => setHelpOpen((value) => !value)}>
              <LifeBuoy className="w-4 h-4" />
              <span className="flex-1 text-left">{t("help")}</span>
              <ChevronRight className={`h-4 w-4 transition ${helpOpen ? "rotate-90" : ""}`} />
            </button>
            {helpOpen && <HelpPanel />}
          </div>
        )}
        <Button
          size="icon"
          aria-label={t("profile")}
          className="btn-3d btn-glow h-11 w-11 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border/50 shadow-xl"
          onClick={() => { setMenuOpen(!menuOpen); if (menuOpen) setHelpOpen(false) }}
        >
          <ProfileAvatar image={currentProfile.image} className="h-9 w-9" iconClassName="h-5 w-5" />
        </Button>
      </div>

      {/* Modal overlay */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setModal(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-card border border-border rounded-2xl p-6 shadow-2xl animate-in fade-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold text-card-foreground font-[var(--font-heading)]">
                {modal === "settings" && t("settings")}
                {modal === "pricing" && t("pricing")}
                {modal === "profile" && t("profile")}
                {modal === "referral" && (lang === "ru" ? "\u041f\u0440\u0438\u0433\u043b\u0430\u0441\u0438\u0442\u044c \u0434\u0440\u0443\u0437\u0435\u0439" : "Invite friends")}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("close")}
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                onClick={() => setModal(null)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            {modal === "settings" && <SettingsContent lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} />}
            {modal === "pricing" && <PricingContent currentPlan={currentProfile.plan} onPurchase={setPurchase} countryCode={countryCode} />}
            {modal === "profile" && <ProfileContent profile={currentProfile} onSaved={setProfileOverride} />}
            {modal === "referral" && <ReferralContent lang={lang} />}
          </div>
        </div>
      )}
      {purchase && <PaymentDialog item={purchase} onClose={() => setPurchase(null)} />}
    </>
  )
}

function HelpPanel() {
  const { t } = useI18n()
  return (
    <div className="pointer-events-auto absolute bottom-[calc(100%+8px)] left-0 z-50 w-[250px] rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-2xl animate-in fade-in slide-in-from-left-1 sm:bottom-0 sm:left-[calc(100%+8px)]">
      <Link href="/privacy" target="_blank" className="dropdown-item flex items-center gap-3"><FileText className="h-4 w-4" />{t("privacyPolicy")}</Link>
      <Link href="/terms" target="_blank" className="dropdown-item flex items-center gap-3"><FileText className="h-4 w-4" />{t("termsOfService")}</Link>
      <Link href="/refund" target="_blank" className="dropdown-item flex items-center gap-3"><FileText className="h-4 w-4" />{t("refundPolicy")}</Link>
      <SupportLink context={{ kind: "general" }} className="dropdown-item flex items-center gap-3" feedbackClassName="px-3 pb-1 text-[11px] text-muted-foreground"><Mail className="h-4 w-4" /><span className="min-w-0"><span className="block">{t("support")}</span><span className="block truncate text-[11px] text-muted-foreground">support@aicarry.online</span></span></SupportLink>
    </div>
  )
}

export function GuestMenu() {
  const { t, lang, setLang, theme, setTheme } = useI18n()
  const [menuOpen, setMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <div className="fixed bottom-4 left-4 z-40">
      {menuOpen && <div className="absolute bottom-14 left-0 min-w-[220px] rounded-xl border border-border bg-popover p-2 shadow-2xl animate-in fade-in zoom-in-95">
        <Link href="/sign-in?mode=login" className="dropdown-item flex items-center gap-3"><LogIn className="h-4 w-4" />{t("login")}</Link>
        <Link href="/sign-in?mode=signup" className="dropdown-item flex items-center gap-3"><UserPlus className="h-4 w-4" />{t("signup")}</Link>
        <button type="button" className="dropdown-item flex items-center gap-3" onClick={() => { setSettingsOpen(true); setMenuOpen(false) }}><Settings className="h-4 w-4" />{t("settings")}</button>
        <button type="button" className="dropdown-item flex items-center gap-3" onClick={() => setHelpOpen((value) => !value)}><LifeBuoy className="h-4 w-4" /><span className="flex-1 text-left">{t("help")}</span><ChevronRight className={`h-4 w-4 transition ${helpOpen ? "rotate-90" : ""}`} /></button>
        {helpOpen && <HelpPanel />}
      </div>}
      <Button size="icon" aria-label={t("profile")} className="btn-3d btn-glow h-11 w-11 rounded-full border border-border/50 bg-secondary text-secondary-foreground shadow-xl hover:bg-secondary/80" onClick={() => { setMenuOpen(!menuOpen); if (menuOpen) setHelpOpen(false) }}><User className="h-5 w-5" /></Button>
      {settingsOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/65 p-4 backdrop-blur-sm" onClick={() => setSettingsOpen(false)}><div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label={t("settings")} onClick={(event) => event.stopPropagation()}><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold text-card-foreground">{t("settings")}</h2><Button variant="ghost" size="icon" aria-label={t("close")} className="h-8 w-8" onClick={() => setSettingsOpen(false)}><X className="h-4 w-4" /></Button></div><SettingsContent lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} /></div></div>}
    </div>
  )
}

function SettingsContent({
  lang,
  setLang,
  theme,
  setTheme,
}: {
  lang: Lang
  setLang: (l: Lang) => void
  theme: Theme
  setTheme: (t: Theme) => void
}) {
  const { t } = useI18n()
  const timeZoneCopy = TIME_ZONE_COPY[lang]
  const [timeZonePreference, setTimeZonePreference] = useState("auto")
  const [browserTimeZone, setBrowserTimeZone] = useState("UTC")

  useEffect(() => {
    setTimeZonePreference(readTimeZonePreference())
    setBrowserTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
  }, [])

  const chooseTimeZone = (preference: string) => {
    setTimeZonePreference(preference)
    saveTimeZonePreference(preference)
    window.dispatchEvent(new Event(TIME_ZONE_PREFERENCE_EVENT))
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-secondary/35 p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground"><Languages className="h-4 w-4" />{t("language")}</h3>
        <div className="flex flex-wrap gap-2">
          {LANGUAGE_OPTIONS.map((option) => <OptionButton key={option.id} active={lang === option.id} onClick={() => setLang(option.id)} label={option.label} />)}
        </div>
      </section>
      <section className="rounded-xl border border-border bg-secondary/35 p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground"><SunMoon className="h-4 w-4" />{t("theme")}</h3>
        <div className="flex gap-2">
          <OptionButton active={theme === "dark"} onClick={() => setTheme("dark")} label={t("dark")} />
          <OptionButton active={theme === "light"} onClick={() => setTheme("light")} label={t("light")} />
        </div>
      </section>
      <section className="rounded-xl border border-border bg-secondary/35 p-4">
        <label htmlFor="settings-time-zone" className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground"><Clock3 className="h-4 w-4" />{timeZoneCopy.label}</label>
        <select id="settings-time-zone" value={timeZonePreference} onChange={(event) => chooseTimeZone(event.target.value)} className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition focus:ring-2 focus:ring-ring">
          <option value="auto">{timeZoneCopy.auto} — {formatTimeZoneLabel(browserTimeZone)}</option>
          {TIME_ZONE_OPTIONS.map((option) => <option key={option} value={option}>{formatTimeZoneLabel(option)}</option>)}
        </select>
      </section>
    </div>
  )
}

function OptionButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`btn-3d flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
        active
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-secondary text-secondary-foreground border-border hover:bg-accent"
      }`}
    >
      {active && <Check className="w-4 h-4" />}
      {label}
    </button>
  )
}

function PricingContent({
  currentPlan,
  onPurchase,
  countryCode,
}: {
  currentPlan: string
  onPurchase: (item: PurchaseItem) => void
  countryCode?: string | null
}) {
  const { t, lang } = useI18n()
  const currency = useRegionalCurrency(countryCode)

  const plans = PLAN_CATALOG.map((plan) => ({
    ...plan,
    productId: `plan-${plan.id}` as CatalogProductId,
    name: t(plan.nameKey),
    desc: t(plan.pricingDescriptionKey),
    tokens: formatPlanTokenAllowance(plan, t),
    displayPrice: formatCatalogPrice(`plan-${plan.id}`, currency, lang),
  }))

  const packs = TOKEN_PACKS.map((pack) => ({ ...pack, amount: t(pack.amountKey), displayPrice: formatCatalogPrice(pack.id, currency, lang) }))

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {plans.map((plan) => (
          <div key={plan.name} className="card-3d bg-secondary rounded-xl p-4 flex flex-col gap-3 border border-border">
            <div>
              <h3 className="text-lg font-semibold text-secondary-foreground font-[var(--font-heading)]">
                {plan.name}
              </h3>
              <div className="mt-1 flex items-baseline gap-x-1 whitespace-nowrap">
                <span className="shrink-0 text-xl font-bold leading-none text-secondary-foreground">{plan.displayPrice}</span>
                <span className="shrink-0 whitespace-nowrap text-xs font-normal text-muted-foreground">{t("perMonth")}</span>
              </div>
            </div>
            <p className="flex items-center gap-1.5 text-xs font-medium text-secondary-foreground"><Coins className="h-3.5 w-3.5 shrink-0" />{plan.tokens}</p>
            <p className="text-xs text-muted-foreground leading-relaxed flex-1">{plan.desc}</p>
            <Button
              className="btn-3d w-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={!canPurchasePlan(plan, currentPlan)}
              onClick={() => onPurchase({ id: plan.productId, name: plan.name, price: plan.displayPrice, kind: "plan" })}
            >
              {plan.id === currentPlan ? t("currentPlan") : plan.purchasable ? t("choosePlan") : plan.name}
            </Button>
          </div>
        ))}
      </div>

      <div>
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">{t("tokenPacks")}</h3>
        <div className="space-y-2">
          {packs.map((pack) => (
            <div
              key={pack.amount}
              className="flex items-center justify-between bg-secondary border border-border rounded-xl px-4 py-3"
            >
              <span className="text-sm font-medium text-secondary-foreground">{pack.amount}</span>
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-secondary-foreground">{pack.displayPrice}</span>
                <Button
                  size="sm"
                  className="btn-3d bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => onPurchase({ id: pack.id, name: pack.amount, price: pack.displayPrice, kind: "tokens" })}
                >
                  {t("buy")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ProfileAvatar({ image, className, iconClassName }: { image: string | null; className: string; iconClassName: string }) {
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-gradient-to-br from-secondary to-accent ${className}`}>
      {image ? <Image src={image} alt="" fill sizes="56px" unoptimized className="object-cover" /> : <User className={`text-secondary-foreground ${iconClassName}`} />}
    </span>
  )
}

function ProfileContent({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: Pick<ProfileData, "displayName" | "image">) => void }) {
  const { t } = useI18n()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [openedChat, setOpenedChat] = useState<{ id: number; title: string } | null>(null)
  const [chatMessages, setChatMessages] = useState<Array<{ id: number; role: string; content: string }>>([])
  const [chatLoading, setChatLoading] = useState(false)
  const [displayName, setDisplayName] = useState(profile.displayName)
  const [image, setImage] = useState(profile.image)
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileStatus, setProfileStatus] = useState<"saved" | "error" | null>(null)

  const selectAvatar = async (file: File | undefined) => {
    if (!file) return
    setProfileStatus(null)
    try {
      setImage(await resizeAvatar(file))
    } catch {
      setProfileStatus("error")
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const saveProfile = async () => {
    if (profileSaving) return
    const normalizedName = displayName.trim().replace(/\s+/gu, " ")
    const update: { displayName?: string; image?: string | null } = {}
    if (normalizedName !== profile.displayName) update.displayName = normalizedName
    if (image !== profile.image) update.image = image
    if (Object.keys(update).length === 0) {
      setProfileStatus("saved")
      return
    }

    setProfileSaving(true)
    setProfileStatus(null)
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(update),
      })
      if (!response.ok) throw new Error("profile_update_failed")
      const payload = (await response.json()) as { profile: Pick<ProfileData, "displayName" | "image"> }
      setDisplayName(payload.profile.displayName)
      setImage(payload.profile.image)
      onSaved(payload.profile)
      setProfileStatus("saved")
    } catch {
      setProfileStatus("error")
    } finally {
      setProfileSaving(false)
    }
  }

  const openChat = async (selected: { id: number; title: string }) => {
    setOpenedChat(selected)
    setChatMessages([])
    setChatLoading(true)
    try {
      const response = await fetch(`/api/chats/${selected.id}`)
      if (response.ok) {
        const payload = (await response.json()) as { messages: Array<{ id: number; role: string; content: string }> }
        setChatMessages(payload.messages)
      }
    } finally {
      setChatLoading(false)
    }
  }

  if (openedChat) {
    return (
      <div>
        <button
          type="button"
          className="mb-4 flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => setOpenedChat(null)}
        >
          <ArrowLeft className="h-4 w-4" />
          {t("back")}
        </button>
        <h3 className="mb-4 text-sm font-semibold text-card-foreground">{openedChat.title}</h3>
        {chatLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
        ) : (
          <div className="space-y-3">
            {chatMessages.map((message) => (
              <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${
                    message.role === "user"
                      ? "rounded-br-sm bg-primary text-primary-foreground"
                      : "rounded-bl-sm border border-border bg-secondary text-secondary-foreground"
                  }`}
                >
                  {message.content}
                </div>
              </div>
            ))}
            {chatMessages.length === 0 && <p className="text-sm text-muted-foreground">{t("noMessages")}</p>}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* User info and profile editing */}
      <div className="rounded-xl border border-border bg-secondary/45 p-4">
        <div className="flex items-center gap-4">
          <ProfileAvatar image={image} className="h-14 w-14" iconClassName="h-7 w-7" />
          <div className="min-w-0 flex-1">
            <label htmlFor="profile-nickname" className="mb-1 block text-xs font-medium text-muted-foreground">{t("profileNickname")}</label>
            <input id="profile-nickname" value={displayName} maxLength={40} onChange={(event) => { setDisplayName(event.target.value); setProfileStatus(null) }} className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition focus:ring-2 focus:ring-ring" />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => void selectAvatar(event.target.files?.[0])} />
          <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}><Camera className="h-4 w-4" />{t("profileChangeAvatar")}</Button>
          {image && <Button type="button" size="sm" variant="ghost" onClick={() => { setImage(null); setProfileStatus(null) }}><Trash2 className="h-4 w-4" />{t("profileRemoveAvatar")}</Button>}
        </div>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{t("profileAvatarHint")}</p>
        <Button type="button" className="mt-3 w-full" disabled={profileSaving || Array.from(displayName.trim()).length < 2} onClick={saveProfile}>{profileSaving && <Loader2 className="h-4 w-4 animate-spin" />}{t("profileSave")}</Button>
        {profileStatus === "saved" && <p role="status" className="mt-2 text-xs text-foreground">{t("profileSaved")}</p>}
        {profileStatus === "error" && <p role="alert" className="mt-2 text-xs text-destructive">{t("profileUpdateError")}</p>}
        <div className="mt-4 min-w-0 border-t border-border pt-3">
          <p className="text-sm text-primary">{profile.username ? `@${profile.username}` : profile.phone}</p>
          {profile.username && profile.phone && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Phone className="h-3 w-3" />
              {profile.phone}
            </p>
          )}
        </div>
      </div>

      {/* Plan info */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-secondary border border-border rounded-xl px-4 py-3">
          <p className="text-xs text-muted-foreground mb-1">{t("yourPlan")}</p>
          <p className="text-sm font-semibold capitalize text-secondary-foreground">{profile.plan}</p>
        </div>
        <div className="bg-secondary border border-border rounded-xl px-4 py-3">
          <p className="text-xs text-muted-foreground mb-1">{t("tokensLeft")}</p>
          <p className="text-sm font-semibold text-secondary-foreground">{profile.tokens}</p>
        </div>
      </div>

      {/* Chat history */}
      <div>
        <h3 className="text-sm font-medium text-muted-foreground mb-3">{t("chatHistory")}</h3>
        <div className="space-y-2">
          {profile.chats.map((item) => (
            <button
              type="button"
              key={item.id}
              className="btn-3d w-full flex items-center gap-3 bg-secondary border border-border rounded-xl px-4 py-3 text-left text-sm text-secondary-foreground hover:bg-accent"
              onClick={() => openChat(item)}
            >
              <MessageSquare className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="truncate">{item.title}</span>
            </button>
          ))}
          {profile.chats.length === 0 && <p className="text-sm text-muted-foreground">{t("noChats")}</p>}
        </div>
      </div>
    </div>
  )
}
