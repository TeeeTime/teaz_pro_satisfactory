# teaz_pro_satisfactory
Teaz Satisfactory, at `https://satisfactory.teaz.pro`: a production planner
for the game Satisfactory. Pick an item and get the whole production line as
a horizontal tree, from the miners and extractors on the left to one fully
loaded final machine on the right, with machine counts, clock speeds, power
and power shards. Every user keeps their own library of saved lines.

Monorepo: `frontend/` (Vue 3 + TypeScript) and `backend/` (Spring Boot, `pro.teaz:satisfactory`).

Stack, conventions, style guide and color tokens shared by every Teaz app
live in **`teaz_pro`**: start with `docs/TECH_STACK.md` there. This
README only covers what is specific to this app.

## How the planner works

All calculation happens in the frontend (`frontend/src/planner/`); the
backend only stores saved lines.

- **`plan.ts`** builds the tree from a `PlanConfig` (target item, recipe per
  item, clock settings, miner tier, node purities, input limits).
  - **Pure tree:** an intermediate used by two consumers gets two separate
    sub-chains, each in its own box.
  - **Raw extraction is shared:** each extracted resource (ores, water, oil,
    nitrogen) gets one extraction group with as few extractors as possible.
    Its output is split to every line that needs it, and the group sits in a
    column left of the tree. A raw resource made by a recipe (a Converter
    recipe, Unpackage Water) stays a normal per-line step.
  - **Output rate:** the `target` per minute typed in the Output section, or
    without one the base rate: one fully loaded final machine (100%, or the
    max clock when overclocking is on). Everything scales with it.
  - **Byproduct outputs:** each byproduct the line makes (Heavy Oil Residue
    from Plastic, ...) gets an output card in the final product's column, with
    its total rate and an edge from every step making it, plus what to do with
    it: sink it (with points/min), or for fluids store, package or use it. The
    Output section lists them too.
  - **Two overclock switches:** production machines (`overclock`, `maxClock`)
    and extractors (`extractOverclock`, `extractMaxClock`), each with its own
    max clock. Power shards are counted per switch and in total. Saves from
    before the split use their one setting for both.
  - **Per-step clock:** any step (one machine group, or an extraction group)
    can run at its own clock, 1-250%, set from the clock button on its card.
    Stored in `clocks`, keyed by the step's item path from the root
    (`"<root>><input>>..."`, or `"extract:<item>"`), so it survives recipe
    changes elsewhere in the line.
  - **Machine split:** each step gets full machines at the max clock, plus at
    most one partly loaded machine. That machine is underclocked and labelled
    on its card; overclocked machines show their power shards.
  - **Power:** `P × (clock/100)^1.321929`, the exponent from the game data.
  - **Input limits:** leaf rates are linear in the output, so the whole line
    scales to the tightest limit, up or down. That input is marked as the
    bottleneck. With a target set, limits only scale the line down. Each
    limited input shows how much of it the line uses.
  - **Maximize output** (`maximize`): a switch in the Output section that
    ignores the target and runs the line at whatever the input limits allow,
    with the recipes as they are. It doesn't change recipes; that's the
    separate recipe optimizer below. The target is kept, and typing a rate
    turns maximizing off. Without any limit it falls back to one machine.
  - **Recipe choice:** made per item, so it applies to every step making that
    item. If a choice would loop back into its own branch (Unpackage Fuel
    under Packaged Fuel), that step falls back to another recipe and says so.
- **`optimize.ts`**, "Choose most efficient recipes": picks, for every item,
  the recipe with the lowest cost per unit across its whole chain. Costs are
  relaxed repeatedly until stable, like a shortest-path search. Three goals:
  - **Fewest raw resources:** weighted by how scarce each resource is on the
    map; water counts as free.
  - **Fewest machines.**
  - **Lowest power.**

  Byproducts aren't credited, just as the tree doesn't feed them back.
- **`layout.ts`** positions the tree. Card heights are computed from content,
  with row heights mirrored in `PlanNodeCard.vue`. The root is anchored, so
  recipe changes don't move the view.
- **Narrow screens:** below 1000px of planner width the library and options
  panels are overlays with their own close button (Escape closes them too).
  Below 640px (phones) a new line opens on the final product at 80% instead
  of the whole tree, which would be too small to read or tap ("Fit" still
  shows all of it), and the recipe and clock pickers are bottom sheets. On
  the tree, a press on a card's button is a tap until it moves or a second
  finger joins; then it pans or pinches.
- **Resizing** (a phone turning, a panel opening): a view the user hasn't
  moved is redone for the new size; a moved one keeps its middle in the
  middle. Open pickers follow their button, or switch between popover and
  sheet (`composables/usePopover.ts`).
