using System.Text.Json;
using _2gether_watch.Rooms;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace _2gether_watch.Tests;

public class RoomControlTests
{
    private const string OwnerKey = "owner-key-0123456789";
    private const string GuestKey = "guest-key-0123456789";
    private const string OtherKey = "other-key-0123456789";
    private static readonly DateTimeOffset Now = new(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);

    private static JsonElement J(string json) => JsonDocument.Parse(json).RootElement;
    private static JsonElement Control(string action, string? peer = null) =>
        J(peer is null ? $$"""{"type":"room-control","action":"{{action}}"}""" : $$"""{"type":"room-control","action":"{{action}}","peer":"{{peer}}"}""");
    private static JsonElement Sync(string action, int rev, string rid = "r") =>
        J($$"""{"type":"sync","action":"{{action}}","time":1,"rev":{{rev}},"rid":"{{rid}}"}""");

    private static RoomControl TwoPeers()
    {
        var c = new RoomControl();
        c.Join("o", OwnerKey, Now);
        c.Join("g", GuestKey, Now);
        return c;
    }

    [Fact]
    public void FirstPeerOwnsTheRoom_AndEveryoneControlsWhileUnlocked()
    {
        var c = TwoPeers();
        Assert.True(c.IsOwner("o"));
        Assert.False(c.IsOwner("g"));
        Assert.True(c.CanControl("g"));
        Assert.True(c.MayRelay("g", Sync("play", 1)));
    }

    [Fact]
    public void OnlyTheOwnerMayLock()
    {
        var c = TwoPeers();
        Assert.Null(c.Apply("g", Control("lock"), Now));
        Assert.False(c.Locked);
        Assert.NotNull(c.Apply("o", Control("lock"), Now));
        Assert.True(c.Locked);
        Assert.Null(c.Apply("o", Control("lock"), Now)); // no change, no re-announce
    }

    [Fact]
    public void Locked_DropsPlayerChangesFromGuests_ButLetsHeartbeatsOfTheCurrentStateThrough()
    {
        var c = TwoPeers();
        Assert.True(c.MayRelay("o", Sync("play", 3, "a")));
        c.Apply("o", Control("lock"), Now);

        Assert.False(c.MayRelay("g", Sync("pause", 4, "z")));          // would move the room on
        Assert.True(c.MayRelay("g", Sync("tick", 3, "a")));            // repeats what everyone has
        Assert.True(c.MayRelay("g", Sync("tick", 2, "z")));            // stale: receivers ignore it anyway
        Assert.False(c.MayRelay("g", J("""{"type":"sync","action":"play"}""")));  // no revision: can't tell
        Assert.False(c.MayRelay("g", J("""{"type":"queue","items":[],"rev":1,"rid":"x"}""")));
        Assert.True(c.MayRelay("g", J("""{"type":"chat","text":"hi"}""")));
        Assert.True(c.MayRelay("o", Sync("pause", 4, "a")));
    }

    [Fact]
    public void GrantedPeers_ControlALockedRoom_UntilRevoked()
    {
        var c = TwoPeers();
        c.Apply("o", Control("lock"), Now);
        Assert.NotNull(c.Apply("o", Control("grant", "g"), Now));
        Assert.True(c.MayRelay("g", Sync("pause", 1)));
        Assert.Contains("\"granted\":[\"g\"]", c.StateMessage());

        Assert.NotNull(c.Apply("o", Control("revoke", "g"), Now));
        Assert.False(c.CanControl("g"));
    }

    [Fact]
    public void GrantSurvivesAReconnect_BecauseItFollowsTheKey()
    {
        var c = TwoPeers();
        c.Apply("o", Control("lock"), Now);
        c.Apply("o", Control("grant", "g"), Now);
        c.Leave("g", Now);
        c.Join("g2", GuestKey, Now);
        Assert.True(c.CanControl("g2"));
    }

    [Fact]
    public void Transfer_MakesTheTargetOwner_AndTheOldOwnerKeepsControl()
    {
        var c = TwoPeers();
        c.Apply("o", Control("lock"), Now);
        Assert.NotNull(c.Apply("o", Control("transfer", "g"), Now));
        Assert.True(c.IsOwner("g"));
        Assert.False(c.IsOwner("o"));
        Assert.True(c.CanControl("o"));
        Assert.Null(c.Apply("o", Control("unlock"), Now));
    }

    [Fact]
    public void Kick_ReturnsEveryConnectionOfThatBrowser_AndBansItForTenMinutes()
    {
        var c = TwoPeers();
        c.Join("g-tab2", GuestKey, Now);
        var r = c.Apply("o", Control("kick", "g"), Now);
        Assert.Equal(["g", "g-tab2"], r!.Kick);
        Assert.True(c.IsBanned(GuestKey, Now.AddMinutes(9)));
        Assert.False(c.IsBanned(GuestKey, Now.AddMinutes(11)));
        Assert.Null(c.Apply("o", Control("kick", "o"), Now)); // can't kick yourself
    }

