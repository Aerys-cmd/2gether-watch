using System.Text.Json;
using System.Text.RegularExpressions;

namespace _2gether_watch.Rooms;

/// <summary>
/// Who may steer the player in a room, kept per room by <see cref="RoomManager"/> and only
/// touched under its lock.
///
/// Peers are known by a secret per-browser key sent in the join handshake ("join:{room}|{key}"),
/// so the owner keeps the crown across reloads and reconnects. A peer that sends no key gets
/// one for this connection only. Keys are never relayed: other peers only see peer ids.
///
/// The first peer into a room with no owner becomes its owner. While the room is unlocked
/// (the default) everyone controls the player and queue. While locked, only the owner and the
/// peers they granted control may change them; <see cref="MayRelay"/> drops the rest.
/// If no peer holding the owner's key is present for <see cref="RoomManager"/>'s grace
/// period, ownership passes to the earliest-joined peer still present.
/// </summary>
public sealed partial class RoomControl
{
    public static readonly TimeSpan KickBan = TimeSpan.FromMinutes(10);

    [GeneratedRegex("^[A-Za-z0-9_-]{16,64}$")]
    public static partial Regex KeyPattern();

    private readonly List<(string PeerId, string Key)> _present = [];
    private readonly HashSet<string> _granted = [];
    private readonly Dictionary<string, DateTimeOffset> _banned = [];
    private Rev _sync = Rev.None;
    private Rev _queue = Rev.None;

    public string? OwnerKey { get; private set; }
    public bool Locked { get; private set; }
    /// <summary>When the room last changed; rooms idle for a day are forgotten.</summary>
    public DateTimeOffset Touched { get; private set; }
    /// <summary>Bumped whenever the owner leaves, so a stale grace timer can tell it lost the race.</summary>
    public int OwnerEpoch { get; private set; }

    public bool IsEmpty => _present.Count == 0;
    public bool OwnerPresent => OwnerKey is not null && _present.Any(p => p.Key == OwnerKey);

    public bool IsBanned(string key, DateTimeOffset now)
    {
        if (!_banned.TryGetValue(key, out var until)) return false;
        if (until > now) return true;
        _banned.Remove(key);
        return false;
    }

    public void Join(string peerId, string key, DateTimeOffset now)
    {
        _present.Add((peerId, key));
        OwnerKey ??= key;
        Touched = now;
    }

    /// <returns>True when this was the owner's last connection, so the grace timer should start.</returns>
    public bool Leave(string peerId, DateTimeOffset now)
    {
        var i = _present.FindIndex(p => p.PeerId == peerId);
        if (i < 0) return false;
        var key = _present[i].Key;
        _present.RemoveAt(i);
        Touched = now;
        if (key != OwnerKey || OwnerPresent) return false;
        OwnerEpoch++;
        return true;
    }

    /// <summary>Hands the crown to the earliest-joined peer if the owner is still gone.</summary>
    public bool PromoteIfOwnerGone(int epoch)
    {
        if (epoch != OwnerEpoch || OwnerPresent || _present.Count == 0) return false;
        SetOwner(_present[0].Key);
        return true;
    }

    public string? KeyOf(string peerId) => _present.FirstOrDefault(p => p.PeerId == peerId).Key;

    public bool IsOwner(string peerId) => OwnerKey is not null && KeyOf(peerId) == OwnerKey;

    public bool CanControl(string peerId)
    {
        if (!Locked) return true;
        var key = KeyOf(peerId);
        return key is not null && (key == OwnerKey || _granted.Contains(key));
    }

    /// <summary>
    /// Applies a {"type":"room-control"} message. Only the owner may send one.
    /// Returns what changed: null for nothing, otherwise the outcome (with the peers to disconnect on a kick).
    /// </summary>
    public ControlResult? Apply(string fromPeerId, JsonElement msg, DateTimeOffset now)
    {
        if (!IsOwner(fromPeerId)) return null;
        var action = msg.TryGetProperty("action", out var a) && a.ValueKind == JsonValueKind.String ? a.GetString() : null;
        var target = msg.TryGetProperty("peer", out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;
        var targetKey = target is null ? null : KeyOf(target);
        Touched = now;

        switch (action)
        {
            case "lock" when !Locked:
                Locked = true;
                return ControlResult.Changed;
            case "unlock" when Locked:
                Locked = false;
                return ControlResult.Changed;
            case "grant" when targetKey is not null && targetKey != OwnerKey:
                return _granted.Add(targetKey) ? ControlResult.Changed : null;
            case "revoke" when targetKey is not null:
                return _granted.Remove(targetKey) ? ControlResult.Changed : null;
            case "transfer" when targetKey is not null && targetKey != OwnerKey:
                _granted.Add(OwnerKey!); // the old owner keeps control
                SetOwner(targetKey);
                return ControlResult.Changed;
            case "kick" when targetKey is not null && targetKey != OwnerKey:
                _granted.Remove(targetKey);
                _banned[targetKey] = now + KickBan;
                return new ControlResult([.. _present.Where(x => x.Key == targetKey).Select(x => x.PeerId)]);
            default:
                return null;
        }
    }

    /// <summary>
    /// Whether a relayed message may go through. Player ("sync") and queue messages from a peer
    /// without control in a locked room pass only when they repeat the state the room already
    /// has (heartbeats and replies to newcomers); anything that would move the room on is dropped.
    /// Everything else (chat, hello, WebRTC signaling) always passes.
    /// </summary>
    public bool MayRelay(string fromPeerId, JsonElement msg)
    {
        var type = msg.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString() : null;
        if (type is not ("sync" or "queue")) return true;
        var rev = Rev.Of(msg);
        ref var known = ref type == "sync" ? ref _sync : ref _queue;
        if (CanControl(fromPeerId))
        {
            if (rev is { } r && r.Newer(known)) known = r;
            return true;
        }
        return rev is { } v && !v.Newer(known);
    }

    /// <summary>Records the state the server itself replays (see <see cref="RoomMemory"/>) as known.</summary>
    public void Seen(JsonElement msg)
    {
        var type = msg.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString() : null;
        if (type is not ("sync" or "queue") || Rev.Of(msg) is not { } rev) return;
        ref var known = ref type == "sync" ? ref _sync : ref _queue;
        if (rev.Newer(known)) known = rev;
    }

    public string StateMessage()
    {
        var owners = _present.Where(p => p.Key == OwnerKey).Select(p => p.PeerId).ToArray();
        var granted = _present.Where(p => _granted.Contains(p.Key) && p.Key != OwnerKey).Select(p => p.PeerId).ToArray();
        return "room-state:" + JsonSerializer.Serialize(new { owners, granted, locked = Locked });
    }

    private void SetOwner(string key)
    {
        OwnerKey = key;
        _granted.Remove(key);
    }

    private readonly record struct Rev(long N, string By)
    {
        public static readonly Rev None = new(long.MinValue, "");

        public bool Newer(Rev o) => N > o.N || (N == o.N && string.CompareOrdinal(By, o.By) > 0);

        public static Rev? Of(JsonElement msg) =>
            msg.TryGetProperty("rev", out var n) && n.ValueKind == JsonValueKind.Number && n.TryGetInt64(out var nn)
                ? new Rev(nn, msg.TryGetProperty("rid", out var r) && r.ValueKind == JsonValueKind.String ? r.GetString() ?? "" : "")
                : null;
    }
}

/// <summary>Outcome of an owner's control message: always re-announce the state; disconnect <see cref="Kick"/>.</summary>
public sealed record ControlResult(IReadOnlyList<string> Kick)
{
    public static readonly ControlResult Changed = new([]);
}
