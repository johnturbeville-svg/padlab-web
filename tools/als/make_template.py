"""Build packages/engine/src/alsTemplate.ts from a set saved by Ableton Live 11.1.

Usage: python3 -I tools/als/make_template.py <saved.als> packages/engine/src/alsTemplate.ts

The source used is test/test.als from pyableton 0.0.15 (MIT licence, saved by Live 11.1.5). Everything that is
the song is removed (tracks, clips, notes, instruments, grooves); what is kept is Live's own structure, so the
exported set has every element Live expects. Placeholders (__NAME__ …) are filled by writeAbleton; ids Live
needs unique across the set are written as "@" and numbered on export.
"""
import base64, gzip, json, sys, xml.etree.ElementTree as ET

GLOBAL_ID_TAGS = ('AutomationTarget', 'ModulationTarget', 'Pointee')


def clear(el, placeholder=None):
    if el is not None:
        for c in list(el):
            el.remove(c)
        el.text = placeholder


def setv(root, path, value):
    el = root.find(path)
    if el is None:
        raise SystemExit(f'missing {path}')
    el.set('Value', value)


def renumber(el):
    for e in el.iter():
        if 'Id' in e.attrib and (
            e.tag in GLOBAL_ID_TAGS or e.tag.endswith('ModulationTarget') or e.tag.startswith('ControllerTargets.')
        ):
            e.set('Id', '@')


def text(el):
    return ET.tostring(el, encoding='unicode')


