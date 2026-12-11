// Typed view of the text protocol spoken by RoomManager on /ws.
// Keep in sync with the protocol summary on the RoomManager class.

export type ServerMessage =
  | { kind: "self"; peerId: string }
  | { kind: "peers"; peerIds: string[] }
  | { kind: "peer-joined"; peerId: string }
  | { kind: "peer-left"; peerId: string }
  | { kind: "room-full" }
  | { kind: "kicked" }
  | { kind: "room-state"; state: RoomControlState }
  | { kind: "relay"; from: string; payload: RelayPayload };

/** Who may steer the player; see RoomControl on the server. */
export interface RoomControlState {
  owners: string[];
  granted: string[];
  locked: boolean;
}

export type ControlAction = "lock" | "unlock" | "grant" | "revoke" | "transfer" | "kick";

/** A JSON message relayed from another peer. The server adds `from`. */
export interface RelayPayload {
  type: string;
  from: string;
  [key: string]: unknown;
}

export function joinMessage(roomId: string, key?: string): string {
  return key ? `join:${roomId}|${key}` : `join:${roomId}`;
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
  if (raw.startsWith("error:kicked")) return { kind: "kicked" };
  if (raw.startsWith("room-state:")) {
    try {
      const v = JSON.parse(raw.slice(11)) as Partial<RoomControlState>;
      const ids = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string") : []);
      return { kind: "room-state", state: { owners: ids(v.owners), granted: ids(v.granted), locked: v.locked === true } };
    } catch {
      return null;
    }
  }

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
