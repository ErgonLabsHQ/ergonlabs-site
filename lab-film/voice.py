"""Draft narration for a lab film.

Reads the piece's timeline (src/lab/<scene>/film.json, looked up in pieces.json), makes one clip per line, measures
each clip and writes the narration track plus the line start times the capture script needs.

The voice is the film's "voice" field. A name like en-US-AndrewNeural is Edge TTS (online). A Kokoro name
(bm_george, am_michael, ...) is spoken locally: set KOKORO_PY to a Python that has kokoro installed, and "speed"
in the film sets its pace (default 1.0). LAB_VOICE overrides the film's voice for one run.
A voice starting with "takes" (e.g. "takes: ElevenLabs Anass") uses finished recordings: take00.mp3, take01.mp3, ...
in the work folder, one per line, with "tempo" as an optional pitch-preserving speed-up.

    python lab-film/voice.py <slug> <work_dir>        (slug = the page under /lab, e.g. context-window)

Edge TTS is a draft voice only. Replace narration.wav with a recorded or licensed voice before posting, and
keep timings.json in step with it (same format: {"starts": [...], "duration": seconds}).
"""
import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
SCENES = json.loads((Path(__file__).resolve().parent / 'pieces.json').read_text(encoding='utf-8'))
FILM: dict = {}
LEAD = 0.6  # silence before the first line, unless the film sets "lead" (a cold-open film uses about 0.05)


def duration(path: Path) -> float:
    out = subprocess.run(
        ['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    return float(out.strip())


def speak_local(voice: str, work: Path) -> None:
    """Every line through Kokoro in one process: writes k00.wav, k01.wav, ... into the work folder."""
    py = os.environ.get('KOKORO_PY')
    if not py:
        sys.exit('set KOKORO_PY to a Python with kokoro installed, or use an Edge voice name')
    code = """
import json, sys, numpy as np, soundfile as sf
from kokoro import KPipeline
voice, speed, src, out = sys.argv[1], float(sys.argv[2]), sys.argv[3], sys.argv[4]
pipe = KPipeline(lang_code='b' if voice.startswith('b') else 'a', repo_id='hexgrad/Kokoro-82M')
for i, t in enumerate(json.load(open(src, encoding='utf-8'))):
    a = np.concatenate([x.numpy() if hasattr(x, 'numpy') else x for _, _, x in pipe(t, voice=voice, speed=speed)])
    a = a.astype(np.float32)
    sf.write(f'{out}/k{i:02d}.wav', a / max(float(abs(a).max()), 1e-6) * 0.89, 24000)
"""
    src = work / 'say.json'
    src.write_text(json.dumps([l.get('speak', l['say']) for l in FILM['lines']]), encoding='utf-8')
    subprocess.run([py, '-c', code, voice, str(FILM.get('speed', 1.0)), str(src), str(work)], check=True)


async def main(slug: str, work: Path) -> None:
    if slug not in SCENES:
        sys.exit(f'unknown lab piece "{slug}". Known: {", ".join(SCENES)}')
    FILM.update(json.loads((ROOT / 'src/lab' / SCENES[slug] / 'film.json').read_text(encoding='utf-8')))
    work.mkdir(parents=True, exist_ok=True)
    clips = []
    voice = os.environ.get('LAB_VOICE') or FILM['voice']
    takes = voice.startswith('takes')
    kokoro = not takes and not voice.startswith('en-')
    if kokoro:
        speak_local(voice, work)
    tempo = f",atempo={FILM['tempo']}" if takes and FILM.get('tempo') else ''
    for i, line in enumerate(FILM['lines']):
        mp3 = work / (f'take{i:02d}.mp3' if takes else f'k{i:02d}.wav' if kokoro else f'line{i:02d}.mp3')
        if takes and not mp3.exists():
            sys.exit(f'missing {mp3}: one recorded take per line goes in the work folder')
        if not kokoro and not takes:
            await edge_tts.Communicate(line['say'], voice, rate=FILM.get('rate', '+0%')).save(str(mp3))
        wav = work / f'line{i:02d}.wav'
        # trim the silence Edge leaves at both ends so the gaps are ours
        subprocess.run(
            ['ffmpeg', '-y', '-v', 'error', '-i', str(mp3), '-af',
             'silenceremove=start_periods=1:start_threshold=-45dB,areverse,'
             'silenceremove=start_periods=1:start_threshold=-45dB,areverse' + tempo,
             '-ar', '48000', '-ac', '1', str(wav)],
            check=True,
        )
        clips.append(wav)

    starts, t = [], FILM.get('lead', LEAD)
    for wav in clips:
        starts.append(round(t, 3))
        t += duration(wav) + FILM['gap']
    total = round(t - FILM['gap'] + FILM['tail'], 3)

    inputs, parts = [], []
    for i, (wav, s) in enumerate(zip(clips, starts)):
        inputs += ['-i', str(wav)]
        parts.append(f'[{i}:a]adelay={int(s * 1000)}:all=1[a{i}]')
    mix = ''.join(f'[a{i}]' for i in range(len(clips)))
    graph = ';'.join(parts) + f';{mix}amix=inputs={len(clips)}:normalize=0,apad=whole_dur={total},loudnorm=I=-16:TP=-1.5:LRA=11[out]'
    subprocess.run(
        ['ffmpeg', '-y', '-v', 'error', *inputs, '-filter_complex', graph, '-map', '[out]', '-t', str(total),
         '-ar', '48000', str(work / 'narration.wav')],
        check=True,
    )
    (work / 'timings.json').write_text(json.dumps({'starts': starts, 'duration': total}, indent=1), encoding='utf-8')
    print(f'{len(clips)} lines, {total:.1f} s -> {work / "narration.wav"}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage: python lab-film/voice.py <slug> <work_dir>')
    asyncio.run(main(sys.argv[1], Path(sys.argv[2])))
