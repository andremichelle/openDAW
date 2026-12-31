import {Observer, Option, Procedure, Subscription, Terminable, Terminator} from "@opendaw/lib-std"
import {ProjectProfile} from "@opendaw/studio-core"

export namespace ProjectTitle {
    type Profiles = {catchupAndSubscribe(observer: Observer<Option<ProjectProfile>>): Terminable}

    export const of = (profile: ProjectProfile): string =>
        `${profile.meta.name}${profile.hasUnsavedChanges() ? " *" : ""}`

    export const catchupAndSubscribe = (profile: ProjectProfile, procedure: Procedure<string>): Subscription => {
        const update = () => procedure(of(profile))
        update()
        return Terminable.many(profile.subscribeMetaData(update), profile.project.editing.subscribe(update))
    }

    export const install = (profiles: Profiles, target: Pick<Document, "title">): Terminable => {
        const defaultTitle = target.title
        const terminator = new Terminator()
        const profileLifecycle = terminator.own(new Terminator())
        terminator.own(profiles.catchupAndSubscribe(optProfile => {
            profileLifecycle.terminate()
            optProfile.match({
                none: () => {target.title = defaultTitle},
                some: profile => {
                    profileLifecycle.own(catchupAndSubscribe(profile, title => {
                        const next = `${title} - openDAW`
                        if (target.title !== next) {target.title = next}
                    }))
                }
            })
        }))
        return terminator
    }
}
