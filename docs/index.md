---
title: Inspect an existing database
description: Discover, describe and profile the relations of a database that an interface-database provider is connected to but does not own.
mode: how-to
---

Use `@antelopejs/interface-database-catalog` to discover relations, inspect their structure, and profile aggregate characteristics before mapping an existing database into an application. The catalog describes a provider's connection. It does not open a new connection or register tables; only a driver's `probe`, described below, signs in on its own. It returns no raw records, except through `SampleRows`, which answers a few rows for a person to look at.

## Before you begin

Run inside an AntelopeJS module in development, connected to a provider that implements this catalog and does not own its tables. These limits are safety boundaries, described in [Refusals](#refusals). `SampleRows` answers row values, so turn the catalog on outside development only when the people who can reach it may read the data.

## Explore in increasing detail

| Step                                      | Call                             | Use the answer to…                                               |
| ----------------------------------------- | -------------------------------- | ---------------------------------------------------------------- |
| 1. Identify the connection                | `Info()`                         | Confirm the engine, database, and role before inspecting data.   |
| 2. Select a relation                      | `ListRelations(schemas?)`        | Review names, keys, write privileges, and mapping refusals.      |
| 3. Understand its structure               | `DescribeRelations(relations)`   | Inspect field declarations, indexes, and declared relationships. |
| 4. Measure only what you need             | `Profile({ relation, columns })` | Inspect aggregates and traits for selected columns.              |
| 5. Investigate an undeclared relationship | `CheckReference({ from, to })`   | Measure value containment without declaring a foreign key.       |

Read the metadata before you request a profile. Name relations with their schema, such as `"public.orders"`. A profile without `columns` covers every column of the relation.

## Inspect one relation

This example uses the consuming module's default catalog binding. First inspect the relation list, then pass a name it returned to `inspectRelation`, such as `"public.orders"`. It reads metadata only. A profile is a separate step, and it can cost more.

```ts docs-check
import {
  Info,
  ListRelations,
  DescribeRelations,
} from "@antelopejs/interface-database-catalog";

export async function listDatabase() {
  return { connection: await Info(), relations: await ListRelations() };
}

export async function inspectRelation(relation: string) {
  const descriptions = await DescribeRelations([relation]);
  return descriptions.map((description) => ({
    relation: `${description.schema}.${description.name}`,
    key: description.key,
    writes: description.writes,
    columns: description.columns,
    unmappable: description.unmappable,
  }));
}
```

Before you generate table declarations, review `unmappable`, each column's `accepts` and `lossy` notes, and the write permissions. A relation without a key is not refused for that reason alone. It registers without `_id`. Reading the catalog grants no permission and adds no constraint.

## Advanced: select a named provider

A module that implements `@antelopejs/interface-database` over a database it does not own may also implement this interface. Each consumer reaches it through a connection declared on its own module entry in the project configuration, one per database. Two consumers of the same database give their connections the same id:

```ts fragment
"dms": {
  importOverrides: [
    { interface: "@antelopejs/interface-database-catalog", source: "postgres-erp", id: "erp" },
  ],
},
"dms-database": {
  importOverrides: [
    { interface: "@antelopejs/interface-database-catalog", source: "postgres-erp", id: "erp" },
  ],
},
```

`GetInterfaceInstances(interfaceID)` lists connections visible to the calling module. `GetInterfaceInstance(interfaceID, connectionID)` returns the connection's metadata, including the `path` to load, or `undefined`. It does not return the catalog exports. Look the connection up by package name, then `require` its `path`:

```ts docs-check
import { GetInterfaceInstance } from "@antelopejs/interface-core";

export async function inspectErp() {
  const connection = GetInterfaceInstance(
    "@antelopejs/interface-database-catalog",
    "erp",
  );
  if (!connection) throw new Error("Missing erp catalog connection");

  const catalog: typeof import("@antelopejs/interface-database-catalog") = require(
    connection.path,
  );
  return await catalog.ListRelations(["public"]);
}
```

Run this inside the consuming AntelopeJS module, with the provider loaded and the connection configured. `require` returns an untyped value, and the annotation states its shape without checking it. It holds because `connection.path` resolves to this interface package, bound to the connection's provider. A plain package import uses the module's default binding, and loading `connection.path` selects the named binding. These calls do not open database connections.

## Functions

| Function                                    | Answers                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `Info()`                                    | engine, version, database and role of the connection                                                                            |
| `ListRelations(schemas?)`                   | visible relations (excluding child partitions), row estimates, keys, write privileges, and mapping refusals                     |
| `DescribeRelations(relations)`              | the named relations in full: columns with their native types and the declarations they accept, indexes, foreign keys out and in |
| `Profile({ relation, columns? })`           | aggregates per column and per foreign key, and the traits they imply                                                            |
| `CheckReference({ from, to })`              | whether one column's non-null values occur in another, without assuming a declared foreign key                                  |
| `SampleRows({ relation, columns?, limit })` | a few rows, each value as text, for a person to look at; never for a generator or a model                                       |

Relations are named `"schema.name"`.

## What a profile answers

A profile holds aggregates, never rows:

- counts, null counts and distinct counts;
- the ends of number, date and enum columns, never of text columns;
- rows per month for date columns;
- lengths of text values;
- children per parent over each foreign key.

Values appear only as enum labels and as **categories**: the most frequent values of a column with few distinct values, each counted often enough to be a category rather than a record. Rarer values are folded into `other` and never named.

### Interpret incomplete measurements

Every measure has its own time bound. Check its status before you read a value. A failed measure leaves the rest of the profile standing.

| Status      | Available data | Interpretation                                                                      |
| ----------- | -------------- | ----------------------------------------------------------------------------------- |
| `"ok"`      | `value`        | The measure completed. Check sampling and exactness before treating it as a census. |
| `"timeout"` | No value       | The time bound expired. This is not a zero count.                                   |
| `"error"`   | `code`         | The database refused the measure; only its error code is exposed.                   |

A large relation is sampled, and `sample` reports the percentage and the row count. A distinct count from a sample is a lower bound. Row counts also carry an `exact` flag. `CheckReference` answers a `Measure` too. Its value reports containment and whether the target is a key. It does not prove that the database enforces a foreign key.

## What a sample answers

`SampleRows` is the one function that answers row values. It is meant for a person who decides what a relation's columns hold, never for a generator or a model:

- at most `SAMPLE_ROWS_LIMIT` (20) rows;
- every value as text, cut at `SAMPLE_TEXT_LENGTH` (200) characters, and `truncated` when it was;
- a binary value as its length only;
- a large relation is sampled as a profile is, and `sample` says so.

The interface does not fix how the provider reads the rows. `@antelopejs/postgres` reads them in one read-only transaction under the time bound of a measure, and throws when the read does not finish.

## Refusals

Every function refuses:

- outside development, unless the provider's `catalog.enabled` option is `true`;
- everywhere, when `catalog.enabled` is `false`;
- on a provider instance that owns its tables, whatever `catalog.enabled` says.

Development means `ajs project dev` or `ajs project run`.

## Test that a profile names no rare value

A profile may name a value only when it counts it in at least `NAMED_VALUE_MIN_ROWS` (5) rows. `@antelopejs/interface-database-catalog/testing` exports `AssertNoRareValue`, which a driver's tests call with:

- `profile`, the `RelationProfile` the driver answered;
- `results`, every result set its connection received while it profiled, as JSON reads them;
- `counts`, for each profiled column, how many rows of the driver's fixture hold each value.

It throws, listing every leak, when a column's `range` or `categories`, or any value in a result set, names a value the fixture counts fewer than 5 times, and when a category is counted fewer than 5 times. Each value in a result set is compared whole, as text, so `"7001"` matches the number `7001` and `17001` does not.

```ts docs-check
import { Profile } from "@antelopejs/interface-database-catalog";
import {
  AssertNoRareValue,
  type ResultValue,
} from "@antelopejs/interface-database-catalog/testing";

/** The result sets the driver's connection receives, appended by the driver's own tap. */
const received: ResultValue[] = [];

it("names no level counted fewer than 5 times", async () => {
  received.length = 0;
  const profile = await Profile({
    relation: "sales.grades",
    columns: ["level"],
  });
  AssertNoRareValue({
    profile,
    results: received,
    counts: {
      level: [
        { value: 7001, rows: 4 },
        { value: 7002, rows: 5 },
        { value: 7008, rows: 5 },
      ],
    },
  });
});
```

A driver whose rows hold dates or buffers passes `JSON.parse(JSON.stringify(rows))`. A result set that legitimately names a rare value, such as an enum's declared labels, is left out of `results`.

## Probe a connection string

Every AntelopeJS database driver exports `probe` from `dist/probe.js`, typed `export const probe: Probe`. A caller requires it as `@antelopejs/<driver>/dist/probe` to learn whether a connection string signs in and what the account may do. The probe opens its own connection from the URL and is not a catalog function. The interface declares the types; each driver implements them.

```ts docs-check
import type { Probe } from "@antelopejs/interface-database-catalog";

export async function probeUrl(driver: string, url: string) {
  const { probe }: { probe: Probe } = require(
    `@antelopejs/${driver}/dist/probe`,
  );
  const timeoutMs = 5000;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 3 * timeoutMs);
  try {
    return await probe({ url, timeoutMs, signal: controller.signal });
  } finally {
    clearTimeout(deadline);
  }
}
```

`require` returns an untyped value, and the annotation states its shape without checking it. It holds because each driver's `dist/probe.js` exports `probe` typed `Probe`.

`ProbeConfig` takes:

- `url`, the connection string the driver's `config.url` takes, with the database as its path;
- `timeoutMs`, which bounds the connect and each answer;
- `signal`, which closes everything the probe opened at once when it aborts. The caller sets its own deadline on it.

A probe never rejects and changes no row. It answers a `ProbeAnswer`, told apart by `outcome`:

| `outcome`       | Fields                                                     | Meaning                                     |
| --------------- | ---------------------------------------------------------- | ------------------------------------------- |
| `"unreachable"` | `message`                                                  | No server answered at the URL.              |
| `"refused"`     | `refusal`, `message`                                       | A server answered and refused the sign-in.  |
| `"signed-in"`   | `latencyMs`, `user?`, `canRead`, `canWrite`, `unreadable?` | The account signed in, with what it may do. |

`refusal` is a `ProbeRefusal`: `"credentials"`, `"host"`, `"database"`, `"database-denied"`, `"sign-in-required"` or `"other"`.

For a signed-in account:

- `canWrite` is true when the account may create a table in the database the URL names, or insert, update or delete in a relation it sees;
- `canRead` is true when it may read any relation it sees, or sees none, and false whenever `unreadable` is set;
- `latencyMs` is how long the account's first query took, rounded up to a millisecond;
- `unreadable`, a `ProbeUnreadable`, comes with `canRead: false` and says why the account cannot read when the cause is not its privileges: `"no-database-named"`, `"no-database"` or `"cannot-list"`.

`message` is the driver's own text. A caller that shows it to a person writes its own sentence and redacts the URL and the password first.
