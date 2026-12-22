using CounterStrikeSharp.API;
using CounterStrikeSharp.API.Core;
using CounterStrikeSharp.API.Core.Attributes;
using CounterStrikeSharp.API.Modules.Admin;
using CounterStrikeSharp.API.Modules.Commands;
using CounterStrikeSharp.API.Modules.Cvars;
using CounterStrikeSharp.API.Modules.Utils;
using System.Net;
using System.Text.Json;
using System.Security.Cryptography;

namespace MapRotation;

[MinimumApiVersion(304)]
public sealed partial class MapRotationPlugin : BasePlugin
{
    public override string ModuleName => "CS2 选图工坊";
    public override string ModuleVersion => "2.0.1";
    public override string ModuleAuthor => "LBTV / CS2人机工坊";
    public override string ModuleDescription => "Ban/Pick and ordered map rotation · based on LBTV MapRotation.";

    private const string Prefix = "[选图工坊]";
    private const string LbtvPrefix = "[选图工坊]";
    private const int DefaultMaxRounds = 24;
    private const int DefaultCasualMaxRounds = 15;
    private const int DefaultWingmanMaxRounds = 16;
    private const int DefaultRetakesMaxRounds = 15;
    private const int DefaultRushMaxRounds = 15;
    private const int DefaultOvertimeMaxRounds = 6;
    private const string DefaultConfigRelativePath = "addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json";
    private const bool DefaultEnabled = false;
    private const float AutoChangeDelaySeconds = 15.0f;
    private static readonly string[] SupportedModes = ["competitive", "casual", "wingman", "deathmatch", "armsrace", "retakes", "rush"];

    private static readonly RotationMap[] AllMaps =
    [
        new("de_cbble", "古堡激战", ["competitive", "casual", "wingman", "deathmatch", "retakes"]),
        new("de_inferno", "炼狱小镇", ["competitive", "casual", "wingman", "deathmatch", "retakes"]),
        new("de_mirage", "荒漠迷城", ["competitive", "casual", "deathmatch", "retakes"]),
        new("de_dust2", "炙热沙城 II", ["competitive", "casual", "deathmatch", "retakes"]),
        new("de_anubis", "阿努比斯", ["competitive", "casual", "deathmatch", "retakes"]),
        new("de_nuke", "核子危机", ["competitive", "casual", "wingman", "deathmatch", "retakes"]),
        new("de_cache", "死城之谜", ["competitive", "casual", "deathmatch", "retakes"]),
        new("de_vertigo", "殒命大厦", ["competitive", "casual", "wingman", "deathmatch", "retakes"]),
        new("de_ancient", "远古遗迹", ["competitive", "deathmatch", "retakes"]),
        new("de_train", "列车停放站", ["competitive", "casual", "deathmatch", "retakes"]),
        new("de_overpass", "死亡游乐园", ["competitive", "casual", "wingman", "deathmatch", "retakes"]),
        new("cs_office", "办公室", ["competitive", "casual", "deathmatch"]),
        new("cs_italy", "意大利小镇", ["competitive", "casual", "deathmatch"]),
        new("de_ancient_night", "远古遗迹（夜景）", ["casual"]),
        new("de_debris", "Debris", ["wingman"]),
        new("de_eldorado", "El Dorado", ["wingman"]),
        new("de_poseidon", "Poseidon", ["wingman"]),
        new("ar_baggage", "行李仓库", ["armsrace"]),
        new("ar_shoots", "山林小寨", ["armsrace"]),
        new("ar_shoots_night", "山林夜寨", ["armsrace"]),
        new("ar_pool_day", "泳池派对", ["armsrace"]),
        new("rush_001", "冲锋模式地图组", ["rush"])
    ];
    private static readonly RotationMap[] DefaultMaps = [.. SupportedModes.SelectMany(mode => AllMaps.Take(13).Where(map => map.Modes.Contains(mode, StringComparer.Ordinal)).Select(map => new RotationMap(map.Name, map.ChineseName, [mode])))];
    private static readonly bool IsDedicatedServerProcess = Environment.GetCommandLineArgs()
        .Any(argument => argument.Equals("-dedicated", StringComparison.OrdinalIgnoreCase));

    private RotationMap[] _rotation = DefaultMaps;
    private bool _enabled;
    private ScheduledMapChange? _scheduledChange;
    private RotationMap? _nextMapOverride;
    private bool _thanksSentThisMatch;
    private int _scheduleSerial;
    private string _currentMap = string.Empty;
    private int _currentIndex = -1;
    private string _rotationModeLabel => GetGameModeName();
    private int _lastRoundWinner;
    private int _lastRoundReason;
    private string _lastRoundMessage = string.Empty;

