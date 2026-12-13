using System.Text;
using System.Text.Json;

namespace _2gether_watch.Rooms;

/// <summary>
/// Remembers what each room was watching (video, position, play state, queue) so people who
/// come back to an emptied room pick up where they left off, like w2g's persistent rooms but
/// without accounts. The server only reads the "sync" and "queue" relay messages it already
/// forwards; it never decides anything on the clients' behalf.
///
/// In memory only: a restart (deploy) forgets. Entries expire <see cref="Ttl"/> after the
/// last change, and at most <see cref="MaxRooms"/> rooms are kept (oldest dropped first).
/// </summary>
public sealed class RoomMemory(TimeProvider time)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromHours(24);
    public const int MaxRooms = 5000;
    private const int MaxUrlLength = 2048;
    public const int MaxHistory = 50;

    private sealed class Entry
    {
        public string? Url;
        public double Time;
        public bool Playing;
        public long Rev;
        public string Rid = "";
        public DateTimeOffset At;          // when Time was true
        public string? QueueItems;          // raw JSON array
        public long QueueRev;
        public string QueueRid = "";
        public DateTimeOffset Touched;
        /// <summary>Videos the room has watched, most recent first, each once.</summary>
        public readonly List<(string Url, DateTimeOffset At)> History = [];

        public void Watched(string url, DateTimeOffset at)
        {
            if (History.Count > 0 && History[0].Url == url) return;
            History.RemoveAll(h => h.Url == url);
            History.Insert(0, (url, at));
            if (History.Count > MaxHistory) History.RemoveRange(MaxHistory, History.Count - MaxHistory);
        }
    }

    private readonly Dictionary<string, Entry> _rooms = new();
    private readonly Lock _lock = new();

    public int Count { get { lock (_lock) return _rooms.Count; } }

    /// <summary>Looks at a relayed client message and remembers it if it changes the room's state.</summary>
    public void Observe(string roomId, JsonElement msg)
    {
        if (msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("type", out var typeProp)) return;
        var type = typeProp.ValueKind == JsonValueKind.String ? typeProp.GetString() : null;
        if (type is not ("sync" or "queue")) return;

        var now = time.GetUtcNow();
        var (rev, rid) = ReadRev(msg);

        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var e))
            {
                if (type == "sync" && Str(msg, "url") is null) return; // nothing worth remembering yet
                e = new Entry();
            }

            if (type == "queue")
            {
                if (!msg.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) return;
                if (rev is long qn && !Newer(qn, rid, e.QueueRev, e.QueueRid)) return;
                e.QueueItems = items.GetRawText();
                if (rev is long q) { e.QueueRev = q; e.QueueRid = rid; }
            }
            else
            {
                // An action older than what we have crossed with a later one: clients ignore it, so do we.
                if (rev is long n && !Newer(n, rid, e.Rev, e.Rid) && !(n == e.Rev && rid == e.Rid)) return;
                var action = Str(msg, "action");
                var t = Num(msg, "time");
                var url = Str(msg, "url");
                if (url is { Length: > MaxUrlLength }) return;
                switch (action)
                {
                    case "load":
                    case "tick":
                        if (url is null) return;
                        if (url.StartsWith("local:", StringComparison.Ordinal))
                        {
                            // A file streamed from someone's device: it can't be replayed or picked again
                            // later, and its name stays out of the room's memory.
                            e.Url = null;
                            e.Playing = false;
                            break;
                        }
                        e.Watched(url, now);
                        e.Url = url;
                        e.Time = t ?? 0;
                        e.Playing = Bool(msg, "playing");
                        break;
                    case "play":
                        if (e.Url is null) return;
                        e.Time = t ?? e.Time;
                        e.Playing = true;
                        break;
                    case "pause":
                        if (e.Url is null) return;
                        e.Time = t ?? e.Time;
                        e.Playing = false;
                        break;
                    case "seek":
                        if (e.Url is null || t is null) return;
                        e.Time = t.Value;
                        break;
                    default:
                        return;
                }
                e.At = now;
                if (rev is long r) { e.Rev = r; e.Rid = rid; }
            }

            e.Touched = now;
            _rooms[roomId] = e;
            if (_rooms.Count > MaxRooms) EvictOldest();
        }
    }

    /// <summary>The last person left: stop the clock where the video would have been.</summary>
    public void RoomEmptied(string roomId)
    {
        var now = time.GetUtcNow();
        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var e) || !e.Playing) return;
            e.Time += (now - e.At).TotalSeconds;
            e.Playing = false;
            e.At = now;
        }
    }

    /// <summary>
    /// Messages for the first person into an empty room, shaped like relays from a peer called
    /// "server": the remembered video (paused) and queue. Empty when there is nothing to recall.
    /// </summary>
    public IReadOnlyList<string> Recall(string roomId)
    {
        var now = time.GetUtcNow();
        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var e)) return [];
            if (now - e.Touched > Ttl)
            {
                _rooms.Remove(roomId);
                return [];
            }

            var result = new List<string>(2);
            if (e.Url is not null)
            {
                result.Add(Write(w =>
                {
                    w.WriteString("from", "server");
                    w.WriteString("type", "sync");
                    w.WriteString("action", "load");
                    w.WriteString("url", e.Url);
                    w.WriteNumber("time", Math.Max(0, Math.Round(e.Time, 2)));
                    w.WriteBoolean("playing", false);
                    w.WriteBoolean("resumed", true);
                    w.WriteNumber("rev", e.Rev);
                    w.WriteString("rid", e.Rid);
                }));
            }
            if (e.QueueItems is not null)
            {
                result.Add(Write(w =>
                {
                    w.WriteString("from", "server");
                    w.WriteString("type", "queue");
                    w.WritePropertyName("items");
                    w.WriteRawValue(e.QueueItems);
                    w.WriteNumber("rev", e.QueueRev);
                    w.WriteString("rid", e.QueueRid);
                }));
            }
            return result;
        }
    }

    /// <summary>The video the room is on now (for the invite link's preview), or null.</summary>
    public string? CurrentUrl(string roomId)
    {
        var now = time.GetUtcNow();
        lock (_lock)
            return _rooms.TryGetValue(roomId, out var e) && now - e.Touched <= Ttl ? e.Url : null;
    }

    /// <summary>
    /// For everyone who joins: what the room has watched in the last day, as a relay from "server"
    /// ({"type":"history","items":[{"url","at"}]}, most recent first). Null when nothing yet.
    /// </summary>
    public string? History(string roomId)
    {
        var now = time.GetUtcNow();
        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var e) || e.History.Count == 0 || now - e.Touched > Ttl) return null;
            return Write(w =>
            {
                w.WriteString("from", "server");
                w.WriteString("type", "history");
                w.WriteStartArray("items");
                foreach (var (url, at) in e.History)
                {
                    w.WriteStartObject();
                    w.WriteString("url", url);
                    w.WriteNumber("at", at.ToUnixTimeMilliseconds());
                    w.WriteEndObject();
                }
                w.WriteEndArray();
            });
        }
    }

    // Same order the clients use: higher number wins, ties go to the larger tag (ordinal).
    private static bool Newer(long n, string rid, long n2, string rid2) =>
        n > n2 || (n == n2 && string.CompareOrdinal(rid, rid2) > 0);

    private static (long?, string) ReadRev(JsonElement msg)
    {
        if (!msg.TryGetProperty("rev", out var r) || r.ValueKind != JsonValueKind.Number || !r.TryGetInt64(out var n))
            return (null, "");
        var rid = Str(msg, "rid") ?? "";
        return (n, rid.Length > 32 ? rid[..32] : rid);
    }

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;

    private static double? Num(JsonElement e, string name) =>
        e.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDouble(out var d)
            && double.IsFinite(d) && d >= 0 ? d : null;

    private static bool Bool(JsonElement e, string name) =>
        e.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;

    private static string Write(Action<Utf8JsonWriter> body)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            body(w);
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    private void EvictOldest()
    {
        var oldest = _rooms.MinBy(kv => kv.Value.Touched).Key;
        _rooms.Remove(oldest);
    }
}
