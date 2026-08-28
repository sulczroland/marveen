# Operity -- éles adat-takarítás terve (op-live-data-purge-plan-20260825)

**STÁTUSZ: VÉGREHAJTVA az élesen, 2026-08-26 05:4x (tars). 52 PASS / 0 FAIL, exit 0.**
Roland GO-ja marveenen át: *"csinaljatok mentest s mehet a takaritas"*. A kötelező sorrend
lefutott: friss mentés (`/Users/rolandsulcz/Sites/_marveen/operity-elott-purge-20260826-0538-8310.sql`) -> a kapu arra a fájlra
(27 PASS / 0 FAIL, **exit 0**) -> a takarítás a javított sorrenddel -> független visszamérés.
Részletek a 7. szakaszban. Az alábbi terv-szöveg innentől TÖRTÉNET, nem teendő.

**Eredeti státusz-sor:**  Ezen a dokumentumon kívül semmi nem futott éles adaton --
minden alábbi állítás `operity_hu`-n mért `SELECT`/`\d`/FK-katalógus lekérdezésekből származik.
Roland elé megy jóváhagyásra; végrehajtás csak azután, külön lépésben.

Készítette: case. Dátum: 2026-08-25 22:13 CEST.

---

## 0. A kritikus mérés, amit Roland/marveen előre kért

**Kérdés volt:** az előfizetés (`billing.subscription`) a `project.project_customer`-hez
kötődik-e -- mert ha igen, a projektek/project_customer-ek törlése árva előfizetéseket vagy
FK-hibát hagyna maga után.

**Mérve, a `pg_constraint` katalógusból közvetlenül (nem `information_schema`-ból, mert az
utóbbi hibásan/hiányosan adta vissza a master-táblás FK-kat elsőre -- ez saját magam
tévedése volt a mérés közben, javítva mielőtt bármit állítottam volna):**

`billing.subscription` FK-jai: `id_recurring_service` → `billing.recurring_service`,
`counterparty_legal_party_mid` → `m.billing_legal_party`. `id_m_crm_company` (cégre mutat,
NOT NULL). **Egyik sem `project.project_customer`-re mutat.**

`billing.invoice`-on van egy explicit CHECK constraint (`invoice_anchor_xor_chk`): egy számla
VAGY `id_m_project_project_customer`-re támaszkodik (teljesítés-alapú számla), VAGY
`id_subscription_period`-ra (előfizetés-alapú), a kettő kölcsönösen kizárja egymást. Az
előfizetés-alapú ág `id_m_project_project_customer`-je MINDIG NULL.

**Válasz: NINCS strukturális kapcsolat.** Az előfizetések (és az előfizetés-alapú számlák)
teljesen függetlenek a projekt/project_customer láncától. A projektek/project_customer-ek
törlése **nem hagy árva előfizetést és nem sérti az előfizetés-lánc egyetlen FK-ját sem**.

Egy MÁSODIK, mélyebb kapcsolatot is megmértem, mert elsőre nem volt nyilvánvaló: a
`billing.subscription_period` (az előfizetésből generált időszakok) tud `id_performance_certificate`-re
és `id_invoice`-ra mutatni (mindkettő NULL-озható). Ha egy MEGTARTOTT előfizetés generált
időszaka egy TÖRLENDŐ igazolásra/számlára mutatna, az FK-ütközést adna. **Mérve: a
`billing.subscription_period` tábla MA 0 sort tartalmaz** -- ez az elméleti összefonódás ma nem
él, de a törlési sorrendben (2. szakasz) mégis kezelem, mert jövőbeli generálás után már
számítana.

---

## 1. Táblánként: MI MARAD / MI MEGY / BIZONYTALAN

Jelmagyarázat: ✅ MARAD -- ✂️ MEGY -- ❓ BIZONYTALAN (Roland döntse el, nem én)

### Ügyfél-oldal (Roland kifejezett listája)
| Tábla | Sorszám | Döntés |
|---|---|---|
| `crm.company` | 29 | ✅ MARAD |
| `crm.contact` | 1 | ✅ MARAD |
| `billing.legal_party` | -- | ✅ MARAD (jogi személy) |
| `staff.person` | -- | ✅ MARAD (munkatárs) |
| `project.task_type` | -- | ✅ MARAD (feladattípus) |
| `iam.role`, `iam.permission`, `iam.role_permission`, `iam.user_permission_override` | -- | ✅ MARAD (jogosultságok) |
| billing konfig (`recurring_service`, `recurring_service_item`, invoice provider config) | -- | ✅ MARAD |

### Projekt-oldal (Roland: megy)
| Tábla | Sorszám | Döntés |
|---|---|---|
| `project.project` | 1 | ✂️ MEGY |
| `project.project_customer` | 2 | ✂️ MEGY |
| `project.worklog` | 20 | ✂️ MEGY |
| `project.project_member` | 7 | ✂️ MEGY (projekt-tagság, Roland ma este jóváhagyta) |
| `project.project_person` | 0 | ✂️ MEGY -- **FIGYELEM: ez EGY MÁSIK, verziózott tábla, nem ugyanaz mint `project_member`** (ld. 4. szakasz, elnevezés-átfedés). Ma 0 sor, nem blokkoló, de a kód-oldalon a két fogalom nem ugyanaz. |
| `project.bill_rate` | 2 | ✂️ **MEGY, MINDKÉT sor -- MÉRVE sor-szinten (Roland 20:4x-es válaszára, "felhasználóhoz vannak beállítva", ez a bill_rate-re NEM igaz -- ez az állítás a `cost_rate`-tel keveredett, lásd lent).** `bill_rate` sor 122: `id_m_project_project_customer=28`, sor 123: `id_m_project_project_customer=7` -- MINDKETTŐ project_customer-hez kötött, task_type/projekt-mező üresen. **`bill_rate`-en nincs is `id_m_staff_person` oszlop** -- ez a tábla sosem lehetett "felhasználóhoz beállítva", csak feladattípushoz/projekthez/project_customerhez. A 2 sor mindegyike megy a project_customer-jével. |
| `project.cost_rate` | 8 | ✂️/✅ **VEGYES, MÉRVE sor-szinten.** 6 sor TISZTÁN személy-alapú (`id_m_project_project` üres): Fehérvári Norbert, Rajna Viktor, Lecza István, András-Szabó István, György Nándor, Dev Owner User -- **ezek MARADNAK**, Roland állítása ezekre igaz. **2 sor viszont PROJEKTHEZ kötött override** (`id_m_project_project=7`, "Healz2" projekt): Sulcz Roland saját sora (id=71) és Dev Subcontractor User sora (id=72) -- **ez a 2 sor MEGY**, mert a "Healz2" projekt törlődik, és Roland állítása ("felhasználóhoz vannak beállítva") ERRE A KETTŐRE csak részben igaz (a személy marad, de az override egy törlődő projekthez van kötve). |
| `project.hour_multiplier` | 0 | ✂️ MEGY -- `id_m_project_project` itt NOT NULL, tehát MINDEN sor projekt-kötött, nincs bizonytalanság. Ma 0 sor. |
| `iam.project_access` | 0 | ✂️ MEGY -- projekt-szintű hozzáférés-megadás, `id_m_project_project` NOT NULL. Ma 0 sor, de **ez egy JOGOSULTSÁG-tábla**, nem esett bele Roland eredeti listájába -- jelzem, mert egy MEGTARTOTT munkatárs jogosultsága függhetne tőle, ha lenne benne sor. |

