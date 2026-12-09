#!/usr/bin/env python3
"""Export advancement and FTB Quests progress from a NeoForge server's save files.

For servers without WebCraft (for example a Minecraft version WebCraft does not support yet), this
reads the server directory directly and writes a progress snapshot that the Capycraft API can serve
as leaderboards. It counts what WebCraft counts:

* advancements: completed advancements that have a display, are not hidden and are not recipes/
* quests: completed quests (from the player's FTB Teams team) in chapters that are not always invisible

The server directory is only read. Run it as a user that can read the server files, for example from a
systemd timer, and give the API's user read access to the output file only.

  export-ftb-progress.py --server-dir DIR --output FILE [--cache-dir DIR] [--group NAME]
"""
import argparse
import grp
import hashlib
import json
import os
import re
import sys
import tempfile
import time
import zipfile
from pathlib import Path

SNAPSHOT_VERSION = 1
PLAYER_NAME = re.compile(r'^[A-Za-z0-9_]{1,16}$')
UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
ADVANCEMENT_FILE = re.compile(r'^data/([a-z0-9_.-]+)/advancements?/([a-z0-9_./-]+)\.json$')
# FTB Teams ranks that make a player a member of a party (allies and invites are not members).
MEMBER_RANKS = {'owner', 'officer', 'member'}


class Json5Error(ValueError):
    pass


def loads_json5(text: str):
    """Parse the JSON5 subset FTB mods write: bare keys, trailing commas, comments, numeric suffixes."""
    out = []
    i, n = 0, len(text)
    bare = re.compile(r'[A-Za-z_$][A-Za-z0-9_$]*')
    number = re.compile(r'[-+]?(?:0x[0-9A-Fa-f]+|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)[bBsSlLfFdD]?')
    while i < n:
        c = text[i]
        if c in ' \t\r\n':
            i += 1
        elif text.startswith('//', i):
            end = text.find('\n', i)
            i = n if end < 0 else end
        elif text.startswith('/*', i):
            end = text.find('*/', i + 2)
            if end < 0:
                raise Json5Error('unterminated comment')
            i = end + 2
        elif c in '"\'':
            j, buf = i + 1, []
            while j < n and text[j] != c:
                if text[j] == '\\':
                    buf.append(text[j:j + 2])
                    j += 2
                else:
                    buf.append('\\"' if text[j] == '"' else text[j])
                    j += 1
            if j >= n:
                raise Json5Error('unterminated string')
            out.append('"' + ''.join(buf).replace("\\'", "'") + '"')
            i = j + 1
        elif c in '{}[]:':
            out.append(c)
            i += 1
        elif c == ',':
            # Drop trailing commas.
            k = i + 1
            while k < n and text[k] in ' \t\r\n':
                k += 1
            if k < n and text[k] not in '}]':
                out.append(',')
            i += 1
        else:
            m = number.match(text, i)
            if m:
                token = m.group(0).lstrip('+')
                if token.lower().lstrip('-').startswith('0x'):
                    token = str(int(token, 16))
                else:
                    token = token.rstrip('bBsSlLfFdD')
                out.append(token)
                i = m.end()
                continue
            m = bare.match(text, i)
            if not m:
                raise Json5Error(f'unexpected character {c!r} at {i}')
            word = m.group(0)
            k = m.end()
            while k < n and text[k] in ' \t\r\n':
                k += 1
            if k < n and text[k] == ':':
                out.append(json.dumps(word))
            elif word in ('true', 'false', 'null'):
                out.append(word)
            elif word in ('Infinity', 'NaN'):
                out.append('null')
            else:
                raise Json5Error(f'unexpected word {word!r}')
            i = m.end()
    return json.loads(''.join(out))


def read_json5(path: Path):
    return loads_json5(path.read_text(encoding='utf-8'))


def neoforge_version(server: Path):
    run = server / 'run.sh'
    if run.is_file():
        m = re.search(r'libraries/net/neoforged/neoforge/([^/\s]+)/unix_args\.txt', run.read_text(errors='replace'))
        if m:
            return m.group(1)
    return None


def definition_sources(server: Path):
    """Data sources in the order the game applies them; later ones override earlier ones."""
    sources = []
    version = neoforge_version(server)
    libraries = server / 'libraries' / 'net' / 'neoforged'
    if version:
        sources += [libraries / 'minecraft-server-patched' / version / f'minecraft-server-patched-{version}.jar',
                    libraries / 'neoforge' / version / f'neoforge-{version}-universal.jar']
    else:
        raise SystemExit('Cannot find the NeoForge version in run.sh.')
    sources += sorted((server / 'mods').glob('*.jar'))
    for packs in (server / 'datapacks', server / 'world' / 'datapacks'):
        if packs.is_dir():
            sources += sorted(p for p in packs.iterdir() if p.is_dir() or p.suffix == '.zip')
    if (server / 'kubejs' / 'data').is_dir():
        sources.append(server / 'kubejs')
    return [s for s in sources if s.exists()]


