"use client"

import { useState } from "react"
import { User, Settings, CreditCard, X, MessageSquare, Check, ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useI18n, type Lang, type Theme } from "@/lib/i18n"

type ModalType = "settings" | "pricing" | "profile" | null

export function ProfileMenu() {
  const { t, lang, setLang, theme, setTheme } = useI18n()
  const [menuOpen, setMenuOpen] = useState(false)
  const [modal, setModal] = useState<ModalType>(null)

  const openModal = (type: ModalType) => {
    setModal(type)
    setMenuOpen(false)
  }

  return (
    <>
      {/* Profile button - top left on mobile, bottom left on desktop */}
      <div className="fixed top-4 left-4 bottom-auto md:top-auto md:bottom-4 z-40">
        {menuOpen && (
          <div className="absolute top-14 bottom-auto md:top-auto md:bottom-14 left-0 min-w-[200px] bg-popover border border-border rounded-xl p-2 shadow-2xl animate-in fade-in zoom-in-95">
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
          </div>
        )}
        <Button
          size="icon"
          aria-label={t("profile")}
          className="btn-3d btn-glow h-11 w-11 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border/50 shadow-xl"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <User className="w-5 h-5" />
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
            {modal === "pricing" && <PricingContent />}
            {modal === "profile" && <ProfileContent />}
          </div>
        </div>
      )}
    </>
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

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-medium text-muted-foreground mb-3">{t("language")}</h3>
        <div className="flex gap-2">
          <OptionButton active={lang === "ru"} onClick={() => setLang("ru")} label="Русский" />
          <OptionButton active={lang === "en"} onClick={() => setLang("en")} label="English" />
        </div>
      </div>
      <div>
        <h3 className="text-sm font-medium text-muted-foreground mb-3">{t("theme")}</h3>
        <div className="flex gap-2">
          <OptionButton active={theme === "dark"} onClick={() => setTheme("dark")} label={t("dark")} />
          <OptionButton active={theme === "light"} onClick={() => setTheme("light")} label={t("light")} />
        </div>
      </div>
    </div>
  )
}

function OptionButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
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

function PricingContent() {
  const { t } = useI18n()

  const plans = [
    { name: t("free"), price: "$0", desc: t("freeDesc"), current: true },
    { name: t("pro"), price: "$19.99", desc: t("proDesc"), current: false },
    { name: t("high"), price: "$49.99", desc: t("highDesc"), current: false },
  ]

  const packs = [
    { amount: t("tokens10"), price: "$9.99" },
    { amount: t("tokens50"), price: "$49.99" },
    { amount: t("tokens100"), price: "$89.99" },
  ]

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {plans.map((plan) => (
          <div key={plan.name} className="card-3d bg-secondary rounded-xl p-4 flex flex-col gap-3 border border-border">
            <div>
              <h3 className="text-lg font-semibold text-secondary-foreground font-[var(--font-heading)]">
                {plan.name}
              </h3>
              <p className="text-2xl font-bold text-secondary-foreground mt-1">
                {plan.price}
                <span className="text-sm font-normal text-muted-foreground">{t("perMonth")}</span>
              </p>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed flex-1">{plan.desc}</p>
            <Button
              className="btn-3d w-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={plan.current}
            >
              {plan.current ? t("currentPlan") : t("choosePlan")}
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
                <span className="text-sm font-semibold text-secondary-foreground">{pack.price}</span>
                <Button size="sm" className="btn-3d bg-primary text-primary-foreground hover:bg-primary/90">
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

function ProfileContent() {
  const { t } = useI18n()
  const [openedChat, setOpenedChat] = useState<number | null>(null)

  const history = [t("historyItem1"), t("historyItem2"), t("historyItem3")]

  if (openedChat !== null) {
    return (
      <div>
        <button
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
          onClick={() => setOpenedChat(null)}
        >
          <ArrowLeft className="w-4 h-4" />
          {t("back")}
        </button>
        <h3 className="text-sm font-semibold text-card-foreground mb-4">{history[openedChat]}</h3>
        <div className="space-y-3">
          <div className="flex justify-end">
            <div className="max-w-[80%] bg-primary text-primary-foreground rounded-2xl rounded-br-sm px-4 py-2.5 text-sm">
              {history[openedChat]}
            </div>
          </div>
          <div className="flex justify-start">
            <div className="max-w-[80%] bg-secondary text-secondary-foreground border border-border rounded-2xl rounded-bl-sm px-4 py-2.5 text-sm">
              {t("demoAnswer")}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* User info */}
      <div className="flex items-center gap-4">
        <div className="h-14 w-14 rounded-full bg-gradient-to-br from-secondary to-accent border border-border flex items-center justify-center shrink-0">
          <User className="w-7 h-7 text-secondary-foreground" />
        </div>
        <div className="min-w-0">
          <p className="text-base font-semibold text-card-foreground truncate">{t("userName")}</p>
          <p className="text-sm text-muted-foreground">user@example.com</p>
        </div>
      </div>

      {/* Plan info */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-secondary border border-border rounded-xl px-4 py-3">
          <p className="text-xs text-muted-foreground mb-1">{t("yourPlan")}</p>
          <p className="text-sm font-semibold text-secondary-foreground">{t("free")}</p>
        </div>
        <div className="bg-secondary border border-border rounded-xl px-4 py-3">
          <p className="text-xs text-muted-foreground mb-1">{t("tokensLeft")}</p>
          <p className="text-sm font-semibold text-secondary-foreground">5</p>
        </div>
      </div>

      {/* Chat history */}
      <div>
        <h3 className="text-sm font-medium text-muted-foreground mb-3">{t("chatHistory")}</h3>
        <div className="space-y-2">
          {history.map((item, i) => (
            <button
              key={item}
              className="btn-3d w-full flex items-center gap-3 bg-secondary border border-border rounded-xl px-4 py-3 text-left text-sm text-secondary-foreground hover:bg-accent transition-colors"
              onClick={() => setOpenedChat(i)}
            >
              <MessageSquare className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="truncate">{item}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
