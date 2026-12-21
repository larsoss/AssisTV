// Privacy- en voorwaardenpagina's. EN en NL zijn de officiële versies; andere talen tonen de Engelse.
const UPDATED = '21-12-2026';

export const legal = {
  privacy: {
    nl: (env) => `
<h1>Privacyverklaring</h1>
<p class="small">Laatst bijgewerkt: ${UPDATED}</p>
<p>Ultimate IPTV ("wij") is een mediaspeler voor tv's. We verzamelen zo weinig mogelijk gegevens. Deze verklaring legt uit welke gegevens dat zijn en waarom.</p>
<h2>Wat blijft op je tv</h2>
<p>Je afspeellijst (M3U-link of Xtream-gegevens), je favorieten, wat je hebt gekeken en je instellingen worden alleen op je tv opgeslagen. Wij ontvangen of bewaren deze niet.</p>
<p><b>Instellen met je telefoon:</b> op LG-tv's gaat dit via een pagina op je tv zelf, binnen je eigen netwerk. Op Samsung-tv's en in de Windows-app gaat het via onze website: wat je op je telefoon invult, bewaren we alleen tot je tv het ophaalt (meestal binnen een paar seconden) en dan wissen we het. Een sessie verloopt 10 minuten na het laatste gebruik.</p>
<h2>Wat wij verwerken voor de licentie</h2>
<ul>
<li><b>Toestelkenmerk</b>: de app stuurt een kenmerk van je tv naar onze server om de proefperiode en licentie aan die tv te koppelen. Wij bewaren alleen een onomkeerbare, versleutelde afgeleide (hash), nooit het kenmerk zelf.</li>
<li><b>Activatiecode, platform, tv-model en app-versie</b>, plus de datum van eerste gebruik en laatste contact.</li>
<li><b>Betaalgegevens</b>: als je betaalt, bewaren we de betaalmethode, het bedrag, de status en de referentie van de betaling. Je bank- of PayPal-gegevens worden verwerkt door bunq of PayPal, niet door ons.</li>
</ul>
<p>Grondslag: uitvoering van de overeenkomst (proefperiode en licentie) en wettelijke bewaarplicht voor betalingen.</p>
<h2>Diensten van derden</h2>
<ul>
<li><b>Cloudflare</b> host deze website en de licentieserver.</li>
<li><b>bunq</b> (iDEAL) en <b>PayPal</b> verwerken betalingen.</li>
<li><b>Trakt</b> en <b>OpenSubtitles</b>: alleen als je dat zelf koppelt of instelt, praat de app rechtstreeks met die diensten met je eigen account of sleutel. Hun eigen privacyverklaringen gelden dan.</li>
<li>Talen buiten NL/EN/DE/FR/ES worden automatisch vertaald met Cloudflare Workers AI. Daarbij gaat alleen websitetekst mee, geen persoonsgegevens.</li>
</ul>
<h2>Cookies</h2>
<p>We gebruiken één functioneel cookie (<code>lang</code>) om je taalkeuze te onthouden. Geen tracking- of advertentiecookies.</p>
<h2>Bewaren</h2>
<p>Licentiegegevens bewaren we zolang de licentie bestaat. Betaalgegevens bewaren we zolang de wet dat vereist (in Nederland 7 jaar). Een toestel dat nooit is geactiveerd, verwijderen we uiterlijk 12 maanden na het laatste contact.</p>
<h2>Je rechten</h2>
<p>Je kunt inzage, correctie of verwijdering vragen via <a href="mailto:${env.SUPPORT_EMAIL}">${env.SUPPORT_EMAIL}</a>. Noem je activatiecode. Je kunt ook een klacht indienen bij de Autoriteit Persoonsgegevens.</p>`,
    en: (env) => `
<h1>Privacy policy</h1>
<p class="small">Last updated: ${UPDATED}</p>
<p>Ultimate IPTV ("we") is a media player for TVs. We collect as little data as possible. This policy explains what that is and why.</p>
<h2>What stays on your TV</h2>
<p>Your playlist (M3U link or Xtream details), favourites, watch history and settings are stored on your TV only. We do not receive or store them.</p>
<p><b>Setting up with your phone:</b> on LG TVs this uses a page on the TV itself, inside your own network. On Samsung TVs and in the Windows app it goes through our website: what you fill in on your phone is kept only until your TV picks it up (usually within seconds) and is then deleted. A session expires 10 minutes after its last use.</p>
<h2>What we process for the licence</h2>
<ul>
<li><b>Device identifier</b>: the app sends an identifier of your TV to our server to link the trial and licence to that TV. We only store an irreversible, salted hash, never the identifier itself.</li>
<li><b>Activation code, platform, TV model and app version</b>, plus the date of first use and last contact.</li>
<li><b>Payment data</b>: when you pay, we store the payment method, amount, status and reference. Your bank or PayPal details are processed by bunq or PayPal, not by us.</li>
</ul>
<p>Legal basis: performance of the contract (trial and licence) and legal record-keeping obligations for payments.</p>
<h2>Third-party services</h2>
<ul>
<li><b>Cloudflare</b> hosts this website and the licence server.</li>
<li><b>bunq</b> (iDEAL) and <b>PayPal</b> process payments.</li>
<li><b>Trakt</b> and <b>OpenSubtitles</b>: only if you link or set them up yourself, the app talks to those services directly with your own account or key. Their privacy policies then apply.</li>
<li>Languages other than EN/NL/DE/FR/ES are translated automatically with Cloudflare Workers AI. Only website text is sent, no personal data.</li>
</ul>
<h2>Cookies</h2>
<p>We use one functional cookie (<code>lang</code>) to remember your language. No tracking or advertising cookies.</p>
<h2>Retention</h2>
<p>Licence data is kept as long as the licence exists. Payment records are kept as long as the law requires (7 years in the Netherlands). A device that was never activated is deleted at the latest 12 months after its last contact.</p>
<h2>Your rights</h2>
<p>You can request access, correction or deletion via <a href="mailto:${env.SUPPORT_EMAIL}">${env.SUPPORT_EMAIL}</a>. Include your activation code. You can also complain to your data protection authority.</p>`,
  },
  terms: {
    nl: (env) => `
<h1>Voorwaarden</h1>
<p class="small">Laatst bijgewerkt: ${UPDATED}</p>
<h2>1. Wat Ultimate IPTV is</h2>
<p>Ultimate IPTV is alleen een mediaspeler. Er zitten geen zenders, films, series of andere inhoud in en wij verkopen geen IPTV-abonnementen. Je bent zelf verantwoordelijk voor de afspeellijst die je toevoegt en dat je die mag gebruiken.</p>
<h2>2. Proefperiode</h2>
<p>Elke tv kan de app ${env.TRIAL_DAYS} dagen gratis met alle functies gebruiken. De proefperiode is gekoppeld aan de tv en begint bij het eerste gebruik.</p>
<h2>3. Abonnementen en prijzen</h2>
<p>Na de proefperiode kun je de app op die tv activeren met een van deze abonnementen (prijzen incl. eventuele btw): 6 maanden voor €3,99, 1 jaar voor €5,99 of levenslang voor €19,99. Je betaalt telkens één keer vooruit; er is geen automatische verlenging en er wordt nooit iets automatisch afgeschreven. Verleng je tijdens een lopend abonnement, dan komt de nieuwe periode erachteraan. Een abonnement geldt voor die ene tv en is niet overdraagbaar naar een andere tv. Updates zijn gratis.</p>
<h2>4. Herroepingsrecht</h2>
<p>De licentie is digitale inhoud die direct na betaling wordt geleverd. Door te betalen vraag je om directe levering en ga je ermee akkoord dat je daardoor geen herroepingsrecht meer hebt. Werkt de app op jouw tv niet zoals beschreven? Mail ons binnen 14 dagen, dan zoeken we een oplossing of betalen we terug.</p>
<h2>5. Beschikbaarheid</h2>
<p>We doen ons best om de app en de licentieserver goed te laten werken, maar kunnen niet garanderen dat alles altijd zonder storingen werkt, of dat diensten van derden (zoals je IPTV-aanbieder, Trakt of OpenSubtitles) beschikbaar blijven.</p>
<h2>6. Aansprakelijkheid</h2>
<p>Onze aansprakelijkheid is beperkt tot het bedrag dat je voor het abonnement hebt betaald, behalve bij opzet of grove nalatigheid.</p>
<h2>7. Misbruik</h2>
<p>Het omzeilen van de licentiecontrole is niet toegestaan. Bij misbruik kunnen we een licentie intrekken.</p>
<h2>8. Recht en contact</h2>
<p>Op deze voorwaarden is Nederlands recht van toepassing; je behoudt de bescherming van het consumentenrecht van je eigen land. Contact: <a href="mailto:${env.SUPPORT_EMAIL}">${env.SUPPORT_EMAIL}</a>.</p>`,
    en: (env) => `
<h1>Terms</h1>
<p class="small">Last updated: ${UPDATED}</p>
<h2>1. What Ultimate IPTV is</h2>
<p>Ultimate IPTV is only a media player. It contains no channels, movies, series or other content, and we do not sell IPTV subscriptions. You are responsible for the playlist you add and for being allowed to use it.</p>
<h2>2. Trial</h2>
<p>Each TV can use the app free for ${env.TRIAL_DAYS} days with every feature. The trial is linked to the TV and starts on first use.</p>
<h2>3. Plans and prices</h2>
<p>After the trial you can activate the app on that TV with one of these plans (prices including any VAT): 6 months for €3.99, 1 year for €5.99 or lifetime for €19.99. You always pay once in advance; there is no automatic renewal and nothing is ever charged automatically. If you extend during a running plan, the new period is added after it. A plan is for that one TV and cannot be transferred to another TV. Updates are free.</p>
<h2>4. Right of withdrawal</h2>
<p>The licence is digital content delivered immediately after payment. By paying you request immediate delivery and agree that you thereby lose your right of withdrawal. If the app does not work on your TV as described, email us within 14 days and we will find a solution or refund you.</p>
<h2>5. Availability</h2>
<p>We do our best to keep the app and licence server working, but cannot guarantee uninterrupted operation, or that third-party services (such as your IPTV provider, Trakt or OpenSubtitles) remain available.</p>
<h2>6. Liability</h2>
<p>Our liability is limited to the amount you paid for the plan, except in case of intent or gross negligence.</p>
<h2>7. Misuse</h2>
<p>Circumventing the licence check is not allowed. We may revoke a licence in case of misuse.</p>
<h2>8. Law and contact</h2>
<p>These terms are governed by Dutch law; you keep the protection of the consumer law of your own country. Contact: <a href="mailto:${env.SUPPORT_EMAIL}">${env.SUPPORT_EMAIL}</a>.</p>`,
  },
};