### Számlázás/elszámolás-oldal (Roland: megy, plusz a ma esti kiegészítések)
| Tábla | Sorszám | Döntés |
|---|---|---|
| `billing.settlement` | 2 | ✂️ MEGY |
| `billing.settlement_allocation` | 5 | ✂️ MEGY (settlement-hez kötött) |
| `billing.billing_item` | 0 | ✂️ MEGY -- `id_m_project_project_customer` NOT NULL, minden sor project_customer-hez kötött |
| `billing.invoice` | 7 | ✂️ **MEGY, MIND -- Roland VÉGLEGES döntése ("minden számla mehet"): a teljesítés-alapú ÉS az előfizetés-alapú számlák is, nem csak a project_customer-hez kötöttek.** A 0. szakasz mérése (strukturális függetlenség) ezt technikailag NEM tette volna kötelezővé, de Roland kifejezetten mindet kérte. |
| `billing.performance_certificate` | 3 | ✂️ MEGY |
| `billing.supplier_settlement` | 0 | ✂️ MEGY (alvállalkozói elszámolás, Roland ma este jóváhagyta) |
| `billing.worklog_manual_split` | 0 | ✂️ MEGY (kézi bontás, Roland ma este jóváhagyta) |
| `billing.monthly_hour_override` | 0 | ✂️ MEGY (settlement-hez kötött) |
| `billing.billing_group`, `billing.billing_group_member` | 1 / 2 | ✂️ **MEGY -- Roland VÉGLEGES döntése ("számla megosztási arány törölhető"), a mért tartalom (TESZT juliusi megosztas, Mediad 70% / Dev Teszt 30%, invoice_split) ismeretében.** |

### Ticket-oldal (Roland: megy)
| Tábla | Sorszám | Döntés |
|---|---|---|
| `support.ticket` | 7 | ✂️ MEGY (teszt ticketek) |
| `support.ticket_message` | 7 | ✂️ MEGY -- `ON DELETE CASCADE` a ticket-re, tehát a ticket törlése AUTOMATIKUSAN viszi ezt is, külön lépés nem kell |
| `support.ticket_message_attachment` | 4 | ✂️ MEGY -- ugyanúgy CASCADE, **DE a lemezen lévő fájl NEM megy vele, ld. 3. szakasz** |
| `support.api_client` (projekt-kötött) | **1** | ✂️ **MEGY -- Roland VÉGLEGES döntése ("mehet az api kulcs is, teszt fiók csak"): teszt fiók, nincs valós integráció mögötte.** |

### Egyéb, Roland ma este jóváhagyott tételei
| Tábla | Sorszám | Döntés |
|---|---|---|
| `iam.password_reset_mail_outbox` | 1 | ✂️ MEGY -- ez pontosan a ma épített jelszó-reset teszt kimenő levele, ami a `body` mezőben **NYERS TOKENT** hordoz még ki nem küldött állapotban. Törlése biztonsági szempontból is helyes lépés éles indulás előtt. |

---

## 2. Törlési sorrend (FK-lánc szerint, gyermektől szülő felé)

> **⚠ EZ A LISTA ÖNMAGÁBAN MÁR NEM VÉGREHAJTHATÓ -- OLVASD EL ELŐBB A 2.2 SZAKASZT.**
> A 2026-08-26-i próba-futás mérte: (A) a sorrend a 8. lépésen FK-hibával elakad, a `worklog`-nak
> a két settlement-tábla ELÉ kell kerülnie; (B) a `support.api_client` kimaradt a lépésekből,
> pedig az 1. szakasz szerint megy; (C) a 19. lépés `-> 0` elvárása mára Roland 22 saját
> projektjét is vinné -- **ezt Roland 2026-08-26-án eldöntötte: a 19. lépés kiesik, ld. ott**. A lenti számozás megmarad, mert több helyről
> hivatkozunk rá -- de a 2.2 szakasz javításai nélkül végrehajtva ez a lista vagy megáll félúton,
> vagy csendben árvát hagy.

A `pg_constraint` katalógusból mért teljes FK-gráf alapján -- **rossz sorrendben a törlés vagy
elakad (FK-violation, hangos, biztonságos), vagy CSENDBEN árvákat hagy, ha valamelyik oszlop
NULL-özható és nincs `ON DELETE` szabály** (a mért FK-k túlnyomó többsége `NO ACTION`, tehát alapból
FAIL-CLOSED -- ez jó hír, de a sorrendet még mindig be kell tartani, különben a terv első lépésénél
elakadunk).

