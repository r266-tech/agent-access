import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'plugins', 'agent-access', 'skills', 'agent-access', 'scripts', 'agent-access.mjs');
// Synthetic inputs are assembled here so public artifact checks still reject literal credentials.
const FIXTURE_PHONE = ['139', '0000', '1234'].join('');
const FIXTURE_KEY = ['SYNTHETIC', 'FIXTURE', 'KEY'].join('_');

function fixture(run) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-access-runtime-'));
  const registryPath = path.join(temporary, 'registry.json');
  const commandPath = path.join(temporary, 'command.mjs');
  const invocationsPath = path.join(temporary, 'invocations.jsonl');
  const configPath = path.join(temporary, 'command-output.json');
  const statePath = path.join(temporary, 'auth-state.json');
  const securityMarker = path.join(temporary, 'security-called');
  fs.writeFileSync(commandPath, [
    "import fs from 'node:fs';",
    'fs.appendFileSync(process.env.AUDIT_INVOCATIONS, JSON.stringify(process.argv.slice(2)) + "\\n");',
    "const config = JSON.parse(fs.readFileSync(process.env.AUDIT_COMMAND_OUTPUT, 'utf8'));",
    'console.log(typeof config.stdout === "string" ? config.stdout : JSON.stringify(config.stdout));',
    'process.exit(config.status);',
  ].join('\n'));
  // A fixture-only PATH makes accidental real Keychain access impossible.
  fs.writeFileSync(path.join(temporary, 'security'),
    '#!/bin/sh\n: > "$AUDIT_SECURITY_MARKER"\nexit 1\n', { mode: 0o700 });
  const command = (name) => [process.execPath, commandPath, name];
  const entry = {
    name: 'audit-alpha', aliases: ['alpha'], targets: ['audit.example'],
    command: process.execPath,
    owner_refs: ['fixture-owner.md'],
    install: { command: command('install') },
    update: { command: command('update') },
    doctor: command('doctor'),
    auth: {
      methods: ['qr', 'sms', 'password', 'api-key', 'cookie-import'],
      commands: { status: command('status'), login_qr: command('login'),
        send_sms: command('send-sms'), login_sms: command('login-sms'),
        login_cookie_import: [...command('cookie-import'), '--stdin'] },
    },
    verify: { required_flow: ['search'], fixture_policy: 'redacted-fixture' },
    quality: { level: 'verified', probes: [{ name: 'search',
      command: command('search'), covers: ['search'], safe: true }] },
  };
  const registry = { entries: [entry] };
  const output = (stdout, status = 0) => fs.writeFileSync(configPath, JSON.stringify({ stdout, status }));
  output({ authenticated: true, value: 'fixture-success' });
  function invoke(args, extra = {}) {
    fs.writeFileSync(registryPath, JSON.stringify(registry));
    const result = spawnSync(process.execPath, [cli, ...args], {
      env: {
        PATH: temporary, LANG: 'en_US.UTF-8',
        AGENT_ACCESS_REGISTRY: registryPath, AGENT_ACCESS_STATE_DIR: temporary,
        AUDIT_INVOCATIONS: invocationsPath, AUDIT_COMMAND_OUTPUT: configPath,
        AUDIT_SECURITY_MARKER: securityMarker,
        ...extra,
      },
      encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.error, undefined);
    return { status: result.status, body: JSON.parse(result.stdout), raw: result.stdout };
  }
  const invocations = () => fs.existsSync(invocationsPath)
    ? fs.readFileSync(invocationsPath, 'utf8').trim().split('\n').map(JSON.parse) : [];
  try {
    return run({ temporary, entry, registry, command, output, invoke, invocations,
      statePath, securityMarker });
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

test('false execution flags remain previews; invalid values fail; true executes', () => fixture((f) => {
  for (const flag of [['--run=false'], ['--run', 'false']]) {
    const result = f.invoke(['install', 'alpha', ...flag]);
    assert.equal(result.status, 0);
    assert.equal(result.body.dry_run, true);
  }
  assert.deepEqual(f.invocations(), []);
  const invalid = f.invoke(['install', 'alpha', '--run=0']);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.body.error.code, 'invalid_option_value');
  assert.deepEqual(f.invocations(), []);
  const applied = f.invoke(['install', 'alpha', '--run=true']);
  assert.equal(applied.status, 0);
  assert.equal(applied.body.results[0].ran, true);
  assert.deepEqual(f.invocations(), [['install']]);
}));

test('execution rejects ambiguous routes but accepts unique names and aliases', () => fixture((f) => {
  f.registry.entries.push({ ...f.entry, name: 'audit-beta', aliases: ['beta'] });
  for (const args of [['install'], ['update'], ['doctor'], ['verify'], ['auth', 'status'],
    ['auth', 'login']]) {
    const result = f.invoke([...args, 'audit', '--run']);
    assert.equal(result.status, 1);
    assert.equal(result.body.error.code, 'ambiguous_target');
  }
  assert.deepEqual(f.invocations(), []);
  assert.equal(f.invoke(['info', 'audit']).status, 0);
  assert.equal(f.invoke(['update', 'beta', '--run']).status, 0);
  assert.deepEqual(f.invocations(), [['update']]);
}));

test('discovery-only routes expose owners and refuse every delegated execution surface', () => fixture((f) => {
  f.entry.discovery_only = true;
  assert.deepEqual(f.invoke(['list']).body.entries[0].owner_refs, ['fixture-owner.md']);
  assert.deepEqual(f.invoke(['info', 'alpha']).body.owner_refs, ['fixture-owner.md']);
  for (const args of [['install'], ['update'], ['doctor'], ['verify'], ['auth', 'status'],
    ['auth', 'login'], ['auth', 'send-code'], ['auth', 'refresh'], ['auth', 'forget'], ['auth', 'doctor']]) {
    const result = f.invoke([...args, 'alpha', '--run']);
    assert.equal(result.status, 1);
    assert.equal(result.body.error.code, 'discovery_only');
    assert.deepEqual(result.body.error.owner_refs, ['fixture-owner.md']);
  }
  assert.deepEqual(f.invocations(), []);
  assert.equal(f.invoke(['doctor', 'alpha']).status, 0);
}));

test('a declared approved path cannot silently resolve through PATH', () => fixture((f) => {
  f.entry.install.approved_path = process.execPath;
  for (const args of [['install'], ['update'], ['doctor'], ['verify'], ['auth', 'status']]) {
    const result = f.invoke([...args, 'alpha', '--run']);
    assert.equal(result.status, 1);
    assert.equal(result.body.error.code, 'approved_path_requires_owner');
  }
  assert.deepEqual(f.invocations(), []);
}));

test('verify preview does not report executed coverage or readiness; real success does', () => fixture((f) => {
  const preview = f.invoke(['verify', 'alpha']);
  assert.equal(preview.status, 0);
  assert.equal(preview.body.results[0].ran, false);
  assert.equal(preview.body.results[0].ok, null);
  assert.equal(preview.body.probe_execution_ok, null);
  assert.equal(preview.body.promotion_ready, false);
  assert.deepEqual(preview.body.required_flow_coverage.covered, []);
  assert.equal(preview.body.required_flow_coverage.complete, false);
  assert.deepEqual(f.invocations(), []);
  const executed = f.invoke(['verify', 'alpha', '--run']);
  assert.equal(executed.status, 0);
  assert.equal(executed.body.probe_execution_ok, true);
  assert.equal(executed.body.promotion_ready, true);
  assert.deepEqual(executed.body.required_flow_coverage.covered, ['search']);
}));

test('verify requires explicit safe true and does not cover failed or missing probes', () => fixture((f) => {
  for (const value of [undefined, false, 'true']) {
    f.entry.quality.probes[0].safe = value;
    const result = f.invoke(['verify', 'alpha', '--run']);
    assert.equal(result.status, 1);
    assert.equal(result.body.results[0].reason, 'probe_not_marked_safe');
    assert.equal(result.body.promotion_ready, false);
  }
  assert.deepEqual(f.invocations(), []);
  f.entry.quality.probes[0].safe = true;
  f.output({ error: 'synthetic-failure' }, 2);
  const failed = f.invoke(['verify', 'alpha', '--run']);
  assert.equal(failed.status, 1);
  assert.deepEqual(failed.body.required_flow_coverage.covered, []);
  assert.equal(failed.body.promotion_ready, false);
  f.entry.quality.probes[0].command = ['nonexistent-audit-command'];
  const missing = f.invoke(['verify', 'alpha', '--run']);
  assert.equal(missing.status, 1);
  assert.equal(missing.body.results[0].ran, false);
  assert.equal(missing.body.results[0].reason, 'command_missing');
}));

test('unverified quality and incomplete flows never claim readiness', () => fixture((f) => {
  f.entry.quality.level = 'unverified';
  assert.equal(f.invoke(['verify', 'alpha', '--run']).body.promotion_ready, false);
  f.entry.quality.level = 'verified';
  f.entry.verify.required_flow.push('detail');
  const result = f.invoke(['verify', 'alpha', '--run']);
  assert.equal(result.body.probe_execution_ok, true);
  assert.deepEqual(result.body.required_flow_coverage.missing, ['detail']);
  assert.equal(result.body.promotion_ready, false);
}));

test('verify checks raw results before redacting displayed identity data', () => fixture((f) => {
  f.output({ name: 'fixture-person' });
  f.entry.quality.probes[0].success_criteria = { stdout_includes: 'fixture-person' };
  const result = f.invoke(['verify', 'alpha', '--run']);
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.body.results[0].stdout).name, '[REDACTED]');
}));

