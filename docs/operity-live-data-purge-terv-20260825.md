# Operity -- éles adat-takarítás terve (op-live-data-purge-plan-20260825)

**Státusz: TERV, nem végrehajtás.** Ezen a dokumentumon kívül semmi nem futott éles adaton --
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
| `project.bill_rate` | 2 | ❓ **BIZONYTALAN, Roland listájában nem szerepelt kifejezetten.** A tábla `id_m_project_project`/`id_m_project_project_customer` mezője NULL-özható -- egy sor lehet projekt-specifikus (megy a projekttel) VAGY globális/csak-feladattípus-alapú (marad). A 2 meglévő sor projekt-kötött-e, azt a végrehajtás előtt külön SELECT-tel kell eldönteni sor szinten, nem táblaszinten. |
| `project.cost_rate` | 8 | ❓ **BIZONYTALAN, ugyanaz a minta.** `id_m_project_project` NULL-özható -- egy sor lehet egy MUNKATÁRS (marad) alapértelmezett órabére (projekt nélkül) VAGY egy adott projektre felülbírált sor. A 8 sorból melyik melyik, sor szinten dől el. |
| `project.hour_multiplier` | 0 | ✂️ MEGY -- `id_m_project_project` itt NOT NULL, tehát MINDEN sor projekt-kötött, nincs bizonytalanság. Ma 0 sor. |
| `iam.project_access` | 0 | ✂️ MEGY -- projekt-szintű hozzáférés-megadás, `id_m_project_project` NOT NULL. Ma 0 sor, de **ez egy JOGOSULTSÁG-tábla**, nem esett bele Roland eredeti listájába -- jelzem, mert egy MEGTARTOTT munkatárs jogosultsága függhetne tőle, ha lenne benne sor. |

### Számlázás/elszámolás-oldal (Roland: megy, plusz a ma esti kiegészítések)
| Tábla | Sorszám | Döntés |
|---|---|---|
| `billing.settlement` | 2 | ✂️ MEGY |
| `billing.settlement_allocation` | 5 | ✂️ MEGY (settlement-hez kötött) |
| `billing.billing_item` | 0 | ✂️ MEGY -- `id_m_project_project_customer` NOT NULL, minden sor project_customer-hez kötött |
| `billing.invoice` | 7 | ✂️ MEGY -- **de csak a `id_m_project_project_customer IS NOT NULL` (teljesítés-alapú) sorok kötelezően; az `id_subscription_period IS NOT NULL` (előfizetés-alapú) sorok STRUKTURÁLISAN függetlenek (ld. 0. szakasz).** Roland listája "számlák mennek"-et mond általánosan -- ha ez ELŐFIZETÉS-alapú számlákra is vonatkozik, azt KÜLÖN ki kell mondani, mert azok nem muszáj hogy menjenek. ❓ Ezt Roland pontosítsa. |
| `billing.performance_certificate` | 3 | ✂️ MEGY |
| `billing.supplier_settlement` | 0 | ✂️ MEGY (alvállalkozói elszámolás, Roland ma este jóváhagyta) |
| `billing.worklog_manual_split` | 0 | ✂️ MEGY (kézi bontás, Roland ma este jóváhagyta) |
| `billing.monthly_hour_override` | 0 | ✂️ MEGY (settlement-hez kötött) |
| `billing.billing_group`, `billing.billing_group_member` | 1 / 2 | ❓ **BIZONYTALAN, Roland listájában nem szerepelt.** A "közös számlázási csoport" (melyik cégek számláznak együtt) inkább ÜGYFÉL-konfiguráció, mint projekt-tranzakció -- de `id_m_staff_person`-re is mutat, ami MARAD. 1+2 sor, kicsi, de Roland döntse el kifejezetten. |

