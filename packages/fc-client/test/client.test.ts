import { describe, expect, it } from 'vitest';
import { FcClient, type FcClientOptions } from '../src/client.js';
import { FcClientError } from '../src/errors.js';
import { MockTransport, mspResponse, text } from './helpers/mock-transport.js';

const BACKUP_RESPONSE = text(
  'diff all\r\n# version\r\n# Betaflight / STM32F405 (S405) 4.5.2 Jan  1 2026 / 00:00:00 (abc) MSP API: 1.46\r\nset foo = 0\r\nset bar = OFF\r\n# ',
);

async function open(
  chunks: Array<Uint8Array | null | Error>,
  options: Partial<Omit<FcClientOptions, 'transport'>> = {},
): Promise<{ client: FcClient; transport: MockTransport }> {
  const transport = new MockTransport(chunks);
  const client = new FcClient({
    transport,
    timeoutMs: 40,
    cliTimeoutMs: 80,
    ...options,
  });
  await client.open();
  return { client, transport };
}

async function withBackup(
  extra: Array<Uint8Array | null | Error>,
  options: Partial<Omit<FcClientOptions, 'transport'>> = {},
): Promise<{ client: FcClient; transport: MockTransport }> {
  const opened = await open([text('# '), BACKUP_RESPONSE, ...extra], options);
  await opened.client.readDiffAll();
  return opened;
}