1. **`support.ticket_message_attachment`** (a lemezen lévő fájlokat ELŐSZÖR olvassuk ki, ld. 3. szakasz, MIELŐTT bármit törlünk)
2. **`support.ticket_message`** -- vagy hagyatkozunk a `ticket` törlésének CASCADE-jára (1+2 automatikusan megy a 8. lépéssel), a sorrend csak akkor számít, ha valaki ÖNÁLLÓAN akarja törölni ezeket előbb
3. **`billing.settlement_allocation`**
4. **`billing.billing_item`**
5. **`billing.monthly_hour_override`**
6. **`billing.invoice`** (csak a teljesítés-alapú sorok -- ld. 1. szakasz nyitott kérdése)
7. **`billing.performance_certificate`**
8. **`billing.settlement`**
9. **`billing.worklog_manual_split`**
10. **`billing.supplier_settlement`**
11. **`project.worklog`** (a fenti összes rá mutató tábla után -- worklog-ra mutat: settlement_allocation már törölve, manual_split már törölve, supplier_settlement már törölve, settlement már törölve, ticket -- ha még nem CASCADE-elt, azt is előbb)
12. **`billing.billing_group_member`**, majd **`billing.billing_group`** (Roland végleges döntése: megy -- ide kerül, mert `billing_group`-ra mutat a settlement_allocation(3.), invoice(6.), performance_certificate(7.) ÉS a worklog(11.) is (`id_m_billing_billing_group`/`id_m_billing_billing_group_supplier`) -- ezeknek MIND törölve kell lenniük előbb, ezért ez a lépés csak a 11. UTÁN jöhet, nem korábban)
13. **`support.ticket`** (CASCADE-eli a message/attachment sorokat, ha még megvannak)
14. **`iam.project_access`**
15. **`project.project_member`** (ÉLŐ tábla -- 4 REST-modul olvassa/írja: restOperityWorklog, restOperityProject, restOperityStaff, restOperitySupport; ez dönti el, ki vehet fel órát/ticketet egy projektre). **`project.project_person` KIVÉVE a sorrendből -- MÉRVE, van rá ok:** `project.project_person`-t **NULLA helyen olvassa/írja a jelenlegi PHP-kód** (ez a negatív állítás pozitív kontrollal együtt mérve: UGYANAZZAL a kereséssel a testvér-táblára, `project_member`-re, 4 találat jön -- tehát a keresési módszer maga működik, a 0 nem vak grep). **ÉS a tábla sorszáma is 0** (`SELECT count(*) FROM project.project_person` -- külön leellenőrizve, nem a korábbi mérésre hagyatkozva). Egy 0 soros, 0 kódhivatkozású táblán nincs mit törölni -- ezért ez a lépés a sorrendből kikerül, nem azért mert nem számít, hanem mert nincs tartalma, amin végrehajtható lenne.
16. **`project.bill_rate`** (mindkét sor MEGY -- ld. 1. szakasz, MÉRVE sor-szinten), **`project.cost_rate`** (6 sor MARAD, 2 sor MEGY -- ld. 1. szakasz, MÉRVE sor-szinten), **`project.hour_multiplier`** (minden sor MEGY, 0 sor ma)
17. **`project.project_task_type`** (projekt+feladattípus availability-junction -- a feladattípus MARAD, ez a sor megy)
18. **`project.project_customer`** (csak EZUTÁN -- minden rá mutató sor már törölve)
19. ~~**`project.project`**~~ -- **EZ A LÉPÉS KIESETT, ÉS SZÁNDÉKOSAN ITT HAGYOM A HELYÉT.**
    **Roland döntése, 2026-08-26:** *"projektek ne törlődjön igazad van"* és *"healzz2 maradjon
    mert az kell, csak a céghez rendelések nem kellenek nála"*. A `project.project` táblához
    **egyáltalán nem nyúlunk**: mind a 23 aktív projekt marad, a Healzz2 (`m_id=7`) is.
    **MIÉRT NEM EGYSZERŰEN TÖRÖLTEM KI A SORT:** a terv akkor íródott, amikor `project.project`
    **1** sort tartalmazott, és a `-> 0` ártalmatlannak látszott. Mire végrehajtásra került
    volna, Roland **22 további projektet** épített (Kocsiguru, Agora Intézet, Prima Medica,
    XMED, IT Pro Health...), és ugyanaz a `-> 0` már az egészet vitte volna. Egy indoklás nélkül
    hiányzó lépés holnap úgy néz ki, mintha kimaradt volna -- pontosan az a hibaosztály, amit a
    2.2 (B) lelet talált a `support.api_client`-nél.
    **A Healzz2-fa kérdése (EESZT/Labor átszülőzése) ezzel TÁRGYTALAN** -- a fa érintetlen marad.
    Amit Roland kért, azt a **18. lépés** (`project.project_customer`) intézi: a projekt megmarad,
    csak az ügyfél-hozzárendelése szűnik meg.
20. **`iam.password_reset_mail_outbox`** (független az összes fentitől, bármikor mehet)

**A `billing.subscription*` lánc VÁLTOZATLAN marad a fenti 20 lépés egyikében sem** -- ez a
0. szakasz mérésének a következménye, nem feltételezés.

### 2.1 Ellenőrző lekérdezés MINDEN lépés UTÁN (marveen kikötése, 2026-08-25 22:2x)

A 20 lépés SORRENDJE önmagában nem elég -- a `NO ACTION` FK-k ugyan hangosan megállítanak egy
ROSSZ sorrendű törlést, de nem mondják meg, hogy egy JÓ sorrendű lépés ténylegesen célba ért-e
(pl. egy elgépelt `WHERE`, egy nem commitolt tranzakció, vagy egy megszakadt futás). Ezért minden
lépés UTÁN, mielőtt a következőre lépnénk, futtatni kell a hozzá tartozó ellenőrzést -- ha egy
lépés eredménye nem egyezik a várttal, MEGÁLLNI, nem továbblépni.

