import {Application, DeclarationReflection, ProjectReflection, ReflectionKind, TSConfigReader} from "typedoc"

// every member a plugin can reach carries a description, TypeDoc's own notDocumented check does not see re-exports
const documented = (reflection: DeclarationReflection): boolean =>
    (reflection.comment?.summary.length ?? 0) > 0
    || (reflection.comment?.modifierTags.has("@internal") ?? false)
    || (reflection.signatures ?? []).some(signature => (signature.comment?.summary.length ?? 0) > 0)
    || (reflection.getSignature?.comment?.summary.length ?? 0) > 0

const missing = (parent: ProjectReflection | DeclarationReflection, path: ReadonlyArray<string>): ReadonlyArray<string> =>
    (parent.children ?? []).flatMap(child => {
        const own = [...path, child.name]
        const skip = child.kindOf(ReflectionKind.Namespace) || child.flags.isExternal || child.inheritedFrom !== undefined
        const literal = child.kindOf(ReflectionKind.TypeAlias) && child.type?.type === "reflection"
            ? missing(child.type.declaration, own) : []
        return [...(skip || documented(child) ? [] : [own.join(".")]), ...missing(child, own), ...literal]
    })

const app = await Application.bootstrap({
    entryPoints: ["src/index.ts"], tsconfig: "tsconfig.json", excludeInternal: true, excludeExternals: true
}, [new TSConfigReader()])
const project = await app.convert()
if (project === undefined) {throw new Error("the plugin API did not convert")}
const undocumented = missing(project, [])
if (undocumented.length > 0) {
    console.error(`undocumented plugin API:\n${undocumented.join("\n")}`)
    process.exit(1)
}
console.log("plugin API: every member is documented")
