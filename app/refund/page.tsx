import { createPageMetadata } from "@/lib/seo"
import { LegalPage } from "@/components/legal-page"

export const metadata = createPageMetadata({
  title: "Политика возврата",
  description: "Политика возврата AiCarry для платных тарифов и пакетов токенов: условия, сроки обращения и порядок обработки возврата.",
  path: "/refund",
  type: "article",
})

export default function RefundPage() {
  const english = <>
    <section><h2>1. Requesting a refund</h2><p>Email <a href="mailto:support@aicarry.online">support@aicarry.online</a> from the address or number associated with your account. Include the date, amount, Whop order identifier and reason for the request. Do not send your full card number.</p></section>
    <section><h2>2. 30-day plans</h2><p>Each paid plan grants 30 days of access. A plan renews every 30 days only when auto-renewal was selected at checkout; otherwise it is a one-time purchase. Canceling auto-renewal stops future charges but does not refund the current access period. We will consider a refund if you request it within 14 days of the relevant charge and have not substantially used the service, or if the service was unavailable because of our failure. Mandatory consumer rights in your country remain unaffected.</p></section>
    <section><h2>3. Token packs</h2><p>Unused token packs may be refundable within 14 days of purchase. If part of a pack has been used, a refund may be denied or calculated proportionally unless applicable law requires otherwise.</p></section>
    <section><h2>4. Duplicate or incorrect charges</h2><p>A confirmed duplicate charge or payment for a product that was not delivered will be refunded in full. Contact support first so we can check the order quickly.</p></section>
    <section><h2>5. Processing time</h2><p>We normally respond within five business days. Approved refunds are sent through Whop to the original payment method; settlement time depends on the payment method and payment network.</p></section>
    <section><h2>6. Abuse</h2><p>We may deny a request where there are signs of fraud, repeated use followed by refunds, or a Terms of Service violation, unless applicable law requires a refund.</p></section>
  </>

  return <LegalPage title="Refund Policy" introRu="Эта политика применяется к платным тарифам и пакетам токенов AiCarry, оплачиваемым через Whop." introEn="This policy applies to AiCarry paid plans and token packs purchased through Whop." childrenEn={english}>
    <section><h2>1. Как запросить возврат</h2><p>Напишите на <a href="mailto:support@aicarry.online">support@aicarry.online</a> с адреса или номера, связанного с аккаунтом. Укажите дату, сумму, идентификатор заказа Whop и причину обращения. Не отправляйте полный номер карты.</p></section>
    <section><h2>2. Тарифы на 30 дней</h2><p>Каждый платный тариф предоставляет доступ на 30 дней. Тариф продлевается каждые 30 дней, только если при оплате было выбрано автопродление; в остальных случаях покупка является разовой. Отключение автопродления прекращает будущие списания, но не возвращает оплату за текущий период доступа. Возврат рассматривается, если запрос подан в течение 14 дней после соответствующего списания и сервис не был существенно использован, либо если услуга была недоступна по нашей вине. Обязательные права потребителя вашей страны сохраняются.</p></section>
    <section><h2>3. Пакеты токенов</h2><p>Неиспользованные пакеты токенов могут быть возвращены в течение 14 дней после покупки. Если часть пакета уже потрачена, возврат может быть отклонён или рассчитан пропорционально, кроме случаев, когда закон требует иного.</p></section>
    <section><h2>4. Двойное или ошибочное списание</h2><p>Подтверждённое двойное списание или платёж за непредоставленный продукт возвращается полностью. Сначала обратитесь в поддержку, чтобы мы могли быстро проверить заказ.</p></section>
    <section><h2>5. Срок обработки</h2><p>Мы обычно отвечаем в течение 5 рабочих дней. Одобренный возврат направляется через Whop на исходный способ оплаты; срок зачисления зависит от способа оплаты и платёжной сети.</p></section>
    <section><h2>6. Злоупотребления</h2><p>Мы можем отклонить запрос при признаках мошенничества, многократном использовании продукта с последующими возвратами или нарушении Terms of Service, если применимое право не требует возврата.</p></section>
  </LegalPage>
}
