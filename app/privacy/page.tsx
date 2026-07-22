import { createPageMetadata } from "@/lib/seo"
import { LegalPage } from "@/components/legal-page"

export const metadata = createPageMetadata({
  title: "Политика конфиденциальности",
  description: "Политика конфиденциальности AiCarry: какие данные обрабатываются, зачем они нужны, как защищаются и какие права есть у пользователя.",
  path: "/privacy",
  type: "article",
})

export default function PrivacyPage() {
  const english = <>
    <section><h2>1. Data we process</h2><p>We may receive your phone number, Telegram data needed for sign-in (chat identifier, name and username), account, plan and balance details, request and response history, technical logs, IP address and device data. We do not ask for your Telegram password.</p></section>
    <section><h2>2. Why we use data</h2><p>We use data to create and protect accounts, deliver sign-in codes, provide analytics, save chat history, calculate token usage, offer support, prevent abuse and improve service reliability.</p></section>
    <section><h2>3. Service providers</h2><p>The service may use Vercel for hosting and privacy-conscious web analytics, Neon/PostgreSQL for the database, Telegram for authentication, and AI model and sports-data providers. Whop processes payment data independently; AiCarry should not receive your full card number.</p></section>
    <section><h2>4. AI providers</h2><p>Your request and the necessary context may be sent to the selected AI provider to generate a response. Do not send secrets, payment data or unnecessary personal information in chat.</p></section>
    <section><h2>5. Retention and security</h2><p>We retain data for as long as needed to provide the service, meet legal obligations and resolve disputes. We use reasonable technical and organizational safeguards, but no storage method can guarantee absolute security.</p></section>
    <section><h2>6. Your rights</h2><p>Depending on your country, you may request access, correction, deletion, restriction, portability or withdrawal of consent. Email <a href="mailto:support@aicarry.online">support@aicarry.online</a>. We may ask you to verify your account.</p></section>
    <section><h2>7. Children</h2><p>The service is not intended for anyone under 18, and we do not knowingly collect their data.</p></section>
    <section><h2>8. Changes</h2><p>We may update this policy. Material changes will be published on this page with a new date.</p></section>
  </>

  return <LegalPage title="Privacy Policy" introRu="Эта политика объясняет, какие данные AiCarry получает, зачем они нужны и какие права есть у пользователя." introEn="This policy explains what data AiCarry receives, why it is needed and what rights users have." childrenEn={english}>
    <section><h2>1. Какие данные мы обрабатываем</h2><p>Мы можем получать номер телефона, данные Telegram, необходимые для входа (идентификатор чата, имя и username), сведения об аккаунте, тарифе и балансе, историю запросов и ответов, технические журналы, IP-адрес и данные устройства. Мы не просим пароль от Telegram.</p></section>
    <section><h2>2. Зачем используются данные</h2><p>Данные нужны для создания и защиты аккаунта, доставки кода входа, предоставления аналитики, сохранения истории чатов, расчёта токенов, поддержки, предотвращения злоупотреблений и улучшения стабильности сервиса.</p></section>
    <section><h2>3. Поставщики услуг</h2><p>Для работы сервиса могут использоваться Vercel (хостинг и обезличенная веб-аналитика), Neon/PostgreSQL (база данных), Telegram (авторизация), поставщики AI-моделей и спортивных данных. Whop самостоятельно обрабатывает платёжные данные; AiCarry не должен получать полный номер карты.</p></section>
    <section><h2>4. Передача AI-провайдерам</h2><p>Текст запроса и необходимый контекст могут передаваться выбранному AI-провайдеру для формирования ответа. Не отправляйте в чат секреты, платёжные данные и лишние персональные сведения.</p></section>
    <section><h2>5. Хранение и защита</h2><p>Мы храним данные столько, сколько требуется для предоставления сервиса, выполнения юридических обязанностей и разрешения споров. Применяются разумные технические и организационные меры, но ни один способ хранения не гарантирует абсолютную безопасность.</p></section>
    <section><h2>6. Ваши права</h2><p>В зависимости от вашей страны вы можете запросить доступ, исправление, удаление, ограничение обработки или перенос данных, а также отозвать согласие. Для запроса напишите на <a href="mailto:support@aicarry.online">support@aicarry.online</a>. Мы можем попросить подтвердить аккаунт.</p></section>
    <section><h2>7. Дети</h2><p>Сервис не предназначен для детей младше 18 лет. Мы не собираем сознательно их данные.</p></section>
    <section><h2>8. Изменения</h2><p>Мы можем обновлять эту политику. Существенные изменения будут опубликованы на этой странице с новой датой.</p></section>
  </LegalPage>
}
