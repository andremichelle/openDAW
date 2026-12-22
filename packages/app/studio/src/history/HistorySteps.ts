import {int, isDefined, Predicate, UUID} from "@opendaw/lib-std"
import {ChangeFact, CreateFact, DeleteFact, HistoryFacts, HistoryStep, NoteFact} from "./HistoryFacts"
import {HistoryWording} from "./HistoryWording"

// joins undo steps that belong together: the notes of a chord, a knob turned twice
export namespace HistorySteps {
    type Group = {
        readonly creates: Array<CreateFact>
        readonly deletes: Array<DeleteFact>
        readonly notes: Array<NoteFact>
        readonly changes: Array<ChangeFact>
    }

    // notes this close belong to one chord
    const ChordTolerance = 60
    const ChordClasses = 3

    export const build = (history: ReadonlyArray<HistoryFacts>): ReadonlyArray<HistoryStep> => {
        const groups: Array<Group> = []
        history.forEach(facts => append(groups, facts))
        return groups.flatMap(toSteps)
    }

    const append = (groups: Array<Group>, facts: HistoryFacts): void => {
        const {creates, deletes, notes, changes} = facts
        if (isEmpty(facts)) {return}
        const last = groups.at(-1)
        if (isDefined(last)) {
            if (isOnly(facts, deletes) && cancel(last, new Set(deletes.flatMap(({uuids}) => uuids)))) {
                if (isEmpty(last)) {groups.pop()}
                return
            }
            if (isOnly(facts, changes) && isOnly(last, last.changes) && continues(last, changes)) {return}
            if (isOnly(facts, notes) && isOnly(last, last.notes) && last.notes[0].collection === notes[0].collection) {
                last.notes.push(...notes)
                return
            }
        }
        groups.push({creates: [...creates], deletes: [...deletes], notes: [...notes], changes: [...changes]})
    }

    const count = ({creates, deletes, notes, changes}: HistoryFacts): int => creates.length + deletes.length + notes.length + changes.length

    const isEmpty = (facts: HistoryFacts): boolean => count(facts) === 0

    const isOnly = (facts: HistoryFacts, kind: ReadonlyArray<unknown>): boolean => kind.length > 0 && kind.length === count(facts)

    // what was just made and is deleted again never happened
    const cancel = ({creates, notes}: Group, deleted: ReadonlySet<UUID.String>): boolean => {
        const keptNotes = notes.filter(({uuid}) => !deleted.has(uuid))
        const keptCreates = creates.filter(({uuids}) => !uuids.every(uuid => deleted.has(uuid)))
        if (keptNotes.length === notes.length && keptCreates.length === creates.length) {return false}
        notes.splice(0, notes.length, ...keptNotes)
        creates.splice(0, creates.length, ...keptCreates)
        return true
    }

    const continues = (group: Group, changes: ReadonlyArray<ChangeFact>): boolean => {
        const indices = changes.map(({key}) => group.changes.findIndex(change => change.key === key))
        if (indices.includes(-1)) {return false}
        changes.forEach((change, index) =>
            group.changes[indices[index]] = {...change, before: group.changes[indices[index]].before})
        return true
    }

    const toSteps = ({creates, deletes, notes, changes}: Group): ReadonlyArray<HistoryStep> => {
        const main = [creates, deletes].find(facts => facts.length > 0)
        if (isDefined(main)) {
            const [{text}, ...others] = main
            return [{text, parts: [...others.map(({text}) => text), ...partition(notes).map(({text}) => text)]}]
        }
        if (notes.length > 0) {return partition(notes)}
        const texts = [...new Set(changes.filter(({before, after}) => before !== after).map(({text}) => text))]
        return texts.length === 0 ? [] : [{text: texts[0], parts: texts.length > 1 ? texts : []}]
    }

    const partition = (notes: ReadonlyArray<NoteFact>): ReadonlyArray<HistoryStep> => {
        if (notes.length === 0) {return []}
        const [first] = notes
        const chord = prefix(notes, ({position}) => Math.abs(position - first.position) <= ChordTolerance)
        const pattern = prefix(notes, ({pitch}) => pitch === first.pitch)
        if (new Set(chord.map(({pitch}) => pitch % 12)).size >= ChordClasses) {
            return [{text: `${HistoryWording.chord(chord)}${first.place}`, parts: chord.map(HistoryWording.note)},
                ...partition(notes.slice(chord.length))]
        }
        if (pattern.length > 1) {
            const text = `Draw ${pattern.length} ${HistoryWording.pitch(first.pitch)} notes${first.place}`
            return [{text, parts: pattern.map(HistoryWording.note)}, ...partition(notes.slice(pattern.length))]
        }
        return [{text: `${HistoryWording.note(first)}${first.place}`, parts: []}, ...partition(notes.slice(1))]
    }

    const prefix = (notes: ReadonlyArray<NoteFact>, matches: Predicate<NoteFact>): ReadonlyArray<NoteFact> => {
        const end = notes.findIndex(note => !matches(note))
        return end === -1 ? notes : notes.slice(0, end)
    }
}
