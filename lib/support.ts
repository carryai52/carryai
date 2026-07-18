import type { Lang } from "./preferences"

export const SUPPORT_EMAIL = "support@aicarry.online"

type PaymentSupportContext = Readonly<{
  kind: "payment"
  productId: string
  productName: string
  price: string
  autoRenew: boolean
}>

type GeneralSupportContext = Readonly<{ kind?: "general" }>

export type SupportContext = GeneralSupportContext | PaymentSupportContext

export type SupportMailtoInput = Readonly<{
  lang: Lang
  pageUrl?: string
}> & SupportContext

type CopySupportAddressInput = Readonly<{
  writeText?: (value: string) => Promise<void>
  fallbackCopy: (value: string) => boolean
}>

type SupportCopy = Readonly<{
  greeting: string
  generalSubject: string
  issuePrompt: string
  paymentSubject: string
  paymentIntro: string
  product: string
  productId: string
  price: string
  renewal: string
  page: string
  yes: string
  no: string
}>

const supportCopy: Record<Lang, SupportCopy> = {
  ru: {
    greeting: "Здравствуйте, поддержка AiCarry!",
    generalSubject: "AiCarry — поддержка",
    issuePrompt: "Опишите проблему:",
    paymentSubject: "AiCarry — вопрос по оплате",
    paymentIntro: "У меня вопрос по оплате:",
    product: "Товар",
    productId: "ID товара",
    price: "Стоимость",
    renewal: "Автопродление",
    page: "Страница",
    yes: "да",
    no: "нет",
  },
  en: {
    greeting: "Hello AiCarry support!",
    generalSubject: "AiCarry — support",
    issuePrompt: "Describe the issue:",
    paymentSubject: "AiCarry — payment support",
    paymentIntro: "I have a question about this payment:",
    product: "Product",
    productId: "Product ID",
    price: "Price",
    renewal: "Automatic renewal",
    page: "Page",
    yes: "yes",
    no: "no",
  },
  es: {
    greeting: "¡Hola, soporte de AiCarry!",
    generalSubject: "AiCarry — soporte",
    issuePrompt: "Describe el problema:",
    paymentSubject: "AiCarry — ayuda con el pago",
    paymentIntro: "Tengo una pregunta sobre este pago:",
    product: "Producto",
    productId: "ID del producto",
    price: "Precio",
    renewal: "Renovación automática",
    page: "Página",
    yes: "sí",
    no: "no",
  },
  de: {
    greeting: "Hallo AiCarry-Support!",
    generalSubject: "AiCarry — Support",
    issuePrompt: "Beschreibe das Problem:",
    paymentSubject: "AiCarry — Hilfe zur Zahlung",
    paymentIntro: "Ich habe eine Frage zu dieser Zahlung:",
    product: "Produkt",
    productId: "Produkt-ID",
    price: "Preis",
    renewal: "Automatische Verlängerung",
    page: "Seite",
    yes: "ja",
    no: "nein",
  },
  fr: {
    greeting: "Bonjour, assistance AiCarry !",
    generalSubject: "AiCarry — assistance",
    issuePrompt: "Décrivez le problème :",
    paymentSubject: "AiCarry — aide au paiement",
    paymentIntro: "J’ai une question concernant ce paiement :",
    product: "Produit",
    productId: "ID du produit",
    price: "Prix",
    renewal: "Renouvellement automatique",
    page: "Page",
    yes: "oui",
    no: "non",
  },
  pt: {
    greeting: "Olá, suporte AiCarry!",
    generalSubject: "AiCarry — suporte",
    issuePrompt: "Descreva o problema:",
    paymentSubject: "AiCarry — ajuda com o pagamento",
    paymentIntro: "Tenho uma dúvida sobre este pagamento:",
    product: "Produto",
    productId: "ID do produto",
    price: "Preço",
    renewal: "Renovação automática",
    page: "Página",
    yes: "sim",
    no: "não",
  },
  tr: {
    greeting: "Merhaba AiCarry destek!",
    generalSubject: "AiCarry — destek",
    issuePrompt: "Sorunu açıklayın:",
    paymentSubject: "AiCarry — ödeme desteği",
    paymentIntro: "Bu ödemeyle ilgili bir sorum var:",
    product: "Ürün",
    productId: "Ürün kimliği",
    price: "Fiyat",
    renewal: "Otomatik yenileme",
    page: "Sayfa",
    yes: "evet",
    no: "hayır",
  },
}

function cleanLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim().slice(0, 300)
}

export function buildSupportMailto(input: SupportMailtoInput): string {
  const copy = supportCopy[input.lang]
  const pageUrl = input.pageUrl ? cleanLine(input.pageUrl) : ""
  let subject = copy.generalSubject
  const lines = [copy.greeting, ""]

  if (input.kind === "payment") {
    const productName = cleanLine(input.productName)
    subject = `${copy.paymentSubject}: ${productName}`
    lines.push(
      copy.paymentIntro,
      `${copy.product}: ${productName}`,
      `${copy.productId}: ${cleanLine(input.productId)}`,
      `${copy.price}: ${cleanLine(input.price)}`,
      `${copy.renewal}: ${input.autoRenew ? copy.yes : copy.no}`,
      "",
      copy.issuePrompt,
      "",
    )
  } else {
    lines.push(copy.issuePrompt, "", "")
  }

  if (pageUrl) lines.push(`${copy.page}: ${pageUrl}`)

  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`
}

export async function copySupportAddress({ writeText, fallbackCopy }: CopySupportAddressInput): Promise<boolean> {
  if (writeText) {
    try {
      await writeText(SUPPORT_EMAIL)
      return true
    } catch {
      // Browsers may expose Clipboard API but deny it. Keep the legacy copy
      // path so support still works when no mail client is registered.
    }
  }

  return fallbackCopy(SUPPORT_EMAIL)
}