    public override void Load(bool hotReload)
    {
        // Load the saved default once. Console commands can change the active match state.
        var config = LoadPluginConfig();
        _enabled = config.Enabled;
        _banPick = config.BanPick;
        ConfigureVoting();
        _rotation = config.Maps;
        _scheduledChange = null;
        _nextMapOverride = null;
        _thanksSentThisMatch = false;
        _scheduleSerial = 0;
        _currentMap = NormalizeMapName(Server.MapName);
        _currentIndex = FindMapIndex(_currentMap);

        RegisterListener<Listeners.OnMapStart>(OnMapStart);
        RegisterEventHandler<EventRoundEnd>(OnRoundEnd);
        RegisterEventHandler<EventGameEnd>(OnGameEnd);
        RegisterEventHandler<EventCsWinPanelMatch>(OnMatchWinPanel);

        AddCommand("lbtv_map_mode", "切换选图模式 rotation / banpick", OnStrategy);
        AddCommand("lbtv_map_vote", "投票：lbtv_map_vote 编号", (p, c) => CastVote(p, c.ArgCount > 1 ? c.GetArg(1) : null));
        AddCommandListener("say", OnVoteChat);
        AddCommandListener("say_team", OnVoteChat);
        RegisterEventHandler<EventRoundStart>((ev, info) => { ConfigureVoting(); return HookResult.Continue; });
        AddCommand("lbtv_map_rotation", "查看轮换状态。房主或管理员可用 0 或 1 停用或启用。", OnMapRotationCommand);
        AddCommand("lbtv_map_status", "查看轮换状态、当前地图与下一张地图。", OnMapStatusCommand);
        AddCommand("lbtv_map_maps", "按轮换顺序查看地图池。", OnMapPoolCommand);
        AddCommand("lbtv_map_set_next", "房主或管理员可临时指定下一张地图，或用 clear 取消。", OnSetNextMapCommand);
        AddCommand("lbtv_map_reload", "房主或管理员可重载轮换配置。", OnMapReloadCommand);
        AddCommand("lbtv_map_next", "房主或管理员可立即切到下一张地图。", OnMapNextCommand);

        Log($"Loaded. Default enabled={BoolToInt(_enabled)}, config={DefaultConfigRelativePath}. Rotation list: {FormatRotationList()}");
        LogMapState("Initial map state");
    }

    private void OnMapStart(string mapName)
    {
        _vote = null;
        AddTimer(1f, ConfigureVoting);
        _currentMap = NormalizeMapName(mapName);
        _currentIndex = FindMapIndex(_currentMap);
        _scheduledChange = null;
        _nextMapOverride = null;
        _thanksSentThisMatch = false;
        _scheduleSerial++;
        _lastRoundWinner = 0;
        _lastRoundReason = 0;
        _lastRoundMessage = string.Empty;

        LogMapState("Map started");
    }

    private HookResult OnRoundEnd(EventRoundEnd @event, GameEventInfo info)
    {
        _lastRoundWinner = @event.Winner;
        _lastRoundReason = @event.Reason;
        _lastRoundMessage = @event.Message ?? string.Empty;

        var matchState = ReadMatchState(@event.Winner, @event.Reason, @event.Message ?? string.Empty);

        if (!_enabled)
        {
            Log($"round_end: rotation disabled, {matchState}");
        }
        else
        {
            Log($"round_end: {matchState}");
        }

        var evaluationSerial = _scheduleSerial;
        AddTimer(0.5f, () => EvaluateRoundEndAfterScoreUpdate(evaluationSerial, _lastRoundWinner, _lastRoundReason, _lastRoundMessage));

        return HookResult.Continue;
    }

    private void EvaluateRoundEndAfterScoreUpdate(int evaluationSerial, int winner, int reason, string message)
    {
        if (evaluationSerial != _scheduleSerial)
        {
            Log($"round_end delayed-eval skipped because map/schedule state changed. evalSerial={evaluationSerial}, activeSerial={_scheduleSerial}");
            return;
        }

        var matchState = ReadMatchState(winner, reason, message);
        Log($"round_end delayed-eval: {matchState}");

        if (!matchState.IsMatchEnd)
        {
            return;
        }

        SendEndMatchThanksOnce();
        Log($"target score reached, rotating: score={matchState.HighScore}-{matchState.LowScore}, target={matchState.RequiredWinScore}");
        ScheduleNextMap($"final-round detection: {matchState.DetectionReason}", delaySeconds: AutoChangeDelaySeconds);
    }

    private HookResult OnGameEnd(EventGameEnd @event, GameEventInfo info)
    {
        var currentMap = GetCurrentMap();
        var mode = GetGameModeName();
        Log($"EventGameEnd fired. mode={mode}, winner={@event.Winner}, roundWinner={_lastRoundWinner}, reason={_lastRoundReason}, current={currentMap}, enabled={BoolToInt(_enabled)}, scheduled={BoolToInt(_scheduledChange is not null)}");

        var matchState = ReadMatchState(_lastRoundWinner, _lastRoundReason, _lastRoundMessage);
        Log($"EventGameEnd match-state: {matchState}");
        SendEndMatchThanksOnce();

        if (!_enabled)
        {
            return HookResult.Continue;
        }

        // game_end remains the engine's definitive fallback after score-based detection.
        ScheduleNextMap($"authoritative game_end mode={mode} winner={@event.Winner}", delaySeconds: AutoChangeDelaySeconds);

        return HookResult.Continue;
    }

    private HookResult OnMatchWinPanel(EventCsWinPanelMatch @event, GameEventInfo info)
    {
        var mode = GetGameModeName();
        Log($"Match win panel fired. mode={mode}, current={GetCurrentMap()}, enabled={BoolToInt(_enabled)}, scheduled={BoolToInt(_scheduledChange is not null)}");
        SendEndMatchThanksOnce();

        if (_enabled)
        {
            ScheduleNextMap($"authoritative cs_win_panel_match mode={mode}", delaySeconds: AutoChangeDelaySeconds);
        }

        return HookResult.Continue;
    }

