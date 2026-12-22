using CounterStrikeSharp.API;
using CounterStrikeSharp.API.Core;
using CounterStrikeSharp.API.Modules.Commands;
using CounterStrikeSharp.API.Modules.Cvars;
using CounterStrikeSharp.API.Modules.Utils;
using System.Net;

namespace MapRotation;

public sealed partial class MapRotationPlugin
{
    private bool _banPick;
    private string StrategyName => _banPick ? "Ban/Pick" : "顺序轮换";
    private MapBallot? _vote;
    private RotationMap[] _choices = [];
    private int? _oldDelay;
    private bool _restoreNativeVote;
    private const int VotingDelay = MapBallot.Seconds * 2 + (int)AutoChangeDelaySeconds + 5;

    // Only borrow server settings while Ban/Pick is active.
    private void ConfigureVoting()
    {
        if (!_enabled || !_banPick) { RestoreVoting(); return; }
        try
        {
            var delay = ConVar<int>.Find("mp_match_restart_delay");
            if (delay != null && delay.Value < VotingDelay)
            {
                _oldDelay = delay.Value;
                delay.Value = VotingDelay;
            }
            var native = ConVar<bool>.Find("mp_endmatch_votenextmap");
            if (native != null && native.Value)
            {
                _restoreNativeVote = true;
                native.Value = false;
            }
        }
        catch (Exception e) { Log($"Vote settings: {e.Message}"); }
    }

    private void RestoreVoting()
    {
        try
        {
            if (_oldDelay is int old && ConVar<int>.Find("mp_match_restart_delay") is { } delay && delay.Value == VotingDelay)
                delay.Value = old;
            if (_restoreNativeVote && ConVar<bool>.Find("mp_endmatch_votenextmap") is { } native && !native.Value)
                native.Value = true;
        }
        catch (Exception e) { Log($"Restore vote settings: {e.Message}"); }
        _oldDelay = null;
        _restoreNativeVote = false;
    }

    public override void Unload(bool hotReload) => RestoreVoting();

    private void OnStrategy(CCSPlayerController? player, CommandInfo command)
    {
        if (command.ArgCount == 1) { OnMapStatusCommand(player, command); return; }
        if (!AuthorizeManagementCommand(player, command)) return;
        var value = command.GetArg(1).ToLowerInvariant();
        if (value is not ("rotation" or "banpick"))
        {
            command.ReplyToCommand("lbtv_map_mode rotation | banpick");
            return;
        }
        if (_vote != null || _scheduledChange != null)
        {
            command.ReplyToCommand("选图或换图进行中，请在下一张地图切换模式。");
            return;
        }
        _banPick = value == "banpick";
        _enabled = true;
        ConfigureVoting();
        Server.PrintToChatAll($"[选图工坊] 已启用{StrategyName}，仅对当前服务器会话生效。");
    }

    private bool StartVote(string current, RotationMap next)
    {
        var start = Array.FindIndex(_rotation, map => SameTarget(map, next));
        if (start < 0) return false;
        _choices = _rotation.Skip(start).Concat(_rotation.Take(start))
            .Where(m => m.Name != current).DistinctBy(m => m.Name).Take(4).ToArray();
        if (_choices.Length < 2) return false;
        var vote = _vote = new MapBallot(_choices.Length);
        var serial = ++_scheduleSerial;
        void Phase()
        {
            var banning = vote.Banning;
            var action = banning ? "禁图" : "选图";
            var options = Enumerable.Range(1, _choices.Length).Where(i => i != vote.Banned).ToArray();
            void Display(int left)
            {
                // CS2's end-match panel hides center HTML. Repeat a compact ballot in chat.
                if (left == MapBallot.Seconds || left == 6)
                {
                    var color = banning ? ChatColors.LightRed : ChatColors.Green;
                    Server.PrintToChatAll($" {color}[{action} · {left} 秒]{ChatColors.Default} 聊天输入 !bp 编号（如 !bp {options[0]}），可改票");
                    foreach (var pair in options.Chunk(2))
                    {
                        var row = string.Join("  /  ", pair.Select(i => {
                            var map = _choices[i - 1];
                            return $"{i}.{map.ChineseName}·{ModeDisplayName(map.Modes[0])} {vote.Count(i)}票";
                        }));
                        Server.PrintToChatAll($" {ChatColors.Default}{row}");
                    }
                }
                var lines = options.Select(i => {
                    var m = _choices[i - 1];
                    return $"{i}. {ModeDisplayName(m.Modes[0])} · {WebUtility.HtmlEncode(m.ChineseName)}  [{vote.Count(i)}票]";
                });
                var html = $"<font color='#ffd166'>{action} · {left}秒 · 聊天 !bp 编号</font><br>" + string.Join("<br>", lines);
                foreach (var p in Utilities.GetPlayers().Where(IsVoter))
                    p.PrintToCenterHtml(html, 2);
            }
            bool Active() => _vote == vote && vote.Banning == banning && _scheduleSerial == serial && _enabled;
            AddTimer(MapBallot.Seconds, () =>
            {
                if (!Active()) return;
                if (vote.Banning)
                {
                    var votes = vote.Count(vote.Winner());
                    vote.EndBan();
                    Server.PrintToChatAll(vote.Banned == 0 ? "[选图工坊] 无禁图票，保留全部候选。" :
                        $"[选图工坊] 已禁用 {vote.Banned} 号 {FormatTarget(_choices[vote.Banned - 1])} · {votes} 票");
                    Phase();
                    return;
                }
                var number = vote.Winner();
                var winner = _choices[number - 1];
                var result = vote.Count(number) == 0 ? "无人选图，按候选顺序" : $"{vote.Count(number)} 票";
                Server.PrintToChatAll($" {ChatColors.Green}[选图结果] {number} 号 {winner.ChineseName} · {result}");

                _vote = null;
                ScheduleTarget("Ban/Pick", AutoChangeDelaySeconds, winner, GetCurrentMap());
            });
            for (var i = 1; i < MapBallot.Seconds; i++)
            {
                int left = MapBallot.Seconds - i;
                AddTimer(i, () => { if (Active()) Display(left); });
            }
            Display(MapBallot.Seconds);
        }
        Phase();
        return true;
    }

    private static bool IsVoter(CCSPlayerController p) => p.IsValid && !p.IsBot && !p.IsHLTV;

    private HookResult OnVoteChat(CCSPlayerController? player, CommandInfo command)
    {
        if (_vote == null) return HookResult.Continue;
        var args = command.ArgString.Trim().Trim('"').Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (args.Length == 0 || !args[0].Equals("!bp", StringComparison.OrdinalIgnoreCase)) return HookResult.Continue;
        CastVote(player, args.ElementAtOrDefault(1));
        return HookResult.Handled;
    }

    private void CastVote(CCSPlayerController? player, string? value)
    {
        if (player is null || !IsVoter(player)) return;
        if (_vote == null) { player.PrintToChat("[选图工坊] 当前没有投票。"); return; }
        var voter = player.SteamID != 0 ? player.SteamID : (ulong)(player.Slot + 1);
        if (!int.TryParse(value, out int n) || !_vote.Cast(voter, n))
        {
            player.PrintToChat("[选图工坊] 请输入有效编号：" + string.Join(" / ", Enumerable.Range(1, _choices.Length).Where(i => i != _vote.Banned).Select(i => $"!bp {i}")));
            return;
        }
        player.PrintToChat($"[选图工坊] 已{(_vote.Banning ? "投禁图票" : "投选图票")}：{FormatTarget(_choices[n-1])}，可改票。");
    }
}

