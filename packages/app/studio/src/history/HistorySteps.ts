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
            const made = new Set(deletes.flatMap(({made}) => made))
            if (isOnly(facts, deletes) && made.size > 0
                && cancel(groups, new Set(deletes.flatMap(({uuids}) => uuids)), made)) {return}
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

    // what was just made and is deleted again never happened, a deletion that also takes something older stays whole
    const cancel = (groups: Array<Group>, deleted: ReadonlySet<UUID.String>, open: ReadonlySet<UUID.String>): boolean => {
        if (open.size === 0) {return true}
        const last = groups.at(-1)
        if (!isDefined(last)) {return false}
        const isGone = ({uuids}: CreateFact): boolean => uuids.every(uuid => deleted.has(uuid))
        const gone = new Set([...last.creates.filter(isGone).flatMap(({uuids}) => uuids), ...last.notes.map(({uuid}) => uuid).filter(uuid => deleted.has(uuid))])
        if (gone.size === 0) {return false}
        const rest = new Set([...open].filter(uuid => !gone.has(uuid)))
        const kept: Group = {
            ...last, creates: last.creates.filter(fact => !isGone(fact)), notes: last.notes.filter(({uuid}) => !deleted.has(uuid))
        }
        if (!isEmpty(kept)) {
            if (rest.size > 0) {return false}
            groups[groups.length - 1] = kept
            return true
        }
        groups.pop()
        if (cancel(groups, deleted, rest)) {return true}
        groups.push(last)
        return false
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
        const steps: Array<HistoryStep> = []
        const at = {index: 0}
        while (at.index < notes.length) {
            const first = notes[at.index]
            const chord = runOf(notes, at.index, ({position}) => Math.abs(position - first.position) <= ChordTolerance)
            const pattern = runOf(notes, at.index, ({pitch}) => pitch === first.pitch)
            const isChord = new Set(chord.map(({pitch}) => pitch % 12)).size >= ChordClasses
            if (isChord) {
                steps.push({text: `${HistoryWording.chord(chord)}${first.place}`, parts: chord.map(HistoryWording.note)})
            } else if (pattern.length > 1) {
                const text = `Draw ${pattern.length} ${HistoryWording.pitch(first.pitch)} notes${first.place}`
                steps.push({text, parts: pattern.map(HistoryWording.note)})
            } else {
                steps.push({text: `${HistoryWording.note(first)}${first.place}`, parts: []})
            }
            at.index += isChord ? chord.length : pattern.length
        }
        return steps
    }

    const runOf = (notes: ReadonlyArray<NoteFact>, start: int, matches: Predicate<NoteFact>): ReadonlyArray<NoteFact> => {
        const end = {index: start}
        while (end.index < notes.length && matches(notes[end.index])) {end.index++}
        return notes.slice(start, end.index)
    }
}
