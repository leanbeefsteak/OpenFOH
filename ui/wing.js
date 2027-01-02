// What differs on the Behringer WING, WING Compact and WING Rack. Sources and open questions: docs/desks/wing.md. Not yet tried on a real one.
import { level, lin, log, nn, pan, pick, range, toggle } from './specs.js';

/** Effects 1 to 16: code, name, and the controls in our own order. src/desk/wing.rs reads this same text, so a change here changes both.
 * "address=Name a:b unit" is even, "a~b" logarithmic, "a..b" whole numbers, "[x;y]" a list, and "level" the fader scale. "/n" gives the steps if they are few. */
const FX = `
EXT: External | lat=Latency 0..200 | trim=Trim -18:18 dB
HALL: Hall reverb | pdel=Pre delay 0..200 ms | size=Size 0..100 | dcy=Decay 0.2~5 s | mult=Bass multi 0.5~2 /50 | damp=Damping 1000~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | shp=Shape 0:50 /50 | sprd=Spread 0..50 /50 | diff=Diffusion 1..30 /29 | mspd=Mod speed 0..100
ROOM: Room reverb | pdel=Pre delay 0..200 ms | size=Size 4:76 m | dcy=Decay 0.3~25 s | mult=Bass multi 0.25~4 | damp=Damping 1000~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | shp=Shape 0:250 /50 | sprd=Spread 0..50 /50 | diff=Diffusion 0..100 | spin=Spin 0..100 | ecl=Echo left 0:1200 ms | ecr=Echo right 0:1200 ms | efl=Echo feed left -100:100 % | efr=Echo feed right -100:100 %
CHAMBER: Chamber reverb | pdel=Pre delay 0..200 ms | size=Size 4:76 m | dcy=Decay 0.3~25 s | mult=Bass multi 0.25~4 | damp=Damping 1000~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | shp=Shape 0:250 /50 | sprd=Spread 0..50 /50 | diff=Diffusion 0..100 | spin=Spin 0..100 | ecl=Echo left 0:300 ms | ecr=Echo right 0:300 ms | ell=Echo left level | elr=Echo right level
PLATE: Plate reverb | pdel=Pre delay 0..200 ms | size=Size 4:76 m | dcy=Decay 0.3~25 s | mult=Bass multi 0.25~4 | damp=Damping 1000~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | att=Attack 0:100 | sprd=Spread 0..50 /50 | diff=Diffusion 0..100 | spin=Spin 0..100 | ecl=Echo left 0:1200 ms | ecr=Echo right 0:1200 ms | efl=Echo feed left -100:100 % | efr=Echo feed right -100:100 %
CONCERT: Concert reverb | pdel=Pre delay 0..200 ms | size=Size 20:76 m | dcy=Decay 0.3~29 s /50 | mult=Bass multi 0.25~4 | damp=Damping 1000~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | shp=Shape 0:50 /50 | sprd=Spread 0..50 /50 | diff=Diffusion 1..16 /15 | depth=Depth 0..100 | rfl=Refl. left 0:1200 ms | rfr=Refl. right 0:1200 ms | rfll=Refl. left level | rflr=Refl. right level | spin=Spin 0..100 | crs=Chorus 1..100 /99
AMBI: Ambience | pdel=Pre delay 0..200 ms | size=Size 2:100 m /98 | dcy=Decay 0.2~7.3 s | tail=Tail gain 0..100 | damp=Damping 1000~20000 Hz /50 | diff=Diffusion 1..30 /29 | mod=Mod speed 1..100 /99 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50
V-ROOM: Vintage room | pdel=Pre delay 0..200 ms | size=Size 0..50 /50 | dcy=Decay 0.1~20 s | dens=Density 1:30 /29 | erlvl=Early level 0:100 % | lmult=Low multiplier 0.1~10 | hmult=High multiplier 0.1~10 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | frz=Freeze [on] | erl=Early delay left 0:200 ms | err=Early delay right 0:200 ms | add=Add [on] | lvl=Level -6..6 dB /12
V-REV: Vintage reverb | pdel=Pre delay 0..120 ms | dcy=Decay 0.4:4.5 s /82 | lmult=Low multiplier 0.5~2 /50 | hmult=High multiplier 0.25~0.67 /50 | mod=Mod speed 0..100 | lc=Low cut 20~400 Hz /50 | hc=High cut 5000~20000 Hz /30 | out=Output [FRONT;REAR] | trans=Transformer [on]
V-PLATE: Vintage plate | pdel=Pre delay 0..250 ms | dcy=Decay 1:6 s | lc=Low cut 20~400 Hz /50 | col=Colour -20:20 /41
GATED: Gated reverb | pdel=Pre delay 0..200 ms | att=Attack 4..30 /26 | dcy=Decay 0.14~1 s | dens=Density 0..100 | diff=Diffusion 0..100 | sprd=Spread 0..50 /50 | lc=Low cut 20~400 Hz /50 | hfs=High shelf freq 200~20000 Hz /50 | hsg=High shelf gain -30:0 dB /60
REVERSE: Reverse reverb | pdel=Pre delay 0..200 ms | rise=Rise 4..50 /46 | dcy=Decay 0.14~1 s | diff=Diffusion 0..30 /30 | sprd=Spread 0..100 | lc=Low cut 20~400 Hz /50 | hfs=High shelf freq 200~20000 Hz /50 | hsg=High shelf gain -30:0 dB /60
DEL/REV: Delay/reverb | time=Time 1:3000 ms | feed=Feedback 0:100 % | fhc=Feed high cut 200~20000 Hz /50 | dly=Delay 0:100 % | d2r=Delay to reverb 0:100 % | pdel=Pre delay 0..200 ms | size=Size 2..100 /98 | dcy=Decay 0.1~5 s /50 | damp=Damping 1000~20000 Hz /50 | rlc=Reverb low cut 20~400 Hz /50 | i2r=Input to reverb 0:100 %
SHIMMER: Shimmer reverb | pdel=Pre delay 0..250 ms | size=Size 2..50 /48 | dcy=Decay 1~20 s | lc=Low cut 25~250 Hz /50 | hc=High cut 500~7000 Hz /50 | damp=Damping 0:100 % | shim=Shimmer 0:100 % | shine=Shine 0:100 %
SPRING: Spring reverb | dcy=Decay 1.5~6 s | dens=Density 1:30 /29 | low=Bass 1:50 /49 | high=Treble 1:50 /49
DIMCRS: Dimensional chorus | sw1=Switch 1 [on] | sw2=Switch 2 [on] | sw3=Switch 3 [on] | sw4=Switch 4 [on] | in=Input [MONO;STEREO] | drysw=Dry [on]
CHORUS: Stereo chorus | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | wave=Waveform 0:100 | phase=Phase 0:100 | mix=Mix 0:100 % | dlyl=Delay left 5:50 ms | dlyr=Delay right 5:50 ms | depl=Depth left 0:100 % | depr=Depth right 0:100 % | sprd=Spread 0:100 % | spd=Speed 0.05~5 Hz
FLANGER: Stereo flanger | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | flc=Feed low cut 20~400 Hz /50 | fhc=Feed high cut 200~20000 Hz /50 | mix=Mix 0:100 % | dlyl=Delay left 0.5:20 ms | dlyr=Delay right 0.5:20 ms | depl=Depth left 0:100 % | depr=Depth right 0:100 % | phase=Phase 0:180 | spd=Speed 0.05~5 Hz | feed=Feedback -90:90 %
ST-DL: Stereo delay | time=Time 1:3000 ms | mode=Mode [ST;X;M] | fact=Factor [1/4;1/3;1/2;2/3;3/4;1;3/8;5/4;4/3;3/2;2] | pat=Pattern [1/2:1;2/3:1;3/4:1;7/8:1;1:1;1:9/8;1:5/4;1:4/3;1:3/2] | offset=Offset -50..50 ms | feed=Feedback 0:100 % | flc=Feed low cut 20~400 Hz /50 | fhc=Feed high cut 200~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50
TAP-DL: UltraTap delay | time=Time 1:2000 ms | rep=Repeats 1..16 /15 | slp=Slope -6:6 dB | fact=Factor [1/3;1/2;2/3;3/4;1;5/4;4/3;3/2;2] | pdel=Pre delay 0:500 ms | mode=Mode [MOVE;JUMP;FOCUS;SPREAD] | wid=Width -100:100 % | diff=Diffusion 0:100 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50
TAPE-DL: Tape delay | time=Time 60:650 ms | sust=Sustain 0:100 % | drv=Drive 0:100 % | wf=Flutter 0:100 %
OILCAN: Oil can delay | time=Time 0:10 | sust=Sustain 0:10 % | wb=Wobble 0:10 % | tone=Tone 0:10 %
BBD-DL: BBD delay | dly=Time 0:100 | feed=Feedback 0:100 %
PITCH: Stereo pitch | semi=Semitones -12..12 /24 | cent=Cents -50..50 | dly=Delay 0:500 ms | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | mix=Mix 0:100 %
D-PITCH: Dual pitch | semi1=Semitones 1 -12..12 /24 | cent1=Cents 1 -50..50 | dly1=Delay 1 0:500 ms | pan1=Pan 1 -100:100 % | lvl1=Pitch 1 level | semi2=Semitones 2 -12..12 /24 | cent2=Cents 2 -50..50 | dly2=Delay 2 0:500 ms | pan2=Pan 2 -100:100 % | lvl2=Pitch 2 level | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50
VSS3: VSS3 reverb | erpdly=Early pre delay 0:100 ms | ertype=Early type [ROYAL;THEATRE;CHURCH;GAS;CONCERT;ROYAL2;V1-NEAR;V2-HARD;V3-SPREAD;V4-BUILD;V5-RANDOM;SLAP;CAR;PHONEBTH;BATHROOM;CONFRM9;CONFRM30;GARAGE;SWIMSTDM;AIRPORT;STREET;ALLEY;PIAZA;FOREST] | ersize=Early size [SML;MED;LRG] | erpos=Early position [NEAR;DIST] | erbal=Early balance -100:100 | erlc=Early low cut 20~400 Hz /50 | ercol=Early colour -40:40 /80 | erlvl=Early level | rvtype=Reverb type [SMOOTH;NATURAL;ALIVE;FAST;X-WIDE;ALIVE2] | rvwide=Reverb width [NARROW;NORMAL;WIDE;X-WIDE] | rvpdly=Reverb pre delay 0:200 ms | dcy=Decay 0.1:20 s | diff=Diffusion -50:50 | rvbal=Reverb balance -100:100 | rvlvl=Reverb level | ldcy=Low decay 0.1:2.5 /24 | lmdcy=Low mid decay 0.1:2.5 /24 | hmdcy=High mid decay 0.1:2.5 /24 | hdcy=High decay 0.1:2.5 /24 | hsoft=High softness -50:50 | lxo=Low crossover 20~500 Hz | mxo=Mid crossover 200~2000 Hz /80 | hxo=High crossover 500~20000 Hz | lshv=Low shelf 20~200 Hz /80 | lsdmp=Low damping 0:-18 dB /36 | hcut=High cut 20~20000 Hz | mtype=Modulation type [A;B;C;D;E;F] | mrate=Modulation rate -100:100 | mwid=Modulation width 0:200
BPLATE: Blue plate | pdel=Pre delay 0..200 ms | size=Size 0..100 ms | dcy=Decay 0.2~5 s | mult=Bass multi 0.5~2 /50 | damp=Damping 1000~20000 Hz /50 | lc=Low cut 20~400 Hz /50 | hc=High cut 200~20000 Hz /50 | xover=Crossover 20~500 Hz /50 | mdep=Mod depth 1:50 /49 | msdp=Mod speed 0..100 | diff=Diffusion 1..30 /29
GEQ: Graphic EQ | type=Type [STD;TRU] | 20=20 -15:15 dB | 25=25 -15:15 dB | 31=31 -15:15 dB | 40=40 -15:15 dB | 50=50 -15:15 dB | 63=63 -15:15 dB | 80=80 -15:15 dB | 100=100 -15:15 dB | 125=125 -15:15 dB | 160=160 -15:15 dB | 200=200 -15:15 dB | 250=250 -15:15 dB | 315=315 -15:15 dB | 400=400 -15:15 dB | 500=500 -15:15 dB | 630=630 -15:15 dB | 800=800 -15:15 dB | 1k=1k -15:15 dB | 1k25=1k25 -15:15 dB | 1k6=1k6 -15:15 dB | 2k=2k -15:15 dB | 2k5=2k5 -15:15 dB | 3k15=3k15 -15:15 dB | 4k=4k -15:15 dB | 5k=5k -15:15 dB | 6k3=6k3 -15:15 dB | 8k=8k -15:15 dB | 10k=10k -15:15 dB | 12k5=12k5 -15:15 dB | 16k=16k -15:15 dB | 20k=20k -15:15 dB | TRIM=Trim -15:15 dB
PIA: PIA 560 graphic EQ | mix=Mix 0:125 % | gain=Gain -12:12 dB | 31=31 -12:12 dB | 63=63 -12:12 dB | 125=125 -12:12 dB | 250=250 -12:12 dB | 500=500 -12:12 dB | 1k=1k -12:12 dB | 2k=2k -12:12 dB | 4k=4k -12:12 dB | 8k=8k -12:12 dB | 16k=16k -12:12 dB
DOUBLE: Double vocal | mode=Mode [TIGHT;LOOSE;GROUP;DETUNE;THICK] | mix=Mix 0:100 % | sprd=Spread 0:100 %
PCORR: Pitch fix | spd=Speed 1:100 /99 | amnt=Amount 0:50 /50 | a4=Tuning A4 410:470 | _c=C [on] | _db=D♭ [on] | _d=D [on] | _eb=E♭ [on] | _e=E [on] | _f=F [on] | _gb=G♭ [on] | _g=G [on] | _ab=A♭ [on] | _a=A [on] | _bb=B♭ [on] | _b=B [on]
LIMITER: Precision limiter | gin=Input gain 0:18 dB /72 | gout=Output gain -18:0 dB /72 | sqz=Squeeze 0..100 | knee=Knee 0..10 /10 | again=Auto gain [on] | att=Attack 0.05:1 ms /94 | rel=Release 20~2000 ms
DE-S2: 2-band de-esser | lo=Low band 0:50 /50 | hi=High band 0:50 /50 | los=Low band S 0:50 /50 | his=High band S 0:50 /50 | gdr=Voice [FEMALE;MALE] | mode=Mode [STEREO;MID/SIDE]
ENHANCE: Ultra enhancer | stlv=Stereo level -100:100 % | lmf=Low mid spread -100:100 % | lmvl=Mono level -100:100 % | st=Stereo -100:100 % | m=Mono pan -100:100 % | bass=Bass gain 0:100 % | mid=Mid gain 0:100 % | high=High gain 0:100 % | solo=Solo [on] | bassf=Bass freq 1:50 /49 | midq=Mid Q 1:50 /49 | highf=High freq 1:50 /49
EXCITER: Exciter | tune=Tune 1000~10000 Hz /50 | peak=Peak 0:100 % | zfill=Zero fill 0:100 % | timbre=Timbre -50:50 | harm=Harmonics 0:100 % | mix=Mix 0:100 % | dry=Dry [on]
P-BASS: Psycho bass | int=Intensity -24:6 dB /60 | bass=Bass gain -60:0 dB | xf=Crossover 32~200 Hz | solo=Solo [on]
ROTARY: Rotary speaker | sw=Speed [STOP;SLOW;FAST] | lo=Low speed 0.1~3.999 Hz /50 | hi=High speed 4~10 Hz /50 | bal=Balance -100:100 | mix=Mix 0:100 % | dist=Distance 0:100 | dac=Drum acceleration 0:100 % | hac=Horn acceleration 0:100 %
PHASER: Phaser | spd=Speed 0.05~5 Hz | phase=Phase 0..180 | wave=Wave -50..50 | range=Range 2..98 % /96 | depth=Depth 0..100 % | emod=Envelope mod -100..100 % | att=Attack 10~1000 ms | hld=Hold 10~2000 ms | rel=Release 10~1000 ms | mix=Mix 0..100 % | stg=Stages 2..12 /10 | reso=Resonance 0..80 % /80
PANNER: Tremolo panner | att=Attack 10~1000 ms | hld=Hold 10~2000 ms | rel=Release 10~1000 ms | espd=Envelope speed 0..100 % | edep=Envelope depth 0..100 % | spd=Speed 0.05~5 Hz | phase=Phase 0..180 | wave=Wave -50..50 | depth=Depth 0..100 %
TAPE: Tape machine | drv=Drive -12:12 dB /96 | spd=Speed 7.5~30 /64 | low=Low bump [on] | hi=High shelf [on] | out=Output -12:12 dB /96
MOOD: Mood filter | fbase=Base 20~15000 Hz | filt=Type [LP;HP;BP;NOTCH] | slope=Slope [12;24] | reso=Resonance 0:10 | drv=Drive 0:10 | env=Env -100:100 % | att=Attack 10~250 ms | hld=Hold 1~500 ms | rel=Release 1~500 ms | mix=Mix 0:100 % | lfo=LFO 0:100 % | spd=Speed 0.05~20 Hz | phase=Phase 0..180 | wave=LFO wave [TRI;SIN;SAW+;SAW-;RMP;SQU;RND]
SUB: Sub octaver | rng=Range [LOW;MID;HIGH] | oct1=Octave −1 0:100 % | oct2=Octave −2 0:100 %
RACKAMP: Rack amp | pre=Preamp 0:10 | buzz=Buzz 0:10 | punch=Punch 0:10 | crunch=Crunch 0:10 | drive=Drive 0:10 | out=Output 0:10 | leq=Low EQ 0:10 | heq=High EQ 0:10 | cab=Cabinet [on]
UKROCK: UK rock amp | gain=Gain 0:10 | bass=Bass 0:10 | mid=Middle 0:10 | treb=Treble 0:10 | pres=Presence 0:10 | mstr=Master 0:10 | out=Output 0:10 | sag=Sag 0:10 | cab=Cabinet [on]
ANGEL: Angel amp | gain=Gain 0:10 | bass=Bass 0:10 | mid=Middle 0:10 | treb=Treble 0:10 | pres=Presence 0:10 | mstr=Master 0:10 | out=Output 0:10 | sag=Sag 0:10 | cab=Cabinet [on] | midb=Mid boost [on] | bri=Bright [on] | bt=Bottom [on]
JAZZC: Jazz clean amp | vol=Volume 0:10 | bass=Bass 0:10 | mid=Middle 0:10 | treb=Treble 0:10 | out=Output 0:10 | bri=Bright [on] | cab=Cabinet [on]
DELUXE: Deluxe amp | vol=Volume 1:10 /90 | bass=Bass 1:10 /90 | treb=Treble 1:10 /90 | out=Output 1:10 /90 | sag=Sag 1:10 /90 | cab=Cabinet [on]
BODY: Bodyrez | body=Body 0:100
SOUL: Soul analogue EQ | mix=Mix 0:125 % | lf=Low freq 0:10 | lg=Low gain -5:5 | lmf=Low mid freq 0:10 | lmf3=Low mid /3 [on] | lmq=Low mid Q 0:10 | lmg=Low mid gain -5:5 | hmf=High mid freq 0:10 | hmf3=High mid x3 [on] | hmq=High mid Q 0:10 | hmg=High mid gain -5:5 | hf=High freq 0:10 | hg=High gain -5:5
E88: Even 88 EQ | mix=Mix 0:125 % | lf=Low freq 0:10 | lg=Low gain -5:5 | lq=Low Q [LOW;HIGH] | lt=Low type [BELL;SHELV] | lmf=Low mid freq 0:10 | lmg=Low mid gain -5:5 | lmq=Low mid Q 0:10 | hmf=High mid freq 0:10 | hmg=High mid gain -5:5 | hmq=High mid Q 0:10 | hf=High freq 0:10 | hg=High gain -5:5 | hq=High Q [LOW;HIGH] | ht=High type [BELL;SHELV]
E84: Even 84 EQ | mix=Mix 0:125 % | g=Gain -20:20 dB /80 | lf=Low freq [OFF;35;60;110;220] | lg=Low gain -5:5 | mf=Mid freq [OFF;350;700;1k6;3k2;4k8;7k2] | mg=Mid gain -5:5 | mq=Mid Q [LOW;HIGH] | hf=High freq [10k;12k;16k;OFF] | hg=High gain -5:5
F110: Fortissimo 110 EQ | mix=Mix 0:125 % | peq=Mid bands [on] | lmf=Low mid freq 0:10 | lmg=Low mid gain -5:5 | lmq=Low mid Q 0:10 | lmf3=Low mid /3 [on] | hmf=High mid freq 0:10 | hmg=High mid gain -5:5 | hmq=High mid Q 0:10 | hmf3=High mid x3 [on] | shv=Shelves [on] | lf=Low freq [33;56;95;160;270;460] | lg=Low gain -5:5 | hf=High freq [3k3;4k7;6k8;10k;15k;18k] | hg=High gain -5:5 | g=Gain -18:18 /72
PULSAR: Pulsar EQ | mix=Mix 0:125 % | eq1=EQ1 [on] | 1lb=EQ1 low boost 0:10 | 1latt=EQ1 low cut 0:10 | 1lf=EQ1 low freq [20;30;60;100] | 1hw=EQ1 high width 0:10 | 1hb=EQ1 high boost 0:10 | 1hf=EQ1 high freq [3k;4k;5k;8k;10k;12k;16k] | 1hatt=EQ1 high cut 0:10 | 1hattf=EQ1 high cut freq [5k;10k;20k] | eq5=EQ5 [on] | 5lb=EQ5 low mid boost 0:10 | 5lf=EQ5 low mid freq [200;300;500;700;1k] | 5md=EQ5 mid dip 0:10 | 5mf=EQ5 mid freq [200;300;500;700;1k;1k5;2k;3k;4k;5k;7k] | 5hb=EQ5 high mid boost 0:10 | 5hf=EQ5 high mid freq [1k5;2k;3k;4k;5k]
MACH4: Mach EQ4 | mix=Mix 0:125 % | sub=Sub -5:5 | 40=40 -5:5 | 160=160 -5:5 | 650=650 -5:5 | 2k5=2k5 -5:5 | air=Air 0:10 | airm=Air frequency [OFF;2k5;5k;10k;20k;40k] | again=Auto gain [on]
C5-CMB: Combinator | thr=Threshold -40:0 dB | gain=Gain -10:10 dB | ratio=Ratio [1.1;1.2;1.3;1.5;1.7;2.0;2.5;3.0;3.5;4.0;5.0;7.0;10.0;100.0] | slope=Slope [24;48] | att=Attack 0:20 /20 | rel=Release 20~3000 ms | arel=Auto release [on] | sbc=SBC speed 1:10 /9 | sbcon=SBC [on] | thr_1=Band 1 threshold -10:10 dB | thr_2=Band 2 threshold -10:10 dB | thr_3=Band 3 threshold -10:10 dB | thr_4=Band 4 threshold -10:10 dB | thr_5=Band 5 threshold -10:10 dB | gain_1=Band 1 gain -10:10 dB | gain_2=Band 2 gain -10:10 dB | gain_3=Band 3 gain -10:10 dB | gain_4=Band 4 gain -10:10 dB | gain_5=Band 5 gain -10:10 dB | byp_1=Band 1 bypass [on] | byp_2=Band 2 bypass [on] | byp_3=Band 3 bypass [on] | byp_4=Band 4 bypass [on] | byp_5=Band 5 bypass [on] | width_1=Band 1 crossover -50:50 | width_2=Band 2 crossover -50:50 | width_3=Band 3 crossover -50:50 | width_4=Band 4 crossover -50:50 | width_5=Band 5 crossover -50:50 | mix=Mix 0:100
SUB-M: Sub monster | mix=Mix 0:100 % | freq=Freq 45:67.5 Hz | bd1=Band 1 0:100 % | bd2=Band 2 0:100 % | bd3=Band 3 0:100 % | bd4=Band 4 0:100 % | bd5=Band 5 0:100 %
V-IMG: Velvet imager | wid=Width -1:1 | st=Stereo 0:100 % | gain=Gain -6:6 dB /48 | mode=Mode [K;VELVET] | deep=Deep [on]
SPKMAN: Speaker manager | hpf=High pass 20~20000 Hz | hptype=High pass type [FLAT;BW6;BW12;BS12;LR12;BW18;BW24;BS24;LR24;BW48;LR48] | lpf=Low pass 20~20000 Hz | lptype=Low pass type [FLAT;BW6;BW12;BS12;LR12;BW18;BW24;BS24;LR24;BW48;LR48] | tiltf=Tilt frequency 100~10000 Hz | tiltg=Tilt gain -6:6 dB | phase=Phase 0:180 /36 | invert=Invert [on] | dist=Distance 0:5 m | pos=Position -5:5 m | dyneq=Dynamic EQ [on] | dynthr=Threshold -60:0 dB | deqratio=Ratio [1.20;1.30;1.50;2.00;3.00;5.00;10.00] | deqatt=Attack 0:200 ms | deqrel=Release 20~4000 ms | deqfilt=Filter [OFF;BP;LP6;LP12;HP6;HP12] | deqg=Gain -15:15 dB | deqf=Frequency 20~20000 Hz | deqq=Q 0.44~10 | deqmode=Mode [low;high] | lim=Limiter [on] | limthr=Limiter threshold -24:0 dB | limrms=Limiter RMS [on] | limrel=Limiter release 50~2000 ms
DEQ3: Triple dynamic EQ | 1-thr=Band 1 threshold -60:0 dB | 1-ratio=Band 1 ratio [1.20;1.30;1.50;2.00;3.00;5.00;10.00] | 1-att=Band 1 attack 0:200 ms | 1-rel=Band 1 release 20~4000 ms | 1-filt=Band 1 filter [OFF;BP;LP6;LP12;HP6;HP12] | 1-g=Band 1 gain -15:15 dB | 1-f=Band 1 frequency 20~20000 Hz | 1-q=Band 1 Q 0.44~10 | 1-mode=Band 1 mode [low;high] | 2-thr=Band 2 threshold -60:0 dB | 2-ratio=Band 2 ratio [1.20;1.30;1.50;2.00;3.00;5.00;10.00] | 2-att=Band 2 attack 0:200 ms | 2-rel=Band 2 release 20~4000 ms | 2-filt=Band 2 filter [OFF;BP;LP6;LP12;HP6;HP12] | 2-g=Band 2 gain -15:15 dB | 2-f=Band 2 frequency 20~20000 Hz | 2-q=Band 2 Q 0.44~10 | 2-mode=Band 2 mode [low;high] | 3-thr=Band 3 threshold -60:0 dB | 3-ratio=Band 3 ratio [1.20;1.30;1.50;2.00;3.00;5.00;10.00] | 3-att=Band 3 attack 0:200 ms | 3-rel=Band 3 release 20~4000 ms | 3-filt=Band 3 filter [OFF;BP;LP6;LP12;HP6;HP12] | 3-g=Band 3 gain -15:15 dB | 3-f=Band 3 frequency 20~20000 Hz | 3-q=Band 3 Q 0.44~10 | 3-mode=Band 3 mode [low;high]
*EVEN*: Even channel strip | g_thr=Gate threshold -40:0 dB /80 | g_hyst=Gate hysteresis 0:25 dB /50 | g_range=Gate range 0:60 dB /60 | g_rel=Gate release 100~3000 ms | g_fast=Gate fast [on] | g_m40=Gate −40 dB [on] | g_on=Gate [on] | eq_on=EQ [on] | lf=Low freq 0:10 | lg=Low gain -5:5 | lq=Low Q [LOW;HIGH] | lt=Low type [BELL;SHELV] | lmf=Low mid freq 0:10 | lmg=Low mid gain -5:5 | lmq=Low mid Q 0:10 | hmf=High mid freq 0:10 | hmg=High mid gain -5:5 | hmq=High mid Q 0:10 | hf=High freq 0:10 | hg=High gain -5:5 | hq=High Q [LOW;HIGH] | ht=High type [BELL;SHELV] | mix=Mix 0:125 % | d_lon=Comp limiter [on] | d_lthr=Comp limiter threshold -12:0 dB /24 | d_lrec=Comp limiter recovery [50;100;200;800;A1;A2] | d_lfast=Comp limiter fast [on] | d_con=Comp [on] | d_cthr=Comp threshold -35:-5 dB /60 | d_ratio=Comp ratio [1.5;2.0;3.0;4.0;6.0] | d_crec=Comp recovery [100;400;800;1500;A1;A2] | d_cfast=Comp fast [on] | d_gain=Comp gain -6:12 dB /6
*SOUL*: Soul channel strip | g_thr=Gate threshold -40:0 dB /80 | g_range=Gate range 0:40 dB /40 | g_hld=Gate hold 10~4000 ms | g_rel=Gate release 100~4000 ms | g_fast=Gate fast [on] | g_mode=Gate mode [GATE;EXP] | g_on=Gate [on] | eq_on=EQ [on] | lf=Low freq 0:10 | lg=Low gain -5:5 | lmf=Low mid freq 0:10 | lmf3=Low mid /3 [on] | lmq=Low mid Q 0:10 | lmg=Low mid gain -5:5 | hmf=High mid freq 0:10 | hmf3=High mid x3 [on] | hmq=High mid Q 0:10 | hmg=High mid gain -5:5 | hf=High freq 0:10 | hg=High gain -5:5 | mix=Mix 0:125 % | d_on=Comp [on] | d_thr=Comp threshold -30:18 dB /96 | d_ratio=Comp ratio [1.3;1.4;1.6;1.8;2.0;2.5;2.8;3.3;4.0;5.0;6.0;7.0;9.0;12;20;50;100] | d_fast=Comp fast [on] | d_rel=Comp release 100~4000 ms /64 | d_peak=Comp peak [on]
*VINTAGE*: Vintage channel strip | d_in=Comp input -48:0 dB /96 | d_out=Comp output -48:0 dB /96 | d_att=Comp attack 1:7 /60 | d_rel=Comp release 1:7 /60 | d_ratio=Comp ratio [4;8;12;20;ALL] | d_on=Comp [on] | eq1=EQ1 [on] | 1lb=EQ1 low boost 0:10 | 1latt=EQ1 low cut 0:10 | 1lf=EQ1 low freq [20;30;60;100] | 1hw=EQ1 high width 0:10 | 1hb=EQ1 high boost 0:10 | 1hf=EQ1 high freq [3k;4k;5k;8k;10k;12k;16k] | 1hatt=EQ1 high cut 0:10 | 1hattf=EQ1 high cut freq [5k;10k;20k] | eq5=EQ5 [on] | 5lb=EQ5 low mid boost 0:10 | 5lf=EQ5 low mid freq [200;300;500;700;1k] | 5md=EQ5 mid dip 0:10 | 5mf=EQ5 mid freq [200;300;500;700;1k;1k5;2k;3k;4k;5k;7k] | 5hb=EQ5 high mid boost 0:10 | 5hf=EQ5 high mid freq [1k5;2k;3k;4k;5k] | l_ingain=Limiter input 0:100 | l_peak=Limiter peak 0:100 | l_mode=Limiter mode [COMP;LIM] | l_on=Limiter [on]
*BUS*: Bus strip | w_drv=Warmth drive 10:125 % | w_hrm=Warmth harmonics -100:100 | w_col=Warmth colour -1:1 /40 | w_trim=Warmth trim -18:6 dB /48 | w_mix=Warmth mix 0:100 % | w_on=Warmth [on] | eq_on=EQ [on] | g=Gain -20:20 dB /80 | lf=Low freq [OFF;35;60;110;220] | lg=Low gain -5:5 | mf=Mid freq [OFF;350;700;1k6;3k2;4k8;7k2] | mg=Mid gain -5:5 | mq=Mid Q [LOW;HIGH] | hf=High freq [10k;12k;16k;OFF] | hg=High gain -5:5 | mix=Mix 0:125 % | d_thr=Comp threshold -40:0 dB /80 | d_ratio=Comp ratio [1.5;2.0;3.0;4.0;5.0;10] | d_att=Comp attack [0.1;0.3;1.0;3.0;10.0;30.0] | d_rel=Comp release [0.1;0.2;0.4;0.8;1.6;AUTO] | d_gain=Comp gain -6:12 dB /36 | d_on=Comp [on]
*MASTER*: Master strip | t_drv=Tape drive -5:25 dB /60 | t_spd=Tape speed 7.5~30 /64 | t_low=Tape low bump [on] | t_hi=Tape high shelf [on] | t_on=Tape [on] | sub=Sub -5:5 | 40=40 -5:5 | 160=160 -5:5 | 650=650 -5:5 | 2k5=2k5 -5:5 | air=Air 0:10 | airm=Air frequency [OFF;2k5;5k;10k;20k;40k] | eq_on=EQ [on] | e_stlvl=Enhancer stereo level -100:100 % | e_lmf=Enhancer low mid spread -100:100 % | e_mlvl=Enhancer mono level -100:100 % | e_st=Enhancer stereo pan -100:100 % | e_m=Enhancer mono pan -100:100 % | e_bass=Enhancer bass 0:100 % | e_mid=Enhancer mid 0:100 % | e_high=Enhancer high 0:100 % | e_bassf=Enhancer bass freq 1:50 /49 | e_midq=Enhancer mid Q 1:50 /49 | e_highf=Enhancer high freq 1:50 /49 | e_on=Enhancer [on] | l_gin=Limiter input 0:18 dB /72 | l_gout=Limiter output -18:0 dB /72 | l_sqz=Limiter squeeze 0..100 | l_knee=Limiter knee 0..10 /10 | l_again=Limiter auto gain [on] | l_att=Limiter attack 0.05:1 ms /95 | l_rel=Limiter release 20~2000 ms | l_on=Limiter [on]
`;
/** The same for the other gates and compressors, in the desk's order after its own two. The other EQs have the controls of the effects with those codes.
 * The document gives both models with "CMB" two settings called "peak", so those are left out. */