test('auth uses live CLI evidence and leaves old local state untouched', () => fixture((f) => {
  const oldState = JSON.stringify({ targets: { 'audit-alpha': { profiles: { default: {
    authenticated: true, updated_at: '2020-01-01T00:00:00Z',
  } } } } });
  fs.writeFileSync(f.statePath, oldState);
  const preview = f.invoke(['auth', 'status', 'alpha']);
  assert.equal(preview.body.authenticated, null);
  assert.deepEqual(f.invocations(), []);
  f.output({ authenticated: false });
  assert.equal(f.invoke(['auth', 'status', 'alpha', '--run']).body.authenticated, false);
  f.output({ data: { logged_in: true } });
  assert.equal(f.invoke(['auth', 'status', 'alpha', '--run']).body.authenticated, true);
  assert.equal(fs.readFileSync(f.statePath, 'utf8'), oldState);
  fs.writeFileSync(f.statePath, 'legacy invalid json must not be read');
  assert.equal(f.invoke(['auth', 'doctor', 'alpha']).status, 0);
}));

test('credential availability and command success alone do not prove authentication', () => fixture((f) => {
  for (const value of [{ credential_available: true }, { status: 'credential_stored' },
    { ['to' + 'ken']: ['SYNTHETIC', 'TOKEN', 'WITHOUT', 'AUTH', 'STATE'].join('_') }, { ok: true }, 'authenticated: true']) {
    f.output(value);
    assert.equal(f.invoke(['auth', 'status', 'alpha', '--run']).body.authenticated, null);
  }
  f.output({ authenticated: true }, 2);
  const failed = f.invoke(['auth', 'status', 'alpha', '--run']);
  assert.equal(failed.status, 1);
  assert.equal(failed.body.ok, false);
  assert.equal(failed.body.authenticated, null);
  assert.equal(fs.existsSync(f.statePath), false);
}));

