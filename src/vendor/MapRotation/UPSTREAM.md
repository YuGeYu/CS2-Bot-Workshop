# MapRotation upstream provenance

- Repository: https://github.com/YuGeYu/CS2-Bot-Improver
- Branch: `main`
- Fixed commit: `f1b0cc450ecb5d3479def51cb2c4f3e0e98f60bb`
- Source path: `addons/counterstrikesharp/plugins/MapRotation/MapRotation.cs`
- Upstream author/module: LBTV / MapRotation 1.0.0
- Upstream license: GPL-3.0 (repository README)

The source is reused from the fixed commit above. The project targets net10.0
and CounterStrikeSharp API 1.0.381 to match the runtime already used by this
application. The bundled template defaults to disabled. The application lets
players choose the value written during installation, then change the active
server session with `lbtv_map_rotation 0|1`.

Each ordered rotation entry is a mode/map pair. The supported modes are
Competitive, Casual, Wingman, Rush, Deathmatch, Arms Race, and Retakes. The
client catalog follows the selectable map cards supplied for this feature.
Rush is represented by the `rush_001` game map group entry because its screen
does not expose a set of independent map cards. On a transition, the plugin
sets `game_type` and `game_mode`, selects the Rush map group when needed, then
issues `changelevel` for the requested target.

Existing `maps` arrays containing only map identifiers remain readable. Each
legacy map expands to the supported mode/map pairs in mode order. Unsupported,
duplicate, or empty selections fall back to the built-in default and log a
configuration warning. Casual, Retakes, and Rush use their 15-round rules and
detect a win as soon as one team reaches 8 rounds. Rush also honors its map
script lowering `mp_maxrounds` when a castle win ends the match early. Wingman
uses its official 16-round rules and detects a win as soon as one team reaches
9 rounds; an 8-8 result ends at the round limit. Competitive retains score and
overtime boundary detection. Deathmatch and Arms Race use the match win panel
event and the engine `game_end` event because their completion is not
represented by round scores. Round-based modes also keep both match-level
events as final fallbacks.

The plugin is distributed as a separately managed payload:

- `addons/counterstrikesharp/plugins/MapRotation/MapRotation.dll`
- `addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json`