const PLUGINS = `
gate/E88: Even 88 | thr=Threshold -40:0 dB /80 | hyst=Hysteresis 0:25 dB /50 | range=Range 0:60 dB /60 | rel=Release 100~3000 ms | fast=Fast [on] | m40=Threshold −40 dB [on]
gate/9000G: Soul 9000 G | thr=Threshold -40:0 dB /80 | range=Range 0:40 dB /40 | hld=Hold 10~4000 ms | rel=Release 100~4000 ms | fast=Fast [on] | mode=Mode [GATE;EXP]
gate/D241: DrawMore 241 | thr=Threshold -80:0 dB | slow=Slow [on]
gate/DS902: BDX 902 de-esser | f=Frequency 800~8000 Hz | range=Range 3:12 dB /24 | mode=Mode [FULL;HF]
gate/WAVE: Wave designer | att=Attack -15:15 dB /60 | sust=Sustain -24:24 dB /96 | g=Gain -18:9 dB /54
gate/DEQ: Dynamic EQ | thr=Threshold -60:0 dB | ratio=Ratio [1.2;1.3;1.5;2.0;3.0;5.0;10.0] | att=Attack 0:200 ms | rel=Release 20~4000 ms | filt=Filter [OFF;BP;LP6;LP12;HP6;HP12] | g=Gain -15:15 dB | f=Frequency 20~20000 Hz | q=Q 0.442~10 | mode=Mode [low;high]
gate/WARM: Warmth | drv=Drive 10:100 % /90 | hrm=Harmonics -100:100 | col=Colour -1:1 /40 | trim=Trim -18:6 dB /48 | mix=Mix 0:100 %
gate/76LA: 76 limiter | in=Input -48:0 dB /96 | out=Output -48:0 dB /96 | att=Attack 1:7 /60 | rel=Release 1:7 /60 | ratio=Ratio [4;8;12;20;ALL]
gate/LA: LA leveler | ingain=Gain 0:100 | peak=Peak reduction 0:100 | mode=Mode [comp;lim]
gate/RIDE: Auto rider | thr=Threshold -54:18 dB /72 | tgt=Target -48:0 dB /96 | spd=Speed 1..50 /49 | ratio=Ratio [2.0;4.0;8.0;20.0;100.0] | hld=Hold 0.1~10 s /64 | range=Range 1:15 dB /28
gate/PSE: Source extractor | thr=Threshold -36:12 dB /96 | depth=Depth 0:20 dB /40 | fast=Fast [on] | peak=Peak [on]
gate/CMB: PSE / LA combo | thr=Threshold -36:12 dB /96 | depth=Depth 0:20 dB /40 | fast=Fast [on] | ingain=Leveler gain 0:100 | mode=Leveler mode [comp;lim]
dyn/B160: BDX 160 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold 0.01~5 /64 | ratio=Ratio [1.1;1.2;1.3;1.5;1.7;2.0;2.5;3.0;3.5;4.0;5.0;6.0;8.0;10;20;50]
dyn/B560: BDX 560 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -40:20 dB | ratio=Ratio [1.1;1.2;1.5;2.0;3.0;4.0;5.0;7.0;10;50;999;-5.0;-3.0;-2.0;-1.0] | auto=Auto time [on]
dyn/D241: DrawMore 241 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -60:0 dB | ratio=Ratio [1.1;1.2;1.3;1.5;1.7;2.0;3.0;3.5;4.0;5.0;6.0;8.0;10;20;50;100] | att=Attack 0.5:100 ms /64 | rel=Release 50~5000 ms | lim=Limiter threshold -20:0 dB /40 | lrel=Limiter release 50~5000 ms | auto=Auto time [on]
dyn/ECL33: ECL 33 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | lon=Limiter [on] | lthr=Limiter threshold -12:0 dB /24 | lrec=Limiter recovery [50;100;200;800;A1;A2] | lfast=Limiter fast [on] | con=Compressor part [on] | cthr=Compressor threshold -35:-5 dB /60 | ratio=Ratio [1.5;2.0;3.0;4.0;6.0] | crec=Compressor recovery [100;400;800;1500;A1;A2] | cfast=Compressor fast [on]
dyn/9000C: Soul 9000 C | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -48:0 dB /96 | ratio=Ratio [1.3;1.43;1.57;1.8;2.0;2.8;3.3;4.0;5.0;6.0;7.0;9.0;12.0;20.0;50.0;100.0] | fast=Fast attack [on] | rel=Release 100~4000 ms /64 | peak=Peak [on]
dyn/SBUS: Soul G bus | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -48:0 dB /80 | ratio=Ratio [1.5;2.0;3.0;4.0;5.0;10.0] | att=Attack ms [0.1;0.3;1.0;3.0;10.0;30.0] | rel=Release s [0.1;0.2;0.4;0.8;1.6;AUTO]
dyn/RED3: Red 3 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -48:0 dB /96 | ratio=Ratio [1.1;1.2;1.3;1.5;2.0;2.5;3.0;3.5;4.0;5.0;6.0;8.0;10] | att=Attack 1:50 ms /64 | rel=Release 100~4000 ms /64 | auto=Auto time [on]
dyn/76LA: 76 limiter | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | in=Input -48:0 dB /96 | out=Output -48:0 dB /96 | att=Attack 1:7 /60 | rel=Release 1:7 /60 | ratio=Ratio [4;8;12;20;ALL]
dyn/LA: LA leveler | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | ingain=Gain 0:100 | peak=Peak reduction 0:100 | mode=Mode [comp;lim]
dyn/F670: F670 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | in=Input -20:0 dB /80 | thr=Threshold 0:10 /40 | time=Time 1..6 /5 | bias=Bias 0:1
dyn/BLISS: Bliss | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -50:0 dB | ratio=Ratio [1.2;1.3;1.6;2.0;3.0;-1.0;-2.0;-3.0;-4.0] | att=Attack 0.4:150 ms /64 | rel=Release 5~1200 ms /64 | afast=Auto fast [on] | alog=Anti-log [on] | glon=Reduction limit [on] | glim=Reduction limit at -21:0 /42
dyn/NSTR: No Stressor | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | in=Input 0:10 | ou=Output 0:10 | att=Attack 0:10 | rel=Release 0:10 | ratio=Ratio [1.5:1;2:1;3:1;4:1;6:1;10:1;20:1;NUKE]
dyn/WAVE: Wave designer | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | att=Attack -15:15 dB /60 | sust=Sustain -24:24 dB /96 | g=Gain -18:9 dB /54
dyn/RIDE: Auto rider | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold -54:18 dB /72 | tgt=Target -48:0 dB /96 | spd=Speed 1..50 /49 | ratio=Ratio [2.0;4.0;8.0;20.0;100.0] | hld=Hold 0.1~10 s /64 | range=Range 1:15 dB /28
dyn/2250: PIA 2250 | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | thr=Threshold 0:10 | ratio=Ratio 0:10 | att=Attack [FAST;MED;SLOW] | rel=Release 50~3000 ms | knee=Knee [HARD;SOFT] | type=Type [OLD;NEW]
dyn/L100: L100 leveler | mix=Mix 0:100 % | gain=Make-up gain -6:12 dB /36 | ingain=Gain 0:10 | gr=Gain reduction 0:10 | att=Attack [FAST;MED;SLOW] | rel=Release [FAST;MED;SLOW]
dyn/CMB: PSE / LA combo | thr=Threshold -36:12 dB /96 | depth=Depth 0:20 dB /40 | fast=Fast [on] | ingain=Leveler gain 0:100 | mode=Leveler mode [comp;lim]
`;
const control = (text) => {
  const [, name, rest] = text.match(/^[^=]+=(.*?)(?: (\[.*\]|level|-?[\d.]+(?::|~|\.\.)-?[\d.]+.*))$/);
  if (rest === 'level') return [`${name} level`, level];
  if (rest === '[on]') return [name, toggle()];
  if (rest[0] === '[') return [name, pick(rest.slice(1, -1).split(';'))];
  const [, a, by, b, unit, steps] = rest.match(/^(-?[\d.]+?)(:|~|\.\.)(-?[\d.]+) ?([a-zA-Z%]*)(?: ?\/(\d+))?$/), spec = (by === '~' ? log : lin)(+a, +b, unit);
  return [name, steps ? { ...spec, step: 1 / steps } : spec];
};
/** Every page of an effect has at least two controls, so the empty one shows a switch that never gets a value. Our codes start with "w-", because the X32 has other effects under some of the same names. */
const EFFECTS = Object.fromEntries([['NONE', 'None', 'none=Nothing is loaded [on]'], ...FX.trim().split('\n').map((l) => { const at = l.indexOf(': '); return [l.slice(0, at), ...l.slice(at + 2).trim().split(' | ')]; })]
  .map(([code, name, ...rest]) => [`w-${code}`, [name, [['Mix', lin(0, 100, '%')], ...rest.map(control)]]]));