- Nitrogen comes from resource wells. The Resource Well Pressurizer's power
  isn't counted, because it depends on the well; the Totals section says so.

## Game data and icons

- `frontend/src/data/gamedata.json` is generated from the game's own data
  export (`CommunityResources/Docs/en-US.json` in the install folder): items,
  recipes including every alternate, buildings and extractor rates. After a
  game update:

  ```sh
  cd frontend
  npm run gamedata            # default Steam path; or: npm run gamedata -- "<path>/en-US.json"
  npm run icons               # downloads icons for new items only
  ```

- Icons in `frontend/public/icons/` (64 px, named by class name) come from
  the [Satisfactory Wiki](https://satisfactory.wiki.gg), licensed
  **CC BY-NC-SA 4.0**. The app credits them in the library panel, so keep
  that credit. A wiki file named differently from the item goes into
  `NAME_OVERRIDES` in `scripts/icons.mjs`.

## Running locally

```sh
cd backend && ./mvnw spring-boot:run
cd frontend && npm run dev
```

Or use the IntelliJ run configs in `.idea/runConfigurations/`:
**Backend (Spring Boot)**, **Frontend (npm run dev)** and
**Run All (Frontend + Backend)**. Locally, auth is mocked on both sides, so
no Keycloak is needed. The Vite dev server forwards `/api/*` to the backend
on `localhost:8080`, the same routing as in production.

- **No database install:** the backend uses a file-based H2 database in
  PostgreSQL mode (`backend/data/`, gitignored). Delete that folder for a
  fresh start.
- Backend port 8080 is also the default for other Teaz apps: only one of them
  can run locally at a time.

## Shared UI

`TopBar`, `useTheme()`, the theme tokens and every other shared component
come from **`teaz_pro_ui`** (`@teeetime/teaz-pro-ui`, pinned to a tag in
`frontend/package.json`). See `teaz_pro/docs/UI_LIBRARY.md`.

## Auth

- Frontend `frontend/src/auth/`: Keycloak (`.env.production`: `auth.teaz.pro`,
  realm `teazpro`, client `satisfactory`) in builds, mock user in `npm run dev`.
- Backend `backend/src/main/java/pro/teaz/satisfactory/security/`: Bearer JWT
  required with the `prod` profile, everything permitted otherwise.
  `CurrentUser` gives the owner of a request: the JWT `sub`.

Keycloak client setup: see the Auth section in `teaz_pro/docs/TECH_STACK.md`.

## API

All endpoints only see the calling user's own lines; another user's line
answers 404.

| Method | Path | What |
| ------ | ---- | ---- |
| GET | `/api/lines` | The user's lines (id, name, item, updatedAt), newest first. |
| GET | `/api/lines/{id}` | One line with its `config`. |
| POST | `/api/lines` | `{ name, config }` → saved line. `config.item` is required. |
| PUT | `/api/lines/{id}` | `{ name, config }` → overwrite. |
| DELETE | `/api/lines/{id}` | Delete. |

`config` is stored as opaque JSON (`PlanConfig` in `frontend/src/planner/plan.ts`).
Keep it backwards compatible: it lives in users' libraries. `normalizeConfig()`
fills in fields that older saves lack.

## Database

The app uses the shared Postgres server on the VPS (`/opt/teazpro/postgres`),
reached over the external Docker network `db`. It has its **own database
`satisfactory` and own user `satisfactory`**. Schema: Flyway migrations in
`backend/src/main/resources/db/migration`; Hibernate never changes it.

## Deployment

Once, on the Postgres server, in `/opt/teazpro/postgres` (replace the
password with a long random one, e.g. `openssl rand -hex 24`):

```sh
docker compose exec postgres psql -U postgres -c "CREATE ROLE satisfactory WITH LOGIN PASSWORD '<password>';"
docker compose exec postgres psql -U postgres -c "CREATE DATABASE satisfactory OWNER satisfactory;"
docker compose exec postgres psql -U postgres -c "REVOKE ALL ON DATABASE satisfactory FROM PUBLIC;"
```

Then `.env` next to `compose.yml` (gitignored):

```sh
SPRING_DATASOURCE_URL=jdbc:postgresql://postgres:5432/satisfactory
SPRING_DATASOURCE_USERNAME=satisfactory
SPRING_DATASOURCE_PASSWORD=<the password given to the satisfactory role>
```

And, as for every app:

```sh
git pull && docker compose up -d --build
```

`compose.yml` routes `satisfactory.teaz.pro` to the frontend (nginx) and
`satisfactory.teaz.pro/api/*` to the backend, via the shared Traefik
(network `proxy`, cert resolver `le`). The backend also joins the external
network `db` for Postgres.