def visible_advancements(server: Path, cache_dir: Path | None):
    sources = definition_sources(server)
    fingerprint = hashlib.sha256()
    for source in sources:
        if source.is_file():
            st = source.stat()
            fingerprint.update(f'{source}\0{st.st_size}\0{st.st_mtime_ns}\n'.encode())
        else:
            for f in sorted(source.rglob('*.json')):
                st = f.stat()
                fingerprint.update(f'{f}\0{st.st_size}\0{st.st_mtime_ns}\n'.encode())
    key = fingerprint.hexdigest()
    cache_file = cache_dir / 'advancements.json' if cache_dir else None
    if cache_file and cache_file.is_file():
        try:
            cached = json.loads(cache_file.read_text())
            if cached.get('key') == key:
                return set(cached['visible'])
        except (OSError, ValueError, KeyError):
            pass

    definitions: dict[str, bool] = {}

    def consider(name: str, read):
        m = ADVANCEMENT_FILE.match(name)
        if not m:
            return
        namespace, path = m.groups()
        try:
            data = json.loads(read())
        except (ValueError, UnicodeDecodeError, OSError):
            return
        if not isinstance(data, dict):
            return
        display = data.get('display')
        definitions[f'{namespace}:{path}'] = (not path.startswith('recipes/') and isinstance(display, dict)
                                              and not display.get('hidden', False))

    for source in sources:
        if source.is_file():
            try:
                with zipfile.ZipFile(source) as archive:
                    for info in archive.infolist():
                        if info.filename.startswith('data/') and info.filename.endswith('.json'):
                            consider(info.filename, lambda info=info: archive.read(info).decode('utf-8-sig'))
            except (zipfile.BadZipFile, OSError):
                continue
        else:
            for f in sorted((source / 'data').rglob('*.json')):
                consider(f.relative_to(source).as_posix(), lambda f=f: f.read_text(encoding='utf-8-sig'))
    visible = sorted(k for k, v in definitions.items() if v)
    if cache_file:
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(json.dumps({'key': key, 'visible': visible}))
    return set(visible)


def player_names(server: Path):
    names: dict[str, str] = {}
    cache = server / 'usercache.json'
    if cache.is_file():
        for entry in json.loads(cache.read_text(encoding='utf-8')):
            if isinstance(entry, dict) and isinstance(entry.get('uuid'), str) and isinstance(entry.get('name'), str):
                names[entry['uuid'].lower()] = entry['name']
    teams = server / 'world' / 'ftbteams' / 'player'
    if teams.is_dir():
        for f in teams.glob('*.json5'):
            data = read_json5(f)
            if isinstance(data, dict) and isinstance(data.get('player_name'), str):
                names[f.stem.lower()] = data['player_name']
    return {uuid: name for uuid, name in names.items() if UUID.match(uuid) and PLAYER_NAME.match(name)}


def quest_ids(server: Path):
    chapters = server / 'config' / 'ftbquests' / 'quests' / 'chapters'
    ids: set[str] = set()
    if not chapters.is_dir():
        return ids
    for f in sorted(chapters.glob('*.json5')) + sorted(chapters.glob('*.snbt')):
        chapter = read_json5(f)
        if not isinstance(chapter, dict) or chapter.get('always_invisible') is True:
            continue
        for quest in chapter.get('quests') or []:
            if isinstance(quest, dict) and isinstance(quest.get('id'), str) and re.fullmatch(r'[0-9A-Fa-f]{1,16}', quest['id']):
                ids.add(quest['id'].upper().zfill(16))
    return ids


def quest_team_of(server: Path):
    """Player UUID -> team UUID whose quest progress they share (their party, else their own team)."""
    teams: dict[str, str] = {}
    parties = server / 'world' / 'ftbteams' / 'party'
    if parties.is_dir():
        for f in sorted(parties.glob('*.json5')):
            data = read_json5(f)
            if not isinstance(data, dict) or not isinstance(data.get('ranks'), dict):
                continue
            for player, rank in data['ranks'].items():
                if rank in MEMBER_RANKS:
                    teams[player.lower()] = f.stem.lower()
    return teams


def completed_quests(server: Path, team: str, quests: set[str]):
    progress = server / 'world' / 'ftbquests' / f'{team}.json5'
    if not progress.is_file():
        return []
    data = read_json5(progress)
    completed = data.get('completed') if isinstance(data, dict) else None
    if not isinstance(completed, dict):
        return []
    done = set()
    for key in completed:
        try:
            done.add(f'{int(key) & 0xFFFFFFFFFFFFFFFF:016X}')
        except ValueError:
            continue
    return sorted(done & quests)


def export(server: Path, cache_dir: Path | None):
    visible = visible_advancements(server, cache_dir)
    names = player_names(server)
    quests = quest_ids(server)
    teams = quest_team_of(server)
    players = []
    for f in sorted((server / 'world' / 'players' / 'advancements').glob('*.json')):
        uuid = f.stem.lower()
        name = names.get(uuid)
        if not name:
            continue
        data = json.loads(f.read_text(encoding='utf-8'))
        achievements = sorted(k for k, v in data.items() if k in visible and isinstance(v, dict) and v.get('done') is True)
        players.append({'uuid': uuid, 'name': name, 'achievements': achievements,
                        'quests': completed_quests(server, teams.get(uuid, uuid), quests)})
    return {'version': SNAPSHOT_VERSION, 'generatedAt': int(time.time() * 1000),
            'totals': {'achievements': len(visible), 'quests': len(quests)}, 'players': players}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--server-dir', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--cache-dir', type=Path)
    parser.add_argument('--group', help='group that may read the output file')
    args = parser.parse_args()
    try:
        snapshot = export(args.server_dir, args.cache_dir)
    except (OSError, ValueError) as error:
        # A file can be mid-save; keep the previous snapshot and try again next run.
        print(f'export failed, previous snapshot kept: {error}', file=sys.stderr)
        return 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=args.output.parent, prefix='.progress-')
    try:
        with os.fdopen(fd, 'w') as out:
            json.dump(snapshot, out, separators=(',', ':'))
        os.chmod(temp, 0o640)
        if args.group:
            os.chown(temp, -1, grp.getgrnam(args.group).gr_gid)
        os.replace(temp, args.output)
    except BaseException:
        os.unlink(temp)
        raise
    print(f"exported {len(snapshot['players'])} players to {args.output}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
