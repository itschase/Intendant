import { readdir, readFile } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildColorRolePageMessage,
  buildColorRoleAllCardsMessage,
  COLOR_ROLE_PRESETS,
  colorRoleMaxTotalOptions,
  colorRolePageCapacity,
  DEFAULT_COLOR_PALETTE_STYLE,
  describeRoleColorHonesty,
  detectPresetRoleConflicts,
  detectRoleColorDrift,
  findHigherColoredRoleOverride,
  paginateColorRoleOptions,
  parseColorRoleSettings,
  planColorRoleReaction,
  planColorRoleSelection,
  resolveRoleColorData,
  validateColorRoleDraft,
  type ColorRoleGroupSettings,
  type ColorRoleInventoryRole,
  type ColorRoleOption,
} from '../shared/color-roles';
import { deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import { normalizeReactionRoleDispatch, reactionEmojiKey } from '../shared/reaction-role-events';
import { sha256Hex } from '../worker/lib/crypto';
import { colorPaletteLayout } from '../shared/color-palette-layout';
import { renderColorPalettePageWebp } from '../worker/lib/color-palette-render';
import type { FetchLike } from '../worker/lib/discord-api';
import { handleColorRoles } from '../worker/routes/color-roles';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import { handleDiscordInteraction } from '../worker/routes/interactions';
import type { Env } from '../worker/types';

const guild = '195000000000000001';
const channel = '195000000000000002';
const otherChannel = '195000000000000003';
const member = '295000000000000001';
const owner = '295000000000000002';
const bot = '295000000000000003';
const botRole = '295000000000000004';
const higherColored = '295000000000000005';
const rRed = '295000000000000011';
const rBlue = '295000000000000012';
const rGreen = '295000000000000013';
const rNoColor = '295000000000000014';

const ingestRoot = 'synthetic-color-role-gateway-root-secret-32c';
const timestampSnowflake = (ms: number) => (BigInt(ms - 1_420_070_400_000) << 22n).toString();
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const makeRoleId = (idx: number) => String(295000000000000100n + BigInt(idx));

const adminHarness = vi.hoisted(() => ({ actor: '', hash: '', owner: true }));
vi.mock('../worker/routes/auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('../worker/routes/auth')>(),
  resolveAuthenticatedSession: async () => ({
    session: { user_id: adminHarness.actor, csrf_token_hash: adminHarness.hash },
  }),
}));
vi.mock('../worker/routes/guilds', async (importOriginal) => ({
  ...await importOriginal<typeof import('../worker/routes/guilds')>(),
  authorizeGuildLive: async () => ({ ok: true, guild: { owner: adminHarness.owner, name: 'Color Test Guild', icon: null } }),
}));

function makeOptions(count: number, withEmoji = false): ColorRoleOption[] {
  return Array.from({ length: count }, (_, idx) => ({
    roleId: makeRoleId(idx + 1),
    label: `Color ${idx + 1}`,
    emoji: withEmoji ? ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '🟤', '⚫', '⚪', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '🟫', '⭐', '💎', '🔥', '🌿', '⚡', '🌈', '🍉', '🍇', '🍑', '🍒', '🍓', '🍋', '🫐', '🥝', '🌵', '🌸', '🌺', '🌻', '🪻', '🪨', '🧊', '🫧', '🌊', '🦊'][idx % 40] : undefined,
    colorHexSnapshot: `#${((0x112233 + idx * 0x17293b) & 0xffffff).toString(16).padStart(6, '0')}`,
    roleColorStyle: 'solid',
  }));
}

function makeDistinctEmojiOptions(count: number): ColorRoleOption[] {
  const pool = [
    '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '🟤', '⚫', '⚪', '🟥',
    '🟧', '🟨', '🟩', '🟦', '🟪', '🟫', '⭐', '💎', '🔥', '🌿',
    '⚡', '🌈', '🍉', '🍇', '🍑', '🍒', '🍓', '🍋', '🫐', '🥝',
    '🌵', '🌸', '🌺', '🌻', '🪻', '🪨', '🧊', '🫧', '🌊', '🦊',
    '🐝',
  ];
  return Array.from({ length: count }, (_, idx) => ({
    roleId: makeRoleId(idx + 1),
    label: `Color ${idx + 1}`,
    emoji: pool[idx],
    colorHexSnapshot: `#${((0x224466 + idx * 0x153719) & 0xffffff).toString(16).padStart(6, '0')}`,
    roleColorStyle: 'solid',
  }));
}