def main(src, out):
    raw = gzip.open(src).read()
    root = ET.fromstring(raw)
    ls = root.find('LiveSet')
    tracks = ls.find('Tracks')
    midi = tracks.find('MidiTrack')
    returns = tracks.findall('ReturnTrack')
    if midi is None or len(returns) != 2:
        raise SystemExit('expected MIDI tracks and two return tracks')

    # -- one MIDI clip, emptied
    clip = midi.find('DeviceChain/MainSequencer/ClipTimeable/ArrangerAutomation/Events/MidiClip')
    clip.set('Id', '__CID__')
    clip.set('Time', '__TIME__')
    for p, v in [
        ('CurrentStart', '__TIME__'), ('CurrentEnd', '__END__'),
        ('Loop/LoopStart', '0'), ('Loop/LoopEnd', '__LEN__'), ('Loop/StartRelative', '__REL__'),
        ('Loop/LoopOn', 'true'), ('Loop/OutMarker', '__LEN__'),
        ('Loop/HiddenLoopStart', '0'), ('Loop/HiddenLoopEnd', '__LEN__'),
        ('Name', '__NAME__'),
        ('TimeSignature/TimeSignatures/RemoteableTimeSignature/Numerator', '__NUM__'),
        ('TimeSignature/TimeSignatures/RemoteableTimeSignature/Denominator', '__DEN__'),
        ('ScrollerTimePreserver/LeftTime', '0'), ('ScrollerTimePreserver/RightTime', '__LEN__'),
        ('TimeSelection/AnchorTime', '0'), ('TimeSelection/OtherTime', '0'),
        ('Notes/NoteIdGenerator/NextId', '__NEXTNOTE__'),
        ('Disabled', 'false'), ('GrooveSettings/GrooveId', '-1'),
    ]:
        setv(clip, p, v)
    clear(clip.find('Envelopes/Envelopes'))
    clear(clip.find('Notes/KeyTracks'), '__KEYTRACKS__')
    clear(clip.find('Notes/PerNoteEventStore/EventLists'))
    clip_xml = text(clip)

    # -- one MIDI track, emptied: no instrument, no clips, no automation
    midi.set('Id', '__TID__')
    clear(midi.find('DeviceChain/DeviceChain/Devices'))
    for ev in midi.iter('Events'):
        clear(ev)
    clear(midi.find('DeviceChain/MainSequencer/ClipTimeable/ArrangerAutomation/Events'), '__CLIPS__')
    for slot in midi.find('DeviceChain/MainSequencer/ClipSlotList'):
        clear(slot.find('ClipSlot/Value'))
    for env in midi.iter('Envelopes'):
        clear(env)
    clear(midi.find('TakeLanes/TakeLanes'))
    for p in ('DeviceChain/AutomationLanes/AutomationLanes/AutomationLane/SelectedDevice',
              'DeviceChain/AutomationLanes/AutomationLanes/AutomationLane/SelectedEnvelope'):
        setv(midi, p, '0')
    for p, v in [
        ('Name/EffectiveName', '__NAME__'), ('Name/UserName', '__NAME__'),
        ('Name/MemorizedFirstClipName', ''),
        ('IsContentSelectedInDocument', 'false'), ('Freeze', 'false'),
        ('DeviceChain/Mixer/Volume/Manual', '__VOL__'), ('DeviceChain/Mixer/Pan/Manual', '__PAN__'),
        ('DeviceChain/Mixer/Speaker/Manual', '__ON__'),
    ]:
        setv(midi, p, v)
    sends = midi.findall('DeviceChain/Mixer/Sends/TrackSendHolder/Send/Manual')
    sends[0].set('Value', '__SENDA__')
    sends[1].set('Value', '__SENDB__')
    renumber(midi)
    track_xml = text(midi)

    # -- the set: Live's returns (Reverb, Delay), master, cue, scenes; no song
    for t in tracks.findall('MidiTrack') + tracks.findall('AudioTrack') + tracks.findall('GroupTrack'):
        tracks.remove(t)
    for rt, name in zip(returns, ('A-Reverb', 'B-Delay')):
        setv(rt, 'Name/EffectiveName', name)
        setv(rt, 'Name/UserName', '')
        for env in rt.iter('Envelopes'):
            clear(env)
    master = ls.find('MasterTrack')
    for env in master.iter('Envelopes'):
        clear(env)
    clear(master.find('DeviceChain/DeviceChain/Devices'))
    setv(master, 'DeviceChain/Mixer/Tempo/Manual', '__BPM__')
    setv(master, 'DeviceChain/Mixer/TimeSignature/Manual', '__SIG__')
    next_id = int(ls.find('NextPointeeId').get('Value'))
    setv(ls, 'NextPointeeId', '__NEXTID__')
    setv(ls, 'HighlightedTrackIndex', '0')
    clear(ls.find('Locators/Locators'), '__LOCATORS__')
    clear(ls.find('GroovePool/Grooves'))
    clear(ls.find('DetailClipKeyMidis'))
    clear(ls.find('LinkedTrackGroups'))
    tracks.text = (tracks.text or '') + '__TRACKS__'
    set_xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + text(root)
    for k in ('__TRACKS__', '__LOCATORS__', '__BPM__', '__SIG__', '__NEXTID__'):
        if set_xml.count(k) != 1:
            raise SystemExit(f'{k} not placed once')
    if track_xml.count('__CLIPS__') != 1 or clip_xml.count('__KEYTRACKS__') != 1 or 'Track.1' in set_xml:
        raise SystemExit('unexpected set layout')

    blob = gzip.compress(json.dumps({'set': set_xml, 'track': track_xml, 'clip': clip_xml, 'next': next_id}).encode(), 9, mtime=0)
    b64 = base64.b64encode(blob).decode()
    lines = [b64[i:i + 100] for i in range(0, len(b64), 100)]
    with open(out, 'w') as f:
        f.write('// Generated by tools/als/make_template.py from a set saved by Ableton Live 11.1.5 (pyableton test\n')
        f.write('// fixture, MIT licence). Live structure only, no song. gzip + base64 of { set, track, clip, next }.\n')
        f.write('export const ALS_TEMPLATE =\n')
        f.write(' +\n'.join(f"  '{l}'" for l in lines) + ';\n')
    print(f'set {len(set_xml)} B, track {len(track_xml)} B, clip {len(clip_xml)} B -> {len(b64)} B base64')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
