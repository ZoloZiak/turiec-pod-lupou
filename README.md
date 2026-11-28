# Turiec pod lupou – Rozšírenie: Celoplošný CRZ XML Ingestor & Z3 Zákonný Audítor

Samostatný modul vyčlenený ako rozšírenie pre **[turiec-pod-lupou](../turiec-pod-lupou)**, ktorý rieši dva praktické limity súčasného HTML scrapera [`src/scripts/krtko-crz.ts`](../turiec-pod-lupou/src/scripts/krtko-crz.ts):

1. **Koniec krehkého HTML scrapingu a `N+1` dopytov:** Namiesto parsovania HTML tabuliek cez regulárne výrazy a Cheerio (`$('strong')`, na ktorom vznikol bug `WATCH #290` s posunom dátumov pri 60 % zmlúv) sťahuje priamo oficiálne denné XML exporty `https://www.crz.gov.sk/export/YYYY-MM-DD.zip`. Jeden archív obsahuje kompletné zmluvy za celý deň vrátane presných polí `datum_zverejnene`, `datum_ucinnost`, `datum` podpisu, `ico1`, `ico`, `suma_zmluva`, `suma_spolu`, `druh` (zmluva vs. dodatok) a `uvo`.
2. **Deterministický Z3 zákonný audit nad zmluvami (Turiec aj celé SR):**
   * **§ 47a ods. 1 Občianskeho zákonníka:** Chytá zmluvy so spätnou účinnosťou pred dňom zverejnenia alebo nulovým dátumom `0000-00-00`.
   * **§ 18 ZVO (Zákon č. 343/2015 Z.z.):** Chytá navýšenie zmluvy dodatkami nad 15 % pôvodnej hodnoty.
   * **Ochrana pred preklepmi v CRZ (`DECIMAL_TYPO_CORRUPTION`):** Automaticky odfiltruje zjavne posunuté desatinné čiarky pri obciach a školách, aby nerozbili rozpočtové agregácie a Sankey grafy.
   * **Párové duplicity a chýbajúce IČO (`WATCH #253`):** Okamžite identifikuje zmluvy nad 50 000 € s prázdnym IČO dodávateľa a viacnásobné zverejnenia rovnakej sumy medzi tým istým párom IČO.

## Subjekty regiónu Turiec na okamžité filtrovanie v UI / SQLite

V predvyhľadávaní terminálu stačí zadať IČO alebo názov:
* `00316792` – Mesto Martin
* `00316962` – Mesto Vrútky
* `00316938` – Mesto Turčianske Teplice
* `36391867` – Dopravný podnik mesta Martin, a.s.
* `36385620` – Brantner Fatra s.r.o.
* `36672475` – Turčianska vodárenská spoločnosť, a.s.
* `00634867` – Univerzitná nemocnica Martin

## Spustenie

```powershell
python -m venv .venv
.\.venv\Scripts\pip install z3-solver
.\.venv\Scripts\python.exe backend/server.py --days 5 --port 8788
```
