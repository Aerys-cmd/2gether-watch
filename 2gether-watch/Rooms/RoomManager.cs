using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace _2gether_watch.Rooms;

/// <summary>
/// Manages WebSocket signaling rooms for 2gether Watch.
///
/// Protocol (client → server):
///   "join:{roomId}"            – first message after connect; assigns a peer ID.
///   "join:{roomId}|{key}"      – same, with the browser's secret key (see <see cref="RoomControl"/>),
///                                so ownership and granted control survive reconnects.
///
/// Protocol (server → client):
///   "error:room-full"          – room is at capacity; connection will be closed.
///   "error:kicked"             – the owner removed you (or you were removed recently); connection will be closed.
///   "room-state:{json}"        – {"owners":[peerId…],"granted":[peerId…],"locked":bool}; sent on every
///                                join, leave and control change.
///   "self:{peerId}"            – your assigned peer ID.
///   "peers:{id1},{id2},…"      – comma-separated list of peer IDs already in room
///                                (empty string after colon means you are the first).
///   "peer-joined:{peerId}"     – a new peer entered the room.
///   "peer-left:{peerId}"       – a peer left the room.
///   JSON { "from":"{id}", … }  – message relayed from another peer (broadcast or targeted).
///   JSON { "from":"server", … } – to the first peer into an empty room: what the room was
///                                watching before it emptied, its queue and its subtitles
///                                (see <see cref="RoomMemory"/>).
///   JSON { "from":"server", "type":"history", "items":[{ "url", "at" }] } – to every joiner:
///                                what the room watched in the last day, most recent first.
///
/// Protocol (client → server, after join):
///   JSON { "to": "{peerId}", … } – targeted relay to one peer.
///   JSON { … }                   – broadcast relay to every other peer in the room.
///   JSON { "type":"room-control", "action":"lock|unlock|grant|revoke|transfer|kick", "peer":"{peerId}" }
///                                – owner only; handled by the server, never relayed.
///   While the room is locked, "sync" and "queue" messages from peers without control are dropped
///   unless they only repeat the current state (see <see cref="RoomControl.MayRelay"/>).
/// </summary>
public class RoomManager
{
    public const int MaxRoomSize = 10;
    // 12 hex chars (48-bit) gives ~281 trillion possible IDs: negligible collision probability
    // for rooms of at most 10 peers with short-lived sessions.
    private const int PeerIdLength = 12;
    private const int MaxMessageBytes = 64 * 1024; // 64 KB

    // roomId → (peerId → WebSocket)
    private readonly ConcurrentDictionary<string, Dictionary<string, WebSocket>> _rooms = new();
    private readonly Lock _lock = new();
    private readonly ILogger<RoomManager> _logger;
    private readonly RoomMemory _memory;
    private readonly TimeProvider _time;
    private readonly TimeSpan _ownerGrace;
    private static readonly TimeSpan ControlTtl = TimeSpan.FromHours(24);

    // roomId → who may control the player; outlives the room's sockets so the owner keeps the crown. Under _lock.
    private readonly Dictionary<string, RoomControl> _controls = new();

    public RoomManager(ILogger<RoomManager> logger) : this(logger, new RoomMemory(TimeProvider.System)) { }

    /// <param name="ownerGrace">How long the owner may be gone (a reload, a dropped connection) before
    /// ownership passes on. Default 20 s, matching how long the room app keeps a "ghost" peer.</param>
    public RoomManager(ILogger<RoomManager> logger, RoomMemory memory, TimeProvider? time = null, TimeSpan? ownerGrace = null)
    {
        _logger = logger;
        _memory = memory;
        _time = time ?? TimeProvider.System;
        _ownerGrace = ownerGrace ?? TimeSpan.FromSeconds(20);
    }

    // Exposed for testing
    public RoomControl? GetControl(string roomId)
    {
        lock (_lock) return _controls.GetValueOrDefault(roomId);
    }

    // Exposed for testing
    public int GetRoomSize(string roomId)
    {
        lock (_lock)
        {
            return _rooms.TryGetValue(roomId, out var r) ? r.Count : 0;
        }
    }