const PLUGGED = PLUGINS.trim().split('\n').map((l) => { const at = l.indexOf(': '), [name, ...rest] = l.slice(at + 2).split(' | '); return [...l.slice(0, at).split('/'), name, rest.map(control)]; });
/** The other models of a gate, compressor or EQ: [name, controls]. */
const others = (s, part) => (part !== 'eq' ? PLUGGED.filter(([p]) => p === part).map((l) => l.slice(2))
  : ['SOUL', 'E88', 'E84', 'F110', 'PULSAR', ...{ ch: ['MACH4'], auxin: [] }[s.type] ?? ['PIA']].map((c) => [EFFECTS[`w-${c}`][0], EFFECTS[`w-${c}`][1].slice(1)]));
const MODELS = Object.keys(EFFECTS), SMALL = ['w-NONE', 'w-EXT', ...MODELS.slice(MODELS.indexOf('w-GEQ'))];
const KINDS = Object.fromEntries(Object.entries({
  Reverb: 'HALL ROOM CHAMBER PLATE CONCERT AMBI V-ROOM V-REV V-PLATE BPLATE VSS3 REVERSE DEL/REV SHIMMER SPRING', 'Gated reverb': 'GATED', Delay: 'ST-DL TAP-DL TAPE-DL OILCAN BBD-DL',
  Modulation: 'DIMCRS CHORUS FLANGER PHASER PANNER ROTARY DOUBLE', Pitch: 'PITCH D-PITCH PCORR', EQ: 'GEQ PIA SOUL E88 E84 F110 PULSAR MACH4 DEQ3 SPKMAN', Dynamics: 'LIMITER DE-S2 C5-CMB',
  Enhancers: 'ENHANCE EXCITER P-BASS SUB SUB-M V-IMG BODY', 'Tape and filter': 'TAPE MOOD', Guitar: 'RACKAMP UKROCK ANGEL JAZZC DELUXE', 'Channel strips': '*EVEN* *SOUL* *VINTAGE* *BUS* *MASTER*', Other: 'NONE EXT',
}).map(([k, l]) => [k, l.split(' ').map((c) => `w-${c}`).join(' ')]));

