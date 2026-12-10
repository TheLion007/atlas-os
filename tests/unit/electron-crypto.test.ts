import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The desktop app runs the server under Electron, whose node:crypto (BoringSSL) lacks ciphers that
 * Node has, "chacha20-poly1305" among them: the tests run under Node and would not notice. That is
 * how phone sync shipped broken in the installed app. Ciphers come from @noble/ciphers.
 */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx|cjs)$/.test(e.name) && !/\.test\./.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

describe("code that runs in the desktop app", () => {
  it("takes no cipher from node:crypto", () => {
    const using = [...files("src"), ...files("electron")].filter((f) =>
      /create(De)?[Cc]ipher(iv)?\b/.test(readFileSync(f, "utf8")),
    );
    expect(using).toEqual([]);
  });
});
