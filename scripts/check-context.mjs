#!/usr/bin/env node
import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const errors = [];
let checks = 0;

function fail(message) {
  errors.push(message);
}

function check(condition, message) {
  checks += 1;
  if (!condition) {
    fail(message);
  }
  return condition;
}

function fromRoot(relativePath) {
  return path.join(root, relativePath);
}

function read(relativePath) {
  return readFileSync(fromRoot(relativePath), 'utf8');
}

function parseFrontmatter(relativePath) {
  const content = read(relativePath);
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) {
    fail(`${relativePath}: missing YAML frontmatter delimited by ---`);
    return null;
  }
  const data = {};
  let currentListKey = null;
  for (const line of match[1].split(/\r?\n/)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) {
      continue;
    }
    const listItem = line.match(/^\s+-\s+(.+)$/);
    if (listItem && currentListKey) {
      data[currentListKey].push(listItem[1].replace(/^["']|["']$/g, ''));
      continue;
    }
    const keyValue = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!keyValue) {
      fail(`${relativePath}: unsupported frontmatter line: ${line}`);
      continue;
    }
    const [, key, rawValue] = keyValue;
    if (rawValue === '') {
      data[key] = [];
      currentListKey = key;
    } else {
      data[key] = rawValue.replace(/^["']|["']$/g, '');
      currentListKey = null;
    }
  }
  return data;
}

// 1. Required context files exist and are non-empty.
const requiredFiles = [
  'CLAUDE.md',
  '.env.example',
  '.mcp.json',
  '.claude/settings.json',
  '.claude/agents/stellar-protocol-reviewer.md',
  '.claude/agents/security-invariants-reviewer.md',
  '.claude/rules/api-and-worker.md',
  '.claude/rules/database.md',
  '.claude/rules/financial-integrity.md',
  '.claude/rules/frontend.md',
  '.claude/rules/stellar-and-contracts.md',
  '.claude/skills/database-migration/SKILL.md',
  'docs/product/overview.md',
  'docs/product/scope.md',
  'docs/product/glossary.md',
  'docs/product/non-goals.md',
  'docs/architecture/overview.md',
  'docs/architecture/components.md',
  'docs/architecture/data-flows.md',
  'docs/decisions/README.md',
  'docs/decisions/0001-modular-monolith-and-workspace.md',
  'docs/decisions/0002-typescript-runtime-and-toolchain.md',
  'docs/decisions/0003-sqlite-drizzle-persistence.md',
  'docs/decisions/0004-stellar-integration-and-cap84.md',
  'docs/decisions/0005-soroban-contract-workspace.md',
  'docs/decisions/0006-ai-native-context-architecture.md',
  'docs/decisions/0007-single-tenant-auth-network-and-custody-boundary.md',
  'docs/decisions/0008-cap84-destination-issuance-and-attribution.md',
  'docs/decisions/0009-verified-rpc-ingestion-and-reconciliation.md',
  'docs/decisions/0010-operator-console-and-ingestion-telemetry.md',
  'docs/development/deployment.md',
  'docs/development/local-setup.md',
  'docs/development/environment.md',
  'docs/development/testing.md',
  'docs/development/debugging.md',
  'docs/plans/foundation-implementation-plan.md',
  'docs/plans/initial-product-slice-plan.md',
  'docs/plans/production-release-plan.md',
  'SECURITY.md',
  'apps/web/.env.example',
];
for (const relativePath of requiredFiles) {
  const absolutePath = fromRoot(relativePath);
  check(
    existsSync(absolutePath) && statSync(absolutePath).size > 0,
    `${relativePath}: required context file is missing or empty`,
  );
}

// 2. CLAUDE.md stays lean enough to load in every session.
const claudeMd = read('CLAUDE.md');
const claudeLines = claudeMd.trimEnd().split(/\r?\n/).length;
check(claudeLines <= 200, `CLAUDE.md: ${claudeLines} lines exceeds the 200-line budget`);
check(Buffer.byteLength(claudeMd, 'utf8') <= 18_000, 'CLAUDE.md: exceeds 18 KB context budget');
for (const requiredPhrase of [
  'No floating-point money',
  'No numeric uint64 identifiers',
  'Verify chain data',
  'At-least-once ingestion',
  'No secrets in the repo',
  'Off-chain ≠ on-chain balance',
  'CAP-84 semantics',
]) {
  check(claudeMd.includes(requiredPhrase), `CLAUDE.md: missing invariant "${requiredPhrase}"`);
}

// 3. Rules are path-scoped with at least one glob.
const rulesDir = fromRoot('.claude/rules');
for (const file of readdirSync(rulesDir)
  .filter((name) => name.endsWith('.md'))
  .sort()) {
  const relativePath = path.posix.join('.claude/rules', file);
  const frontmatter = parseFrontmatter(relativePath);
  if (!frontmatter) {
    continue;
  }
  const paths = Array.isArray(frontmatter.paths) ? frontmatter.paths : [];
  check(paths.length > 0, `${relativePath}: paths frontmatter must list at least one glob`);
  for (const pattern of paths) {
    check(
      typeof pattern === 'string' && pattern.length > 0 && !pattern.includes('..'),
      `${relativePath}: invalid paths pattern "${pattern}"`,
    );
  }
}

// 4. Agents are discoverable, named consistently, and strictly read-only.
const readOnlyTools = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);
const agentsDir = fromRoot('.claude/agents');
for (const file of readdirSync(agentsDir)
  .filter((name) => name.endsWith('.md'))
  .sort()) {
  const relativePath = path.posix.join('.claude/agents', file);
  const frontmatter = parseFrontmatter(relativePath);
  if (!frontmatter) {
    continue;
  }
  check(
    frontmatter.name === file.replace(/\.md$/, ''),
    `${relativePath}: name must match filename`,
  );
  check(
    typeof frontmatter.description === 'string' && frontmatter.description.length >= 30,
    `${relativePath}: description must explain when to use the agent`,
  );
  const tools = String(frontmatter.tools ?? '')
    .split(',')
    .map((tool) => tool.trim())
    .filter(Boolean);
  check(tools.length > 0, `${relativePath}: tools must list explicit read-only tools`);
  for (const tool of tools) {
    check(
      readOnlyTools.has(tool),
      `${relativePath}: tool "${tool}" is not in the read-only allowlist`,
    );
  }
}

// 5. Project skills, when present, follow the Agent Skills frontmatter contract.
const skillsDir = fromRoot('.claude/skills');
if (existsSync(skillsDir)) {
  for (const entry of readdirSync(skillsDir).sort()) {
    const skillFile = path.posix.join('.claude/skills', entry, 'SKILL.md');
    if (!existsSync(fromRoot(skillFile))) {
      fail(`${skillFile}: skill directory must contain SKILL.md`);
      continue;
    }
    checks += 1;
    const frontmatter = parseFrontmatter(skillFile);
    if (!frontmatter) {
      continue;
    }
    check(frontmatter.name === entry, `${skillFile}: name must match directory name`);
    check(
      typeof frontmatter.description === 'string' && frontmatter.description.length >= 30,
      `${skillFile}: description must explain when to use the skill`,
    );
  }
}

// 6. Markdown links in repository context resolve to local files.
function markdownFiles(directory) {
  const absoluteDirectory = fromRoot(directory);
  if (!existsSync(absoluteDirectory)) {
    return [];
  }
  const results = [];
  for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'target') {
      continue;
    }
    const relativePath = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...markdownFiles(relativePath));
    } else if (entry.name.endsWith('.md')) {
      results.push(relativePath);
    }
  }
  return results;
}

