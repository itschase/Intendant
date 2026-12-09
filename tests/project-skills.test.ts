import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));
const skillsRoot = join(root, ".agents", "skills");
const allSkills = readdirSync(skillsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const read = (file: string) => readFileSync(file, "utf8");
const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });

interface ImportPin {
  name: string;
  repo: string;
  commit: string;
  path: string;
  license: string;
  files: Record<string, string>;
}

const imports: ImportPin[] = JSON.parse(read(join(root, "docs/project-skill-upstreams.json")));

interface AdaptationPin {
  name: string;
  kind: "project-adaptation";
  upstream: {
    repo: string;
    commit: string;
    entrypoint: string;
    license: "MIT";
    rawSha256: Record<string, string>;
  };
  localLfSha256: Record<string, string>;
}

const adaptations: AdaptationPin[] = JSON.parse(read(join(root, "docs/agent-skill-adaptations.json")));


describe("project skills", () => {
  it("routes every installed entrypoint exactly once and has discoverable frontmatter", () => {
    const agents = read(join(root, "AGENTS.md"));
    const listed = Array.from(agents.matchAll(/\(\.agents\/skills\/([^/]+)\/SKILL\.md\)/g), (match) => match[1]);
    expect([...listed].sort()).toEqual([...allSkills].sort());

    for (const slug of allSkills) {
      const path = join(skillsRoot, slug, "SKILL.md");
      const header = read(path).match(/^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---/);
      expect(header?.[1], slug).toMatch(new RegExp('^name: '+slug+'\\s*$', 'm'));
      expect(header?.[1], slug).toMatch(/^description: \S.+$/m);
    }
  });

  it("resolves local Markdown references in the skill pack and audit", () => {
    const docs = ["docs/project-skills.md", "docs/project-skill-source-audit.md", "docs/agent-source-audit.md"].map((path) => join(root, path));
    const markdownPaths = [...docs, ...listFiles(skillsRoot).filter((file) => file.endsWith(".md"))];
    for (const file of markdownPaths) {
      const content = read(file).replace(/^[ \t]*[\x60]{3}.*\r?\n[\s\S]*?^[ \t]*[\x60]{3}.*$/gm, "");
      for (const match of content.matchAll(/\[[^\]\n]+\]\(((?:\.\.?\/|references\/)[^)\s]+)\)/g)) {
        const target = match[1].split("#")[0];
        expect(existsSync(resolve(dirname(file), decodeURI(target))), relative(root, file) + " → " + target).toBe(true);
      }
    }
  });

  it("preserves pinned text-only upstream contents and license notices", () => {
    expect(new Set(imports.map((entry) => entry.name)).size).toBe(imports.length);
    for (const entry of imports) {
      expect(entry.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(entry.repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(entry.license).toMatch(/^(Apache-2\.0|MIT)$/);
      const dir = join(skillsRoot, entry.name);
      const paths = listFiles(dir);
      const rel = paths.map((file) => relative(dir, file).replace(/\\/g, "/"));
      expect([...rel].sort(), entry.name).toEqual(Object.keys(entry.files).sort());
      expect(rel).toContain("SKILL.md");
      expect(rel.some((file) => /^LICENSE(?:\.txt)?$/.test(file))).toBe(true);
      for (const file of rel) {
        expect(file).toMatch(/(?:\.md|\.yaml|\.txt|^LICENSE)$/);
        const hash = createHash("sha256").update(read(join(dir, file)).replace(/\r\n/g, "\n")).digest("hex");
        expect(hash, entry.name + "/" + file).toBe(entry.files[file]);
      }
    }
  });

  it("keeps local adaptations distinct from upstream pins and verifies their text-only checksums", () => {
    const names = [...imports, ...adaptations].map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
    for (const { name, kind, upstream, localLfSha256 } of adaptations) {
      expect(kind, name).toBe("project-adaptation");
      expect(upstream.commit, name).toMatch(/^[0-9a-f]{40}$/);
      expect(upstream.repo, name).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(upstream.entrypoint, name).toMatch(/^[\w./-]+\/SKILL\.md$/);
      expect(upstream.license, name).toBe("MIT");
      expect(Object.keys(upstream.rawSha256).sort(), name).toEqual(["LICENSE", upstream.entrypoint].sort());
      const dir = join(skillsRoot, name);
      const files = listFiles(dir).map((file) => relative(dir, file).replace(/\\/g, "/")).sort();
      expect(files, name).toEqual(["LICENSE", "SKILL.md", "UPSTREAM.md"]);
      expect(files, name).toEqual(Object.keys(localLfSha256).sort());
      for (const file of files) {
        const digest = createHash("sha256").update(read(join(dir, file)).replace(/\r\n/g, "\n")).digest("hex");
        expect(digest, name + "/" + file).toBe(localLfSha256[file]);
      }
      const provenance = read(join(dir, "UPSTREAM.md"));
      expect(provenance, name).toContain("https://github.com/" + upstream.repo + "/blob/" + upstream.commit + "/" + upstream.entrypoint);
      for (const digest of Object.values(upstream.rawSha256)) {
        expect(digest, name).toMatch(/^[0-9a-f]{64}$/);
        expect(provenance, name).toContain(digest);
      }
      expect(localLfSha256["SKILL.md"], name).not.toBe(upstream.rawSha256[upstream.entrypoint]);
      expect(read(join(dir, "LICENSE")), name).toMatch(/Permission is hereby granted/);
    }
  });
});