test('auth rejects explicit failures and conflicting status evidence without suggesting login', () => fixture((f) => {
  for (const value of [
    { authenticated: true, status: 'expired' },
    { authenticated: false, status: 'authenticated' },
    { authenticated: true, data: { authenticated: false } },
    { authenticated: true, status: 'authenticated', data: { status: 'logged_out' } },
    { ok: false, authenticated: true },
    { authenticated: true, data: { ok: false } },
    { success: false, authenticated: true },
    { error: { message: 'synthetic denial' }, authenticated: true },
    { status: 'failed', authenticated: true },
  ]) {
    f.output(value);
    const result = f.invoke(['auth', 'status', 'alpha', '--run']);
    assert.equal(result.status, 1);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.authenticated, null);
    assert.equal(result.body.delegated.ok, false);
    assert(result.body.delegated.reason);
    assert.equal(result.body.next_action.includes('auth login'), false);
  }
  assert(f.invocations().every((args) => args[0] === 'status'));
}));

test('consistent live auth statuses preserve positive and expired results', () => fixture((f) => {
  for (const [value, authenticated] of [
    [{ authenticated: true, status: 'authenticated', ok: true }, true],
    [{ data: { logged_in: true, status: 'logged_in' }, success: true }, true],
    [{ status: 'expired' }, false],
    [{ authenticated: false, status: 'expired', ok: true }, false],
  ]) {
    f.output(value);
    const result = f.invoke(['auth', 'status', 'alpha', '--run']);
    assert.equal(result.status, 0);
    assert.equal(result.body.authenticated, authenticated);
    assert.equal(result.body.delegated.ok, true);
  }
  assert(f.invocations().every((args) => args[0] === 'status'));
}));