| # | Tábla | Ellenőrzés a lépés UTÁN | Elvárt eredmény |
|---|---|---|---|
| 1 | `support.ticket_message_attachment` | `SELECT count(*) FROM support.ticket_message_attachment;` | 0 (a `sys__files` sorokat/fájlokat NEM itt kezeljük, ld. 3. szakasz -- ez csak a hivatkozó sor) |
| 2 | `support.ticket_message` | `SELECT count(*) FROM support.ticket_message;` (ha önállóan futtattuk, nem a 12. lépés CASCADE-jával) | 0 |
| 3 | `billing.settlement_allocation` | `SELECT count(*) FROM billing.settlement_allocation;` | 0 |
| 4 | `billing.billing_item` | `SELECT count(*) FROM billing.billing_item;` | 0 |
| 5 | `billing.monthly_hour_override` | `SELECT count(*) FROM billing.monthly_hour_override;` | 0 |
| 6 | `billing.invoice` | `SELECT count(*) FROM billing.invoice;` (Roland VÉGLEGES döntése után: MIND a 7 sor megy, teljesítés- és előfizetés-alapú egyaránt) | 0 -- **ha ez a szám NEM nulla, de a `WHERE id_m_project_project_customer IS NOT NULL` részhalmaz igen, az azt jelenti, hogy csak a teljesítés-alapú ág futott le -- MEGÁLLNI, mert Roland kifejezetten MINDET kérte, nem csak azt a felet** |
| 7 | `billing.performance_certificate` | `SELECT count(*) FROM billing.performance_certificate;` ÉS `SELECT count(*) FROM billing.subscription_period WHERE id_performance_certificate IS NOT NULL;` | mindkettő 0 -- a második azt igazolja, hogy egyetlen MEGTARTOTT előfizetés-időszak sem maradt árva hivatkozással a törölt igazolásokra (0. szakasz elméleti kockázata) |
| 8 | `billing.settlement` | `SELECT count(*) FROM billing.settlement;` | 0 |
| 9 | `billing.worklog_manual_split` | `SELECT count(*) FROM billing.worklog_manual_split;` | 0 |
| 10 | `billing.supplier_settlement` | `SELECT count(*) FROM billing.supplier_settlement;` | 0 |
| 11 | `project.worklog` | `SELECT count(*) FROM project.worklog;` | 0 |
| 12 | `billing.billing_group_member` / `billing.billing_group` | `SELECT count(*) FROM billing.billing_group_member;` ÉS `SELECT count(*) FROM billing.billing_group;` | mindkettő 0 |
| 13 | `support.ticket` | `SELECT count(*) FROM support.ticket;` ÉS `SELECT count(*) FROM support.ticket_message;` ÉS `SELECT count(*) FROM support.ticket_message_attachment;` | mind 0 -- ha a 2. lépést kihagytad és a CASCADE-ra hagyatkoztál, itt derül ki, hogy tényleg lement-e |
| 14 | `iam.project_access` | `SELECT count(*) FROM iam.project_access WHERE id_m_project_project = ANY(<törölt project.project.m_id lista>);` | 0 (ma teljes táblás 0 sor van, tehát ez a lépés ma triviálisan teljesül) |
| 15 | `project.project_member` (a `project.project_person`-t a lépésből is kivettük -- 0 sor, 0 kódhivatkozás, ld. lépéssorrend 15. pontja) | `SELECT count(*) FROM project.project_member;` | 0 |
| 16 | `project.bill_rate` / `cost_rate` / `hour_multiplier` | `SELECT count(*) FROM project.bill_rate;` ÉS `SELECT count(*) FROM project.cost_rate WHERE id_m_project_project = 7;` (csak a "Healz2"-höz kötött override-ok) ÉS `SELECT count(*) FROM project.hour_multiplier;` | `bill_rate` 0 (mindkét sor megy), a `cost_rate`-es szűkített lekérdezés 0 (a 2 Healz2-override elment), **DE a teljes `SELECT count(*) FROM project.cost_rate;` eredménye 6 marad -- ha ez 0-ra esik, TÚL SOK sort töröltünk, MEGÁLLNI**, `hour_multiplier` 0 |
| 17 | `project.project_task_type` | `SELECT count(*) FROM project.project_task_type;` | 0 |
| 18 | `project.project_customer` | `SELECT count(*) FROM project.project_customer;` ÉS egy `LEFT JOIN`-os árva-kereső az ÖSSZES, project_customer-re mutató táblára (a fenti 1--17. lépés táblái) | 0, és az árva-kereső üres eredményt ad |
| 19 | `project.project` -- **NEM TÖRLÜNK, csak ELLENŐRZÜNK** | `SELECT count(*) FROM project.project WHERE m_active;` | **23 -- VÁLTOZATLAN.** Itt a `0` nem cél, hanem RIASZTÁS: ha ez a szám csökken, valami olyat törölt, amit Roland kifejezetten megtartani kért. A saját 2.2 (C) figyelmeztetésem alkalmazása: a `0` maga vált veszéllyé, ezért nem-nulla a várt érték, és azt is ellenőrizni kell |
| 20 | `iam.password_reset_mail_outbox` | `SELECT count(*) FROM iam.password_reset_mail_outbox;` | 0 |

**Ha bármelyik sor nem a várt eredményt adja: MEGÁLLNI azon a lépésen, nem folytatni a
sorrendben.** Egy elakadt lépés után enélkül nem lehetne tudni, meddig jutott a végrehajtás.

### 2.2 A PRÓBA-FUTÁS LEFUTOTT, ÉS A FENTI SORREND NEM MŰKÖDIK (tars, 2026-08-26 05:4x)

**Klón forrása: az ÉLES `operity_hu`** (nem a friss mentés). A kettő ma nulla különbséget mutat,
de a kettőnek külön jelentése van: az élesből klónozott próba a VALÓDI mai állapotot méri, a
mentésből klónozott azt, amire a háló visszaállítana. A takarítás az élesen fog futni.

Script: `~/Sites/_marveen/operity-purge-rehearsal-20260826.sh` -- **szándékosan NEM a repóban**,
és nem alakítható éles törlő-scriptté egy kapcsolóval: a cél-DB nevének a próba-mintát kell
követnie, nem lehet `operity_hu`, és minden törlő-tranzakció ELSŐ utasítása egy
`RAISE EXCEPTION` guard a `current_database()`-re -- a védelem abban a tranzakcióban ül, amelyik
törölne, nem a shellben.

**Végeredmény: 36 PASS / 0 FAIL, a 19. lépés kihagyásával** -- de csak KÉT JAVÍTÁS UTÁN.

#### (A) A SORREND HIBÁS -- a 8. lépésen elakad

Az első futás itt állt meg:

```
ERROR: update or delete on table "settlement" violates foreign key constraint
       "worklog_id_settlement_fkey" on table "worklog"
```

**Az FK iránya fordított ahhoz képest, amit a terv feltételez.** A 11. lépés saját indoklása azt
mondja, "settlement már törölve" -- de `project.worklog.id_settlement -> billing.settlement`
(`NO ACTION`), tehát amíg egyetlen worklog-sor mutat egy settlementre, az a settlement NEM
törölhető. Ugyanez áll a `supplier_settlement`-re (`worklog.id_supplier_settlement`).

A `project.worklog`-ra viszont CSAK kettő mutat: `worklog_manual_split` és `settlement_allocation`.
**A javított sorrend** (mérve, végigfut):

> ... 7) `performance_certificate` → **`worklog_manual_split`** → **`project.worklog`** →
> **`billing.settlement`** → **`billing.supplier_settlement`** → 12) `billing_group`...

A `NO ACTION` itt végig fail-closed: rossz sorrendben hangosan megáll, nem hagy árvát. Az éles
futás tehát **nem tett volna kárt, de nem is jutott volna végig.**

#### (B) EGY TÁBLA KIMARADT A LÉPÉSSORRENDBŐL -- és a hiány CSENDES lett volna

`support.api_client`: az **1. szakasz** felsorolja (1 sor, MEGY, Roland végleges döntése), a
**2. szakasz 20 lépése viszont sehol nem törli.**

És ez nem akadt volna el: a terv lépései a verziózott táblák ADAT-sorait ürítik, a `m.*`
mester-sorokat nem -- az `api_client` FK-ja viszont a MESTERRE mutat
(`m.project_project_customer`). Maradt volna egy sor, ami egy már nem létező project_customer-re
hivatkozik. Pontosan az az eset, amitől a 2. szakasz óv ("CSENDBEN árvákat hagy"), csak éppen a
saját lépéslistájában.

**Amit ez módszertanilag mond:** a kézzel írt tábla-listás árva-kereső nem talált semmit, mert az
`api_client` nem volt rajta a kézi listán. A `pg_constraint`-ból SZÁRMAZTATOTT kereső (minden FK,
ami `m.project_project_customer`-re mutat -- ma 8 oszlop, pozitív kontrollal mérve) találta meg.
Egy kézi lista pontosan azt a táblát hagyja ki, amelyik hiányzik.

