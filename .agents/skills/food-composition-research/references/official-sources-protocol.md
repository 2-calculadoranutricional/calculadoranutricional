# Official Sources & Analytical Rigor Protocol

Use this tiered strategy when researching 100 g edible-portion composition across all **50 editable food keys** (`51` total nutrients minus auto-computed `solidos_totales`) for `public/assets/data/foods.json`.

## 1. Why API-First & Why Not Blindly Average Multiple Databases?

- **Why not USDA alone?** USDA FoodData Central covers ~42–46 of the 50 food keys well (including `grasas_saturadas`, `grasas_trans`, `azucares_anadidos`, `alcohol`, `cafeina`, essential amino acids, fatty acids, and most vitamins/minerals), but frequently omits `cloruro`, omits `vitamina_b7` and `yodo` in most SR Legacy items, and rarely reports `molibdeno` in Foundation/SR Legacy foods. Therefore, **USDA is the Tier 1 structural anchor**, supplemented strictly for unmeasured keys by **Tier 2** official national/specialized databases and **Tier 3** peer-reviewed ICP-MS / HPLC analytical papers.
- **Why omitting unmeasured keys is mandatory:** The app explicitly distinguishes **verified `0`** from **`Sin dato` (unmeasured)** across meal tables, daily totals, and shared reports (`calcularCoberturaNutrientes`). Never backfill an unmeasured nutrient with `0` unless biochemical absence is established or analytically verified; omitting the key preserves honest coverage (`X/Y alimentos`) instead of showing false `0.0%` deficits.
- **Why NOT average multiple databases?**
  1. **Carbohydrate mismatch:** USDA uses *total carbohydrates by difference* (includes fiber); UK CoFID, NEVO, BEDCA, and EFSA often report *available carbohydrates* (excludes fiber). Averaging them corrupts `carbohidratos >= fibra_total`.
  2. **Moisture & ash conservation:** Each national table analyzes different regional cultivars/breeds with different moisture (`agua`) and protein factors (`6.25` vs `6.38` dairy / `5.70` wheat). Averaging values from tables with different moisture breaks `agua + proteinas + carbohidratos + grasas + minerales ≈ 100 g`.
  3. **Different vitamin/conversion definitions:** Older tables report Vitamin A in `µg RE` (1:6 beta-carotene) instead of `µg RAE` (1:12), or mix `K1` with `K2`.
- **Correct cross-check workflow:** Use `fetch-usda-fdc.mjs` as the primary base, use Tier 2/3 only for unmeasured keys (requiring moisture/protein agreement within `±5%` and matching cooked/unsalted state), and inspect secondary tables solely to spot unit scaling errors (`60 g` serving vs `100 g`) or suspicious `0`s.

---

## 2. Source Hierarchy

### Tier 1 — Primary Reference (Direct API Anchor)
Run `scripts/fetch-usda-fdc.mjs` against **USDA FoodData Central (`api.nal.usda.gov/fdc/v1`)** (with automatic failover to `fdc.nal.usda.gov/portal-data/external` if `DEMO_KEY` hits HTTP `429`):
1. **Foundation Foods** (modern multi-sample lab assays, sometimes includes `yodo` or `molibdeno`).
2. **SR Legacy** (comprehensive amino acids, essential fatty acids, lipids, choline, vitamins, and minerals).
3. **FNDDS** (only when Foundation Foods and SR Legacy lack the prepared/cooked food or added sugars `539`; pass `--include-fndds` on search).

- **Suspicious Zero Tie-Breaker:** When Foundation Foods reports `0` for trace minerals or vitamins (`cobre`, `manganeso`, `vitamina_b3` in `748967`, or `vitamina_b7` in `2512381`), verify against SR Legacy or Tier 2. Only accept `0` if cross-checked or biochemical absence is established (e.g., `fibra_total = 0` or `vitamina_c = 0` in egg/meat/oil, `vitamina_b12 = 0` in unfortified plants, `alcohol = 0` in unfermented foods, `cafeina = 0` in non-caffeine whole foods).
- **Cooked & Unsalted Rule:** For cooked foods (`pollo_cocido`, `arroz_blanco_cocido`, `papa_hervida`), select **"cooked, without salt, without added fat"** consistently across Tier 1 and Tier 2.

### Tier 2 — Official Regional & Specialized Government Databases (Gap-Filling)
Use ONLY for keys absent in Tier 1 (`vitamina_b7`, `yodo`, `molibdeno`, `cloruro`, `azucares_anadidos`, or missing LCPUFAs):
- **USDA, FDA, and ODS-NIH Database for the Iodine Content of Common Foods** (gold standard for `yodo`).
- **FDA Total Diet Study (TDS / TDSi — FY2018–2022 & 1991–2017 archive, `fda.gov`):** Authoritative U.S. government ICP-MS (`EAM 4.7`) multi-element monitoring for **`molibdeno`**, `yodo`, `selenio`, `manganeso`, and `cobre`.
  - **Unit conversion:** FDA TDSi exports elements in **`mg/kg`** (`× 100 → µg/100 g`, `÷ 10 → mg/100 g`) or **`µg/kg`** (`÷ 10 → µg/100 g`). Double-check the table column unit before writing to `foods.json`.
  - **Method LOQ / Non-Detect Guard:** Typical FDA `EAM 4.7` ICP-MS limits of quantification for molybdenum fall around `0.027–0.06 mg/kg` (`2.7–6 µg/100 g`). Do **not** blindly store `0` when all TDS samples are `< LOQ` unless secondary analytical literature confirms true biological absence (`< 1 µg/100 g`); if censored/below LOQ in lipid or animal fractions where trace Mo may still vary, omit the key or document the exact censored bound in `references/foods-provenance.md`.
  - **Prepared-State & Moisture Alignment:** Match raw vs. cooked-as-consumed TDS food descriptions strictly (for cooked rice/beans/oats prepared in water, verify moisture `agua` within `±5%` or scale by dry-matter solids ratio only when water-only hydration applies).
