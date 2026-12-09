import { connect } from 'node:net';
import { isRecord } from '../src/objectPatch.mts';

// A favicon of up to 96,000 characters leaves ample room for the MOTD, player sample, and mod metadata.
const maxResponseBytes = 256 * 1024;

export type ServerPing = { motd?: string; favicon?: string; playersOnline?: unknown; maxPlayers?: unknown };

export function encodeVarInt(value: number) {
  const bytes: number[] = [];
  let rest = value >>> 0;
  do {
    bytes.push((rest & 0x7f) | (rest > 0x7f ? 0x80 : 0));
    rest >>>= 7;
  } while (rest);
  return Buffer.from(bytes);
}

/** Returns undefined while the buffer ends inside the number. */
export function decodeVarInt(buffer: Buffer, start = 0): { value: number; end: number } | undefined {
  let value = 0;
  for (let index = 0; index < 5; index++) {
    const byte = buffer[start + index];
    if (byte === undefined) return;
    value |= (byte & 0x7f) << (index * 7);
    if (!(byte & 0x80)) return { value, end: start + index + 1 };
  }
  throw new Error('Invalid VarInt in the status response.');
}

export function framePacket(id: number, ...fields: Buffer[]) {
  const body = Buffer.concat([encodeVarInt(id), ...fields]);
  return Buffer.concat([encodeVarInt(body.length), body]);
}

function statusRequest(host: string, port: number) {
  const address = Buffer.from(host);
  const portBytes = Buffer.alloc(2);
  portBytes.writeUInt16BE(port);
  // Protocol -1 asks for the status without claiming a client version. Next state 1 selects status, never login.
  return Buffer.concat([
    framePacket(0, encodeVarInt(-1), encodeVarInt(address.length), address, portBytes, encodeVarInt(1)),
    framePacket(0),
  ]);
}

/** Returns the status JSON once the packet is complete and throws on malformed or oversized frames. */
export function readStatusPacket(buffer: Buffer): string | undefined {
  const length = decodeVarInt(buffer);
  if (!length) return;
  if (length.value < 1 || length.value > maxResponseBytes) throw new Error('Invalid status response length.');
  const end = length.end + length.value;
  if (buffer.length < end) return;
  const packet = buffer.subarray(length.end, end);
  const id = decodeVarInt(packet);
  const size = id && decodeVarInt(packet, id.end);
  if (!size || id.value !== 0 || size.value < 0 || size.end + size.value !== packet.length) {
    throw new Error('Invalid status response packet.');
  }
  return packet.toString('utf8', size.end);
}

const colorCodes: Record<string, string> = {
  black: '0', dark_blue: '1', dark_green: '2', dark_aqua: '3', dark_red: '4', dark_purple: '5', gold: '6', gray: '7',
  dark_gray: '8', blue: '9', green: 'a', aqua: 'b', red: 'c', light_purple: 'd', yellow: 'e', white: 'f',
};
const decorationCodes = { obfuscated: 'k', bold: 'l', strikethrough: 'm', underlined: 'n', italic: 'o' } as const;
type Style = { color?: string } & Partial<Record<keyof typeof decorationCodes, boolean>>;

/** Flattens a chat component into the section-sign formatting used by the card's MOTD parser. */
export function motdText(description: unknown): string | undefined {
  let output = '';
  let active = '';

  function write(text: string, style: Style) {
    if (!text) return;
    let codes = style.color ? `§${style.color}` : '';
    for (const [name, code] of Object.entries(decorationCodes)) {
      if (style[name as keyof typeof decorationCodes]) codes += `§${code}`;
    }
    if (codes !== active) output += (active ? '§r' : '') + codes;
    output += text;
    // Formatting embedded in the text must not leak into the next component.
    active = text.includes('§') ? 'embedded' : codes;
  }

  function visit(node: unknown, inherited: Style, depth: number) {
    if (depth > 32) return;
    if (typeof node === 'string') return write(node, inherited);
    if (Array.isArray(node)) {
      // Array siblings inherit the first component's style.
      const style = isRecord(node[0]) ? componentStyle(node[0], inherited) : inherited;
      node.forEach((child, index) => visit(child, index ? style : inherited, depth + 1));
      return;
    }
    if (!isRecord(node)) return;
    const style = componentStyle(node, inherited);
    const text = node.text ?? node.fallback ?? node.translate;
    if (typeof text === 'string') write(text, style);
    if (Array.isArray(node.extra)) for (const child of node.extra) visit(child, style, depth + 1);
  }

  visit(description, {}, 0);
  return output || undefined;
}

function componentStyle(node: Record<string, unknown>, inherited: Style): Style {
  const style = { ...inherited };
  if (typeof node.color === 'string') {
    if (/^#[0-9a-f]{6}$/i.test(node.color)) style.color = node.color;
    else if (Object.hasOwn(colorCodes, node.color)) style.color = colorCodes[node.color];
    else if (node.color === 'reset') style.color = undefined;
  }
  for (const name of Object.keys(decorationCodes) as (keyof typeof decorationCodes)[]) {
    const value = node[name];
    if (typeof value === 'boolean') style[name] = value;
  }
  return style;
}

/** Picks the public fields. The directory applies its usual value limits to them. */
export function parseStatus(json: string): ServerPing {
  const data: unknown = JSON.parse(json);
  if (!isRecord(data) || (!isRecord(data.version) && !isRecord(data.players) && data.description === undefined)) {
    throw new Error('Invalid status response.');
  }
  const players = isRecord(data.players) ? data.players : {};
  return {
    motd: motdText(data.description),
    // Some older servers wrap the base64 text.
    favicon: typeof data.favicon === 'string' ? data.favicon.replace(/[\r\n]/g, '') : undefined,
    playersOnline: players.online,
    maxPlayers: players.max,
  };
}

/** Requests the server list status. The timeout covers DNS, connection, and the complete response. */
export function pingServer({ host, port }: { host: string; port: number }, timeoutMs = 5_000): Promise<ServerPing> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const timer = setTimeout(() => fail(new Error('Server ping timed out.')), timeoutMs);
    let received: Buffer = Buffer.alloc(0);

    function fail(error: Error) {
      clearTimeout(timer);
      socket.destroy();
      reject(error);
    }

    socket.once('connect', () => socket.write(statusRequest(host, port)));
    socket.on('data', chunk => {
      try {
        received = Buffer.concat([received, chunk]);
        const json = readStatusPacket(received);
        if (json === undefined) return;
        const status = parseStatus(json);
        clearTimeout(timer);
        socket.destroy();
        resolve(status);
      } catch (error) {
        fail(error as Error);
      }
    });
    socket.on('error', fail);
    socket.once('close', () => fail(new Error('Server closed the connection before sending its status.')));
  });
}