describe('FcClient MSP metadata', () => {
  it('reads API version, variant, and firmware version', async () => {
    const { client } = await open([
      mspResponse(1, [1, 46, 0]),
      mspResponse(2, [0x42, 0x54, 0x46, 0x4c]),
      mspResponse(3, [4, 5, 2]),
    ]);
    await expect(client.readMetadata()).resolves.toEqual({
      apiVersion: '46.0',
      protocolVersion: 1,
      variant: 'BTFL',
      version: '4.5.2',
    });
  });

  it('handles a frame split into partial chunks', async () => {
    const all = Uint8Array.from([
      ...mspResponse(1, [1, 46, 0]),
      ...mspResponse(2, [0x42, 0x54, 0x46, 0x4c]),
      ...mspResponse(3, [4, 5, 2]),
    ]);
    const { client } = await open([
      all.slice(0, 2),
      all.slice(2, 7),
      all.slice(7, 12),
      all.slice(12),
    ]);
    const metadata = await client.readMetadata();
    expect(metadata.version).toBe('4.5.2');
    expect(metadata.variant).toBe('BTFL');
  });

  it('surfaces a checksum error as PROTOCOL_ERROR', async () => {
    const broken = mspResponse(1, [1, 46, 0]);
    broken[broken.length - 1] = broken[broken.length - 1]! ^ 0xff;
    const { client } = await open([broken]);
    await expect(client.readMetadata()).rejects.toMatchObject({ code: 'PROTOCOL_ERROR' });
  });

  it('times out without a response', async () => {
    const { client } = await open([]);
    await expect(client.readMetadata()).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('reports DISCONNECTED when the port closes', async () => {
    const { client } = await open([null]);
    await expect(client.readMetadata()).rejects.toMatchObject({ code: 'DISCONNECTED' });
  });
});

describe('FcClient CLI reads', () => {
  it('captures diff all and its SHA-256', async () => {
    const { client, transport } = await open([text('# '), BACKUP_RESPONSE]);
    const backup = await client.readDiffAll();
    expect(backup.text).toContain('set foo = 0');
    expect(backup.text).not.toContain('diff all\r\n');
    expect(backup.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(client.backupSha256).toBe(backup.sha256);
    expect(transport.writtenText()).toContain('diff all');
  });

  it('parses the flash size from status', async () => {
    const { client } = await open([
      text('# '),
      text('status\r\nMCU F405\r\nFlash: 16MB\r\n# '),
    ]);
    await expect(client.readStatus()).resolves.toMatchObject({ flashSizeMb: 16 });
  });

  it('does not treat a missing flash line as zero', async () => {
    const { client } = await open([text('# '), text('status\r\nMCU F405\r\n# ')]);
    const status = await client.readStatus();
    expect(status.flashSizeMb).toBeNull();
  });
});

describe('FcClient guarded writes', () => {
  it('refuses to write without backupConfirmed', async () => {
    const { client } = await withBackup([]);
    await expect(
      client.applyCommands(['set foo = 1'], { backupConfirmed: false as true }),
    ).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
  });

  it('refuses to write without a same-session backup', async () => {
    const { client } = await open([]);
    await expect(
      client.applyCommands(['set foo = 1'], { backupConfirmed: true }),
    ).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
  });

  it('refuses a mismatched confirmed SHA-256', async () => {
    const { client } = await withBackup([]);
    await expect(
      client.applyCommands(['set foo = 1'], {
        backupConfirmed: true,
        backupSha256: 'deadbeef',
      }),
    ).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
  });

  it('applies a full batch and keeps save as a separate explicit step', async () => {
    const { client, transport } = await withBackup([
      text('set foo = 1\r\n# '),
      text('set bar = 0\r\n# '),
      text('saved\r\n# '),
    ]);
    const result = await client.applyCommands(['set foo = 1', 'set bar = 0'], {
      backupConfirmed: true,
    });
    expect(result.ok).toBe(true);
    expect(transport.writtenText()).not.toContain('save\r\n');
    await expect(client.saveConfig({ confirm: true })).resolves.toEqual({ rebooted: false });
    expect(transport.writtenText()).toContain('save\r\n');
  });

  it('reading a fresh diff all resets the prior apply success', async () => {
    const { client } = await withBackup([
      text('set foo = 1\r\n# '),
      BACKUP_RESPONSE,
    ]);
    await client.applyCommands(['set foo = 1'], { backupConfirmed: true });
    await client.readDiffAll();
    await expect(client.saveConfig({ confirm: true })).rejects.toMatchObject({
      code: 'BACKUP_REQUIRED',
    });
  });

  it('stops on a partial CLI error and never saves the batch', async () => {
    const { client, transport } = await withBackup([
      text('set foo = 1\r\n# '),
      text('### ERROR: invalid name\r\n# '),
    ]);
    const result = await client.applyCommands(['set foo = 1', 'set bar = 999'], {
      backupConfirmed: true,
    });
    expect(result.ok).toBe(false);
    expect(result.failedIndex).toBe(1);
    expect(result.failedCommand).toBe('set bar = 999');
    expect(transport.writtenText()).not.toContain('save\r\n');
    await expect(client.saveConfig({ confirm: true })).rejects.toMatchObject({
      code: 'BACKUP_REQUIRED',
    });
  });

  it('sends rollback through the same guarded path without saving', async () => {
    const { client, transport } = await withBackup([
      text('set foo = 0\r\n# '),
      text('set bar = OFF\r\n# '),
    ]);
    const result = await client.rollback(['set foo = 0', 'set bar = OFF'], {
      backupConfirmed: true,
    });
    expect(result.ok).toBe(true);
    expect(transport.writtenText()).not.toContain('save\r\n');
  });

  it('rejects a non-set command before writing it', async () => {
    const { client, transport } = await withBackup([]);
    await expect(
      client.applyCommands(['save'], { backupConfirmed: true }),
    ).rejects.toMatchObject({ code: 'PROTOCOL_ERROR' });
    expect(transport.writtenText()).not.toContain('save\r\n');
  });

  it('does not retry save after a timeout', async () => {
    const { client, transport } = await withBackup(
      [text('set foo = 1\r\n# ')],
      { cliTimeoutMs: 30 },
    );
    await client.applyCommands(['set foo = 1'], { backupConfirmed: true });
    const error = await client.saveConfig({ confirm: true }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(FcClientError);
    expect((error as FcClientError).code).toBe('TIMEOUT');
    expect((error as FcClientError).message).toContain('do not retry');
    const saves = transport.writtenText().split('save\r\n').length - 1;
    expect(saves).toBe(1);
  });

  it('reports a CLI error on save instead of a false success', async () => {
    const { client } = await withBackup([
      text('set foo = 1\r\n# '),
      text('### ERROR: save failed\r\n# '),
    ]);
    await client.applyCommands(['set foo = 1'], { backupConfirmed: true });
    await expect(client.saveConfig({ confirm: true })).rejects.toMatchObject({
      code: 'PROTOCOL_ERROR',
    });
  });

  it('treats a disconnect after save as a reboot', async () => {
    const { client } = await withBackup([text('set foo = 1\r\n# '), null]);
    await client.applyCommands(['set foo = 1'], { backupConfirmed: true });
    await expect(client.saveConfig({ confirm: true })).resolves.toEqual({ rebooted: true });
  });

  it('close releases the transport and clears the guarded write state', async () => {
    const { client, transport } = await withBackup([text('set foo = 1\r\n# ')]);
    await client.applyCommands(['set foo = 1'], { backupConfirmed: true });
    await client.close();
    expect(transport.closed).toBe(true);
    expect(client.backupSha256).toBeNull();
    await expect(
      client.applyCommands(['set foo = 1'], { backupConfirmed: true }),
    ).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
  });
});