test('delegated output redacts string API keys and numeric identity, phone and code fields', () => fixture((f) => {
  f.output({ authenticated: true, ['api_' + 'key']: FIXTURE_KEY, phone: Number(FIXTURE_PHONE),
    code: 654321, user_id: 123456, nested: { 'api-key': 'SECOND_SYNTHETIC_KEY' } });
  const result = f.invoke(['auth', 'status', 'alpha', '--run']);
  const output = JSON.parse(result.body.delegated.stdout);
  assert.equal(output.authenticated, true);
  for (const field of ['api_key', 'phone', 'code', 'user_id']) assert.equal(output[field], '[REDACTED]');
  assert.equal(output.nested['api-key'], '[REDACTED]');
  assert.equal(result.raw.includes('SYNTHETIC_FIXTURE_KEY'), false);
}));

test('declared login and SMS commands execute only when requested and do not create core auth state', () => fixture((f) => {
  assert.equal(f.invoke(['auth', 'login', 'alpha', '--method', 'qr']).status, 0);
  assert.deepEqual(f.invocations(), []);
  assert.equal(f.invoke(['auth', 'login', 'alpha', '--method', 'qr', '--run']).status, 0);
  const sms = f.invoke(['auth', 'login', 'alpha', '--method', 'sms', '--phone', FIXTURE_PHONE,
    '--code', '654321', '--run']);
  assert.equal(sms.status, 0);
  assert.deepEqual(sms.body.delegated.command.slice(-2), ['[PHONE]', '[CODE]']);
  assert.deepEqual(f.invocations(), [['login'], ['login-sms', FIXTURE_PHONE, '654321']]);
  assert.equal(fs.existsSync(f.statePath), false);
}));

test('unsupported credential maintenance cannot read secrets or touch Keychain or legacy state', () => fixture((f) => {
  const oldState = 'legacy bytes preserved';
  fs.writeFileSync(f.statePath, oldState);
  for (const operation of ['refresh', 'forget']) {
    const result = f.invoke(['auth', operation, 'alpha', '--run']);
    assert.equal(result.status, 1);
    assert.equal(result.body.error.code, 'auth_owner_required');
    assert.deepEqual(result.body.error.owner_refs, ['fixture-owner.md']);
  }
  for (const method of ['password', 'api-key']) {
    const result = f.invoke(['auth', 'login', 'alpha', '--method', method, '--secret-stdin', '--run'],
      { AGENT_ACCESS_SECRET: 'SYNTHETIC_DO_NOT_READ' });
    assert.equal(result.status, 1);
    assert.equal(result.body.error.code, 'auth_adapter_missing');
    assert.equal(result.raw.includes('SYNTHETIC_DO_NOT_READ'), false);
  }
  assert.equal(fs.existsSync(f.securityMarker), false);
  assert.equal(fs.readFileSync(f.statePath, 'utf8'), oldState);
  assert.deepEqual(f.invocations(), []);
}));

