/**
 * v0.2 FC client: MSP v1 metadata reads and guarded CLI access.
 *
 * Safety model:
 * - MSP is read-only metadata.
 * - CLI reads (`diff all`, `status`) are always allowed once connected.
 * - CLI writes require an explicit `backupConfirmed: true` AND a `diff all`
 *   backup captured earlier on this same connection.
 * - A batch stops at the first CLI error. `save` is a separate explicit call
 *   and is never sent by the batch, so a partial failure is never persisted.
 * - `save` is never retried: after a timeout the FC state is unknown.
 */
import { FcClientError } from './errors.js';
import {
  encodeMspV1,
  MspV1Parser,
  MSP_COMMANDS,
  type MspFrame,
} from './msp.js';
import type { SerialTransport } from './transport.js';

const DEFAULT_TIMEOUT_MS = 1_500;
const DEFAULT_CLI_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_CLI_BYTES = 2_000_000;

const CLI_PROMPT_RE = /(?:^|\r?\n)# ?$/;
const CLI_ERROR_RES = [/^### ERROR.*$/im, /^Unknown command.*$/im, /^Invalid name.*$/im];
const WRITE_COMMAND_RE = /^set\s+[A-Za-z0-9_]+\s*=\s*\S.*$/;

const ASCII_ENCODER = new TextEncoder();

export interface FcClientOptions {
  readonly transport: SerialTransport;
  readonly timeoutMs?: number;
  readonly cliTimeoutMs?: number;
  readonly maxCliReadBytes?: number;
}

export interface FcMetadata {
  readonly apiVersion: string | null;
  readonly protocolVersion: number | null;
  readonly variant: string | null;
  readonly version: string | null;
}

export interface CliBackupRead {
  readonly text: string;
  readonly sha256: string;
}

export interface FcStatus {
  readonly raw: string;
  readonly flashSizeMb: number | null;
}

export interface CliCommandResponse {
  readonly command: string;
  readonly output: string;
}

export interface CliBatchResult {
  readonly ok: boolean;
  readonly sent: readonly string[];
  readonly failedIndex: number | null;
  readonly failedCommand: string | null;
  readonly responses: readonly CliCommandResponse[];
}

export interface BackupConfirmation {
  readonly backupConfirmed: true;
  /** Optional: the SHA the caller saw. Mismatch refuses the write. */
  readonly backupSha256?: string;
}

export interface SaveResult {
  readonly rebooted: boolean;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  if (!(Number.isFinite(ms) && ms > 0)) throw new FcClientError('TIMEOUT', `Invalid timeout for ${what}`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new FcClientError('TIMEOUT', `Timed out after ${ms} ms while ${what}`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function cliErrorOf(output: string): string | null {
  for (const re of CLI_ERROR_RES) {
    const match = re.exec(output);
    if (match !== null) return match[0].trim();
  }
  return null;
}

function stripCommandEnvelope(raw: string, command: string): string {
  let text = raw;
  const newline = text.indexOf('\n');
  const firstLine = (newline === -1 ? text : text.slice(0, newline)).replace(/\r$/, '').trim();
  if (firstLine === command) text = newline === -1 ? '' : text.slice(newline + 1);
  return text.replace(/(?:\r?\n)?# ?$/, '');
}

async function digestSha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto.subtle;
  const digest = await subtle.digest('SHA-256', ASCII_ENCODER.encode(text));
  const view = new Uint8Array(digest);
  let hex = '';
  for (const byte of view) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function parseFlashSizeMb(status: string): number | null {
  const match = /Flash[^:\r\n]*:\s*(\d+(?:\.\d+)?)\s*(MB|KB|GB)/i.exec(status);
  if (match === null) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = (match[2] ?? '').toUpperCase();
  if (unit === 'GB') return value * 1024;
  if (unit === 'KB') return value / 1024;
  return value;
}

function ascii(payload: Uint8Array): string {
  let text = '';
  for (const byte of payload) {
    if (byte === 0) break;
    text += String.fromCharCode(byte);
  }
  return text.trim();
}

/**
 * One FC session over a transport. Construct, `open`, then use.
 */
export class FcClient {
  private readonly transport: SerialTransport;
  private readonly timeoutMs: number;
  private readonly cliTimeoutMs: number;
  private readonly maxCliReadBytes: number;
  private readonly mspParser = new MspV1Parser();
  private cliDecoder = new TextDecoder();
  private pendingFrames: MspFrame[] = [];
  private sessionBackup: CliBackupRead | null = null;
  private lastApplyOk = false;
  private opened = false;
  private inCli = false;

  constructor(options: FcClientOptions) {
    this.transport = options.transport;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cliTimeoutMs = options.cliTimeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;
    this.maxCliReadBytes = options.maxCliReadBytes ?? DEFAULT_MAX_CLI_BYTES;
  }

  get backupSha256(): string | null {
    return this.sessionBackup?.sha256 ?? null;
  }

  get cliActive(): boolean {
    return this.inCli;
  }

  async open(): Promise<void> {
    await this.transport.open();
    this.opened = true;
    this.pendingFrames = [];
    this.sessionBackup = null;
    this.lastApplyOk = false;
  }

  async close(): Promise<void> {
    this.opened = false;
    this.inCli = false;
    this.sessionBackup = null;
    this.lastApplyOk = false;
    await this.transport.close();
  }

  // ---------- MSP metadata (read-only) ----------

  private async request(command: number): Promise<MspFrame> {
    if (!this.opened) throw new FcClientError('DISCONNECTED', 'FC client is not open');
    await this.transport.write(encodeMspV1(command));
    const deadline = Date.now() + this.timeoutMs;
    for (;;) {
      const found = this.pendingFrames.find((frame) => frame.command === command);
      if (found !== undefined) {
        this.pendingFrames = this.pendingFrames.filter((frame) => frame !== found);
        return found;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new FcClientError('TIMEOUT', `No MSP response for command ${command}`);
      }
      const chunk = await withTimeout(this.transport.read(), remaining, `waiting for MSP ${command}`);
      if (chunk === null) throw new FcClientError('DISCONNECTED', 'FC closed the serial port');
      this.pendingFrames.push(...this.mspParser.push(chunk));
    }
  }

  async readMetadata(): Promise<FcMetadata> {
    const api = await this.request(MSP_COMMANDS.API_VERSION);
    const variant = await this.request(MSP_COMMANDS.FC_VARIANT);
    const version = await this.request(MSP_COMMANDS.FC_VERSION);
    const protocolVersion = api.payload[0] ?? null;
    const apiMajor = api.payload[1];
    const apiMinor = api.payload[2];
    const apiVersion =
      apiMajor === undefined || apiMinor === undefined ? null : `${apiMajor}.${apiMinor}`;
    const versionText =
      version.payload.length >= 3
        ? `${version.payload[0]}.${version.payload[1]}.${version.payload[2]}`
        : null;
    return {
      apiVersion,
      protocolVersion,
      variant: variant.payload.length > 0 ? ascii(variant.payload) : null,
      version: versionText,
    };
  }

  // ---------- CLI reads ----------

  private writeText(text: string): Promise<void> {
    return this.transport.write(ASCII_ENCODER.encode(text));
  }

  private async readUntilPrompt(): Promise<string> {
    let text = '';
    const deadline = Date.now() + this.cliTimeoutMs;
    for (;;) {
      if (CLI_PROMPT_RE.test(text)) return text;
      if (text.length > this.maxCliReadBytes) {
        throw new FcClientError('PROTOCOL_ERROR', 'CLI output exceeded the read limit');
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new FcClientError('TIMEOUT', 'Timed out waiting for the CLI prompt');
      const chunk = await withTimeout(this.transport.read(), remaining, 'waiting for the CLI prompt');
      if (chunk === null) throw new FcClientError('DISCONNECTED', 'FC closed the serial port');
      text += this.cliDecoder.decode(chunk, { stream: true });
    }
  }

  async enterCli(): Promise<string> {
    if (this.inCli) return '';
    if (!this.opened) throw new FcClientError('DISCONNECTED', 'FC client is not open');
    await this.writeText('#\r\n');
    const banner = await this.readUntilPrompt();
    this.inCli = true;
    this.cliDecoder = new TextDecoder();
    return banner;
  }

  async exitCli(): Promise<void> {
    if (!this.inCli) return;
    await this.writeText('exit\r\n');
    // The FC may answer with a prompt or drop back to MSP; either way stop
    // treating the port as CLI.
    this.inCli = false;
    this.cliDecoder = new TextDecoder();
  }

  private async sendCliRaw(command: string): Promise<string> {
    if (!this.inCli) throw new FcClientError('PROTOCOL_ERROR', 'CLI mode is not active');
    await this.writeText(`${command}\r\n`);
    return this.readUntilPrompt();
  }

  private async sendCliChecked(command: string): Promise<string> {
    const raw = await this.sendCliRaw(command);
    const error = cliErrorOf(raw);
    if (error !== null) {
      throw new FcClientError('PROTOCOL_ERROR', `CLI rejected "${command}"`, error);
    }
    return raw;
  }

  /**
   * Read `diff all` over this connection. The returned text is the exact
   * backup body; its SHA-256 anchors later write confirmation in this session.
   */
  async readDiffAll(): Promise<CliBackupRead> {
    await this.enterCli();
    const raw = await this.sendCliChecked('diff all');
    const text = stripCommandEnvelope(raw, 'diff all');
    if (text.trim() === '') {
      throw new FcClientError('PROTOCOL_ERROR', 'diff all returned an empty backup');
    }
    const sha256 = await digestSha256Hex(text);
    this.sessionBackup = { text, sha256 };
    this.lastApplyOk = false;
    return { text, sha256 };
  }

  async readStatus(): Promise<FcStatus> {
    await this.enterCli();
    const raw = await this.sendCliChecked('status');
    const text = stripCommandEnvelope(raw, 'status');
    return { raw: text, flashSizeMb: parseFlashSizeMb(text) };
  }

  // ---------- CLI writes (guarded) ----------

  private requireBackup(confirmation: BackupConfirmation): void {
    if (confirmation.backupConfirmed !== true) {
      throw new FcClientError('BACKUP_REQUIRED', 'Writing requires explicit backup confirmation');
    }
    if (this.sessionBackup === null) {
      throw new FcClientError(
        'BACKUP_REQUIRED',
        'Read diff all over this same connection before writing',
      );
    }
    if (
      confirmation.backupSha256 !== undefined &&
      confirmation.backupSha256 !== this.sessionBackup.sha256
    ) {
      throw new FcClientError(
        'BACKUP_REQUIRED',
        'Confirmed backup SHA-256 does not match this session backup',
      );
    }
  }

  private normalizeWriteCommands(commands: readonly string[]): string[] {
    const normalized: string[] = [];
    for (const line of commands) {
      const command = line.trim();
      if (command === '') continue;
      if (!WRITE_COMMAND_RE.test(command)) {
        throw new FcClientError(
          'PROTOCOL_ERROR',
          `Refusing a CLI write that is not a plain set command: ${command}`,
        );
      }
      normalized.push(command);
    }
    return normalized;
  }

  /**
   * Send `set key = value` commands one by one. Stops at the first error; it
   * never sends `save`. Call `saveConfig` explicitly only after `ok: true`.
   */
  async applyCommands(
    commands: readonly string[],
    confirmation: BackupConfirmation,
  ): Promise<CliBatchResult> {
    this.requireBackup(confirmation);
    const normalized = this.normalizeWriteCommands(commands);
    if (normalized.length === 0) {
      throw new FcClientError('PROTOCOL_ERROR', 'No CLI commands to send');
    }
    await this.enterCli();
    const responses: CliCommandResponse[] = [];
    for (let index = 0; index < normalized.length; index++) {
      const command = normalized[index]!;
      let raw: string;
      try {
        raw = await this.sendCliRaw(command);
      } catch (error) {
        this.lastApplyOk = false;
        throw error;
      }
      responses.push({ command, output: raw });
      const error = cliErrorOf(raw);
      if (error !== null) {
        this.lastApplyOk = false;
        return {
          ok: false,
          sent: normalized.slice(0, index + 1),
          failedIndex: index,
          failedCommand: command,
          responses,
        };
      }
    }
    this.lastApplyOk = true;
    return { ok: true, sent: normalized, failedIndex: null, failedCommand: null, responses };
  }

  /** Rollback uses the same guarded batch path; `save` stays a separate step. */
  async rollback(
    commands: readonly string[],
    confirmation: BackupConfirmation,
  ): Promise<CliBatchResult> {
    return this.applyCommands(commands, confirmation);
  }

  /**
   * Explicit, separate save. Requires a successful full batch in this
   * session. Never retried: a timeout means the FC state is unknown.
   */
  async saveConfig(options: { readonly confirm: true }): Promise<SaveResult> {
    if (options.confirm !== true) {
      throw new FcClientError('BACKUP_REQUIRED', 'save requires explicit confirmation');
    }
    if (this.sessionBackup === null || !this.lastApplyOk) {
      throw new FcClientError(
        'BACKUP_REQUIRED',
        'save requires a same-session backup and a fully successful write batch',
      );
    }
    await this.enterCli();
    await this.writeText('save\r\n');
    try {
      const output = await this.readUntilPrompt();
      const error = cliErrorOf(output);
      if (error !== null) {
        this.lastApplyOk = false;
        throw new FcClientError('PROTOCOL_ERROR', 'CLI rejected save', error);
      }
      this.lastApplyOk = false;
      return { rebooted: false };
    } catch (error) {
      // A reboot drops the port; that is the expected success path for save.
      if (error instanceof FcClientError && error.code === 'DISCONNECTED') {
        return { rebooted: true };
      }
      if (error instanceof FcClientError && error.code === 'TIMEOUT') {
        throw new FcClientError(
          'TIMEOUT',
          'save was sent but the FC did not answer; state is unknown, do not retry blindly',
        );
      }
      throw error;
    }
  }
}