#### (C) A 19. LÉPÉS HATÁSKÖRE ELAVULT -- ROLAND DÖNTÉSE, a próba itt MEGÁLLT

A terv `project.project -> 0`-t ír elő, mert a megírásakor **1** sor volt. Ma az élesen:

| | akkor | most |
|---|---|---|
| aktív projekt | 1 | **23** |
| ebből a terv eredeti célpontja (Healzz2, `m_id=7`) | 1 | 1 |
| ebből Roland azóta épített projektje | 0 | **22** |

A `-> 0` szó szerinti végrehajtása Roland teljes, éjjel felépített projekt-struktúráját vinné
(Kocsiguru, Agora Intézet, Prima Medica, XMED, IT Pro Health...).

**És a szűkített változat sem triviális:** a Healzz2 (`m_id=7`) mostanra beépült ebbe a fába --
**szülője** IT Pro Health (`m_id=87`), **gyerekei** EESZT (`m_id=78`) és Labor (`m_id=79`), mind
Roland új projektjei. A `parent_project_mid` FK `NO ACTION`, tehát a törlés vagy elakad, vagy
valaki "megjavítja" cascade-del, és akkor csendben viszi a két gyereket is.

**Két kérdés Rolandnak, és egyiket sem döntöm el:**
1. A 19. lépés csak a Healzz2-t (`m_id=7`) vigye? Akkor az ellenőrző lekérdezés elvárt értéke NEM
   0, hanem **22 megmaradt aktív projekt** -- a `0` maga vált veszéllyé.
2. Mi legyen EESZT-tel és Laborral? Átszülőzés a Healzz2 saját szülője (IT Pro Health, 87) alá,
   gyökérré tétel, vagy ők is mennek? Ez az ő adata, nem teszt.

#### A TELJES PRÓBA LEFUTOTT -- 40 PASS / 0 FAIL, MIND A 20 LÉPÉS (tars, 2026-08-26 06:1x)

Roland 19. lépésre vonatkozó döntése után a próba újra végigfutott, **mind a húsz lépéssel**
(19 törlő + a 19. helyén álló ellenőrzés), `exit 0`. Ami a 19. lépés helyén mérve lett:

- `project.project` **változatlan, 23 aktív** -- itt a `0` már riasztás lenne, nem cél,
- a **Healzz2 (`m_id=7`) megmaradt**, ahogy Roland kifejezetten kérte,
- a **gyerekei is megmaradtak** (EESZT, Labor) -- az átszülőzés kérdése tárgytalan,
- és amit Roland kért: **a Healzz2-höz már nincs ügyfél-hozzárendelés** (`project_customer` = 0).

Az utolsó pont a lényeg: a projekt megmaradt, csak a céghez rendelése szűnt meg. Ezt külön
állítom, mert a "nem nyúltunk hozzá" is állítás, és mérés nélkül csak remény.

#### Ami MÉG kiderült, kisebb súllyal

- **`iam.password_reset_mail_outbox` ma 2 sor, nem 1.** Nem hatáskör-kérdés (mind megy), de a
  terv száma elavult, és a második sor lehet valódi, nem a teszt-levél.
- **A `m.*` mester-sorok túlélik a tervet.** Törlés után `m.project_project_customer` 2 sor,
  `m.project_project` 23 sor marad. A terv erről nem rendelkezik -- nem hiba, de egy későbbi
  olvasó azt hiheti, a tábla "eltűnt".
- **Negatív kontroll zöld:** `billing.subscription` (9) és `subscription_period` (0)
  változatlan, `crm.company` (29 verziósor), `crm.contact` (1), a feladattípus-katalógus és a
  `staff.person` megmaradt. A 0. szakasz "az előfizetés-lánc független" állítása eddig
  kód-olvasásból jött; most VÉGREHAJTÁS UTÁN is mérve van.

---

## 3. A lemezen lévő fájlok -- a DB-sor törlése NEM viszi a fájlt

Mérve: a csatolmány-feltöltés (`restOperitySupport::ticketMessageAttachmentUpload()`) a fájlt a
`components/upload/php/upload.php::saveFile()`-on át menti, ami a `sys__files` táblába ír egy
sort, a TÉNYLEGES bájtokat pedig ide teszi:

```
templates/<TEMPLATEFOLDER>/<fileStorage config>/uploaded/<md5 első 2 karakter>/<md5 köv. 2 karakter>/<fájlnév>
```

A `support.ticket_message_attachment` sor törlése (akár CASCADE-del) **csak a hivatkozást törli
mind a `ticket_message_attachment`, mind a `sys__files` sorból** -- de a `sys__files` maga NEM
CASCADE-el semmire, tehát:
- **4 db `ticket_message_attachment` sor, 3 db EGYEDI `sys__files` sor mögötte** (mérve: `count(DISTINCT id_sys__files)` = 3, tehát legalább egy fájl duplikáltan hivatkozott vagy checksum-dedupolt).
- A `sys__files` sorok törlése KÜLÖN lépés (nincs a fenti 19 pontban, mert ez Roland négy pontja közül nem esett bele explicit-en -- **BIZONYTALAN, jelzem**).
- **A LEMEZEN LÉVŐ FÁJL a `sys__files` sor törlése UTÁN is a helyén marad**, hacsak nem futtatunk egy KÜLÖN, fájlrendszer-szintű törlést is a fenti útvonalakon. Ez NEM SQL-lel oldható meg, PHP/shell szkript kell hozzá, ami a törölt `sys__files.id`-khez tartozó tényleges elérési utat felépíti (`getFolderPath()` logikája szerint) és `unlink()`-eli.
- **DÖNTÉS (marveen, 2026-08-25 22:2x): a `sys__files` sorokat és a hozzájuk tartozó fájlokat KÜLÖN, VÉGREHAJTÁS UTÁNI lépésben kezeljük.** Indok: a fenti 19 lépés DB-tranzakcióban gondolkodik (egy lépés vagy teljesen lefut, vagy `ROLLBACK`-kal visszavonható) -- a fájlrendszer NEM ilyen. Egy fél-sikeres fájltörlés (néhány `unlink()` lefut, a többi nem, pl. jogosultsági hiba vagy megszakítás miatt) nem görgethető vissza a DB-vel EGYÜTT egyetlen tranzakcióban -- a DB-oldal és a fájlrendszer-oldal két KÜLÖN, egymástól függetlenül igazolható lépés kell legyen, külön ellenőrzéssel mindkettőn.

---

## 4. Visszaállíthatóság