test('profile selection is delegated to the owner instead of silently using the default account', () => fixture((f) => {
  const result = f.invoke(['auth', 'status', 'alpha', '--profile', 'other', '--run']);
  assert.equal(result.status, 1);
  assert.equal(result.body.error.code, 'auth_profile_requires_owner');
  assert.deepEqual(f.invocations(), []);
}));

test('contribution input is redacted before persistence and submit points to maintenance ownership', () => fixture((f) => {
  const result = f.invoke(['contributions', 'new', '--type', 'friction', '--target', 'audit-alpha',
    '--summary', 'api_key=' + ['SYNTHETIC', 'CONTRIBUTION', 'SECRET'].join('_'), '--goal', 'phone=' + FIXTURE_PHONE]);
  assert.equal(result.status, 0);
  const draftDir = path.join(f.temporary, 'contributions');
  const raw = fs.readFileSync(path.join(draftDir, fs.readdirSync(draftDir)[0]), 'utf8');
  assert.equal(raw.includes('SYNTHETIC_CONTRIBUTION_SECRET'), false);
  assert.equal(raw.includes(FIXTURE_PHONE), false);
  const draft = JSON.parse(raw);
  assert.equal(draft.privacy_review.redacted, true);
  assert.equal(draft.privacy_review.user_confirmed_for_submit, false);
  const submitted = f.invoke(['contributions', 'submit', draft.id]);
  assert.equal(submitted.status, 1);
  assert.equal(submitted.body.error.code, 'contribution_submit_not_implemented');
  assert(submitted.body.error.owner_refs.includes('README.md'));
  assert.equal(fs.readFileSync(path.join(draftDir, fs.readdirSync(draftDir)[0]), 'utf8'), raw);
}));

test('public audits still reject private owner references and accept publishable relative references', () => fixture((f) => {
  const publicDir = path.join(f.temporary, 'public-candidate');
  fs.mkdirSync(publicDir);
  const registryPath = path.join(publicDir, 'registry.json');
  fs.writeFileSync(registryPath, JSON.stringify({ entries: [{ name: 'fixture-route',
    owner_refs: ['/Users/' + 'fixture-person/' + 'cc-' + 'workspace/tools-src/fixture/README.md'],
  }] }));
  const rejected = f.invoke(['audit-public', publicDir]);
  assert.equal(rejected.status, 1);
  assert(rejected.body.findings.some((finding) => finding.code === 'absolute_user_path'));
  assert(rejected.body.findings.some((finding) => finding.code === 'private_workspace_path'));
  fs.writeFileSync(registryPath, JSON.stringify({ entries: [{ name: 'fixture-route',
    owner_refs: ['references/fixture-owner.md'],
  }] }));
  assert.equal(f.invoke(['audit-public', publicDir]).status, 0);
}));

test('domain contracts match registered hosts and their children, not parents or suffix lookalikes', () => fixture((f) => {
  f.entry.targets = ['pan.fixture.example'];
  for (const hostname of ['pan.fixture.example', 'child.pan.fixture.example']) {
    const result = f.invoke(['contract', '--target', 'https://' + hostname + '/fixture']);
    assert.equal(result.body.registry_match.entry.name, 'audit-alpha');
  }
  for (const hostname of ['fixture.example', 'notpan.fixture.example', 'pan.fixture.example.evil.invalid']) {
    const result = f.invoke(['contract', '--target', 'https://' + hostname + '/fixture']);
    assert.equal(result.body.registry_match, null);
  }
  assert.deepEqual(f.invocations(), []);
}));

test('exact declared private targets allow explicit discovery without broadening the default inventory', () => fixture((f) => {
  f.entry.visibility = 'local-private';
  f.entry.targets = ['upstream relay'];
  assert.deepEqual(f.invoke(['list']).body.entries, []);
  assert.deepEqual(f.invoke(['list', '--target', 'upstream']).body.entries, []);
  const exact = f.invoke(['list', '--target', 'upstream relay']);
  assert.deepEqual(exact.body.entries.map((entry) => entry.name), ['audit-alpha']);
  assert.equal(f.invoke(['contract', '--target', 'upstream relay']).body.registry_match.entry.name, 'audit-alpha');
  assert.deepEqual(f.invocations(), []);
}));
