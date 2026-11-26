# Yabie – MEMBERSHIP TEST (testmodul)

Bevis på att vi automatiskt kan hämta kassaköp från Yabie och räkna ut XP per krona åt medlemmar.
**Detta är ett test, inte en färdig funktion.**

## Viktigt
- Yabie har **inget officiellt API**. Modulen använder samma REST-API som Backstage (`backstage.yabie.com`)
  själv använder. Det kan ändras eller sluta fungera **utan förvarning**.
- Allt körs på servern. Ingen token eller inloggningsuppgift når klienten.
- Endast **läsning** (`GET`) mot `api.yabie.com`. Inga POST/PUT/DELETE mot Yabies API.
- Loggar aldrig tokens, lösenord eller kunduppgifter (kundobjektets form loggas en gång, utan värden).

## Delar
| Fil | Uppgift |
| --- | --- |
| `config.mjs` | Läser `client_id`, `scope` och API-bas ur Backstages publika `config.json` (inget hårdkodat) |
| `httpLogin.mjs` | **Standardinloggningen**: ren HTTP, OIDC Authorization Code + PKCE (ingen webbläsare) |
| `loginCore.mjs` | **Reserv**: inloggning med Playwright (webbläsare) |
| `errors.mjs` | Felklass med kod och det steg där flödet stannade |
| `crypto.mjs` | AES-256-GCM för tokens i databasen (nyckel härleds ur `YABIE_TOKEN_KEY` eller `NUXT_SESSION_PASSWORD`) |
| `ordersClient.ts` | Ren logik: hämta ordersidor, normalisera (inga Nuxt-beroenden, går att testa) |
| `xp.ts` | Vilka ordrar ger XP, samt 1 kr = 1 XP avrundat nedåt |
| `store.ts` | Läs/skriv anslutningen i tabellen `yabie_connection` |
| `auth.ts` | `getAccessToken()` (förnyar vid < 5 min kvar), inloggning med spärr mot upprepade försök |
| `__tests__/` | Låtsas-WSO2 (mockserver) och tester för inloggningsflödet: `npm run test:yabie` |

Rutter: `server/api/portal2/membership-test/*`. Sida: `app/pages/portal-2/membership-test.vue`.

## Inloggning: HTTP-flödet (standard)
Fungerar överallt, även i Netlify-funktioner, eftersom det inte behöver någon webbläsare.
Knappen "Logga in mot Yabie" och `npm run yabie:login` kör samma kod (`httpLogin.mjs`).

1. Skapar `code_verifier` (86 tecken), `code_challenge = base64url(SHA256(verifier))`, `state` och `nonce`.
2. `GET https://idp-mgt.yabie.com/oauth2/authorize?...` (redirect_uri `https://backstage.yabie.com/oauth/wso2`).
   Omdirigeringar följs **för hand**, med en egen cookie-burk, tills inloggningssidan (`.../login.do`) nås.
   `sp` och `tenantDomain` sätts av servern och skickas inte av oss.
3. Inloggningsformuläret tolkas med en riktig HTML-parser (`parse5`): action-URL och alla dolda fält
   (bl.a. `sessionDataKey`).
4. Formuläret postas. Både **ett steg** (användarnamn + lösenord) och **två steg** (först användarnamn, sedan
   ett nytt formulär med lösenord) hanteras.
5. Omdirigeringarna följs tills `Location` pekar på `redirect_uri`. Den **sista omdirigeringen till
   backstage.yabie.com följs inte** – `code` och `state` läses ur URL:en och `state` kontrolleras.
6. `POST /oauth2/token` (`grant_type=authorization_code` + `code_verifier`). `access_token`, `refresh_token`,
   `expires_in` och ev. `refresh_expires_in` sparas krypterat i `yabie_connection`.

**Spärrar:** flödet avbryter med tydligt fel (och anger steget) vid fel användarnamn/lösenord, tvåfaktor,
captcha, ändrad inloggningssida, fel `state` eller nekad kodväxling. Inget försök görs att ta sig förbi
tvåfaktor eller captcha. Max ett försök per körning; automatiska försök väntar minst 10 minuter.
Timeout 15 s per anrop. Loggar bara stegnamn och HTTP-status – aldrig lösenord, cookies, `sessionDataKey`,
`code`, `code_verifier` eller tokens.

**Kan gå sönder:** flödet bygger på hur Yabies WSO2-inloggning ser ut idag (formulärfält, omdirigeringar,
redirect_uri). Ändrar Yabie sin inloggning, inför tvåfaktor eller captcha, slutar det fungera utan förvarning.
Då visar fliken felet och steget.

## Reserv: Playwright (webbläsare)
Playwright finns kvar som reserv, men används bara om du ber om det:
- Lokalt: `npx playwright install chromium` och `npm run yabie:login:browser`.
- I adminpanelen: sätt `YABIE_LOGIN_MODE=browser` (fungerar inte i Netlify – Chromium kan inte köras där).

## Tester
`npm run test:yabie` kör inloggningsflödet mot en lokal imitation av WSO2 (`__tests__/mockWso2.mjs`):
ett steg, två steg, fel lösenord/användarnamn, tvåfaktorssida, captcha, ändrad form, fel state, nekad
kodväxling, timeout, PKCE och att inga hemligheter loggas.

## Miljövariabler
`YABIE_USERNAME`, `YABIE_PASSWORD` (separat Backstage-konto för integrationen). Valfritt: `YABIE_TOKEN_KEY`, `YABIE_LOGIN_MODE=browser` (reserv).

## Ta bort testet
Radera `server/utils/yabie/`, `server/api/portal2/membership-test/`, `app/pages/portal-2/membership-test.vue`,
`scripts/yabie-login*.mjs`, menyraden i `layouts/portal2.vue`, `yabie:*` och `test:yabie` i `package.json`, och kör
`drop table public.yabie_connection;` (migration 0050).