- **Frida Food Data (`frida.fooddata.dk`, DTU Food, Denmark)** (strong coverage of `yodo`, `vitamina_b7`, `vitamina_k`, `selenio`, amino acids).
- **McCance & Widdowson CoFID (UK)** & **NEVO (`nevo-online.rivm.nl`, Netherlands)** (strong for `cloruro`, `vitamina_b7`, `yodo`).
  - **CRITICAL UK/EU CARBOHYDRATE RULE:** Never copy available carbs from CoFID/NEVO/BEDCA straight into `carbohidratos`. Always retain Tier 1 total carbs or compute `carbohidratos = disponibles + fibra_total`.
  - **VERIFY `100 g` SCALE ON AGGREGATORS:** Never trust third-party nutrition mirror blogs blindly; some display per-egg (`60 g`) or per-serving numbers (`108 mg` chloride vs `180 mg/100 g`). Confirm `per 100 g` moisture/protein match.
- **BEDCA (Spain)**, **ARGENFOODS (Argentina)**, **INCAP (Central America)**, **TBCA (Brazil)**: Use for regional Latin American foods absent in USDA.

### Tier 3 — Peer-Reviewed Analytical Literature
Use PubMed (`pubmed.ncbi.nlm.nih.gov`), *Journal of Food Composition and Analysis*, and *Food Chemistry* ONLY when Tier 1 and Tier 2 omit essential trace keys:
- **`molibdeno` (`µg/100 g`):** Peer-reviewed ICP-MS / ICP-OES / neutron-activation total-diet studies (e.g., Tsongas et al. 1980, Pennington & Jones, Rose et al. UK TDS, EFSA NDA Panel molybdenum exposure tables) when FDA TDSi or USDA Foundation Foods lacks the food. Verify dry-weight vs. fresh-weight basis strictly (`fresh = dry * (100 - agua) / 100`) and ensure regional soil-variation notes are recorded in `references/foods-provenance.md`.
- **`cloruro` (`mg/100 g`):** Direct titrimetric, ion-chromatography, or potentiometric chloride assays when CoFID/NEVO/Frida lacks the food; match unsalted preparation strictly.
- **`vitamina_b7` (`µg/100 g`) & `yodo` (`µg/100 g`):** LC-MS/MS biotin or ICP-MS iodine assays matching moisture and fortification/salt status.

---

## 3. Nutrient-Specific Rules

- **Sólidos totales:** Never store `solidos_totales` in `foods.json`; runtime `calcularTotalesComida` derives `peso - agua` dynamically.
- **Vitamina A (`vitamina_a`, `µg`):** Use **RAE** (Retinol Activity Equivalents), NOT IU and NOT old RE.
- **Vitamina D (`vitamina_d`, `µg`):** Use `µg` (`D2 + D3`). If only IU is reported, divide by `40`.
- **Vitamina E (`vitamina_e`, `mg`):** Use `mg` of **alpha-tocopherol** (`α-TE`).
- **Vitamina K (`vitamina_k`, `µg`):** Use **phylloquinone (`K1`)** as the consistent cross-food baseline. Only include validated menaquinones (`K2 / MK-n`) when officially quantified for that food and explicitly documented in `references/foods-provenance.md`.
- **Vitamina B3 (`vitamina_b3`, `mg`):** Use **preformed niacin (`mg`)** as reported by USDA/Frida/CoFID (matches `nutrients.json` and avoids double-counting `triptofano`).
- **Vitamina B9 (`vitamina_b9`, `µg`):** Use **DFE / EFD** (Dietary Folate Equivalents).
- **Amino Acid & LCPUFA Pairs (`mg/100 g`):** Store combined `metionina_cisteina = Met + Cis`, `fenilalanina_tirosina = Phe + Tyr`, and `epa_dha = EPA + DHA` (`g/100 g × 1000 → mg/100 g`).
- **Cloruro (`cloruro`, `mg`):** Prefer direct analytical chloride assays (CoFID/NEVO/Frida). Do not blindly estimate `sodio * 1.54` unless strictly pure NaCl seasoning; omit if unavailable.
- **Fatty Acid Fractions & Non-Essential Ceilings:** Prefer `PUFA 18:3 n-3 c,c,c (ALA)` (`851`) and `PUFA 18:2 n-6 c,c` (`675`) over undifferentiated `619`/`618`. Keep `grasas_saturadas` (`606`), `grasas_trans` (`605`), and `azucares_anadidos` (`539`) aligned with `grasas_saturadas + omega_3_ala + omega_6_la + epa_dha/1000 <= grasas_totales`, `grasas_trans <= grasas_totales`, and `fibra_total + azucares_anadidos <= carbohidratos`. Omit `azucares_anadidos` on unverified multi-ingredient items rather than guessing.
- **Alcohol (`alcohol`, `g`) & Caffeine (`cafeina`, `mg`):** Use `221` for ethyl alcohol (`7 kcal/g` energy contribution in `energia`) and `262` for caffeine (`mg/100 g`).

