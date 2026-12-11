import { describe, expect, it } from "vitest";
import { joinMessage, parseServerMessage } from "./protocol";

describe("parseServerMessage", () => {
  it("parses control messages", () => {
    expect(parseServerMessage("self:abc")).toEqual({ kind: "self", peerId: "abc" });
    expect(parseServerMessage("peers:")).toEqual({ kind: "peers", peerIds: [] });
    expect(parseServerMessage("peers:a,b")).toEqual({ kind: "peers", peerIds: ["a", "b"] });
    expect(parseServerMessage("peer-joined:x")).toEqual({ kind: "peer-joined", peerId: "x" });
    expect(parseServerMessage("peer-left:x")).toEqual({ kind: "peer-left", peerId: "x" });
    expect(parseServerMessage("error:room-full")).toEqual({ kind: "room-full" });
  });

  it("parses relayed JSON and rejects malformed payloads", () => {
    const msg = parseServerMessage(JSON.stringify({ type: "chat", from: "p1", text: "hi" }));
    expect(msg).toMatchObject({ kind: "relay", from: "p1", payload: { type: "chat", text: "hi" } });
    expect(parseServerMessage("{not json")).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "chat" }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ from: "p1" }))).toBeNull();
  });

  it("builds the join handshake", () => {
    expect(joinMessage("room-1")).toBe("join:room-1");
    expect(joinMessage("room-1", "k".repeat(32))).toBe(`join:room-1|${"k".repeat(32)}`);
  });

  it("parses who controls the room, and the kick notice", () => {
    expect(parseServerMessage('room-state:{"owners":["a"],"granted":["b",3],"locked":true}'))
      .toEqual({ kind: "room-state", state: { owners: ["a"], granted: ["b"], locked: true } });
    expect(parseServerMessage("room-state:{}")).toEqual({ kind: "room-state", state: { owners: [], granted: [], locked: false } });
    expect(parseServerMessage("room-state:nope")).toBeNull();
    expect(parseServerMessage("error:kicked")).toEqual({ kind: "kicked" });
  });
});