### Ticket-oldal (Roland: megy)
| Tábla | Sorszám | Döntés |
|---|---|---|
| `support.ticket` | 7 | ✂️ MEGY (teszt ticketek) |
| `support.ticket_message` | 7 | ✂️ MEGY -- `ON DELETE CASCADE` a ticket-re, tehát a ticket törlése AUTOMATIKUSAN viszi ezt is, külön lépés nem kell |
| `support.ticket_message_attachment` | 4 | ✂️ MEGY -- ugyanúgy CASCADE, **DE a lemezen lévő fájl NEM megy vele, ld. 3. szakasz** |
| `support.api_client` (projekt-kötött) | **1** | ❓ **KIEMELT FIGYELEM.** Egy ÉLŐ api_client sor `id_m_project_project_customer`-re mutat -- ez egy szűkített hatókörű API-kulcs egy adott projekt-ügyfélhez. Roland listájában NEM szerepelt az api_client. Ha ez egy VALÓS, használatban lévő integrációs kulcs, a project_customer törlése előtt Rolandnak tudnia kell róla -- vagy a kulcsot vissza kell vonni explicit, vagy a project_customer-t meg kell tartani alatta. **Ezt a project_customer törlés ELŐTT külön meg kell nézni, KI/MI ez a kulcs.** |

### Egyéb, Roland ma este jóváhagyott tételei
| Tábla | Sorszám | Döntés |
|---|---|---|
| `iam.password_reset_mail_outbox` | 1 | ✂️ MEGY -- ez pontosan a ma épített jelszó-reset teszt kimenő levele, ami a `body` mezőben **NYERS TOKENT** hordoz még ki nem küldött állapotban. Törlése biztonsági szempontból is helyes lépés éles indulás előtt. |

---

## 2. Törlési sorrend (FK-lánc szerint, gyermektől szülő felé)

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
12. **`support.ticket`** (CASCADE-eli a message/attachment sorokat, ha még megvannak)
13. **`iam.project_access`**
14. **`project.project_member`**, **`project.project_person`**
15. **`project.bill_rate`**, **`project.cost_rate`**, **`project.hour_multiplier`** (csak a projekt-kötött sorok -- ld. 1. szakasz nyitott kérdése a globális/projekt-specifikus szétválasztásról)
16. **`project.project_task_type`** (projekt+feladattípus availability-junction -- a feladattípus MARAD, ez a sor megy)
17. **`project.project_customer`** (csak EZUTÁN -- minden rá mutató sor már törölve)
18. **`project.project`** (csak EZUTÁN -- a `parent_project_mid` önhivatkozás miatt egy mélyebb fát BELÜLRŐL KIFELÉ kell törölni, ha valaha lesz alprojekt-adat; ma 1 sor, nincs fa)
19. **`iam.password_reset_mail_outbox`** (független az összes fentitől, bármikor mehet)

**A `billing.subscription*` lánc VÁLTOZATLAN marad a fenti 19 lépés egyikében sem** -- ez a
0. szakasz mérésének a következménye, nem feltételezés.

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
- **JAVASLAT (nem döntés): a `sys__files` sorokat és a hozzájuk tartozó fájlokat EGY KÜLÖN, later lépésben kezeljük**, miután a fenti 19 lépés lezajlott és a `ticket_message_attachment`-ből már nincs mire hivatkozni -- így a "melyik `sys__files` sor árva most" kérdés egyetlen tiszta lekérdezéssel (`LEFT JOIN` az összes hivatkozó táblával) megválaszolható VÉGREHAJTÁS UTÁN, nem előtte kell kitalálni.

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

## 5. Összefoglaló Rolandnak -- amit KIFEJEZETTEN el kell döntenie, mielőtt bármi fut

1. **`billing.invoice`**: az ELŐFIZETÉS-alapú (nem teljesítés-alapú) számlák is menjenek, vagy csak a teljesítés-alapúak? (0. szakasz -- strukturálisan függetlenek, tehát maradhatnának.)
2. **`project.bill_rate`** (2 sor) és **`project.cost_rate`** (8 sor): van köztük globális/munkatárs-alapértelmezett sor, ami MARADNA a projekt nélkül is? Ezt sor-szinten kell megnézni végrehajtás előtt.
3. **`billing.billing_group`** (1) / **`billing.billing_group_member`** (2): megy vagy marad?
4. **`support.api_client`** (1, projekt-kötött): mi ez a kulcs, aktív integráció-e -- ELLENŐRIZNI KELL, mielőtt a project_customer törlődik alóla.
5. **`sys__files`** + lemezen lévő fájlok: külön, végrehajtás UTÁNI lépésként kezeljük-e (javaslat), vagy legyen a fő tervben?
6. **`project.project_person`** vs **`project.project_member`**: a kettő ma ELTÉRŐ tábla ugyanahhoz hasonló névvel -- Roland/marveen tudjon róla, nehogy a jövőben összekeveredjenek.

Semmi a fentiek közül nem indul el, amíg ezekre nincs válasz.