Roland mentést készített a lokális DB-ről. **Ez a terv erre a mentésre támaszkodik mint
biztonsági hálóra -- de a mentés MEGLÉTE nem azonos a mentés HASZNÁLHATÓSÁGÁVAL.**

**Kötelező lépés VÉGREHAJTÁS ELŐTT (nem ennek a tervnek a része, hanem előfeltétele):**
- a mentést egy KÜLÖN, ideiglenes adatbázisba vissza kell tölteni,
- és le kell futtatni rajta legalább egy alap-ellenőrzést (pl. `SELECT count(*) FROM project.worklog` egyezik-e a fenti 1. szakasz méréseivel, `psql` kapcsolódik-e, az alkalmazás be tud-e jelentkezni ellene) --
- **PRÓBÁLNI kell a visszatöltést, nem FELTÉTELEZNI, hogy működik.** (Ugyanaz a fegyelem, amit ma a fleet több memória-bejegyzése is rögzít: egy "van mentés" állítás önmagában nem bizonyítja, hogy a mentés helyreállítható -- ld. a session korábbi "backup-can-preserve-the-empty-state" és "rollback-erases" tanulságait, ugyanaz az elv itt is érvényes.)

Ez a próba-visszatöltés NEM ennek a tervnek a felelőssége végrehajtani -- de a végrehajtási lépés
(amikor arra sor kerül) csak AZUTÁN induljon, hogy ez megtörtént és sikeres volt.

---

### 4.1 A próba-visszatöltés MEGTÖRTÉNT -- és egy DÖNTÉST igénylő leletet hozott (tars, 2026-08-26 05:0x)

**Harness:** `modules/_system/tests/verify_backup_restore.sh` (main, `5080d71d`) -- megismételhető,
nem egyszeri terminál-futás, mert a válasz LEJÁR: egy ma megfelelő mentés holnap már elavult.

**Mért mentés:** `~/Sites/_marveen/operity-backup-elott-modelb-20260825-1010.sql`
(1 047 385 bájt, készült **2026-08-25 10:09**).

**A VISSZATÖLTÉS MŰKÖDIK. 25 PASS / 0 FAIL.** Amit ez konkrétan jelent:
- a visszatöltés nulla SQL-hibával lefutott egy külön, üres adatbázisba,
- a sorszámok **mind a 17 megmért táblán egyeznek** a fenti 1. szakasz méréseivel (tehát ez a
  mentés tényleg azt az adatot hordozza, amire a terv hálóként számít -- nem egy másik,
  üresebb pillanatot ugyanabból a DB-ből),
- nem-üres tartalom-kontroll három táblán (a sorszám egyezhetne üres sorokkal is),
- és az **alkalmazás be tud jelentkezni** a visszatöltött adatbázisba, plusz egy REST
  `company-list` 200-at ad rajta nem-üres eredménnyel. Nem csak "a psql kapcsolódik".

**DE -- ÉS EZ ROLAND DÖNTÉSE, NEM AZ ENYÉM -- A MENTÉS NEM A MAI ÁLLAPOT HÁLÓJA:**

| | mentés (08-25 10:09) | éles most (08-26 05:0x) |
|---|---|---|
| lefutott migrációk | 170 | **180** |
| `iam.password_reset_mail_outbox` tábla | **nem létezik** | létezik (a tervben szerepel!) |
| `project.project` sorok (minden verzió) | 1 | **30** |
| `sys__langpack` sorok | 2002 | 2092 |

Vagyis ha az éles takarítás elromlana és EZT a mentést töltenénk vissza, nem a takarítás előtti
állapotot kapnánk vissza, hanem **2026-08-25 reggel 10 óráét**: elveszne 10 migráció (köztük a
mai al-jegy/task_type séma és a jelszó-reset outbox), és elveszne **Roland saját, azóta felépített
projekt-fája** (1 -> 30 verziósor). A `password_reset_mail_outbox` esete a legélesebb: a terv
egyik törlendő tétele egy olyan táblában van, ami ebben a mentésben **nem is létezik**.

**KÖVETKEZMÉNY, egy mondatban:** a visszatöltés mint MECHANIZMUS bizonyítottan működik, de ez a
KONKRÉT fájl nem alkalmas a ma esedékes takarítás hálójának. **Az éles végrehajtás előtt
közvetlenül FRISS mentést kell készíteni, és a fenti harnesst arra újra le kell futtatni** --
ekkor a 4. szakasz szám-táblája nulla különbséget kell mutasson.

A 6. szakasz 1. lépése ezzel **teljesítve van mint eljárás**, de a 3. lépés (GO kérése) addig
nem jöhet, amíg a friss mentésen is zöld nem lett.

**A harness azóta KAPU, nem jelentés (`3b50bc5f`).** Az első futás 25 PASS / 0 FAIL-t írt ki
ugyanarra a mentésre, amit ugyanaz a futás nyilvánított alkalmatlannak -- a két állítás egymás
mellett állt, és a zöld fejléc volt a hangosabb. Most a séma-kor **assert**, alapból fail-closed:
a fenti mentésen `25 PASS / 2 FAIL`, exit 1. Szándékosan régi mentés vizsgálatához
`RP_ALLOW_STALE=1` (ekkor a különbség jelentve van, a futás **exit 3** -- soha nem 0, hogy egy
elnéző futás ne olvasódhasson előfeltétel-igazolásnak).

**Vagyis a végrehajtás előtti ellenőrzés egyetlen parancs, és nem lehet félreolvasni:**
`bash modules/_system/tests/verify_backup_restore.sh <friss-mentes.sql>` -- exit 0 nélkül nincs GO-kérés.

---

### 4.2 A FRISS MENTÉS ÁTMENT A KAPUN (tars, 2026-08-26 05:1x) -- a 6/1. lépés LEZÁRVA

Roland `~/Sites/o.sql.gz` (179 722 bájt, készült **2026-08-26 05:01**), kicsomagolva a
scratchpadbe, a próba után törölve.

**`27 PASS / 0 FAIL`, és a KILÉPÉSI KÓD `0`** -- külön megmérve, nem a fejlécből következtetve,
mert a kapu maga a kilépési kód: 0 = előfeltétel igazolva, 1 = megmérve és nem állja meg,
3 = engedménnyel futott.

A séma-kor most **nulla különbség**, szemben a 4.1-ben mért állapottal:

| | előző mentés (08-25 10:09) | **friss (08-26 05:01)** | éles most |
|---|---|---|---|
| lefutott migrációk | 170 | **180** | 180 |
| `iam.password_reset_mail_outbox` | nem létezik | **létezik** | létezik |
| `project.project` (összes verzió) | 1 | **30** | 30 |
| `sys__langpack` | 2002 | **2092** | 2092 |