    [Fact]
    public void OwnerGone_PassesToTheEarliestPeer_UnlessTheyCameBack()
    {
        var c = TwoPeers();
        c.Join("x", OtherKey, Now);
        Assert.True(c.Leave("o", Now));
        var epoch = c.OwnerEpoch;

        c.Join("o2", OwnerKey, Now); // reload
        Assert.False(c.PromoteIfOwnerGone(epoch));
        Assert.True(c.IsOwner("o2"));

        Assert.True(c.Leave("o2", Now));
        Assert.True(c.PromoteIfOwnerGone(c.OwnerEpoch));
        Assert.True(c.IsOwner("g"));
    }

    [Fact]
    public void ASecondTabOfTheOwner_KeepsTheCrownWhenOneCloses()
    {
        var c = TwoPeers();
        c.Join("o-tab2", OwnerKey, Now);
        Assert.False(c.Leave("o", Now));
        Assert.True(c.IsOwner("o-tab2"));
    }
}

public class RoomManagerControlTests
{
    private const string OwnerKey = "owner-key-0123456789";
    private const string GuestKey = "guest-key-0123456789";

    private static async Task<(FakeWebSocket client, Task task, string peerId)> Join(RoomManager mgr, string room, string key, CancellationToken ct)
    {
        var (server, client) = FakeWebSocket.CreatePair();
        var task = mgr.HandleConnectionAsync(server);
        client.SendToServer($"join:{room}|{key}");
        var self = await client.ReadFromServerAsync(ct);
        Assert.StartsWith("self:", self);
        Assert.StartsWith("peers:", await client.ReadFromServerAsync(ct));
        await client.ReadRoomStateAsync(ct); // the last step of a join: nothing of it can reach the next peer
        return (client, task, self[5..]);
    }

    [Fact]
    public async Task LockedRoom_GuestPauseIsNotRelayed_ButChatIs()
    {
        var mgr = new RoomManager(NullLogger<RoomManager>.Instance);
        var ct = new CancellationTokenSource(TimeSpan.FromSeconds(5)).Token;
        var (owner, ot, _) = await Join(mgr, "lock-room", OwnerKey, ct);
        var (guest, gt, _) = await Join(mgr, "lock-room", GuestKey, ct);
        Assert.StartsWith("peer-joined:", await owner.ReadFromServerAsync(ct));

        owner.SendToServer("""{"type":"room-control","action":"lock"}""");
        string state;
        do state = await guest.ReadRoomStateAsync(ct); while (!state.Contains("\"locked\":true"));

        guest.SendToServer("""{"type":"sync","action":"pause","time":3,"rev":9,"rid":"g"}""");
        guest.SendToServer("""{"type":"chat","text":"pls pause"}""");
        var relayed = await owner.ReadFromServerAsync(ct);
        Assert.Contains("\"chat\"", relayed);

        guest.Disconnect(); owner.Disconnect();
        await Task.WhenAll(ot, gt);
    }

    [Fact]
    public async Task Kick_TellsTheGuest_ClosesTheSocket_AndRefusesAQuickReturn()
    {
        var mgr = new RoomManager(NullLogger<RoomManager>.Instance);
        var ct = new CancellationTokenSource(TimeSpan.FromSeconds(5)).Token;
        var (owner, ot, _) = await Join(mgr, "kick-room", OwnerKey, ct);
        var (guest, gt, guestId) = await Join(mgr, "kick-room", GuestKey, ct);

        owner.SendToServer($$"""{"type":"room-control","action":"kick","peer":"{{guestId}}"}""");
        Assert.Equal("error:kicked", await guest.ReadFromServerAsync(ct));
        await gt.WaitAsync(ct);
        Assert.Equal(1, mgr.GetRoomSize("kick-room"));

        var (server2, again) = FakeWebSocket.CreatePair();
        var t2 = mgr.HandleConnectionAsync(server2);
        again.SendToServer($"join:kick-room|{GuestKey}");
        Assert.Equal("error:kicked", await again.ReadFromServerAsync(ct));
        await t2.WaitAsync(ct);

        owner.Disconnect();
        await ot;
    }

    [Fact]
    public async Task OwnerGoneForTheGracePeriod_CrownPassesOn()
    {
        var mgr = new RoomManager(NullLogger<RoomManager>.Instance, new RoomMemory(TimeProvider.System), TimeProvider.System, TimeSpan.FromMilliseconds(100));
        var ct = new CancellationTokenSource(TimeSpan.FromSeconds(5)).Token;
        var (owner, ot, _) = await Join(mgr, "grace-room", OwnerKey, ct);
        var (guest, gt, guestId) = await Join(mgr, "grace-room", GuestKey, ct);

        owner.Disconnect();
        await ot;
        string state;
        do state = await guest.ReadRoomStateAsync(ct); while (!state.Contains($"\"owners\":[\"{guestId}\"]"));

        guest.Disconnect();
        await gt;
    }
}
