// Typed view of the text protocol spoken by RoomManager on /ws.
// Keep in sync with the protocol summary on the RoomManager class.

export type ServerMessage =
  | { kind: "self"; peerId: string }
  | { kind: "peers"; peerIds: string[] }
  | { kind: "peer-joined"; peerId: string }
  | { kind: "peer-left"; peerId: string }
  | { kind: "room-full" }
  | { kind: "relay"; from: string; payload: RelayPayload };

/** A JSON message relayed from another peer. The server adds `from`. */
export interface RelayPayload {
  type: string;
  from: string;
  [key: string]: unknown;
}

export function joinMessage(roomId: string): string {
  return `join:${roomId}`;
}

export function parseServerMessage(raw: string): ServerMessage | null {
  if (raw.startsWith("self:")) return { kind: "self", peerId: raw.slice(5) };
  if (raw.startsWith("peers:")) {
    const list = raw.slice(6);
    return { kind: "peers", peerIds: list ? list.split(",").filter(Boolean) : [] };
  }
  if (raw.startsWith("peer-joined:")) return { kind: "peer-joined", peerId: raw.slice(12) };
  if (raw.startsWith("peer-left:")) return { kind: "peer-left", peerId: raw.slice(10) };
  if (raw.startsWith("error:room-full")) return { kind: "room-full" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRelayPayload(parsed)) return null;
  return { kind: "relay", from: parsed.from, payload: parsed };
}

function isRelayPayload(value: unknown): value is RelayPayload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.type === "string" && typeof v.from === "string" && v.from.length > 0;
}