const linkedMarkdown = [
  'README.md',
  'CLAUDE.md',
  ...markdownFiles('docs'),
  ...markdownFiles('.claude'),
].filter((relativePath, index, all) => all.indexOf(relativePath) === index);

for (const relativePath of linkedMarkdown) {
  const lines = read(relativePath).split(/\r?\n/);
  let inFence = false;
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    if (/^\s*(```|~~~)/.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    const line = rawLine.replace(/`[^`]*`/g, '');
    const linkPattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    for (const match of line.matchAll(linkPattern)) {
      const target = match[1];
      if (
        target.startsWith('#') ||
        /^(https?:|mailto:|tel:)/i.test(target) ||
        target.includes('{{') ||
        target.includes('<')
      ) {
        continue;
      }
      const pathPart = target.split('#')[0].split('?')[0];
      if (!pathPart) {
        continue;
      }
      const resolved = path.resolve(root, path.dirname(relativePath), decodeURIComponent(pathPart));
      check(
        existsSync(resolved),
        `${relativePath}:${index + 1}: local Markdown link target does not exist: ${target}`,
      );
      check(
        resolved === root || resolved.startsWith(`${root}${path.sep}`),
        `${relativePath}:${index + 1}: local Markdown link escapes repository: ${target}`,
      );
    }
  }
}

// 7. Claude settings shape and required enabled plugins/marketplaces/secrets policy.
let settings = null;
try {
  settings = JSON.parse(read('.claude/settings.json'));
} catch (error) {
  fail(`.claude/settings.json: invalid JSON (${error.message})`);
}
if (settings) {
  const enabled = settings.enabledPlugins ?? {};
  for (const plugin of [
    'superpowers@claude-plugins-official',
    'security-guidance@claude-plugins-official',
    'context7@claude-plugins-official',
    'typescript-lsp@claude-plugins-official',
    'rust-analyzer-lsp@claude-plugins-official',
    'stellar-dev@stellar-dev',
  ]) {
    check(enabled[plugin] === true, `.claude/settings.json: plugin "${plugin}" must be enabled`);
  }
  for (const [plugin, value] of Object.entries(enabled)) {
    check(
      /^[a-z0-9-]+@[a-z0-9-]+$/.test(plugin) && typeof value === 'boolean',
      `.claude/settings.json: invalid enabledPlugins entry "${plugin}"`,
    );
  }
  const marketplaces = settings.extraKnownMarketplaces ?? {};
  check(
    marketplaces['stellar-dev']?.source?.source === 'github' &&
      marketplaces['stellar-dev']?.source?.repo === 'stellar/stellar-dev-skill',
    '.claude/settings.json: stellar-dev marketplace must point to stellar/stellar-dev-skill',
  );
  const deny = settings.permissions?.deny ?? [];
  check(Array.isArray(deny), '.claude/settings.json: permissions.deny must be an array');
  for (const pattern of [
    'Read(./.env)',
    'Read(./.env.local)',
    'Read(./**/*.pem)',
    'Read(./**/*.key)',
  ]) {
    check(deny.includes(pattern), `.claude/settings.json: permissions.deny missing "${pattern}"`);
  }
}

// 8. Project MCP configuration uses the official, read-only Stellar Docs endpoint.
let mcp = null;
try {
  mcp = JSON.parse(read('.mcp.json'));
} catch (error) {
  fail(`.mcp.json: invalid JSON (${error.message})`);
}
if (mcp) {
  const server = mcp.mcpServers?.['stellar-docs'];
  check(server?.type === 'http', '.mcp.json: stellar-docs must use HTTP transport');
  check(
    server?.url === 'https://developers.stellar.org/mcp',
    '.mcp.json: stellar-docs must point to https://developers.stellar.org/mcp',
  );
  check(
    server?.headers === undefined && server?.env === undefined,
    '.mcp.json: stellar-docs must not embed credentials',
  );
  for (const name of Object.keys(mcp.mcpServers ?? {})) {
    check(
      /^[a-z0-9-]+$/.test(name),
      `.mcp.json: server name "${name}" must use lowercase letters, digits, and hyphens`,
    );
  }
}

// 9. Platform version pins exist for reproducible environments.
for (const relativePath of ['.nvmrc', '.node-version', 'rust-toolchain.toml']) {
  if (relativePath === '.node-version') {
    continue;
  }
  if (relativePath === 'rust-toolchain.toml' && !existsSync(fromRoot(relativePath))) {
    continue;
  }
  check(existsSync(fromRoot(relativePath)), `${relativePath}: missing toolchain pin`);
}

if (errors.length > 0) {
  console.error(`Context validation failed with ${errors.length} error(s):`);
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log(
  `Context validation passed (${checks} checks, CLAUDE.md ${claudeLines} lines, ${linkedMarkdown.length} Markdown files).`,
);
