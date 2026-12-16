using System.Text;
using System.Text.Json;

namespace _2gether_watch.Rooms;

/// <summary>
/// Remembers what each room was watching (video, position, play state, queue) so people who
/// come back to an emptied room pick up where they left off, like w2g's persistent rooms but
/// without accounts. The server only reads the "sync" and "queue" relay messages it already
/// forwards; it never decides anything on the clients' behalf.
///
/// It also keeps the room's subtitles (the "subs" parts and the latest room-wide timing fix),
/// so a film's subtitles are still there when people come back; at most
/// <see cref="MaxSubtitleBytes"/> per room and <see cref="MaxTotalSubtitleBytes"/> in all
/// (the least recently used room's subtitles go first).
///
/// In memory only: a restart (deploy) forgets. Entries expire <see cref="Ttl"/> after the
/// last change, and at most <see cref="MaxRooms"/> rooms are kept (oldest dropped first).
/// </summary>
public sealed class RoomMemory(TimeProvider time, long maxTotalSubtitleBytes = RoomMemory.MaxTotalSubtitleBytes)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromHours(24);
    public const int MaxRooms = 5000;
    private const int MaxUrlLength = 2048;
    public const int MaxHistory = 50;
    public const int MaxSubtitleBytes = 1_000_000;
    public const long MaxTotalSubtitleBytes = 64_000_000;
    private const int MaxSubtitleParts = 64;

    /// <summary>The room's subtitle track as the "subs" messages that make it up, ready to replay.</summary>
    private sealed class Subs
    {
        public long Rev;
        public string Rid = "";
        /// <summary>Null once the track is cleared or too big to keep (its parts are then ignored).</summary>
        public string?[]? Parts;
        public int Bytes;
        public string? Shift;
        public long Orev;
        public string Orid = "";
        public bool Complete => Parts is not null && Parts.All(p => p is not null);
    }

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
        public Subs? Subtitles;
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
    private long _subtitleBytes;

    public int Count { get { lock (_lock) return _rooms.Count; } }

    /// <summary>Looks at a relayed client message and remembers it if it changes the room's state.</summary>
    public void Observe(string roomId, JsonElement msg)
    {
        if (msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("type", out var typeProp)) return;
        var type = typeProp.ValueKind == JsonValueKind.String ? typeProp.GetString() : null;
        if (type is not ("sync" or "queue" or "subs")) return;

        var now = time.GetUtcNow();
        var (rev, rid) = ReadRev(msg);

        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var e))
            {
                if (type == "sync" && Str(msg, "url") is null) return; // nothing worth remembering yet
                e = new Entry();
            }

            if (type == "subs")
            {
                if (rev is not long sn || !ObserveSubs(e, msg, sn, rid)) return;
                TrimSubtitles(e);
            }
            else if (type == "queue")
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

    /// <summary>A "subs" message (see the room app's <c>SubtitleState</c>): true when it changed what we keep.</summary>
    private bool ObserveSubs(Entry e, JsonElement msg, long rev, string rid)
    {
        var s = e.Subtitles;
        if (Bool(msg, "shift"))
        {
            // A timing fix for the track we keep; a fix for any other track is stale.
            if (s?.Parts is null || s.Rev != rev || s.Rid != rid) return false;
            if (!msg.TryGetProperty("orev", out var o) || o.ValueKind != JsonValueKind.Number || !o.TryGetInt64(out var orev)) return false;
            var orid = Str(msg, "orid") ?? "";
            if (orid.Length > 32) orid = orid[..32];
            if (!Newer(orev, orid, s.Orev, s.Orid)) return false;
            var shift = ForServer(msg);
            SetSubs(e, s, s.Bytes - (s.Shift is null ? 0 : Encoding.UTF8.GetByteCount(s.Shift)) + Encoding.UTF8.GetByteCount(shift));
            s.Shift = shift;
            s.Orev = orev;
            s.Orid = orid;
            return true;
        }

        var isNewer = s is null || Newer(rev, rid, s.Rev, s.Rid);
        if (Bool(msg, "clear"))
        {
            if (!isNewer) return false;
            SetSubs(e, null, 0);
            e.Subtitles = new Subs { Rev = rev, Rid = rid };
            return true;
        }

        var url = Str(msg, "url");
        if (url is null || url.Length > MaxUrlLength || !msg.TryGetProperty("cues", out var cues) || cues.ValueKind != JsonValueKind.Array) return false;
        var parts = msg.TryGetProperty("parts", out var ps) && ps.ValueKind == JsonValueKind.Number && ps.TryGetInt32(out var pn) ? pn : 1;
        if (!msg.TryGetProperty("part", out var pp) || pp.ValueKind != JsonValueKind.Number || !pp.TryGetInt32(out var part)) return false;
        if (parts is < 1 or > MaxSubtitleParts || part < 0 || part >= parts) return false;

        if (isNewer)
        {
            SetSubs(e, null, 0);
            s = e.Subtitles = new Subs { Rev = rev, Rid = rid };
            // Subtitles for a file streamed from someone's device can't come back with it.
            s.Parts = url.StartsWith("local:", StringComparison.Ordinal) ? null : new string?[parts];
        }
        else if (s!.Rev != rev || s.Rid != rid) return false;
        if (s!.Parts is null) return isNewer;
        if (s.Parts.Length != parts || s.Parts[part] is not null) return false;

        var raw = ForServer(msg);
        var size = Encoding.UTF8.GetByteCount(raw);
        if (s.Bytes + size > MaxSubtitleBytes)
        {
            // Too big to keep: drop it (and its later parts), the room just won't get it back.
            SetSubs(e, s, 0);
            s.Parts = null;
            s.Shift = null;
            return true;
        }
        s.Parts[part] = raw;
        SetSubs(e, s, s.Bytes + size);
        return true;
    }

    /// <summary>Sets <paramref name="e"/>'s subtitles to <paramref name="s"/> weighing <paramref name="bytes"/>, keeping the total right.</summary>
    private void SetSubs(Entry e, Subs? s, int bytes)
    {
        _subtitleBytes -= e.Subtitles?.Bytes ?? 0;
        e.Subtitles = s;
        if (s is null) return;
        s.Bytes = bytes;
        _subtitleBytes += bytes;
    }

    /// <summary>Over the overall budget: forget the subtitles of the rooms used least recently (never <paramref name="keep"/>'s).</summary>
    private void TrimSubtitles(Entry keep)
    {
        while (_subtitleBytes > maxTotalSubtitleBytes)
        {
            var victim = _rooms.Values.Where(r => r != keep && r.Subtitles is { Bytes: > 0 }).MinBy(r => r.Touched);
            if (victim is null) return;
            SetSubs(victim, null, 0);
        }
    }

    /// <summary>A client's message as a relay from "server": no "from"/"to", and not "live" (it's a catch-up, not news).</summary>
    private static string ForServer(JsonElement msg) => Write(w =>
    {
        w.WriteString("from", "server");
        foreach (var p in msg.EnumerateObject())
            if (p.Name is not ("from" or "to" or "live")) p.WriteTo(w);
    });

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
                Remove(roomId);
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
            if (e.Subtitles is { Complete: true } subs)
            {
                result.AddRange(subs.Parts!.Select(p => p!));
                if (subs.Shift is not null) result.Add(subs.Shift);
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
        Remove(_rooms.MinBy(kv => kv.Value.Touched).Key);
    }

    private void Remove(string roomId)
    {
        if (_rooms.Remove(roomId, out var e)) _subtitleBytes -= e.Subtitles?.Bytes ?? 0;
    }

    /// <summary>Bytes of subtitles kept across all rooms (for tests).</summary>
    public long SubtitleBytes { get { lock (_lock) return _subtitleBytes; } }
}