describe('shared color roles validation, pagination, color honesty, and switching plans', () => {
  it('uses one dropdown for a single image and never truncates an oversized draft', () => {
    const settings: ColorRoleGroupSettings = {
      title: 'One palette', description: '', channelId: channel, transportMode: 'select', singleChoice: true, allowDeselect: true,
      privatePaging: true, showAllCards: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE, artworkShape: 'single', colorsPerPage: '10', balanceRows: true },
      options: makeOptions(25),
    };
    const valid = parseColorRoleSettings(settings)!;
    expect(valid.paletteStyle.artworkShape).toBe('single');
    expect(valid.privatePaging).toBeUndefined();
    expect(valid.showAllCards).toBeUndefined();
    expect(paginateColorRoleOptions(valid.options, 'select', valid.paletteStyle).map(page => page.options.length)).toEqual([25]);

    const opts = buildColorRoleAllCardsMessage(valid, 'a'.repeat(32), 'b'.repeat(32)).payload.components[0].components
      .flatMap(block => (block as { components?: Array<{ type: number; options?: { value: string }[] }> }).components ?? [])
      .filter(control => control.type === 3).flatMap(control => control.options ?? []);
    expect(opts.map(option => option.value)).toEqual(valid.options.map(option => option.roleId));
    const oversized = { ...settings, options: makeOptions(26) };
    expect(parseColorRoleSettings(oversized)).toBeNull();
    expect(validateColorRoleDraft(oversized).join(' ')).toContain('up to 25 colors');
    expect(oversized.options.length).toBe(26);
    expect(parseColorRoleSettings({ ...settings, transportMode: 'buttons' })).toBeNull();
  });

  it('keeps Channel width palettes bounded and maps their controls to the exact visible page', () => {
    for (const columns of [1, 2, 3, 4, 'auto'] as const) {
      for (const density of ['compact', 'comfortable'] as const) {
        for (const showHex of [true, false]) {
          for (const balanceRows of [true, false]) {
            for (const colorsPerPage of ['10', '12', '15', '20', '25', 'auto'] as const) {
              const settings = parseColorRoleSettings({
                title: 'Channel width palette', channelId: channel, transportMode: 'select', showAllCards: true,
                paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE, columns, density, showHex, balanceRows, colorsPerPage, artworkShape: 'channel' },
                options: makeOptions(50),
              })!;
              expect(settings.paletteStyle.artworkShape).toBe('channel');
              const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
              expect(pages.length).toBeLessThanOrEqual(5);
              expect(pages.flatMap(page => page.options.map(option => option.roleId))).toEqual(settings.options.map(option => option.roleId));
              for (const page of pages) {
                expect(colorPaletteLayout(settings.paletteStyle, page.options.length).height).toBeLessThanOrEqual(460);
              }
            }
          }
        }
      }
    }

    const options = makeOptions(21);
    const settings = parseColorRoleSettings({
      title: 'Channel width palette', channelId: channel, transportMode: 'select', showAllCards: true, options,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE, columns: 'auto', density: 'comfortable', showHex: true, artworkShape: 'channel' },
    })!;
    const stacked = buildColorRoleAllCardsMessage(settings, 'a'.repeat(32), 'b'.repeat(32));
    const [container] = stacked.payload.components;
    const menus = container.components.flatMap(block => (block as { components?: Array<{ type: number; options?: { value: string }[] }> }).components ?? []).filter(control => control.type === 3);
    expect(menus.map(menu => menu.options?.length)).toEqual([12, 9]);
    expect(menus[1].options?.[0].value).toBe(options[12].roleId);
    expect(planColorRoleSelection({ settings, pageIndex: 1, choice: 's', values: [options[12].roleId], currentRoles: [] }).selectedRoleId).toBe(options[12].roleId);
    expect(planColorRoleSelection({ settings, pageIndex: 0, choice: 's', values: [options[12].roleId], currentRoles: [] }).status).toBe('invalid');
    const buttons = { ...settings, transportMode: 'buttons' as const };
    expect(planColorRoleSelection({ settings: buttons, pageIndex: 1, choice: '0', currentRoles: [] }).selectedRoleId).toBe(options[12].roleId);
    const legacy = { ...settings, paletteStyle: { ...settings.paletteStyle, artworkShape: 'tall' as const } };
    expect(paginateColorRoleOptions(options, 'select', legacy.paletteStyle)).toHaveLength(1);
  });

  it('resolves modern colors.primary_color with legacy color fallback and labels gradient/holographic/none honestly', () => {
    expect(resolveRoleColorData({ color: 0 })).toEqual({ colorInt: 0, colorHex: null, roleColorStyle: 'none' });
    expect(resolveRoleColorData({ color: 0x10b981, colors: null })).toEqual({
      colorInt: 0x10b981,
      colorHex: '#10b981',
      roleColorStyle: 'solid',
    });
    expect(
      resolveRoleColorData({
        color: 0x111111,
        colors: { primary_color: 0xe11d48, secondary_color: 0xf97316, tertiary_color: null },
      }),
    ).toEqual({ colorInt: 0xe11d48, colorHex: '#e11d48', roleColorStyle: 'gradient' });
    expect(
      resolveRoleColorData({
        color: 0,
        colors: { primary_color: 0x38bdf8, secondary_color: 0xa855f7, tertiary_color: 0xf472b6 },
      }),
    ).toEqual({ colorInt: 0x38bdf8, colorHex: '#38bdf8', roleColorStyle: 'holographic' });

    expect(describeRoleColorHonesty(null, 'none')).toBe('No color (Discord default)');
    expect(describeRoleColorHonesty('#e11d48', 'gradient')).toContain('Gradient role (base color previewed)');
    expect(describeRoleColorHonesty('#38bdf8', 'holographic')).toContain('Holographic role (base color previewed)');
  });

  it('enforces 1, 20, 25, >25, and 40/50 mode limits cleanly and builds valid multi-page V2 payloads', () => {
    expect(colorRolePageCapacity('buttons')).toBe(20);
    expect(colorRolePageCapacity('select')).toBe(25);
    expect(colorRolePageCapacity('reactions')).toBe(20);
    expect(colorRoleMaxTotalOptions('reactions')).toBe(40);
    expect(colorRoleMaxTotalOptions('buttons')).toBe(50);

    const base: ColorRoleGroupSettings = {
      title: 'Colors',
      description: 'Pick one color',
      channelId: channel,
      transportMode: 'buttons',
      singleChoice: true,
      allowDeselect: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE },
      options: makeOptions(1),
    };
    expect(parseColorRoleSettings(base)?.options).toHaveLength(1);
    expect(paginateColorRoleOptions(makeOptions(20), 'buttons')).toHaveLength(1);
    expect(paginateColorRoleOptions(makeOptions(25), 'buttons').map((p) => p.options.length)).toEqual([20, 5]);
    expect(paginateColorRoleOptions(makeOptions(25), 'select').map((p) => p.options.length)).toEqual([25]);
    expect(paginateColorRoleOptions(makeOptions(26), 'select').map((p) => p.options.length)).toEqual([25, 1]);
    expect(paginateColorRoleOptions(makeOptions(45), 'buttons').map((p) => p.options.length)).toEqual([20, 20, 5]);

    const all = parseColorRoleSettings({ ...base, description: 'Only one introduction', showAllCards: true, transportMode: 'select',
      paletteStyle: { ...base.paletteStyle, colorsPerPage: '12' }, options: makeOptions(50) })!;
    expect(paginateColorRoleOptions(all.options, all.transportMode, all.paletteStyle).map(card => card.options.length)).toEqual([12, 12, 12, 12, 2]);
    const stack = buildColorRoleAllCardsMessage(all, 'a'.repeat(32), 'b'.repeat(32));
    const serialized = JSON.stringify(stack.payload);
    expect(serialized.split('Only one introduction')).toHaveLength(2);
    expect(serialized).not.toMatch(/Page [0-9]+ of [0-9]+/i);
    expect(serialized.split('Clear color')).toHaveLength(2);
    const cards = (stack.payload.components[0] as {components: Array<{type: number; components?: Array<{type: number}>}>}).components;
    expect(cards.filter(card => card.type === 12)).toHaveLength(5);
    expect(cards.at(-1)).toMatchObject({ type: 1, components: [{ type: 2, label: 'Clear color' }] });
    expect(cards.flatMap(card => card.components ?? []).filter(item => item.type === 3)).toHaveLength(5);
    expect(1 + cards.length + cards.flatMap(card => card.components ?? []).length).toBeLessThanOrEqual(40);
    const even = { ...base.paletteStyle, columns: 4 as const, colorsPerPage: '15' as const, balanceRows: true };
    const evenPages = paginateColorRoleOptions(makeOptions(50), 'buttons', even);
    expect(evenPages.map(p => p.options.length)).toEqual([16, 16, 16, 2]);
    expect(evenPages.flatMap(p => p.options.map(o => o.displayNumber))).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(paginateColorRoleOptions(makeOptions(50), 'select', { ...even, colorsPerPage: '25' }).map(p => p.options.length)).toEqual([24, 24, 2]);
    expect(parseColorRoleSettings({ ...base, options: makeOptions(50) })).not.toBeNull();
    expect(parseColorRoleSettings({ ...base, options: makeOptions(51) })).toBeNull();

    // Reactions capped at 40 across 2 pages (stays well under 50 Worker subrequests on publish)
    const react40 = { ...base, transportMode: 'reactions' as const, options: makeDistinctEmojiOptions(40) };
    expect(parseColorRoleSettings(react40)).not.toBeNull();
    expect(paginateColorRoleOptions(react40.options, 'reactions').map((p) => p.options.length)).toEqual([20, 20]);
    expect(parseColorRoleSettings({ ...react40, options: makeDistinctEmojiOptions(41) })).toBeNull();

    // Duplicate role or missing/duplicate reaction emoji rejected
    expect(parseColorRoleSettings({ ...base, options: [base.options[0], base.options[0]] })).toBeNull();
    expect(
      parseColorRoleSettings({
        ...base,
        transportMode: 'reactions',
        options: [
          { ...base.options[0], emoji: '🔴' },
          { ...makeOptions(2)[1], emoji: '🔴' },
        ],
      }),
    ).toBeNull();

    // Multi-page V2 payload with 25 buttons: Page 2 has 5 color buttons + Clear button + MediaGallery attachment
    const settings25 = {
      ...base,
      options: makeOptions(25).map((opt, idx) =>
        idx === 24 ? { ...opt, label: `${'Crimson '.repeat(11)}End` } : opt,
      ),
    };
    const builtP2 = buildColorRolePageMessage({
      settings: settings25,
      groupId: 'a'.repeat(32),
      revision: 'b'.repeat(32),
      pageIndex: 1,
    });
    expect(builtP2.attachmentName).toBe('color-palette-p2.webp');
    expect(builtP2.payload.flags).toBe(1 << 15);
    const container = (builtP2.payload.components as Array<{
      type: number;
      components: Array<{ type: number; components?: Array<{ custom_id: string; label: string }> }>;
    }>)[0];
    expect(container.type).toBe(17);
    const actionRows = container.components.filter((c) => c.type === 1);
    const buttons = actionRows.flatMap((row) => row.components ?? []);
    expect(buttons).toHaveLength(6);
    expect(buttons[4].label.length).toBeLessThanOrEqual(80);
    expect(buttons[5].custom_id).toBe(`icr:${'a'.repeat(32)}:${'b'.repeat(32)}:1:x`);
    const numbered = { ...settings25, paletteStyle: { ...settings25.paletteStyle, showNumbers: false, colorsPerPage: '10' as const, buttonLabelMode: 'number' as const } };
    const compact = buildColorRolePageMessage({ settings: numbered, groupId: 'a'.repeat(32), revision: 'b'.repeat(32), pageIndex: 1 });
    expect(compact.totalPages).toBe(3);
    expect(compact.page.options[0].displayNumber).toBe(11);
    expect(compact.payload.components).toEqual(expect.arrayContaining([expect.objectContaining({components: expect.arrayContaining([
      expect.objectContaining({type: 10, content: expect.stringContaining('11. ')}),
      expect.objectContaining({type: 1, components: expect.arrayContaining([expect.objectContaining({label: '11'})])}),
    ])})]));
    expect(planColorRoleSelection({ settings: numbered, pageIndex: 1, choice: '0', currentRoles: [] }).selectedRoleId).toBe(numbered.options[10].roleId);
  });

  it('plans cross-page single-choice swaps, deselect toggles, reaction plans, conflicts, drift, and higher role overrides', () => {
    const opts = makeDistinctEmojiOptions(26);
    const settings: ColorRoleGroupSettings = {
      title: 'Colors',
      description: '',
      channelId: channel,
      transportMode: 'buttons',
      singleChoice: true,
      allowDeselect: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE },
      options: opts,
    };
    const rolePage1First = opts[0].roleId;
    const rolePage2First = opts[20].roleId;

    // Clicking page 2 choice 0 swaps off page 1 role!
    expect(
      planColorRoleSelection({
        settings,
        pageIndex: 1,
        choice: '0',
        currentRoles: [rolePage1First, higherColored],
      }),
    ).toEqual({ status: 'apply', add: [rolePage2First], remove: [rolePage1First], selectedRoleId: rolePage2First });

    // Re-clicking active role removes when allowDeselect=true, refuses when allowDeselect=false
    expect(
      planColorRoleSelection({
        settings,
        pageIndex: 0,
        choice: '0',
        currentRoles: [rolePage1First],
      }),
    ).toEqual({ status: 'apply', add: [], remove: [rolePage1First], selectedRoleId: null });

    expect(
      planColorRoleSelection({
        settings: { ...settings, allowDeselect: false },
        pageIndex: 0,
        choice: '0',
        currentRoles: [rolePage1First],
      }),
    ).toEqual({ status: 'apply', add: [], remove: [], selectedRoleId: rolePage1First });

    expect(
      planColorRoleSelection({
        settings: { ...settings, allowDeselect: false },
        pageIndex: 0,
        choice: 'x',
        currentRoles: [rolePage1First],
      }),
    ).toEqual({ status: 'deselect_disabled', add: [], remove: [], selectedRoleId: null });

    // Reaction add swaps single choice, remove respects allowDeselect
    const reactSettings = { ...settings, transportMode: 'reactions' as const };
    expect(
      planColorRoleReaction({
        settings: reactSettings,
        pageIndex: 1,
        emojiKey: reactionEmojiKey(opts[20].emoji!)!,
        kind: 'add',
        currentRoles: [rolePage1First],
      }),
    ).toEqual({ status: 'apply', add: [rolePage2First], remove: [rolePage1First], selectedRoleId: rolePage2First });

    expect(
      planColorRoleReaction({
        settings: { ...reactSettings, allowDeselect: false },
        pageIndex: 0,
        emojiKey: reactionEmojiKey(opts[0].emoji!)!,
        kind: 'remove',
        currentRoles: [rolePage1First],
      }),
    ).toEqual({ status: 'deselect_disabled', add: [], remove: [], selectedRoleId: null });

    // Higher colored role override detection & drift & preset conflicts
    const inventory: ColorRoleInventoryRole[] = [
      { id: higherColored, name: 'Admin', position: 10, colorHex: '#ff0000', roleColorStyle: 'solid', assignable: false, blockedReason: 'Above bot' },
      { id: rRed, name: 'Crimson', position: 3, colorHex: '#e11d48', roleColorStyle: 'solid', assignable: true, blockedReason: null },
      { id: rNoColor, name: 'Blank', position: 2, colorHex: null, roleColorStyle: 'none', assignable: true, blockedReason: null },
    ];
    const guildRolesForHigher = inventory.map((r) => ({
      id: r.id,
      name: r.name,
      position: r.position,
      color: r.colorHex ? Number.parseInt(r.colorHex.slice(1), 16) : 0,
    }));
    expect(
      findHigherColoredRoleOverride({
        guildRoles: guildRolesForHigher,
        memberRoles: [higherColored, rRed],
        targetRoleId: rRed,
      })?.roleId,
    ).toBe(higherColored);
    expect(
      findHigherColoredRoleOverride({
        guildRoles: guildRolesForHigher,
        memberRoles: [higherColored],
        targetRoleId: higherColored,
      }),
    ).toBeNull();
    expect(
      detectPresetRoleConflicts(COLOR_ROLE_PRESETS[0].swatches, inventory).filter((c) => c.existingRole !== null),
    ).toHaveLength(1);
    expect(
      detectRoleColorDrift([{ roleId: rRed, label: 'Crimson', colorHexSnapshot: '#00ff00', roleColorStyle: 'solid' }], inventory),
    ).toEqual([
      {
        roleId: rRed,
        label: 'Crimson',
        previousHex: '#00ff00',
        currentHex: '#e11d48',
        currentStyle: 'solid',
      },
    ]);
  });

  it('renders lossless WebP (RIFF/WEBPVP8L) palette images for single, multi-page, no-color, and gradient swatches', async () => {
    const settings: ColorRoleGroupSettings = {
      title: 'Server Swatches',
      description: '',
      channelId: channel,
      transportMode: 'buttons',
      singleChoice: true,
      allowDeselect: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE, columns: 3 },
      options: [
        ...makeOptions(20),
        { roleId: rNoColor, label: 'Uncolored Role', colorHexSnapshot: null, roleColorStyle: 'none' },
        { roleId: rRed, label: 'Gradient Role', colorHexSnapshot: '#f43f5e', roleColorStyle: 'gradient' },
      ],
    };

    const p0 = await renderColorPalettePageWebp({ settings, pageIndex: 0 });
    const p1 = await renderColorPalettePageWebp({ settings, pageIndex: 1 });

    for (const rendered of [p0, p1]) {
      expect(rendered.width).toBe(1280);
      expect(rendered.height).toBeGreaterThan(100);
      expect(rendered.height).toBeLessThanOrEqual(920);
      const header = new TextDecoder().decode(rendered.bytes.subarray(0, 16));
      expect(header.startsWith('RIFF')).toBe(true);
      expect(new TextDecoder().decode(rendered.bytes.subarray(8, 16))).toBe('WEBPVP8L');
    }
    expect(p0.bytes.length).toBeGreaterThan(1500);
    expect(p1.bytes.length).toBeGreaterThan(800);
  });
});