    private void OnMapRotationCommand(CCSPlayerController? player, CommandInfo command)
    {
        if (command.ArgCount < 2)
        {
            ReplyStatus(command);
            return;
        }

        var arg = command.GetArg(1).Trim();
        if (arg is not ("0" or "1"))
        {
            command.ReplyToCommand($"{Prefix} Usage: lbtv_map_rotation [0|1]");
            return;
        }

        if (!AuthorizeManagementCommand(player, command))
        {
            return;
        }

        var oldState = _enabled;
        _enabled = arg == "1";
        ConfigureVoting();

        if (oldState && !_enabled && (_scheduledChange?.Deadline is not null || _vote != null))
        {
            _vote = null;
            _scheduledChange = null;
            _scheduleSerial++;
            command.ReplyToCommand($"{Prefix} 已取消尚未执行的自动换图。");
        }

        Log($"Command lbtv_map_rotation by {DescribeCaller(player, command)}: old={BoolToInt(oldState)}, new={BoolToInt(_enabled)}");
        ReplyStatus(command);
    }

    private void OnMapNextCommand(CCSPlayerController? player, CommandInfo command)
    {
        if (!AuthorizeManagementCommand(player, command))
        {
            return;
        }
        if (_vote != null)
        {
            command.ReplyToCommand("投票进行中。如需取消，请先执行 lbtv_map_rotation 0。");
            return;
        }

        if (_scheduledChange is not null)
        {
            command.ReplyToCommand($"{Prefix} changelevel is already scheduled.");
            Log($"Command lbtv_map_next by {DescribeCaller(player, command)} ignored: change already scheduled.");
            return;
        }

        var currentMap = GetCurrentMap();
        var nextTarget = GetNextTarget(currentMap, logFallback: true);
        if (nextTarget is null)
        {
            command.ReplyToCommand($"{Prefix} 轮换列表没有可用的模式与地图组合。用 lbtv_map_maps 查看轮换顺序。");
            return;
        }

        _scheduledChange = new(nextTarget, Deadline: null);
        command.ReplyToCommand($"{Prefix} 正在从 {currentMap} 切换到 {FormatTarget(nextTarget)}。");
        Log($"Command lbtv_map_next by {DescribeCaller(player, command)}: current={currentMap}, next={FormatTarget(nextTarget)}");
        AnnounceMapChange("手动切换模式与地图", FormatTarget(nextTarget), announceInChat: true);
        ExecuteChangeLevel(nextTarget);
    }

    private void OnSetNextMapCommand(CCSPlayerController? player, CommandInfo command)
    {
        if (!AuthorizeManagementCommand(player, command))
        {
            return;
        }
        if (_vote != null)
        {
            command.ReplyToCommand("投票进行中。如需取消，请先执行 lbtv_map_rotation 0。");
            return;
        }

        if (command.ArgCount is < 2 or > 3)
        {
            command.ReplyToCommand($"{Prefix} 用法：lbtv_map_set_next <模式> <地图 ID 或中文名>。取消请用 lbtv_map_set_next clear。");
            return;
        }

        if (_scheduledChange is not null)
        {
            command.ReplyToCommand($"{Prefix} 本次换图已排定：{FormatTarget(_scheduledChange.Target)}。请在下张地图加载后再指定。");
            return;
        }

        var requestedMap = command.GetArg(command.ArgCount == 3 ? 2 : 1).Trim();
        if (requestedMap.Equals("clear", StringComparison.OrdinalIgnoreCase))
        {
            _nextMapOverride = null;
            command.ReplyToCommand($"{Prefix} 临时指定已清除，下次恢复当前选图模式。");
            Log($"Command lbtv_map_set_next clear by {DescribeCaller(player, command)}.");
            return;
        }

        var requestedMode = command.ArgCount == 3 ? NormalizeModeName(command.GetArg(1).Trim()) : GetGameModeName();
        var map = Array.Find(_rotation, item => item.Modes[0] == requestedMode
            && (item.Name.Equals(requestedMap, StringComparison.OrdinalIgnoreCase) || item.ChineseName == requestedMap));
        if (map is null)
        {
            command.ReplyToCommand($"{Prefix} 轮换列表中没有该模式与地图组合。用 lbtv_map_maps 查看可选项。");
            return;
        }

        _nextMapOverride = map;
        command.ReplyToCommand($"{Prefix} 临时下一项：{FormatTarget(map)}。只生效一次，之后恢复当前选图模式。");
        Log($"Command lbtv_map_set_next by {DescribeCaller(player, command)}: next={FormatTarget(map)}");
    }

    private static bool AuthorizeManagementCommand(CCSPlayerController? player, CommandInfo command)
    {
        if (CanManageRotation(player))
        {
            return true;
        }

        command.ReplyToCommand($"{Prefix} 此操作仅限本机房主、服务器控制台或有换图权限的管理员。");
        return false;
    }

