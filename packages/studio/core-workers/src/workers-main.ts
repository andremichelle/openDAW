import {Procedure, unitValue} from "@opendaw/lib-std"
import {Communicator, Messenger} from "@opendaw/lib-runtime"
import {OpfsWorker, SamplePeakWorker} from "@opendaw/lib-fusion"
import {
    AudioData,
    AudioMaterialFeatures,
    AudioMaterialProtocol,
    BpmProtocol,
    SampleEffectProtocol,
    SampleEffects,
    TransientDetector,
    TransientProtocol
} from "@opendaw/lib-dsp"
import {detectBpm} from "./bpm-detection"
import {analyzeMaterial} from "./material-analysis"

const messenger: Messenger = Messenger.for(self, "workers (worker side)")

OpfsWorker.init(messenger)
SamplePeakWorker.install(messenger)

Communicator.executor(messenger.channel("transients"), new class implements TransientProtocol {
    async detect(audioData: AudioData): Promise<Array<number>> {
        return TransientDetector.detect(audioData)
    }
})

Communicator.executor(messenger.channel("bpm"), new class implements BpmProtocol {
    async detect(audioData: AudioData, moduleUrl: string): Promise<number> {
        return detectBpm(audioData, moduleUrl)
    }
})

Communicator.executor(messenger.channel("material"), new class implements AudioMaterialProtocol {
    async analyze(audioData: AudioData, moduleUrl: string): Promise<AudioMaterialFeatures> {
        return analyzeMaterial(audioData, moduleUrl)
    }
})

Communicator.executor(messenger.channel("sample-effects"), new class implements SampleEffectProtocol {
    async process(progress: Procedure<unitValue>, id: string, source: AudioData,
                  values: ReadonlyArray<number>): Promise<AudioData> {
        return SampleEffects.byId(id).unwrap(`Unknown sample effect '${id}'`).process(source, values, progress)
    }
})

messenger.channel("initialize").send("ready")