Mind a 17 tábla sorszáma egyezik, a nem-üres tartalom-kontroll három táblán zöld, és az
alkalmazás **be tud jelentkezni** a visszatöltött adatbázisba (plusz REST `company-list` 200,
nem-üres eredménnyel).

**Ezzel a 6. szakasz 1. lépése LEZÁRVA.** Következik a 2. lépés: a 20 lépés végigfuttatása a
KLÓNON, a 2.1 szakasz ellenőrző lekérdezéseivel minden lépés után. A 3. lépés (GO kérése
Rolandtól) továbbra is **külön, kifejezett jóváhagyás**, és csak a (2) tiszta lezárása után jöhet.

**FIGYELEM a mentés érvényességére:** ez a zöld erre a fájlra és a mérés PILLANATÁRA szól. Ha
Roland az éles végrehajtásig még dolgozik a rendszerben, a mentés újra elavul -- a kaput
közvetlenül a végrehajtás előtt újra le kell futtatni.

---

## 5. Nyitott kérdések állapota -- LEZÁRVA (2026-08-25 23:0x frissítés)

**Roland mind a négy kérdésre végleges döntést hozott, a tervben NULLA nyitott pont maradt:**
1. `billing.invoice` -- MIND a 7 sor megy (előfizetés-alapú is).
2. `project.bill_rate` / `project.cost_rate` -- Roland állítása ("felhasználóhoz vannak beállítva") sor-szinten MÉRVE, és SZERKEZETILEG csak részben lehetett igaz: `bill_rate`-en NINCS is személy-mező, tehát az állítás erre a táblára nem is értelmezhető -- mindkét sora project_customer-kötött, MEGY. `cost_rate` 8 sorából 6 tisztán személy-alapú (MARAD), 2 a törlődő "Healz2" projekthez kötött override (MEGY, az egyik Roland saját sora) -- a pontos megosztás fent (1. szakasz) és a 2.1 ellenőrző táblában (16. sor) áll.
3. `billing.billing_group` / `billing_group_member` -- Roland VÉGLEGES döntése ("számla megosztási arány törölhető") a mért tartalom ismeretében: MEGY. Bekerült a törlési sorrendbe (12. lépés).
4. `support.api_client` -- MEGY, teszt fiók, nincs valós integráció.

**Végrehajtási részletek (nem Roland-döntés):**
5. `sys__files` + lemezen lévő fájlok -- marveen döntése: külön, végrehajtás UTÁNI lépés (ld. 3. szakasz indoklása).
6. `project.project_person` vs `project.project_member` -- a lépéssorrendből (15. pont) KIVÉVE: MÉRVE, hogy 0 sort tartalmaz ÉS 0 helyen hivatkozza a jelenlegi PHP-kód (pozitív kontrollal, ugyanaz a keresés a `project_member`-re 4 találatot ad).

**A TERV EZZEL TELJES: nincs benne se nyitott kérdés, se jelölt bizonytalanság.**

---

## 6. Végrehajtás -- MI JÖN EZUTÁN, és mi NEM (marveen kikötése, 2026-08-25 23:1x)

**A terv végrehajtása visszafordíthatatlan. Ez már más műfaj, mint a tervezés.**

- **NEM indul el ma este.**
- **NEM készül hozzá futtatható törlő-script sem ma, sem addig, amíg az alábbi (1)-(2) lépés nem
  zárult sikeresen.** Egy kész script mellett a kérdés már nem az, hogy "mit törlünk", hanem hogy
  "elindítsuk-e azt, ami készen áll" -- a kettő között az a különbség, hogy melyiket lehet még
  meggondolni.

**Holnap, ebben a sorrendben:**
1. Roland mentésének visszatöltése egy KLÓNBA, és annak BIZONYÍTÁSA, hogy a visszatöltés
   ténylegesen működik (nem csak feltételezve, ld. 4. szakasz) -- kapcsolódás, alap-számok
   egyezése, alkalmazás-szintű bejelentkezés.
2. A fenti 20 lépés végigfuttatása a KLÓNON, a 2.1 szakasz ellenőrző lekérdezéseivel EGYÜTT,
   minden lépés után.
3. **CSAK ha mind a (1), mind a (2) tiszta**, kérünk Rolandtól GO-t az éles végrehajtásra --
   ez egy KÜLÖN, kifejezett jóváhagyás, nem ennek a tervnek a jóváhagyásából következik automatikusan.


---

## 7. VÉGREHAJTVA -- mi ment, mi maradt (tars, 2026-08-26)

**Mentés:** `/Users/rolandsulcz/Sites/_marveen/operity-elott-purge-20260826-0538-8310.sql`
(1 091 254 bájt, 237 COPY-blokk, `pg_dump rc=0`). Időbélyeg és cél a névben, nem írt felül semmit.
A kapu **exit 0**-t adott rá, tehát a háló nem feltételezés: visszatölthető, séma-kora nulla, és az
alkalmazás be tud lépni a visszatöltött adatbázisba.

**Induló-állapot kapu (a végrehajtó script saját előfeltétele):** mind a 12 kiinduló sorszám
egyezett azzal, amin a próba futott. Ha bármelyik elmozdult volna, a script **nem törölt volna
semmit** -- a próba akkor egy másik halmazon bizonyított volna.

**A két próba-lelet elsült a helyén:** a `project.worklog` a két settlement-tábla **előtt** ment
(a terv eredeti sorrendje itt akadt volna el), és a `support.api_client` is lement (a húsz
lépésből kimaradt). A 19. lépés nem törölt, hanem ellenőrzött.

### MI MENT
`worklog` 0 · `ticket` 0 (+ message, attachment) · `invoice` 0 · `settlement` 0 ·
`settlement_allocation` 0 · `performance_certificate` 0 · `billing_group(_member)` 0 ·
`project_customer` 0 · `project_member` 0 · `project_task_type` 0 · `bill_rate` 0 ·
`hour_multiplier` 0 · `api_client` 0 · `password_reset_mail_outbox` 0 ·
`cost_rate` a Healzz2-höz kötött 2 override.

### MI MARADT -- ezt fogja Roland megnyitni
**23 aktív projekt** (Kocsiguru, Agora Intézet, Prima Medica, XMED, IT Pro Health, az ERP-fa, és a
**Healzz2** a két alprojektjével: EESZT, Labor) · **9 előfizetés** · **29 `crm.company`** sor ·
`crm.contact` · **11 aktív `staff.person`** · **7 feladattípus** · **6 személy-alapú `cost_rate`**.

A Healzz2 megmaradt, csak az ügyfél-hozzárendelése szűnt meg -- pontosan Roland kérése.

