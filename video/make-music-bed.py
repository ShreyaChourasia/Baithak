"""Build looped music beds from the 30 s catalog track (see CREDITS.md).
Usage: python3 make-music-bed.py <track.wav> <seconds> <out.wav>"""
import subprocess, sys

def bed(src: str, target: float, out: str, end: float = 22.5, x: float = 2.5) -> None:
    # the track's own intro, then its 2..end s body looped with equal-power crossfades
    body = end - 2; n = 1; length = end
    while length < target: length += body - x; n += 1
    parts = [f'[0:a]atrim=0:{end},asetpts=PTS-STARTPTS[s0]'] + \
            [f'[{i}:a]atrim=2:{end},asetpts=PTS-STARTPTS[s{i}]' for i in range(1, n)]
    chain = '[s0]'
    for i in range(1, n):
        parts.append(f'{chain}[s{i}]acrossfade=d={x}:c1=qsin:c2=qsin[c{i}]'); chain = f'[c{i}]'
    parts.append(f'{chain}atrim=0:{target},afade=t=in:d=0.8,afade=t=out:st={target-4}:d=4,'
                 f'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[out]')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *(['-i', src] * n), '-filter_complex', ';'.join(parts),
                    '-map', '[out]', '-ac', '2', out], check=True)

if __name__ == '__main__':
    bed(sys.argv[1], float(sys.argv[2]), sys.argv[3])
