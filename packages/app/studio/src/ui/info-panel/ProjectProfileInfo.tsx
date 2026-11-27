import css from "./ProjectInfo.sass?inline"
import {
    DefaultObservableValue,
    isDefined,
    isUndefined,
    Lifecycle,
    MutableObservableOption,
    Option,
    RuntimeNotifier
} from "@opendaw/lib-std"
import {createElement, Inject} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {ProjectProfile} from "@opendaw/studio-core"
import {Cover} from "./Cover"
import {Events, Html} from "@opendaw/lib-dom"
import {Button} from "@/ui/components/Button"
import {Colors} from "@opendaw/studio-enums"
import {PublishMusic} from "@/ui/info-panel/PublishMusic"
import {PublishOpensound} from "@/ui/info-panel/PublishOpensound"
import {UploadSoundCloud} from "@/ui/info-panel/UploadSoundCloud"
import {StageDialog} from "@/stage/StageDialog"
import {Promises} from "@opendaw/lib-runtime"
import {installScrollbars} from "@/ui/components/Scrollbars"

const className = Html.adoptStyleSheet(css, "ProjectInfo")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const ProjectProfileInfo = ({lifecycle, service}: Construct) => {
    if (!service.hasProfile) {return "No project profile."}
    const {profile} = service
    const {meta, cover} = profile
    const inputName: HTMLInputElement = (
        <input type="text" className="default"
               placeholder="Type in your's project name"
               value={meta.name}/>
    )
    const inputArtist: HTMLInputElement = (
        <input type="text" className="default"
               placeholder="Type in your artist name"
               value={meta.artist}/>
    )
    const inputTags: HTMLInputElement = (
        <input type="text" className="default"
               placeholder="Type in your's project tags"
               value={meta.tags.join(", ")}/>
    )
    const inputDescription: HTMLTextAreaElement = (
        <textarea className="default"
                  placeholder="Type in your's project description"
                  value={meta.description}/>
    )
    // save current input values before a dialog steals focus
    const storeInputs = () => {
        profile.updateMetaData("name", inputName.value)
        profile.updateMetaData("artist", inputArtist.value)
        profile.updateMetaData("tags", inputTags.value.split(",").map(tag => tag.trim()))
        profile.updateMetaData("description", inputDescription.value)
    }
    const saveBeforeUpload = async (): Promise<Option<ProjectProfile>> => {
        storeInputs()
        await service.projectProfileService.save()
        return service.projectProfileService.getValue()
            .flatMap(current => current.saved() && !current.hasUnsavedChanges() ? Option.wrap(current) : Option.None)
    }
    const publishOpensound = async (): Promise<void> => {
        // a new project is saved first (asks for a name), like the SoundCloud and Stage uploads
        const saved = await saveBeforeUpload()
        if (saved.isEmpty()) {return}
        const stored = PublishOpensound.readToken()
        const token = stored.isEmpty() ? await PublishOpensound.askToken() : stored
        if (token.isEmpty()) {return}
        const progressValue = new DefaultObservableValue(0.0)
        const dialog = RuntimeNotifier.progress({headline: "Uploading to opensound.io", progress: progressValue})
        const {status, value: draftUrl, error} = await Promises.tryCatch(PublishOpensound.publish(saved.unwrap(),
            token.unwrap("token"), progress => progressValue.setValue(progress), message => dialog.message = message))
        dialog.terminate()
        if (status === "rejected") {
            if (PublishOpensound.isUnauthorized(error)) {
                PublishOpensound.forgetToken()
                return RuntimeNotifier.info({
                    headline: "Token Rejected",
                    message: `opensound.io did not accept your publish token (${String(error)}). Paste a new one next time.`
                })
            }
            return RuntimeNotifier.info({headline: "Could not upload to opensound.io", message: String(error)})
        }
        return PublishOpensound.openDraft(draftUrl)
    }
    const coverModel = new MutableObservableOption<ArrayBuffer>(cover.unwrapOrUndefined())
    const buttonPublishText = Inject.value(isDefined(meta.radioToken) ? "Republish" : "Publish")
    const unpublishButton: HTMLElement = (
        <Button lifecycle={lifecycle}
                className={isDefined(meta.radioToken) ? undefined : "hidden"}
                onClick={async () => {
                    const approved = await RuntimeNotifier.approve({
                        headline: "Unpublish Project?",
                        message: "You can publish later again."
                    })
                    if (!approved) {return}
                    const {status, error} = await Promises.tryCatch(PublishMusic.deleteMusic(meta.radioToken ?? ""))
                    if (status === "rejected") {
                        return await RuntimeNotifier.info({
                            headline: "Could not unpublish",
                            message: String(error)
                        })
                    }
                    unpublishButton.classList.toggle("hidden", true)
                    buttonPublishText.value = "Republish"
                    delete meta.radioToken
                    await Promises.tryCatch(profile.save())
                    return await RuntimeNotifier.info({
                        headline: "Project unpublished",
                        message: ""
                    })
                }}>
            Delete
        </Button>
    )
    const form: HTMLElement = (
        <div className="form">
            <div className="label">Name</div>
            <label info="Maximum 128 characters">{inputName}</label>
            <div className="label">Artist</div>
            <label info="Maximum 128 characters">{inputArtist}</label>
            <div className="label">Tags</div>
            <label info="Separate tags with commas">{inputTags}</label>
            <div className="label">Description</div>
            <label info="Maximum 512 characters">{inputDescription}</label>
            <div className="label">Cover</div>
            <Cover lifecycle={lifecycle} model={coverModel}/>
            <div className="experimental-section" style={{display: "contents"}}>
                <div className="label"/>
                <div style={{display: "flex", flexDirection: "column", rowGap: "1em"}}>
                    <div>
                        Publish your music to <a href="https://music.opendaw.studio"
                                                 style={{color: Colors.purple}}
                                                 target="music.opendaw.studio">our music
                        page</a>
                    </div>
                    <div style={{display: "flex", columnGap: "1em"}}>
                        <Button lifecycle={lifecycle}
                                onClick={async () => {
                                    storeInputs()
                                    const approved = await RuntimeNotifier.approve({
                                        headline: "Publish Your Music",
                                        message: `Ensure all samples, soundfonts, and images are cleared of copyright.
                                    Publishing makes your entire track visible to everyone.
                                    Prepare proper metadata and upload a cover before starting.
                                    
                                    You are responsible for all content you share.
                                    
                                    All music is then published under CC BY-NC-SA 4.0`
                                    })
                                    if (!approved) {return}
                                    const saveResult = await Promises.tryCatch(profile.save())
                                    if (saveResult.status === "rejected") {
                                        return RuntimeNotifier.info({
                                            headline: "Problem",
                                            message: String(saveResult.error)
                                        })
                                    }
                                    const progressValue = new DefaultObservableValue(0.0)
                                    const dialog = RuntimeNotifier.progress({
                                        headline: "Publishing Music",
                                        progress: progressValue
                                    })
                                    const {status, error} = await Promises.tryCatch(PublishMusic
                                        .publishMusic(profile,
                                            progress => progressValue.setValue(progress),
                                            message => dialog.message = message))
                                    dialog.terminate()
                                    if (status === "rejected") {
                                        return await RuntimeNotifier.info({
                                            headline: "Could not publish",
                                            message: String(error)
                                        })
                                    }
                                    unpublishButton.classList.toggle("hidden", isUndefined(meta.radioToken))
                                    buttonPublishText.value = isDefined(meta.radioToken) ? "Republish" : "Publish"
                                    RuntimeNotifier.notify({message: "Publish complete", icon: "Checkbox"})
                                }}
                                appearance={{framed: true, color: Colors.purple}}>
                            {buttonPublishText}
                        </Button>
                        {unpublishButton}
                    </div>
                </div>
            </div>
            <div className="label">Upload</div>
            <div style={{display: "flex", columnGap: "1em"}}>
                <Button lifecycle={lifecycle}
                        onClick={async () => {
                            const saved = await saveBeforeUpload()
                            if (saved.nonEmpty()) {await UploadSoundCloud.upload(service, saved.unwrap())}
                        }}
                        appearance={{framed: true, color: Colors.orange}}>
                    SoundCloud
                </Button>
                <Button lifecycle={lifecycle}
                        onClick={async () => {
                            const saved = await saveBeforeUpload()
                            if (saved.nonEmpty()) {StageDialog.open(saved.unwrap())}
                        }}
                        appearance={{framed: true, color: Colors.green, tooltip: "Publish to your own Stage Website"}}>
                    Stage
                </Button>
                <Button lifecycle={lifecycle}
                        onClick={() => publishOpensound()}
                        appearance={{framed: true, color: Colors.blue, tooltip: "Upload a draft to opensound.io"}}>
                    opensound.io
                </Button>
            </div>
        </div>
    )
    lifecycle.ownAll(
        Events.subscribe(form, "keydown", (event: KeyboardEvent) => {
            if (event.code === "Enter" && event.target instanceof HTMLInputElement) {event.target.blur()}
        }),
        Events.subscribe(inputName, "blur",
            () => profile.updateMetaData("name", inputName.value)),
        Events.subscribe(inputArtist, "blur",
            () => profile.updateMetaData("artist", inputArtist.value)),
        Events.subscribe(inputDescription, "blur",
            () => profile.updateMetaData("description", inputDescription.value)),
        Events.subscribe(inputTags, "blur",
            () => profile.updateMetaData("tags", inputTags.value.split(",").map(x => x.trim()))),
        Events.subscribe(inputName, "input", () => Html.limitChars(inputDescription, "value", 128)),
        Events.subscribe(inputDescription, "input", () => Html.limitChars(inputDescription, "value", 512)),
        coverModel.subscribe(owner => profile.updateCover(owner)),
        profile.subscribeCover(cover => coverModel.wrapOption(cover)),
        profile.subscribeMetaData(meta => {
            if (document.activeElement !== inputName) {inputName.value = meta.name}
            if (document.activeElement !== inputArtist) {inputArtist.value = meta.artist}
            if (document.activeElement !== inputDescription) {inputDescription.value = meta.description}
            if (document.activeElement !== inputTags) {inputTags.value = meta.tags.join(", ")}
        })
    )
    return (
        <div className={className} onConnect={host => lifecycle.own(installScrollbars(host))}>
            {form}
        </div>
    )
}