// ---- Strips ----
let solos = 0;
const strips = (n, type, id, short) => range(n, (i) => ({ id: `${id}${i}`, type, n: i, base: `/${type}/${nn(i)}`, short: `${short} ${i}`, solo: ++solos }));
const CH = strips(40, 'ch', 'ch', 'Ch'), AUX = strips(8, 'auxin', 'aux', 'Aux'), BUS = strips(16, 'bus', 'bus', 'Bus'), MAINS = strips(4, 'main', 'main', 'Main'), MTX = strips(8, 'mtx', 'mtx', 'Mtx').map((s) => ({ ...s, send: 16 + s.n })), DCA = strips(16, 'dca', 'dca', 'DCA');
const input = (s) => ['ch', 'auxin'].includes(s.type), output = (s) => ['bus', 'main', 'mtx'].includes(s.type), steps = (n, spec) => ({ ...spec, step: 1 / (n - 1) });

// ---- Inputs ----
/** In the order of SOURCES in src/desk/wing.rs. */
const GROUPS = [['Local', 24], ['Aux in', 8], ['AES50 A', 48], ['AES50 B', 48], ['AES50 C', 48], ['StageConnect', 32], ['USB', 48], ['Card', 64], ['Module', 64], ['USB player', 4], ['AES', 2], ['User', 56], ['Oscillator', 2],
  ['Bus signal', 32], ['Main signal', 8], ['Matrix signal', 16], ['FX send', 32], ['Monitor', 4]];
