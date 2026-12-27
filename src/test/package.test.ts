import { expect } from "chai";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";

describe("published entry points", () => {
  it("types ./testing for a consumer that compiles to commonjs with node10 resolution", () => {
    const consumer = mkdtempSync(join(tmpdir(), "catalog-consumer-"));
    const scope = join(consumer, "node_modules", "@antelopejs");
    mkdirSync(scope, { recursive: true });
    symlinkSync(
      resolve(__dirname, "../.."),
      join(scope, "interface-database-catalog"),
      "junction",
    );
    const { resolvedModule } = ts.resolveModuleName(
      "@antelopejs/interface-database-catalog/testing",
      join(consumer, "index.ts"),
      { moduleResolution: ts.ModuleResolutionKind.Node10 },
      ts.sys,
    );
    rmSync(consumer, { recursive: true, force: true });
    expect(resolvedModule?.resolvedFileName).to.match(
      /dist[/\\]testing\.d\.ts$/,
    );
  });
});
