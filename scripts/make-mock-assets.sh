#!/usr/bin/env bash
# Generates the placeholder media used by the mock provider (no real people).
set -euo pipefail
cd "$(dirname "$0")/.."
FF=${FFMPEG_PATH:-/usr/bin/ffmpeg}
F=assets/fonts/DejaVuSans.ttf
M=public/mock; X=tests/fixtures
mkdir -p $M $X
# Watermark PNG: rendered once, burned in at runtime with the overlay filter (every ffmpeg build has it).
$FF -hide_banner -loglevel error -y -f lavfi -i "color=c=black@0.0:s=360x72,format=rgba" -frames:v 1 \
  -vf "drawbox=x=0:y=0:w=iw:h=ih:color=black@0.38:t=fill,drawtext=fontfile=$F:text='AI preview':fontcolor=white@0.95:fontsize=44:x=(w-tw)/2:y=(h-th)/2" assets/watermark.png
txt() { echo "drawtext=fontfile=$F:text='$1':fontcolor=white:fontsize=$2:x=(w-tw)/2:y=$3"; }
img() { # out w h color1 color2 title sub
  $FF -hide_banner -loglevel error -y -f lavfi -i "gradients=s=$2x$3:c0=$4:c1=$5:duration=1:speed=0.00001" -frames:v 1 \
    -vf "$(txt "$6" h/16 h*0.42),$(txt "$7" h/30 h*0.52),$(txt 'PageantCoach mock provider' h/40 h*0.92)" -q:v 3 "$1"
}
img $M/face_lock.jpg 768 1024 0x6b4f8a 0x2a1b3d "FACE LOCK" "mock chest-up plate"
img $M/still-1.jpg 768 1024 0xb3123a 0x3d0614 "TRY-ON STILL" "mock gown A"
img $M/still-2.jpg 768 1024 0x1f4fa8 0x0b1a3d "TRY-ON STILL" "mock gown B"
img $M/still-3.jpg 768 1024 0x0f7a5a 0x06261c "TRY-ON STILL" "mock gown C"
img $M/character_sheet.jpg 1536 768 0x555555 0x333333 "CHARACTER SHEET" "front - rear - face (mock)"
img $M/venue_plate.jpg 1600 900 0x241433 0x0a0610 "DEFAULT VENUE PLATE" "state pageant stage - T-runway (mock)"
# 20 s runway video: dark theater, a gold figure that walks toward camera under a follow spot.
$FF -hide_banner -loglevel error -y -f lavfi -i "gradients=s=1280x720:c0=0x2a1840:c1=0x05030a:duration=20:speed=0.01:rate=24" \
  -f lavfi -i "color=c=0xd4af37:s=40x120:d=20:r=24" -f lavfi -i "color=c=white@0.10:s=360x720:d=20:r=24,format=rgba" \
  -filter_complex "[0:v]drawbox=x=0:y=ih*0.62:w=iw:h=ih*0.38:color=0x2b1d14@1:t=fill,drawbox=x=iw*0.42:y=ih*0.62:w=iw*0.16:h=ih*0.38:color=0x4a3424@1:t=fill,\
drawtext=fontfile=$F:text='MOCK RUNWAY VIDEO (placeholder)':fontcolor=white@0.85:fontsize=34:x=(w-tw)/2:y=40,\
drawtext=fontfile=$F:text='%{pts\\:hms}':fontcolor=white@0.6:fontsize=22:x=20:y=h-40[bg];\
[1:v]scale=w='40+t*5':h='120+t*15':eval=frame[fig];[bg][2:v]overlay=x=(W-w)/2:y=0[lit];\
[lit][fig]overlay=x='(W-w)/2':y='H*0.62-h+t*6':eval=frame:shortest=1" \
  -c:v libx264 -pix_fmt yuv420p -preset veryfast -crf 28 -t 20 $M/runway.mp4
# Crowd bed (shaped noise) and an emcee placeholder tone.
$FF -hide_banner -loglevel error -y -f lavfi -i "anoisesrc=color=pink:duration=20:amplitude=0.4" \
  -af "volume='0.4+0.35*sin(2*PI*t/5)':eval=frame,lowpass=f=4000" -c:a libmp3lame -b:a 96k $M/crowd.mp3
$FF -hide_banner -loglevel error -y -f lavfi -i "sine=frequency=220:duration=2.5" -af "volume=0.5" -c:a libmp3lame -b:a 96k $M/emcee.mp3
# Test fixtures for the verification flow (abstract placeholders, not real people).
for i in 1 2 3; do img $X/photo$i.jpg 600 800 0x8a6f5a 0x3d2a1e "TEST PHOTO $i" "placeholder, not a real person"; done
img $X/dress1.jpg 600 800 0xaa2244 0x330a14 "DRESS 1" "sequined gown with train"
img $X/dress2.jpg 600 800 0x2244aa 0x0a1433 "DRESS 2" "satin mermaid gown"
img $X/swimsuit.jpg 600 800 0x22aaaa 0x0a3333 "SWIMSUIT" "blocked for minors"
ls -la $M $X
