# Hogyan járulhatsz hozzá a Marveen projekthez?

Örülünk, hogy érdeklődsz az AI csapat fejlesztése iránt! A következő lépésekkel tudsz csatlakozni:

- **Környezet beállítása:** Forkold a repót, majd futtasd a lokális telepítőt (`./install.sh`). A futtatáshoz szükséged lesz a megfelelő API kulcsokra (pl. Anthropic, Telegram bot token).
- **Branch-szabály:** A `develop` (és `main`) ágra KÖZVETLENÜL senki nem pushol. Minden új fejlesztés saját, beszédes nevű branch-en fut (pl. `feature/uj-mcp-connector` vagy `fix/telegram-hiba`), és Pull Requesten keresztül kerül be.
- **Új Skillek és Integrációk:** Ha új képességet adsz az ágenseknek, feltétlenül pótold a működés leírását a `docs/` mappában (pl. a `skill-factory.md` vagy új dokumentum formájában).
- **Tesztek futtatása:** A suite KÉT dolgot vár el, és egyik sem magától értetődő -- együtt egy órát is elvihetnek, ha nincs leírva:
  1. **Ne éles telepítésből futtasd.** A `npm test` szándékosan megtagadja a futást, ha a checkout mellett ott van a `store/` (élő adatbázis, tokenek), mert a suite ír a checkout alá. Használj git worktree-t: `git worktree add ~/Sites/_marveen/marveen-wt-<nev> -b <ag>`, majd ott `npm ci && npm test`.
  2. **Node 22, nem a legújabb.** A `better-sqlite3` natív modulhoz nincs prebuilt csomag Node 25-höz, és forrásból sem fordul le; a fordítás félúton elszáll. Válts nvm-mel: `export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"` a telepítés ÉS a futtatás előtt. (Ha a `npm ci` már lefutott Node 25-tel, töröld a `node_modules`-t, mielőtt újrapróbálod.)

- **Pull Request beküldése:** Nyiss PR-t a `develop` ág felé. A PR megnyitásakor automatikusan betöltődik a sablon (`.github/pull_request_template.md`); töltsd ki minden szakaszát, hogy a változtatásod egységesen, könnyen áttekinthetően legyen dokumentálva.

# How can you contribute to the Marveen project?

We are glad that you are interested in developing the AI team! You can join with the following steps:

- **Environment setup:** Fork the repo, then run the local installer (`./install.sh`). To run it, you will need the appropriate API keys (e.g. Anthropic, Telegram bot token).
- **Branch rule:** Nobody pushes DIRECTLY to `develop` (or `main`). Every new change runs on its own descriptively named branch (e.g. `feature/uj-mcp-connector` or `fix/telegram-bug`) and lands through a Pull Request.
- **New Skills and Integrations:** If you add a new skill to the agents, be sure to add a description of how it works in the `docs/` folder (e.g. in the form of `skill-factory.md` or a new document).
- **Running the tests:** The suite expects TWO things, neither of them obvious -- together they can cost you an hour if nobody wrote them down:
  1. **Do not run it from a live install.** `npm test` deliberately refuses when `store/` (live database, tokens) sits next to the checkout, because the suite writes under the checkout. Use a git worktree: `git worktree add ~/Sites/_marveen/marveen-wt-<name> -b <branch>`, then `npm ci && npm test` there.
  2. **Node 22, not the newest.** The `better-sqlite3` native module has no prebuilt package for Node 25 and does not compile from source either -- the build dies partway. Switch with nvm: `export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"` before BOTH the install and the run. (If `npm ci` already ran under Node 25, delete `node_modules` before retrying.)

- **Submit a Pull Request:** Open a PR against the `develop` branch. The template (`.github/pull_request_template.md`) loads automatically when you open the PR; fill in every section so your change is documented in a consistent, easy-to-review way.