    public IReadOnlyList<string> GetPeerIds(string roomId)
    {
        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var r)) return [];
            return [.. r.Keys];
        }
    }

    public async Task HandleConnectionAsync(WebSocket socket)
    {
        var buffer = new byte[1024 * 16];
        string? roomId = null;
        string? peerId = null;
        long joinedAt = 0;
        var endReason = "closed";

        try
        {
            // ── Step 1: wait for the "join:{roomId}" handshake ────────────
            var handshake = await ReceiveFullMessageAsync(socket, buffer);
            if (handshake is null || !handshake.StartsWith("join:")) return;

            roomId = handshake[5..];
            string? key = null;
            var bar = roomId.IndexOf('|');
            if (bar >= 0)
            {
                key = roomId[(bar + 1)..];
                roomId = roomId[..bar];
                if (!RoomControl.KeyPattern().IsMatch(key)) key = null;
            }
            key ??= "c_" + Guid.NewGuid().ToString("N");
            if (string.IsNullOrWhiteSpace(roomId) || !RoomValidation.RoomIdPattern().IsMatch(roomId))
            {
                await socket.CloseAsync(
                    WebSocketCloseStatus.PolicyViolation,
                    "Invalid room ID.",
                    CancellationToken.None);
                return;
            }

            // ── Step 2: admit or reject ────────────────────────────────────
            string[] existingIds = [];
            bool roomFull = false, banned = false, ownerAbsent = false;
            int ownerEpoch = 0;
            lock (_lock)
            {
                var now = _time.GetUtcNow();
                var control = ControlFor(roomId, now);
                banned = control.IsBanned(key, now);
                var room = _rooms.GetOrAdd(roomId, _ => new Dictionary<string, WebSocket>());
                roomFull = room.Count >= MaxRoomSize;
                if (!roomFull && !banned)
                {
                    peerId = GeneratePeerId();
                    existingIds = [.. room.Keys];
                    room[peerId] = socket;
                    control.Join(peerId, key, now);
                    ownerAbsent = !control.OwnerPresent;
                    ownerEpoch = control.OwnerEpoch;
                }
                else if (room.Count == 0)
                {
                    _rooms.TryRemove(roomId, out _);
                }
            }

            if (banned)
            {
                await SendToAsync(socket, "error:kicked");
                await socket.CloseAsync(WebSocketCloseStatus.PolicyViolation, "Removed from room.", CancellationToken.None);
                return;
            }

            if (roomFull)
            {
                // Send the rejection message and close before returning so the caller
                // (which may be inside a using-scoped socket) receives it deterministically.
                await RejectFullRoomAsync(socket);
                return;
            }

            joinedAt = System.Diagnostics.Stopwatch.GetTimestamp();
            _logger.LogInformation("Peer {PeerId} joined room {RoomId} ({Count} existing)", peerId, roomId, existingIds.Length);

            // ── Step 3: send welcome messages to the new peer ──────────────
            await SendToAsync(socket, $"self:{peerId}");
            await SendToAsync(socket, $"peers:{string.Join(',', existingIds)}");
            if (existingIds.Length == 0)
            {
                foreach (var recalled in _memory.Recall(roomId))
                {
                    using (var doc = JsonDocument.Parse(recalled))
                    {
                        lock (_lock) _controls.GetValueOrDefault(roomId)?.Seen(doc.RootElement);
                    }
                    await SendToAsync(socket, recalled);
                }
            }

            if (_memory.History(roomId) is { } history) await SendToAsync(socket, history);

            // ── Step 4: notify existing peers ─────────────────────────────
            await BroadcastRawAsync(roomId, peerId!, $"peer-joined:{peerId}");
            await BroadcastStateAsync(roomId);
            if (ownerAbsent) _ = PromoteLaterAsync(roomId, ownerEpoch);

            // ── Step 5: relay loop ─────────────────────────────────────────
            while (socket.State == WebSocketState.Open)
            {
                var msg = await ReceiveFullMessageAsync(socket, buffer);
                if (msg is null) break;

                await RelayMessageAsync(roomId, peerId!, msg);
            }
        }
        catch (WebSocketException ex)
        {
            // Usually the client vanished without a close handshake (tab killed, network gone).
            // One line, no stack trace: these are expected and the stack says nothing new.
            endReason = $"error:{ex.WebSocketErrorCode}";
            _logger.LogWarning("WebSocket error for peer {PeerId} in room {RoomId}: {Error}", peerId, roomId, ex.Message);
        }
        finally
        {
            if (roomId != null && peerId != null)
            {
                var ownerLeft = RemovePeer(roomId, peerId, out var epoch);
                var seconds = joinedAt == 0 ? 0 : System.Diagnostics.Stopwatch.GetElapsedTime(joinedAt).TotalSeconds;
                _logger.LogInformation("Peer {PeerId} left room {RoomId} after {Seconds:F0}s ({Reason}, {Remaining} remaining)",
                    peerId, roomId, seconds, endReason, GetRoomSize(roomId));
                await BroadcastRawAsync(roomId, peerId, $"peer-left:{peerId}");
                await BroadcastStateAsync(roomId);
                if (ownerLeft) _ = PromoteLaterAsync(roomId, epoch);
            }
        }
    }

    // ── Message routing ───────────────────────────────────────────────────

    private async Task RelayMessageAsync(string roomId, string fromPeerId, string message)
    {
        if (!message.StartsWith('{'))
        {
            // After join, clients may only send JSON relay payloads.
            // Drop raw text so peers cannot spoof server control frames such as
            // "peer-left:" or "peer-joined:".
            _logger.LogDebug("Dropped non-JSON message from {PeerId}", fromPeerId);
            return;
        }

        try
        {
            using var doc = JsonDocument.Parse(message);
            var root = doc.RootElement;

            if (root.ValueKind != JsonValueKind.Object) return;
            if (root.TryGetProperty("type", out var typeProp) && typeProp.ValueKind == JsonValueKind.String &&
                typeProp.GetString() == "room-control")
            {
                await HandleControlAsync(roomId, fromPeerId, root);
                return;
            }
            bool allowed;
            lock (_lock) allowed = _controls.GetValueOrDefault(roomId)?.MayRelay(fromPeerId, root) ?? true;
            if (!allowed)
            {
                _logger.LogDebug("Dropped player change from {PeerId} in locked room {RoomId}", fromPeerId, roomId);
                return;
            }

            // Build augmented message with "from" field (prevents spoofing)
            var augmented = BuildAugmented(root, fromPeerId);
            _memory.Observe(roomId, root);

            if (root.TryGetProperty("to", out var toProp) && toProp.GetString() is string targetId)
            {
                // Targeted relay
                WebSocket? target;
                lock (_lock)
                {
                    target = _rooms.TryGetValue(roomId, out var room) &&
                             room.TryGetValue(targetId, out var ws) ? ws : null;
                }
                if (target != null)
                    await SendToAsync(target, augmented);
            }
            else
            {
                // Broadcast relay
                await BroadcastRawAsync(roomId, fromPeerId, augmented);
            }
        }
        catch (JsonException)
        {
            // Malformed JSON – drop silently
            _logger.LogDebug("Dropped malformed JSON from {PeerId}", fromPeerId);
        }
    }

    private async Task HandleControlAsync(string roomId, string fromPeerId, JsonElement msg)
    {
        ControlResult? result;
        List<WebSocket> kicked = [];
        lock (_lock)
        {
            result = _controls.GetValueOrDefault(roomId)?.Apply(fromPeerId, msg, _time.GetUtcNow());
            if (result is not null && _rooms.TryGetValue(roomId, out var room))
            {
                foreach (var id in result.Kick)
                    if (room.TryGetValue(id, out var ws)) kicked.Add(ws);
            }
        }
        if (result is null) return;
        _logger.LogInformation("Owner {PeerId} in room {RoomId}: {Action}", fromPeerId, roomId,
            msg.TryGetProperty("action", out var a) ? a.ToString() : "?");
        await BroadcastStateAsync(roomId);
        foreach (var ws in kicked)
        {
            await SendToAsync(ws, "error:kicked");
            try
            {
                await ws.CloseAsync(WebSocketCloseStatus.PolicyViolation, "Removed from room.", CancellationToken.None);
            }
            catch (Exception ex) when (ex is WebSocketException or InvalidOperationException)
            {
                // Already closing.
            }
        }
    }

    private async Task PromoteLaterAsync(string roomId, int epoch)
    {
        try
        {
            await Task.Delay(_ownerGrace, _time);
            bool promoted;
            lock (_lock) promoted = _controls.GetValueOrDefault(roomId)?.PromoteIfOwnerGone(epoch) ?? false;
            if (!promoted) return;
            _logger.LogInformation("Room {RoomId}: owner gone, ownership passed on", roomId);
            await BroadcastStateAsync(roomId);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Owner hand-over failed in room {RoomId}", roomId);
        }
    }

    private Task BroadcastStateAsync(string roomId)
    {
        string? state;
        lock (_lock) state = _controls.GetValueOrDefault(roomId)?.StateMessage();
        return state is null ? Task.CompletedTask : BroadcastRawAsync(roomId, "", state);
    }

    /// <summary>The room's control state, created on first use; forgets rooms idle for a day. Call under _lock.</summary>
    private RoomControl ControlFor(string roomId, DateTimeOffset now)
    {
        if (_controls.TryGetValue(roomId, out var c)) return c;
        if (_controls.Count > 1000)
        {
            foreach (var id in _controls.Where(kv => kv.Value.IsEmpty && now - kv.Value.Touched > ControlTtl).Select(kv => kv.Key).ToList())
                _controls.Remove(id);
        }
        return _controls[roomId] = new RoomControl();
    }

    /// <summary>Serialises the peer's JSON object with an injected "from" property.</summary>
    private static string BuildAugmented(JsonElement root, string fromPeerId)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteString("from", fromPeerId);
            foreach (var prop in root.EnumerateObject())
            {
                // Never let a client spoof the "from" or "to" fields in the output
                if (prop.Name is "from" or "to") continue;
                prop.WriteTo(w);
            }
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    private static string GeneratePeerId() => Guid.NewGuid().ToString("N")[..PeerIdLength];

    private static async Task RejectFullRoomAsync(WebSocket socket)
    {
        await SendToAsync(socket, "error:room-full");
        await socket.CloseAsync(
            WebSocketCloseStatus.PolicyViolation,
            "Room is full.",
            CancellationToken.None);
    }

    private bool RemovePeer(string roomId, string peerId, out int ownerEpoch)
    {
        lock (_lock)
        {
            var ownerLeft = false;
            ownerEpoch = 0;
            if (_controls.TryGetValue(roomId, out var control))
            {
                ownerLeft = control.Leave(peerId, _time.GetUtcNow());
                ownerEpoch = control.OwnerEpoch;
            }
            if (_rooms.TryGetValue(roomId, out var room))
            {
                room.Remove(peerId);
                if (room.Count == 0)
                {
                    _rooms.TryRemove(roomId, out _);
                    _memory.RoomEmptied(roomId);
                    _logger.LogInformation("Room {RoomId} closed (empty)", roomId);
                }
            }
            return ownerLeft;
        }
    }

    private static async Task SendToAsync(WebSocket socket, string message)
    {
        if (socket.State != WebSocketState.Open) return;
        var bytes = Encoding.UTF8.GetBytes(message);
        try
        {
            await socket.SendAsync(
                new ArraySegment<byte>(bytes),
                WebSocketMessageType.Text,
                endOfMessage: true,
                CancellationToken.None);
        }
        catch (WebSocketException)
        {
            // Peer already gone – ignore
        }
    }

    /// <summary>Sends a raw string to every peer in the room except the sender.</summary>
    private async Task BroadcastRawAsync(string roomId, string senderPeerId, string message)
    {
        List<WebSocket> targets;
        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var room)) return;
            targets = room
                .Where(kv => kv.Key != senderPeerId && kv.Value.State == WebSocketState.Open)
                .Select(kv => kv.Value)
                .ToList();
        }

        var bytes = Encoding.UTF8.GetBytes(message);
        var segment = new ArraySegment<byte>(bytes);

        foreach (var peer in targets)
        {
            try
            {
                await peer.SendAsync(segment, WebSocketMessageType.Text, true, CancellationToken.None);
            }
            catch (WebSocketException ex)
            {
                _logger.LogWarning(ex, "Failed to broadcast to a peer in room {RoomId}", roomId);
            }
        }
    }

    private static async Task<string?> ReceiveFullMessageAsync(WebSocket socket, byte[] buffer)
    {
        using var ms = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);
            if (result.MessageType == WebSocketMessageType.Close) return null;

            if (ms.Length + result.Count > MaxMessageBytes)
            {
                await socket.CloseAsync(
                    WebSocketCloseStatus.MessageTooBig,
                    "Message exceeds maximum allowed size.",
                    CancellationToken.None);
                return null;
            }

            ms.Write(buffer, 0, result.Count);
        } while (!result.EndOfMessage);

        return Encoding.UTF8.GetString(ms.ToArray());
    }
}
