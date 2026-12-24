//! Marbles in a turning drum with six walls. One that hits a wall hard enough sounds.

pub const WALLS: usize = 6;
/// From the middle to a wall.
pub const APOTHEM: f32 = 1.0;
pub const RADIUS: f32 = 0.12;
/// Slower hits are silent.
const QUIET: f32 = 0.35;
/// Seconds until a marble may sound again.
const PAUSE: f32 = 0.07;

#[derive(Clone, Copy, Default)]
pub struct Marble {
    pub x: f32,
    pub y: f32,
    speed: [f32; 2],
    pause: f32
}

impl Marble {
    /// Dropped at a place from -1 to 1.
    pub fn new(place: f32) -> Self {Self {x: place * 0.6, y: -0.35, speed: [place * 0.7, 0.0], pause: 0.0}}
}

#[derive(Clone, Copy)]
pub struct Forces {
    pub gravity: f32,
    /// turns a second
    pub turning: f32,
    /// the part of the speed a hit leaves
    pub bounce: f32
}

/// Moves a marble in the drum turned by `angle`, answers how hard it hit when it sounds.
pub fn advance(marble: &mut Marble, angle: f32, seconds: f32, forces: &Forces) -> Option<f32> {
    let spin = forces.turning * core::f32::consts::TAU;
    marble.pause -= seconds;
    marble.speed[1] += forces.gravity * seconds;
    marble.x += marble.speed[0] * seconds;
    marble.y += marble.speed[1] * seconds;
    let mut hardest = 0.0f32;
    for wall in 0..WALLS {
        let toward = angle + wall as f32 * core::f32::consts::TAU / WALLS as f32;
        let (x, y) = (libm::cosf(toward), libm::sinf(toward));
        let over = marble.x * x + marble.y * y - (APOTHEM - RADIUS);
        if over <= 0.0 {continue;}
        marble.x -= x * over;
        marble.y -= y * over;
        // against the wall, which moves itself
        let (wall_x, wall_y) = (-spin * marble.y, spin * marble.x);
        let (slip_x, slip_y) = (marble.speed[0] - wall_x, marble.speed[1] - wall_y);
        let hit = slip_x * x + slip_y * y;
        if hit <= 0.0 {continue;}
        hardest = hardest.max(hit);
        // it takes the marble along a little
        let along = -slip_x * y + slip_y * x;
        marble.speed[0] -= (1.0 + forces.bounce) * hit * x - along * y * 0.12;
        marble.speed[1] -= (1.0 + forces.bounce) * hit * y + along * x * 0.12;
    }
    let speed = libm::hypotf(marble.speed[0], marble.speed[1]);
    if speed > 7.0 {for part in marble.speed.iter_mut() {*part *= 7.0 / speed;}}
    if hardest < QUIET || marble.pause > 0.0 {return None;}
    marble.pause = PAUSE;
    Some((hardest / 4.0).min(1.0))
}

/// Two marbles that meet push each other away.
pub fn collide(first: &mut Marble, second: &mut Marble) {
    let (x, y) = (second.x - first.x, second.y - first.y);
    let distance = libm::hypotf(x, y);
    if distance >= RADIUS * 2.0 || distance < 1.0e-5 {return;}
    let (x, y) = (x / distance, y / distance);
    let push = RADIUS - distance * 0.5;
    first.x -= x * push;
    first.y -= y * push;
    second.x += x * push;
    second.y += y * push;
    let closing = (first.speed[0] - second.speed[0]) * x + (first.speed[1] - second.speed[1]) * y;
    if closing <= 0.0 {return;}
    first.speed[0] -= closing * x;
    first.speed[1] -= closing * y;
    second.speed[0] += closing * x;
    second.speed[1] += closing * y;
}