    private static bool CanManageRotation(CCSPlayerController? player)
    {
        if (player is null)
        {
            return true;
        }

        if (!player.IsValid || player.IsBot || player.IsHLTV)
        {
            return false;
        }

        // A listen-server host may be reported with a LAN address instead of loopback.
        // The host occupies slot 0; never grant that slot special access on dedicated servers.
        if (!IsDedicatedServerProcess && player.Slot == 0)
        {
            return true;
        }

        // Use the server-reported loopback endpoint for the local listen host.
        var endpoint = player.IpAddress;
        if (string.Equals(endpoint, "loopback", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (endpoint is not null && IPEndPoint.TryParse(endpoint, out var parsedEndpoint))
        {
            var address = parsedEndpoint.Address;
            if (IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address))
            {
                return true;
            }
        }

        return AdminManager.PlayerHasPermissions(player, "@css/changemap")
            || AdminManager.PlayerHasPermissions(player, "@css/root");
    }

    private void OnMapReloadCommand(CCSPlayerController? player, CommandInfo command)
    {
        if (!AuthorizeManagementCommand(player, command))
        {
            return;
        }
        if (_vote != null)
        {
            command.ReplyToCommand("投票进行中。如需取消，请先执行 lbtv_map_rotation 0。");
            return;
        }

        if (_scheduledChange != null) { command.ReplyToCommand("换图已排定，请在下一张地图重载。"); return; }
        var config = LoadPluginConfig();
        _enabled = config.Enabled;
        _banPick = config.BanPick;
        ConfigureVoting();
        _rotation = config.Maps;
        _currentMap = NormalizeMapName(Server.MapName);
        _currentIndex = FindMapIndex(_currentMap);
        _scheduledChange = null;
        _scheduleSerial++;
        if (_nextMapOverride is { } temporaryMap && !_rotation.Any(map => SameTarget(map, temporaryMap)))
        {
            _nextMapOverride = null;
            command.ReplyToCommand($"{Prefix} 临时指定的地图已移出图池，本次指定已清除。");
        }

        var nextMap = GetNextTarget(_currentMap, logFallback: false);
        command.ReplyToCommand($"{Prefix} 配置已重载。当前玩法={_rotationModeLabel}，{StrategyName}={BoolToInt(_enabled)}，当前地图={_currentMap}，下一项={(_banPick && _nextMapOverride == null ? "结算投票" : nextMap is null ? "无可用目标" : FormatTarget(nextMap))}");
        Log($"Command lbtv_map_reload by {DescribeCaller(player, command)}: strategy={StrategyName}, mode={_rotationModeLabel}, enabled={BoolToInt(_enabled)}, maps={FormatRotationList()}");
    }

    private void ScheduleNextMap(string reason, float delaySeconds)
    {
        var currentMap = GetCurrentMap();

        if (!_enabled)
        {
            Log($"Not scheduling changelevel because rotation is disabled. reason={reason}, current={currentMap}");
            return;
        }

        if (_vote != null || _scheduledChange is not null)
        {
            Log($"Not scheduling changelevel because one is already scheduled. reason={reason}, current={currentMap}");
            return;
        }

        var nextTarget = GetNextTarget(currentMap, logFallback: true);
        if (nextTarget is null)
        {
            Log($"Not scheduling changelevel because the configured rotation has no targets. reason={reason}");
            return;
        }
        if (_banPick && _nextMapOverride == null && StartVote(currentMap, nextTarget)) return;
        ScheduleTarget(reason, delaySeconds, nextTarget, currentMap);
    }

    private void ScheduleTarget(string reason, float delaySeconds, RotationMap nextTarget, string currentMap)
    {
        _scheduledChange = new(nextTarget, Server.TickedTime + delaySeconds);
        var scheduleId = ++_scheduleSerial;

        Log($"Scheduling next map by {reason}: current={currentMap}, next={FormatTarget(nextTarget)}, delay={delaySeconds:0.0}s, scheduleId={scheduleId}");
        AddTimer(delaySeconds, () =>
        {
            if (_scheduledChange is null || scheduleId != _scheduleSerial)
            {
                Log($"Skipping scheduled changelevel: scheduleId={scheduleId}, activeScheduleId={_scheduleSerial}, scheduled={BoolToInt(_scheduledChange is not null)}");
                return;
            }

            _scheduledChange = new(nextTarget, Deadline: null);
            ExecuteChangeLevel(nextTarget);
        });

        var displayName = FormatTarget(nextTarget);
        // Refresh once per second with overlapping HUD lifetimes to avoid gaps between ticks.
        for (var elapsed = 1; elapsed < delaySeconds; elapsed++)
        {
            var secondsLeft = (int)Math.Ceiling(delaySeconds - elapsed);
            AddTimer(elapsed, () =>
            {
                if (_scheduledChange?.Deadline is not null && scheduleId == _scheduleSerial)
                {
                    AnnounceMapChange($"还有 {secondsLeft} 秒换图", displayName, announceInChat: secondsLeft == 5);
                }
            });
        }

        AnnounceMapChange($"本局已结算，{delaySeconds:0} 秒后换图", displayName, announceInChat: true);
    }

    private static string FormatMapName(string mapName)
    {
        var map = Array.Find(AllMaps, map => map.Name == mapName);
        return map is null ? mapName : $"{map.ChineseName}（{map.Name}）";
    }

    private void AnnounceMapChange(string message, string displayName, bool announceInChat)
    {
        try
        {
            if (announceInChat)
            {
                Server.PrintToChatAll($" {ChatColors.Green}{LbtvPrefix}{ChatColors.Default} {message}。下一张：{displayName}");
            }

            var title = WebUtility.HtmlEncode(message);
            var map = WebUtility.HtmlEncode(displayName);
            var html = $"<font color='#4ade80'>{title}</font><br>下一张：{map}";
            foreach (var player in Utilities.GetPlayers())
            {
                if (player.IsValid && !player.IsBot && !player.IsHLTV)
                {
                    player.PrintToCenterHtml(html, 2);
                }
            }
        }
        catch (Exception error)
        {
            Log($"Map change announcement failed: {error.Message}");
        }
    }

    private void SendEndMatchThanksOnce()
    {
        if (_thanksSentThisMatch)
        {
            Log("End-match thanks already sent, skipping duplicate.");
            return;
        }

        _thanksSentThisMatch = true;

        Log("Sending end-match thanks message.");
        Server.PrintToChatAll($"{LbtvPrefix} 感谢所有提供帮助、测试和反馈的朋友们。");
    }

    private void ReplyStatus(CommandInfo command) => OnMapStatusCommand(null, command);

    private void OnMapStatusCommand(CCSPlayerController? player, CommandInfo command)
    {
        var currentMap = GetCurrentMap();
        var scheduledChange = _scheduledChange;
        var currentName = currentMap == "unknown" ? "未知地图" : FormatMapName(currentMap);
        var enabledText = _enabled ? "已启用" : "已停用";
        var position = _currentIndex >= 0 ? $"轮换第 {_currentIndex + 1}/{_rotation.Length} 项" : "当前组合未入池";
        command.ReplyToCommand($"{Prefix} {StrategyName}{enabledText}。当前：{currentName}，{position}。");

        if (_vote != null) { command.ReplyToCommand("正在" + (_vote.Banning ? "禁图" : "选图") + "，聊天输入 !bp 编号。"); return; }
        if (_enabled && _banPick && scheduledChange == null && _nextMapOverride == null) { command.ReplyToCommand("结算后由玩家投票决定下一张地图。"); return; }
        var nextTarget = scheduledChange?.Target ?? GetNextTarget(currentMap, logFallback: false);
        if (nextTarget is null)
        {
            command.ReplyToCommand($"{Prefix} 轮换列表中没有可用的模式与地图组合。");
            return;
        }

        var nextName = FormatTarget(nextTarget);
        if (scheduledChange is null)
        {
            var nextLabel = _nextMapOverride is null ? "轮换下一项" : "临时下一项（仅一次）";
            command.ReplyToCommand($"{Prefix} {nextLabel}：{nextName}。尚未排定换图。");
            return;
        }

        var secondsLeft = scheduledChange.Deadline is { } deadline
            ? Math.Ceiling(deadline - Server.TickedTime)
            : 0;
        var timing = secondsLeft > 0 ? $"还剩 {secondsLeft:0} 秒" : "即将切换";
        command.ReplyToCommand($"{Prefix} 已排定：{nextName}，{timing}。");
    }

    private void OnMapPoolCommand(CCSPlayerController? player, CommandInfo command)
    {
        var currentMap = GetCurrentMap();
        var nextTarget = _scheduledChange?.Target ?? GetNextTarget(currentMap, logFallback: false);
        command.ReplyToCommand($"{Prefix} 地图池共 {_rotation.Length} 项，当前选图方式：{StrategyName}。");

        for (var index = 0; index < _rotation.Length; index++)
        {
            var map = _rotation[index];
            var currentMark = index == _currentIndex ? " [当前]" : string.Empty;
            var nextMark = nextTarget is not null && SameTarget(map, nextTarget)
                ? (_nextMapOverride is not null && SameTarget(_nextMapOverride, map) ? " [临时下一项]" : _banPick && _scheduledChange == null ? " [候选起点]" : " [下一项]")
                : string.Empty;
            command.ReplyToCommand($"{index + 1}. {FormatTarget(map)}{currentMark}{nextMark}");
        }
    }

    private void LogMapState(string label)
    {
        var currentMap = GetCurrentMap();
        var nextMap = GetNextTarget(currentMap, logFallback: false);

        Log($"{label}: mode={_rotationModeLabel}, {currentMap}, rotation enabled={BoolToInt(_enabled)}, index={_currentIndex}, next={(nextMap is null ? "no-target" : FormatTarget(nextMap))}");
    }

    private RotationMap? GetNextTarget(string currentMap, bool logFallback)
    {
        if (_rotation.Length == 0)
        {
            if (logFallback) Log("No selected mode/map targets are configured.");
            return null;
        }

        if (_nextMapOverride is { } temporaryTarget && _rotation.Any(map => SameTarget(map, temporaryTarget))) return temporaryTarget;

        var currentMode = GetGameModeName();
        var index = Array.FindIndex(_rotation, map => string.Equals(map.Name, currentMap, StringComparison.OrdinalIgnoreCase) && map.Modes[0] == currentMode);
        if (index < 0)
        {
            if (logFallback)
            {
                Log($"Current target '{currentMode}|{currentMap}' is not in rotation, fallback next = {FormatTarget(_rotation[0])}");
            }

            return _rotation[0];
        }

        return _rotation[(index + 1) % _rotation.Length];
    }

    private void ExecuteChangeLevel(RotationMap target)
    {
        var mode = target.Modes[0];
        var (gameType, gameMode) = GetModeValues(mode);
        var mapGroup = mode == "rush" ? "mapgroup mg_rush_001; " : string.Empty;
        var command = $"game_type {gameType}; game_mode {gameMode}; {mapGroup}changelevel {target.Name}";
        Log($"Executing command: {command}");
        Server.ExecuteCommand(command);
    }

    private string GetCurrentMap()
    {
        var mapName = NormalizeMapName(Server.MapName);
        if (!string.IsNullOrWhiteSpace(mapName))
        {
            _currentMap = mapName;
            _currentIndex = FindMapIndex(mapName);
        }

        return string.IsNullOrWhiteSpace(_currentMap) ? "unknown" : _currentMap;
    }

    private int FindMapIndex(string mapName)
    {
        var mode = GetGameModeName();
        return Array.FindIndex(_rotation, map => map.Modes[0] == mode && string.Equals(map.Name, mapName, StringComparison.OrdinalIgnoreCase));
    }

    private static string FormatTarget(RotationMap target) => $"{ModeDisplayName(target.Modes[0])} · {FormatMapName(target.Name)}";
    private static bool SameTarget(RotationMap left, RotationMap right) => left.Name == right.Name && left.Modes[0] == right.Modes[0];

    private static string NormalizeMapName(string? mapName)
    {
        return (mapName ?? string.Empty).Trim().ToLowerInvariant();
    }

    private static MatchState ReadMatchState(int winner, int reason, string message)
    {
        var gameRules = GetGameRules();
        var score = GetTeamScore();
        var mode = GetGameModeName();

        var defaultMaxRounds = mode switch
        {
            "casual" => DefaultCasualMaxRounds,
            "wingman" => DefaultWingmanMaxRounds,
            "retakes" => DefaultRetakesMaxRounds,
            "rush" => DefaultRushMaxRounds,
            _ => DefaultMaxRounds
        };
        var rawMaxRounds = GetConVarValue("mp_maxrounds", defaultMaxRounds);
        var maxRounds = rawMaxRounds > 0 ? rawMaxRounds : defaultMaxRounds;
        var winLimit = GetConVarValue("mp_winlimit", 0);
        var matchCanClinch = GetConVarValue("mp_match_can_clinch", true);
        var overtimeEnabled = GetConVarValue("mp_overtime_enable", false);
        var rawOvertimeMaxRounds = GetConVarValue("mp_overtime_maxrounds", DefaultOvertimeMaxRounds);
        var overtimeMaxRounds = rawOvertimeMaxRounds > 0 ? rawOvertimeMaxRounds : DefaultOvertimeMaxRounds;
        var played = gameRules?.TotalRoundsPlayed ?? -1;
        var knownScoreTotal = score.CtScore >= 0 && score.TScore >= 0 ? score.CtScore + score.TScore : -1;
        var totalRounds = Math.Max(played, knownScoreTotal);
        var hasScore = score.CtScore >= 0 && score.TScore >= 0;

        var isMatchEnd = false;
        var isTieBoundary = false;
        var regulationTieScore = Math.Max(1, maxRounds / 2);
        var overtimeHalfRounds = Math.Max(1, overtimeMaxRounds / 2);
        var isShortMatchMode = mode is "casual" or "wingman" or "retakes" or "rush";
        var alwaysClinchAtTarget = mode is "retakes" or "rush";
        var requiredWinScore = hasScore
            ? isShortMatchMode && !overtimeEnabled
                ? Math.Max(1, maxRounds / 2 + 1)
                : GetRequiredWinScore(maxRounds, overtimeMaxRounds, score.CtScore, score.TScore)
            : -1;
        var highScore = hasScore ? Math.Max(score.CtScore, score.TScore) : -1;
        var lowScore = hasScore ? Math.Min(score.CtScore, score.TScore) : -1;
        var detectionReason = hasScore ? $"not-final ({highScore}-{lowScore}, target={requiredWinScore})" : "score unavailable";

        if (mode is "deathmatch" or "armsrace")
        {
            detectionReason = "mode uses match win panel and game_end events";
        }
        else if (mode is not ("competitive" or "casual" or "wingman" or "retakes" or "rush"))
        {
            detectionReason = "unsupported mode uses engine game_end event";
        }
        else if (!hasScore)
        {
            isMatchEnd = false;
        }
        else if (isShortMatchMode && !overtimeEnabled)
        {
            if (winLimit > 0 && highScore >= winLimit && highScore > lowScore)
            {
                isMatchEnd = true;
                detectionReason = $"winlimit reached ({highScore}-{lowScore}, mp_winlimit={winLimit})";
            }
            else if ((matchCanClinch || alwaysClinchAtTarget) && highScore >= requiredWinScore && highScore > lowScore)
            {
                isMatchEnd = true;
                detectionReason = $"mode clinch reached ({highScore}-{lowScore}, target={requiredWinScore}, mode={mode})";
            }
            else if (totalRounds >= maxRounds)
            {
                isMatchEnd = true;
                detectionReason = $"mode max rounds reached ({totalRounds}/{maxRounds}, score={highScore}-{lowScore}, mode={mode})";
            }
        }
        else if (!overtimeEnabled && highScore == regulationTieScore && lowScore == regulationTieScore)
        {
            isMatchEnd = true;
            detectionReason = $"regulation draw with overtime disabled ({highScore}-{lowScore})";
        }
        else if (IsTieBoundary(maxRounds, overtimeMaxRounds, score.CtScore, score.TScore))
        {
            isTieBoundary = true;
            isMatchEnd = false;
            detectionReason = $"tie boundary detected, not rotating ({highScore}-{lowScore}, target={requiredWinScore}, regulationTie={regulationTieScore}, overtimeHalf={overtimeHalfRounds})";
            Log($"tie boundary detected, not rotating: score={highScore}-{lowScore}, target={requiredWinScore}, regulationTie={regulationTieScore}, overtimeHalf={overtimeHalfRounds}");
        }
        else if (highScore >= requiredWinScore && highScore > lowScore)
        {
            isMatchEnd = true;
            detectionReason = $"target score reached ({highScore}-{lowScore}, target={requiredWinScore})";
        }
        else if (winLimit > 0 && highScore >= winLimit && highScore > lowScore)
        {
            isMatchEnd = true;
            detectionReason = $"winlimit reached ({highScore}-{lowScore}, mp_winlimit={winLimit})";
        }

        return new MatchState(
            score.CtScore,
            score.TScore,
            highScore,
            lowScore,
            requiredWinScore,
            maxRounds,
            regulationTieScore,
            overtimeHalfRounds,
            played,
            totalRounds,
            winLimit,
            matchCanClinch,
            overtimeEnabled,
            overtimeMaxRounds,
            winner,
            reason,
            message,
            isMatchEnd,
            isTieBoundary,
            detectionReason);
    }

    private static int GetRequiredWinScore(int maxRounds, int overtimeMaxRounds, int ctScore, int tScore)
    {
        var lowScore = Math.Min(ctScore, tScore);
        var regulationTieScore = Math.Max(1, maxRounds / 2);
        var overtimeHalfRounds = Math.Max(1, overtimeMaxRounds / 2);

        if (lowScore < regulationTieScore)
        {
            return regulationTieScore + 1;
        }

        var overtimeIndex = ((lowScore - regulationTieScore) / overtimeHalfRounds) + 1;
        return regulationTieScore + overtimeIndex * overtimeHalfRounds + 1;
    }

    private static bool IsTieBoundary(int maxRounds, int overtimeMaxRounds, int ctScore, int tScore)
    {
        if (ctScore != tScore)
        {
            return false;
        }

        var tieScore = ctScore;
        var regulationTieScore = Math.Max(1, maxRounds / 2);
        var overtimeHalfRounds = Math.Max(1, overtimeMaxRounds / 2);

        if (tieScore < regulationTieScore)
        {
            return false;
        }

        return (tieScore - regulationTieScore) % overtimeHalfRounds == 0;
    }

    private static CCSGameRules? GetGameRules()
    {
        try
        {
            return Utilities
                .FindAllEntitiesByDesignerName<CCSGameRulesProxy>("cs_gamerules")
                .FirstOrDefault()?.GameRules;
        }
        catch
        {
            return null;
        }
    }

    private static TeamScore GetTeamScore()
    {
        try
        {
            var teams = Utilities
                .FindAllEntitiesByDesignerName<CCSTeam>("cs_team_manager")
                .Where(team => team.IsValid)
                .ToList();

            var ctScore = teams.FirstOrDefault(team => team.TeamNum == (byte)CsTeam.CounterTerrorist)?.Score ?? -1;
            var tScore = teams.FirstOrDefault(team => team.TeamNum == (byte)CsTeam.Terrorist)?.Score ?? -1;

            return new TeamScore(ctScore, tScore);
        }
        catch
        {
            return new TeamScore(-1, -1);
        }
    }

    private static T GetConVarValue<T>(string name, T fallback)
    {
        try
        {
            var variable = ConVar<T>.Find(name);
            return variable is null ? fallback : variable.Value;
        }
        catch
        {
            return fallback;
        }
    }

    private static string GetGameModeName()
    {
        var gameType = GetConVarValue("game_type", -1);
        var gameMode = GetConVarValue("game_mode", -1);
        if (gameType == 0 && gameMode == 0) return "casual";
        if (gameType == 0 && gameMode == 2) return "wingman";
        if (gameType == 0 && gameMode == 1) return "competitive";
        if (gameType == 0 && gameMode == 5) return "retakes";
        if (gameType == 0 && gameMode == 6) return "rush";
        if (gameType == 1 && gameMode == 0) return "armsrace";
        if (gameType == 1 && gameMode == 2) return "deathmatch";
        return $"game_type={gameType},game_mode={gameMode}";
    }

    private static string DescribeCaller(CCSPlayerController? player, CommandInfo command)
    {
        if (player is { IsValid: true })
        {
            return $"{player.PlayerName}#{player.UserId ?? player.Slot}";
        }

        return command.CallingContext.ToString();
    }

    private static int BoolToInt(bool value)
    {
        return value ? 1 : 0;
    }

    private static PluginConfig LoadPluginConfig()
    {
        var gameDirectory = Path.GetFullPath(Server.GameDirectory);
        var csgoDirectory = Path.GetFileName(gameDirectory).Equals("csgo", StringComparison.OrdinalIgnoreCase)
            ? gameDirectory
            : Path.Combine(gameDirectory, "csgo");
        var path = Path.GetFullPath(Path.Combine(csgoDirectory, DefaultConfigRelativePath.Replace('/', Path.DirectorySeparatorChar)));
        try
        {
            if (!File.Exists(path))
            {
                Log($"Config missing: {path}; fallback enabled={BoolToInt(DefaultEnabled)}");
                return new PluginConfig(DefaultEnabled, DefaultMaps);
            }

            var bytes = File.ReadAllBytes(path);
            var sha256 = Convert.ToHexString(SHA256.HashData(bytes));
            var parsed = ParsePluginConfig(bytes);
            if (!parsed.IsValid)
            {
                Log($"[MAP_ROTATION_CONFIG_INVALID] root={Path.GetFullPath(Server.GameDirectory)} path={path} sha256={sha256} reason={parsed.Reason}; fallback enabled={BoolToInt(DefaultEnabled)} source=fallback");
                return new PluginConfig(DefaultEnabled, DefaultMaps);
            }

            Log($"[MAP_ROTATION_CONFIG_READ] root={Path.GetFullPath(Server.GameDirectory)} path={path} sha256={sha256} enabled={BoolToInt(parsed.Config.Enabled)} maps={string.Join(",", parsed.Config.Maps.Select(map => map.Name))} source=config loadSemantics=next-plugin-load");
            return parsed.Config;
        }
        catch (Exception exception)
        {
            Log($"Config read failed: {path}; fallback enabled={BoolToInt(DefaultEnabled)}; error={exception.Message}");
            return new PluginConfig(DefaultEnabled, DefaultMaps);
        }
    }

    private static ConfigParseResult ParsePluginConfig(ReadOnlySpan<byte> bytes)
    {
        try
        {
            using var document = JsonDocument.Parse(new MemoryStream(bytes.ToArray(), writable: false));
            if (document.RootElement.ValueKind != JsonValueKind.Object)
            {
                return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "root-not-object");
            }
            if (!document.RootElement.TryGetProperty("enabled", out var enabled))
            {
                return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "enabled-missing");
            }
            if (enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "enabled-not-boolean");
            }
            var maps = DefaultMaps;
            if (document.RootElement.TryGetProperty("maps", out var configuredMaps))
            {
                if (configuredMaps.ValueKind != JsonValueKind.Array)
                {
                    return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "maps-not-array");
                }

