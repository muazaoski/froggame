#!/bin/bash
# Builds Unfrog's city sound set into public/soundfx/city.
set -e
L="/c/Users/USER/Downloads/ANIME WEBSITE"
D="$1"           # downloaded CC0 clips
OUT="$2"         # output folder
mkdir -p "$OUT"
lib() { find "$L" -type f -name "$1.*" | head -1; }
# one-shot: name, source file, max seconds, extra filters
shot() {
  local name="$1" src="$2" max="$3" extra="$4"
  ffmpeg -v error -y -i "$src" -t "$max" -af "aformat=channel_layouts=mono,silenceremove=start_periods=1:start_threshold=-50dB${extra:+,$extra},loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=out:st=$(awk "BEGIN{print $max-0.08}"):d=0.08" -ar 44100 -c:a libmp3lame -b:a 96k "$OUT/$name.mp3"
}
# seamless loop: bake an equal-power crossfade of the tail into the head
loopbed() {
  local name="$1" src="$2" x="$3" extra="$4"
  local dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$src")
  local cut=$(awk "BEGIN{print $dur-$x}")
  ffmpeg -v error -y -i "$src" -filter_complex "[0]aformat=channel_layouts=stereo,aresample=44100${extra:+,$extra},asplit=2[a][b];[a]atrim=0:$cut,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=$x:curve=qsin[body];[b]atrim=$cut:$dur,asetpts=PTS-STARTPTS,afade=t=out:st=0:d=$x:curve=qsin[tail];[body][tail]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-20:TP=-2:LRA=11[o]" -map "[o]" -ar 44100 -c:a libmp3lame -b:a 96k "$OUT/$name.mp3"
}
# ambience beds (CC0, OpenGameArt)
loopbed rain_light "$D/rain/3.mp3" 2
loopbed rain_heavy "$D/rain/2.mp3" 2
loopbed birds "$D/birds.ogg" 2.5
loopbed crickets "$D/crickets.mp3" 1.5
# deliveries
shot doorbell   "$(lib 'Door Chime')" 2.5
shot order_up   "$(lib 'Bell Ding')" 1.8
shot cash       "$(lib 'Cash Register')" 0.8
shot coins      "$(lib 'Change Falling')" 1.35
shot fail       "$(lib 'Wrong')" 0.5
# phone
shot notify      "$(lib 'メッセージ表示音1')" 0.9
shot phone_open  "$(lib 'メニューを開く1')" 0.6
shot phone_close "$(lib 'キャンセル1')" 0.5
shot tap         "$(lib '決定ボタンを押す1')" 0.35
# food bag
shot grab      "$(lib 'POP')" 0.35
shot bag_drop  "$(lib 'Bag Change')" 0.48
shot bag_zip   "$(lib 'Moving Bag Change')" 1.0
shot squish    "$(lib 'Rubber Crunchy Short')" 0.55
# streets
shot car_stop  "$(lib 'Car Stop')" 1.3
shot car_by    "$(lib 'Fly By Car')" 1.6
shot far_honk  "$(lib 'Honk')" 1.0 "lowpass=f=1600"
shot far_horn  "$(lib 'Horn')" 1.6 "lowpass=f=1400"
shot car_hit   "$(lib 'Crush Stomp')" 0.9
shot crash     "$(lib 'Bonk')" 0.9
shot splash_step "$(lib 'Hand Splash Two')" 0.5 "highpass=f=300"
# police / cell
shot cuffs     "$(lib 'Reload')" 0.7
shot cell_door "$(lib 'Giant Metal Door Open')" 1.15
shot shutter   "$(lib 'Shutter')" 0.6
shot drip      "$(lib 'Water Droplet')" 0.6
shot knock     "$(lib 'Kncking Wood Door')" 1.0
shot gunshot   "$(lib 'Gunshot')" 0.9
shot gun_cock  "$(lib 'Reload Two')" 0.6
shot sizzle    "$(lib 'Fire Two')" 3.3 "lowpass=f=6500"
# interiors
shot garage_door "$(lib 'Open Squeaky')" 0.7
shot shop_door   "$(lib 'Sliding Door Two')" 1.3
shot shop_chime  "$(lib 'Door Chime Two')" 1.8
shot rustle      "$(lib 'Cape Flutter')" 0.8
# thunder: a deep boom over a long rumble (near) / the rumble alone, muffled (far)
ffmpeg -v error -y -i "$(lib 'Deep Boom')" -i "$(lib 'Earth Tremor')" -filter_complex "[0]aformat=channel_layouts=mono,aresample=44100[a];[1]aformat=channel_layouts=mono,aresample=44100,adelay=60[b];[a][b]amix=inputs=2:duration=longest:normalize=0,lowpass=f=1100,loudnorm=I=-14:TP=-1:LRA=15,afade=t=out:st=3.4:d=0.5[o]" -map "[o]" -t 3.9 -c:a libmp3lame -b:a 96k "$OUT/thunder_near.mp3"
ffmpeg -v error -y -i "$(lib 'Earth Tremor')" -af "aformat=channel_layouts=mono,aresample=44100,lowpass=f=320,afade=t=in:st=0:d=0.5,loudnorm=I=-16:TP=-1:LRA=15,afade=t=out:st=3.4:d=0.5" -t 3.9 -c:a libmp3lame -b:a 96k "$OUT/thunder_far.mp3"
ls -la "$OUT" | awk '{s+=$5} END{print "total bytes", s}'
# cemetery scares
shot heartbeat  "$(lib 'Heart Beat')" 1.3 "lowpass=f=900"
shot stinger    "$(lib 'Fear Six')" 2.4
shot gate_creak "$(lib 'Giant Door Squeak')" 1.7
loopbed eerie "$(lib 'Hallucinate')" 3 "lowpass=f=3200"
