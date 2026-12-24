//! The notes held on a monophonic instrument, the last one sounds and the one before returns when it is released.

const CAPACITY: usize = 16;

#[derive(Clone, Copy)]
pub struct HeldNote<T> {
    pub id: u32,
    pub note: T
}

pub struct HeldNotes<T: Copy> {
    notes: [Option<HeldNote<T>>; CAPACITY],
    count: usize
}

impl<T: Copy> HeldNotes<T> {
    pub const fn new() -> Self {Self {notes: [None; CAPACITY], count: 0}}

    pub fn clear(&mut self) {self.count = 0;}

    pub fn is_empty(&self) -> bool {self.count == 0}

    /// The sounding note.
    pub fn last(&self) -> Option<T> {
        self.notes[..self.count].last().copied().flatten().map(|held| held.note)
    }

    /// Holds a note, the oldest is forgotten when there are too many.
    pub fn push(&mut self, id: u32, note: T) {
        if self.count == CAPACITY {self.remove_at(0);}
        self.notes[self.count] = Some(HeldNote {id, note});
        self.count += 1;
    }

    /// Lets go of a note. Gives it only if it was the sounding one.
    pub fn release(&mut self, id: u32) -> Option<T> {
        let index = self.notes[..self.count].iter().position(|held| held.is_some_and(|held| held.id == id))?;
        let released = if index + 1 == self.count {self.last()} else {None};
        self.remove_at(index);
        released
    }

    fn remove_at(&mut self, index: usize) {
        self.notes.copy_within(index + 1..self.count, index);
        self.count -= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_note_before_returns() {
        let mut held = HeldNotes::new();
        held.push(1, 10);
        held.push(2, 20);
        held.push(3, 30);
        assert_eq!(held.release(2), None);
        assert_eq!(held.last(), Some(30));
        assert_eq!(held.release(3), Some(30));
        assert_eq!(held.last(), Some(10));
        assert_eq!(held.release(9), None);
        assert_eq!(held.release(1), Some(10));
        assert!(held.is_empty());
    }

    #[test]
    fn too_many_forget_the_oldest() {
        let mut held = HeldNotes::new();
        (0..CAPACITY as u32 + 2).for_each(|id| held.push(id, id));
        assert_eq!(held.release(0), None);
        assert_eq!(held.last(), Some(CAPACITY as u32 + 1));
    }
}
