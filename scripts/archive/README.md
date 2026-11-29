# Archív jednorazových skriptov

Skripty, ktoré vznikli počas auditov a opráv dát (2026). Každý riešil jednu konkrétnu
situáciu, výsledok je už v databáze alebo v `src/lib/*` korekciách. **Bežné pipeline ich
nepoužívajú a netreba ich spúšťať.** Ostávajú tu ako záznam, ako sa ktorá oprava robila.

| Priečinok | Čo obsahuje |
|---|---|
| `watch/` | kontroly z nočných „watch“ cyklov (číslo = poradie cyklu), väčšinou len na čítanie |
| `diag/` | diagnostika jedného subjektu alebo tabuľky (`*_readonly` = nič nezapisuje) |
| `audit/` | hromadné overovanie IČO a CRZ odkazov po dávkach |
| `dv/` | overovanie dát (data verification) pri dávkach IČO 120 – 279 |
| `fix/` | jednorazové opravy a zlúčenia v DB (väčšina má dry-run a `--apply`) |
| `zz/` | exporty do SQL, sondy PDF a párovanie sľubov |
| `other/` | zvyšok (generátory z `.audit/`, deaktivovaný `sync_poslanci.js`) |

Pozor pri opätovnom spustení: skripty počítali s umiestnením priamo v `scripts/`
a niektoré čítajú lokálny priečinok `.audit/`, ktorý nie je v repe. Ak treba niečo
zopakovať, skopíruj skript do `scripts/maintenance/`, oprav cesty a over ho v dry-run režime.
