-- Portable between Postgres (prod) and H2 in PostgreSQL mode (local dev, tests).

-- A saved production line: the planner's whole configuration (target item,
-- recipe choices, clock and input settings) as JSON. The app reads and writes
-- it whole and never queries into it; the frontend recalculates the line from it.
create table production_line (
    id uuid primary key,
    -- Keycloak user id (JWT "sub"); lines are private to their owner.
    owner_id varchar(255) not null,
    name varchar(200) not null,
    -- Class name of the target item (e.g. Desc_ModularFrame_C), for the library list.
    item varchar(200) not null,
    config text not null,
    created_at timestamp with time zone not null,
    updated_at timestamp with time zone not null
);
create index production_line_owner_idx on production_line (owner_id);
