#!/bin/bash
# Collects the CC0 sounds the game uses. usage: audio.sh <game-sound-effects/public/sounds> <asset-library/Sounds> <out>
G=$1; M=$2; O=$3; mkdir -p $O; cp1(){ [ -f "$1" ] && ffmpeg -nostdin -v error -y -t 40 -i "$1" -ac ${3:-1} -ar 44100 -b:a ${4:-64k} "$O/$2.mp3" || echo "missing $1"; }
for s in carpet concrete grass wood; do for i in 0 1 2 3; do cp1 $G/impact-sounds/footstep_${s}_00$i.mp3 step_${s}_$i & done; wait; done
while read -r n f ch br; do [ -z "$n" ] && continue; case $f in /*) cp1 "$M$f" $n $ch $br;; *) cp1 "$G/$f" $n $ch $br;; esac & while [ $(jobs -rp | wc -l) -ge 4 ]; do wait -n; done; done <<'L'
door_open rpg-audio/doorOpen_1.mp3
door_close rpg-audio/doorClose_2.mp3
door_metal /Effects/Doors/Door-Metal-Slam.ogg
door_creak /Effects/Doors/Door-Creak-Short.ogg
latch rpg-audio/metalLatch.mp3
metalclick rpg-audio/metalClick.mp3
chain opengameart/chain-1.mp3
chain2 opengameart/chain-3.mp3
cloth1 rpg-audio/cloth1.mp3
cloth2 rpg-audio/cloth3.mp3
page rpg-audio/bookFlip2.mp3
place rpg-audio/bookPlace1.mp3
pickup rpg-audio/handleSmallLeather.mp3
camera opengameart/camera-1.mp3
breath opengameart/breath-1.mp3
breath2 opengameart/breath-2.mp3
gasp freesound/gasp-1.mp3
drink opengameart/drink-1.mp3
drip /Effects/Interior/Drip-Single.ogg
breaker /Effects/Interior/Switch-Breaker-Heavy.ogg
lightswitch /Effects/Interior/Switch-Breaker-Household.ogg
tubeflick /Effects/Interior/Light-Tube-Flicker-On.ogg
thud /Effects/Impacts/Thud-Heavy-Dirt.ogg
woodcrack /Effects/Impacts/Wood-Crack.ogg
glassbreak /Effects/Impacts/Glass-Break-Bottle.ogg
metalhit /Effects/Impacts/Metal-Hit.ogg
thunder /Effects/Weather/Thunder-Distant-Rumble.ogg
thunder2 /Effects/Weather/Thunder-Mid-Crack-Rumble.ogg
boom /Effects/Moments/Boom-Low-Distant.ogg
riser /Effects/Moments/Riser-Cymbal-Swell.ogg
whoosh /Effects/Moments/Whoosh-Stick.ogg
trainpass /Effects/Train/Train-Pass-By-Close.ogg
trainhorn /Effects/Train/Train-Horn-Locomotive.ogg
bed_room /Soundscape/Bed/Bed-Room-Tone.ogg 1 48k
bed_buzz /Soundscape/Bed/Bed-Room-Tone-Electrical-Buzz.ogg 1 48k
bed_drone /Soundscape/Bed/Bed-Drone-Deep-Loop.ogg 1 48k
bed_crickets /Soundscape/Bed/Bed-Crickets-Night.ogg 1 48k
bed_traffic /Soundscape/Bed/Bed-Distant-Traffic.ogg 1 48k
bed_wind /Soundscape/Bed/Bed-Wind.ogg 1 48k
bed_train /Soundscape/Mid/Mid-Train-Rumble-Loop.ogg 1 48k
rain_out /Soundscape/Mid/Mid-Rain-Steady-Close.ogg 1 56k
rain_in /Soundscape/Mid/Mid-Rain-Indoor-Cabin-Roof.ogg 1 48k
vent /Soundscape/Mid/Mid-Ventilation-Hum.ogg 1 48k
tube /Soundscape/Details/Detail-Tube-Buzz.ogg 1 48k
clock /Soundscape/Details/Detail-Clock-Ticking.ogg 1 48k
neon /Soundscape/Details/Detail-Neon-Hum.ogg 1 48k
click interface-sounds/click_002.mp3
hover interface-sounds/tick_001.mp3
back interface-sounds/back_001.mp3
confirm interface-sounds/confirmation_001.mp3
deny interface-sounds/error_004.mp3
open interface-sounds/open_002.mp3
note interface-sounds/select_006.mp3
phone opengameart/phone_ring-1.mp3
heartbeat opengameart/heartbeat-1.mp3
siren opengameart/siren-1.mp3
typing opengameart/typing-1.mp3
paper opengameart/paper-1.mp3
unlock opengameart/unlock-1.mp3
car_start opengameart/car_start-1.mp3
doorbell opengameart/doorbell-1.mp3
helicopter opengameart/helicopter-1.mp3
dog opengameart/dog-1.mp3
knock opengameart/hammer-1.mp3
crowd opengameart/crowd-1.mp3
water opengameart/water_flow-1.mp3
horn opengameart/car_horn-1.mp3
birds /Soundscape/Bed/Bed-Forest-Birds-Wind.ogg 1 48k
metallight impact-sounds/impactMetal_light_001.mp3
woodhit impact-sounds/impactWood_medium_001.mp3
dishes opengameart/dishes-1.mp3
fridge freesound/fridge-1.mp3
L
wait; ls $O | wc -l; du -sh $O
