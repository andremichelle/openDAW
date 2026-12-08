// the catalog presets of docs/atem-presets.md
use device_atem::device::param;

pub enum Value {Int(i32), Float(f32)}

pub struct CatalogPreset {pub slug: &'static str, pub range: (u32, u32), pub values: &'static [(usize, Value)]}

pub const CATALOG: &[CatalogPreset] = &[
    CatalogPreset {slug: "bansuri", range: (60, 91), values: &[
        (param::MOUTHPIECE, Value::Int(0)), (param::BREATH, Value::Float(0.62)), (param::NOISE, Value::Float(0.45)),
        (param::STIFFNESS, Value::Float(0.45)), (param::OVERBLOW, Value::Float(0.15)),
        (param::VELOCITY, Value::Float(0.6)), (param::ATTACK, Value::Float(0.06)),
        (param::RELEASE, Value::Float(0.12)), (param::HOLES, Value::Float(0.6)), (param::BELL, Value::Float(0.15)),
        (param::LOSS, Value::Float(0.3)), (param::VIBRATO, Value::Float(0.35)), (param::RATE, Value::Float(5.0)),
        (param::DELAY, Value::Float(0.45)), (param::DETUNE, Value::Float(0.12)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.3)), (param::ARTICULATION, Value::Int(0)), (param::SCOOP, Value::Float(0.18)),
        (param::TUNING, Value::Int(3)), (param::ROOT, Value::Int(2)), (param::WIDTH, Value::Float(0.45))
    ]},
    CatalogPreset {slug: "shakuhachi", range: (62, 86), values: &[
        (param::MOUTHPIECE, Value::Int(6)), (param::BREATH, Value::Float(0.65)), (param::NOISE, Value::Float(0.72)),
        (param::STIFFNESS, Value::Float(0.5)), (param::OVERBLOW, Value::Float(0.1)),
        (param::VELOCITY, Value::Float(0.7)), (param::ATTACK, Value::Float(0.05)),
        (param::RELEASE, Value::Float(0.15)), (param::HOLES, Value::Float(0.45)), (param::BELL, Value::Float(0.1)),
        (param::LOSS, Value::Float(0.35)), (param::VIBRATO, Value::Float(0.4)), (param::RATE, Value::Float(4.5)),
        (param::DELAY, Value::Float(0.55)), (param::DETUNE, Value::Float(0.15)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.2)), (param::ARTICULATION, Value::Int(0)), (param::SCOOP, Value::Float(0.2)),
        (param::WIDTH, Value::Float(0.4))
    ]},
    CatalogPreset {slug: "turkish-ney", range: (55, 86), values: &[
        (param::MOUTHPIECE, Value::Int(6)), (param::BREATH, Value::Float(0.65)), (param::NOISE, Value::Float(0.78)),
        (param::STIFFNESS, Value::Float(0.55)), (param::OVERBLOW, Value::Float(0.1)),
        (param::VELOCITY, Value::Float(0.65)), (param::ATTACK, Value::Float(0.08)),
        (param::RELEASE, Value::Float(0.18)), (param::HOLES, Value::Float(0.4)), (param::BELL, Value::Float(0.1)),
        (param::LOSS, Value::Float(0.38)), (param::VIBRATO, Value::Float(0.45)), (param::RATE, Value::Float(5.5)),
        (param::DELAY, Value::Float(0.45)), (param::DETUNE, Value::Float(0.18)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.32)), (param::ARTICULATION, Value::Int(0)), (param::SCOOP, Value::Float(0.12)),
        (param::TUNING, Value::Int(6)), (param::ROOT, Value::Int(7)), (param::WIDTH, Value::Float(0.5))
    ]},
    CatalogPreset {slug: "pan-flute", range: (60, 91), values: &[
        (param::MOUTHPIECE, Value::Int(0)), (param::BORE, Value::Int(2)), (param::BREATH, Value::Float(0.6)),
        (param::NOISE, Value::Float(0.55)), (param::STIFFNESS, Value::Float(0.45)),
        (param::OVERBLOW, Value::Float(0.1)), (param::VELOCITY, Value::Float(0.75)),
        (param::ATTACK, Value::Float(0.02)), (param::RELEASE, Value::Float(0.1)), (param::HOLES, Value::Float(0.5)),
        (param::BELL, Value::Float(0.1)), (param::LOSS, Value::Float(0.3)), (param::VIBRATO, Value::Float(0.3)),
        (param::RATE, Value::Float(5.0)), (param::DELAY, Value::Float(0.35)), (param::DETUNE, Value::Float(0.12)),
        (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.1)), (param::ARTICULATION, Value::Int(2)),
        (param::WIDTH, Value::Float(0.5))
    ]},
    CatalogPreset {slug: "ocarina", range: (69, 91), values: &[
        (param::MOUTHPIECE, Value::Int(5)), (param::BREATH, Value::Float(0.6)), (param::NOISE, Value::Float(0.35)),
        (param::STIFFNESS, Value::Float(0.5)), (param::VELOCITY, Value::Float(0.7)),
        (param::ATTACK, Value::Float(0.03)), (param::RELEASE, Value::Float(0.08)),
        (param::VIBRATO, Value::Float(0.25)), (param::RATE, Value::Float(5.0)), (param::DELAY, Value::Float(0.4)),
        (param::DETUNE, Value::Float(0.1)), (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.12)),
        (param::WIDTH, Value::Float(0.4))
    ]},
    CatalogPreset {slug: "duduk", range: (53, 77), values: &[
        (param::MOUTHPIECE, Value::Int(3)), (param::BORE, Value::Int(0)), (param::BREATH, Value::Float(0.6)),
        (param::NOISE, Value::Float(0.3)), (param::STIFFNESS, Value::Float(0.3)), (param::VELOCITY, Value::Float(0.6)),
        (param::ATTACK, Value::Float(0.09)), (param::RELEASE, Value::Float(0.2)), (param::HOLES, Value::Float(0.4)),
        (param::BELL, Value::Float(0.15)), (param::LOSS, Value::Float(0.35)), (param::VIBRATO, Value::Float(0.5)),
        (param::RATE, Value::Float(5.0)), (param::DELAY, Value::Float(0.3)), (param::DETUNE, Value::Float(0.15)),
        (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.35)), (param::ARTICULATION, Value::Int(0)),
        (param::SCOOP, Value::Float(0.2)), (param::DRONE, Value::Float(0.35)), (param::DRONE_NOTE, Value::Int(45)),
        (param::DRONE_INTERVAL, Value::Int(0)), (param::WIDTH, Value::Float(0.5))
    ]},
    CatalogPreset {slug: "oboe", range: (58, 89), values: &[
        (param::MOUTHPIECE, Value::Int(3)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.65)),
        (param::NOISE, Value::Float(0.12)), (param::STIFFNESS, Value::Float(0.55)),
        (param::VELOCITY, Value::Float(0.7)), (param::ATTACK, Value::Float(0.03)),
        (param::RELEASE, Value::Float(0.08)), (param::POSITION, Value::Float(0.25)),
        (param::HOLES, Value::Float(0.55)), (param::BELL, Value::Float(0.3)), (param::LOSS, Value::Float(0.3)),
        (param::VIBRATO, Value::Float(0.3)), (param::RATE, Value::Float(5.2)), (param::DELAY, Value::Float(0.3)),
        (param::DETUNE, Value::Float(0.08)), (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.15)),
        (param::WIDTH, Value::Float(0.35))
    ]},
    CatalogPreset {slug: "bagpipe", range: (67, 81), values: &[
        (param::MOUTHPIECE, Value::Int(3)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.8)),
        (param::NOISE, Value::Float(0.1)), (param::STIFFNESS, Value::Float(0.7)), (param::VELOCITY, Value::Float(0.0)),
        (param::ATTACK, Value::Float(0.01)), (param::RELEASE, Value::Float(0.03)),
        (param::POSITION, Value::Float(0.3)), (param::HOLES, Value::Float(0.7)), (param::BELL, Value::Float(0.3)),
        (param::LOSS, Value::Float(0.2)), (param::VIBRATO, Value::Float(0.0)), (param::DETUNE, Value::Float(0.05)),
        (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.0)), (param::ARTICULATION, Value::Int(2)),
        (param::DRONE, Value::Float(0.6)), (param::DRONE_NOTE, Value::Int(57)), (param::DRONE_INTERVAL, Value::Int(2)),
        (param::TUNING, Value::Int(1)), (param::ROOT, Value::Int(9)), (param::WIDTH, Value::Float(0.6))
    ]},
    CatalogPreset {slug: "harmonica", range: (60, 89), values: &[
        (param::MOUTHPIECE, Value::Int(4)), (param::BREATH, Value::Float(0.7)), (param::NOISE, Value::Float(0.25)),
        (param::STIFFNESS, Value::Float(0.5)), (param::VELOCITY, Value::Float(0.7)),
        (param::ATTACK, Value::Float(0.02)), (param::RELEASE, Value::Float(0.06)), (param::HOLES, Value::Float(0.7)),
        (param::BELL, Value::Float(0.4)), (param::LOSS, Value::Float(0.3)), (param::VIBRATO, Value::Float(0.4)),
        (param::RATE, Value::Float(6.0)), (param::DELAY, Value::Float(0.25)), (param::DETUNE, Value::Float(0.15)),
        (param::VOICING, Value::Int(1)), (param::SCOOP, Value::Float(0.25)), (param::WIDTH, Value::Float(0.5))
    ]},
    CatalogPreset {slug: "alto-sax", range: (49, 81), values: &[
        (param::MOUTHPIECE, Value::Int(1)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.7)),
        (param::NOISE, Value::Float(0.2)), (param::STIFFNESS, Value::Float(0.35)),
        (param::OVERBLOW, Value::Float(0.0)), (param::VELOCITY, Value::Float(0.75)),
        (param::ATTACK, Value::Float(0.02)), (param::RELEASE, Value::Float(0.06)),
        (param::POSITION, Value::Float(0.3)), (param::HOLES, Value::Float(0.6)), (param::BELL, Value::Float(0.55)),
        (param::LOSS, Value::Float(0.25)), (param::VIBRATO, Value::Float(0.3)), (param::RATE, Value::Float(5.0)),
        (param::DELAY, Value::Float(0.35)), (param::DETUNE, Value::Float(0.12)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.2)), (param::SCOOP, Value::Float(0.2)), (param::CLICKS, Value::Float(0.3)),
        (param::WIDTH, Value::Float(0.4))
    ]},
    CatalogPreset {slug: "growl-tenor", range: (44, 76), values: &[
        (param::MOUTHPIECE, Value::Int(1)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.78)),
        (param::NOISE, Value::Float(0.25)), (param::STIFFNESS, Value::Float(0.3)),
        (param::OVERBLOW, Value::Float(0.0)), (param::VELOCITY, Value::Float(0.8)),
        (param::ATTACK, Value::Float(0.015)), (param::RELEASE, Value::Float(0.1)),
        (param::POSITION, Value::Float(0.32)), (param::HOLES, Value::Float(0.65)), (param::BELL, Value::Float(0.6)),
        (param::LOSS, Value::Float(0.22)), (param::VIBRATO, Value::Float(0.25)), (param::RATE, Value::Float(4.8)),
        (param::DELAY, Value::Float(0.4)), (param::DETUNE, Value::Float(0.15)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.18)), (param::GROWL, Value::Float(0.45)), (param::SCOOP, Value::Float(0.3)),
        (param::FALL, Value::Float(0.25)), (param::CLICKS, Value::Float(0.25)), (param::CURVE, Value::Float(0.6)),
        (param::WIDTH, Value::Float(0.4))
    ]},
    CatalogPreset {slug: "harmon-trumpet", range: (52, 82), values: &[
        (param::MOUTHPIECE, Value::Int(2)), (param::BORE, Value::Int(0)), (param::HARMONIC, Value::Int(3)),
        (param::BREATH, Value::Float(0.7)), (param::NOISE, Value::Float(0.08)), (param::STIFFNESS, Value::Float(0.5)),
        (param::OVERBLOW, Value::Float(0.0)), (param::VELOCITY, Value::Float(0.7)),
        (param::ATTACK, Value::Float(0.02)), (param::RELEASE, Value::Float(0.06)), (param::HOLES, Value::Float(0.8)),
        (param::BELL, Value::Float(0.75)), (param::LOSS, Value::Float(0.2)), (param::VIBRATO, Value::Float(0.2)),
        (param::RATE, Value::Float(5.0)), (param::DELAY, Value::Float(0.4)), (param::DETUNE, Value::Float(0.08)),
        (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.12)), (param::MUTE, Value::Int(3)),
        (param::WAH, Value::Float(0.4)), (param::WIDTH, Value::Float(0.35)), (param::VOLUME, Value::Float(-2.0))
    ]},
    CatalogPreset {slug: "bugle", range: (48, 84), values: &[
        (param::MOUTHPIECE, Value::Int(2)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.72)),
        (param::NOISE, Value::Float(0.08)), (param::STIFFNESS, Value::Float(0.5)),
        (param::OVERBLOW, Value::Float(0.0)), (param::VELOCITY, Value::Float(0.75)),
        (param::ATTACK, Value::Float(0.02)), (param::RELEASE, Value::Float(0.08)),
        (param::POSITION, Value::Float(0.2)), (param::HOLES, Value::Float(0.75)), (param::BELL, Value::Float(0.7)),
        (param::LOSS, Value::Float(0.22)), (param::VIBRATO, Value::Float(0.1)), (param::RATE, Value::Float(5.0)),
        (param::DELAY, Value::Float(0.5)), (param::DETUNE, Value::Float(0.06)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.05)), (param::ARTICULATION, Value::Int(2)), (param::BUGLE, Value::Int(1)),
        (param::ROOT, Value::Int(0)), (param::WIDTH, Value::Float(0.35))
    ]},
    CatalogPreset {slug: "didgeridoo", range: (31, 43), values: &[
        (param::MOUTHPIECE, Value::Int(7)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.72)),
        (param::NOISE, Value::Float(0.3)), (param::STIFFNESS, Value::Float(0.5)), (param::OVERBLOW, Value::Float(0.0)),
        (param::VELOCITY, Value::Float(0.5)), (param::ATTACK, Value::Float(0.1)), (param::RELEASE, Value::Float(0.3)),
        (param::POSITION, Value::Float(0.3)), (param::HOLES, Value::Float(0.5)), (param::BELL, Value::Float(0.3)),
        (param::LOSS, Value::Float(0.3)), (param::VIBRATO, Value::Float(0.0)), (param::DETUNE, Value::Float(0.05)),
        (param::VOICING, Value::Int(0)), (param::GLIDE, Value::Float(0.2)), (param::FORMANT, Value::Float(0.45)),
        (param::GROWL, Value::Float(0.1)), (param::WIDTH, Value::Float(0.5))
    ]},
    CatalogPreset {slug: "trembita", range: (55, 76), values: &[
        (param::MOUTHPIECE, Value::Int(2)), (param::BORE, Value::Int(1)), (param::BREATH, Value::Float(0.74)),
        (param::NOISE, Value::Float(0.22)), (param::STIFFNESS, Value::Float(0.45)),
        (param::OVERBLOW, Value::Float(0.0)), (param::VELOCITY, Value::Float(0.7)),
        (param::ATTACK, Value::Float(0.05)), (param::RELEASE, Value::Float(0.25)),
        (param::POSITION, Value::Float(0.12)), (param::HOLES, Value::Float(0.35)), (param::BELL, Value::Float(0.22)),
        (param::LOSS, Value::Float(0.4)), (param::VIBRATO, Value::Float(0.15)), (param::RATE, Value::Float(4.5)),
        (param::DELAY, Value::Float(0.6)), (param::DETUNE, Value::Float(0.1)), (param::VOICING, Value::Int(0)),
        (param::GLIDE, Value::Float(0.12)), (param::ARTICULATION, Value::Int(1)), (param::SCOOP, Value::Float(0.08)),
        (param::BUGLE, Value::Int(1)), (param::ROOT, Value::Int(0)), (param::WIDTH, Value::Float(0.55))
    ]}
];
