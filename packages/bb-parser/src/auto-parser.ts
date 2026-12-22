/**
 * Format-auto-detecting parser behind `IBlackboxParser` (ADR-007).
 *
 * Real Betaflight binary logs and the PilotTune-SYNTH-1 text format both
 * begin with ASCII `H key:value` header lines, so detection happens inside
 * the first header block: a `Field I name:` line declares the binary
 * field-spec layout; `Field names:` declares the SYNTH-1 text layout. The
 * buffered prefix is replayed into the chosen delegate parser unchanged,
 * so delegate results are identical to a direct call.
 */
import { BinaryBlackboxParser } from './binary-parser.js';
import { TextBlackboxParser } from './text-parser.js';
import type { IBlackboxParser, ParseOptions, ParseEvent } from './types.js';

/** Byte patterns that discriminate the two supported log layouts. */
const BINARY_SPEC_KEY = new TextEncoder().encode('Field I name:');
const TEXT_SPEC_KEY = new TextEncoder().encode('Field names:');

/** Header prefix cap; a real header block is far smaller. */
const DETECT_PREFIX_CAP = 256 * 1024;

/** Yield the remaining values of a manually-driven async iterator. */
async function* drain<T>(iterator: AsyncIterator<T>): AsyncIterable<T> {
  for (;;) {
    const result = await iterator.next();
    if (result.done) return;
    yield result.value;
  }
}

async function* replay(
  prefix: Uint8Array,
  rest: AsyncIterable<Uint8Array>,
): AsyncIterable<Uint8Array> {
  if (prefix.length > 0) yield prefix;
  yield* rest;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

export class AutoDetectBlackboxParser implements IBlackboxParser {
  async *parse(
    input: AsyncIterable<Uint8Array>,
    options?: ParseOptions,
  ): AsyncIterable<ParseEvent> {
    // Drive the input iterator manually: an early break out of for-await
    // would call the generator's return() and drop the rest of the file.
    const iterator = input[Symbol.asyncIterator]();
    let buffer = new Uint8Array(0);
    let delegate: IBlackboxParser | null = null;
    while (delegate === null) {
      const result = await iterator.next();
      if (result.done) {
        // Stream ended inside the header block before any discriminator;
        // the text parser produces the honest MALFORMED_HEADER.
        delegate = new TextBlackboxParser();
        yield* delegate.parse(replay(buffer, drain(iterator)), options);
        return;
      }
      const chunk: Uint8Array = result.value;
      const merged = new Uint8Array(buffer.length + chunk.length);
      merged.set(buffer, 0);
      merged.set(chunk, buffer.length);
      buffer = merged;
      const binaryAt = indexOfBytes(buffer, BINARY_SPEC_KEY);
      const textAt = indexOfBytes(buffer, TEXT_SPEC_KEY);
      if (binaryAt !== -1 || textAt !== -1) {
        delegate =
          binaryAt !== -1 && (textAt === -1 || binaryAt < textAt)
            ? new BinaryBlackboxParser()
            : new TextBlackboxParser();
        break;
      }
      if (buffer.length >= DETECT_PREFIX_CAP) {
        // No discriminating header key in a large prefix: unknown layout.
        delegate = new TextBlackboxParser();
        break;
      }
    }
    yield* delegate.parse(replay(buffer, drain(iterator)), options);
  }
}