describe('Color Roles Worker routes, Discord interactions, and immediate reaction ingress', () => {
  let mf: Miniflare;
  let db: D1Database;
  let env: Env;
  let pair: CryptoKeyPair;

  beforeAll(async () => {
    pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    mf = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response() } }',
      d1Databases: { DB: 'color-roles-suite' },
    });
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const dir = new NodeURL('../migrations/', import.meta.url);
    for (const name of (await readdir(dir)).filter((n) => /^\d+.*\.sql$/.test(n)).sort()) {
      const sql = await readFile(new NodeURL(name, dir), 'utf8');
      for (const stmt of sql.replace(/^--.*$/gm, '').split(';').filter((s) => s.trim())) {
        await db.prepare(stmt).run();
      }
    }
    env = {
      DB: db,
      DISCORD_BOT_TOKEN: 'synthetic-bot-token',
      DISCORD_CLIENT_ID: bot,
      DISCORD_PUBLIC_KEY: hex((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
      COMMUNITY_INGEST_ROOT: ingestRoot,
      COMMUNITY_REACTION_ROLES_ENABLED: 'true',
    };
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild, 'Color Guild', 'x', 'x').run();
  });

  afterAll(async () => {
    await mf?.dispose();
  });

  beforeEach(async () => {
    await db.batch([
      db.prepare('DELETE FROM color_role_grants'),
      db.prepare('DELETE FROM color_role_claims'),
      db.prepare('DELETE FROM color_role_pages'),
      db.prepare('DELETE FROM color_role_groups'),
      db.prepare('DELETE FROM community_event_intake'),
    ]);
    env.COMMUNITY_REACTION_ROLES_ENABLED = 'true';
  });

  it('creates neutral roles on explicit confirmation, enforces gateway gates, publishes multipart WebP pages without mutating Discord role order, and disables safely', async () => {
    const csrf = 'csrf-color-roles';
    adminHarness.actor = owner;
    adminHarness.owner = true;
    adminHarness.hash = await sha256Hex(csrf);

    const baseRoles = [
      { id: guild, name: '@everyone', permissions: '0', position: 0, color: 0 },
      { id: rNoColor, name: 'No Color Role', permissions: '0', position: 1, color: 0 },
      { id: rRed, name: 'Existing Red', permissions: '0', position: 2, color: 0xe11d48, colors: { primary_color: 0xe11d48, secondary_color: 0xf97316, tertiary_color: null } },
      { id: rBlue, name: 'Existing Blue', permissions: '0', position: 3, color: 0x3b82f6 },
      { id: rGreen, name: 'Existing Green', permissions: '0', position: 4, color: 0x10b981 },
      ...Array.from({ length: 23 }, (_, i) => ({
        id: makeRoleId(i + 1),
        name: `Shade ${i + 1}`,
        permissions: '0',
        position: 5 + i,
        color: 0x224466 + i * 0x050505,
      })),
      { id: botRole, name: 'Intendant', permissions: String((1n << 28n) | (1n << 7n) | (1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 15n) | (1n << 16n) | (1n << 6n)), position: 40, color: 0 },
    ];

    const calls: Array<{ method: string; path: string; isFormData: boolean; bodyText: string }> = [];
    let msgCounter = 100;
    let createRoleCounter = 0;
    let stopCreateWith429 = false;
    let unavailable = false;
    let loseCreateReply = false;
    let hideRecentMessages = false;
    let placementTest = false;
    let refusePlacement = false;
    let interactionEndpoint: string | null = 'https://example.test/interactions';
    const storedMessages = new Map<string, Record<string, unknown>>();

    const fetcher: FetchLike = vi.fn(async (url, init) => {
      const path = new URL(String(url)).pathname.replace('/api/v10', '');
      const method = init?.method ?? 'GET';
      const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
      const bodyText = isFormData ? '[FormData]' : String(init?.body ?? '');
      calls.push({ method, path, isFormData, bodyText });

      if (path === '/applications/@me' && method === 'GET') {
        return Response.json({ id: bot, interactions_endpoint_url: interactionEndpoint });
      }
      if (path === `/guilds/${guild}` && method === 'GET') {
        return Response.json({ id: guild, owner_id: owner, roles: baseRoles.map(r => ({ managed: false, ...r })) });
      }
      if (path === `/guilds/${guild}/roles` && method === 'POST') {
        createRoleCounter++;
        if (stopCreateWith429 && createRoleCounter >= 2) {
          return new Response(JSON.stringify({ retry_after: 5 }), { status: 429, headers: { 'Content-Type': 'application/json' } });
        }
        const parsed = JSON.parse(bodyText) as { name: string; color: number; permissions: string; hoist: boolean; mentionable: boolean };
        expect(parsed.permissions).toBe('0');
        expect(parsed.hoist).toBe(false);
        expect(parsed.mentionable).toBe(false);
        const created = { id: makeRoleId(500 + createRoleCounter), name: parsed.name, position: placementTest ? 1 : 2, color: parsed.color, permissions: '0' };
        baseRoles.push(created);
        return Response.json(created, { status: 200 });
      }
      if (path === `/guilds/${guild}/roles` && method === 'PATCH' && placementTest) {
        if (refusePlacement) return new Response(null, { status: 429 });
        const changes = JSON.parse(bodyText) as Array<{ id: string; position: number }>;
        for (const move of changes) baseRoles.find(r => r.id === move.id)!.position = move.position;
        return Response.json(baseRoles.map(r => ({ managed: false, ...r })));
      }
      if (path === `/guilds/${guild}/channels`) {
        return Response.json([{ id: channel, name: 'colors', type: 0, permission_overwrites: [] }]);
      }
      if (path === `/guilds/${guild}/members/${bot}`) {
        return Response.json({ user: { id: bot }, roles: [botRole] });
      }
      if (path.startsWith(`/channels/${channel}/messages`)) {
        if (unavailable) return new Response(null, { status: 503 });
        const seg = path.split('/').at(-1)!;
        if (method === 'POST' && seg === 'messages') {
          const msgId = `990000000000000${++msgCounter}`;
          expect(isFormData).toBe(true);
          const payloadJson = JSON.parse(String((init!.body as FormData).get('payload_json')));
          const gallery = payloadJson.components[0].components.find((item: { type: number }) => item.type === 12);
          expect(gallery.items[0]).toEqual({ media: { url: expect.stringMatching(/^attachment:\/\//) } });
          expect(payloadJson.attachments[0]).not.toHaveProperty('description');
          const file = (init!.body as FormData).get('files[0]') as Blob;
          expect(file.type).toBe('image/webp');
          const msg = { id: msgId, author: { id: bot }, channel_id: channel, ...payloadJson };
          storedMessages.set(msgId, msg);
          if (loseCreateReply) { loseCreateReply = false; return new Response(null, { status: 503 }); }
          return Response.json(msg);
        }
        if (path.includes('/reactions/')) {
          return method === 'PUT' || method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json([]);
        }
        const msgId = path.split('/')[4];
        if (method === 'GET') {
          if (seg === 'messages') return Response.json(hideRecentMessages ? [] : [...storedMessages.values()]);
          const found = storedMessages.get(msgId);
          return found ? Response.json(found) : Response.json({ code: 10008 }, { status: 404 });
        }
        if (method === 'PATCH') {
          const existing = storedMessages.get(msgId) ?? {};
          const payloadJson = isFormData
            ? JSON.parse(String((init!.body as FormData).get('payload_json')))
            : JSON.parse(bodyText);
          const updated = { ...existing, ...payloadJson };
          storedMessages.set(msgId, updated);
          return Response.json(updated);
        }
        if (method === 'DELETE') {
          storedMessages.delete(msgId);
          return new Response(null, { status: 204 });
        }
      }
      throw new Error(`Unexpected Discord request: ${method} ${path}`);
    });

    const callApi = (payload?: Record<string, unknown>, token = csrf) =>
      handleColorRoles(
        new Request(
          `https://example.test/api/guilds/${guild}/community/color-roles`,
          payload
            ? {
                method: 'POST',
                headers: { Origin: 'https://example.test', 'X-CSRF-Token': token },
                body: JSON.stringify(payload),
              }
            : undefined,
        ),
        env,
        guild,
        fetcher,
      );

    // Ownership & CSRF checks
    adminHarness.owner = false;
    expect((await callApi()).status).toBe(403);
    adminHarness.owner = true;
    expect((await callApi({ action: 'save', settings: {} }, 'bad-csrf')).status).toBe(403);

    // Explicit role creation stops on existing conflict (409) and handles partial 429 cleanly
    const conflictRes = await callApi({
      action: 'create-roles',
      roles: [{ name: 'Existing Red', colorHex: '#e11d48' }],
    });
    expect(conflictRes.status).toBe(409);

    stopCreateWith429 = true;
    const partialRes = await callApi({
      action: 'create-roles',
      roles: [
        { name: 'Citrus', colorHex: '#facc15' },
        { name: 'Ocean', colorHex: '#0284c7' },
      ],
    });
    expect(partialRes.status).toBe(429);
    const partialBody = (await partialRes.json()) as { created: Array<{ id: string; name: string }>; stoppedEarly: boolean };
    expect(partialBody.created).toHaveLength(1);
    expect(partialBody.created[0].name).toBe('Citrus');
    expect(partialBody.stoppedEarly).toBe(true);

    // Save 25 buttons (2 pages) -> preview WebP -> publish multi-page multipart POST
    const opts25 = [
      { roleId: rRed, label: 'Existing Red', colorHexSnapshot: '#e11d48', roleColorStyle: 'gradient' as const },
      ...makeOptions(23),
      { roleId: rNoColor, label: 'Blank', colorHexSnapshot: null, roleColorStyle: 'none' as const },
    ];
    const draft25: ColorRoleGroupSettings = {
      title: 'Member Colors',
      description: 'Pick one swatch below.',
      channelId: channel,
      transportMode: 'buttons',
      singleChoice: true,
      allowDeselect: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE },
      options: opts25,
    };

    const previewRes = await callApi({ action: 'render-preview', settings: draft25, pageIndex: 1 });
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as { base64: string; width: number };
    expect(previewJson.width).toBe(1280);
    expect(atob(previewJson.base64).startsWith('RIFF')).toBe(true);
    expect(atob(previewJson.base64)).toContain('VP8L');

    const noDestination = { ...draft25, channelId: '' };
    const savedResponse = await callApi({ action: 'save', settings: noDestination });
    expect(savedResponse.status).toBe(200);
    const saved = await savedResponse.json() as {
      group: { id: string; revision: string; pages: unknown[]; enabled: boolean; channelId: string };
    };
    expect(saved.group.channelId).toBe('');
    const reloaded = await (await callApi()).json() as { groups: Array<{ id: string; channelId: string }> };
    expect(reloaded.groups.find(g => g.id === saved.group.id)?.channelId).toBe('');
    const noPublish = await callApi({ action: 'publish', id: saved.group.id, revision: saved.group.revision, settings: noDestination });
    expect(noPublish.status).toBe(400);
    expect(calls.some(c => c.path.includes('/messages'))).toBe(false);
    expect(saved.group.enabled).toBe(false);
    expect(saved.group.pages).toEqual([]);

    interactionEndpoint = null;
    const missingDelivery = await callApi({ action: 'publish', id: saved.group.id, revision: saved.group.revision, settings: draft25 });
    expect(missingDelivery.status).toBe(409);
    expect(JSON.stringify(await missingDelivery.json())).toContain('INTERACTION_ENDPOINT_MISSING');
    expect(calls.some(c => c.path.includes('/messages'))).toBe(false);
    interactionEndpoint = 'https://example.test/interactions';

    // Reaction publish blocked when Gateway intake is disabled; Buttons publishes 2 multipart pages
    const blockedReaction = await callApi({
      action: 'publish',
      id: saved.group.id,
      revision: saved.group.revision,
      settings: {
        ...draft25,
        transportMode: 'reactions',
        options: makeDistinctEmojiOptions(4),
      },
    });
    expect(blockedReaction.status).toBe(409);

    const pub1 = (await (await callApi({
      action: 'publish',
      id: saved.group.id,
      revision: saved.group.revision,
      settings: draft25,
    })).json()) as { group: { id: string; revision: string; pages: Array<{ pageIndex: number; messageId: string }> } };
    expect(pub1.group.pages).toHaveLength(2);
    expect(pub1.group.pages[0].messageId).toBeTruthy();
    expect(pub1.group.pages[1].messageId).toBeTruthy();

    // Update palette shrinking to 3 roles: PATCHes page 1 in-place and DELETEs overflow page 2
    const shrunkSettings: ColorRoleGroupSettings = {
      ...draft25,
      options: opts25.slice(0, 3).reverse(),
    };
    const pub2 = (await (await callApi({
      action: 'publish',
      id: pub1.group.id,
      revision: pub1.group.revision,
      settings: shrunkSettings,
    })).json()) as { group: { id: string; revision: string; pages: Array<{ pageIndex: number; messageId: string }> } };
    expect(pub2.group.pages).toHaveLength(1);
    expect(pub2.group.pages[0].messageId).toBe(pub1.group.pages[0].messageId);
    expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith(`/${pub1.group.pages[1].messageId}`))).toBe(true);

    const beforeHandoff = calls.filter(c => c.method !== 'GET').length;
    const adopted = await (await callApi({ action: 'adopt-colors', id: pub2.group.id, revision: pub2.group.revision, adopt: true })).json() as { group: ColorRoleGroupSettings };
    expect(adopted.group).toMatchObject({ id: pub2.group.id, revision: pub2.group.revision,
      adoptedRoleIds: shrunkSettings.options.map(option => option.roleId),
      pages: [expect.objectContaining({ messageId: pub2.group.pages[0].messageId })] });
    expect(calls.filter(c => c.method !== 'GET')).toHaveLength(beforeHandoff);
    expect((await callApi({ action: 'adopt-colors', id: pub2.group.id, revision: pub1.group.revision, adopt: false })).status).toBe(409);
    const revoked = await (await callApi({ action: 'adopt-colors', id: pub2.group.id, revision: pub2.group.revision, adopt: false })).json() as { group: ColorRoleGroupSettings };
    expect(revoked.group.adoptedRoleIds).toEqual([]);

    // An accepted POST that timed out must never be blindly posted again.
    const savedForRecovery = (await (await callApi({ action: 'save', settings: shrunkSettings })).json()) as {
      group: { id: string; revision: string };
    };
    const retryPayload = { action: 'publish', ...savedForRecovery.group, settings: shrunkSettings };
    const countCreates = () => calls.filter(c => c.method === 'POST' && c.path === '/channels/' + channel + '/messages').length;
    const createsBefore = countCreates();
    loseCreateReply = true;
    expect((await callApi(retryPayload)).status).toBe(502);
    expect(countCreates()).toBe(createsBefore + 1);
    const pending = await db.prepare(
      'SELECT g.enabled,p.message_id,p.content_hash FROM color_role_pages p JOIN color_role_groups g ON g.id=p.group_id AND g.guild_id=p.guild_id WHERE g.guild_id=? AND g.id=?',
    ).bind(guild, savedForRecovery.group.id).first<{ enabled: number; message_id: string | null; content_hash: string }>();
    expect(pending).toMatchObject({ enabled: 0, message_id: null, content_hash: expect.stringMatching(/^pending:/) });
    hideRecentMessages = true;
    expect((await callApi(retryPayload)).status).toBe(409);
    expect(countCreates()).toBe(createsBefore + 1);
    hideRecentMessages = false;
    expect((await callApi(retryPayload)).status).toBe(200);
    expect(countCreates()).toBe(createsBefore + 1);

    const singleDraft = { ...draft25, title: 'One post', privatePaging: true as const };
    const oneSaved = await (await callApi({ action: 'save', settings: singleDraft })).json() as { group: { id: string; revision: string } };
    const oneBefore = countCreates();
    const onePublished = await callApi({ action: 'publish', ...oneSaved.group, settings: singleDraft });
    expect(onePublished.status).toBe(200);
    const one = await onePublished.json() as { group: {pages: Array<{messageId: string}>} };
    expect(countCreates()).toBe(oneBefore + 1);
    expect(one.group.pages).toHaveLength(1);
    expect(storedMessages.get(one.group.pages[0].messageId)?.attachments).toHaveLength(2);
    expect(JSON.stringify(storedMessages.get(one.group.pages[0].messageId))).toContain('Browse colors');
    const showAll = await callApi({ action: 'publish', ...one.group, id: oneSaved.group.id, settings: { ...singleDraft, privatePaging: undefined, showAllCards: true, transportMode: 'select', paletteStyle: { ...singleDraft.paletteStyle, colorsPerPage: '12' } } });
    expect(showAll.status).toBe(200);
    const stacked = await showAll.json() as { group: {pages: Array<{messageId: string}>} };
    expect(stacked.group.pages[0].messageId).toBe(one.group.pages[0].messageId);
    expect(countCreates()).toBe(oneBefore + 1);
    const stackPayload = JSON.stringify(storedMessages.get(stacked.group.pages[0].messageId));
    expect(stackPayload).not.toContain('Browse colors');
    expect(stackPayload).toContain('color-palette-p1.webp');
    expect(stackPayload).toContain('color-palette-p2.webp');

    // Proof: NEVER sends Discord role reorder (PATCH /guilds/:id/roles)
    expect(calls.some((c) => c.method === 'PATCH' && c.path === `/guilds/${guild}/roles`)).toBe(false);

    // Disable succeeds in D1 even if Discord becomes unreachable
    unavailable = true;
    const disabled = (await (await callApi({
      action: 'disable',
      id: pub2.group.id,
      revision: pub2.group.revision,
    })).json()) as { group: { enabled: boolean }; controlsRemoved: boolean };
    expect(disabled.group.enabled).toBe(false);
    expect(disabled.controlsRemoved).toBe(false);

    // Only an explicit preset placement request can reorder roles.
    placementTest = true;
    stopCreateWith429 = false;
    const descending = () => [...baseRoles].sort((a, b) => b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    baseRoles.filter(r => r.id !== guild).sort((a, b) => a.position - b.position).forEach((r, i) => { r.position = i + 2; });
    const before = descending();
    const anchor = before[2];
    const postCount = () => calls.filter(c => c.method === 'POST' && c.path === `/guilds/${guild}/roles`).length;
    const beforeInvalid = postCount();
    expect((await callApi({ action: 'create-roles', placementAfterRoleId: guild, roles: [{name: 'Rejected anchor', colorHex: '#334455'}] })).status).toBe(400);
    expect(postCount()).toBe(beforeInvalid);
    const placed = await (await callApi({ action: 'create-roles', placementAfterRoleId: anchor.id, roles: [{name: 'Placed swatch', colorHex: '#334455'}, {name: 'Second swatch', colorHex: '#445566'}] })).json() as {created: Array<{id: string}>; warnings?: string[]};
    expect(placed.warnings).toBeUndefined();
    expect(descending().map(r => r.id)).toEqual([...before.slice(0, 3).map(r => r.id), placed.created[0].id, placed.created[1].id, ...before.slice(3).map(r => r.id)]);
    const patchCount = calls.filter(c => c.method === 'PATCH' && c.path === `/guilds/${guild}/roles`).length;
    expect(patchCount).toBe(1);
    baseRoles.filter(r => r.id !== guild).sort((a, b) => a.position - b.position).forEach((r, i) => { r.position = i + 2; });
    refusePlacement = true;
    const unconfirmed = await (await callApi({ action: 'create-roles', placementAfterRoleId: anchor.id, roles: [{name: 'Unconfirmed swatch', colorHex: '#334456'}] })).json() as {created: Array<{id: string}>; warnings: string[]};
    expect(unconfirmed.created).toHaveLength(1);
    expect(unconfirmed.warnings[0]).toContain('did not confirm');
    expect(calls.filter(c => c.method === 'PATCH' && c.path === `/guilds/${guild}/roles`)).toHaveLength(patchCount + 1);
  });

  it('processes signed button/select interactions with audit preservation, higher-role notice, dedupe, and fail-closed reactions', async () => {
    // Always hit the sampled cleanup path so an immediate retry cannot silently lose its claim.
    const clock = Date.now();
    const now = clock - Number((BigInt(timestampSnowflake(clock)) >> 22n) % 32n);
    const joinedAt = new Date(now - 3_600_000).toISOString();
    const msgPage1 = '195000000000000201';
    const msgPage2 = '195000000000000202';
    const groupButtons = 'b'.repeat(32);
    const revButtons = 'c'.repeat(32);
    const groupReact = 'd'.repeat(32);
    const revReact = 'e'.repeat(32);

    const twentyTwoOpts: ColorRoleOption[] = [
      { roleId: rRed, label: 'Red', colorHexSnapshot: '#e11d48', roleColorStyle: 'solid' },
      { roleId: rBlue, label: 'Blue', colorHexSnapshot: '#3b82f6', roleColorStyle: 'solid' },
      ...makeOptions(20).map((o, i) => ({ ...o, roleId: i === 18 ? rGreen : o.roleId })),
    ];
    const buttonsSettings: ColorRoleGroupSettings = {
      title: 'Colors',
      description: '',
      channelId: channel,
      transportMode: 'buttons',
      singleChoice: true,
      allowDeselect: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE },
      options: twentyTwoOpts,
    };

    const reactSettings: ColorRoleGroupSettings = {
      title: 'Reaction Colors',
      description: '',
      channelId: otherChannel,
      transportMode: 'reactions',
      singleChoice: true,
      allowDeselect: true,
      paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE },
      options: [
        { roleId: rRed, label: 'Red', emoji: '🔴', colorHexSnapshot: '#e11d48', roleColorStyle: 'solid' },
        { roleId: rBlue, label: 'Blue', emoji: '🔵', colorHexSnapshot: '#3b82f6', roleColorStyle: 'solid' },
      ],
    };

    await db.batch([
      db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guild),
      db
        .prepare(
          `INSERT INTO color_role_groups(guild_id,id,channel_id,revision,settings_json,style_hash,enabled,updated_by,updated_at)
           VALUES (?,?,?,?,?,?,1,?,?)`,
        )
        .bind(guild, groupButtons, channel, revButtons, JSON.stringify(buttonsSettings), 'h1', owner, now),
      db
        .prepare(
          `INSERT INTO color_role_pages(guild_id,group_id,page_index,message_id,attachment_name,content_hash)
           VALUES (?,?,?,?,?,?)`,
        )
        .bind(guild, groupButtons, 0, msgPage1, 'color-palette-p1.webp', 'c1'),
      db
        .prepare(
          `INSERT INTO color_role_pages(guild_id,group_id,page_index,message_id,attachment_name,content_hash)
           VALUES (?,?,?,?,?,?)`,
        )
        .bind(guild, groupButtons, 1, msgPage2, 'color-palette-p2.webp', 'c2'),
      db
        .prepare(
          `INSERT INTO color_role_groups(guild_id,id,channel_id,revision,settings_json,style_hash,enabled,updated_by,updated_at)
           VALUES (?,?,?,?,?,?,1,?,?)`,
        )
        .bind(guild, groupReact, otherChannel, revReact, JSON.stringify(reactSettings), 'h2', owner, now),
      db
        .prepare(
          `INSERT INTO color_role_pages(guild_id,group_id,page_index,message_id,attachment_name,content_hash)
           VALUES (?,?,?,?,?,?)`,
        )
        .bind(guild, groupReact, 0, '195000000000000203', 'color-palette-p1.webp', 'c3'),
    ]);

    let actor = member;
    let memberRoles = [higherColored];
    let audit: unknown[] = [];
    const responses: string[] = [];
    const pageResponses: Array<Record<string, unknown>> = [];
    const writes: Array<{ method: string; role: string }> = [];
    const discordRoles = [
      { id: guild, name: '@everyone', permissions: '0', position: 0, color: 0 },
      { id: rRed, name: 'Red', permissions: '0', position: 1, color: 0xe11d48 },
      { id: rBlue, name: 'Blue', permissions: '0', position: 2, color: 0x3b82f6 },
      { id: rGreen, name: 'Green', permissions: '0', position: 3, color: 0x10b981 },
      ...twentyTwoOpts
        .slice(2)
        .filter((o) => o.roleId !== rGreen)
        .map((o, i) => ({ id: o.roleId, name: o.label, permissions: '0', position: 4 + i, color: 0x555555 })),
      { id: higherColored, name: 'Founder', permissions: '0', position: 35, color: 0xfacc15 },
      { id: botRole, name: 'Intendant', permissions: String((1n << 28n) | (1n << 7n)), position: 40, color: 0 },
    ];

    const fetcher: FetchLike = vi.fn(async (url, init) => {
      const parsedUrl = new URL(String(url));
      const path = parsedUrl.pathname.replace('/api/v10', '');
      if (path === `/guilds/${guild}`) {
        return Response.json({ id: guild, owner_id: owner, roles: discordRoles });
      }
      if (path.endsWith('/channels')) {
        return Response.json([
          { id: channel, type: 0, permission_overwrites: [] },
          { id: otherChannel, type: 0, permission_overwrites: [] },
        ]);
      }
      if (path.endsWith(`/members/${bot}`)) {
        return Response.json({ user: { id: bot }, roles: [botRole] });
      }
      if (path.endsWith(`/members/${actor}`)) {
        return Response.json({ user: { id: actor }, roles: memberRoles, joined_at: joinedAt });
      }
      if (path.endsWith('/audit-logs')) {
        return Response.json({ audit_log_entries: audit });
      }
      if (path === `/channels/${channel}/messages/${msgPage1}`) {
        return Response.json({ id: msgPage1, channel_id: channel, author: { id: bot }, attachments: [1, 2].map(i => ({ filename: `color-palette-p${i}.webp`, url: `https://cdn.discordapp.com/attachments/${channel}/195000000000000040/color-palette-p${i}.webp?ex=111` })) });
      }
      if (path.endsWith('/messages/@original')) {
        const body = JSON.parse(String(init?.body));
        responses.push(body.content);
        pageResponses.push(body);
        return new Response(null, { status: 204 });
      }
      if (path.includes('/reactions/') && init?.method === undefined) {
        return Response.json([{ id: member }]);
      }
      if (path.includes('/roles/') && init?.method) {
        const target = path.split('/').at(-1)!;
        writes.push({ method: init.method, role: target });
        if (init.method === 'PUT') {
          if (!memberRoles.includes(target)) memberRoles.push(target);
          audit.unshift({
            id: timestampSnowflake(now + 100),
            action_type: 25,
            target_id: actor,
            user_id: bot,
            reason: decodeURIComponent(new Headers(init.headers).get('X-Audit-Log-Reason')!),
            changes: [{ key: '$add', new_value: [{ id: target }] }],
          });
        } else {
          memberRoles = memberRoles.filter((id) => id !== target);
        }
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected Discord test call: ${init?.method ?? 'GET'} ${path}`);
    });

    let seq = 0n;
    const click = async (pageIndex: number, choice: string | number, opts: { id?: string; messageId?: string; revision?: string; recipientId?: string; flags?: number } = {}) => {
      const id = opts.id ?? (BigInt(timestampSnowflake(now)) + ++seq).toString();
      const messageId = opts.messageId ?? (pageIndex === 0 ? msgPage1 : msgPage2);
      const body = JSON.stringify({
        id,
        type: 3,
        application_id: bot,
        guild_id: guild,
        channel_id: channel,
        data: { custom_id: `${opts.recipientId ? 'icp' : 'icr'}:${groupButtons}:${opts.revision ?? revButtons}:${pageIndex}:${choice}${opts.recipientId ? ':' + opts.recipientId : ''}`, component_type: 2 },
        token: 'tok',
        message: { id: messageId, channel_id: channel, author: { id: bot }, flags: opts.flags },
        member: { user: { id: actor } },
      });
      const ts = String(Math.floor(now / 1000));
      const sig = await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(ts + body));
      let queued: Promise<unknown> | undefined;
      const res = await handleDiscordInteraction(
        new Request('https://example.test/interactions', {
          method: 'POST',
          body,
          headers: { 'x-signature-timestamp': ts, 'x-signature-ed25519': hex(sig) },
        }),
        env,
        {
          fetcher,
          nowMs: now,
          context: {
            waitUntil: (w) => {
              queued = w;
            },
          },
        },
      );
      await queued;
      return { id, status: res.status, data: await res.json() as { type: number; data?: { flags: number } } };
    };

    // Stale message or revision ignored cleanly
    await click(0, 0, { messageId: guild });
    expect(writes).toEqual([]);
    await click(0, 0, { revision: 'f'.repeat(32) });
    expect(writes).toEqual([]);

    // 1. Page 1 choice 0 grants rRed AND reports higher colored @Founder override warning
    const first = await click(0, 0);
    expect(writes).toEqual([{ method: 'PUT', role: rRed }]);
    expect(responses.at(-1)).toContain('Applied **Red**');
    expect(responses.at(-1)).toContain('**Founder**');

    // Duplicate interaction ID deduped
    await click(0, 0, { id: first.id });
    expect(writes).toHaveLength(1);

    // 2. Cross-page choice (Page 2 index 0 = rGreen) removes rRed and adds rGreen
    await click(1, 0);
    expect(writes.slice(1)).toEqual([
      { method: 'DELETE', role: rRed },
      { method: 'PUT', role: rGreen },
    ]);
    expect(memberRoles).toEqual([higherColored, rGreen]);

    // 3. Clear button removes rGreen
    await click(1, 'x');
    expect(memberRoles).toEqual([higherColored]);

    // 4. Moderator-granted role is preserved rather than removed
    memberRoles.push(rRed);
    audit = [
      {
        id: timestampSnowflake(now + 200),
        action_type: 25,
        target_id: member,
        user_id: owner,
        changes: [{ key: '$add', new_value: [{ id: rRed }] }],
      },
      ...audit,
    ];
    await click(0, 1);
    expect(responses.at(-1)).toContain('not granted by this color picker');
    expect(memberRoles).toContain(rRed);

    // Allow the picker to take over only the reviewed existing colors.
    const beforeAdoption = writes.length;
    await db.prepare('UPDATE color_role_groups SET settings_json=? WHERE guild_id=? AND id=?')
      .bind(JSON.stringify({ ...buttonsSettings, adoptedRoleIds: [rRed, rBlue] }), guild, groupButtons).run();
    await click(0, 1);
    expect(writes.slice(beforeAdoption)).toEqual([{ method: 'PUT', role: rBlue }, { method: 'DELETE', role: rRed }]);
    expect(memberRoles).toEqual([higherColored, rBlue]);
    await click(0, 'x');
    expect(memberRoles).toEqual([higherColored]);
    // If an adopted role gains privileges after approval, neither role changes.
    memberRoles.push(rRed);
    const editedRole = discordRoles.find(role => role.id === rRed)!;
    const originalPermissions = editedRole.permissions;
    editedRole.permissions = String(1n << 3n);
    const beforeElevated = writes.length;
    await click(0, 1);
    expect(writes).toHaveLength(beforeElevated);
    expect(memberRoles).toEqual([higherColored, rRed]);
    editedRole.permissions = originalPermissions;

    // The owner can assign themself a neutral swatch even if their unrelated Founder role is higher.
    actor = owner;
    memberRoles = [higherColored];
    discordRoles.find(role => role.id === higherColored)!.position = 70;
    const writesBeforeOwner = writes.length;
    await click(0, 0);
    expect(writes.slice(writesBeforeOwner)).toEqual([{ method: 'PUT', role: rRed }]);
    expect(memberRoles).toEqual([higherColored, rRed]);
    expect(responses.at(-1)).toContain('**Founder**');
    discordRoles.find(role => role.id === rBlue)!.permissions = String(1n << 3n);
    await click(0, 1);
    expect(writes).toHaveLength(writesBeforeOwner + 1);
    expect(memberRoles).toEqual([higherColored, rRed]);
    actor = member;

    // A one-post panel opens a private copy and updates only that member's copy.
    await db.prepare('UPDATE color_role_groups SET settings_json=? WHERE guild_id=? AND id=?')
      .bind(JSON.stringify({ ...buttonsSettings, privatePaging: true }), guild, groupButtons).run();
    await db.prepare('DELETE FROM color_role_pages WHERE guild_id=? AND group_id=? AND page_index=1').bind(guild, groupButtons).run();
    const beforeBrowse = writes.length;
    const opened = await click(0, 'o');
    expect(opened.data).toEqual({ type: 5, data: { flags: 64 } });
    expect(JSON.stringify(pageResponses.at(-1))).toContain('color-palette-p1.webp');
    expect(JSON.stringify(pageResponses.at(-1))).toContain(`icp:${groupButtons}:${revButtons}:1:p:${member}`);
    const other = await click(1, 'p', { flags: 64, recipientId: owner });
    expect(other.data.type).toBe(4);
    const next = await click(1, 'p', { flags: 64, recipientId: member });
    expect(next.data.type).toBe(6);
    expect(JSON.stringify(pageResponses.at(-1))).toContain('color-palette-p2.webp');
    expect(writes).toHaveLength(beforeBrowse);
    memberRoles = [];
    const picked = await click(1, 0, { flags: 64, recipientId: member });
    expect(picked.data).toEqual({ type: 5, data: { flags: 64 } });
    expect(writes.at(-1)).toEqual({ method: 'PUT', role: rGreen });

    // Valid legacy envelopes for this Color Roles message are suppressed until safely supported.
    memberRoles = [];
    audit = [];
    const companion = { ...env, GATEWAY_TOKEN: 'f'.repeat(64), COMMUNITY_GATEWAY_GUILD_ID: guild };
    const sendSignedReaction = async (packet: Record<string, unknown>, scoped = false) => {
      const normalized = normalizeReactionRoleDispatch(packet, 'gw-session-1', now)!;
      const signed = await signCommunityEvent(normalized, await deriveCommunityGuildKey(scoped ? companion.GATEWAY_TOKEN : ingestRoot, guild), now);
      let queued: Promise<unknown> | undefined;
      const res = await handleCommunityIngest(
        new Request('https://test.invalid/api/internal/community/events', { ...signed, method: 'POST' }),
        scoped ? companion : env,
        now,
        {
          fetcher,
          waitUntil: (w) => {
            queued = w;
          },
        },
      );
      await queued;
      return res.status;
    };

    expect(
      await sendSignedReaction({
        op: 0,
        t: 'MESSAGE_REACTION_ADD',
        s: 10,
        d: { guild_id: guild, channel_id: otherChannel, message_id: '195000000000000203', user_id: member, emoji: { id: null, name: '🔴' } },
      }),
    ).toBe(204);
    expect(memberRoles).toEqual([]);

    expect(
      await sendSignedReaction({
        op: 0,
        t: 'MESSAGE_REACTION_ADD',
        s: 9,
        d: { guild_id: guild, channel_id: otherChannel, message_id: '195000000000000203', user_id: member, emoji: { id: null, name: '🔵' } },
      }),
    ).toBe(204);
    expect(memberRoles).toEqual([]);

    expect(
      await sendSignedReaction({
        op: 0,
        t: 'MESSAGE_REACTION_ADD',
        s: 11,
        d: { guild_id: guild, channel_id: otherChannel, message_id: '195000000000000203', user_id: member, emoji: { id: null, name: '🔵' } },
      }),
    ).toBe(204);
    expect(memberRoles).toEqual([]);

    expect(
      await sendSignedReaction({
        op: 0,
        t: 'MESSAGE_REACTION_REMOVE',
        s: 12,
        d: { guild_id: guild, channel_id: otherChannel, message_id: '195000000000000203', user_id: member, emoji: { id: null, name: '🔵' } },
      }),
    ).toBe(204);
    expect(memberRoles).toEqual([]);
    const beforeUnsupported = writes.length;
    expect(await sendSignedReaction({
      op: 0, t: 'MESSAGE_REACTION_ADD', s: 13,
      d: { guild_id: guild, channel_id: otherChannel, message_id: '195000000000000203', user_id: member, emoji: { id: null, name: '🔴' } },
    }, true)).toBe(403);
    expect(writes).toHaveLength(beforeUnsupported);
  });
});