const sources = (groups) => pick('Off', ...groups.map(([name, n]) => range(n, (i) => `${name} ${i}`)), 'Something else');
const SOURCE = sources(GROUPS.slice(0, 16)), OUTSRC = sources(GROUPS);
const INPUT = {
  source: [['config/source', 'Input', SOURCE], ['config/altsource', 'Alternative input', SOURCE], ['config/alt', 'Plays', toggle('Alternative input', 'Main input')], ['config/link', 'Name and colour', toggle('From the source', 'Its own')]],
  pre: [['preamp/trim', 'Digital trim', lin(-18, 18, 'dB')], ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')]],
};
/** Preamps are counted local 0–23, then 48 for each of AES50 A, B and C. */
const ampFrom = (source, local) => (source >= 1 && source <= local ? source - 1 : source > 32 && source <= 176 ? source - 9 : -1);

// ---- Processing ----
const DELAY = [['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', lin(0.5, 500, 'ms')]];
const FILTER = [
  ['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Low cut frequency', log(20, 2000, 'Hz')], ['preamp/hpslope', 'Low cut slope', pick('6 dB/oct', '12 dB/oct', '18 dB/oct', '24 dB/oct')],
  ['preamp/lpon', 'High cut', toggle()], ['preamp/lpf', 'High cut frequency', log(50, 20000, 'Hz')], ['preamp/lpslope', 'High cut slope', pick('6 dB/oct', '12 dB/oct')],
  ['preamp/toolon', 'Tool filter', toggle()], ['preamp/tool', 'Tool', pick('Tilt', 'Maximiser', 'All-pass 90°', 'All-pass 180°')], ...DELAY,
];
/** The controls of each tool filter, in the order above. */
const TOOLS = [
  ['Tilt', [['preamp/tilt', 'Tilt', steps(49, lin(-6, 6, 'dB'))]]], ['Maximiser', [['preamp/maxlow', 'Low', lin(0, 100, '%')], ['preamp/maxproc', 'Process', lin(0, 100, '%')]]],
  ['All-pass 90°', [['preamp/ap1f', 'Frequency', log(100, 10000, 'Hz')]]], ['All-pass 180°', [['preamp/ap2f', 'Frequency', log(100, 10000, 'Hz')], ['preamp/ap2q', 'Q', log(0.442, 10)]]],
].map(([title, list], i) => [`Tool filter: ${title}`, list, ['preamp/tool', i]]);
/** The desk's codes for what comes first: gate, EQ, dynamics, insert. */
const ORDERS = 'GEDI GEID GIED IGED GDEI GDIE GIDE IGDE EGDI EGID EIGD IEGD EDGI EDIG EIDG IEDG DEGI DEIG DIEG IDEG DGEI DGIE DIGE IDGE'.split(' ');
const ORDER = [['config/order', 'Order', pick(ORDERS.map((o) => [...o].map((c) => ({ G: 'Gate', E: 'EQ', D: 'Comp', I: 'Insert 1' })[c]).join(', ')))]];
const STEREO = [['mix/width', 'Width', steps(61, lin(-150, 150, '%'))], ['preamp/balance', 'Left / right balance', steps(181, lin(-9, 9, 'dB'))]];
/** The compressor of an aux is one fixed kind, so it has a panel instead of the usual page. */
const COMBO = [
  ['combo/on', 'Compressor', toggle()], ['combo/thr', 'Extractor threshold', steps(97, lin(-36, 12, 'dB'))], ['combo/depth', 'Extractor depth', steps(41, lin(0, 20, 'dB'))], ['combo/fast', 'Extractor fast', toggle()], ['combo/peak', 'Extractor peak', toggle()],
  ['combo/gain', 'Leveler gain', lin(0, 100)], ['combo/reduce', 'Leveler peak reduction', lin(0, 100)], ['combo/limit', 'Leveler mode', pick('Compress', 'Limit')],
];
const extrasFor = (s) => (s.type === 'dca' ? [] : [['Stereo', STEREO], ...(s.type === 'ch' ? [['Processing order', ORDER], ...TOOLS] : s.type === 'auxin' ? [['Source extractor and leveler', COMBO]] : []), ...(input(s) ? [['Send pan follows the strip’s pan', PANLINKS]] : [])]);
const KEY = (part) => [[`${part}/filter/type`, 'Key filter', pick('Off', 'Low pass 12', 'High pass 12', 'Band pass')], [`${part}/filter/f`, 'Key frequency', log(20, 20000, 'Hz')], [`${part}/filter/q`, 'Key Q', log(0.442, 10)]];
const GATE = [
  ['gate/on', 'Gate', toggle()], ['gate/model', 'Model', pick('Gate / expander', 'Ducker', ...others({}, 'gate').map(([name]) => name))],
  ['gate/mode', 'Mode', pick('Expander 1:2', 'Expander 1:3', 'Expander 1:4', 'Gate', 'Ducker', 'Expander 1:1.5')], ['gate/thr', 'Threshold', lin(-80, 0, 'dB')], ['gate/range', 'Range', lin(3, 60, 'dB')],
  ['gate/attack', 'Attack', lin(0, 120, 'ms')], ['gate/hold', 'Hold', lin(1, 200, 'ms')], ['gate/release', 'Release', log(4, 4000, 'ms')], ['gate/accent', 'Accent', steps(21, lin(0, 100, '%'))], ...KEY('gate'),
];
/** Only the first two have the controls below. */
const DYNMODELS = ['Compressor', 'Expander', ...others({}, 'dyn').map(([name]) => name)];
const EQ = { f: log(20, 20000, 'Hz'), g: lin(-15, 15, 'dB'), q: log(0.442, 10) };
const RATIOS = [1.1, 1.2, 1.3, 1.5, 1.7, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 20, 50, 100];
const COMP = [
  ['dyn/on', 'Compressor', toggle()], ['dyn/model', 'Model', pick(DYNMODELS)], ['dyn/mode', 'Mode', pick('Compressor', 'Expander')], ['dyn/thr', 'Threshold', lin(-60, 0, 'dB')], ['dyn/ratio', 'Ratio', pick(RATIOS.map((r) => `${r}:1`))],
  ['dyn/knee', 'Knee', steps(6, lin(0, 5))], ['dyn/mgain', 'Make-up gain', steps(37, lin(-6, 12, 'dB'))], ['dyn/attack', 'Attack', lin(0, 120, 'ms')], ['dyn/hold', 'Hold', lin(1, 200, 'ms')], ['dyn/release', 'Release', log(4, 4000, 'ms')],
  ['dyn/mix', 'Mix', lin(0, 100, '%')], ['dyn/auto', 'Auto time', toggle()], ['dyn/det', 'Detector', pick('Peak', 'RMS')], ['dyn/env', 'Envelope', pick('Linear', 'Logarithmic')], ...KEY('dyn'),
];
/** What can be sent to. A bus can't be sent to itself. */
const TARGETS = [...BUS, ...MTX], FROMBUS = BUS.map((b) => TARGETS.filter((t) => t !== b));
/** One switch for each send of a channel or aux. */
const PANLINKS = TARGETS.map((t) => [`${t.type === 'mtx' ? 'mtx' : 'mix'}/${nn(t.n)}/panlink`, t.short, toggle()]);
const SLOTS = pick('None', range(16, (i) => `FX ${i}`));
const insertFor = (s) => (s.type === 'dca' ? [] : [['insert/on', 'Insert 1', toggle()], ['insert/sel', 'Insert 1 goes to', SLOTS],
  ...(s.type === 'auxin' ? [] : [['insert/on2', 'Insert 2', toggle()], ['insert/sel2', 'Insert 2 goes to', SLOTS]]), ...(s.type === 'ch' ? [['insert/mode2', 'Insert 2 is', pick('An effect', 'Automix X', 'Automix Y')]] : [])]);
const SHELVES = ['Bell', 'Low shelf', 'High shelf'], CUTS = [...SHELVES, 'Low cut', 'High cut'];
const SLOPES = [...CUTS, 'Butterworth 6', 'Butterworth 12', 'Bessel 12', 'Linkwitz-Riley 12', 'Butterworth 18', 'Butterworth 24', 'Bessel 24', 'Linkwitz-Riley 24', 'Butterworth 48', 'Linkwitz-Riley 48'];
/** The other EQ models have a mix of their own, and none of them tilts. */
const eqMoreFor = (s) => (s.type === 'dca' ? [] : [['eq/mix', 'EQ mix', steps(126, lin(0, 125, '%'))], ...(output(s) ? [['eq/tilt', 'Tilt', steps(49, lin(-6, 6, 'dB'))]] : [])]);
const TYPES = { ch: pick(SHELVES), auxin: pick(CUTS) }, WIDE = pick(SLOPES);

// ---- Routing, monitor and talkback ----
const outs = (group, count, title, unit) => ({ title, kind: group, count, unit, base: `/outputs/${group}`, rows: range(count, (i) => [`/outputs/${group}/${nn(i)}/src`, `${i}`, OUTSRC]) });
const FEEDS = pick('Off', range(4, (i) => `Main ${i}`), range(8, (i) => `Matrix ${i}`), range(16, (i) => `Bus ${i}`), range(8, (i) => `Aux ${i}`)), DIM = steps(41, lin(0, 40, 'dB'));
const monitor = (n, full) => [
  ...(full ? [] : [['level', 'level', level]]), ['source', 'plays', FEEDS], ['srclevel', 'source level', level], ['srcmix', 'source under solo', level], ['pan', 'pan', pan], ['invert', 'polarity', toggle('Inverted', 'Normal')],
  ['dim', 'dim', DIM], ['pfldim', 'dim on PFL', DIM], ['limit', 'limiter', steps(41, lin(-40, 0, 'dB'))], ['delay', 'delay', toggle()], ['metres', 'delay time', lin(0.1, 100, 'm')],
].map(([a, label, spec]) => [`/config/mon/${n}/${a}`, `Monitor ${n} ${label}`, spec]);
const LISTEN = pick('PFL (before fader)', 'AFL (after fader)');
/** In the server's numbers: 0 stop, 1 pause, 2 play, 3 record, 4 error. */
const DOES = ['Stopped', 'Paused', 'Playing', 'Recording', 'Error, look at the desk'];
const RECORDERS = [
  { title: 'USB recorder', state: '/-stat/rec/state', states: DOES, rec: 3, hold: 1, play: false, time: '/-stat/rec/time', perSecond: 1, details: ['/-stat/rec/file'],
    settings: [['/config/rec/channels', 'Tracks', pick('2', '4')], ['/config/rec/resolution', 'Bits', pick('16', '24')]], note: 'Needs a USB stick in the desk. Choose what it records under Routing, USB recorder.' },
  { id: 'usb', title: 'USB player', state: '/-stat/play/state', states: DOES, time: '/-stat/play/time', total: '/-stat/play/length', perSecond: 1, details: ['/-stat/play/song', '/-stat/play/file'], skip: true,
    settings: [['/config/play/repeat', 'Repeat', toggle()]], note: 'Open a playlist on the desk first. Without one it does nothing.' },
  ...[1, 2].map((n) => {
    const at = (k) => `/-stat/card${n}/${k}`;
    return { id: `card${n}`, title: `SD card ${n}`, state: at('state'), states: DOES, rec: 3, ready: [at('ready')], none: 'No SD card, or no WING LIVE card in the desk', time: at('time'), total: at('length'), perSecond: 1000, details: [at('error')],
      settings: [[`/config/card${n}/tracks`, 'Tracks', pick('32', '16', '8')], [`/config/card${n}/mode`, 'Playback', pick('Once', 'A to B', 'Loop')]],
      takes: { count: at('sessions'), now: at('session'), markers: at('markers'), marker: at('marker') }, note: 'Choose what it records under Routing, Card.' };
  }),
];
/** The order of the meters. */
const placeOf = (s) => [...CH, ...AUX, ...BUS, ...MAINS, ...MTX].indexOf(s);

/** What the desk calls the places its analyser can listen at. */
const TAPS = 'IN POST FILT PREEQ POSTEQ PREFDR GATEK DYNK DYNXO PRETAP SOLO MON.PH MON.SPK FXIN FXOUT'.split(' ');

/** The model of a gate, compressor or EQ, and the controls it has instead of the usual ones. The usual models come first and have none here. */
const pluginOf = (s, part) => {
  if (!(s.type === 'ch' || (part === 'eq' && s.type !== 'dca') || (part === 'dyn' && output(s)))) return undefined;
  const list = others(s, part), usual = part === 'eq' ? 1 : 2, at = `${s.base}/${part}`;
  return { at: `${at}/model`, spec: part === 'eq' ? pick('Standard', ...list.map(([name]) => name)) : (part === 'gate' ? GATE : COMP)[1][2], controls: (v) => list[v - usual]?.[1].map(([label, spec], i) => [`${at}/par/${nn(i + 1)}`, label, spec]) };
};
const ALL = [...CH, ...AUX, ...BUS, ...MAINS, ...MTX, ...DCA];

/** Starting value of any address: as the desk is after it was reset. */
function start(a, get) {
  const p = a.split('/'), [, kind, id, part, sub] = p, n = +id, last = p.at(-1);
  if (kind === 'fx') return last === 'type' ? 0 : p[4] === '01' ? 1 : EFFECTS[tables('').effectsFor(n)[get(`/fx/${n}/type`)]][1][sub - 1]?.[1].kind === 'num' ? 0.5 : 0;
  if (p[4] === 'par') return pluginOf(ALL.find((s) => s.base === `/${kind}/${id}`), part).controls(get(`/${kind}/${id}/${part}/model`))?.[p[5] - 1]?.[2].kind === 'num' ? 0.5 : 0;
  if (kind === 'outputs') return id === 'LCL' ? 448 + +part : 0;
  if (kind === 'headamp') return last === 'gain' ? 3 / 48.5 : 0;
  if (a.startsWith('/config/mon')) return { source: 1, level: 0.375, srclevel: 0.75, dim: 0.5, pfldim: 0.3, pan: 0.5, limit: 1 }[last] ?? 0;
  if (kind === 'config' || kind === '-stat') return ['busmode', 'resolution', 'dcamute'].includes(last) ? 1 : 0;
  if (part === 'combo') return sub === 'thr' ? 0.75 : 0;
  const whole = { 'mix/width': 250 / 300, 'preamp/balance': 0.5, 'eq/mix': 0.8, 'eq/tilt': 0.5, 'preamp/maxlow': 0, 'preamp/maxproc': 0, 'preamp/ap1f': 0.5, 'preamp/ap2f': 0.5, 'preamp/ap2q': EQ.q.from(1) }[p.slice(3).join('/')];
  if (whole !== undefined) return whole;
  if (part === 'eq' && p.length === 6) {
    const bands = ['ch', 'auxin'].includes(kind) ? 6 : 8, hz = [80.2, 200, 601.4, 1499.8, 3990.5, 6000, 8000];
    return { type: sub === '1' ? 1 : +sub === bands ? 2 : 0, f: EQ.f.from(+sub === bands ? 11999.3 : hz[sub - 1]), g: 0.5, q: EQ.q.from(0.998) }[last];
  }
  if (part === 'mtx' && last === 'pan') return 0.5;
  if (part === 'mix' && p.length === 6) return { type: sub < 9 ? 0 : sub < 11 ? 2 : 1, pan: 0.5, panlink: +(sub > 8) }[last] ?? 0;
  if (part === 'main') return last === 'level' ? 0.75 : +(sub === '1');
  const source = kind === 'ch' ? (n <= 24 ? n : 0) : 208 + n;
  const from = (list, x) => list.find(([k]) => k === p.slice(3).join('/'))?.[2].from(x);
  const at = { 'gate/thr': [GATE, -40], 'gate/range': [GATE, 40], 'gate/attack': [GATE, 10], 'gate/hold': [GATE, 10], 'gate/release': [GATE, 199.4], 'dyn/thr': [COMP, -10], 'dyn/knee': [COMP, 3], 'dyn/mgain': [COMP, 0], 'dyn/attack': [COMP, 50],
    'dyn/hold': [COMP, 20], 'dyn/release': [COMP, 152.6], 'preamp/hpf': [FILTER, 100.2], 'preamp/lpf': [FILTER, 10020] }[p.slice(3).join('/')];
  if (at) return from(...at);
  if (part === 'gate' && last === 'mode') return 1;
  if (sub === 'filter') return { f: EQ.f.from(1002.4), q: EQ.q.from(2) }[last] ?? 0;
  return { name: '', color: 7, link: 1, source, silent: 0, on: +((part === 'mix' && p.length === 5) || kind === 'dca'), fader: kind === 'dca' ? 0.75 : 0, pan: 0.5, weight: 0.5, trim: 0.5, tilt: 0.5, hpslope: 3, lpslope: 1, ratio: 7, mix: 1, auto: 1, det: 1, env: 1 }[last] ?? 0;
}

const made = {};
/** A model we don't know counts as full size, because that shows the fewest preamps. */
export const tables = (model) => { const full = !/Compact|Rack/.test(model); return (made[full] ??= tablesFor(full)); };

/** full: the full size desk, with 8 preamps of its own and knobs for the monitor levels. */
function tablesFor(full) {
  return {
    NAMES: 16, SOLOS: solos, MUTES: 8, RACKS: 16, TALKS: 'AB', CH, AUX, BUS, MTX, DCA, MAIN: MAINS[0], ALL,
    LAYERS: { 'Ch 1–16': CH.slice(0, 16), 'Ch 17–32': CH.slice(16, 32), 'Ch 33–40, aux': [...CH.slice(32), ...AUX], Buses: BUS, 'Main/Mtx': [...MAINS, ...MTX], DCA },
    hasName: () => true, hasColour: () => true, hasPan: (s) => s.type !== 'dca', silentAt: (s) => (s.type === 'dca' ? undefined : `${s.base}/mix/silent`),

    inputOf: (s) => (input(s) ? INPUT : output(s) ? { source: [], pre: INPUT.pre } : undefined),
    // Only when it is certain that the main input is what plays. How the desk's automatic and global switches choose isn't documented.
    ampAt: (s) => (input(s) ? [...['source', 'alt', 'autoalt'].map((x) => `${s.base}/config/${x}`), '/config/alt'] : []),
    ampOf: (s, [source, ...switched]) => (input(s) && switched.length === 3 && switched.every((x) => x === 0) ? ampFrom(source, full ? 8 : 24) : -1),
    ampPath: (n) => `/headamp/${String(n).padStart(3, '0')}`, gainOf: () => ['Mic gain', steps(98, lin(-3, 45.5, 'dB'))], hasPhantom: (n) => n >= 0,
    trimOf: () => INPUT.pre[0], sourceAt: (s) => (input(s) ? ['config/source'] : []), sourceName: (s, n, get) => (input(s) ? SOURCE.names[get('config/source')] ?? '–' : '–'),

    filterFor: (s) => (s.type === 'ch' ? FILTER : s.type === 'dca' ? [] : DELAY), gateFor: (s) => (s.type === 'ch' ? GATE : []), compFor: (s) => (s.type === 'ch' || output(s) ? COMP : []), insertFor, pluginOf, extrasFor, eqMoreFor, RECORDERS,
    INSERTNOTE: 'An effect can only be in one place at a time.',
    DYN_GROUPS: {
      gate: [['Gate', ['on', 'model', 'mode']], ['Level', ['thr', 'range', 'accent']], ['Time', ['attack', 'hold', 'release']], ['Key filter', ['filter/type', 'filter/f', 'filter/q']]],
      dyn: [['Compressor', ['on', 'model', 'mode']], ['Level', ['thr', 'ratio', 'mgain', 'knee', 'mix']], ['Time', ['attack', 'hold', 'release', 'auto']], ['Detector', ['det', 'env']], ['Key filter', ['filter/type', 'filter/f', 'filter/q']]],
    },
    RATIOS, EQ, eqTypes: (s) => TYPES[s.type] ?? WIDE, eqBands: (s) => (input(s) ? 6 : output(s) ? 8 : 0), eqShape: (type) => [2, 1, 4, 0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 13, 13][type],

    TARGETS, targetsOf: (s) => ({ ch: TARGETS, auxin: TARGETS, bus: FROMBUS[s.n - 1], main: MTX })[s.type],
    sendOf: (s, t) => {
      const at = `${s.base}/${t.type === 'mtx' ? 'mtx' : 'mix'}/${nn(t.n)}`;
      return { level: `${at}/level`, on: `${at}/on`, tap: input(s) ? [`${at}/type`, `${t.short} tap`, pick('Before', 'After', 'Group')] : [`${at}/pre`, `${t.short} tap`, toggle('Before fader', 'After fader')], pan: input(s) ? [`${at}/pan`, t.short] : null };
    },
    mainsOf: (s) => (input(s) || s.type === 'bus' ? MAINS.map((to) => ({ to, level: `main/${to.n}/level`, on: `main/${to.n}/on`, lamp: `M${to.n}` })) : null),

    LEVELS: [['Channels', CH], ['Auxes', AUX], ['Buses', BUS], ['Mains', MAINS], ['Matrices', MTX]], REDUCTIONS: 2, SPECTRUM: 4, RTATAPS: ['On'],
    // Pointing it at a strip is unproven, and without that the page only looks. How the desk counts its strips after channel 40 is a guess. The place in the strip is never set.
    rtaAt: (s) => [['/-stat/rta/source', placeOf(s) < 0 ? undefined : placeOf(s) + 1], ['/-stat/rta/pos']], unproven: (a) => a === '/-stat/rta/source',
    rtaName: (n, tap) => { const s = [...CH, ...AUX, ...BUS, ...MAINS, ...MTX][n - 1]; return `${!s ? 'another source' : n > 40 ? `strip ${n}, probably ${s.short}` : s.short} (${TAPS[tap] ?? '?'})`; },
    groupsOf: (s) => (s.type === 'dca' ? { mute: 0, dca: 0 } : { mute: 8, dca: 16 }),
    meterOf: (s) => (s.type === 'dca' ? undefined : [1, 2 * placeOf(s), 2 * placeOf(s) + 1]), gateMeterOf: (s) => (s.type === 'ch' ? [2, s.n - 1] : null),
    compMeterOf: (s) => (s.type === 'ch' || output(s) ? [2, 40 + placeOf(s)] : undefined), fxMeter: (slot, end, side = 0) => [3, (slot - 1) * 4 + end + side],
    // Automix takes the place of the second insert.
    automixFor: (s) => (s.type === 'ch' ? [[`${s.base}/insert/on2`, 'Insert 2', toggle()], [`${s.base}/insert/mode2`, 'Insert 2 is', pick('An effect', 'Automix X', 'Automix Y')], [`${s.base}/automix/weight`, 'Weight', steps(241, lin(-12, 12, 'dB'))],
      ...[...'XY'].map((x) => [`/config/amixenable/${x}`, `Group ${x}, whole desk`, toggle()])] : []),
    SNAPSHOTS: { load: { min: 1, max: 999 }, silent: true, note: 'Open a show on the desk first. The number is the scene’s place in that show, counted from 1. That the count starts at 1 isn’t certain, so try it with a spare show first. If the desk doesn’t take the number, nothing is loaded.' },
    ROUTING: [outs('LCL', 8, 'Local outputs', 'Output'), outs('AUX', 8, 'Aux outputs', 'Aux'), ...[...'ABC'].map((x) => outs(x, 48, `AES50 ${x}`, x)), outs('SC', 32, 'StageConnect', 'Output'), outs('USB', 48, 'USB', 'USB'),
      outs('CRD', 64, 'Card', 'Card'), outs('MOD', 64, 'Module', 'Module'), outs('REC', 4, 'USB recorder', 'Track'), outs('AES', 2, 'AES/EBU', 'AES')],
    MONITOR: [1, 2].flatMap((n) => monitor(n, full)),
    SOLO: [['/config/solo/out', 'Heard on', pick('Headphones', 'Speakers', 'Both')], ['/config/solo/mute', 'Mute', toggle('Muted', 'Off')], ['/config/solo/dim', 'Dim', toggle()], ['/config/solo/mono', 'Mono', toggle()], ['/config/solo/swap', 'Swap left and right', toggle()],
      ...[['ch', 'Channels'], ['bus', 'Buses'], ['main', 'Mains'], ['mtx', 'Matrices']].map(([k, label]) => [`/config/solo/${k}mode`, label, LISTEN])],
    TALKBACK: [['/config/talk/source', 'Microphone', pick('Off', 'Channel 40', 'Aux 8')]],
    TALK: [['mode', 'Desk button', pick('Automatic', 'Push', 'Latch')], ['mondim', 'Dim monitors', DIM], ['busdim', 'Dim buses', DIM], ['indiv', 'Individual sends', toggle()]],
    TALKDEST: [...range(16, (i) => `${i}`), ...range(8, (i) => `Mtx ${i}`), ...range(4, (i) => `Main ${i}`)],

    // For the whole desk. With it off, a muted DCA leaves its channels open.
    PANELS: [['DCAs', [['/config/dcamute', 'A DCA’s mute', toggle('Mutes its channels', 'Leaves them open')]]]],
    EFFECTS, KINDS, effectsFor: (slot) => (slot < 9 ? MODELS : SMALL), rackIn: () => 'insert', start,
  };
}