                var selected = new List<RotationMap>();
                var legacyMaps = new List<RotationMap>();
                foreach (var mapElement in configuredMaps.EnumerateArray())
                {
                    if (mapElement.ValueKind != JsonValueKind.String)
                    {
                        return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "map-id-not-string");
                    }

                    var targetId = mapElement.GetString() ?? string.Empty;
                    var separator = targetId.IndexOf('|');
                    var mapName = separator >= 0 ? targetId[(separator + 1)..] : targetId;
                    var mode = separator >= 0 ? targetId[..separator] : null;
                    var map = AllMaps.FirstOrDefault(item => string.Equals(item.Name, mapName, StringComparison.OrdinalIgnoreCase));
                    if (map is null)
                    {
                        return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "map-id-invalid");
                    }

                    if (mode is null)
                    {
                        if (legacyMaps.Any(item => item.Name == map.Name)) return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "legacy-map-duplicate");
                        legacyMaps.Add(map);
                        continue;
                    }

                    if (!map.Modes.Contains(mode, StringComparer.Ordinal) || selected.Any(item => item.Name == map.Name && item.Modes[0] == mode))
                    {
                        return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "mode-map-invalid-or-duplicate");
                    }

                    selected.Add(new RotationMap(map.Name, map.ChineseName, [mode]));
                }

                foreach (var legacyMode in SupportedModes)
                    foreach (var map in legacyMaps.Where(map => map.Modes.Contains(legacyMode, StringComparer.Ordinal)))
                        selected.Add(new RotationMap(map.Name, map.ChineseName, [legacyMode]));

                if (selected.Count == 0)
                {
                    return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "maps-empty");
                }

                maps = selected.ToArray();
            }

            return new ConfigParseResult(true, new PluginConfig(enabled.GetBoolean(), maps, document.RootElement.TryGetProperty("strategy", out var strategy) && strategy.ValueKind == JsonValueKind.String && strategy.GetString() == "banpick"), "config");
        }
        catch (JsonException)
        {
            return new ConfigParseResult(false, new PluginConfig(DefaultEnabled, DefaultMaps), "invalid-json");
        }
    }

    private string FormatRotationList()
    {
        return string.Join(", ", _rotation.Select(FormatTarget));
    }

    private static void Log(string message)
    {
        Server.PrintToConsole($"{Prefix} {message}");
    }

    private sealed record RotationMap(string Name, string ChineseName, string[] Modes);
    private static (int GameType, int GameMode) GetModeValues(string mode) => mode switch
    {
        "casual" => (0, 0),
        "competitive" => (0, 1),
        "wingman" => (0, 2),
        "retakes" => (0, 5),
        "rush" => (0, 6),
        "armsrace" => (1, 0),
        "deathmatch" => (1, 2),
        _ => throw new InvalidOperationException($"Unsupported game mode: {mode}")
    };

    private static string NormalizeModeName(string mode) => mode.Trim().ToLowerInvariant() switch
    {
        "竞技" => "competitive", "休闲" => "casual", "搭档" => "wingman", "冲锋" or "冲锋模式" => "rush",
        "死亡竞赛" or "死亡竞赛模式" => "deathmatch", "军备竞赛" or "军备竞赛模式" => "armsrace", "回防" or "回防模式" => "retakes",
        var value => value
    };

    private static string ModeDisplayName(string mode) => mode switch
    {
        "competitive" => "竞技", "casual" => "休闲", "wingman" => "搭档", "rush" => "冲锋",
        "deathmatch" => "死亡竞赛", "armsrace" => "军备竞赛", "retakes" => "回防", _ => mode
    };

    private sealed record ScheduledMapChange(RotationMap Target, double? Deadline);

    private sealed record PluginConfig(bool Enabled, RotationMap[] Maps, bool BanPick = false);

    private sealed record ConfigParseResult(bool IsValid, PluginConfig Config, string Reason);

    private sealed record TeamScore(int CtScore, int TScore);

    private sealed record MatchState(
        int CtScore,
        int TScore,
        int HighScore,
        int LowScore,
        int RequiredWinScore,
        int MaxRounds,
        int RegulationTieScore,
        int OvertimeHalfRounds,
        int TotalRoundsPlayed,
        int TotalRounds,
        int WinLimit,
        bool MatchCanClinch,
        bool OvertimeEnabled,
        int OvertimeMaxRounds,
        int Winner,
        int Reason,
        string Message,
        bool IsMatchEnd,
        bool IsTieBoundary,
        string DetectionReason)
    {
        public override string ToString()
        {
            return $"current={Server.MapName}, score={CtScore}-{TScore}, highLow={HighScore}-{LowScore}, target={RequiredWinScore}, " +
                   $"maxRounds={MaxRounds}, regulationTie={RegulationTieScore}, overtimeHalf={OvertimeHalfRounds}, " +
                   $"played={TotalRoundsPlayed}, totalRounds={TotalRounds}, " +
                   $"mp_winlimit={WinLimit}, mp_match_can_clinch={BoolToInt(MatchCanClinch)}, overtime={BoolToInt(OvertimeEnabled)}, mp_overtime_maxrounds={OvertimeMaxRounds}, " +
                   $"winner={Winner}, reason={Reason}, message='{Message}', boundary={(IsTieBoundary ? "tie" : "none")}, " +
                   $"isMatchEnd={BoolToInt(IsMatchEnd)}, detection='{DetectionReason}'";
        }
    }
}