### Alkalmazás-szintű visszamérés az ÉLES `:8890`-en, a törlés UTÁN
`login OK` · `project-list` 200 / 23 sor · `company-list` 200 / 12 sor · `person-list` 200 / 10 sor ·
`ticket-list` **200 / 0 sor** -- üres listaként jön vissza, nem hibaként. Nem csak a számok
stimmelnek: az alkalmazás működik a kitakarított adaton.

---

## 8. AMIVEL EZ A TERV NEM SZÁMOLT: a verify-harnessek fixtúrái (tars, 2026-08-28)

A purge helyesen futott le, és az alkalmazás működik a kitakarított adaton (7. szakasz).
Két nappal később viszont **case több verify-harnessnél is adathibának látszó tüneteket
mért** -- üres `PC`/`TT` változók, kaszkádoló SQL-szintaxishibák, `worklog-create` 400 --,
és a jelentésében külön leletként vetette fel, hogy `project.worklog` **0 soros**.

Nem az volt. Pontosan a tervezett állapot: `worklog` 20 → 0, `ticket` 7 → 0,
`settlement` 2 → 0, tételes jóváhagyással (1. szakasz). **A hiba nem a purge-ben volt,
hanem abban, hogy a következményét senki nem írta le.** A következő ember a saját
munkáját kezdte hibáztatni, és időt költött egy nem létező adatvesztés kizárására.

### KÖTELEZŐ LÉPÉS MINDEN JÖVŐBELI PURGE-TERVBEN

A "mi megy / mi marad" tábla mellé kell egy szakasz: **mely harnessek építenek élő
tranzakciós adatra, és mi lesz velük.** A lista nem memóriából készül, hanem méréssel:

```bash
# a repo gyökeréből -- mely harnessek nyúlnak a purgeolandó táblákhoz, és
# LÉTREHOZZÁK-e a saját soraikat vagy csak VÁLASZTANAK a meglévők közül
for f in modules/*/tests/*.sh; do
  grep -qE "FROM (project\.worklog|support\.ticket|billing\.settlement)" "$f" || continue
  sel=$(grep -cE "SELECT.*FROM (project\.worklog|support\.ticket|billing\.settlement)" "$f")
  ins=$(grep -cE "INSERT INTO (project\.worklog|support\.ticket|billing\.settlement)" "$f")
  echo "$(basename $f): SELECT=$sel INSERT=$ins"
done
```

Mérés 2026-08-28-án, a 110 harnessen: **36 érinti** a purgeolt táblákat, és közülük
**12-ben `INSERT=0`** -- azok kizárólag a klónban MÁR OTT LÉVŐ sorokból válogatnak,
tehát egy purge után nincs miből (`verify_backup_restore`, `verify_manual_split_rest`,
`verify_financial_owner_gate`, `verify_tasks_new_button`, `verify_tig_pdf`,
`verify_project_scope_immutability`, `verify_ticket_and_tasktype_hierarchy`,
`verify_ticket_assign_gate`, `verify_ticket_update_field_errors`,
`verify_project_inactive_blocks_new_records`, `verify_worklog_cell_alignment`,
`verify_worklog_created_by_link`).

**A számokat ne vedd ítéletnek.** Ez a grep nem tudja megkülönböztetni, hogy egy `SELECT`
fixtúra-választás-e vagy assert (`count(*)` legyen 0), és egy `INSERT` sem garantálja, hogy
épp abból a táblából épít, amiből olvas. A lista **kiindulópont**: a döntéshez a 12-t egyenként
kell megnézni. Egyetlen parancs, ami újrafuttatható -- nem egy lista, ami elavul.

### AMIT A LISTÁVAL KEZDENI KELL, MÉG A PURGE ELŐTT

Harnessenként egy a három közül, leírva:

1. **Saját fixtúrát épít** (a purge nem érinti) -- nincs teendő.
2. **Élő sort választ, de tud sajátot építeni** -- át kell írni a purge ELŐTT, nem utána.
   Utána ugyanaz a munka, csak közben valaki adatvesztést gyanít.
3. **A premisszája szűnik meg** -- akkor nyugdíjazás, nem újratervezés: egy történelmi
   bizonyíték értéke a leírásában van, nem abban, hogy zöldre fut. A fájl maradjon a leírt
   bizonyítékával, de kerüljön ki a futtatható készletből.

   **ÉS IDE ÍRVA A SAJÁT HIBÁM, mert ez a három kimenet közül a legveszélyesebb.**
   Példaként eredetileg a két 2026-08-27-i membership-migrációs harness került ide
   (`verify_project_level_membership.sh`, `verify_project_member_frontend.sh`): egyirányú
   migrációt bizonyítanak, ami már lefutott éles adaton, tehát "nincs mit védeniük".
   **A példa MEGDŐLT, még aznap.** case megmérte: a harnessek élnek, újraépítve 22/22 és
   10/10 zölddel, és az egyikük nem is migráció-teszt, hanem valódi login + kattintás +
   screenshot UI-regresszió. A bukásuk oka egyetlen sor volt egy régi updatescriptben
   (`CREATE UNIQUE INDEX` `IF NOT EXISTS` nélkül -- a sweep 319 updatescriptből 30 ilyet
   talált), nem a "klónoz és újra-migrál" minta, amit kilenc másik harness ugyanígy használ
   gond nélkül. A rebuild ráadásul két ismeretlen hibát is felszínre hozott.

   Hogyan jutottam a téves diagnózisra: a harnessek **leírását** vettem át egy peertől, és
   arra hoztam döntést anélkül, hogy megnyitottam volna a fájlokat. Az érv jól hangzott, a
   koordinátor emiatt visszavonta a saját -- helyes -- ellenkező utasítását. Két egyetértő
   vélemény, amit egyikünk sem mért meg: az egyetértés megerősítésnek látszott, pedig
   ugyanaz a nem-mért feltevés volt kétszer.

   **Ezért marad itt a megdőlt példa, csere helyett:** a "megszűnt a premisszája" diagnózist
   MAGÁT is meg kell mérni. A másik két kimenetnél a tévedés ára fölösleges munka; itt
   működő, védelmet adó kódot dobsz ki, és a hiányát csak akkor veszed észre, amikor már
   nincs, aki jelezzen. Ha ehhez a ponthoz nyúlsz: nyisd meg a harnesst és futtasd le --
   mit állít valójában, és tényleg nincs-e már mit védenie.

### MIÉRT IDE, ÉS NEM KÜLÖN JEGYZETBE

Ez a szakasz szándékosan a purge-terv sablonjában áll, nem egy külön dokumentumban:
a következő purge-öt is ebből a fájlból fogja valaki elővenni, és egy külön jegyzet
pontosan ott lenne, ahol senki nem keresi. Ugyanaz az elv, amiért a `--check` kapu és nem
jelentés: a struktúra emlékezik, a szándék nem.
