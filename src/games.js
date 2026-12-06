// Decides which running program is "the game". Pure functions, no Electron: easy to test.
const norm = s => String(s || '').toLowerCase().trim().replace(/\.exe$/, '');

// Programs that open a window but are never games (even when full screen).
const NOT_GAMES = new Set(['explorer', 'chrome', 'msedge', 'firefox', 'brave', 'opera', 'opera_gx', 'vivaldi', 'iexplore', 'arc', 'code', 'devenv', 'discord', 'discordptb', 'spotify', 'slack', 'teams', 'ms-teams', 'zoom', 'skype',
  'obs64', 'obs32', 'obs', 'streamlabs obs', 'vlc', 'mpv', 'mpc-hc', 'mpc-hc64', 'mpc-be', 'mpc-be64', 'potplayermini', 'potplayermini64', 'wmplayer', 'applicationframehost', 'textinputhost', 'searchhost', 'searchapp',
  'startmenuexperiencehost', 'shellexperiencehost', 'systemsettings', 'lockapp', 'taskmgr', 'rewinder', 'electron', 'notepad', 'notepad++', 'windowsterminal', 'cmd', 'powershell', 'pwsh', 'conhost',
  'steam', 'steamwebhelper', 'epicgameslauncher', 'galaxyclient', 'battle.net', 'origin', 'eadesktop', 'ubisoftconnect', 'upc', 'riotclientservices', 'riotclientux', 'leagueclient', 'leagueclientux', 'whatsapp', 'telegram',
  'photoshop', 'premiere pro', 'afterfx', 'resolve', 'blender', 'wallpaper32', 'wallpaper64', 'ui32', 'winword', 'excel', 'powerpnt', 'outlook', 'onenote', 'mspaint', 'calculator', 'calculatorapp', 'snippingtool', 'screenclippinghost']);

const KNOWN = new Set(['cs2', 'csgo', 'valorant-win64-shipping', 'fortniteclient-win64-shipping', 'dota2', 'r5apex', 'apexlegends', 'overwatch', 'gta5', 'gtav', 'rdr2', 'eldenring', 'nightreign', 'rocketleague',
  'destiny2', 'cyberpunk2077', 'witcher3', 'vintagestory', 'outerwilds', 'robloxplayerbeta', 'hogwartslegacy', 'bg3', 'bg3_dx11', 'helldivers2', 'palworld-win64-shipping', 'terraria', 'stardew valley', 'stardewvalley',
  'factorio', 'hades', 'hades2', 'hollow_knight', 'hollowknight', 'league of legends', 'tslgame', 'pubg', 'eurotrucks2', 'amtrucks', 'rainbowsix', 'rainbowsix_vulkan', 'modernwarfare', 'cod', 'codmw', 'warzone',
  'battlefield2042', 'bf2042', 'bf1', 'fifa23', 'fc24', 'fc25', 'nba2k24', 'rustclient', 'rust', 'valheim', 'sekiro', 'darksouls3', 'darksoulsiii', 'subnautica', 'raft', 'lethal company', 'content warning', 'phasmophobia',
  'deadbydaylight-win64-shipping', 'tf2', 'hl2', 'left4dead2', 'portal2', 'garrysmod', 'gmod', 'oxygennotincluded', 'rimworld win64', 'celeste', 'cuphead', 'undertale', 'deltarune', 'spaceengineers', 'satisfactory', 'factorygame',
  'ready or not', 'readyornot-win64-shipping', 'minecraftlauncher_game', 'wow', 'wowclassic', 'diablo iv', 'diabloiv', 'ffxiv_dx11', 'gw2-64', 'osu!', 'ryujinx', 'yuzu', 'dolphin', 'retroarch']);

const HELPER = /crash|handler|launcher|setup|install|redist|helper|anticheat|easyanticheat|battleye|unins|updater|report|service|bootstrap/i;
const PATHS = [/\\steamapps\\common\\/i, /\\epic games\\(?!launcher)/i, /\\gog galaxy\\games\\/i, /\\gog games\\/i, /\\riot games\\(?!riot client)/i,
  /\\ubisoft game launcher\\games\\/i, /\\xboxgames\\/i, /\\ea games\\/i, /\\origin games\\/i, /\\itch\\apps\\/i];

function parseRect(r) {
  const m = String(r || '').split('|').map(Number);
  return m.length >= 5 && m.slice(0, 4).every(Number.isFinite) ? { l: m[0], t: m[1], r: m[2], b: m[3], full: m[4] === 1 } : null;
}

// scan = { fg: pid of the window in front, procs: [{pid,name,title,hwnd,path,rect}] }
function pickGame(scan, cfg) {
  const always = new Set((cfg.games || []).map(norm)), never = new Set((cfg.notGames || []).map(norm));
  let best = null;
  for (const p of scan.procs || []) {
    const n = norm(p.name);
    if (!n || never.has(n)) continue;
    const front = scan.fg && scan.fg === p.pid, rect = parseRect(p.rect), helper = HELPER.test(n);
    let score = 0, reason = '';
    if (always.has(n)) { score = 4; reason = 'on your list'; }
    else if (NOT_GAMES.has(n)) continue;
    else if (KNOWN.has(n) || (n === 'javaw' && /minecraft/i.test(p.title || ''))) { score = 3; reason = 'known game'; }
    else if (!helper && p.path && PATHS.some(rx => rx.test(p.path))) { score = 2; reason = 'installed in a game folder'; }
    else if (!helper && front && rect && rect.full) { score = 1; reason = 'full screen'; }
    if (!score) continue;
    const rank = score * 10 + (front ? 5 : 0);
    if (!best || rank > best.rank) best = { rank, pid: p.pid, name: n, title: p.title || '', hwnd: p.hwnd, rect, reason, front, path: p.path || '' };
  }
  return best;
}

// Programs worth recording as their own sound track (anything with a window except shell parts).
const NO_AUDIO = new Set(['explorer', 'applicationframehost', 'textinputhost', 'searchhost', 'searchapp', 'startmenuexperiencehost', 'shellexperiencehost', 'systemsettings', 'lockapp', 'taskmgr', 'rewinder', 'electron',
  'conhost', 'windowsterminal', 'cmd', 'powershell', 'pwsh', 'notepad', 'calculator', 'calculatorapp', 'snippingtool', 'screenclippinghost', 'msedgewebview2', 'widgets', 'dwm', 'ctfmon']);
const NICE = { chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', brave: 'Brave', opera: 'Opera', opera_gx: 'Opera GX', spotify: 'Spotify', discord: 'Discord', vlc: 'VLC', teams: 'Teams', 'ms-teams': 'Teams', zoom: 'Zoom',
  steam: 'Steam', slack: 'Slack', telegram: 'Telegram', whatsapp: 'WhatsApp', obs64: 'OBS', code: 'VS Code' };
const pretty = n => NICE[n] || n.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

module.exports = { norm, pickGame, parseRect, NO_AUDIO, pretty, NOT_GAMES, KNOWN };
