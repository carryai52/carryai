import { createPageMetadata } from "@/lib/seo"
import { LegalPage } from "@/components/legal-page"

export const metadata = createPageMetadata({
  title: "Условия использования",
  description: "Условия использования AiCarry: назначение сервиса, правила аккаунта, токены, тарифы, оплата и допустимое использование.",
  path: "/terms",
  type: "article",
})

export default function TermsPage() {
  const english = <>
    <section><h2>1. Service purpose</h2><p>AiCarry provides informational analytics for sports and esports matches. Responses are generated with AI and external data, may be incomplete or incorrect, and are not financial, betting or other professional advice.</p></section>
    <section><h2>2. Age and legality</h2><p>You must be at least 18 and comply with the laws of your country. AiCarry does not accept bets, hold bookmaker balances or guarantee any match result or profit.</p></section>
    <section><h2>3. Account</h2><p>You are responsible for access to your phone number and Telegram account and for activity in your session. Tell us immediately if you suspect unauthorized access.</p></section>
    <section><h2>4. Tokens, plans and payment</h2><p>Requests use the number of tokens shown before submission. Paid plans grant 30 days of access. If auto-renewal is selected at checkout, the plan renews every 30 days at the displayed renewal price until canceled; if it is not selected, the plan is a one-time purchase. You can cancel future renewals before the next billing date through Whop or support. Token packs are one-time purchases. Plan features and prices may change for future purchases. Payments are processed through Whop and are also subject to the payment provider&apos;s terms.</p></section>
    <section><h2>5. Acceptable use</h2><p>You must not bypass restrictions, overload the service through automation, interfere with its operation, access another person&apos;s data, resell access without permission or use the service for unlawful activity.</p></section>
    <section><h2>6. Intellectual property</h2><p>The AiCarry brand, interface and software belong to their respective rights holders. You retain rights to your prompts and may use responses for lawful personal purposes, subject to third-party rights and applicable law.</p></section>
    <section><h2>7. Availability and liability</h2><p>The service is provided as is. We do not promise uninterrupted operation, absolute data accuracy or fitness for a particular decision. To the extent allowed by law, AiCarry is not liable for indirect loss, lost profit or decisions based on a prediction.</p></section>
    <section><h2>8. Suspension and termination</h2><p>We may restrict access for a terms violation, a security threat or a binding legal requirement. You can stop using the service and request account deletion through support.</p></section>
    <section><h2>9. Support</h2><p>Questions about these terms: <a href="mailto:support@aicarry.online">support@aicarry.online</a>.</p></section>
  </>

  return <LegalPage title="Terms of Service" introRu="Используя AiCarry, вы соглашаетесь с этими условиями. Если вы не согласны, не используйте сервис." introEn="By using AiCarry, you agree to these terms. If you do not agree, do not use the service." childrenEn={english}>
    <section><h2>1. Назначение сервиса</h2><p>AiCarry предоставляет информационную аналитику спортивных и киберспортивных матчей. Ответы создаются с помощью AI и внешних данных, могут быть неполными или ошибочными и не являются финансовой, букмекерской или иной профессиональной рекомендацией.</p></section>
    <section><h2>2. Возраст и законность</h2><p>Вам должно быть не менее 18 лет и вы обязаны соблюдать законы своей страны. AiCarry не принимает ставки, не хранит букмекерский баланс и не гарантирует результат матча или прибыль.</p></section>
    <section><h2>3. Аккаунт</h2><p>Вы отвечаете за доступ к своему номеру телефона и Telegram-аккаунту, а также за действия в своей сессии. Немедленно сообщите о подозрении на несанкционированный доступ.</p></section>
    <section><h2>4. Токены, тарифы и оплата</h2><p>Запросы расходуют указанное перед отправкой число токенов. Платный тариф предоставляет доступ на 30 дней. Если при оплате выбрано автопродление, тариф продлевается каждые 30 дней по указанной цене до отмены; если автопродление не выбрано, покупка будет разовой. Будущие продления можно отменить до следующей даты списания через Whop или поддержку. Пакеты токенов приобретаются разово. Состав тарифов и цены могут меняться для будущих покупок. Платежи обрабатываются через Whop и регулируются также условиями платёжного провайдера.</p></section>
    <section><h2>5. Допустимое использование</h2><p>Запрещено обходить ограничения, автоматизированно перегружать сервис, вмешиваться в его работу, получать доступ к чужим данным, перепродавать доступ без разрешения или использовать сервис для незаконной деятельности.</p></section>
    <section><h2>6. Интеллектуальная собственность</h2><p>Бренд, интерфейс и программное обеспечение AiCarry принадлежат их правообладателям. Вы сохраняете права на свои запросы и получаете право использовать ответы для личных законных целей с учётом прав третьих лиц и ограничений применимого права.</p></section>
    <section><h2>7. Доступность и ответственность</h2><p>Сервис предоставляется «как есть». Мы не обещаем непрерывную работу, абсолютную точность данных или пригодность ответа для конкретного решения. В пределах, разрешённых законом, AiCarry не отвечает за косвенный ущерб, упущенную прибыль или решения, принятые на основании прогноза.</p></section>
    <section><h2>8. Приостановка и прекращение</h2><p>Мы можем ограничить доступ при нарушении условий, угрозе безопасности или обязательном требовании закона. Вы можете прекратить использование и запросить удаление аккаунта через поддержку.</p></section>
    <section><h2>9. Поддержка</h2><p>Вопросы по условиям: <a href="mailto:support@aicarry.online">support@aicarry.online</a>.</p></section>
  </LegalPage>
}
